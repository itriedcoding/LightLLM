import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import type {
  BenchmarkRecord,
  BenchmarkRun,
  ChatCompletionMessage,
  ChatStreamRequest,
  DownloadJob,
  EngineState,
  GenerationOptions,
  HardwareInfo,
  InstalledModel,
  Message,
  MessageStats,
  ModelView,
  OptimizeResponse,
  PerformanceMetrics,
  PublicSettings,
  SettingsPatch,
} from "../shared/types.js";
import { CATALOG, findVariant, modelSpecFromCatalogVariant, specFromInstalled } from "./catalog.js";
import { DATA_DIR, DB_PATH, PACKAGE_VERSION, envHost, envModelsDir, envPort } from "./config.js";
import {
  addMessage,
  closeDb,
  createConversation,
  deleteAllConversations,
  deleteBenchmark,
  deleteConversation,
  deleteInstalled,
  deleteTrailingAssistant,
  getConversation,
  getInstalled,
  getSetting,
  initDb,
  insertBenchmark,
  listBenchmarks,
  listConversations,
  listInstalled,
  listMessages,
  updateConversation,
  upsertInstalled,
} from "./db.js";
import { DownloadError, DownloadManager } from "./downloads.js";
import { EngineError, InferenceEngine, findInstalledModelFlexible, paramsLabelFor } from "./engine.js";
import { detectHardware, freeDiskBytes, getLiveSystemMetrics, setBackendInfo } from "./hardware.js";
import { inspectGgufFile } from "./inspect.js";
import { buildExecutionConfig, configForInstalled, evaluateCompatibility, pickBestVariantForModel, planningRamBytes, recommendModel } from "./optimizer.js";
import {
  generationOptionsFor,
  getEffectiveModelsDir,
  getEffectivePort,
  getSettings,
  initSettings,
  markOptimized,
  patchSettings,
  publicSettings,
  regenerateApiKey,
} from "./settings.js";

class ApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "bad_request") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

/* ------------------------------------------------------------------ */
/* Bootstrap                                                           */
/* ------------------------------------------------------------------ */

initDb(DB_PATH);
const storedPortRaw = Number(getSetting("apiPort") ?? "3000");
const storedPort = Number.isInteger(storedPortRaw) && storedPortRaw >= 1024 && storedPortRaw <= 65535 ? storedPortRaw : 3000;
const overridePort = envPort();
const runtimePort = overridePort ?? storedPort;
initSettings({
  effectivePort: runtimePort,
  envPortOverride: overridePort != null,
  envModelsDirOverride: envModelsDir() != null,
});

const engine = new InferenceEngine();
const downloads = new DownloadManager(
  () => getEffectiveModelsDir(),
  () => getSettings().hfToken || process.env.HF_TOKEN || "",
);

const app = express();
app.disable("x-powered-by");
app.use(cors({ origin: true }));
app.use(express.json({ limit: "4mb" }));

function modelsDir(): string {
  return getEffectiveModelsDir();
}

async function hardware(force = false, measureStorage = true) {
  return detectHardware({ modelsDir: modelsDir(), force, measureStorage });
}

/**
 * Planning view of the hardware. Available RAM drops while Light LLM's own loaded model is
 * in memory; credit that memory back so plans and recommendations stay stable after a load
 * instead of shrinking because of the model itself. The raw hardware report still shows the
 * real measured values.
 */
function planningView(hw: HardwareInfo): HardwareInfo {
  const loaded = engine.getLoaded();
  if (!loaded) return hw;
  const own = Math.max(0, (loaded.actual.modelMemoryBytes || 0) + (loaded.actual.contextMemoryBytes || 0));
  if (!own) return hw;
  const total = hw.memory.totalBytes;
  const available = Math.min(total, hw.memory.availableBytes + own);
  const memory = { ...hw.memory, availableBytes: available, usedBytes: Math.max(0, total - available), planningBudgetBytes: 0 };
  memory.planningBudgetBytes = planningRamBytes({ ...hw, memory });
  return { ...hw, memory };
}

function installedIdSet(): Set<string> {
  return new Set(listInstalled().map((m) => m.id));
}

function titleFromContent(content: string): string {
  const clean = content.replace(/\s+/g, " ").trim();
  if (clean.length <= 48) return clean || "New chat";
  return `${clean.slice(0, 48).trimEnd()}…`;
}

function toApiMessages(messages: Message[]): ChatCompletionMessage[] {
  return messages.map((m) => ({ role: m.role, content: m.content }));
}

function sseSend(res: Response, event: string, data: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/* ------------------------------------------------------------------ */
/* Health, hardware, settings                                          */
/* ------------------------------------------------------------------ */

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, name: "Light LLM", version: PACKAGE_VERSION, time: Date.now() });
});

app.get("/api/hardware", async (req, res) => {
  const force = req.query.force === "1" || req.query.force === "true";
  const hw = await hardware(force, true);
  const recommendation = recommendModel(planningView(hw), installedIdSet());
  res.json({
    hardware: hw,
    recommendation,
    effectiveModelsDir: modelsDir(),
    lastOptimizedAt: getSettings().lastOptimizedAt,
  });
});

app.post("/api/hardware/optimize", async (_req, res) => {
  const hw = await hardware(true, true);
  const recommendation = recommendModel(planningView(hw), installedIdSet());
  const savedAt = Date.now();
  markOptimized(savedAt);
  const payload: OptimizeResponse = {
    hardware: hw,
    recommendation,
    config: recommendation?.config ?? null,
    savedAt,
  };
  res.json(payload);
});

app.get("/api/settings", (_req, res) => {
  res.json({ settings: publicSettings() });
});

app.patch("/api/settings", (req, res) => {
  const body = (req.body ?? {}) as SettingsPatch;
  if (typeof body !== "object" || Array.isArray(body)) throw new ApiError("Settings must be an object.", 400);
  const result = patchSettings(body);
  if (!result.ok) throw new ApiError(result.errors.join(" "), 400, "invalid_settings");
  res.json({ settings: publicSettings() });
});

app.post("/api/settings/api-key", (_req, res) => {
  regenerateApiKey();
  res.json({ settings: publicSettings() });
});

/* ------------------------------------------------------------------ */
/* Models, downloads, imports                                          */
/* ------------------------------------------------------------------ */

app.get("/api/models", async (_req, res) => {
  const hw = planningView(await hardware(false, true));
  const installed = listInstalled();
  const ids = new Set(installed.map((m) => m.id));
  const recommendation = recommendModel(hw, ids);
  const models: ModelView[] = CATALOG.map((model) => {
    const variants = model.variants.map((v) => {
      const spec = modelSpecFromCatalogVariant(model, v);
      const compatibility = evaluateCompatibility({ ...spec, id: v.id }, hw);
      return { ...v, compatibility, installed: ids.has(v.id) };
    });
    const best = pickBestVariantForModel(model, hw);
    return {
      ...model,
      variants,
      bestVariantId: best?.variant.id ?? null,
      recommended: recommendation?.catalogId === model.id,
      installed: variants.some((v) => v.installed),
      installedVariantCount: variants.filter((v) => v.installed).length,
    };
  });
  res.json({
    models,
    installed,
    downloads: downloads.list(),
    recommendation,
    effectiveModelsDir: modelsDir(),
    lastOptimizedAt: getSettings().lastOptimizedAt,
  });
});

app.post("/api/downloads", async (req, res) => {
  const variantId = (req.body as { variantId?: unknown })?.variantId;
  if (typeof variantId !== "string" || !variantId) throw new ApiError("variantId is required.", 400);
  const found = findVariant(variantId);
  if (!found) throw new ApiError("Unknown model variant.", 404, "not_found");
  if (getInstalled(variantId)) throw new ApiError("This model variant is already installed.", 409, "already_installed");
  const hw = planningView(await hardware(false, true));
  const spec = modelSpecFromCatalogVariant(found.model, found.variant);
  const compat = evaluateCompatibility({ ...spec, id: found.variant.id }, hw);
  if (compat.status !== "compatible") {
    throw new ApiError(`Light LLM will not offer this model on this device: ${compat.reasons[0] ?? compat.summary}`, 409, "not_practical");
  }
  const job = await downloads.start(found.variant.id);
  res.status(202).json({ job });
});

app.get("/api/downloads", (_req, res) => {
  res.json({ downloads: downloads.list(), installed: listInstalled() });
});

app.post("/api/downloads/:id/pause", (req, res) => {
  const job = downloads.pause(decodeURIComponent(req.params.id));
  res.json({ job });
});

app.post("/api/downloads/:id/resume", async (req, res) => {
  const job = await downloads.resume(decodeURIComponent(req.params.id));
  res.json({ job });
});

app.delete("/api/downloads/:id", (req, res) => {
  const ok = downloads.cancel(decodeURIComponent(req.params.id));
  if (!ok) throw new ApiError("No download with that id.", 404, "not_found");
  res.json({ ok: true });
});

function isInside(child: string, parent: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function removeEmptyParents(startDir: string, stopDir: string): void {
  let dir = path.resolve(startDir);
  const stop = path.resolve(stopDir);
  while (dir !== stop && isInside(dir, stop)) {
    try {
      const entries = fs.readdirSync(dir);
      if (entries.length > 0) break;
      fs.rmdirSync(dir);
    } catch {
      break;
    }
    dir = path.dirname(dir);
  }
}

app.delete("/api/models/:id", async (req, res) => {
  const id = decodeURIComponent(req.params.id);
  const installed = getInstalled(id);
  if (!installed) throw new ApiError("Model not found.", 404, "not_found");
  const job = downloads.get(id);
  if (job && downloads.isActive(id)) {
    throw new ApiError("This model is still downloading. Cancel the download first.", 409, "download_active");
  }
  if (job) downloads.cancel(id);

  const loaded = engine.getLoaded();
  if (loaded?.installed.id === id) {
    await engine.unload();
  }

  let deletedFiles = 0;
  const dirs = new Set<string>();
  if (installed.copied) {
    for (const f of installed.files) {
      if (!isInside(f, modelsDir())) continue;
      try {
        fs.rmSync(f, { force: true });
        fs.rmSync(`${f}.part`, { force: true });
        deletedFiles++;
        dirs.add(path.dirname(f));
      } catch { /* ignore individual file errors */ }
    }
    for (const dir of dirs) removeEmptyParents(dir, modelsDir());
  }
  deleteInstalled(id);
  res.json({ ok: true, deletedFiles: deletedFiles > 0 });
});

app.post("/api/models/import", async (req, res) => {
  const body = (req.body ?? {}) as { path?: unknown; name?: unknown; copy?: unknown };
  if (typeof body.path !== "string" || !body.path.trim()) throw new ApiError("Enter the full path to a .gguf file.", 400, "invalid_path");
  let inspection;
  try {
    inspection = await inspectGgufFile(body.path.trim());
  } catch (err) {
    throw new ApiError((err as Error)?.message || "Could not inspect that file.", 400, "invalid_gguf");
  }
  const copy = body.copy === true;
  let files = inspection.files;
  let primary = inspection.primaryPath;
  let sizeBytes = inspection.sizeBytes;

  if (copy) {
    const free = freeDiskBytes(modelsDir());
    if (free < sizeBytes + 64 * 1024 * 1024) {
      throw new ApiError(`Not enough free disk space to copy this model (${Math.round(sizeBytes / 1024 / 1024)} MB needed). Import it by reference instead.`, 409, "disk_full");
    }
    const destDir = path.join(modelsDir(), "imported", crypto.randomUUID());
    fs.mkdirSync(destDir, { recursive: true });
    try {
      const copied: string[] = [];
      let copiedBytes = 0;
      for (const src of inspection.files) {
        const dest = path.join(destDir, path.basename(src));
        await fs.promises.copyFile(src, dest);
        copied.push(dest);
        copiedBytes += (await fs.promises.stat(dest)).size;
      }
      files = copied;
      primary = copied[0];
      sizeBytes = copiedBytes;
    } catch (err) {
      try { fs.rmSync(destDir, { recursive: true, force: true }); } catch { /* ignore */ }
      throw new ApiError(`Could not copy the model into the library: ${(err as Error)?.message ?? "copy failed"}`, 500, "copy_failed");
    }
  }

  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 120) : inspection.displayName;
  const installed = upsertInstalled({
    id: `imported:${crypto.randomUUID()}`,
    catalogId: null,
    variantId: null,
    name,
    family: inspection.family,
    quant: inspection.quant,
    paramsB: inspection.paramsB,
    activeParamsB: inspection.paramsB,
    kvBytesPerToken: inspection.kvBytesPerToken,
    contextLength: inspection.contextLength,
    sizeBytes,
    path: primary,
    files,
    source: "imported",
    copied: copy,
    architecture: inspection.architecture,
    createdAt: Date.now(),
  });
  res.status(201).json({ installed });
});

/* ------------------------------------------------------------------ */
/* Engine                                                              */
/* ------------------------------------------------------------------ */

app.get("/api/engine", (_req, res) => {
  res.json({ engine: engine.getState() });
});

async function planFor(installed: InstalledModel, contextOverride: number | null, hw?: Awaited<ReturnType<typeof hardware>>) {
  const h = planningView(hw ?? (await hardware(false, true)));
  return configForInstalled(installed, h, {
    installed: listInstalled(),
    contextOverride,
    speculativeDecoding: getSettings().speculativeDecoding,
  });
}

app.post("/api/engine/load", async (req, res) => {
  const body = (req.body ?? {}) as { modelId?: unknown; contextSize?: unknown };
  if (typeof body.modelId !== "string") throw new ApiError("modelId is required.", 400);
  const installed = getInstalled(body.modelId);
  if (!installed) throw new ApiError("Model not found in the library.", 404, "not_found");
  if (installed.exists === false) {
    throw new ApiError("The model file is missing from disk. Download it again, or remove the entry and import it from its new location.", 409, "file_missing");
  }
  const contextOverride = typeof body.contextSize === "number" && Number.isFinite(body.contextSize) ? body.contextSize : null;
  const config = await planFor(installed, contextOverride);
  if (config.level === "unsupported" || config.mode === "none") {
    throw new ApiError(`Light LLM will not load this model on this device: ${config.notes[0] ?? "not practical"}`, 409, "not_practical");
  }
  if (engine.isSamePlan(installed.id, config)) {
    res.json({ engine: engine.getState() });
    return;
  }
  await engine.loadModel(installed, config);
  res.json({ engine: engine.getState() });
});

app.post("/api/engine/unload", async (_req, res) => {
  const state = await engine.unload();
  res.json({ engine: state });
});

/* ------------------------------------------------------------------ */
/* Conversations                                                       */
/* ------------------------------------------------------------------ */

app.get("/api/conversations", (_req, res) => {
  res.json({ conversations: listConversations() });
});

app.post("/api/conversations", (req, res) => {
  const body = (req.body ?? {}) as { modelId?: unknown; title?: unknown };
  let modelId: string | null = null;
  if (typeof body.modelId === "string" && body.modelId) {
    modelId = getInstalled(body.modelId) ? body.modelId : null;
  } else {
    modelId = engine.getLoaded()?.installed.id ?? listInstalled().find((m) => m.exists !== false)?.id ?? null;
  }
  const title = typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 120) : "New chat";
  const conversation = createConversation({ id: crypto.randomUUID(), title, modelId });
  res.status(201).json({ conversation });
});

app.get("/api/conversations/:id", (req, res) => {
  const conversation = getConversation(req.params.id);
  if (!conversation) throw new ApiError("Conversation not found.", 404, "not_found");
  res.json({ conversation, messages: listMessages(conversation.id) });
});

app.patch("/api/conversations/:id", (req, res) => {
  const conversation = getConversation(req.params.id);
  if (!conversation) throw new ApiError("Conversation not found.", 404, "not_found");
  const body = (req.body ?? {}) as Record<string, unknown>;
  const errors: string[] = [];
  const patch: Record<string, string | number | null> = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);

  if (has("title")) {
    if (typeof body.title !== "string" || !body.title.trim()) errors.push("Title cannot be empty.");
    else patch.title = body.title.trim().slice(0, 120);
  }
  if (has("modelId")) {
    if (body.modelId === null) patch.modelId = null;
    else if (typeof body.modelId !== "string" || !getInstalled(body.modelId)) errors.push("That model is not installed.");
    else patch.modelId = body.modelId;
  }
  if (has("systemPrompt")) {
    if (body.systemPrompt === null) patch.systemPrompt = null;
    else if (typeof body.systemPrompt !== "string") errors.push("System prompt must be text.");
    else if (body.systemPrompt.length > 12_000) errors.push("System prompt is too long.");
    else patch.systemPrompt = body.systemPrompt;
  }
  const numRange = (key: string, min: number, max: number, integer = false, nullable = true) => {
    if (!has(key)) return;
    const v = body[key];
    if (v === null) {
      if (!nullable) errors.push(`${key} cannot be empty.`);
      else patch[key] = null;
      return;
    }
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max || (integer && !Number.isInteger(v))) {
      errors.push(`${key} must be ${nullable ? "empty or " : ""}${integer ? "a whole number" : "a number"} between ${min} and ${max}.`);
      return;
    }
    patch[key] = v;
  };
  numRange("temperature", 0, 2);
  numRange("topP", 0.05, 1);
  numRange("topK", 0, 500, true);
  numRange("maxTokens", 16, 8192, true);
  numRange("contextSize", 512, 131072, true);

  if (errors.length) throw new ApiError(errors.join(" "), 400, "invalid_conversation");
  const touch = has("title") || has("modelId");
  const updated = updateConversation(conversation.id, patch, touch);
  res.json({ conversation: updated });
});

app.delete("/api/conversations/:id", (req, res) => {
  const ok = deleteConversation(req.params.id);
  if (!ok) throw new ApiError("Conversation not found.", 404, "not_found");
  res.json({ ok: true });
});

app.delete("/api/conversations", (_req, res) => {
  if (engine.isGenerationBusy()) throw new ApiError("Stop the current response before clearing conversations.", 409, "busy");
  deleteAllConversations();
  res.json({ ok: true });
});

app.post("/api/chat/stop", (_req, res) => {
  res.json({ stopped: engine.stopGeneration() });
});

/* ------------------------------------------------------------------ */
/* Chat streaming (normal UI)                                          */
/* ------------------------------------------------------------------ */

app.post("/api/chat/stream", async (req, res) => {
  const body = (req.body ?? {}) as Partial<ChatStreamRequest>;
  if (typeof body.conversationId !== "string" || !body.conversationId) throw new ApiError("conversationId is required.", 400);
  const conversationId = body.conversationId;
  let conversation = getConversation(conversationId);
  if (!conversation) throw new ApiError("Conversation not found.", 404, "not_found");

  if (body.modelId != null) {
    if (typeof body.modelId !== "string" || !getInstalled(body.modelId)) throw new ApiError("That model is not installed.", 400, "model_not_found");
    if (conversation.modelId !== body.modelId) {
      conversation = updateConversation(conversationId, { modelId: body.modelId }, true)!;
    }
  }
  if (!conversation.modelId) {
    const fallback = engine.getLoaded()?.installed.id ?? listInstalled().find((m) => m.exists !== false)?.id ?? null;
    if (fallback) conversation = updateConversation(conversationId, { modelId: fallback }, true)!;
  }
  if (!conversation.modelId) {
    throw new ApiError("No model is installed yet. Open Models, choose a model that fits this device, and download it.", 400, "no_model");
  }
  const installed = getInstalled(conversation.modelId);
  if (!installed) throw new ApiError("The conversation's model is not installed. Pick another model.", 409, "model_not_found");
  if (installed.exists === false) throw new ApiError("The model file is missing from disk. Download it again, or choose another model.", 409, "file_missing");

  let userMessage: Message | undefined;
  if (body.regenerate === true) {
    deleteTrailingAssistant(conversationId);
    const msgs = listMessages(conversationId);
    if (!msgs.length || msgs[msgs.length - 1].role !== "user") {
      throw new ApiError("There is no assistant response to regenerate.", 400, "nothing_to_regenerate");
    }
    conversation = updateConversation(conversationId, {}, true)!;
  } else {
    if (typeof body.content !== "string" || !body.content.trim()) throw new ApiError("Message cannot be empty.", 400, "empty_message");
    if (body.content.length > 12_000) throw new ApiError("Message is too long (12,000 characters max).", 400, "message_too_long");
    userMessage = addMessage({
      id: crypto.randomUUID(),
      conversationId,
      role: "user",
      content: body.content,
      createdAt: Date.now(),
    });
    const msgs = listMessages(conversationId);
    const firstUser = msgs.filter((m) => m.role === "user").length === 1;
    conversation = updateConversation(conversationId, firstUser ? { title: titleFromContent(body.content) } : {}, true)!;
  }

  // From here on, all errors are delivered as SSE events.
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  let finished = false;
  let clientGone = false;
  let keepAlive: NodeJS.Timeout | null = null;
  const finish = () => {
    finished = true;
    if (keepAlive) clearInterval(keepAlive);
    keepAlive = null;
    if (!res.writableEnded) res.end();
  };
  res.on("close", () => {
    if (!finished) {
      clientGone = true;
      engine.stopGeneration();
    }
  });
  keepAlive = setInterval(() => {
    if (!res.writableEnded) res.write(": keep-alive\n\n");
  }, 10_000);

  try {
    const options = generationOptionsFor(conversation);
    const hw = planningView(await hardware(false, true));
    const config = configForInstalled(installed, hw, {
      installed: listInstalled(),
      contextOverride: options.contextSize,
      speculativeDecoding: getSettings().speculativeDecoding,
    });
    if (config.level === "unsupported" || config.mode === "none") {
      sseSend(res, "error", { type: "error", message: `This model is not practical on this device: ${config.notes[0] ?? "not enough memory"}`, code: "not_practical" });
      finish();
      return;
    }

    if (!engine.isSamePlan(installed.id, config)) {
      if (engine.isBusy()) {
        sseSend(res, "error", { type: "error", message: "Light LLM is busy with another request. Stop it or wait for it to finish, then try again.", code: "busy" });
        finish();
        return;
      }
      sseSend(res, "status", { type: "status", stage: "loading", message: `Loading ${installed.name}…`, progress: 0, modelId: installed.id });
      let lastProgress = -1;
      const progressTimer = setInterval(() => {
        const st = engine.getState();
        if (st.status === "loading" && (st.loadProgress !== lastProgress || st.loadStage)) {
          lastProgress = st.loadProgress;
          sseSend(res, "status", { type: "status", stage: "loading", message: st.loadStage || "Loading model…", progress: st.loadProgress, modelId: installed.id });
        }
      }, 150);
      try {
        await engine.loadModel(installed, config);
      } finally {
        clearInterval(progressTimer);
      }
      if (clientGone) {
        finish();
        return;
      }
      const st = engine.getState();
      if (st.error) {
        sseSend(res, "status", { type: "status", stage: "recovering", message: `Recovered with a safer plan: ${st.error}`, modelId: installed.id });
      }
    }

    if (config.contextClamped) {
      sseSend(res, "status", { type: "status", stage: "generating", message: `Context reduced to ${config.contextSize.toLocaleString()} tokens to fit your memory budget.`, modelId: installed.id });
    } else {
      sseSend(res, "status", { type: "status", stage: "generating", message: "Generating", modelId: installed.id });
    }

    const currentMessages = listMessages(conversationId);
    const result = await engine.generate({
      systemPrompt: options.systemPrompt,
      messages: toApiMessages(currentMessages),
      maxTokens: options.maxTokens,
      temperature: options.temperature,
      topP: options.topP,
      topK: options.topK,
      repeatPenalty: options.repeatPenalty,
      onToken: (text) => sseSend(res, "token", { type: "token", text }),
    });

    const text = result.text.trim();
    let assistantMessage: Message | undefined;
    if (text) {
      assistantMessage = addMessage({
        id: crypto.randomUUID(),
        conversationId,
        role: "assistant",
        content: text,
        stats: result.stats,
        createdAt: Date.now(),
      });
    }
    if (!getConversation(conversationId)) {
      sseSend(res, "error", { type: "error", message: "The conversation was deleted before the response finished.", code: "conversation_deleted" });
      finish();
      return;
    }
    const freshConversation = updateConversation(conversationId, {}, true)!;
    sseSend(res, "done", {
      type: "done",
      conversation: freshConversation,
      messages: listMessages(conversationId),
      userMessage,
      assistantMessage,
      stats: result.stats,
    });
    finish();
  } catch (err) {
    if (err instanceof EngineError) {
      sseSend(res, "error", { type: "error", message: err.message, code: err.code });
    } else {
      sseSend(res, "error", { type: "error", message: (err as Error)?.message || "Chat failed unexpectedly.", code: "chat_failed" });
    }
    finish();
  }
});

/* ------------------------------------------------------------------ */
/* Performance and benchmarks                                          */
/* ------------------------------------------------------------------ */

app.get("/api/metrics", async (_req, res) => {
  const hw = await hardware(false, false);
  const systemMetrics = await getLiveSystemMetrics(hw);
  const st = engine.getState();
  const loaded = engine.getLoaded();
  const payload: PerformanceMetrics = {
    system: systemMetrics,
    engine: {
      status: st.status,
      loadProgress: st.loadProgress,
      loadStage: st.loadStage,
      modelName: loaded?.installed.name ?? null,
      quant: loaded?.installed.quant ?? null,
      backend: st.backend.label,
      contextSize: loaded?.actual.contextSize ?? 0,
      contextUsed: loaded ? st.lastGeneration?.contextUsed ?? 0 : 0,
      kvCacheBytes: loaded?.config.kvCacheBytes ?? 0,
      activeOptimizations: loaded?.config.optimizations ?? [],
      liveTokens: st.live?.tokens ?? 0,
      liveTokensPerSecond: st.live?.tokensPerSecond ?? 0,
      lastGeneration: st.lastGeneration,
    },
  };
  res.json(payload);
});

app.get("/api/benchmarks", (_req, res) => {
  res.json({ benchmarks: listBenchmarks(12) });
});

app.delete("/api/benchmarks/:id", (req, res) => {
  const ok = deleteBenchmark(req.params.id);
  if (!ok) throw new ApiError("Benchmark not found.", 404, "not_found");
  res.json({ ok: true });
});

app.post("/api/benchmarks/run", async (req, res) => {
  const body = (req.body ?? {}) as { modelIds?: unknown; prompt?: unknown; maxTokens?: unknown };
  if (!Array.isArray(body.modelIds) || body.modelIds.length === 0) throw new ApiError("Select at least one installed model to benchmark.", 400);
  if (body.modelIds.length > 8) throw new ApiError("Benchmark up to 8 model configurations at once.", 400);
  const modelIds = [...new Set(body.modelIds.filter((x): x is string => typeof x === "string"))];
  if (!modelIds.length) throw new ApiError("Select at least one installed model to benchmark.", 400);
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) throw new ApiError("Enter a benchmark prompt.", 400);
  if (prompt.length > 4000) throw new ApiError("Benchmark prompt is too long (4,000 characters max).", 400);
  const maxTokens = typeof body.maxTokens === "number" && Number.isFinite(body.maxTokens) ? Math.max(8, Math.min(256, Math.floor(body.maxTokens))) : 32;

  if (engine.isGenerationBusy()) throw new ApiError("Light LLM is generating a response. Stop it before running a benchmark.", 409, "busy");

  const hw = planningView(await hardware(true, true));
  const allInstalled = listInstalled();
  const results: BenchmarkRun[] = [];

  for (const id of modelIds) {
    const installed = getInstalled(id);
    const base: BenchmarkRun = {
      modelId: id,
      name: installed?.name ?? id,
      quant: installed?.quant ?? "—",
      paramsLabel: installed ? paramsLabelFor(installed.paramsB) : "—",
      threads: 0,
      contextSize: 0,
      kvCacheType: "q8_0",
      mode: "none",
      speculativeDecoding: false,
      loadMs: 0,
      promptTokens: 0,
      outputTokens: 0,
      timeToFirstTokenMs: 0,
      tokensPerSecond: 0,
      totalMs: 0,
      contextUsed: 0,
      outputPreview: "",
    };
    if (!installed) {
      results.push({ ...base, error: "This model is no longer installed." });
      continue;
    }
    if (installed.exists === false) {
      results.push({ ...base, error: "The model file is missing from disk." });
      continue;
    }
    try {
      if (engine.isGenerationBusy()) throw new Error("Another generation started while the benchmark was running.");
      const config = configForInstalled(installed, hw, {
        installed: allInstalled,
        contextOverride: null,
        speculativeDecoding: getSettings().speculativeDecoding,
      });
      base.threads = config.threads;
      base.contextSize = config.contextSize;
      base.kvCacheType = config.kvCacheType;
      base.mode = config.mode;
      if (config.level === "unsupported" || config.mode === "none") {
        results.push({ ...base, error: `Not practical on this device: ${config.notes[0] ?? "not enough memory"}` });
        continue;
      }
      let loadMs = 0;
      if (!engine.isSamePlan(installed.id, config)) {
        const t0 = Date.now();
        await engine.loadModel(installed, config);
        loadMs = Date.now() - t0;
      }
      const loaded = engine.getLoaded();
      const result = await engine.generate({
        systemPrompt: "You are a helpful assistant.",
        messages: [{ role: "user", content: prompt }],
        maxTokens,
        temperature: 0,
        topP: 1,
        topK: 1,
        repeatPenalty: 1,
      });
      results.push({
        ...base,
        contextSize: result.stats.contextSize,
        threads: loaded?.installed.id === installed.id ? loaded.actual.threads : config.threads,
        speculativeDecoding: Boolean(loaded?.actual.draftModelName),
        draftModelName: loaded?.actual.draftModelName,
        loadMs,
        promptTokens: result.stats.promptTokens,
        outputTokens: result.stats.outputTokens,
        timeToFirstTokenMs: result.stats.timeToFirstTokenMs,
        tokensPerSecond: result.stats.tokensPerSecond,
        totalMs: result.stats.totalMs,
        contextUsed: result.stats.contextUsed,
        outputPreview: result.text.trim().slice(0, 240),
      });
    } catch (err) {
      results.push({ ...base, error: (err as Error)?.message || "Benchmark run failed." });
    }
  }

  const record: BenchmarkRecord = {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    prompt,
    maxTokens,
    results,
  };
  insertBenchmark(record);
  res.json({ record, benchmarks: listBenchmarks(12) });
});

/* ------------------------------------------------------------------ */
/* OpenAI-compatible local API                                         */
/* ------------------------------------------------------------------ */

function openAiError(res: Response, status: number, message: string, type = "invalid_request_error", param: string | null = null, code: string | null = null) {
  res.status(status).json({ error: { message, type, param, code } });
}

function requireApiAuth(req: Request, res: Response, next: NextFunction): void {
  const s = getSettings();
  if (!s.apiAuthEnabled) {
    next();
    return;
  }
  const auth = req.header("authorization") ?? "";
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  const key = bearer || req.header("x-api-key") || "";
  if (key !== s.apiKey) {
    openAiError(res, 401, "Incorrect API key provided. Set Authorization: Bearer <key> with the key from Light LLM Settings → Local API.", "invalid_request_error", null, "invalid_api_key");
    return;
  }
  next();
}

function contentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object") {
          const p = part as { type?: string; text?: string };
          if ((p.type === "text" || p.type === "input_text") && typeof p.text === "string") return p.text;
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (content == null) return "";
  return "";
}

function parseChatMessages(input: unknown): ChatCompletionMessage[] {
  if (!Array.isArray(input) || input.length === 0) throw new ApiError("`messages` must be a non-empty array.", 400, "invalid_messages");
  const out: ChatCompletionMessage[] = [];
  for (const item of input) {
    if (!item || typeof item !== "object") throw new ApiError("Every message must be an object.", 400, "invalid_messages");
    const raw = item as { role?: unknown; content?: unknown };
    if (typeof raw.role !== "string") throw new ApiError("Every message needs a role.", 400, "invalid_messages");
    const role = raw.role === "developer" ? "system" : raw.role;
    if (role !== "system" && role !== "user" && role !== "assistant") {
      throw new ApiError(`Unsupported message role '${raw.role}'. Supported roles: system, developer, user, assistant.`, 400, "invalid_messages");
    }
    out.push({ role, content: contentToText(raw.content) });
  }
  const last = out[out.length - 1];
  if (!last || last.role !== "user" || !last.content.trim()) {
    throw new ApiError("The last message must be a non-empty user message.", 400, "invalid_messages");
  }
  return out;
}

function finishReason(stopReason: string): "stop" | "length" | "content_filter" {
  if (stopReason === "maxTokens") return "length";
  return "stop";
}

function modelObject(m: InstalledModel) {
  return {
    id: m.id,
    object: "model" as const,
    created: Math.floor(m.createdAt / 1000),
    owned_by: "light-llm",
    name: m.name,
    quant: m.quant,
  };
}

async function resolveApiModel(requested: unknown): Promise<InstalledModel> {
  const all = listInstalled();
  if (typeof requested === "string" && requested.trim()) {
    const found = findInstalledModelFlexible(requested);
    if (!found) {
      throw new ApiError(`The model '${requested}' is not installed. GET /v1/models lists the models you can call.`, 404, "model_not_found");
    }
    return found;
  }
  const loaded = engine.getLoaded();
  if (loaded) return loaded.installed;
  if (all.length) return all.find((m) => m.exists !== false) ?? all[0];
  throw new ApiError("No models are installed. Download a model in Light LLM first.", 404, "model_not_found");
}

async function ensureLoadedForApi(installed: InstalledModel): Promise<void> {
  if (installed.exists === false) throw new ApiError("The model file is missing from disk. Download it again in Light LLM.", 409, "file_missing");
  const hw = planningView(await hardware(false, true));
  const config = configForInstalled(installed, hw, {
    installed: listInstalled(),
    contextOverride: null,
    speculativeDecoding: getSettings().speculativeDecoding,
  });
  if (config.level === "unsupported" || config.mode === "none") {
    throw new ApiError(`This model is not practical on this device: ${config.notes[0] ?? "not enough memory"}`, 409, "not_practical");
  }
  if (engine.isSamePlan(installed.id, config)) return;
  if (engine.isBusy()) {
    throw new ApiError("Light LLM is busy loading or generating. Wait for the current request to finish, then retry.", 429, "busy");
  }
  await engine.loadModel(installed, config);
}

app.use("/v1", requireApiAuth);

app.get("/v1/models", (_req, res) => {
  res.json({ object: "list", data: listInstalled().map(modelObject) });
});

app.get("/v1/models/:id", (req, res) => {
  const found = findInstalledModelFlexible(decodeURIComponent(req.params.id));
  if (!found) {
    openAiError(res, 404, `The model '${req.params.id}' does not exist.`, "invalid_request_error", "model", "model_not_found");
    return;
  }
  res.json(modelObject(found));
});

app.post("/v1/chat/completions", async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (Number(body.n ?? 1) > 1) {
    openAiError(res, 400, "Only n=1 is supported by Light LLM.", "invalid_request_error", "n", "unsupported_parameter");
    return;
  }
  let messages: ChatCompletionMessage[];
  let installed: InstalledModel;
  try {
    messages = parseChatMessages(body.messages);
    installed = await resolveApiModel(body.model);
  } catch (err) {
    if (err instanceof ApiError) {
      openAiError(res, err.status, err.message, "invalid_request_error", err.code === "model_not_found" ? "model" : "messages", err.code);
      return;
    }
    throw err;
  }

  try {
    if (!engine.isSamePlan(installed.id, (await planFor(installed, null)))) {
      if (engine.isBusy()) {
        openAiError(res, 429, "Light LLM is busy loading or generating. Wait for the current request to finish, then retry.", "server_error", null, "busy");
        return;
      }
    }
    await ensureLoadedForApi(installed);
  } catch (err) {
    const status = (err as { status?: number }).status ?? 500;
    openAiError(res, status, (err as Error)?.message || "Could not load the model.", status === 404 ? "invalid_request_error" : "server_error", "model", (err as { code?: string }).code ?? "load_failed");
    return;
  }

  const maxTokensRaw = body.max_tokens ?? body.max_completion_tokens;
  const params = {
    systemPrompt: typeof body.lightllm_system_prompt === "string" ? body.lightllm_system_prompt : "",
    messages,
    maxTokens: typeof maxTokensRaw === "number" && Number.isFinite(maxTokensRaw) ? Math.max(1, Math.min(8192, Math.floor(maxTokensRaw))) : undefined,
    temperature: typeof body.temperature === "number" ? body.temperature : undefined,
    topP: typeof body.top_p === "number" ? body.top_p : undefined,
    topK: typeof body.top_k === "number" ? body.top_k : (typeof body.topK === "number" ? body.topK : undefined),
    repeatPenalty: typeof body.repeat_penalty === "number" ? body.repeat_penalty : undefined,
    seed: typeof body.seed === "number" ? body.seed : undefined,
  };

  const id = `chatcmpl-${crypto.randomBytes(12).toString("hex")}`;
  const created = Math.floor(Date.now() / 1000);
  const stream = body.stream === true;

  if (stream) {
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    let finished = false;
    res.on("close", () => {
      if (!finished) engine.stopGeneration();
    });
    const send = (obj: unknown) => {
      if (!res.writableEnded) res.write(`data: ${JSON.stringify(obj)}\n\n`);
    };
    const streamOptions = (body.stream_options ?? {}) as { include_usage?: boolean };
    const includeUsage = streamOptions.include_usage === true;
    send({ id, object: "chat.completion.chunk", created, model: installed.id, choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }] });
    try {
      const result = await engine.generate({
        ...params,
        onToken: (text) => send({ id, object: "chat.completion.chunk", created, model: installed.id, choices: [{ index: 0, delta: { content: text }, finish_reason: null }] }),
      });
      finished = true;
      const usage = {
        prompt_tokens: result.stats.promptTokens,
        completion_tokens: result.stats.outputTokens,
        total_tokens: result.stats.promptTokens + result.stats.outputTokens,
      };
      send({
        id,
        object: "chat.completion.chunk",
        created,
        model: installed.id,
        choices: [{ index: 0, delta: {}, finish_reason: finishReason(result.stopReason) }],
        ...(includeUsage ? { usage } : {}),
      });
      if (includeUsage) {
        send({ id, object: "chat.completion.chunk", created, model: installed.id, choices: [], usage });
      }
      if (!res.writableEnded) {
        res.write("data: [DONE]\n\n");
        res.end();
      }
    } catch (err) {
      finished = true;
      send({ error: { message: (err as Error)?.message || "Generation failed.", type: "server_error", param: null, code: (err as { code?: string }).code ?? "generation_failed" } });
      if (!res.writableEnded) {
        res.write("data: [DONE]\n\n");
        res.end();
      }
    }
    return;
  }

  if (engine.isGenerationBusy()) {
    openAiError(res, 429, "Light LLM is already generating another response. Retry when it finishes.", "server_error", null, "busy");
    return;
  }
  try {
    const result = await engine.generate(params);
    res.json({
      id,
      object: "chat.completion",
      created,
      model: installed.id,
      choices: [{ index: 0, message: { role: "assistant", content: result.text }, finish_reason: finishReason(result.stopReason) }],
      usage: {
        prompt_tokens: result.stats.promptTokens,
        completion_tokens: result.stats.outputTokens,
        total_tokens: result.stats.promptTokens + result.stats.outputTokens,
      },
      lightllm: {
        time_to_first_token_ms: result.stats.timeToFirstTokenMs,
        tokens_per_second: result.stats.tokensPerSecond,
        quant: installed.quant,
        stop_reason: result.stopReason,
      },
    });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 500;
    openAiError(res, status, (err as Error)?.message || "Generation failed.", "server_error", null, (err as { code?: string }).code ?? "generation_failed");
  }
});

app.post("/v1/embeddings", async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawInput = body.input;
  let inputs: string[];
  if (typeof rawInput === "string") inputs = [rawInput];
  else if (Array.isArray(rawInput) && rawInput.every((x) => typeof x === "string")) inputs = rawInput as string[];
  else {
    openAiError(res, 400, "`input` must be a string or an array of strings.", "invalid_request_error", "input", "invalid_input");
    return;
  }
  if (!inputs.length || inputs.some((s) => !s.length)) {
    openAiError(res, 400, "`input` must not be empty.", "invalid_request_error", "input", "invalid_input");
    return;
  }
  if (body.encoding_format != null && body.encoding_format !== "float") {
    openAiError(res, 400, "Only encoding_format='float' is supported.", "invalid_request_error", "encoding_format", "unsupported_parameter");
    return;
  }
  try {
    const installed = await resolveApiModel(body.model);
    await ensureLoadedForApi(installed);
    if (engine.isGenerationBusy()) {
      openAiError(res, 429, "Light LLM is generating a response. Retry the embeddings request when it finishes.", "server_error", null, "busy");
      return;
    }
    const result = await engine.embed(inputs, undefined);
    res.json({
      object: "list",
      data: result.vectors.map((embedding, index) => ({ object: "embedding", index, embedding })),
      model: installed.id,
      usage: { prompt_tokens: result.promptTokens, total_tokens: result.promptTokens },
    });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 500;
    openAiError(res, status, (err as Error)?.message || "Embedding failed.", status === 404 ? "invalid_request_error" : "server_error", status === 404 ? "model" : null, (err as { code?: string }).code ?? "embedding_failed");
  }
});

app.use("/v1", (_req, res) => {
  openAiError(res, 404, "Unknown API route. See the API page in Light LLM for supported endpoints.", "invalid_request_error", null, "unknown_route");
});

/* ------------------------------------------------------------------ */
/* Static frontend                                                     */
/* ------------------------------------------------------------------ */

const clientDir = path.resolve(process.cwd(), "dist", "client");
const indexHtml = path.join(clientDir, "index.html");
if (fs.existsSync(indexHtml)) {
  app.use(express.static(clientDir, { index: false, maxAge: "1h" }));
  app.use((req, res, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api/") && !req.path.startsWith("/v1/") && !path.extname(req.path)) {
      res.sendFile(indexHtml);
      return;
    }
    next();
  });
}

app.use((req, res) => {
  res.status(404).json({ error: { message: `Not found: ${req.method} ${req.path}`, code: "not_found" } });
});

app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  const anyErr = err as { status?: number; statusCode?: number; code?: string; message?: string; type?: string };
  const status = anyErr?.status ?? anyErr?.statusCode ?? 500;
  const message =
    anyErr?.type === "entity.parse.failed" ? "Request body is not valid JSON." :
    status >= 500 ? (anyErr?.message || "Internal server error.") :
    (anyErr?.message || "Bad request.");
  const code = anyErr?.type === "entity.parse.failed" ? "invalid_json" : anyErr?.code ?? "error";
  if (res.headersSent) {
    if (!res.writableEnded) res.end();
    return;
  }
  if (req.path.startsWith("/v1/")) {
    openAiError(res, status, message, status >= 500 ? "server_error" : "invalid_request_error", null, code);
    return;
  }
  if (status >= 500) console.error(`[light-llm] ${req.method} ${req.path}:`, err);
  res.status(status).json({ error: { message, code } });
});

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */

async function main(): Promise<void> {
  try {
    await engine.init();
  } catch (err) {
    console.error("[light-llm] Inference backend failed to start:", (err as Error)?.message || err);
  }
  setBackendInfo(engine.getBackend());

  const bindHost = envHost() ?? "0.0.0.0";
  // Express 5 calls this callback with an error if the bind fails; the error handler below reports it.
  const server = app.listen(runtimePort, bindHost, (err?: Error) => {
    if (err) return;
    const urlHost = bindHost === "0.0.0.0" || bindHost === "::"
      ? "localhost"
      : bindHost.includes(":") && !bindHost.startsWith("[") ? `[${bindHost}]` : bindHost;
    console.log(`Light LLM ${PACKAGE_VERSION} is running at http://${urlHost}:${runtimePort}`);
    console.log(`Bind address: ${bindHost}:${runtimePort}${bindHost === "0.0.0.0" || bindHost === "::" ? " (all interfaces)" : ""}`);
    console.log(`Data folder: ${DATA_DIR}`);
    console.log(`Models folder: ${modelsDir()}`);
    console.log(`Inference backend: ${engine.getBackend().label}`);
  });
  server.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") console.error(`[light-llm] Port ${runtimePort} is already in use. Stop the other process or choose another port with LIGHTLLM_PORT.`);
    else if (err.code === "EADDRNOTAVAIL" || err.code === "ENOTFOUND") console.error(`[light-llm] Cannot bind to '${bindHost}'. Check LIGHTLLM_HOST (for example 127.0.0.1 or 0.0.0.0).`);
    else console.error("[light-llm] Server failed to start:", err);
    process.exit(1);
  });
  server.requestTimeout = 0;
  server.headersTimeout = 120_000;
  server.keepAliveTimeout = 65_000;

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[light-llm] ${signal} received, shutting down…`);
    try { engine.stopGeneration(); } catch { /* ignore */ }
    try { await engine.unload(); } catch { /* ignore */ }
    server.close(() => {
      closeDb();
      process.exit(0);
    });
    setTimeout(() => { closeDb(); process.exit(0); }, 3000).unref();
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

void main();
