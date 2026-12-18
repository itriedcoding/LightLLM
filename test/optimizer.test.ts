import assert from "node:assert/strict";
import test from "node:test";
import type { CatalogModel, HardwareInfo, InstalledModel } from "../shared/types.js";
import { variantId } from "../shared/types.js";
import { CATALOG, getCatalogModel, modelSpecFromCatalogVariant } from "../server/catalog.js";
import {
  GB,
  MB,
  buildExecutionConfig,
  computeSafeMaxContext,
  evaluateCompatibility,
  planningRamBytes,
  recommendModel,
  suggestThreads,
} from "../server/optimizer.js";

function hardware(totalGB: number, opts: Partial<{ availableGB: number; storage: "nvme" | "ssd" | "hdd" | "unknown"; readMBps: number; cores: number; threads: number; avx2: boolean; gpu: boolean }> = {}): HardwareInfo {
  const totalBytes = totalGB * GB;
  const availableBytes = (opts.availableGB ?? totalGB * 0.85) * GB;
  const storage = opts.storage ?? "nvme";
  const readMBps = opts.readMBps ?? (storage === "hdd" ? 110 : storage === "ssd" ? 550 : storage === "nvme" ? 2500 : 700);
  const cores = opts.cores ?? Math.max(2, Math.min(8, Math.round(totalGB / 4) || 2));
  const threads = opts.threads ?? cores * 2;
  return {
    detectedAt: Date.now(),
    platform: "linux",
    os: { platform: "linux", distro: "TestOS", release: "1", arch: "x64", hostname: "test" },
    cpu: {
      manufacturer: "Test",
      brand: "Test CPU",
      architecture: "x64",
      cores: threads,
      physicalCores: cores,
      threads,
      speedGhz: 3,
      flags: [],
      features: { sse42: true, avx: true, avx2: opts.avx2 !== false, fma: opts.avx2 !== false, avx512: false, neon: false, hypervisor: false },
    },
    memory: {
      totalBytes,
      availableBytes,
      usedBytes: totalBytes - availableBytes,
      swapTotalBytes: 0,
      swapUsedBytes: 0,
      planningBudgetBytes: planningRamBytes({ memory: { totalBytes, availableBytes, usedBytes: 0, swapTotalBytes: 0, swapUsedBytes: 0, planningBudgetBytes: 0 } }),
    },
    gpus: opts.gpu ? [{ name: "Test GPU", vendor: "NVIDIA", vramBytes: 6 * GB, integrated: false, source: "nvidia-smi" }] : [],
    backend: {
      type: opts.gpu ? "cuda" : "cpu",
      label: opts.gpu ? "CUDA GPU" : "CPU (llama.cpp runtime dispatch)",
      buildType: "prebuilt",
      llamaVersion: "test",
      cpuMathCores: cores,
      maxThreads: threads,
      supportsMmap: true,
      supportsGpuOffloading: Boolean(opts.gpu),
    },
    storage: {
      modelsPath: "/tmp/models",
      freeBytes: 500 * GB,
      totalBytes: 1000 * GB,
      type: storage,
      typeLabel: storage === "nvme" ? "NVMe SSD" : storage === "ssd" ? "SSD" : storage === "hdd" ? "Hard disk (HDD)" : "Storage (unknown type)",
      measuredWriteMBps: opts.readMBps ? Math.round(opts.readMBps / 2) : 900,
      estimatedReadMBps: readMBps,
      measuredAt: Date.now(),
    },
    tier: totalGB < 3 ? "2gb" : totalGB < 5.5 ? "4gb" : totalGB < 11.5 ? "8gb" : totalGB < 23 ? "16gb" : "32gb+",
    tierLabel: `${totalGB} GB class`,
  };
}

function variant(modelId: string, quant: string) {
  const model = getCatalogModel(modelId);
  assert.ok(model, `missing catalog model ${modelId}`);
  const v = model.variants.find((x) => x.quant === quant);
  assert.ok(v, `missing variant ${modelId}:${quant}`);
  return { model, variant: v };
}

function compatFor(modelId: string, quant: string, hw: HardwareInfo) {
  const { model, variant: v } = variant(modelId, quant);
  const spec = modelSpecFromCatalogVariant(model, v);
  return evaluateCompatibility({ ...spec, id: v.id }, hw);
}

test("catalog loads every model with real file sizes and hashes", () => {
  assert.ok(CATALOG.length >= 14);
  const ids = new Set<string>();
  for (const model of CATALOG) {
    assert.ok(model.variants.length > 0, `${model.id} has variants`);
    for (const v of model.variants) {
      assert.ok(!ids.has(v.id), `duplicate variant id ${v.id}`);
      ids.add(v.id);
      assert.ok(v.sizeBytes > 0);
      assert.equal(v.files.length >= 1, true);
      assert.equal(v.files.reduce((s, f) => s + f.size, 0), v.sizeBytes, `${v.id} size matches files`);
      for (const f of v.files) assert.match(f.sha256, /^[0-9a-f]{64}$/);
    }
  }
});

test("catalog includes 1-bit, 1.58-bit, 2-bit, 3-bit, 4-bit and higher variants", () => {
  const kinds = new Set(CATALOG.flatMap((m) => m.variants.map((v) => v.kind)));
  for (const kind of ["1-bit", "1.58-bit", "2-bit", "3-bit", "4-bit", "5-bit", "6-bit", "8-bit"]) {
    assert.ok(kinds.has(kind as never), `catalog has ${kind} variants`);
  }
  const deepseek = getCatalogModel("deepseek-r1");
  assert.ok(deepseek?.variants.some((v) => v.kind === "1.58-bit"), "DeepSeek-R1 has a 1.58-bit variant");
  assert.ok(getCatalogModel("qwen3-8b")?.variants.some((v) => v.quant === "UD-IQ1_S"), "Qwen3 8B has UD-IQ1_S");
});

test("recommendation follows the RAM tier", () => {
  assert.equal(recommendModel(hardware(2, { availableGB: 1.5 }))?.variantId, "qwen3-0.6b:Q4_K_M");
  assert.equal(recommendModel(hardware(4))?.variantId, "qwen2.5-3b:Q4_K_M");
  assert.equal(recommendModel(hardware(8))?.variantId, "qwen2.5-7b:Q4_K_M");
  assert.equal(recommendModel(hardware(16))?.variantId, "qwen2.5-14b:Q4_K_M");
  assert.equal(recommendModel(hardware(32))?.variantId, "qwen3-32b:UD-Q3_K_XL");
  const big = recommendModel(hardware(64));
  assert.equal(big?.catalogId, "qwen2.5-72b");
  assert.equal(big?.level, "runs-well");
  assert.equal(big?.variantId, "qwen2.5-72b:Q3_K_XL");
  const huge = recommendModel(hardware(128));
  assert.equal(huge?.variantId, "qwen3-235b:UD-Q2_K_XL");
  assert.equal(huge?.level, "runs-well");
});

test("extreme low-bit quants are not recommended over balanced 4-bit on small machines", () => {
  const rec = recommendModel(hardware(4));
  assert.notEqual(rec?.catalogId, "mistral-7b");
  assert.equal(rec?.quant, "Q4_K_M");
});

test("2 GB machine can run a small model and cannot run 7B", () => {
  const hw = hardware(2, { availableGB: 1.5, storage: "ssd", readMBps: 500 });
  const small = compatFor("qwen2.5-0.5b", "Q4_K_M", hw);
  assert.equal(small.level, "runs-well");
  assert.equal(small.status, "compatible");
  const sevenB = compatFor("qwen2.5-7b", "IQ2_M", hw);
  assert.equal(sevenB.status, "unsupported", "streaming is not offered with 2 GB RAM");
  assert.match(sevenB.reasons.join(" "), /4 GB/);
});

test("disk streaming needs a fast drive, enough RAM and a modest overflow", () => {
  const sevenBQ4 = "Q4_K_M";
  // 4 GB RAM + NVMe: 7B Q4 can stream; HDD cannot.
  const nvme4 = hardware(4, { storage: "nvme", readMBps: 2500 });
  const ok = compatFor("qwen2.5-7b", sevenBQ4, nvme4);
  assert.equal(ok.level, "streams");
  assert.equal(ok.status, "compatible");
  assert.ok((ok.estimatedTokensPerSecond ?? 0) > 0.15);
  const hdd4 = hardware(4, { storage: "hdd", readMBps: 110 });
  const no = compatFor("qwen2.5-7b", sevenBQ4, hdd4);
  assert.equal(no.status, "unsupported");
  assert.match(no.reasons.join(" "), /hard disk|SSD/i);
  // 32B Q4 on 8 GB is too much overflow even on NVMe.
  const tooBig = compatFor("qwen2.5-32b", "Q4_K_M", hardware(8));
  assert.equal(tooBig.status, "unsupported");
});

test("huge 100B+ models are refused on ordinary machines and allowed only with enough RAM", () => {
  for (const [gb, storage] of [[8, "nvme"], [16, "nvme"], [32, "nvme"], [64, "nvme"]] as const) {
    const hw = hardware(gb, { storage, readMBps: 2500 });
    assert.equal(compatFor("qwen3-235b", "UD-Q2_K_XL", hw).status, "unsupported", `Qwen3 235B refused on ${gb} GB`);
    assert.equal(compatFor("deepseek-r1", "UD-IQ1_S", hw).status, "unsupported", `DeepSeek-R1 refused on ${gb} GB`);
  }
  const ds = compatFor("deepseek-r1", "UD-IQ1_S", hardware(256));
  assert.equal(ds.status, "compatible", "DeepSeek-R1 IQ1_S fits on a 256 GB workstation");
  assert.equal(ds.level, "runs-well");
  const qwen = compatFor("qwen3-235b", "UD-Q2_K_XL", hardware(128));
  assert.equal(qwen.level, "runs-well", "Qwen3 235B 2-bit fits on 128 GB");
});

test("disk space is a hard limit", () => {
  const hw = hardware(8);
  hw.storage.freeBytes = 2 * GB;
  const result = compatFor("qwen2.5-7b", "Q4_K_M", hw);
  assert.equal(result.status, "unsupported");
  assert.equal(result.diskOk, false);
  assert.match(result.label, /disk/i);
});

test("optimizer produces an execution plan with thread, context and KV decisions", () => {
  const hw = hardware(8);
  const { model, variant: v } = variant("qwen2.5-7b", "Q4_K_M");
  const spec = { ...modelSpecFromCatalogVariant(model, v), id: v.id };
  const config = buildExecutionConfig(spec, hw, {}, { catalogId: model.id, variantId: v.id });
  assert.equal(config.level, "runs-well");
  assert.equal(config.mode, "ram");
  assert.equal(config.mmap, true);
  assert.equal(config.kvCacheType, "q8_0");
  assert.equal(config.contextSize, 8192);
  assert.equal(config.gpuLayers, 0);
  assert.equal(config.threads, suggestThreads(hw));
  assert.ok(config.optimizations.some((o) => /Memory-mapped/.test(o)));
  assert.ok(config.optimizations.some((o) => /Q8_0 KV/.test(o)));
  assert.equal(config.speculativeDecoding, false, "no draft installed -> no speculative decoding");
  assert.ok(config.totalEstimatedBytes < 7 * GB);
});

test("context override is clamped to what memory allows", () => {
  const hw = hardware(8);
  const { model, variant: v } = variant("qwen2.5-7b", "Q4_K_M");
  const spec = { ...modelSpecFromCatalogVariant(model, v), id: v.id };
  const safe = computeSafeMaxContext(spec, hw, "ram", "q8_0");
  assert.ok(safe > 16384 && safe <= model.contextLength, `8 GB fits a large context (${safe})`);
  assert.equal(safe % 256, 0);
  const config = buildExecutionConfig(spec, hw, { contextOverride: 65536 }, {});
  assert.equal(config.contextClamped, true);
  assert.equal(config.contextSize, Math.min(65536, safe));
  assert.ok(config.notes.some((n) => /reduced/.test(n)));
  const smaller = buildExecutionConfig(spec, hw, { contextOverride: 2048 }, {});
  assert.equal(smaller.contextSize, 2048);
  assert.equal(smaller.contextClamped, false);
  // A 4 GB machine cannot fit 32k context for a 7B model, so the request is clamped.
  const small = hardware(4, { storage: "nvme", readMBps: 2500 });
  const tight = buildExecutionConfig(spec, small, { contextOverride: 8192 }, {});
  assert.equal(tight.contextClamped, true);
  assert.ok(tight.contextSize <= 2048);
});

test("speculative decoding is enabled only with a compatible same-family draft", () => {
  const { model, variant: v } = variant("qwen2.5-3b", "Q4_K_M");
  const spec = { ...modelSpecFromCatalogVariant(model, v), id: v.id };
  const makeInstalled = (id: string, family: string, paramsB: number, quant: string): InstalledModel => ({
    id, catalogId: null, variantId: null, name: id, family, quant, paramsB, activeParamsB: paramsB,
    kvBytesPerToken: 20000, contextLength: 32768, sizeBytes: 400_000_000, path: `/tmp/${id}.gguf`, files: [`/tmp/${id}.gguf`],
    source: "catalog", copied: true, architecture: null, createdAt: Date.now(), exists: true,
  });
  const draftInstalled = makeInstalled("qwen2.5-0.5b:Q4_K_M", "qwen2.5", 0.494, "Q4_K_M");
  const otherFamily = makeInstalled("smollm2-135m:Q4_K_M", "smollm2", 0.135, "Q4_K_M");
  const hw = hardware(8);

  const withDraft = buildExecutionConfig(spec, hw, { installed: [draftInstalled, otherFamily], speculativeDecoding: true }, {});
  assert.equal(withDraft.speculativeDecoding, true);
  assert.equal(withDraft.draftModelId, "qwen2.5-0.5b:Q4_K_M");
  assert.ok(withDraft.optimizations.some((o) => /Speculative decoding/.test(o)));

  const wrongFamilyOnly = buildExecutionConfig(spec, hw, { installed: [otherFamily], speculativeDecoding: true }, {});
  assert.equal(wrongFamilyOnly.speculativeDecoding, false, "a different tokenizer family must not be used as a draft");

  const disabled = buildExecutionConfig(spec, hw, { installed: [draftInstalled], speculativeDecoding: false }, {});
  assert.equal(disabled.speculativeDecoding, false);
});

test("thread selection leaves headroom on larger CPUs", () => {
  assert.equal(suggestThreads({ cpu: hardware(8, { cores: 1, threads: 1 }).cpu }), 1);
  assert.equal(suggestThreads({ cpu: hardware(8, { cores: 4, threads: 8 }).cpu }), 4);
  assert.equal(suggestThreads({ cpu: hardware(8, { cores: 8, threads: 16 }).cpu }), 8);
});

test("streaming plans use lazy tensor loading and cap the context", () => {
  const hw = hardware(4, { storage: "nvme", readMBps: 2500 });
  const { model, variant: v } = variant("qwen2.5-7b", "Q4_K_M");
  const spec = { ...modelSpecFromCatalogVariant(model, v), id: v.id };
  const config = buildExecutionConfig(spec, hw, { contextOverride: 16384 }, {});
  assert.equal(config.mode, "stream");
  assert.equal(config.lazyMode, true);
  assert.ok(config.contextSize <= 2048);
  assert.equal(config.contextClamped, true);
  assert.ok(config.optimizations.some((o) => /layer streaming/i.test(o)));
});

test("model ids from variants are stable", () => {
  const m = getCatalogModel("qwen2.5-7b")!;
  assert.equal(m.variants[0].id, variantId("qwen2.5-7b", m.variants[0].quant));
});
