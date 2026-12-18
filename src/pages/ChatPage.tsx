import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown, ArrowUp, Check, ChevronDown, Copy, Cpu, History, MessageSquarePlus, Plus, RefreshCw,
  SlidersHorizontal, Sparkles, Square, Trash2, X,
} from "lucide-react";
import type { Conversation, ConversationSummary, InstalledModel, Message, MessageStats, PublicSettings } from "../../shared/types";
import { formatBytes, formatSpeed } from "../../shared/types";
import { api, streamChat, ApiError } from "../lib/api";
import { useApp } from "../store";
import { Markdown } from "../components/Markdown";
import { CopyButton, Spinner } from "../components/ui";

const SUGGESTIONS = [
  { title: "Explain a concept", prompt: "Explain how memory-mapped model weights work, in simple terms." },
  { title: "Write code", prompt: "Write a Python function that retries a failing HTTP request with exponential backoff." },
  { title: "Compare options", prompt: "Compare 4-bit and 2-bit quantization for local LLMs. What do you trade off?" },
  { title: "Draft a message", prompt: "Draft a short email asking my team to review a project plan by Friday." },
];

interface SettingsDraft {
  systemPrompt: string;
  temperature: number;
  topP: number;
  topK: number;
  maxTokens: number;
  contextSize: number | null;
}

function relativeTime(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return "Just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function StatsLine({ stats }: { stats: MessageStats }) {
  return (
    <div className="msg-stats">
      <span className="msg-stat-strong">{formatSpeed(stats.tokensPerSecond)}</span>
      <span>{stats.outputTokens} tokens</span>
      <span>TTFT {stats.timeToFirstTokenMs >= 1000 ? `${(stats.timeToFirstTokenMs / 1000).toFixed(2)} s` : `${Math.round(stats.timeToFirstTokenMs)} ms`}</span>
      <span>{(stats.totalMs / 1000).toFixed(1)} s total</span>
      <span>Context {stats.contextUsed.toLocaleString()} / {stats.contextSize.toLocaleString()}</span>
      {stats.draftModelName ? <span className="msg-stat-accent">Speculative draft</span> : null}
      {stats.stopReason === "maxTokens" ? <span className="msg-stat-warn">Token limit reached</span> : null}
      {stats.stopReason === "abort" || stats.stopReason === "stopped" ? <span className="msg-stat-warn">Stopped early</span> : null}
    </div>
  );
}

export function ChatPage() {
  const {
    route, navigate, settings, engine, installed, modelsData, recommendation,
    refreshEngine, refreshModels, applyEngine, toast,
  } = useApp();
  const routeCid = route.params.get("c");

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(routeCid);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingConv, setLoadingConv] = useState(false);
  const [modelId, setModelId] = useState<string>("");
  const [draftOverrides, setDraftOverrides] = useState<Record<string, unknown>>({});

  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [streamStatus, setStreamStatus] = useState("");
  const [loadProgress, setLoadProgress] = useState(0);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [railOpen, setRailOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<SettingsDraft | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [stick, setStick] = useState(true);

  const loadedRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const stickRef = useRef(true);
  const inputDraftRef = useRef("");
  const streamingRef = useRef(false);
  streamingRef.current = streaming;

  const installedUsable = useMemo(() => installed.filter((m) => m.exists !== false), [installed]);
  const fallbackModelId = useMemo(() => {
    if (engine?.model && installedUsable.some((m) => m.id === engine.model!.id)) return engine.model.id;
    return installedUsable[0]?.id ?? "";
  }, [engine?.model, installedUsable]);

  const selectedModel: InstalledModel | null = installedUsable.find((m) => m.id === modelId) ?? installedUsable.find((m) => m.id === fallbackModelId) ?? null;
  const effectiveModelId = selectedModel?.id ?? "";

  /* ----------------------------- data loading ----------------------------- */

  const refreshConversations = useCallback(async () => {
    try {
      const { conversations: list } = await api.conversations();
      setConversations(list);
    } catch {
      /* ignore list errors */
    }
  }, []);

  useEffect(() => {
    void refreshConversations();
  }, [refreshConversations]);

  // Keep modelId valid when the installed list or loaded engine changes. In a new chat,
  // switch to a newly loaded model (for example right after onboarding or a benchmark);
  // an existing conversation keeps its own model.
  const lastLoadedRef = useRef<string | null>(null);
  useEffect(() => {
    const loadedId = engine?.model?.id ?? null;
    setModelId((prev) => {
      const prevValid = Boolean(prev && installedUsable.some((m) => m.id === prev));
      if (!activeId) {
        if (loadedId && installedUsable.some((m) => m.id === loadedId) && (loadedId !== lastLoadedRef.current || !prevValid)) return loadedId;
        return prevValid ? prev : fallbackModelId;
      }
      return prevValid ? prev : fallbackModelId;
    });
    lastLoadedRef.current = loadedId;
  }, [installedUsable, fallbackModelId, engine?.model?.id, activeId]);

  const loadConversation = useCallback(async (id: string) => {
    setLoadingConv(true);
    setError(null);
    setStreamText("");
    setStreamStatus("");
    try {
      const { conversation: conv, messages: msgs } = await api.conversation(id);
      loadedRef.current = id;
      setActiveId(id);
      setConversation(conv);
      setMessages(msgs);
      if (conv.modelId) setModelId(conv.modelId);
      setDraftOverrides({});
    } catch (err) {
      loadedRef.current = null;
      setActiveId(null);
      setConversation(null);
      setMessages([]);
      setError(err instanceof ApiError ? err.message : "Could not open that conversation.");
      if (err instanceof ApiError && err.status === 404) navigate("chat");
    } finally {
      setLoadingConv(false);
    }
  }, [navigate]);

  // React to the conversation id in the URL.
  useEffect(() => {
    if (routeCid) {
      if (routeCid !== loadedRef.current) void loadConversation(routeCid);
    } else {
      loadedRef.current = null;
      setActiveId(null);
      setConversation(null);
      setMessages([]);
      setError(null);
      setStreamText("");
      setStreamStatus("");
      setDraftOverrides({});
    }
  }, [routeCid, loadConversation]);

  const reloadFromServer = useCallback(async (id: string) => {
    try {
      const { conversation: conv, messages: msgs } = await api.conversation(id);
      setConversation(conv);
      setMessages(msgs);
    } catch {
      /* conversation may have been deleted */
    }
  }, []);

  /* ------------------------------- scrolling ------------------------------ */

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    stickRef.current = true;
    setStick(true);
  }, []);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    stickRef.current = nearBottom;
    setStick(nearBottom);
  };

  useLayoutEffect(() => {
    if (stickRef.current) {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [messages, streamText, streamStatus]);

  // Keep the textarea height in sync with its content.
  useLayoutEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(200, Math.max(24, ta.scrollHeight))}px`;
  }, [input]);

  /* -------------------------------- sending ------------------------------- */

  const applySettingsDraftTo = useCallback(
    async (id: string) => {
      if (!settingsDraft) return;
      const patch: Record<string, unknown> = {
        systemPrompt: settingsDraft.systemPrompt.trim() ? settingsDraft.systemPrompt : null,
        temperature: settingsDraft.temperature,
        topP: settingsDraft.topP,
        topK: settingsDraft.topK,
        maxTokens: settingsDraft.maxTokens,
        contextSize: settingsDraft.contextSize,
      };
      await api.patchConversation(id, patch);
    },
    [settingsDraft],
  );

  const runStream = useCallback(
    async (opts: { conversationId: string; content?: string; regenerate?: boolean; targetModelId: string }) => {
      setStreaming(true);
      setStopping(false);
      setStreamText("");
      setStreamStatus("Connecting…");
      setLoadProgress(0);
      setError(null);
      stickRef.current = true;
      setStick(true);
      let receivedDone = false;
      try {
        await streamChat(
          {
            conversationId: opts.conversationId,
            ...(opts.regenerate ? { regenerate: true } : { content: opts.content }),
            modelId: opts.targetModelId || undefined,
          },
          (event) => {
            if (event.type === "status") {
              setStreamStatus(event.message);
              if (typeof event.progress === "number") setLoadProgress(event.progress);
            } else if (event.type === "token") {
              setStreamStatus("");
              setStreamText((prev) => prev + event.text);
            } else if (event.type === "done") {
              receivedDone = true;
              setConversation(event.conversation);
              setMessages(event.messages);
              setStreamText("");
              setStreamStatus("");
              setStreaming(false);
              void refreshConversations();
              void refreshEngine();
            } else if (event.type === "error") {
              receivedDone = true;
              setError(event.message);
              setStreaming(false);
              setStreamText("");
              setStreamStatus("");
              void reloadFromServer(opts.conversationId);
              void refreshConversations();
              void refreshEngine();
            }
          },
        );
        if (!receivedDone) {
          setStreaming(false);
          setStreamText("");
          setStreamStatus("");
          void reloadFromServer(opts.conversationId);
        }
      } catch (err) {
        setStreaming(false);
        setStreamText("");
        setStreamStatus("");
        if (err instanceof ApiError) {
          setError(err.message);
          if (err.code === "no_model" || err.code === "model_not_found" || err.code === "file_missing") {
            // The request never started: restore what the user typed.
            if (opts.content) {
              setInput((cur) => cur || opts.content!);
              inputDraftRef.current = opts.content!;
            }
            setMessages((cur) => cur.filter((m) => !m.id.startsWith("optimistic-")));
          } else {
            void reloadFromServer(opts.conversationId);
          }
        } else {
          setError("The connection to the server was interrupted.");
          void reloadFromServer(opts.conversationId);
        }
        void refreshConversations();
        void refreshEngine();
      } finally {
        streamingRef.current = false;
      }
    },
    [refreshConversations, refreshEngine, reloadFromServer],
  );

  const send = useCallback(
    async (textOverride?: string) => {
      const raw = (textOverride ?? input).trim();
      if (!raw || streamingRef.current) return;
      if (!effectiveModelId) {
        setError("No model is installed. Open Models to download one for this machine.");
        return;
      }
      setError(null);
      setInput("");
      inputDraftRef.current = "";
      let cid = activeId;
      let targetConv = conversation;

      if (!cid) {
        try {
          const { conversation: created } = await api.createConversation({ modelId: effectiveModelId });
          cid = created.id;
          targetConv = created;
          loadedRef.current = created.id;
          setActiveId(created.id);
          setConversation(created);
          setMessages([]);
          setConversations((prev) => [{ ...created, messageCount: 0, preview: "" }, ...prev]);
          navigate("chat", { c: created.id });
        } catch (err) {
          setInput(raw);
          setError(err instanceof ApiError ? err.message : "Could not create a conversation.");
          return;
        }
        if (Object.keys(draftOverrides).length) {
          try {
            await api.patchConversation(cid, draftOverrides);
            setDraftOverrides({});
          } catch {
            /* non-fatal: defaults still work */
          }
        }
      } else if (targetConv && targetConv.modelId !== effectiveModelId) {
        try {
          const { conversation: updated } = await api.patchConversation(cid, { modelId: effectiveModelId });
          setConversation(updated);
        } catch {
          /* still pass modelId with the stream request */
        }
      }

      const optimistic: Message = {
        id: `optimistic-${Date.now()}`,
        conversationId: cid,
        role: "user",
        content: raw,
        createdAt: Date.now(),
        stats: null,
      };
      setMessages((prev) => [...prev, optimistic]);
      void runStream({ conversationId: cid, content: raw, targetModelId: effectiveModelId });
    },
    [input, effectiveModelId, activeId, conversation, draftOverrides, navigate, runStream],
  );

  const regenerate = useCallback(() => {
    if (streamingRef.current || !activeId) return;
    if (!messages.length || messages[messages.length - 1].role !== "assistant") return;
    if (!effectiveModelId) {
      setError("No model is installed. Open Models to download one for this machine.");
      return;
    }
    setError(null);
    setMessages((prev) => (prev[prev.length - 1]?.role === "assistant" ? prev.slice(0, -1) : prev));
    void runStream({ conversationId: activeId, regenerate: true, targetModelId: effectiveModelId });
  }, [activeId, messages, effectiveModelId, runStream]);

  const stop = async () => {
    if (!streaming || stopping) return;
    setStopping(true);
    setStreamStatus("Stopping…");
    try {
      await api.stopChat();
    } catch {
      setStopping(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  const copyMessage = async (msg: Message) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === msg.id ? null : cur)), 1600);
    } catch {
      toast("Could not copy to clipboard.", "error");
    }
  };

  /* ----------------------------- conversations ---------------------------- */

  const newChat = () => {
    if (streaming) {
      toast("Stop the current response before starting a new chat.", "info");
      return;
    }
    setRailOpen(false);
    if (!activeId) {
      textareaRef.current?.focus();
      return;
    }
    navigate("chat");
  };

  const openConversation = (id: string) => {
    if (id === activeId) {
      setRailOpen(false);
      return;
    }
    if (streaming) {
      toast("Stop the current response before switching conversations.", "info");
      return;
    }
    setRailOpen(false);
    loadedRef.current = null;
    navigate("chat", { c: id });
  };

  const removeConversation = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    e.preventDefault();
    if (streaming) {
      toast("Stop the current response before deleting conversations.", "info");
      return;
    }
    try {
      await api.deleteConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (id === activeId) {
        loadedRef.current = null;
        navigate("chat");
      }
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not delete the conversation.", "error");
    }
  };

  const changeModel = async (id: string) => {
    if (streaming) {
      toast("Stop the current response before changing models.", "info");
      return;
    }
    setModelId(id);
    const target = installedUsable.find((m) => m.id === id);
    if (!target) return;
    if (activeId && conversation) {
      try {
        const { conversation: updated } = await api.patchConversation(activeId, { modelId: id });
        setConversation(updated);
        const loaded = engine?.model;
        if (loaded && loaded.id !== id) toast(`The next message will load ${target.name} (${target.quant}).`, "info");
      } catch (err) {
        toast(err instanceof ApiError ? err.message : "Could not switch the conversation model.", "error");
      }
    } else if (engine?.model && engine.model.id !== id) {
      toast(`The next message will load ${target.name} (${target.quant}).`, "info");
    }
  };

  /* --------------------------- generation settings ------------------------- */

  const openPanel = () => {
    const s = settings as PublicSettings;
    if (conversation) {
      setSettingsDraft({
        systemPrompt: conversation.systemPrompt ?? "",
        temperature: conversation.temperature ?? s.temperature,
        topP: conversation.topP ?? s.topP,
        topK: conversation.topK ?? s.topK,
        maxTokens: conversation.maxTokens ?? s.maxTokens,
        contextSize: conversation.contextSize,
      });
    } else {
      setSettingsDraft({
        systemPrompt: "",
        temperature: s.temperature,
        topP: s.topP,
        topK: s.topK,
        maxTokens: s.maxTokens,
        contextSize: null,
      });
    }
    setSettingsError(null);
    setPanelOpen(true);
  };

  const applyPanel = async () => {
    if (!settingsDraft) return;
    setSavingSettings(true);
    setSettingsError(null);
    try {
      if (activeId) {
        await applySettingsDraftTo(activeId);
        await reloadFromServer(activeId);
      } else {
        const override: Record<string, unknown> = {
          systemPrompt: settingsDraft.systemPrompt.trim() ? settingsDraft.systemPrompt : null,
          temperature: settingsDraft.temperature,
          topP: settingsDraft.topP,
          topK: settingsDraft.topK,
          maxTokens: settingsDraft.maxTokens,
          contextSize: settingsDraft.contextSize,
        };
        setDraftOverrides(override);
      }
      setPanelOpen(false);
      toast("Generation settings applied to this chat.", "success");
    } catch (err) {
      setSettingsError(err instanceof ApiError ? err.message : "Could not save settings.");
    } finally {
      setSavingSettings(false);
    }
  };

  const resetPanel = () => {
    if (!settings) return;
    const s = settings as PublicSettings;
    setSettingsDraft({
      systemPrompt: "",
      temperature: s.temperature,
      topP: s.topP,
      topK: s.topK,
      maxTokens: s.maxTokens,
      contextSize: null,
    });
  };

  /* --------------------------------- render -------------------------------- */

  const hasInstalled = installedUsable.length > 0;
  const isDraft = !activeId;
  const displayMessages = messages;
  const title = isDraft ? "New chat" : conversation?.title ?? "Chat";
  const loadedModelId = engine?.status === "ready" || engine?.status === "generating" ? engine?.model?.id : null;
  const willLoadOnSend = Boolean(effectiveModelId && loadedModelId !== effectiveModelId);
  const lastAssistantId = useMemo(() => {
    for (let i = displayMessages.length - 1; i >= 0; i--) if (displayMessages[i].role === "assistant") return displayMessages[i].id;
    return null;
  }, [displayMessages]);

  // When there is no model, the welcome screen shows a CTA instead of the composer.
  const recModel = recommendation
    ? modelsData?.models.find((m) => m.id === recommendation.catalogId)
    : null;

  return (
    <div className="chat-layout">
      {railOpen ? <div className="rail-backdrop" onClick={() => setRailOpen(false)} /> : null}
      <aside className={`chat-rail ${railOpen ? "open" : ""}`}>
        <div className="chat-rail-head">
          <button type="button" className="btn primary new-chat-btn" onClick={newChat} disabled={streaming}>
            <Plus size={15} /> New chat
          </button>
          <button type="button" className="icon-btn rail-close" onClick={() => setRailOpen(false)} aria-label="Close conversations">
            <X size={17} />
          </button>
        </div>
        <div className="chat-rail-label">Conversations</div>
        <div className="conv-list">
          {conversations.length === 0 ? (
            <div className="conv-empty">No conversations yet. Start one and it will appear here.</div>
          ) : (
            conversations.map((c) => (
              <a
                key={c.id}
                href={`#/chat?c=${encodeURIComponent(c.id)}`}
                className={`conv-item ${c.id === activeId ? "active" : ""}`}
                onClick={(e) => { e.preventDefault(); openConversation(c.id); }}
              >
                <span className="conv-item-main">
                  <span className="conv-title">{c.title || "New chat"}</span>
                  <span className="conv-meta">
                    {relativeTime(c.updatedAt)}{c.messageCount ? ` · ${c.messageCount} message${c.messageCount === 1 ? "" : "s"}` : ""}
                  </span>
                </span>
                <button type="button" className="conv-delete" onClick={(e) => void removeConversation(e, c.id)} aria-label={`Delete ${c.title || "conversation"}`} title="Delete conversation">
                  <Trash2 size={14} />
                </button>
              </a>
            ))
          )}
        </div>
        <div className="chat-rail-foot">
          <div className="chat-rail-foot-label">Models folder</div>
          <div className="chat-rail-foot-value" title={modelsData?.effectiveModelsDir}>{modelsData?.effectiveModelsDir ?? "—"}</div>
        </div>
      </aside>

      <section className="chat-main">
        <header className="chat-header">
          <div className="chat-header-left">
            <button type="button" className="icon-btn rail-toggle" onClick={() => setRailOpen(true)} aria-label="Open conversations">
              <History size={17} />
            </button>
            <div className="chat-title-wrap">
              <div className="chat-title" title={title}>{title}</div>
              {activeId && conversation ? (
                <div className="chat-subtitle">
                  {streaming ? "Generating…" : `${messages.length} message${messages.length === 1 ? "" : "s"}`}
                </div>
              ) : (
                <div className="chat-subtitle">Local, private, on your machine</div>
              )}
            </div>
          </div>
          <div className="chat-header-right">
            {hasInstalled ? (
              <>
                <div className={`model-select-wrap ${willLoadOnSend ? "will-load" : ""}`}>
                  <Cpu size={14} />
                  <select
                    className="model-select"
                    value={effectiveModelId}
                    onChange={(e) => void changeModel(e.target.value)}
                    disabled={streaming}
                    aria-label="Model for this conversation"
                  >
                    {installedUsable.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} · {m.quant}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={14} className="select-chevron" />
                </div>
                <button type="button" className="icon-btn" onClick={openPanel} aria-label="Generation settings" title="Generation settings">
                  <SlidersHorizontal size={17} />
                </button>
              </>
            ) : null}
          </div>
        </header>

        <div className="chat-scroll" ref={scrollRef} onScroll={onScroll}>
          {loadingConv ? (
            <div className="chat-loading"><Spinner size={18} /> Loading conversation…</div>
          ) : !hasInstalled ? (
            <div className="chat-welcome">
              <div className="welcome-icon"><Sparkles size={22} /></div>
              <h2>Run a capable model on this machine</h2>
              <p>
                No model is installed yet. Light LLM checks your memory, CPU and storage, then offers only models your computer can realistically run.
              </p>
              {recommendation && recModel ? (
                <div className="welcome-rec">
                  <div className="welcome-rec-label">Recommended for your hardware</div>
                  <div className="welcome-rec-name">{recModel.name} <span>{recommendation.quant}</span></div>
                  <div className="welcome-rec-meta">
                    {formatBytes(recommendation.sizeBytes)} · {recommendation.paramsLabel} · {formatSpeed(recommendation.compatibility.estimatedTokensPerSecond)} est.
                  </div>
                  <button type="button" className="btn primary" onClick={() => navigate("models", { model: recommendation.catalogId })}>
                    Review and download
                  </button>
                </div>
              ) : null}
              <div className="welcome-actions">
                <button type="button" className="btn" onClick={() => navigate("models")}>Browse models</button>
                <button type="button" className="btn ghost" onClick={() => navigate("hardware")}>See hardware report</button>
              </div>
              <div className="welcome-fine">Nothing is uploaded. Models run locally on your CPU or GPU.</div>
            </div>
          ) : displayMessages.length === 0 ? (
            <div className="chat-welcome chat-welcome-chat">
              <div className="welcome-icon"><Sparkles size={22} /></div>
              <h2>What can I help you with?</h2>
              <p>
                Chatting with <strong>{selectedModel?.name ?? "your model"}</strong>{selectedModel ? ` (${selectedModel.quant})` : ""}. Everything stays on this device.
              </p>
              <div className="suggestions">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s.title}
                    type="button"
                    className="suggestion-card"
                    onClick={() => {
                      setInput(s.prompt);
                      inputDraftRef.current = s.prompt;
                      window.setTimeout(() => textareaRef.current?.focus(), 0);
                    }}
                  >
                    <span className="suggestion-title">{s.title}</span>
                    <span className="suggestion-prompt">{s.prompt}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="messages">
              {displayMessages.map((m) => (
                <div key={m.id} className={`msg msg-${m.role}`}>
                  {m.role === "user" ? (
                    <div className="msg-user-bubble">{m.content}</div>
                  ) : (
                    <div className="msg-assistant">
                      <div className="msg-assistant-head">
                        <span className="msg-avatar"><Sparkles size={12} /></span>
                        <span className="msg-author">{selectedModel?.name ?? engine?.model?.name ?? "Light LLM"}</span>
                        {m.stats ? <span className="msg-quant">{m.stats.quant}</span> : null}
                      </div>
                      <Markdown content={m.content} />
                      <div className="msg-actions">
                        <button type="button" className="msg-action" onClick={() => void copyMessage(m)}>
                          {copiedId === m.id ? <Check size={13} /> : <Copy size={13} />} {copiedId === m.id ? "Copied" : "Copy"}
                        </button>
                        {m.id === lastAssistantId && !streaming ? (
                          <button type="button" className="msg-action" onClick={regenerate}>
                            <RefreshCw size={13} /> Regenerate
                          </button>
                        ) : null}
                      </div>
                      {m.stats ? <StatsLine stats={m.stats} /> : null}
                    </div>
                  )}
                </div>
              ))}

              {streaming ? (
                <div className="msg msg-assistant">
                  <div className="msg-assistant">
                    <div className="msg-assistant-head">
                      <span className="msg-avatar"><Sparkles size={12} /></span>
                      <span className="msg-author">{selectedModel?.name ?? "Light LLM"}</span>
                      <span className="msg-quant">generating</span>
                    </div>
                    {streamText ? (
                      <>
                        <Markdown content={streamText} />
                        <span className="stream-cursor" aria-hidden="true" />
                      </>
                    ) : (
                      <div className="stream-wait">
                        <Spinner size={14} />
                        <span>{streamStatus || "Thinking…"}</span>
                        {loadProgress > 0 && loadProgress < 1 && /loading/i.test(streamStatus) ? (
                          <span className="stream-progress">{Math.round(loadProgress * 100)}%</span>
                        ) : null}
                      </div>
                    )}
                    <div className="msg-stats msg-stats-live">
                      {engine?.status === "generating" && engine.live ? (
                        <span className="msg-stat-strong">{formatSpeed(engine.live.tokensPerSecond)}</span>
                      ) : null}
                      {engine?.status === "generating" && engine.live ? <span>{engine.live.tokens} tokens so far</span> : null}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {!stick && displayMessages.length > 0 ? (
          <button type="button" className="scroll-bottom" onClick={() => scrollToBottom("smooth")} aria-label="Scroll to bottom">
            <ArrowDown size={15} />
          </button>
        ) : null}

        {error ? (
          <div className="chat-error" role="alert">
            <span>{error}</span>
            <button type="button" className="icon-btn" onClick={() => setError(null)} aria-label="Dismiss error"><X size={15} /></button>
          </div>
        ) : null}

        {hasInstalled ? (
          <div className="composer-wrap">
            <div className="composer">
              <textarea
                ref={textareaRef}
                className="composer-input"
                value={input}
                onChange={(e) => { setInput(e.target.value); inputDraftRef.current = e.target.value; }}
                onKeyDown={onKeyDown}
                placeholder={streaming ? "Generating… press Stop to interrupt." : `Message ${selectedModel?.name ?? "your model"}…`}
                rows={1}
                maxLength={12000}
                disabled={streaming}
                aria-label="Message"
              />
              <div className="composer-bar">
                <div className="composer-hint">
                  {streaming ? (
                    <span className="composer-hint-live"><span className="typing-dots"><i /><i /><i /></span> {streamStatus || "Generating"}</span>
                  ) : (
                    <span><kbd>Enter</kbd> to send · <kbd>Shift</kbd>+<kbd>Enter</kbd> for a new line</span>
                  )}
                </div>
                {streaming ? (
                  <button type="button" className="send-btn stop-btn" onClick={() => void stop()} disabled={stopping} aria-label="Stop generating" title="Stop generating">
                    {stopping ? <Spinner size={14} /> : <Square size={13} fill="currentColor" />}
                    <span>Stop</span>
                  </button>
                ) : (
                  <button type="button" className="send-btn" onClick={() => void send()} disabled={!input.trim()} aria-label="Send message" title="Send message">
                    <ArrowUp size={17} strokeWidth={2.4} />
                  </button>
                )}
              </div>
            </div>
            <div className="composer-fine">
              <span>{selectedModel ? `${selectedModel.name} · ${selectedModel.quant} · ${formatBytes(selectedModel.sizeBytes)}` : ""}</span>
              <span>{willLoadOnSend && engine?.status !== "loading" ? "Loads when you send" : engine?.status === "loading" ? "Loading model…" : engine?.status === "ready" ? "Model loaded" : ""}</span>
            </div>
          </div>
        ) : null}

        {panelOpen && settingsDraft && settings ? (
          <>
            <div className="panel-backdrop" onClick={() => setPanelOpen(false)} />
            <aside className="settings-panel" role="dialog" aria-label="Generation settings">
              <div className="settings-panel-head">
                <div>
                  <div className="settings-panel-title">Generation settings</div>
                  <div className="settings-panel-sub">For this conversation only. Defaults live in Settings.</div>
                </div>
                <button type="button" className="icon-btn" onClick={() => setPanelOpen(false)} aria-label="Close settings"><X size={17} /></button>
              </div>
              <div className="settings-panel-body">
                {settingsError ? <div className="inline-error" role="alert"><span>{settingsError}</span></div> : null}
                <label className="field">
                  <span className="field-label">System prompt</span>
                  <textarea
                    className="input textarea"
                    rows={4}
                    value={settingsDraft.systemPrompt}
                    placeholder={settings.systemPrompt}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, systemPrompt: e.target.value })}
                  />
                  <span className="field-hint">Leave empty to use the default from Settings.</span>
                </label>

                <div className="field">
                  <div className="field-row">
                    <span className="field-label">Temperature</span>
                    <span className="field-value">{settingsDraft.temperature.toFixed(2)}</span>
                  </div>
                  <input type="range" min={0} max={2} step={0.05} value={settingsDraft.temperature} onChange={(e) => setSettingsDraft({ ...settingsDraft, temperature: Number(e.target.value) })} />
                  <span className="field-hint">Lower is more focused, higher is more varied. 0 makes output deterministic.</span>
                </div>

                <div className="field">
                  <div className="field-row">
                    <span className="field-label">Top P</span>
                    <span className="field-value">{settingsDraft.topP.toFixed(2)}</span>
                  </div>
                  <input type="range" min={0.05} max={1} step={0.01} value={settingsDraft.topP} onChange={(e) => setSettingsDraft({ ...settingsDraft, topP: Number(e.target.value) })} />
                </div>

                <div className="field-grid">
                  <label className="field">
                    <span className="field-label">Top K</span>
                    <input type="number" className="input" min={0} max={500} step={1} value={settingsDraft.topK} onChange={(e) => setSettingsDraft({ ...settingsDraft, topK: Math.max(0, Math.min(500, Math.round(Number(e.target.value) || 0))) })} />
                  </label>
                  <label className="field">
                    <span className="field-label">Max new tokens</span>
                    <input type="number" className="input" min={16} max={8192} step={16} value={settingsDraft.maxTokens} onChange={(e) => setSettingsDraft({ ...settingsDraft, maxTokens: Math.max(16, Math.min(8192, Math.round(Number(e.target.value) || 16))) })} />
                  </label>
                </div>

                <div className="field">
                  <div className="field-row">
                    <span className="field-label">Context length</span>
                    {settingsDraft.contextSize != null ? (
                      <button type="button" className="link-btn" onClick={() => setSettingsDraft({ ...settingsDraft, contextSize: null })}>Use auto</button>
                    ) : null}
                  </div>
                  <input
                    type="number"
                    className="input"
                    min={512}
                    max={131072}
                    step={512}
                    value={settingsDraft.contextSize ?? ""}
                    placeholder="Auto (optimized for your memory)"
                    onChange={(e) => {
                      const v = e.target.value;
                      setSettingsDraft({ ...settingsDraft, contextSize: v === "" ? null : Math.max(512, Math.min(131072, Math.round(Number(v) || 512))) });
                    }}
                  />
                  <span className="field-hint">Auto picks the largest context that fits your memory budget. Requests that are too large are reduced safely, and the chat tells you when that happens.</span>
                </div>
              </div>
              <div className="settings-panel-foot">
                <button type="button" className="btn ghost" onClick={resetPanel}>Reset to defaults</button>
                <div className="settings-panel-foot-right">
                  <button type="button" className="btn" onClick={() => setPanelOpen(false)}>Cancel</button>
                  <button type="button" className="btn primary" onClick={() => void applyPanel()} disabled={savingSettings}>
                    {savingSettings ? <Spinner size={14} /> : null} Apply
                  </button>
                </div>
              </div>
            </aside>
          </>
        ) : null}
      </section>
    </div>
  );
}
