import type {
  CatalogModel,
  CatalogVariant,
  CompatLevel,
  ExecutionConfig,
  ExecutionMode,
  HardwareInfo,
  InstalledModel,
  ModelSpec,
  RecommendedModel,
  VariantCompatibility,
} from "../shared/types.js";
import { CATALOG, modelSpecFromCatalogVariant, pickBestDraft, QUANT_META, specFromInstalled } from "./catalog.js";

export const GB = 1024 ** 3;
export const MB = 1024 ** 2;

/** Fixed application + compute graph overhead reserved on top of weights and KV cache. */
export const RUNTIME_OVERHEAD_BYTES = 0.4 * GB;
export const MIN_CONTEXT = 512;
const KV_Q8_FACTOR = 0.53; // Q8_0 KV has fixed block overhead on top of 8 bits.

/** RAM the optimizer is allowed to plan with, from total and currently available RAM. */
export function planningRamBytes(hardware: Pick<HardwareInfo, "memory">): number {
  const total = hardware.memory.totalBytes;
  const available = hardware.memory.availableBytes > 0 ? hardware.memory.availableBytes : total * 0.9;
  // 2 GB systems need a larger share left to the OS, so plan more conservatively there.
  const totalFactor = total < 3 * GB ? 0.62 : 0.7;
  const budget = Math.min(total * totalFactor, available * 0.95);
  return Math.max(0.6 * GB, Math.min(budget, total * 0.88));
}

/** OS + other apps still need RAM; this is the absolute ceiling for "tight fit". */
export function totalUsableRamBytes(hardware: Pick<HardwareInfo, "memory">): number {
  return hardware.memory.totalBytes * 0.92;
}

export function ramTier(totalBytes: number): HardwareInfo["tier"] {
  const gb = totalBytes / GB;
  if (gb < 3) return "2gb";
  if (gb < 5.5) return "4gb";
  if (gb < 11.5) return "8gb";
  if (gb < 23) return "16gb";
  return "32gb+";
}

export function kvCacheBytes(kvBytesPerToken: number, contextSize: number, kvType: "q8_0" | "f16"): number {
  const factor = kvType === "q8_0" ? KV_Q8_FACTOR : 1;
  return Math.round(Math.max(0, kvBytesPerToken) * Math.max(0, contextSize) * factor);
}

/** Context the optimizer aims for before any compatibility check. */
export function defaultContextFor(hardware: Pick<HardwareInfo, "memory">, modelContextLength: number): number {
  const total = hardware.memory.totalBytes;
  let ctx: number;
  if (total < 2.5 * GB) ctx = 2048;
  else if (total < 6 * GB) ctx = 4096;
  else if (total < 12 * GB) ctx = 8192;
  else if (total < 24 * GB) ctx = 16384;
  else ctx = 32768;
  return Math.max(512, Math.min(ctx, modelContextLength));
}

export function suggestThreads(hardware: Pick<HardwareInfo, "cpu">): number {
  const logical = Math.max(1, Math.round(hardware.cpu.threads || hardware.cpu.cores || 1));
  const physical = Math.max(1, Math.round(hardware.cpu.physicalCores || logical));
  if (logical <= 2) return logical;
  if (physical >= 4) return Math.max(2, Math.min(physical, logical - 1));
  return Math.max(1, logical - 1);
}

/** Rough per-core throughput used only for estimates. Benchmarks give measured values. */
function threadGflops(hardware: Pick<HardwareInfo, "cpu" | "backend">): number {
  const f = hardware.cpu.features;
  let perCore: number;
  if (f.avx512) perCore = 60;
  else if (f.avx2 || f.fma) perCore = 30;
  else if (f.avx) perCore = 12;
  else if (f.neon) perCore = 25;
  else if (f.sse42) perCore = 6;
  else perCore = 3;
  const gpuBoost = hardware.backend.type === "cpu" || hardware.backend.type === "unknown" ? 1 : 1.2;
  return perCore * gpuBoost;
}

export function estimateComputeTokensPerSecond(spec: ModelSpec, hardware: HardwareInfo): number {
  const threads = suggestThreads(hardware);
  const active = Math.max(0.05, spec.activeParamsB);
  const raw = (threads * threadGflops(hardware) * 0.55) / (2 * active);
  return Math.max(0.02, Math.min(80, raw));
}

export function quantPreference(quant: string): number {
  const table: Record<string, number> = {
    Q4_K_M: 1.5,
    "UD-Q4_K_XL": 1.25,
    Q5_K_M: 0.8,
    Q6_K: 0.6,
    Q8_0: 0.4,
    "UD-Q3_K_XL": 0.5,
    Q3_K_M: 0.3,
    Q3_K_XL: 0.45,
    IQ2_M: 0.2,
    "UD-Q2_K_XL": 0.15,
    Q2_K_L: 0.1,
    Q2_K: 0,
    IQ2_XXS: -0.2,
    IQ1_M: -0.3,
    IQ1_S: -0.4,
  };
  return table[quant] ?? 0;
}

function formatGb(bytes: number): string {
  const gb = bytes / GB;
  if (gb >= 10) return `${gb.toFixed(1)} GB`;
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${Math.round(bytes / MB)} MB`;
}

function levelLabel(level: CompatLevel, diskLabel = false): string {
  if (diskLabel) return "Not enough disk space";
  switch (level) {
    case "runs-well":
      return "Runs well";
    case "runs-tight":
      return "Runs, tight fit";
    case "streams":
      return "Disk streaming (slow)";
    default:
      return "Not practical on this device";
  }
}

function baseResult(spec: ModelSpec, hardware: HardwareInfo): VariantCompatibility {
  return {
    level: "unsupported",
    status: "unsupported",
    label: "",
    mode: "none",
    summary: "",
    reasons: [],
    weightsBytes: spec.sizeBytes,
    kvCacheBytes: 0,
    memoryNeededBytes: spec.sizeBytes + RUNTIME_OVERHEAD_BYTES,
    planningRamBytes: planningRamBytes(hardware),
    totalRamBytes: hardware.memory.totalBytes,
    kvCacheType: "q8_0",
    plannedContext: 0,
    estimatedTokensPerSecond: null,
    estimatedSpeedNote: "Estimates only. Run a benchmark on your own machine for measured speed.",
    diskOk: true,
    requiredFreeBytes: spec.sizeBytes,
    freeDiskBytes: hardware.storage.freeBytes,
  };
}

/**
 * Decide whether a model variant is practical on this machine.
 *
 * The rules are deliberately conservative:
 *  1. "Runs well" — weights + KV cache + runtime overhead fit the planned RAM budget.
 *  2. "Runs, tight fit" — they fit total RAM with a reduced context and quantized KV cache.
 *  3. "Disk streaming" — only on SSD/NVMe, only when the overflow is at most 2.5x the
 *     remaining RAM budget, and only when the estimated speed is at least 0.15 tok/s.
 *  4. Everything else is reported as not practical instead of being advertised as compatible.
 */
export function evaluateCompatibility(spec: ModelSpec, hardware: HardwareInfo): VariantCompatibility {
  const res = baseResult(spec, hardware);
  const totalRam = hardware.memory.totalBytes;
  const planRam = res.planningRamBytes;
  const usableRam = totalUsableRamBytes(hardware);
  const weights = spec.sizeBytes;
  const overhead = RUNTIME_OVERHEAD_BYTES;
  const idealCtx = defaultContextFor(hardware, spec.contextLength);
  const preferredKv: "f16" | "q8_0" = totalRam >= 12 * GB ? "f16" : "q8_0";

  // 1. Comfortable fit in the planned budget.
  for (const kvType of preferredKv === "f16" ? (["f16", "q8_0"] as const) : (["q8_0"] as const)) {
    const kv = kvCacheBytes(spec.kvBytesPerToken, idealCtx, kvType);
    if (weights + overhead + kv <= planRam) {
      res.level = "runs-well";
      res.status = "compatible";
      res.mode = "ram";
      res.kvCacheType = kvType;
      res.plannedContext = idealCtx;
      res.kvCacheBytes = kv;
      res.memoryNeededBytes = weights + overhead + kv;
      res.estimatedTokensPerSecond = estimateComputeTokensPerSecond(spec, hardware);
      res.label = levelLabel("runs-well");
      res.summary = `Fits in RAM with ${formatGb(planRam - res.memoryNeededBytes)} to spare at ${idealCtx.toLocaleString()} tokens of context.`;
      res.estimatedSpeedNote = `Rough CPU estimate with ${suggestThreads(hardware)} threads and ${kvType === "q8_0" ? "Q8_0" : "FP16"} KV cache. Measured speed may differ.`;
      break;
    }
  }

  // 2. Tight fit: everything fits in RAM, but only with a shorter context and Q8_0 KV.
  if (res.level === "unsupported") {
    const tightCtx = Math.max(MIN_CONTEXT, Math.min(idealCtx, 2048, spec.contextLength));
    const kv = kvCacheBytes(spec.kvBytesPerToken, tightCtx, "q8_0");
    if (weights + overhead + kv <= usableRam) {
      res.level = "runs-tight";
      res.status = "compatible";
      res.mode = "tight";
      res.kvCacheType = "q8_0";
      res.plannedContext = tightCtx;
      res.kvCacheBytes = kv;
      res.memoryNeededBytes = weights + overhead + kv;
      res.estimatedTokensPerSecond = estimateComputeTokensPerSecond(spec, hardware) * 0.65;
      res.label = levelLabel("runs-tight");
      res.summary = `Fits in RAM, but close to the limit. Context is reduced to ${tightCtx.toLocaleString()} tokens and the KV cache is quantized. Close other apps before loading.`;
      res.estimatedSpeedNote = `Rough estimate for a tight fit with ${suggestThreads(hardware)} threads. Memory pressure can reduce speed.`;
    }
  }

  // 3. Disk streaming. Only when the overflow is modest and storage is fast enough.
  if (res.level === "unsupported") {
    const streamCtx = Math.max(MIN_CONTEXT, Math.min(idealCtx, 2048, spec.contextLength));
    const kv = kvCacheBytes(spec.kvBytesPerToken, streamCtx, "q8_0");
    const streamBudget = planRam - overhead - kv;
    const storageType = hardware.storage.type;
    const readMBps = Math.max(40, hardware.storage.estimatedReadMBps || 0);
    const streamedBytes = Math.max(0, weights - Math.max(0, streamBudget));
    const ioEstimate = streamedBytes > 0 ? ((readMBps * 0.55) / (streamedBytes / MB)) : Infinity;
    const computeEstimate = estimateComputeTokensPerSecond(spec, hardware) * 0.75;
    const estimated = Math.min(ioEstimate, computeEstimate);
    const ratio = streamBudget > 0 ? weights / streamBudget : Infinity;

    const reasons: string[] = [];
    if (planRam < 2.4 * GB) {
      reasons.push(`Safe disk streaming needs at least 4 GB of RAM (about 2.4 GB of planned RAM). This device has ${formatGb(planRam)} of planned RAM.`);
    }
    if (storageType === "hdd") {
      reasons.push("Streaming needs an SSD or NVMe drive. This system's storage looks like a hard disk (HDD), which is too slow for token-by-token weight reads.");
    }
    if (streamBudget <= 0 || ratio > 2.5) {
      const needRam = weights / 2.5 + overhead + kv;
      reasons.push(`Weights are ${formatGb(weights)}. This device can keep up to ${formatGb(Math.max(0, streamBudget) * 2.5)} streamed on fast storage with its RAM budget; about ${formatGb(needRam)} of planned RAM is needed for safe streaming.`);
    }
    const minSpeed = 0.15;
    if (Number.isFinite(estimated) && estimated < minSpeed) {
      reasons.push(`Streaming would need to move about ${formatGb(Math.min(weights, streamedBytes))} from storage per token. At the detected storage speed this gives roughly ${estimated.toFixed(2)} tok/s, below the 0.15 tok/s minimum for usable chat.`);
    }

    if (reasons.length === 0) {
      res.level = "streams";
      res.status = "compatible";
      res.mode = "stream";
      res.kvCacheType = "q8_0";
      res.plannedContext = streamCtx;
      res.kvCacheBytes = kv;
      res.memoryNeededBytes = Math.max(0, Math.min(weights, Math.max(0, streamBudget))) + overhead + kv;
      res.estimatedTokensPerSecond = estimated;
      res.label = levelLabel("streams");
      res.summary = `Weights are ${formatGb(weights)}, more than the RAM budget. Light LLM will memory-map the file and page layers in from storage as inference runs. Expect slower tokens and constant disk reads.`;
      res.estimatedSpeedNote = `Rough streaming estimate from ~${Math.round(readMBps)} MB/s storage read speed and ${suggestThreads(hardware)} CPU threads. Real speed depends on SSD behaviour, page cache and file fragmentation.`;
    } else {
      res.reasons = reasons;
      res.label = "Not practical on this device";
      res.summary = reasons[0];
    }
  }

  // Disk space is a hard requirement. Keep hardware reasons when they exist.
  res.diskOk = hardware.storage.freeBytes >= res.requiredFreeBytes;
  if (!res.diskOk) {
    res.status = "unsupported";
    res.level = "unsupported";
    const diskReason = `Not enough free disk space: this variant needs ${formatGb(weights)}, and only ${formatGb(hardware.storage.freeBytes)} is free.`;
    res.reasons = [diskReason, ...res.reasons.filter((r) => !r.startsWith("Not enough free disk space"))];
    res.summary = diskReason;
    res.label = levelLabel(res.level, true);
  }

  if (res.status === "compatible" && res.diskOk && res.reasons.length > 0) {
    res.reasons = [];
  }
  return res;
}

/** Largest context that still fits the memory budget for the given execution mode. */
export function computeSafeMaxContext(
  spec: ModelSpec,
  hardware: HardwareInfo,
  mode: ExecutionMode,
  kvType: "q8_0" | "f16",
): number {
  const planRam = planningRamBytes(hardware);
  const usableRam = totalUsableRamBytes(hardware);
  const weights = spec.sizeBytes;
  const overhead = RUNTIME_OVERHEAD_BYTES;
  let budget: number;
  if (mode === "ram") {
    budget = planRam - weights - overhead;
  } else if (mode === "tight") {
    budget = usableRam - weights - overhead;
  } else {
    // During streaming, keep the KV cache small so resident memory stays predictable.
    return Math.max(MIN_CONTEXT, Math.min(spec.contextLength, 2048));
  }
  const perToken = Math.max(1, spec.kvBytesPerToken * (kvType === "q8_0" ? KV_Q8_FACTOR : 1));
  const raw = budget > 0 ? budget / perToken : 0;
  const aligned = Math.floor(raw / 256) * 256;
  return Math.max(MIN_CONTEXT, Math.min(spec.contextLength, aligned));
}

export interface ExecutionConfigOptions {
  installed?: InstalledModel[];
  contextOverride?: number | null;
  speculativeDecoding?: boolean;
}

/** Build a full execution plan for one model spec. */
export function buildExecutionConfig(
  spec: ModelSpec,
  hardware: HardwareInfo,
  options: ExecutionConfigOptions = {},
  extra: { catalogId?: string; variantId?: string } = {},
): ExecutionConfig {
  const compat = evaluateCompatibility(spec, hardware);
  const threads = suggestThreads(hardware);
  const notes: string[] = [];
  const optimizations: string[] = [];
  const contextOverride = typeof options.contextOverride === "number" && Number.isFinite(options.contextOverride) && options.contextOverride > 0
    ? Math.round(options.contextOverride)
    : null;

  if (compat.status !== "compatible") {
    return {
      modelId: spec.id,
      catalogId: extra.catalogId,
      variantId: extra.variantId,
      name: spec.name,
      quant: spec.quant,
      family: spec.family,
      level: "unsupported",
      mode: "none",
      threads,
      contextSize: 0,
      maxTokens: 0,
      kvCacheType: "q8_0",
      flashAttention: "auto",
      mmap: true,
      lazyMode: "auto",
      gpuLayers: 0,
      batchSize: 256,
      speculativeDecoding: false,
      modelMemoryBytes: spec.sizeBytes,
      kvCacheBytes: 0,
      totalEstimatedBytes: spec.sizeBytes + RUNTIME_OVERHEAD_BYTES,
      planningRamBytes: compat.planningRamBytes,
      optimizations,
      notes: [...compat.reasons, "This model is not offered for download or loading on this device."],
      contextClamped: false,
      requestedContextSize: contextOverride,
    };
  }

  const mode = compat.mode;
  const kvType = compat.kvCacheType;
  let context = compat.plannedContext;
  let contextClamped = false;
  const safeMax = computeSafeMaxContext(spec, hardware, mode, kvType);

  if (contextOverride != null) {
    const requestedRaw = Math.max(256, contextOverride);
    const allowed = Math.max(256, Math.min(spec.contextLength, safeMax));
    context = Math.max(256, Math.min(requestedRaw, allowed));
    contextClamped = context !== requestedRaw;
    if (contextClamped) {
      notes.push(`Requested context of ${requestedRaw.toLocaleString()} tokens was reduced to ${context.toLocaleString()} tokens to fit the memory budget.`);
    }
  }
  context = Math.max(256, Math.min(context, safeMax));

  const kv = kvCacheBytes(spec.kvBytesPerToken, context, kvType);
  const modelMemoryBytes = spec.sizeBytes;
  const totalEstimatedBytes = modelMemoryBytes + kv + RUNTIME_OVERHEAD_BYTES;

  // GPU offload only when llama.cpp found a working GPU backend. "auto" lets llama.cpp
  // fit as many layers as possible while leaving room for the context.
  const gpuLayers: "auto" | 0 = hardware.backend.type !== "cpu" && hardware.backend.type !== "unknown" ? "auto" : 0;

  const lazyMode: "auto" | true = mode === "ram" ? "auto" : true;
  const batchSize = mode === "stream" ? 128 : mode === "tight" ? 256 : 512;

  // Speculative decoding: only with a same-family draft that is small enough.
  let draft: InstalledModel | undefined;
  if (options.speculativeDecoding !== false) {
    draft = pickBestDraft(spec, options.installed ?? []);
    if (mode === "stream") {
      // Draft model and target both stream from disk; speculative decoding adds I/O and
      // is not a reliable win when weights do not fit in RAM.
      draft = undefined;
    }
  }

  const draftLabel = draft ? (draft.name.includes(draft.quant) ? draft.name : `${draft.name} ${draft.quant}`) : undefined;

  optimizations.push("Memory-mapped weights (mmap)");
  if (mode === "ram") {
    notes.push(`The model, KV cache and runtime fit inside the planned ${formatGb(compat.planningRamBytes)} RAM budget. Weights stay memory-mapped, so the OS can still reclaim cold pages if another app needs RAM.`);
  } else if (mode === "tight") {
    optimizations.push("Lazy tensor loading");
    optimizations.push("Context capped for headroom");
    notes.push(`Weights and KV cache nearly fill RAM. Context is capped at ${context.toLocaleString()} tokens and tensors are loaded on demand to leave headroom. Close other apps before loading.`);
  } else {
    optimizations.push("Demand-paged layer streaming (lazy mmap)");
    optimizations.push("Context capped for streaming");
    notes.push(`Weights are larger than the RAM budget. The file stays on disk and layers are paged in through mmap as each token is evaluated. Speed is limited by storage read speed; tokens arrive slower than when the model fits in RAM.`);
  }
  optimizations.push(kvType === "q8_0" ? "Q8_0 KV cache (about half of FP16)" : "FP16 KV cache");
  optimizations.push("Flash attention enabled when supported");
  optimizations.push(`${threads} CPU thread${threads === 1 ? "" : "s"} of ${hardware.cpu.threads} logical cores`);
  if (gpuLayers === "auto") optimizations.push(`GPU offload: auto (${hardware.backend.label})`);
  if (draftLabel) optimizations.push(`Speculative decoding with ${draftLabel}`);
  optimizations.push("Automatic context shift when the conversation fills the window");
  optimizations.push("Quantized weights kept on disk; no separate model copy in RAM");

  if (draftLabel) {
    notes.push(`${draftLabel} shares the tokenizer family and can draft tokens that the larger model verifies. Gains vary by prompt and may be small on CPU-only systems.`);
  }
  if (gpuLayers === "auto") {
    notes.push(`llama.cpp will offload as many layers as fit in GPU memory using ${hardware.backend.label}, and keep the rest on the CPU.`);
  } else {
    notes.push("No usable GPU backend was found. Everything runs on the CPU with llama.cpp's runtime CPU dispatch for this processor.");
  }

  return {
    modelId: spec.id,
    catalogId: extra.catalogId,
    variantId: extra.variantId,
    name: spec.name,
    quant: spec.quant,
    family: spec.family,
    level: compat.level,
    mode,
    threads,
    contextSize: context,
    maxTokens: Math.max(64, Math.min(512, Math.floor(context / 4))),
    kvCacheType: kvType,
    flashAttention: "auto",
    mmap: true,
    lazyMode,
    gpuLayers,
    batchSize,
    speculativeDecoding: Boolean(draft),
    draftModelId: draft?.id,
    draftModelName: draftLabel,
    modelMemoryBytes,
    kvCacheBytes: kv,
    totalEstimatedBytes,
    planningRamBytes: compat.planningRamBytes,
    optimizations,
    notes,
    contextClamped,
    requestedContextSize: contextOverride,
  };
}

/** Convenience helper for a catalog variant. */
export function configForCatalogVariant(
  model: CatalogModel,
  variant: CatalogVariant,
  hardware: HardwareInfo,
  options: ExecutionConfigOptions = {},
): ExecutionConfig {
  const spec = modelSpecFromCatalogVariant(model, variant);
  return buildExecutionConfig({ ...spec, id: variant.id }, hardware, options, { catalogId: model.id, variantId: variant.id });
}

/** Convenience helper for an installed model. */
export function configForInstalled(m: InstalledModel, hardware: HardwareInfo, options: ExecutionConfigOptions = {}): ExecutionConfig {
  const spec = specFromInstalled(m);
  return buildExecutionConfig(spec, hardware, { installed: options.installed, ...options }, { catalogId: m.catalogId ?? undefined, variantId: m.variantId ?? undefined });
}

function quantRecommendationPenalty(quant: string): number {
  // A larger model at an extreme quant is not automatically the better default.
  // These penalties keep the recommendation on a usable quality/size balance.
  if (quant === "IQ1_S" || quant === "IQ1_M") return -40;
  if (quant === "IQ2_XXS") return -30;
  if (quant === "Q2_K") return -14;
  if (quant === "Q2_K_L") return -12;
  if (quant === "IQ2_M" || quant === "UD-Q2_K_XL") return -9;
  if (quant === "Q3_K_M") return -2;
  if (quant === "Q3_K_XL" || quant === "UD-Q3_K_XL") return -1;
  return 0;
}

function recommendationScore(model: CatalogModel, variant: CatalogVariant): number {
  const quality = Math.min(variant.nominalBpw, 4.85) * 3 + quantPreference(variant.quant) + quantRecommendationPenalty(variant.quant);
  return Math.log10(Math.max(0.05, model.paramsB) + 0.05) * 100 + quality;
}

/** Best variant of a single model for this hardware (ignores other models). */
export function pickBestVariantForModel(
  model: CatalogModel,
  hardware: HardwareInfo,
): { variant: CatalogVariant; compatibility: VariantCompatibility } | null {
  const candidates: Array<{ variant: CatalogVariant; compatibility: VariantCompatibility; tier: number; score: number }> = [];
  for (const variant of model.variants) {
    const spec = modelSpecFromCatalogVariant(model, variant);
    const compatibility = evaluateCompatibility({ ...spec, id: variant.id }, hardware);
    if (compatibility.status !== "compatible") continue;
    const tier = compatibility.level === "runs-well" ? 0 : compatibility.level === "runs-tight" ? 1 : 2;
    candidates.push({ variant, compatibility, tier, score: recommendationScore(model, variant) });
  }
  if (!candidates.length) return null;
  const bestTier = Math.min(...candidates.map((c) => c.tier));
  const inTier = candidates.filter((c) => c.tier === bestTier);
  const best = inTier.reduce((a, b) => (b.score > a.score ? b : a));
  return { variant: best.variant, compatibility: best.compatibility };
}

/**
 * Pick the best model and quant for this machine.
 * Prefer the largest model that runs comfortably. Only fall back to tight fit, and then
 * to disk streaming, when nothing runs comfortably.
 */
export function recommendModel(hardware: HardwareInfo, installedIds: Set<string> = new Set()): RecommendedModel | null {
  interface Candidate {
    model: CatalogModel;
    variant: CatalogVariant;
    compat: VariantCompatibility;
    tier: number;
    score: number;
  }
  const tierOf = (level: CompatLevel): number => (level === "runs-well" ? 0 : level === "runs-tight" ? 1 : level === "streams" ? 2 : 9);
  // Note: pickBestVariantForModel already ignores variants that are not practical.
  const allCompat: Candidate[] = [];
  for (const model of CATALOG) {
    for (const variant of model.variants) {
      const spec = modelSpecFromCatalogVariant(model, variant);
      const compat = evaluateCompatibility({ ...spec, id: variant.id }, hardware);
      if (compat.status !== "compatible") continue;
      allCompat.push({ model, variant, compat, tier: tierOf(compat.level), score: recommendationScore(model, variant) });
    }
  }
  if (!allCompat.length) return null;

  // Default picks stay on a usable quality tier: 4-bit or higher. Very large 100B+
  // frontier models are also considered at lower bit-widths, but only when they are
  // practical on this machine (which the compatibility check already requires).
  const preferredPool = allCompat.filter((c) => c.variant.nominalBpw >= 4.0 || c.model.paramsB >= 100);
  const pool = preferredPool.length ? preferredPool : allCompat;

  // Best model in the best available fit tier.
  const bestTier = Math.min(...pool.map((c) => c.tier));
  const inTier = pool.filter((c) => c.tier === bestTier);
  const perModel = new Map<string, Candidate>();
  for (const c of inTier) {
    const prev = perModel.get(c.model.id);
    if (!prev || c.score > prev.score) perModel.set(c.model.id, c);
  }
  let chosen = [...perModel.values()].reduce((a, b) => (b.score > a.score ? b : a));

  // On a tight-fit tier, a smaller model that runs comfortably is usually the better
  // default. It is only worth using tight fit if it buys a meaningful size jump.
  if (chosen.tier === 1) {
    const comfortable = pool.filter((c) => c.tier === 0);
    if (comfortable.length) {
      const bestComfortable = comfortable.reduce((a, b) => (b.score > a.score ? b : a));
      if (chosen.model.paramsB < bestComfortable.model.paramsB * 1.8) chosen = bestComfortable;
    }
  }

  const spec = modelSpecFromCatalogVariant(chosen.model, chosen.variant);
  const installedList: InstalledModel[] = [];
  // No draft list here: recommendation is independent of optional installed drafts.
  const config = buildExecutionConfig({ ...spec, id: chosen.variant.id }, hardware, { installed: installedList }, { catalogId: chosen.model.id, variantId: chosen.variant.id });
  const kind = QUANT_META[chosen.variant.quant]?.kind ?? chosen.variant.kind;
  let reason: string;
  if (chosen.compat.level === "runs-well") {
    reason = `${chosen.model.name} at ${chosen.variant.quant} is the largest capable model that fits inside your RAM budget with room for context.`;
  } else if (chosen.compat.level === "runs-tight") {
    reason = `${chosen.model.name} at ${chosen.variant.quant} gives the most capability for your RAM. It is a tight fit, so context is reduced and other apps should be closed.`;
  } else {
    reason = `Nothing larger fits in RAM. ${chosen.model.name} at ${chosen.variant.quant} can stream from your ${hardware.storage.typeLabel} with an estimated ${chosen.compat.estimatedTokensPerSecond?.toFixed(2) ?? "low"} tok/s.`;
  }
  return {
    catalogId: chosen.model.id,
    variantId: chosen.variant.id,
    name: chosen.model.name,
    quant: chosen.variant.quant,
    kind,
    sizeBytes: chosen.variant.sizeBytes,
    paramsLabel: chosen.model.paramsLabel,
    level: chosen.compat.level,
    reason,
    compatibility: chosen.compat,
    config,
    installed: installedIds.has(chosen.variant.id),
  };
}
