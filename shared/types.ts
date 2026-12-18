// Types shared by the Light LLM server and web client.

export type NavView = "chat" | "models" | "hardware" | "performance" | "api" | "settings";

/* ------------------------------------------------------------------ */
/* Catalog                                                             */
/* ------------------------------------------------------------------ */

export interface CatalogFile {
  path: string;
  size: number;
  sha256: string;
}

export type QuantKind = "1-bit" | "1.58-bit" | "2-bit" | "3-bit" | "4-bit" | "5-bit" | "6-bit" | "8-bit";

export interface CatalogVariant {
  /** Stable id: `${catalogId}:${quant}` */
  id: string;
  catalogId: string;
  quant: string;
  kind: QuantKind;
  /** Short human label, e.g. "Q4_K_M · 4-bit" */
  label: string;
  /** Nominal bit width of the quant family (1, 1.58, 2, ...). */
  bits: number;
  /** Nominal bits per weight for the quant family. */
  nominalBpw: number;
  /** Actual effective bits per weight for this model file. */
  effectiveBpw: number;
  sizeBytes: number;
  files: CatalogFile[];
  note?: string;
}

export interface CatalogModel {
  id: string;
  name: string;
  paramsB: number;
  /** Active parameters per token for MoE models; equal to paramsB for dense models. */
  activeParamsB: number;
  paramsLabel: string;
  family: string;
  repo: string;
  license: string;
  contextLength: number;
  /** Approximate FP16 KV cache bytes per token for this architecture. */
  kvBytesPerToken: number;
  description: string;
  highlights: string[];
  variants: CatalogVariant[];
}

export function variantId(catalogId: string, quant: string): string {
  return `${catalogId}:${quant}`;
}

/* ------------------------------------------------------------------ */
/* Hardware                                                            */
/* ------------------------------------------------------------------ */

export interface CpuInfo {
  manufacturer: string;
  brand: string;
  architecture: string;
  cores: number;
  physicalCores: number;
  threads: number;
  speedGhz: number;
  flags: string[];
  features: {
    sse42: boolean;
    avx: boolean;
    avx2: boolean;
    fma: boolean;
    avx512: boolean;
    neon: boolean;
    hypervisor: boolean;
  };
}

export interface MemoryInfo {
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
  /** RAM the optimizer is allowed to plan with. */
  planningBudgetBytes: number;
}

export interface GpuInfo {
  name: string;
  vendor: string;
  vramBytes: number | null;
  integrated: boolean;
  source: "system" | "backend" | "nvidia-smi";
}

export interface BackendInfo {
  type: "cpu" | "cuda" | "vulkan" | "metal" | "unknown";
  label: string;
  buildType: string | null;
  llamaVersion: string | null;
  cpuMathCores: number | null;
  maxThreads: number | null;
  supportsMmap: boolean | null;
  supportsGpuOffloading: boolean | null;
  error?: string;
}

export interface StorageInfo {
  modelsPath: string;
  freeBytes: number;
  totalBytes: number;
  type: "nvme" | "ssd" | "hdd" | "unknown";
  typeLabel: string;
  measuredWriteMBps: number | null;
  estimatedReadMBps: number;
  measuredAt: number | null;
}

export interface HardwareInfo {
  detectedAt: number;
  platform: "linux" | "darwin" | "win32" | "other";
  os: {
    platform: string;
    distro: string;
    release: string;
    arch: string;
    hostname: string;
  };
  cpu: CpuInfo;
  memory: MemoryInfo;
  gpus: GpuInfo[];
  backend: BackendInfo;
  storage: StorageInfo;
  tier: "2gb" | "4gb" | "8gb" | "16gb" | "32gb+";
  tierLabel: string;
}

/* ------------------------------------------------------------------ */
/* Optimizer                                                           */
/* ------------------------------------------------------------------ */

/** The minimum information the optimizer needs about a model. */
export interface ModelSpec {
  id: string;
  name: string;
  paramsB: number;
  activeParamsB: number;
  family: string;
  contextLength: number;
  kvBytesPerToken: number;
  sizeBytes: number;
  quant: string;
}

export type CompatLevel = "runs-well" | "runs-tight" | "streams" | "unsupported";
export type ExecutionMode = "ram" | "tight" | "stream" | "none";

export interface VariantCompatibility {
  level: CompatLevel;
  status: "compatible" | "unsupported";
  label: string;
  mode: ExecutionMode;
  summary: string;
  reasons: string[];
  weightsBytes: number;
  kvCacheBytes: number;
  memoryNeededBytes: number;
  planningRamBytes: number;
  totalRamBytes: number;
  kvCacheType: "q8_0" | "f16";
  plannedContext: number;
  estimatedTokensPerSecond: number | null;
  estimatedSpeedNote: string;
  diskOk: boolean;
  requiredFreeBytes: number;
  freeDiskBytes: number;
}

export interface ExecutionConfig {
  /** Installed model id. */
  modelId: string;
  catalogId?: string;
  variantId?: string;
  name: string;
  quant: string;
  family: string;
  level: CompatLevel;
  mode: ExecutionMode;
  threads: number;
  contextSize: number;
  maxTokens: number;
  kvCacheType: "q8_0" | "f16";
  flashAttention: "auto";
  mmap: true;
  lazyMode: "auto" | true | false;
  gpuLayers: "auto" | 0;
  batchSize: number;
  speculativeDecoding: boolean;
  draftModelId?: string;
  draftModelName?: string;
  modelMemoryBytes: number;
  kvCacheBytes: number;
  totalEstimatedBytes: number;
  planningRamBytes: number;
  optimizations: string[];
  notes: string[];
  /** True when a user-requested context length was reduced to fit memory. */
  contextClamped: boolean;
  requestedContextSize: number | null;
}

export interface RecommendedModel {
  catalogId: string;
  variantId: string;
  name: string;
  quant: string;
  kind: QuantKind;
  sizeBytes: number;
  paramsLabel: string;
  level: CompatLevel;
  reason: string;
  compatibility: VariantCompatibility;
  config: ExecutionConfig;
  installed: boolean;
}

export interface OptimizeResponse {
  hardware: HardwareInfo;
  recommendation: RecommendedModel | null;
  config: ExecutionConfig | null;
  savedAt: number;
}

/* ------------------------------------------------------------------ */
/* Models, downloads, engine                                           */
/* ------------------------------------------------------------------ */

export interface ModelVariantView extends CatalogVariant {
  compatibility: VariantCompatibility;
  installed: boolean;
}

export interface ModelView extends CatalogModel {
  variants: ModelVariantView[];
  bestVariantId: string | null;
  recommended: boolean;
  installed: boolean;
  installedVariantCount: number;
}

export interface InstalledModel {
  id: string;
  catalogId: string | null;
  variantId: string | null;
  name: string;
  family: string;
  quant: string;
  paramsB: number;
  activeParamsB: number;
  kvBytesPerToken: number;
  contextLength: number;
  sizeBytes: number;
  path: string;
  /** Every file that belongs to this model. The first file is the primary file. */
  files: string[];
  source: "catalog" | "imported";
  copied: boolean;
  architecture: string | null;
  createdAt: number;
  exists?: boolean;
}

export interface ModelsResponse {
  models: ModelView[];
  installed: InstalledModel[];
  downloads: DownloadJob[];
  recommendation: RecommendedModel | null;
  effectiveModelsDir: string;
  lastOptimizedAt: number | null;
}

export type DownloadStatus = "queued" | "downloading" | "paused" | "verifying" | "error";

export interface DownloadJob {
  id: string;
  catalogId: string;
  variantId: string;
  modelName: string;
  quant: string;
  status: DownloadStatus;
  bytesTotal: number;
  bytesDownloaded: number;
  /** Bytes per second, smoothed over the last few seconds. */
  speedBps: number;
  etaSeconds: number | null;
  currentFile: string;
  fileIndex: number;
  filesTotal: number;
  error?: string;
  createdAt: number;
  updatedAt: number;
}

export interface LoadedModelInfo {
  id: string;
  name: string;
  quant: string;
  paramsLabel: string;
  catalogId: string | null;
  family: string;
  loadedAt: number;
  loadTimeMs: number;
  config: ExecutionConfig;
  actual: {
    contextSize: number;
    threads: number;
    kvCacheKeyType: string;
    kvCacheValueType: string;
    flashAttention: string;
    gpuLayers: number;
    gpuBackend: string;
    useMmap: boolean;
    lazyMode: string;
    modelMemoryBytes: number;
    contextMemoryBytes: number;
    trainContextSize: number;
    architecture: string;
    recovered: boolean;
    recoveryNote?: string;
    draftModelName?: string;
    speculativeAccepted?: number;
  };
}

export type EngineStatus = "idle" | "loading" | "ready" | "generating" | "error";

export interface EngineState {
  status: EngineStatus;
  model: LoadedModelInfo | null;
  loadProgress: number;
  loadStage: string;
  error: string | null;
  busy: boolean;
  stopRequested: boolean;
  backend: BackendInfo;
  lastGeneration: MessageStats | null;
  live: {
    tokens: number;
    tokensPerSecond: number;
    startedAt: number | null;
  } | null;
}

/* ------------------------------------------------------------------ */
/* Conversations and chat                                              */
/* ------------------------------------------------------------------ */

export interface Conversation {
  id: string;
  title: string;
  modelId: string | null;
  systemPrompt: string | null;
  temperature: number | null;
  topP: number | null;
  topK: number | null;
  maxTokens: number | null;
  contextSize: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface ConversationSummary extends Conversation {
  messageCount: number;
  preview: string;
}

export interface MessageStats {
  promptTokens: number;
  outputTokens: number;
  tokensPerSecond: number;
  timeToFirstTokenMs: number;
  totalMs: number;
  contextUsed: number;
  contextSize: number;
  kvCacheBytes: number;
  modelId: string;
  modelName: string;
  quant: string;
  stopReason: string;
  draftModelName?: string;
  speculativeUsed?: number;
}

export interface Message {
  id: string;
  conversationId: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  stats: MessageStats | null;
}

export interface ChatCompletionMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** Request body for POST /api/chat/stream. */
export interface ChatStreamRequest {
  conversationId: string;
  /** Required unless regenerate is true. */
  content?: string;
  regenerate?: boolean;
  modelId?: string;
}

export type ChatStreamEvent =
  | { type: "status"; stage: "loading" | "generating" | "recovering"; message: string; progress?: number; modelId?: string }
  | { type: "token"; text: string }
  | { type: "done"; conversation: Conversation; messages: Message[]; userMessage?: Message; assistantMessage?: Message; stats: MessageStats }
  | { type: "error"; message: string; code?: string };

/* ------------------------------------------------------------------ */
/* Performance                                                         */
/* ------------------------------------------------------------------ */

export interface SystemMetrics {
  timestamp: number;
  memory: { totalBytes: number; usedBytes: number; availableBytes: number; usagePercent: number };
  cpu: { usagePercent: number; cores: number };
  gpu: { available: boolean; label: string; usagePercent: number | null; vramUsedBytes: number | null; vramTotalBytes: number | null };
  disk: { freeBytes: number; totalBytes: number; usagePercent: number; readMBps: number | null; writeMBps: number | null; typeLabel: string };
}

export interface PerformanceMetrics {
  system: SystemMetrics;
  engine: {
    status: EngineStatus;
    loadProgress: number;
    loadStage: string;
    modelName: string | null;
    quant: string | null;
    backend: string;
    contextSize: number;
    contextUsed: number;
    kvCacheBytes: number;
    activeOptimizations: string[];
    liveTokens: number;
    liveTokensPerSecond: number;
    lastGeneration: MessageStats | null;
  };
}

export interface BenchmarkRun {
  modelId: string;
  name: string;
  quant: string;
  paramsLabel: string;
  threads: number;
  contextSize: number;
  kvCacheType: "q8_0" | "f16";
  mode: ExecutionMode;
  speculativeDecoding: boolean;
  draftModelName?: string;
  loadMs: number;
  promptTokens: number;
  outputTokens: number;
  timeToFirstTokenMs: number;
  tokensPerSecond: number;
  totalMs: number;
  contextUsed: number;
  outputPreview: string;
  error?: string;
}

export interface BenchmarkRecord {
  id: string;
  createdAt: number;
  prompt: string;
  maxTokens: number;
  results: BenchmarkRun[];
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export type ContextSetting = number | null;

export interface PublicSettings {
  systemPrompt: string;
  temperature: number;
  topP: number;
  topK: number;
  repeatPenalty: number;
  maxTokens: number;
  defaultContextSize: ContextSetting;
  apiPort: number;
  effectivePort: number;
  /** Address the server actually listens on (LIGHTLLM_HOST or 0.0.0.0). */
  bindHost: string;
  apiAuthEnabled: boolean;
  apiKey: string;
  hasHfToken: boolean;
  hfTokenHint: string;
  modelsDir: string;
  effectiveModelsDir: string;
  onboardingComplete: boolean;
  speculativeDecoding: boolean;
  lastOptimizedAt: number | null;
  restartRequired: boolean;
}

export interface SettingsPatch {
  systemPrompt?: string;
  temperature?: number;
  topP?: number;
  topK?: number;
  repeatPenalty?: number;
  maxTokens?: number;
  defaultContextSize?: ContextSetting;
  apiPort?: number;
  apiAuthEnabled?: boolean;
  hfToken?: string;
  clearHfToken?: boolean;
  modelsDir?: string;
  onboardingComplete?: boolean;
  speculativeDecoding?: boolean;
}

export interface GenerationOptions {
  systemPrompt: string;
  temperature: number;
  topP: number;
  topK: number;
  repeatPenalty: number;
  maxTokens: number;
  contextSize: ContextSetting;
}

/* ------------------------------------------------------------------ */
/* Shared formatting helpers (safe on both server and client)          */
/* ------------------------------------------------------------------ */

export function formatBytes(bytes: number | null | undefined, decimals = 2): string {
  if (bytes == null || !Number.isFinite(bytes)) return "—";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  const fixed = i === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : decimals;
  return `${value.toFixed(fixed)} ${units[i]}`;
}

export function formatSpeed(tokensPerSecond: number | null | undefined): string {
  if (tokensPerSecond == null || !Number.isFinite(tokensPerSecond)) return "—";
  if (tokensPerSecond >= 100) return `${tokensPerSecond.toFixed(0)} tok/s`;
  if (tokensPerSecond >= 10) return `${tokensPerSecond.toFixed(1)} tok/s`;
  return `${tokensPerSecond.toFixed(2)} tok/s`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "—";
  if (seconds < 1) return "<1s";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export const COMPAT_LABELS: Record<CompatLevel, string> = {
  "runs-well": "Runs well",
  "runs-tight": "Runs, tight fit",
  streams: "Disk streaming",
  unsupported: "Not practical",
};
