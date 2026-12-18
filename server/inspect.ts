import fs from "node:fs";
import path from "node:path";
import { GgufInsights, readGgufFileInfo } from "node-llama-cpp";
import { paramsLabelFor } from "./engine.js";

export interface GgufInspection {
  /** First shard, or the file itself for single-file models. */
  primaryPath: string;
  /** Every shard that belongs to the model. */
  files: string[];
  sizeBytes: number;
  displayName: string;
  architecture: string;
  family: string;
  quant: string;
  paramsB: number;
  paramsLabel: string;
  contextLength: number;
  kvBytesPerToken: number;
  layers: number;
  warnings: string[];
}

const SHARD_RE = /^(.*)-(\d{5})-of-(\d{5})\.gguf$/i;

/** Resolve split GGUF shards that sit next to the given file. */
export function resolveGgufFiles(inputPath: string): { primaryPath: string; files: string[]; isSplit: boolean } {
  const resolved = path.resolve(inputPath);
  const base = path.basename(resolved);
  const match = base.match(SHARD_RE);
  if (!match) return { primaryPath: resolved, files: [resolved], isSplit: false };
  const dir = path.dirname(resolved);
  const prefix = match[1];
  const total = Number(match[3]);
  const files: string[] = [];
  for (let i = 1; i <= total; i++) {
    const name = `${prefix}-${String(i).padStart(5, "0")}-of-${String(total).padStart(5, "0")}.gguf`;
    files.push(path.join(dir, name));
  }
  return { primaryPath: files[0] ?? resolved, files, isSplit: true };
}

export function detectQuantFromName(name: string): string {
  const upper = name.toUpperCase();
  const patterns = [
    "UD-IQ1_S", "UD-IQ1_M", "UD-IQ2_XXS", "UD-IQ2_M", "UD-Q2_K_XL", "UD-Q3_K_XL", "UD-Q4_K_XL",
    "IQ1_S", "IQ1_M", "IQ2_XXS", "IQ2_XS", "IQ2_S", "IQ2_M", "Q2_K_L", "Q2_K", "Q3_K_S", "Q3_K_M", "Q3_K_L",
    "Q4_K_S", "Q4_K_M", "Q5_K_S", "Q5_K_M", "Q6_K", "Q8_0", "Q4_0", "Q4_1", "Q5_0", "Q5_1", "F16", "BF16", "F32",
  ];
  for (const p of patterns) {
    const re = new RegExp(`(?:^|[-_.])${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:[-_.]|$)`);
    if (re.test(upper)) {
      return p.startsWith("UD-") ? p : p === "Q2_K_L" ? "Q2_K_L" : p;
    }
  }
  return "GGUF";
}

function familyForArchitecture(arch: string): string {
  const a = arch.toLowerCase();
  if (a === "qwen2") return "qwen2.5";
  if (a === "qwen3") return "qwen3";
  return `gguf:${a}`;
}

/** Read GGUF metadata without loading the weights. */
export async function inspectGgufFile(inputPath: string): Promise<GgufInspection> {
  const resolved = path.resolve(inputPath);
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) throw new Error("That path is not a file.");
  if (!/\.gguf$/i.test(resolved)) throw new Error("Only .gguf model files can be imported.");

  const { primaryPath, files } = resolveGgufFiles(resolved);
  if (!fs.existsSync(primaryPath)) {
    throw new Error(`The first shard of this split model was not found next to the selected file: ${path.basename(primaryPath)}`);
  }
  let sizeBytes = 0;
  for (const f of files) {
    if (!fs.existsSync(f)) throw new Error(`Missing shard: ${path.basename(f)}. All shards must be in the same folder.`);
    sizeBytes += fs.statSync(f).size;
  }

  let info: Awaited<ReturnType<typeof readGgufFileInfo>>;
  try {
    info = await readGgufFileInfo(primaryPath, { spliceSplitFiles: true });
  } catch (err) {
    throw new Error(`Could not read GGUF metadata. The file may be incomplete or not a GGUF model. (${(err as Error)?.message?.slice(0, 180) ?? "parse error"})`);
  }

  let insights: GgufInsights | null = null;
  try {
    insights = await GgufInsights.from(info);
  } catch {
    insights = null;
  }

  const meta = info.metadata as unknown as {
    general?: { name?: string; architecture?: string; size_label?: string };
    [key: string]: unknown;
  };
  const archMeta = info.architectureMetadata as unknown as Record<string, unknown>;
  const arch = String(meta.general?.architecture ?? "unknown");
  if (arch === "unknown" && !insights) {
    throw new Error("This file does not contain a GGUF model architecture that llama.cpp can run.");
  }

  const totalParameters = (() => {
    try {
      if (insights) return Number(insights.totalParameters);
    } catch { /* ignore */ }
    return 0;
  })();
  // If the GGUF tensor table could not be inspected, fall back to file size at ~4.8 bits/weight.
  const paramsB = totalParameters > 0 ? totalParameters / 1e9 : Math.max(0.05, (sizeBytes * 8) / 4.85 / 1e9);

  const layers = (() => {
    const n = Number(archMeta.block_count);
    if (Number.isFinite(n) && n > 0) return n;
    try { return insights?.totalLayers ?? 0; } catch { return 0; }
  })();

  const attention = (archMeta.attention ?? {}) as Record<string, unknown>;
  const headCount = Number(attention.head_count ?? 0);
  const kvRaw = attention.head_count_kv ?? attention.head_count;
  const kvHeads = Array.isArray(kvRaw)
    ? Math.max(0, ...kvRaw.map((v) => Number(v) || 0))
    : Number(kvRaw ?? 0);
  const embeddingLength = Number(archMeta.embedding_length ?? 0);
  const keyLength = Number(attention.key_length ?? 0) || (headCount > 0 && embeddingLength > 0 ? embeddingLength / headCount : 0);
  const valueLength = Number(attention.value_length ?? 0) || keyLength;

  let kvBytesPerToken: number;
  if (arch.toLowerCase().startsWith("deepseek")) {
    // DeepSeek uses MLA: one compressed KV latent plus a decoupled RoPE key per layer.
    kvBytesPerToken = layers > 0 ? layers * (512 + 64) * 2 : 70272;
  } else if (layers > 0 && kvHeads > 0 && keyLength > 0 && valueLength > 0) {
    kvBytesPerToken = layers * kvHeads * (keyLength + valueLength) * 2;
  } else {
    kvBytesPerToken = Math.max(8192, paramsB * 8192);
  }
  // Keep absurd metadata from breaking the optimizer.
  kvBytesPerToken = Math.max(4096, Math.min(4 * 1024 * 1024, Math.round(kvBytesPerToken)));

  let contextLength = Number(archMeta.context_length) || 0;
  try { contextLength = Math.max(contextLength, insights?.trainContextSize ?? 0); } catch { /* ignore */ }
  if (!contextLength || contextLength < 512) contextLength = 4096;
  contextLength = Math.min(contextLength, 262144);

  const quant = detectQuantFromName(path.basename(primaryPath));
  const displayName = path.basename(primaryPath).replace(/-00001-of-\d{5}\.gguf$/i, "").replace(/\.gguf$/i, "");

  let warnings: string[] = [];
  try { warnings = insights?.getWarnings() ?? []; } catch { warnings = []; }

  return {
    primaryPath,
    files,
    sizeBytes,
    displayName,
    architecture: arch,
    family: familyForArchitecture(arch),
    quant,
    paramsB,
    paramsLabel: paramsLabelFor(paramsB),
    contextLength,
    kvBytesPerToken,
    layers,
    warnings: warnings.slice(0, 5),
  };
}
