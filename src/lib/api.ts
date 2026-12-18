import type {
  BenchmarkRecord,
  ChatStreamEvent,
  ChatStreamRequest,
  Conversation,
  ConversationSummary,
  DownloadJob,
  EngineState,
  HardwareInfo,
  InstalledModel,
  Message,
  ModelsResponse,
  OptimizeResponse,
  PerformanceMetrics,
  PublicSettings,
  SettingsPatch,
} from "../../shared/types";

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 0, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError("Cannot reach the Light LLM server. Is it still running?", 0, "network");
  }
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const body = data as { error?: string | { message?: string; code?: string }; message?: string } | null;
    let message = `Request failed (${res.status}).`;
    let code: string | undefined;
    if (typeof body?.error === "string") message = body.error;
    else if (body?.error && typeof body.error === "object") {
      message = body.error.message ?? message;
      code = body.error.code ?? undefined;
    } else if (body?.message) message = body.message;
    throw new ApiError(message, res.status, code);
  }
  return data as T;
}

function json(method: string, body: unknown): RequestInit {
  return { method, body: JSON.stringify(body) };
}

export const api = {
  health: () => request<{ ok: boolean; name: string; version: string; time: number }>("/api/health"),

  hardware: (force = false) =>
    request<{ hardware: HardwareInfo; recommendation: ModelsResponse["recommendation"]; effectiveModelsDir: string; lastOptimizedAt: number | null }>(
      `/api/hardware${force ? "?force=1" : ""}`,
    ),
  optimize: () => request<OptimizeResponse>("/api/hardware/optimize", { method: "POST" }),

  settings: () => request<{ settings: PublicSettings }>("/api/settings"),
  patchSettings: (patch: SettingsPatch) => request<{ settings: PublicSettings }>("/api/settings", json("PATCH", patch)),
  regenerateApiKey: () => request<{ settings: PublicSettings }>("/api/settings/api-key", { method: "POST" }),

  models: () => request<ModelsResponse>("/api/models"),
  startDownload: (variantId: string) => request<{ job: DownloadJob }>("/api/downloads", json("POST", { variantId })),
  downloads: () => request<{ downloads: DownloadJob[]; installed: InstalledModel[] }>("/api/downloads"),
  pauseDownload: (id: string) => request<{ job: DownloadJob }>(`/api/downloads/${encodeURIComponent(id)}/pause`, { method: "POST" }),
  resumeDownload: (id: string) => request<{ job: DownloadJob }>(`/api/downloads/${encodeURIComponent(id)}/resume`, { method: "POST" }),
  cancelDownload: (id: string) => request<{ ok: boolean }>(`/api/downloads/${encodeURIComponent(id)}`, { method: "DELETE" }),
  deleteModel: (id: string) => request<{ ok: boolean; deletedFiles: boolean }>(`/api/models/${encodeURIComponent(id)}`, { method: "DELETE" }),
  importModel: (body: { path: string; name?: string; copy?: boolean }) =>
    request<{ installed: InstalledModel }>("/api/models/import", json("POST", body)),

  engine: () => request<{ engine: EngineState }>("/api/engine"),
  loadModel: (modelId: string, contextSize?: number | null) =>
    request<{ engine: EngineState }>("/api/engine/load", json("POST", { modelId, ...(contextSize ? { contextSize } : {}) })),
  unloadModel: () => request<{ engine: EngineState }>("/api/engine/unload", { method: "POST" }),

  conversations: () => request<{ conversations: ConversationSummary[] }>("/api/conversations"),
  createConversation: (body: { modelId?: string | null; title?: string } = {}) =>
    request<{ conversation: Conversation }>("/api/conversations", json("POST", body)),
  conversation: (id: string) =>
    request<{ conversation: Conversation; messages: Message[] }>(`/api/conversations/${encodeURIComponent(id)}`),
  patchConversation: (id: string, patch: Record<string, unknown>) =>
    request<{ conversation: Conversation }>(`/api/conversations/${encodeURIComponent(id)}`, json("PATCH", patch)),
  deleteConversation: (id: string) =>
    request<{ ok: boolean }>(`/api/conversations/${encodeURIComponent(id)}`, { method: "DELETE" }),
  clearConversations: () => request<{ ok: boolean }>("/api/conversations", { method: "DELETE" }),
  stopChat: () => request<{ stopped: boolean }>("/api/chat/stop", { method: "POST" }),

  metrics: () => request<PerformanceMetrics>("/api/metrics"),
  benchmarks: () => request<{ benchmarks: BenchmarkRecord[] }>("/api/benchmarks"),
  runBenchmark: (body: { modelIds: string[]; prompt: string; maxTokens: number }) =>
    request<{ record: BenchmarkRecord; benchmarks: BenchmarkRecord[] }>("/api/benchmarks/run", json("POST", body)),
  deleteBenchmark: (id: string) => request<{ ok: boolean }>(`/api/benchmarks/${encodeURIComponent(id)}`, { method: "DELETE" }),
};

/** POST /api/chat/stream and parse the server-sent events. */
export async function streamChat(req: ChatStreamRequest, onEvent: (event: ChatStreamEvent) => void, signal?: AbortSignal): Promise<void> {
  let res: Response;
  try {
    res = await fetch("/api/chat/stream", { ...json("POST", req), headers: { "Content-Type": "application/json" }, signal });
  } catch (err) {
    if ((err as Error)?.name === "AbortError") throw err;
    throw new ApiError("Cannot reach the Light LLM server. Is it still running?", 0, "network");
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: { message?: string; code?: string } | string } | null;
    const message = typeof data?.error === "string" ? data.error : data?.error?.message ?? `Chat request failed (${res.status}).`;
    const code = typeof data?.error === "object" ? data.error?.code : undefined;
    throw new ApiError(message, res.status, code);
  }
  if (!res.body) throw new ApiError("This browser does not support streaming responses.", 0, "no_stream");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const handleFrame = (frame: string) => {
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of frame.split("\n")) {
      if (!line || line.startsWith(":")) continue;
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
    }
    if (!dataLines.length) return;
    try {
      const payload = JSON.parse(dataLines.join("\n")) as ChatStreamEvent & { type?: string };
      if (!payload.type) (payload as { type?: string }).type = eventName;
      onEvent(payload);
    } catch {
      /* ignore malformed frame */
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      handleFrame(frame);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) handleFrame(buffer);
}
