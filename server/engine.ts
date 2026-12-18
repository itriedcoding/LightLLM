import {
  DraftSequenceTokenPredictor,
  getLlama,
  GgmlType,
  LlamaChatSession,
  LlamaLogLevel,
  type ChatHistoryItem,
  type Llama,
  type LlamaContext,
  type LlamaContextSequence,
  type LlamaModel,
} from "node-llama-cpp";
import fs from "node:fs";
import type {
  BackendInfo,
  ChatCompletionMessage,
  EngineState,
  ExecutionConfig,
  InstalledModel,
  LoadedModelInfo,
  MessageStats,
} from "../shared/types.js";
import { isDraftCompatible, specFromInstalled } from "./catalog.js";
import { getInstalled, listInstalled } from "./db.js";
import { kvCacheBytes as computeKvCacheBytes } from "./optimizer.js";

export class EngineError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "engine_error") {
    super(message);
    this.name = "EngineError";
    this.status = status;
    this.code = code;
  }
}

interface LoadedRuntime {
  installed: InstalledModel;
  config: ExecutionConfig;
  model: LlamaModel;
  context: LlamaContext;
  sequence: LlamaContextSequence;
  session: LlamaChatSession;
  draftModel?: LlamaModel;
  draftContext?: LlamaContext;
  loadedAt: number;
  loadTimeMs: number;
  recovered: boolean;
  recoveryNote?: string;
  actual: LoadedModelInfo["actual"];
}

export interface GenerateParams {
  systemPrompt: string;
  /** OpenAI-style history, including system messages and the final user message. */
  messages: ChatCompletionMessage[];
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  topK?: number;
  repeatPenalty?: number;
  seed?: number;
  signal?: AbortSignal;
  onToken?: (text: string) => void;
}

export interface GenerateResult {
  text: string;
  stats: MessageStats;
  stopReason: string;
  aborted: boolean;
}

export interface EmbeddingResult {
  vectors: number[][];
  promptTokens: number;
  dimensions: number;
}

const PLACEHOLDER_BACKEND: BackendInfo = {
  type: "unknown",
  label: "Starting inference backend…",
  buildType: null,
  llamaVersion: null,
  cpuMathCores: null,
  maxThreads: null,
  supportsMmap: null,
  supportsGpuOffloading: null,
};

function backendFromLlama(llama: Llama): BackendInfo {
  const gpu = llama.gpu;
  const type: BackendInfo["type"] = gpu === false || gpu == null ? "cpu" : gpu;
  const label =
    type === "metal" ? "Metal GPU" :
    type === "cuda" ? "CUDA GPU" :
    type === "vulkan" ? "Vulkan GPU" :
    "CPU (llama.cpp runtime dispatch)";
  return {
    type,
    label,
    buildType: llama.buildType ?? null,
    llamaVersion: llama.llamaCppRelease?.release ?? null,
    cpuMathCores: llama.cpuMathCores ?? null,
    maxThreads: llama.maxThreads ?? null,
    supportsMmap: llama.supportsMmap ?? null,
    supportsGpuOffloading: llama.supportsGpuOffloading ?? null,
  };
}

async function disposeQuietly(fn: () => Promise<unknown> | unknown): Promise<void> {
  try { await fn(); } catch { /* already disposed */ }
}

async function disposeRuntime(rt: LoadedRuntime | null): Promise<void> {
  if (!rt) return;
  // The session shares the context sequence; it must not outlive the context.
  await disposeQuietly(() => rt.session.dispose({ disposeSequence: false }));
  await disposeQuietly(() => rt.context.dispose());
  await disposeQuietly(() => rt.draftContext?.dispose());
  await disposeQuietly(() => rt.model.dispose());
  await disposeQuietly(() => rt.draftModel?.dispose());
}

function friendlyLoadError(err: unknown): string {
  const raw = (err as Error)?.message || String(err);
  const lower = raw.toLowerCase();
  if (lower.includes("insufficient memory") || lower.includes("out of memory") || lower.includes("failed to allocate") || lower.includes("bad_alloc")) {
    return "Not enough memory to load this model with the selected plan. Close other apps, pick a smaller quant, or let Light LLM reduce the context.";
  }
  if (lower.includes("no such file") || lower.includes("does not exist") || lower.includes("enoent")) {
    return "The model file could not be found. It may have been moved or deleted outside Light LLM.";
  }
  if (lower.includes("invalid magic") || lower.includes("unsupported") || lower.includes("failed to load model")) {
    return `llama.cpp could not load this GGUF file: ${raw.slice(0, 280)}`;
  }
  return raw.slice(0, 400) || "Model loading failed for an unknown reason.";
}

function normalizeHistory(messages: ChatCompletionMessage[]): { system: string; turns: Array<{ role: "user" | "assistant"; content: string }> } {
  const systems: string[] = [];
  const turns: Array<{ role: "user" | "assistant"; content: string }> = [];
  for (const m of messages) {
    if (!m || typeof m.content !== "string") continue;
    if (m.role === "system") {
      if (m.content.trim()) systems.push(m.content.trim());
      continue;
    }
    if (m.role !== "user" && m.role !== "assistant") continue;
    const prev = turns[turns.length - 1];
    if (!prev) {
      // Chat templates expect the first non-system turn to be from the user.
      if (m.role === "assistant") continue;
      turns.push({ role: m.role, content: m.content });
    } else if (prev.role === m.role) {
      prev.content += `\n\n${m.content}`;
    } else {
      turns.push({ role: m.role, content: m.content });
    }
  }
  return { system: systems.join("\n\n"), turns };
}

export class InferenceEngine {
  private llama: Llama | null = null;
  private initPromise: Promise<BackendInfo> | null = null;
  private backend: BackendInfo = PLACEHOLDER_BACKEND;
  private initError: string | null = null;

  private current: LoadedRuntime | null = null;
  private status: EngineState["status"] = "idle";
  private loadProgress = 0;
  private loadStage = "";
  private error: string | null = null;

  private loading = false;
  private generating = false;
  private activeAbort: AbortController | null = null;
  private live: EngineState["live"] = null;
  private lastGeneration: MessageStats | null = null;

  getBackend(): BackendInfo {
    return this.backend;
  }

  get initFailure(): string | null {
    return this.initError;
  }

  async init(): Promise<BackendInfo> {
    if (this.llama) return this.backend;
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      try {
        try {
          this.llama = await getLlama({ gpu: "auto", build: "auto", logLevel: LlamaLogLevel.warn, progressLogs: false });
        } catch (autoErr) {
          // If the best GPU backend cannot be loaded, retry on the CPU backend.
          this.llama = await getLlama({ gpu: false, build: "auto", logLevel: LlamaLogLevel.warn, progressLogs: false });
          this.initError = `GPU backend was unavailable, so llama.cpp fell back to the CPU. (${(autoErr as Error)?.message?.slice(0, 160) ?? "unknown error"})`;
        }
        this.backend = backendFromLlama(this.llama);
        return this.backend;
      } catch (err) {
        this.initError = (err as Error)?.message || "Could not initialize llama.cpp.";
        this.backend = {
          ...PLACEHOLDER_BACKEND,
          label: "Inference backend failed to start",
          error: this.initError,
        };
        throw new EngineError(
          "The inference backend could not start. Run `npm install` again so node-llama-cpp can fetch its llama.cpp binary, then restart Light LLM.",
          500,
          "backend_unavailable",
        );
      } finally {
        this.initPromise = null;
      }
    })();
    return this.initPromise;
  }

  private async ensureLlama(): Promise<Llama> {
    if (this.llama) return this.llama;
    await this.init();
    if (!this.llama) throw new EngineError("Inference backend is unavailable.", 500, "backend_unavailable");
    return this.llama;
  }

  getState(): EngineState {
    const rt = this.current;
    let model: LoadedModelInfo | null = null;
    if (rt) {
      model = {
        id: rt.installed.id,
        name: rt.installed.name,
        quant: rt.installed.quant,
        paramsLabel: paramsLabelFor(rt.installed.paramsB),
        catalogId: rt.installed.catalogId,
        family: rt.installed.family,
        loadedAt: rt.loadedAt,
        loadTimeMs: rt.loadTimeMs,
        config: rt.config,
        actual: rt.actual,
      };
    }
    return {
      status: this.status,
      model,
      loadProgress: this.loadProgress,
      loadStage: this.loadStage,
      error: this.error,
      busy: this.loading || this.generating,
      stopRequested: Boolean(this.activeAbort?.signal.aborted),
      backend: this.backend,
      lastGeneration: this.lastGeneration,
      live: this.live ? { ...this.live } : null,
    };
  }

  getLoaded(): { installed: InstalledModel; config: ExecutionConfig; actual: LoadedModelInfo["actual"] } | null {
    const rt = this.current;
    if (!rt) return null;
    return { installed: rt.installed, config: rt.config, actual: rt.actual };
  }

  isBusy(): boolean {
    return this.loading || this.generating;
  }

  isGenerationBusy(): boolean {
    return this.generating;
  }

  isSamePlan(installedId: string, config: ExecutionConfig): boolean {
    const rt = this.current;
    if (!rt) return false;
    if (rt.installed.id !== installedId) return false;
    return (
      rt.config.contextSize === config.contextSize &&
      rt.config.kvCacheType === config.kvCacheType &&
      rt.config.threads === config.threads &&
      rt.config.gpuLayers === config.gpuLayers &&
      rt.config.draftModelId === config.draftModelId &&
      rt.config.mode === config.mode
    );
  }

  stopGeneration(): boolean {
    if (!this.activeAbort || this.activeAbort.signal.aborted) return this.generating;
    this.activeAbort.abort(new Error("Stopped by user"));
    return true;
  }

  async unload(): Promise<EngineState> {
    if (this.generating) throw new EngineError("Cannot unload while a response is generating. Stop generation first.", 409, "busy");
    if (this.loading) throw new EngineError("A model is still loading. Wait for it to finish, then unload.", 409, "busy");
    await disposeRuntime(this.current);
    this.current = null;
    this.status = "idle";
    this.loadProgress = 0;
    this.loadStage = "";
    this.error = null;
    this.live = null;
    this.lastGeneration = null;
    return this.getState();
  }

  /**
   * Load an installed model with a given execution plan.
   * On failure, automatically retries once with a safer plan (smaller context, FP16 KV,
   * no speculative draft, CPU-only). The caller can see what happened via `actual.recovered`.
   */
  async loadModel(installed: InstalledModel, config: ExecutionConfig): Promise<EngineState> {
    if (this.generating) throw new EngineError("A response is being generated. Stop it before switching models.", 409, "busy");
    if (this.loading) throw new EngineError("Another model is already loading. Wait for it to finish.", 409, "busy");
    if (config.level === "unsupported" || config.mode === "none") {
      throw new EngineError("This model is not practical on this device, so Light LLM will not load it. Choose a smaller quant or a more compressed variant.", 409, "not_practical");
    }
    let primaryPath = installed.path;
    if (!primaryPath || !fs.existsSync(primaryPath)) {
      throw new EngineError("The model file was not found on disk. Download it again, or remove the entry and import it from its new location.", 409, "file_missing");
    }
    const llama = await this.ensureLlama();
    this.loading = true;
    this.status = "loading";
    this.loadProgress = 0;
    this.loadStage = "Preparing model";
    this.error = null;
    this.lastGeneration = null;

    const previous = this.current;
    this.current = null;
    await disposeRuntime(previous);

    const startedAt = Date.now();
    try {
      let recovered = false;
      let recoveryNote: string | undefined;
      let rt: LoadedRuntime;
      try {
        rt = await this.attemptLoad(llama, installed, config, false, startedAt);
      } catch (firstErr) {
        const firstMessage = friendlyLoadError(firstErr);
        const fallback: ExecutionConfig = {
          ...config,
          contextSize: Math.max(512, Math.min(1024, Math.floor(config.contextSize / 2) || 1024)),
          kvCacheType: "f16",
          kvCacheBytes: 0,
          speculativeDecoding: false,
          draftModelId: undefined,
          draftModelName: undefined,
          gpuLayers: 0,
          lazyMode: true,
          batchSize: 128,
          threads: Math.max(1, config.threads - 1),
        };
        this.loadStage = "Retrying with a safer plan";
        this.loadProgress = 0.05;
        try {
          rt = await this.attemptLoad(llama, installed, fallback, true, startedAt);
          recovered = true;
          recoveryNote = `The first attempt failed (${firstMessage}). Light LLM retried with ${fallback.contextSize.toLocaleString()} tokens of context, CPU-only inference, FP16 KV cache and speculative decoding off.`;
          rt.config = {
            ...fallback,
            contextSize: rt.actual.contextSize,
            kvCacheBytes: computeKvCacheBytes(installed.kvBytesPerToken, rt.actual.contextSize, "f16"),
            optimizations: [
              "Memory-mapped weights (mmap)",
              "Lazy tensor loading",
              `Threads: ${fallback.threads} CPU threads`,
              "FP16 KV cache",
              "Flash attention enabled when supported",
              "Recovered automatically with a smaller context",
            ],
            notes: [recoveryNote],
            level: config.level,
            mode: config.mode,
          };
          rt.recovered = true;
          rt.actual.recovered = true;
          rt.actual.recoveryNote = recoveryNote;
        } catch (secondErr) {
          const secondMessage = friendlyLoadError(secondErr);
          const message = recoveredAttemptMessage(firstMessage, secondMessage);
          this.status = "error";
          this.error = message;
          this.loadProgress = 0;
          this.loadStage = "";
          throw new EngineError(message, 500, "load_failed");
        }
      }

      this.current = rt;
      this.status = "ready";
      this.loadProgress = 1;
      this.loadStage = "Ready";
      this.error = recovered ? recoveryNote ?? null : null;
      return this.getState();
    } catch (err) {
      if (err instanceof EngineError) throw err;
      const message = friendlyLoadError(err);
      this.status = "error";
      this.error = message;
      this.loadProgress = 0;
      this.loadStage = "";
      throw new EngineError(message, 500, "load_failed");
    } finally {
      this.loading = false;
    }
  }

  private async attemptLoad(
    llama: Llama,
    installed: InstalledModel,
    config: ExecutionConfig,
    _isRecovery: boolean,
    startedAt: number,
  ): Promise<LoadedRuntime> {
    let model: LlamaModel | null = null;
    let context: LlamaContext | null = null;
    let draftModel: LlamaModel | null = null;
    let draftContext: LlamaContext | null = null;
    let predictor: DraftSequenceTokenPredictor | null = null;
    let stage: "model" | "context" | "draft" | "ready" = "model";

    try {
      this.loadStage = "Mapping weights from disk";
      this.loadProgress = 0.04;
      model = await llama.loadModel({
        modelPath: installed.path,
        gpuLayers: config.gpuLayers,
        useMmap: config.mmap,
        lazyMode: config.lazyMode,
        defaultContextFlashAttention: "auto",
        onLoadProgress: (p: number) => {
          this.loadProgress = Math.min(0.78, 0.04 + Math.max(0, Math.min(1, p)) * 0.72);
          this.loadStage = "Mapping weights from disk";
        },
      });

      stage = "context";
      this.loadStage = "Creating KV cache and context";
      this.loadProgress = 0.8;
      const kvOptions = config.kvCacheType === "q8_0"
        ? { experimentalKvCacheKeyType: GgmlType.Q8_0, experimentalKvCacheValueType: GgmlType.Q8_0 }
        : {};
      context = await model.createContext({
        contextSize: config.contextSize,
        sequences: 1,
        batchSize: config.batchSize,
        threads: config.threads,
        flashAttention: "auto",
        failedCreationRemedy: { retries: 4, autoContextSizeShrink: 0.2 },
        ...kvOptions,
      });

      let usesDraft = false;
      if (config.speculativeDecoding && config.draftModelId) {
        stage = "draft";
        this.loadStage = "Loading draft model for speculative decoding";
        this.loadProgress = 0.9;
        try {
          const draftInstalled = getInstalled(config.draftModelId);
          const targetSpec = specFromInstalled(installed);
          if (draftInstalled && draftInstalled.exists !== false && isDraftCompatible(targetSpec, draftInstalled)) {
            draftModel = await llama.loadModel({
              modelPath: draftInstalled.path,
              gpuLayers: 0,
              useMmap: true,
              lazyMode: "auto",
              defaultContextFlashAttention: "auto",
            });
            draftContext = await draftModel.createContext({
              contextSize: Math.min(draftModel.trainContextSize || context.contextSize, context.contextSize),
              sequences: 1,
              threads: config.threads,
              batchSize: 128,
              flashAttention: "auto",
            });
            const draftSequence = draftContext.getSequence();
            predictor = new DraftSequenceTokenPredictor(draftSequence);
            usesDraft = true;
          }
        } catch {
          // A draft model is only an optimization. If it fails to load, continue without it.
          usesDraft = false;
          await disposeQuietly(() => predictor?.dispose());
          predictor = null;
          await disposeQuietly(() => draftContext?.dispose());
          draftContext = null;
          await disposeQuietly(() => draftModel?.dispose());
          draftModel = null;
        }
      }

      const sequence = context.getSequence(predictor ? { tokenPredictor: predictor } : undefined);
      const session = new LlamaChatSession({ contextSequence: sequence, autoDisposeSequence: false });
      const actualContext = context.contextSize;
      const kvName = (v: GgmlType | number | undefined): string => {
        if (v == null) return "unknown";
        const name = (GgmlType as unknown as Record<number, string>)[Number(v)];
        return typeof name === "string" ? name : String(v);
      };
      const modelMemory = model.memoryUsage;
      const contextMemory = context.memoryUsage;
      const flashRaw = context.flashAttention;
      const flash = flashRaw === true ? "enabled" : flashRaw === false ? "off" : "auto (used when supported)";
      const gpuBackend = llama.gpu === false || llama.gpu == null ? "cpu" : String(llama.gpu);
      const actual: LoadedModelInfo["actual"] = {
        contextSize: actualContext,
        threads: context.currentThreads || context.idealThreads || config.threads,
        kvCacheKeyType: kvName(context.kvCacheKeyType),
        kvCacheValueType: kvName(context.kvCacheValueType),
        flashAttention: flash,
        gpuLayers: model.gpuLayers,
        gpuBackend,
        useMmap: model.useMmap,
        lazyMode: String(model.lazyMode),
        modelMemoryBytes: modelMemory.ram + modelMemory.vram,
        contextMemoryBytes: contextMemory.ram + contextMemory.vram,
        trainContextSize: model.trainContextSize,
        architecture: model.architecture,
        recovered: false,
        draftModelName: usesDraft && config.draftModelName ? config.draftModelName : undefined,
      };

      const configForRuntime: ExecutionConfig = {
        ...config,
        contextSize: actualContext,
        kvCacheBytes: actualContext !== config.contextSize
          ? Math.round(config.kvCacheBytes * (actualContext / Math.max(1, config.contextSize)))
          : config.kvCacheBytes,
        speculativeDecoding: usesDraft,
        draftModelId: usesDraft ? config.draftModelId : undefined,
        draftModelName: usesDraft ? config.draftModelName : undefined,
      };
      if (kvcacheLabelMismatch(config.kvCacheType, actual.kvCacheKeyType)) {
        configForRuntime.notes = [
          ...configForRuntime.notes,
          `The requested KV cache type was adjusted by llama.cpp to ${actual.kvCacheKeyType}.`,
        ];
      }

      stage = "ready";
      this.loadProgress = 0.98;
      this.loadStage = "Warming up";
      const rt: LoadedRuntime = {
        installed,
        config: configForRuntime,
        model,
        context,
        sequence,
        session,
        draftModel: draftModel ?? undefined,
        draftContext: draftContext ?? undefined,
        loadedAt: Date.now(),
        loadTimeMs: Date.now() - startedAt,
        recovered: false,
        actual,
      };
      this.loadProgress = 1;
      this.loadStage = "Ready";
      return rt;
    } catch (err) {
      // Dispose whatever was created before rethrowing.
      await disposeQuietly(() => predictor?.dispose());
      await disposeQuietly(() => context?.dispose());
      await disposeQuietly(() => draftContext?.dispose());
      await disposeQuietly(() => model?.dispose());
      await disposeQuietly(() => draftModel?.dispose());
      void stage;
      throw err;
    }
  }

  /** Run one chat completion against the currently loaded model. */
  async generate(params: GenerateParams): Promise<GenerateResult> {
    if (this.loading) throw new EngineError("A model is still loading. Wait for it to finish, then send again.", 409, "loading");
    const rt = this.current;
    if (!rt || this.status === "idle") throw new EngineError("No model is loaded.", 409, "no_model");
    if (this.generating) throw new EngineError("Light LLM is already generating a response. Wait for it to finish or stop it first.", 409, "busy");
    if (this.status === "error") this.status = "ready";

    const { system, turns } = normalizeHistory(params.messages);
    if (!turns.length || turns[turns.length - 1].role !== "user") {
      throw new EngineError("The conversation must end with a user message.", 400, "invalid_request");
    }
    const prompt = turns[turns.length - 1].content;
    const priorTurns = turns.slice(0, -1);

    let systemText = [params.systemPrompt?.trim(), system].filter(Boolean).join("\n\n");
    if (rt.installed.family === "qwen3") {
      // Qwen3 models think by default, which can double token counts and cut answers off.
      // Light LLM keeps thinking off for predictable, interactive responses.
      systemText = `${systemText}\n\n/no_think`.trim();
    }

    const items: ChatHistoryItem[] = [];
    if (systemText) items.push({ type: "system", text: systemText });
    for (const turn of priorTurns) {
      if (turn.role === "user") items.push({ type: "user", text: turn.content });
      else items.push({ type: "model", response: [turn.content] });
    }

    const controller = new AbortController();
    this.activeAbort = controller;
    this.generating = true;
    this.status = "generating";
    const startedAt = Date.now();
    const live = { startedAt, tokens: 0, firstTokenAt: null as number | null, lastTokenAt: null as number | null };
    this.live = { tokens: 0, tokensPerSecond: 0, startedAt };
    this.error = null;

    let onExternalAbort: (() => void) | null = null;
    if (params.signal) {
      if (params.signal.aborted) controller.abort(params.signal.reason);
      else {
        onExternalAbort = () => controller.abort(params.signal?.reason);
        params.signal.addEventListener("abort", onExternalAbort, { once: true });
      }
    }

    const maxTokensRaw = Number.isFinite(params.maxTokens) ? Math.floor(params.maxTokens as number) : rt.config.maxTokens;
    const maxTokens = Math.max(1, Math.min(maxTokensRaw, Math.max(1, rt.context.contextSize - 16)));
    const temperature = Number.isFinite(params.temperature) ? Math.max(0, Math.min(2, params.temperature as number)) : 0.7;
    const topP = Number.isFinite(params.topP) ? Math.max(0.05, Math.min(1, params.topP as number)) : 0.9;
    const topK = Number.isFinite(params.topK) ? Math.max(0, Math.min(500, Math.floor(params.topK as number))) : 40;
    const repeatPenalty = Number.isFinite(params.repeatPenalty) ? Math.max(0.8, Math.min(1.5, params.repeatPenalty as number)) : 1.1;

    let text = "";
    let tokenCount = 0;
    let stopReason = "eogToken";
    let aborted = false;

    try {
      if (controller.signal.aborted) {
        aborted = true;
        stopReason = "abort";
      } else {
        try {
          rt.session.setChatHistory(items);
        } catch (err) {
          throw new EngineError(`Could not build the chat prompt for this model: ${(err as Error)?.message ?? "invalid history"}`, 400, "invalid_history");
        }
        try {
          const res = await rt.session.promptWithMeta(prompt, {
            maxTokens,
            temperature,
            topP,
            topK,
            repeatPenalty: repeatPenalty > 1.0001 ? { penalty: repeatPenalty, lastTokens: 64, frequencyPenalty: 0, presencePenalty: 0 } : false,
            seed: params.seed,
            signal: controller.signal,
            stopOnAbortSignal: true,
            onToken: (tokens) => {
              tokenCount += tokens.length;
              live.tokens = tokenCount;
              const now = Date.now();
              if (this.live) {
                this.live.tokens = tokenCount;
                const ref = live.firstTokenAt ?? now;
                const secs = Math.max(0.001, (now - ref) / 1000);
                this.live.tokensPerSecond = tokenCount > 0 ? (tokenCount - 1) / secs : 0;
              }
            },
            onTextChunk: (chunk) => {
              if (!chunk) return;
              const now = Date.now();
              if (live.firstTokenAt == null) live.firstTokenAt = now;
              live.lastTokenAt = now;
              text += chunk;
              if (params.onToken) {
                try { params.onToken(chunk); } catch { /* client went away */ }
              }
            },
          });
          stopReason = res.stopReason;
          aborted = stopReason === "abort";
          if (typeof res.responseText === "string" && res.responseText.length > text.length && res.responseText.startsWith(text)) {
            // Some stop paths (custom triggers) can return text that was not sent via onTextChunk.
            const extra = res.responseText.slice(text.length);
            if (extra) {
              text = res.responseText;
              if (params.onToken) {
                try { params.onToken(extra); } catch { /* ignore */ }
              }
            }
          }
        } catch (err) {
          if (controller.signal.aborted) {
            aborted = true;
            stopReason = "abort";
          } else {
            const message = (err as Error)?.message || "Generation failed.";
            const lower = message.toLowerCase();
            if (lower.includes("memory") || lower.includes("alloc")) {
              throw new EngineError("Generation ran out of memory. Try a smaller context length, a smaller quant, or close other apps.", 500, "out_of_memory");
            }
            throw new EngineError(`Generation failed: ${message.slice(0, 300)}`, 500, "generation_failed");
          }
        }
      }

      const endedAt = Date.now();
      const contextUsed = Math.max(0, Math.min(rt.sequence.nextTokenIndex || rt.sequence.contextSize, rt.sequence.contextSize));
      const outputTokens = tokenCount;
      const promptTokens = Math.max(0, contextUsed - outputTokens);
      const firstTokenAt = live.firstTokenAt;
      const lastTokenAt = live.lastTokenAt;
      const generationMs = firstTokenAt != null && lastTokenAt != null ? Math.max(1, lastTokenAt - firstTokenAt) : 0;
      const tokensPerSecond = outputTokens > 0 && generationMs > 0 ? Math.max(0, (outputTokens - 0.5) / (generationMs / 1000)) : 0;
      const timeToFirstTokenMs = firstTokenAt != null ? Math.max(0, firstTokenAt - startedAt) : endedAt - startedAt;
      const totalMs = endedAt - startedAt;
      const predictions = rt.sequence.tokenPredictions;
      const speculativeAccepted = predictions ? predictions.validated : undefined;

      const stats: MessageStats = {
        promptTokens,
        outputTokens,
        tokensPerSecond,
        timeToFirstTokenMs,
        totalMs,
        contextUsed,
        contextSize: rt.context.contextSize,
        kvCacheBytes: rt.config.kvCacheBytes,
        modelId: rt.installed.id,
        modelName: rt.installed.name,
        quant: rt.installed.quant,
        stopReason,
        draftModelName: rt.actual.draftModelName,
        speculativeUsed: speculativeAccepted,
      };
      this.lastGeneration = stats;
      if (speculativeAccepted != null && rt.config.speculativeDecoding) {
        rt.actual.speculativeAccepted = speculativeAccepted;
      }
      return { text, stats, stopReason, aborted };
    } finally {
      if (onExternalAbort && params.signal) params.signal.removeEventListener("abort", onExternalAbort);
      this.generating = false;
      this.activeAbort = null;
      this.live = null;
      if (this.current) this.status = "ready";
      else if (this.status === "generating") this.status = "idle";
    }
  }

  /** Compute embeddings with the currently loaded model. The embedding context is freed afterwards. */
  async embed(inputs: string[], threadsOverride?: number): Promise<EmbeddingResult> {
    if (this.loading) throw new EngineError("A model is still loading. Wait for it to finish.", 409, "loading");
    const rt = this.current;
    if (!rt || this.status === "idle") throw new EngineError("No model is loaded.", 409, "no_model");
    if (this.generating) throw new EngineError("Light LLM is generating a response. Wait for it to finish before requesting embeddings.", 409, "busy");
    if (!Array.isArray(inputs) || inputs.length === 0) throw new EngineError("`input` must be a non-empty string or array of strings.", 400, "invalid_request");
    if (inputs.some((s) => typeof s !== "string")) throw new EngineError("Every embedding input must be a string.", 400, "invalid_request");
    if (inputs.length > 64) throw new EngineError("At most 64 inputs are supported per embeddings request.", 400, "invalid_request");

    this.generating = true;
    const previousStatus = this.status;
    this.status = "generating";
    let embeddingContext: Awaited<ReturnType<LlamaModel["createEmbeddingContext"]>> | null = null;
    try {
      const threads = threadsOverride ?? rt.config.threads;
      embeddingContext = await rt.model.createEmbeddingContext({
        contextSize: 512,
        threads,
        batchSize: 256,
      });
      const vectors: number[][] = [];
      let promptTokens = 0;
      for (const input of inputs) {
        const text = input.length > 6000 ? input.slice(0, 6000) : input;
        promptTokens += rt.model.tokenize(text).length;
        const embedding = await embeddingContext.getEmbeddingFor(text);
        const raw = Array.from(embedding.vector as ArrayLike<number>, (v) => Number(v));
        // Return unit-length vectors like the OpenAI embeddings endpoint, so cosine similarity is a plain dot product.
        const norm = Math.sqrt(raw.reduce((sum, v) => sum + v * v, 0));
        vectors.push(norm > 0 ? raw.map((v) => v / norm) : raw);
      }
      return { vectors, promptTokens, dimensions: vectors[0]?.length ?? 0 };
    } catch (err) {
      const message = (err as Error)?.message || "Embedding failed.";
      throw new EngineError(`This model could not produce embeddings. Some chat models do not support embedding mode, or the input is too long. (${message.slice(0, 220)})`, 500, "embedding_failed");
    } finally {
      await disposeQuietly(() => embeddingContext?.dispose());
      this.generating = false;
      if (this.current) this.status = "ready";
      else this.status = previousStatus === "generating" ? "idle" : previousStatus;
    }
  }
}

function recoveredAttemptMessage(first: string, second: string): string {
  return `Light LLM tried twice to load this model and failed. First attempt: ${first} Safer retry: ${second}`;
}

function kvcacheLabelMismatch(requested: "q8_0" | "f16", actual: string): boolean {
  const a = actual.toUpperCase();
  if (requested === "q8_0") return !a.includes("Q8");
  return a !== "F16";
}

export function paramsLabelFor(paramsB: number): string {
  if (paramsB >= 100) return `${Math.round(paramsB)}B`;
  if (paramsB >= 10) return `${paramsB.toFixed(0)}B`;
  if (paramsB >= 1) return `${paramsB.toFixed(1)}B`;
  const m = Math.round(paramsB * 1000);
  return `${m}M`;
}

/** Find a loaded model id or return null. Used by API routes for model resolution. */
export function findInstalledModelFlexible(modelRef: string): InstalledModel | null {
  const ref = modelRef.trim().toLowerCase();
  const all = listInstalled();
  const exact = all.find((m) => m.id.toLowerCase() === ref || m.variantId?.toLowerCase() === ref);
  if (exact) return exact;
  const byCatalog = all.find((m) => m.catalogId?.toLowerCase() === ref);
  if (byCatalog) return byCatalog;
  const byName = all.find((m) => m.name.toLowerCase() === ref);
  if (byName) return byName;
  return all.find((m) => m.name.toLowerCase().includes(ref) || m.id.toLowerCase().includes(ref)) ?? null;
}
