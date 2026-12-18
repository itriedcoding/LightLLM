import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, Check, ChevronRight, Cpu, Download, ExternalLink, FolderOpen, HardDrive, Loader2,
  MessageSquare, Pause, Play, RefreshCw, Search, Sparkles, Square, Trash2, Upload, X, Zap,
} from "lucide-react";
import type { DownloadJob, InstalledModel, ModelVariantView, ModelView } from "../../shared/types";
import { formatBytes, formatDuration, formatSpeed } from "../../shared/types";
import { api, ApiError } from "../lib/api";
import { useApp } from "../store";
import { CompatBadge, Modal, PageHeader, ProgressBar, Segmented, Spinner, Switch } from "../components/ui";

type Filter = "all" | "compatible" | "installed";

const DOWNLOAD_STATUS: Record<DownloadJob["status"], string> = {
  queued: "Queued",
  downloading: "Downloading",
  paused: "Paused",
  verifying: "Verifying checksum",
  error: "Download error",
};

export function ModelsPage() {
  const {
    route, modelsData, downloads, installed, engine, recommendation, refreshModels, refreshEngine, refreshHardware,
    applyEngine, toast, navigate,
  } = useApp();

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [busy, setBusy] = useState<{ kind: string; id: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<InstalledModel | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importPath, setImportPath] = useState("");
  const [importName, setImportName] = useState("");
  const [importCopy, setImportCopy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const detailRef = useRef<HTMLDivElement>(null);
  const listTopRef = useRef<HTMLDivElement>(null);

  const models = modelsData?.models ?? [];
  const [initialized, setInitialized] = useState(false);

  const selectModel = useCallback((model: ModelView, opts?: { keepVariant?: boolean; scroll?: boolean }) => {
    setSelectedModelId(model.id);
    setSelectedVariantId((prev) => {
      if (opts?.keepVariant && prev && model.variants.some((v) => v.id === prev)) return prev;
      const recommended = recommendation?.catalogId === model.id ? model.variants.find((v) => v.id === recommendation.variantId) : null;
      const installedVariant = model.variants.find((v) => v.installed);
      const best = model.variants.find((v) => v.id === model.bestVariantId);
      const compatible = model.variants.find((v) => v.compatibility.status === "compatible");
      return recommended?.id ?? installedVariant?.id ?? best?.id ?? compatible?.id ?? model.variants[0]?.id ?? null;
    });
    setError(null);
    window.history.replaceState(null, "", `#/models?model=${encodeURIComponent(model.id)}`);
    if (opts?.scroll && detailRef.current && window.matchMedia("(max-width: 1080px)").matches) {
      window.setTimeout(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 30);
    }
  }, [recommendation]);

  // Initial selection: URL param, then recommendation, then first model.
  useEffect(() => {
    if (!models.length || initialized) return;
    const wanted = route.params.get("model");
    const found = (wanted && models.find((m) => m.id === wanted)) || (recommendation && models.find((m) => m.id === recommendation.catalogId)) || models[0];
    if (found) selectModel(found);
    setInitialized(true);
  }, [models, initialized, route.params, recommendation, selectModel]);

  // React to external navigation to #/models?model=...
  const routeModel = route.params.get("model");
  useEffect(() => {
    if (!routeModel || !models.length) return;
    if (routeModel === selectedModelId) return;
    const found = models.find((m) => m.id === routeModel);
    if (found) selectModel(found);
  }, [routeModel, models, selectedModelId, selectModel]);

  const selectedModel = models.find((m) => m.id === selectedModelId) ?? null;
  const selectedVariant: ModelVariantView | null =
    selectedModel?.variants.find((v) => v.id === selectedVariantId) ??
    selectedModel?.variants.find((v) => v.id === selectedModel.bestVariantId) ??
    selectedModel?.variants[0] ??
    null;

  const selectedJob = selectedVariant ? downloads.find((d) => d.variantId === selectedVariant.id) ?? null : null;
  const selectedInstalled: InstalledModel | null = selectedVariant ? installed.find((m) => m.id === selectedVariant.id) ?? null : null;
  const selectedLoaded = Boolean(selectedInstalled && engine?.model?.id === selectedInstalled.id);
  const deletingLoaded = Boolean(deleteTarget && engine?.model?.id === deleteTarget.id);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return models.filter((m) => {
      if (filter === "installed" && !m.installed) return false;
      if (filter === "compatible" && !m.variants.some((v) => v.compatibility.status === "compatible")) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.family.toLowerCase().includes(q) ||
        m.repo.toLowerCase().includes(q) ||
        m.paramsLabel.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.highlights.some((h) => h.toLowerCase().includes(q))
      );
    });
  }, [models, search, filter]);

  const installedSorted = useMemo(() => {
    return [...installed].sort((a, b) => {
      const aLoaded = engine?.model?.id === a.id ? 0 : 1;
      const bLoaded = engine?.model?.id === b.id ? 0 : 1;
      if (aLoaded !== bLoaded) return aLoaded - bLoaded;
      return b.createdAt - a.createdAt;
    });
  }, [installed, engine?.model?.id]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([refreshModels(), refreshHardware(false), refreshEngine()]);
    } finally {
      setRefreshing(false);
    }
  };

  /* ------------------------------- actions -------------------------------- */

  const startDownload = async (variant: ModelVariantView) => {
    setBusy({ kind: "download", id: variant.id });
    setError(null);
    try {
      await api.startDownload(variant.id);
      await refreshModels();
      toast(`Download started: ${selectedModel?.name ?? variant.catalogId} ${variant.quant}.`, "success");
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Could not start the download.";
      setError(message);
      toast(message, "error");
    } finally {
      setBusy(null);
    }
  };

  const pauseDownload = async (job: DownloadJob) => {
    setBusy({ kind: "pause", id: job.id });
    try {
      await api.pauseDownload(job.id);
      await refreshModels();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not pause the download.");
    } finally {
      setBusy(null);
    }
  };

  const resumeDownload = async (job: DownloadJob) => {
    setBusy({ kind: "resume", id: job.id });
    setError(null);
    try {
      await api.resumeDownload(job.id);
      await refreshModels();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not resume the download.");
    } finally {
      setBusy(null);
    }
  };

  const cancelDownload = async (job: DownloadJob) => {
    setBusy({ kind: "cancel", id: job.id });
    try {
      await api.cancelDownload(job.id);
      await refreshModels();
      toast("Download cancelled. Partial files were removed.", "info");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not cancel the download.");
    } finally {
      setBusy(null);
    }
  };

  const loadModel = async (model: InstalledModel, thenChat = false) => {
    setBusy({ kind: "load", id: model.id });
    setError(null);
    try {
      const { engine: state } = await api.loadModel(model.id);
      applyEngine(state);
      if (state.status === "ready" && thenChat) {
        navigate("chat");
      } else if (state.status === "ready") {
        toast(`${model.name} is loaded and ready.`, "success");
      } else if (state.error) {
        setError(state.error);
      }
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Could not load the model.";
      setError(message);
      toast(message, "error");
      await refreshEngine();
    } finally {
      setBusy(null);
    }
  };

  const unload = async () => {
    setBusy({ kind: "unload", id: "engine" });
    setError(null);
    try {
      const { engine: state } = await api.unloadModel();
      applyEngine(state);
      toast("Model unloaded. Memory was released.", "info");
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Could not unload the model.";
      setError(message);
    } finally {
      setBusy(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setBusy({ kind: "delete", id: target.id });
    try {
      await api.deleteModel(target.id);
      await Promise.all([refreshModels(), refreshEngine()]);
      setDeleteTarget(null);
      toast(`${target.name} was removed.`, "success");
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Could not delete the model.";
      setError(message);
      toast(message, "error");
    } finally {
      setBusy(null);
    }
  };

  const submitImport = async () => {
    if (!importPath.trim()) {
      setImportError("Enter the full path to a .gguf file.");
      return;
    }
    setImporting(true);
    setImportError(null);
    try {
      const { installed: model } = await api.importModel({ path: importPath.trim(), name: importName.trim() || undefined, copy: importCopy });
      await refreshModels();
      setImportOpen(false);
      setImportPath("");
      setImportName("");
      setImportCopy(false);
      toast(`Imported ${model.name} (${model.quant}).`, "success");
    } catch (err) {
      setImportError(err instanceof ApiError ? err.message : "Could not import that model.");
    } finally {
      setImporting(false);
    }
  };

  const openImport = () => {
    setImportError(null);
    setImportOpen(true);
  };

  const selectRecommendation = () => {
    const rec = recommendation && models.find((m) => m.id === recommendation.catalogId);
    if (rec) {
      selectModel(rec);
      listTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const loadedModel = engine?.model ?? null;
  const loading = engine?.status === "loading";

  /* -------------------------------- render -------------------------------- */

  return (
    <div className="models-page">
      <PageHeader
        title="Models"
        description="Browse open models, see what this machine can realistically run, and download directly from Hugging Face."
        actions={
          <>
            <button type="button" className="btn" onClick={() => void refresh()} disabled={refreshing}>
              <RefreshCw size={15} className={refreshing ? "spin" : ""} /> Refresh
            </button>
            <button type="button" className="btn" onClick={openImport}>
              <Upload size={15} /> Import GGUF
            </button>
          </>
        }
      />

      {recommendation ? (
        <section className="rec-banner">
          <div className="rec-banner-icon"><Sparkles size={17} /></div>
          <div className="rec-banner-main">
            <div className="rec-banner-kicker">Recommended for this machine</div>
            <div className="rec-banner-title">
              {recommendation.name} <span className="rec-banner-quant">{recommendation.quant}</span>
              <CompatBadge level={recommendation.level} small />
            </div>
            <div className="rec-banner-sub">
              {recommendation.reason}
            </div>
          </div>
          <div className="rec-banner-side">
            <div className="rec-banner-stat">
              <span>{formatBytes(recommendation.sizeBytes)}</span>
              <small>download</small>
            </div>
            <div className="rec-banner-stat">
              <span>{formatSpeed(recommendation.compatibility.estimatedTokensPerSecond)}</span>
              <small>est. speed</small>
            </div>
            <button type="button" className="btn sm" onClick={selectRecommendation}>View model</button>
          </div>
        </section>
      ) : null}

      <section className="section">
        <div className="section-head">
          <div>
            <h2 className="section-title">Installed</h2>
            <p className="section-sub">
              {installed.length
                ? `${installed.length} model${installed.length === 1 ? "" : "s"} on disk · ${formatBytes(installed.reduce((a, m) => a + m.sizeBytes, 0))} total`
                : "Nothing installed yet. Pick a compatible model below to download it."}
            </p>
          </div>
          {loadedModel ? (
            <div className="loaded-pill">
              <span className="loaded-dot" /> Loaded: <strong>{loadedModel.name}</strong>
              <span className="loaded-pill-meta">{loadedModel.actual.threads} threads · {loadedModel.actual.contextSize.toLocaleString()} ctx</span>
            </div>
          ) : loading ? (
            <div className="loaded-pill loaded-pill-loading">
              <Loader2 size={13} className="spin" /> {engine?.loadStage || "Loading model"} · {Math.round((engine?.loadProgress ?? 0) * 100)}%
            </div>
          ) : null}
        </div>

        {loading ? (
          <div className="load-progress-row">
            <ProgressBar value={(engine?.loadProgress ?? 0) * 100} />
            <span>{engine?.loadStage || "Loading model weights…"} — {Math.round((engine?.loadProgress ?? 0) * 100)}%</span>
          </div>
        ) : null}

        {installedSorted.length === 0 ? (
          <div className="installed-empty">
            <HardDrive size={18} />
            <span>Installed models appear here with quick actions to load, chat, unload or delete.</span>
          </div>
        ) : (
          <div className="installed-list">
            {installedSorted.map((m) => {
              const isLoaded = engine?.model?.id === m.id;
              const isGenerating = isLoaded && engine?.status === "generating";
              const isBusyLoad = busy?.kind === "load" && busy.id === m.id;
              const isAnyLoad = engine?.status === "loading";
              return (
                <div key={m.id} className={`installed-row ${isLoaded ? "loaded" : ""}`}>
                  <div className="installed-main">
                    <div className="installed-title-row">
                      <span className="installed-name">{m.name}</span>
                      <span className="chip">{m.quant}</span>
                      {m.source === "imported" ? <span className="chip chip-muted">Imported</span> : null}
                      {isLoaded ? (
                        <span className="chip chip-loaded">
                          <span className="loaded-dot" /> {isGenerating ? "Generating" : engine?.status === "loading" ? "Loading" : "Loaded"}
                        </span>
                      ) : null}
                    </div>
                    <div className="installed-meta">
                      {formatBytes(m.sizeBytes)} · {m.paramsB >= 1 ? `${m.paramsB < 10 ? m.paramsB.toFixed(1).replace(/\.0$/, "") : Math.round(m.paramsB)}B params` : `${Math.round(m.paramsB * 1000)}M params`} · {Math.round(m.contextLength / 1024)}K context
                      {m.copied !== undefined && m.source === "imported" ? (m.copied ? " · copied into library" : " · referenced in place") : ""}
                    </div>
                    <div className="installed-path" title={m.path}>{m.path}</div>
                  </div>
                  <div className="installed-actions">
                    {isLoaded && engine?.status === "ready" ? (
                      <>
                        <button type="button" className="btn sm primary" onClick={() => navigate("chat")}>
                          <MessageSquare size={14} /> Chat
                        </button>
                        <button type="button" className="btn sm" onClick={() => void unload()} disabled={busy?.kind === "unload"}>
                          {busy?.kind === "unload" ? <Spinner size={13} /> : <Square size={13} />} Unload
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => void loadModel(m)}
                        disabled={isAnyLoad || isBusyLoad || isGenerating || busy?.kind === "load"}
                      >
                        {isBusyLoad || (isLoaded && engine?.status === "loading") ? <Spinner size={13} /> : <Play size={14} />} {isLoaded && engine?.status === "loading" ? "Loading…" : "Load"}
                      </button>
                    )}
                    <button type="button" className="icon-btn danger-hover" onClick={() => setDeleteTarget(m)} aria-label={`Delete ${m.name}`} title="Delete model">
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="models-layout">
        <section className="models-library" ref={listTopRef}>
          <div className="section-head">
            <div>
              <h2 className="section-title">Model library</h2>
              <p className="section-sub">Sizes, checksums and compatibility come from real files and your detected hardware.</p>
            </div>
          </div>
          <div className="library-tools">
            <div className="search-wrap">
              <Search size={15} />
              <input
                className="search-input"
                placeholder="Search models, families or licenses…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search models"
              />
              {search ? (
                <button type="button" className="icon-btn search-clear" onClick={() => setSearch("")} aria-label="Clear search"><X size={14} /></button>
              ) : null}
            </div>
            <Segmented<Filter>
              size="sm"
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: `All ${models.length}` },
                { value: "compatible", label: "Compatible" },
                { value: "installed", label: "Installed" },
              ]}
            />
          </div>

          {!modelsData ? (
            <div className="library-empty"><Spinner size={16} /> Loading model library…</div>
          ) : filtered.length === 0 ? (
            <div className="library-empty">
              <p>No models match {search ? `“${search}”` : "this filter"}.</p>
              {filter !== "all" || search ? (
                <button type="button" className="btn sm" onClick={() => { setSearch(""); setFilter("all"); }}>Clear filters</button>
              ) : null}
            </div>
          ) : (
            <div className="model-list">
              {filtered.map((m) => {
                const active = m.id === selectedModelId;
                const best = m.variants.find((v) => v.id === m.bestVariantId) ?? m.variants[0];
                const anyCompatible = m.variants.some((v) => v.compatibility.status === "compatible");
                return (
                  <button
                    key={m.id}
                    type="button"
                    className={`model-card ${active ? "active" : ""}`}
                    onClick={() => selectModel(m, { scroll: true })}
                    aria-pressed={active}
                  >
                    <div className="model-card-main">
                      <div className="model-card-title-row">
                        <span className="model-card-name">{m.name}</span>
                        <span className="model-card-params">{m.paramsLabel}</span>
                        {m.recommended ? <span className="chip chip-rec"><Sparkles size={11} /> Recommended</span> : null}
                        {m.installed ? <span className="chip chip-installed"><Check size={11} /> Installed{m.installedVariantCount > 1 ? ` ×${m.installedVariantCount}` : ""}</span> : null}
                      </div>
                      <p className="model-card-desc">{m.description}</p>
                      <div className="model-card-meta">
                        <span>{m.family}</span>
                        <span>{m.license}</span>
                        <span>{Math.round(m.contextLength / 1024)}K context</span>
                        {best ? <span>from {formatBytes(m.variants.reduce((min, v) => (v.compatibility.status === "compatible" && v.sizeBytes < min ? v.sizeBytes : min), Number.POSITIVE_INFINITY) === Infinity ? Math.min(...m.variants.map((v) => v.sizeBytes)) : m.variants.filter((v) => v.compatibility.status === "compatible").reduce((min, v) => Math.min(min, v.sizeBytes), Number.POSITIVE_INFINITY))}</span> : null}
                      </div>
                    </div>
                    <div className="model-card-side">
                      {best ? (
                        <>
                          <CompatBadge level={m.variants.some((v) => v.compatibility.status === "compatible") ? best.compatibility.level : "unsupported"} small />
                          <span className="model-card-best">{best.quant}</span>
                        </>
                      ) : null}
                      <ChevronRight size={16} className="model-card-chevron" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          <div className="library-foot">
            <FolderOpen size={13} /> <span>Models folder: <code>{modelsData?.effectiveModelsDir ?? "—"}</code></span>
            <span className="library-foot-count">{anyCompatibleCount(models)} compatible of {models.length}</span>
          </div>
        </section>

        <aside className="model-detail" ref={detailRef}>
          {!selectedModel || !selectedVariant ? (
            <div className="detail-empty">
              <div className="detail-empty-icon"><Sparkles size={20} /></div>
              <h3>Select a model</h3>
              <p>Choose a model from the library to see its quantizations, compatibility, speed estimate and download options.</p>
            </div>
          ) : (
            <div className="detail-body">
              <div className="detail-head">
                <div className="detail-title-row">
                  <h2>{selectedModel.name}</h2>
                  <span className="chip">{selectedModel.paramsLabel}</span>
                </div>
                <div className="detail-meta">
                  <span>{selectedModel.family}</span>
                  <span>{selectedModel.license}</span>
                  <span>{Math.round(selectedModel.contextLength / 1024)}K context</span>
                  <a href={`https://huggingface.co/${selectedModel.repo}`} target="_blank" rel="noreferrer noopener">
                    {selectedModel.repo} <ExternalLink size={11} />
                  </a>
                </div>
              </div>

              <p className="detail-desc">{selectedModel.description}</p>
              {selectedModel.highlights.length ? (
                <div className="detail-highlights">
                  {selectedModel.highlights.map((h) => <span key={h} className="highlight-chip">{h}</span>)}
                </div>
              ) : null}

              <div className="detail-section">
                <div className="detail-section-head">
                  <span className="detail-label">Quantization variant</span>
                  <span className="detail-count">{selectedModel.variants.length} variants</span>
                </div>
                <div className="variant-list" role="radiogroup" aria-label="Quantization variants">
                  {selectedModel.variants.map((v) => {
                    const active = v.id === selectedVariant.id;
                    const job = downloads.find((d) => d.variantId === v.id);
                    return (
                      <button
                        key={v.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`variant-row ${active ? "active" : ""}`}
                        onClick={() => { setSelectedVariantId(v.id); setError(null); }}
                      >
                        <span className="radio" aria-hidden="true" />
                        <span className="variant-main">
                          <span className="variant-name">{v.quant} <span className="variant-bits">{v.kind}</span></span>
                          <span className="variant-sub">{formatBytes(v.sizeBytes)} · {v.effectiveBpw.toFixed(2)} bpw</span>
                        </span>
                        <span className="variant-side">
                          {v.installed ? <span className="chip chip-installed"><Check size={10} /> Installed</span> : null}
                          {!v.installed && job && job.status !== "error" ? <span className="chip chip-muted">{DOWNLOAD_STATUS[job.status]}</span> : null}
                          <CompatBadge level={v.compatibility.level} small />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={`variant-detail compat-${selectedVariant.compatibility.level}`}>
                <div className="variant-detail-head">
                  <div>
                    <div className="detail-label">Selected: {selectedVariant.quant} · {selectedVariant.kind}</div>
                    <div className="variant-summary">{selectedVariant.compatibility.summary}</div>
                  </div>
                  <CompatBadge level={selectedVariant.compatibility.level} />
                </div>

                <div className="metric-grid">
                  <div className="metric">
                    <span className="metric-label">Download size</span>
                    <span className="metric-value">{formatBytes(selectedVariant.sizeBytes)}</span>
                  </div>
                  <div className="metric">
                    <span className="metric-label">Memory needed</span>
                    <span className="metric-value">{formatBytes(selectedVariant.compatibility.memoryNeededBytes)}</span>
                  </div>
                  <div className="metric">
                    <span className="metric-label">Planned context</span>
                    <span className="metric-value">{selectedVariant.compatibility.plannedContext > 0 ? `${selectedVariant.compatibility.plannedContext.toLocaleString()} tokens` : "—"}</span>
                  </div>
                  <div className="metric">
                    <span className="metric-label">Estimated speed</span>
                    <span className="metric-value">{formatSpeed(selectedVariant.compatibility.estimatedTokensPerSecond)}</span>
                  </div>
                  <div className="metric">
                    <span className="metric-label">KV cache</span>
                    <span className="metric-value">{selectedVariant.compatibility.kvCacheType.toUpperCase()} · {formatBytes(selectedVariant.compatibility.kvCacheBytes)}</span>
                  </div>
                  <div className="metric">
                    <span className="metric-label">Free disk</span>
                    <span className="metric-value">{formatBytes(selectedVariant.compatibility.freeDiskBytes)}</span>
                  </div>
                </div>

                {selectedVariant.compatibility.reasons.length ? (
                  <ul className="reason-list">
                    {selectedVariant.compatibility.reasons.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                ) : null}
                <div className="speed-note">{selectedVariant.compatibility.estimatedSpeedNote}</div>
                {selectedVariant.note ? <div className="speed-note">{selectedVariant.note}</div> : null}
              </div>

              {error ? (
                <div className="inline-error" role="alert">
                  <span>{error}</span>
                  <button type="button" className="icon-btn" onClick={() => setError(null)} aria-label="Dismiss error"><X size={15} /></button>
                </div>
              ) : null}

              <div className="detail-actions">
                {selectedJob ? (
                  <div className="download-panel">
                    <div className="download-panel-head">
                      <div>
                        <div className="download-panel-title">
                          {DOWNLOAD_STATUS[selectedJob.status]}
                          {selectedJob.status === "downloading" || selectedJob.status === "queued" || selectedJob.status === "verifying" ? <Loader2 size={13} className="spin" /> : null}
                        </div>
                        <div className="download-panel-sub">
                          {formatBytes(selectedJob.bytesDownloaded)} of {formatBytes(selectedJob.bytesTotal)}
                          {selectedJob.status === "downloading" && selectedJob.speedBps > 0 ? ` · ${formatBytes(selectedJob.speedBps)}/s` : ""}
                          {selectedJob.status === "downloading" && selectedJob.etaSeconds != null ? ` · ${formatDuration(selectedJob.etaSeconds)} left` : ""}
                        </div>
                      </div>
                      <div className="download-panel-pct">{selectedJob.bytesTotal > 0 ? Math.round((selectedJob.bytesDownloaded / selectedJob.bytesTotal) * 100) : 0}%</div>
                    </div>
                    <ProgressBar value={selectedJob.bytesTotal > 0 ? (selectedJob.bytesDownloaded / selectedJob.bytesTotal) * 100 : 0} />
                    {selectedJob.filesTotal > 1 ? (
                      <div className="download-panel-file">File {selectedJob.fileIndex + 1} of {selectedJob.filesTotal}: {selectedJob.currentFile}</div>
                    ) : null}
                    {selectedJob.status === "verifying" ? <div className="download-panel-file">Verifying SHA-256 checksums against Hugging Face…</div> : null}
                    {selectedJob.status === "error" ? <div className="download-error">{selectedJob.error ?? "The download stopped unexpectedly. Resume to retry."}</div> : null}
                    <div className="download-panel-actions">
                      {selectedJob.status === "downloading" || selectedJob.status === "queued" ? (
                        <button type="button" className="btn sm" onClick={() => void pauseDownload(selectedJob)} disabled={busy?.kind === "pause"}>
                          {busy?.kind === "pause" ? <Spinner size={13} /> : <Pause size={13} />} Pause
                        </button>
                      ) : null}
                      {selectedJob.status === "paused" || selectedJob.status === "error" ? (
                        <button type="button" className="btn sm primary" onClick={() => void resumeDownload(selectedJob)} disabled={busy?.kind === "resume"}>
                          {busy?.kind === "resume" ? <Spinner size={13} /> : <Play size={13} />} {selectedJob.status === "error" ? "Retry download" : "Resume download"}
                        </button>
                      ) : null}
                      <button type="button" className="btn sm ghost" onClick={() => void cancelDownload(selectedJob)} disabled={busy?.kind === "cancel"}>
                        {busy?.kind === "cancel" ? <Spinner size={13} /> : <X size={13} />} Cancel
                      </button>
                    </div>
                  </div>
                ) : selectedInstalled ? (
                  <>
                    {selectedLoaded && engine?.status === "ready" ? (
                      <button type="button" className="btn primary detail-primary" onClick={() => navigate("chat")}>
                        <MessageSquare size={15} /> Chat with {selectedModel.name}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn primary detail-primary"
                        onClick={() => void loadModel(selectedInstalled, true)}
                        disabled={loading || busy?.kind === "load"}
                      >
                        {loading || busy?.kind === "load" ? <Spinner size={14} /> : <Play size={15} />}
                        {loading ? `${Math.round((engine?.loadProgress ?? 0) * 100)}% · loading…` : busy?.kind === "load" ? "Loading…" : "Load & chat"}
                      </button>
                    )}
                    {selectedLoaded ? (
                      <button type="button" className="btn" onClick={() => void unload()} disabled={busy?.kind === "unload" || loading}>
                        {busy?.kind === "unload" ? <Spinner size={14} /> : <Square size={14} />} Unload
                      </button>
                    ) : null}
                    <button type="button" className="btn ghost danger-hover" onClick={() => setDeleteTarget(selectedInstalled)}>
                      <Trash2 size={14} /> Delete
                    </button>
                  </>
                ) : selectedVariant.compatibility.status !== "compatible" ? (
                  <div className="unsupported-box">
                    <AlertTriangle size={16} />
                    <div>
                      <strong>Light LLM will not download this on your device.</strong>
                      <p>{selectedVariant.compatibility.reasons[0] ?? "Your hardware cannot realistically execute this model."} Try a smaller variant or a smaller model.</p>
                    </div>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn primary detail-primary"
                      onClick={() => void startDownload(selectedVariant)}
                      disabled={busy?.kind === "download"}
                    >
                      {busy?.kind === "download" ? <Spinner size={14} /> : <Download size={15} />} Download {formatBytes(selectedVariant.sizeBytes)}
                    </button>
                    <div className="detail-fine">
                      <Zap size={12} /> Downloads straight from Hugging Face, resumes after pause, and verifies every file's SHA-256 before it is installed.
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Import modal */}
      <Modal
        open={importOpen}
        onClose={() => { if (!importing) setImportOpen(false); }}
        title="Import a GGUF model"
        subtitle="Bring a .gguf model you already have. Light LLM reads its metadata to build an execution plan."
        footer={
          <>
            <button type="button" className="btn ghost" onClick={() => setImportOpen(false)} disabled={importing}>Cancel</button>
            <button type="button" className="btn primary" onClick={() => void submitImport()} disabled={importing || !importPath.trim()}>
              {importing ? <Spinner size={14} /> : <Upload size={15} />} {importing ? "Inspecting…" : "Import model"}
            </button>
          </>
        }
      >
        <div className="form-stack">
          {importError ? <div className="inline-error" role="alert"><span>{importError}</span></div> : null}
          <label className="field">
            <span className="field-label">Path to .gguf file</span>
            <input
              className="input mono"
              placeholder="/home/you/models/model-Q4_K_M.gguf"
              value={importPath}
              onChange={(e) => setImportPath(e.target.value)}
              autoFocus
              spellCheck={false}
            />
            <span className="field-hint">Use the first file of a split model; the other shards next to it are detected automatically.</span>
          </label>
          <label className="field">
            <span className="field-label">Display name <span className="field-optional">optional</span></span>
            <input className="input" placeholder="Taken from the model metadata if empty" value={importName} onChange={(e) => setImportName(e.target.value)} />
          </label>
          <div className="import-copy-row">
            <Switch
              checked={importCopy}
              onChange={setImportCopy}
              label="Copy into the Light LLM models folder"
              description="Off: use the file where it is. On: copy it into the library so it is managed with other models."
            />
          </div>
        </div>
      </Modal>

      {/* Delete confirmation */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => { if (busy?.kind !== "delete") setDeleteTarget(null); }}
        title="Delete this model?"
        width={460}
        footer={
          <>
            <button type="button" className="btn ghost" onClick={() => setDeleteTarget(null)} disabled={busy?.kind === "delete"}>Cancel</button>
            <button type="button" className="btn danger" onClick={() => void confirmDelete()} disabled={busy?.kind === "delete"}>
              {busy?.kind === "delete" ? <Spinner size={14} /> : <Trash2 size={14} />} Delete model
            </button>
          </>
        }
      >
        {deleteTarget ? (
          <div className="confirm-body">
            <p><strong>{deleteTarget.name}</strong> <span className="muted">({deleteTarget.quant}, {formatBytes(deleteTarget.sizeBytes)})</span> will be removed from Light LLM.</p>
            <ul className="confirm-list">
              {deleteTarget.copied ? <li>The downloaded model files will be deleted from disk.</li> : <li>The original file stays where it is on disk; only the library entry is removed.</li>}
              {deletingLoaded ? <li>The model is currently loaded and will be unloaded first.</li> : null}
              <li>Conversations keep their history, but you will need another model to continue them.</li>
            </ul>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function anyCompatibleCount(models: ModelView[]): number {
  return models.filter((m) => m.variants.some((v) => v.compatibility.status === "compatible")).length;
}
