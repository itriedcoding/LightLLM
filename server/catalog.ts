import type { CatalogModel, CatalogVariant, InstalledModel, ModelSpec, QuantKind } from "../shared/types.js";
import { variantId } from "../shared/types.js";
import { CATALOG_DATA } from "./catalog.generated.js";

interface QuantMeta {
  kind: QuantKind;
  bits: number;
  bpw: number;
  note?: string;
}

/**
 * Nominal bit width and bits-per-weight for each quant family.
 * Sizes shown in the UI always come from the real file listing, not from these values.
 */
export const QUANT_META: Record<string, QuantMeta> = {
  "UD-IQ1_S": { kind: "1-bit", bits: 1, bpw: 1.6, note: "Unsloth Dynamic 1-bit. Sensitive layers stay at higher precision than a plain 1-bit quant." },
  "UD-IQ1_M": { kind: "1.58-bit", bits: 1.58, bpw: 1.8, note: "Unsloth Dynamic 1.58-bit. Extreme compression with selected layers kept at higher precision." },
  "UD-IQ2_XXS": { kind: "2-bit", bits: 2, bpw: 2.1, note: "Unsloth Dynamic 2-bit at the smallest size. Use when memory is the hard limit." },
  "UD-IQ2_M": { kind: "2-bit", bits: 2, bpw: 2.7, note: "Unsloth Dynamic 2-bit with better quality than UD-IQ2_XXS." },
  IQ1_S: { kind: "1-bit", bits: 1, bpw: 1.56, note: "Lowest-bit format in llama.cpp. Expect a clear quality drop, especially on small models." },
  IQ1_M: { kind: "1.58-bit", bits: 1.58, bpw: 1.75, note: "Extreme compression. Noticeable quality loss; works best on larger models." },
  IQ2_XXS: { kind: "2-bit", bits: 2, bpw: 2.06, note: "Very aggressive 2-bit compression. Use only when memory is the hard limit." },
  IQ2_M: { kind: "2-bit", bits: 2, bpw: 2.7, note: "2-bit import quant. Better quality than IQ2_XXS at a slightly larger size." },
  Q2_K: { kind: "2-bit", bits: 2, bpw: 2.63, note: "Smallest classic K-quant. Noticeable quality loss, but a large size saving." },
  Q2_K_L: { kind: "2-bit", bits: 2, bpw: 2.9, note: "2-bit K-quant with higher-precision embeddings and output layers." },
  "UD-Q2_K_XL": { kind: "2-bit", bits: 2, bpw: 2.75, note: "Unsloth Dynamic 2-bit quant. Keeps sensitive layers at higher precision." },
  Q3_K_M: { kind: "3-bit", bits: 3, bpw: 3.91, note: "3-bit K-quant. A good compromise when RAM is tight." },
  Q3_K_XL: { kind: "3-bit", bits: 3, bpw: 4.2, note: "Dynamic 3-bit quant with selected layers kept at higher precision." },
  "UD-Q3_K_XL": { kind: "3-bit", bits: 3, bpw: 4.15, note: "Unsloth Dynamic 3-bit quant with selected layers kept at higher precision." },
  Q4_K_M: { kind: "4-bit", bits: 4, bpw: 4.85, note: "The usual quality/size sweet spot. Recommended when it fits in RAM." },
  "UD-Q4_K_XL": { kind: "4-bit", bits: 4, bpw: 4.95, note: "Unsloth Dynamic 4-bit quant. Slightly larger than Q4_K_M with better accuracy." },
  Q5_K_M: { kind: "5-bit", bits: 5, bpw: 5.67, note: "High quality. Use when you have RAM to spare." },
  Q6_K: { kind: "6-bit", bits: 6, bpw: 6.56, note: "Very close to the original model quality." },
  Q8_0: { kind: "8-bit", bits: 8, bpw: 8.5, note: "Near-lossless. The largest variants; use when RAM and disk allow." },
};

interface ModelMeta {
  name: string;
  paramsB: number;
  activeParamsB: number;
  paramsLabel: string;
  family: string;
  license: string;
  contextLength: number;
  kvBytesPerToken: number;
  description: string;
  highlights: string[];
}

const MODEL_META: Record<string, ModelMeta> = {
  "smollm2-135m": {
    name: "SmolLM2 135M Instruct",
    paramsB: 0.135,
    activeParamsB: 0.135,
    paramsLabel: "135M",
    family: "smollm2",
    license: "Apache-2.0",
    contextLength: 8192,
    kvBytesPerToken: 23040,
    description: "The smallest useful chat model in the library. Starts fast and runs on almost anything, including 2 GB systems. Best for quick tests and simple tasks.",
    highlights: ["Runs on 2 GB RAM", "Tiny download", "Very fast on old CPUs"],
  },
  "qwen2.5-0.5b": {
    name: "Qwen2.5 0.5B Instruct",
    paramsB: 0.494,
    activeParamsB: 0.494,
    paramsLabel: "0.5B",
    family: "qwen2.5",
    license: "Apache-2.0",
    contextLength: 32768,
    kvBytesPerToken: 12288,
    description: "A compact multilingual assistant with strong instruction following for its size. A good default on 2–4 GB machines and a fast draft model for larger Qwen2.5 models.",
    highlights: ["Good default for 2–4 GB", "Multilingual", "Draft model for Qwen2.5"],
  },
  "qwen2.5-1.5b": {
    name: "Qwen2.5 1.5B Instruct",
    paramsB: 1.54,
    activeParamsB: 1.54,
    paramsLabel: "1.5B",
    family: "qwen2.5",
    license: "Apache-2.0",
    contextLength: 32768,
    kvBytesPerToken: 28672,
    description: "A step up in reasoning and writing quality while still fitting comfortably in 4 GB of RAM. Works well for summaries, simple coding help and everyday questions.",
    highlights: ["Fits 4 GB RAM at 4-bit", "Good writing quality", "Draft model for Qwen2.5"],
  },
  "qwen2.5-3b": {
    name: "Qwen2.5 3B Instruct",
    paramsB: 3.09,
    activeParamsB: 3.09,
    paramsLabel: "3B",
    family: "qwen2.5",
    license: "Qwen license",
    contextLength: 32768,
    kvBytesPerToken: 36864,
    description: "A capable small model that fits in 4 GB RAM with a 4-bit quant. A strong choice for older laptops that need better answers than a 1B model can give.",
    highlights: ["Recommended for 4 GB", "Fits 4 GB RAM at 4-bit", "Solid reasoning for its size"],
  },
  "qwen2.5-7b": {
    name: "Qwen2.5 7B Instruct",
    paramsB: 7.62,
    activeParamsB: 7.62,
    paramsLabel: "7B",
    family: "qwen2.5",
    license: "Apache-2.0",
    contextLength: 32768,
    kvBytesPerToken: 57344,
    description: "The established everyday workhorse. At 4-bit it fits in 8 GB of RAM; on smaller machines, 2-bit and 3-bit variants let an SSD stream it layer by layer.",
    highlights: ["Recommended for 8 GB", "Strong general capability", "1.5B model can draft for it"],
  },
  "phi-3.5-mini": {
    name: "Phi-3.5 mini Instruct",
    paramsB: 3.82,
    activeParamsB: 3.82,
    paramsLabel: "3.8B",
    family: "phi3",
    license: "MIT",
    contextLength: 131072,
    kvBytesPerToken: 393216,
    description: "Microsoft's compact model with strong reasoning and coding for its size. Its larger KV cache means context length matters on low-memory systems.",
    highlights: ["Very strong reasoning at 4-bit", "Long context support", "Larger KV cache"],
  },
  "mistral-7b": {
    name: "Mistral 7B Instruct v0.3",
    paramsB: 7.25,
    activeParamsB: 7.25,
    paramsLabel: "7B",
    family: "mistral",
    license: "Apache-2.0",
    contextLength: 32768,
    kvBytesPerToken: 131072,
    description: "A dependable open 7B model with a permissive license. The library includes 1-bit and 1.58-bit variants for extreme RAM limits, up to near-lossless 8-bit.",
    highlights: ["Full range of 1-bit to 8-bit quants", "Apache-2.0 license", "Good long-context writing"],
  },
  "qwen2.5-14b": {
    name: "Qwen2.5 14B Instruct",
    paramsB: 14.77,
    activeParamsB: 14.77,
    paramsLabel: "14B",
    family: "qwen2.5",
    license: "Apache-2.0",
    contextLength: 32768,
    kvBytesPerToken: 196608,
    description: "Noticeably stronger reasoning and coding than 7B. Fits comfortably in 16 GB RAM at 4-bit; lower-bit variants can run with partial streaming on an SSD.",
    highlights: ["Recommended for 16 GB", "Strong reasoning and coding", "Fits in RAM at 4-bit"],
  },
  "qwen2.5-32b": {
    name: "Qwen2.5 32B Instruct",
    paramsB: 32.76,
    activeParamsB: 32.76,
    paramsLabel: "32B",
    family: "qwen2.5",
    license: "Apache-2.0",
    contextLength: 32768,
    kvBytesPerToken: 262144,
    description: "A high-quality dense model for 32 GB workstations. On 8 GB systems only aggressive 2-bit variants with SSD streaming are practical; on 16 GB, IQ2_XXS fits tightly with a short context.",
    highlights: ["Recommended for 32 GB", "High-quality answers", "IQ2_XXS fits tightly on 16 GB"],
  },
  "qwen2.5-72b": {
    name: "Qwen2.5 72B Instruct",
    paramsB: 72.7,
    activeParamsB: 72.7,
    paramsLabel: "72B",
    family: "qwen2.5",
    license: "Qwen license",
    contextLength: 32768,
    kvBytesPerToken: 327680,
    description: "A large dense model with excellent reasoning. From 1.58-bit to 4-bit, it needs around 32 GB of RAM to fit, or a fast NVMe drive and 16–24 GB of RAM to stream. Lower-bit variants trade quality for a smaller footprint.",
    highlights: ["Large-model quality", "1.58-bit to 4-bit variants", "Streams from fast NVMe on 16–24 GB"],
  },
  "qwen3-0.6b": {
    name: "Qwen3 0.6B",
    paramsB: 0.752,
    activeParamsB: 0.752,
    paramsLabel: "0.6B",
    family: "qwen3",
    license: "Apache-2.0",
    contextLength: 40960,
    kvBytesPerToken: 114688,
    description: "The smallest Qwen3 model. Useful on low-memory systems and as a speculative draft model for larger Qwen3 models in this library.",
    highlights: ["Draft model for Qwen3", "Runs in 2 GB RAM", "Supports thinking mode"],
  },
  "qwen3-8b": {
    name: "Qwen3 8B",
    paramsB: 8.19,
    activeParamsB: 8.19,
    paramsLabel: "8B",
    family: "qwen3",
    license: "Apache-2.0",
    contextLength: 40960,
    kvBytesPerToken: 147456,
    description: "Qwen3's 8B model with stronger reasoning than Qwen2.5 7B. Dynamic 1.58-bit, 2-bit, 3-bit and 4-bit variants make it usable from 8 GB up to 16 GB RAM.",
    highlights: ["Dynamic 1.58-bit to 8-bit quants", "Fits 8 GB at 2–3-bit", "0.6B can draft for it"],
  },
  "qwen3-32b": {
    name: "Qwen3 32B",
    paramsB: 32.76,
    activeParamsB: 32.76,
    paramsLabel: "32B",
    family: "qwen3",
    license: "Apache-2.0",
    contextLength: 40960,
    kvBytesPerToken: 262144,
    description: "A strong dense 32B model. Dynamic low-bit variants down to 1.58-bit make it possible to fit in 16 GB of RAM; 32 GB is recommended for 4-bit or higher quality.",
    highlights: ["Dynamic 1.58-bit variants", "Fits 16 GB at low bit-widths", "Recommended for 32 GB"],
  },
  "qwen3-235b": {
    name: "Qwen3 235B A22B",
    paramsB: 235,
    activeParamsB: 22,
    paramsLabel: "235B · A22B",
    family: "qwen3",
    license: "Apache-2.0",
    contextLength: 40960,
    kvBytesPerToken: 192512,
    description: "A 235B-parameter mixture-of-experts model that activates 22B parameters per token. Even at 2-bit it is about 88 GB on disk. It is only practical on workstations with about 128 GB of RAM, or with 112 GB+ of RAM and a very fast NVMe drive for streaming. Light LLM does not offer it on smaller machines.",
    highlights: ["100B+ parameter MoE", "22B active per token", "Needs ~128 GB RAM, or 112 GB+ and very fast NVMe"],
  },
  "deepseek-r1": {
    name: "DeepSeek-R1 671B",
    paramsB: 671,
    activeParamsB: 37,
    paramsLabel: "671B · A37B",
    family: "deepseek-r1",
    license: "MIT",
    contextLength: 65536,
    kvBytesPerToken: 70272,
    description: "The full DeepSeek-R1 reasoning model at extreme 1.58–2-bit compression. Even the smallest variant is about 140 GB on disk. It needs roughly 192 GB of RAM or more, plus a large NVMe drive, to stream. Not practical on consumer laptops, and Light LLM will say so.",
    highlights: ["671B parameter MoE", "37B active per token", "Needs ~192 GB RAM and a large NVMe drive"],
  },
};

const MODEL_ORDER = [
  "smollm2-135m",
  "qwen2.5-0.5b",
  "qwen2.5-1.5b",
  "qwen2.5-3b",
  "qwen3-0.6b",
  "qwen2.5-7b",
  "mistral-7b",
  "phi-3.5-mini",
  "qwen3-8b",
  "qwen2.5-14b",
  "qwen2.5-32b",
  "qwen3-32b",
  "qwen2.5-72b",
  "qwen3-235b",
  "deepseek-r1",
];

function sortVariants(a: CatalogVariant, b: CatalogVariant): number {
  if (a.sizeBytes !== b.sizeBytes) return a.sizeBytes - b.sizeBytes;
  return a.quant.localeCompare(b.quant);
}

function buildCatalog(): CatalogModel[] {
  const catalog: CatalogModel[] = [];
  for (const id of MODEL_ORDER) {
    const meta = MODEL_META[id];
    const data = CATALOG_DATA[id];
    if (!meta || !data) continue;
    const variants: CatalogVariant[] = [];
    for (const v of data.variants) {
      const qm = QUANT_META[v.quant];
      if (!qm) continue;
      variants.push({
        id: variantId(id, v.quant),
        catalogId: id,
        quant: v.quant,
        kind: qm.kind,
        label: v.quant,
        bits: qm.bits,
        nominalBpw: qm.bpw,
        effectiveBpw: (v.sizeBytes * 8) / (meta.paramsB * 1e9),
        sizeBytes: v.sizeBytes,
        files: v.files,
        note: qm.note,
        });
    }
    variants.sort(sortVariants);
    catalog.push({
      id,
      name: meta.name,
      paramsB: meta.paramsB,
      activeParamsB: meta.activeParamsB,
      paramsLabel: meta.paramsLabel,
      family: meta.family,
      repo: data.repo,
      license: meta.license,
      contextLength: meta.contextLength,
      kvBytesPerToken: meta.kvBytesPerToken,
      description: meta.description,
      highlights: meta.highlights,
      variants,
    });
  }
  return catalog;
}

export const CATALOG: CatalogModel[] = buildCatalog();

const CATALOG_BY_ID = new Map(CATALOG.map((m) => [m.id, m]));

export function getCatalogModel(id: string): CatalogModel | undefined {
  return CATALOG_BY_ID.get(id);
}

export function findVariant(variantIdOrCatalogQuant: string): { model: CatalogModel; variant: CatalogVariant } | undefined {
  for (const model of CATALOG) {
    const v = model.variants.find((x) => x.id === variantIdOrCatalogQuant);
    if (v) return { model, variant: v };
  }
  return undefined;
}

/** Build an estimate spec for an installed library model. */
export function modelSpecFromCatalogVariant(model: CatalogModel, variant: CatalogVariant): ModelSpec {
  return {
    id: variant.id,
    name: model.name,
    paramsB: model.paramsB,
    activeParamsB: model.activeParamsB,
    family: model.family,
    contextLength: model.contextLength,
    kvBytesPerToken: model.kvBytesPerToken,
    sizeBytes: variant.sizeBytes,
    quant: variant.quant,
  };
}

export function specFromInstalled(m: InstalledModel): ModelSpec {
  return {
    id: m.id,
    name: m.name,
    paramsB: m.paramsB,
    activeParamsB: m.activeParamsB,
    family: m.family,
    contextLength: m.contextLength,
    kvBytesPerToken: m.kvBytesPerToken,
    sizeBytes: m.sizeBytes,
    quant: m.quant,
  };
}

/** URL used to download one file of a catalog variant from Hugging Face. */
export function huggingFaceFileUrl(repo: string, filePath: string): string {
  const encoded = filePath.split("/").map(encodeURIComponent).join("/");
  return `https://huggingface.co/${repo}/resolve/main/${encoded}?download=true`;
}

/** Draft models can only help when they share a tokenizer family with the target. */
export function isDraftCompatible(target: ModelSpec, draft: InstalledModel): boolean {
  if (draft.id === target.id) return false;
  if (draft.family !== target.family) return false;
  if (draft.paramsB >= target.paramsB) return false;
  // Keep drafts small enough that drafting is cheaper than verifying.
  return draft.paramsB <= Math.min(1.0, Math.max(0.2, target.paramsB * 0.4));
}

/** Order draft choices: prefer 4-bit (better acceptance), then smaller files. */
export function pickBestDraft(target: ModelSpec, installed: InstalledModel[]): InstalledModel | undefined {
  const candidates = installed.filter((m) => isDraftCompatible(target, m) && m.exists !== false);
  if (!candidates.length) return undefined;
  candidates.sort((a, b) => {
    const a4 = /(^|-)Q4/.test(a.quant) ? 0 : 1;
    const b4 = /(^|-)Q4/.test(b.quant) ? 0 : 1;
    if (a4 !== b4) return a4 - b4;
    return a.sizeBytes - b.sizeBytes;
  });
  return candidates[0];
}
