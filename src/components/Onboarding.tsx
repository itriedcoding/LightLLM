import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Download, HardDrive, Loader2, Play, Sparkles, X } from "lucide-react";
import type { InstalledModel, ModelVariantView, RecommendedModel } from "../../shared/types";
import { formatBytes, formatDuration, formatSpeed } from "../../shared/types";
import { api, ApiError } from "../lib/api";
import { useApp } from "../store";
import { CompatBadge, Modal, ProgressBar, Spinner } from "./ui";

type Step = "hardware" | "model" | "download" | "loading" | "ready";

type Choice =
  | { kind: "variant"; variant: ModelVariantView; catalogId: string; paramsLabel: string; modelName: string }
  | { kind: "installed"; installed: InstalledModel };

interface Alt {
  variant: ModelVariantView;
  catalogId: string;
  paramsLabel: string;
  modelName: string;
  reason: string;
}

export function Onboarding() {
  const {
    onboardingOpen, setOnboardingOpen, hardware, modelsData, recommendation, installed, downloads, engine,
    refreshModels, refreshEngine, patchSettings, applyEngine, navigate, toast,
  } = useApp();
  const [step, setStep] = useState<Step>("hardware");
  const [choice, setChoice] = useState<Choice | null>(null);
  const [starting, setStarting] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset the flow whenever the modal is opened.
  useEffect(() => {
    if (onboardingOpen) {
      setStep("hardware");
      setChoice(null);
      setError(null);
      setStarting(false);
      setFinishing(false);
    }
  }, [onboardingOpen]);

  const recVariant = useMemo<ModelVariantView | null>(() => {
    if (!recommendation || !modelsData) return null;
    const model = modelsData.models.find((m) => m.id === recommendation.catalogId);
    return model?.variants.find((v) => v.id === recommendation.variantId) ?? null;
  }, [recommendation, modelsData]);

  // Use the optimizer's budget (which credits back memory held by a model this app already loaded).
  const planRamBytes = recommendation?.config.planningRamBytes ?? hardware?.memory.planningBudgetBytes ?? 0;

  const recChoice = useMemo<Extract<Choice, { kind: "variant" }> | null>(() => {
    if (!recommendation || !recVariant || !modelsData) return null;
    const model = modelsData.models.find((m) => m.id === recommendation.catalogId);
    return { kind: "variant", variant: recVariant, catalogId: recommendation.catalogId, paramsLabel: recommendation.paramsLabel, modelName: model?.name ?? recommendation.name };
  }, [recommendation, recVariant, modelsData]);

  // Alternatives: smaller models that fit comfortably, each with its best variant.
  const alternates = useMemo<Alt[]>(() => {
    if (!modelsData || !recommendation) return [];
    const recParams = modelsData.models.find((m) => m.id === recommendation.catalogId)?.paramsB ?? Infinity;
    const out: Alt[] = [];
    for (const model of modelsData.models) {
      if (model.id === recommendation.catalogId) continue;
      if (model.paramsB >= recParams) continue;
      if (installed.some((m) => m.catalogId === model.id)) continue;
      const best = model.variants.find((v) => v.id === model.bestVariantId);
      if (!best || best.installed) continue;
      if (best.compatibility.level !== "runs-well" && best.compatibility.level !== "runs-tight") continue;
      out.push({
        variant: best,
        catalogId: model.id,
        paramsLabel: model.paramsLabel,
        modelName: model.name,
        reason: best.compatibility.summary,
      });
    }
    out.sort((a, b) => {
      const rank = (x: Alt) => (x.variant.compatibility.level === "runs-well" ? 0 : 1);
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      return b.variant.sizeBytes - a.variant.sizeBytes;
    });
    return out.slice(0, 4);
  }, [modelsData, recommendation, installed]);

  const selected = choice ?? recChoice;
  const selectedVariantId = selected && selected.kind === "variant" ? selected.variant.id : null;
  const selectedVariantChoice = selected && selected.kind === "variant" ? selected : null;

  const installedForChoice = useMemo<InstalledModel | null>(() => {
    if (!selected) return null;
    if (selected.kind === "installed") return selected.installed;
    return installed.find((m) => m.id === selected.variant.id) ?? null;
  }, [selected, installed]);

  const activeJob = useMemo(() => {
    if (!selected || selected.kind !== "variant") return null;
    return downloads.find((d) => d.variantId === selected.variant.id) ?? null;
  }, [selected, downloads]);

  const jobActive = activeJob && (activeJob.status === "downloading" || activeJob.status === "queued" || activeJob.status === "verifying");

  const finish = useCallback(async () => {
    try {
      await patchSettings({ onboardingComplete: true });
    } catch {
      /* do not block the user on a settings write */
    }
    setOnboardingOpen(false);
  }, [patchSettings, setOnboardingOpen]);

  const skip = async () => {
    await finish();
    if (!installed.length) navigate("models");
  };

  const loadChosen = useCallback(
    async (installedModel: InstalledModel) => {
      setError(null);
      setStep("loading");
      try {
        const { engine: e } = await api.loadModel(installedModel.id);
        applyEngine(e);
        if (e.status === "ready") {
          setStep("ready");
        } else {
          setError(e.error ?? "The model did not finish loading. Try again or skip setup.");
        }
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Could not load the model.");
        await refreshEngine();
      }
    },
    [applyEngine, refreshEngine],
  );

  // Once a download finishes, move on to loading.
  useEffect(() => {
    if (step !== "download" || !installedForChoice) return;
    void loadChosen(installedForChoice);
  }, [step, installedForChoice, loadChosen]);

  // Surface download errors and recover if a job was cancelled.
  useEffect(() => {
    if (step !== "download") return;
    if (activeJob?.status === "error") {
      setError(activeJob.error ?? "The download failed. You can try again or pick another model.");
    } else if (!activeJob && !installedForChoice && selected) {
      // Job was cancelled or never started.
      setError("The download was cancelled.");
    }
  }, [step, activeJob, installedForChoice, selected]);

  const start = async () => {
    if (!selected) return;
    if (selected.kind === "installed" || installedForChoice) {
      const target = selected.kind === "installed" ? selected.installed : installedForChoice!;
      await loadChosen(target);
      return;
    }
    setStarting(true);
    setError(null);
    try {
      await api.startDownload(selected.variant.id);
      await refreshModels();
      setStep("download");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start the download.");
    } finally {
      setStarting(false);
    }
  };

  const retryLoad = () => {
    if (installedForChoice) void loadChosen(installedForChoice);
  };

  const enterChat = async () => {
    setFinishing(true);
    await finish();
    navigate("chat");
    setFinishing(false);
  };

  if (!onboardingOpen) return null;

  const stepIndex = ["hardware", "model", "download", "loading", "ready"].indexOf(step);
  const canGoBack = step === "model" && !jobActive && !starting;

  const titleMap: Record<Step, string> = {
    hardware: "Let's see what your computer can do",
    model: "Pick a model for this machine",
    download: "Downloading your model",
    loading: "Loading the model",
    ready: "You're ready to chat",
  };
  const subMap: Record<Step, string> = {
    hardware: "Light LLM measures your real hardware, then configures inference around it. Nothing leaves this device.",
    model: "Only models this computer can realistically run are shown. Compatibility is based on your memory, CPU and storage.",
    download: "Files come directly from Hugging Face and are checksum-verified after download.",
    loading: "Weights are mapped from disk and the KV cache is allocated in quantized form.",
    ready: "Your model is loaded with an optimized execution plan. You can change any of this later in Settings.",
  };

  return (
    <Modal
      open={onboardingOpen}
      onClose={skip}
      closable={false}
      width={760}
      className="onboarding"
      title={titleMap[step]}
      subtitle={subMap[step]}
      footer={
        <div className="onboarding-foot">
          <div className="onboarding-progress" aria-label={`Setup step ${stepIndex + 1} of 5`}>
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className={`onboarding-dot ${i === stepIndex ? "current" : i < stepIndex ? "done" : ""}`} />
            ))}
            <span className="onboarding-step-label">Step {stepIndex + 1} of 5</span>
          </div>
          <div className="onboarding-actions">
            {step === "hardware" ? (
              <>
                <button type="button" className="btn ghost" onClick={skip}>Skip setup</button>
                <button type="button" className="btn primary" onClick={() => setStep("model")} disabled={!hardware}>
                  Continue <ArrowRight size={15} />
                </button>
              </>
            ) : null}
            {step === "model" ? (
              <>
                {canGoBack ? (
                  <button type="button" className="btn ghost" onClick={() => { setStep("hardware"); setError(null); }}>
                    <ArrowLeft size={15} /> Back
                  </button>
                ) : (
                  <button type="button" className="btn ghost" onClick={skip}>Skip setup</button>
                )}
                <button type="button" className="btn primary" onClick={start} disabled={!selected || starting}>
                  {starting ? <Spinner size={14} /> : installedForChoice ? <Play size={15} /> : <Download size={15} />}
                  {installedForChoice ? "Load model" : starting ? "Starting…" : "Download & continue"}
                </button>
              </>
            ) : null}
            {step === "download" ? (
              <>
                <button type="button" className="btn ghost" onClick={skip}>Continue in background</button>
              </>
            ) : null}
            {step === "loading" ? (
              <>
                <button type="button" className="btn ghost" onClick={skip}>Skip setup</button>
              </>
            ) : null}
            {step === "ready" ? (
              <>
                <button type="button" className="btn ghost" onClick={skip}>Go to Models</button>
                <button type="button" className="btn primary" onClick={enterChat} disabled={finishing}>
                  {finishing ? <Spinner size={14} /> : <Sparkles size={15} />} Start chatting
                </button>
              </>
            ) : null}
          </div>
        </div>
      }
    >
      {error ? (
        <div className="inline-error" role="alert">
          <span>{error}</span>
          <button type="button" className="icon-btn" onClick={() => setError(null)} aria-label="Dismiss error"><X size={15} /></button>
        </div>
      ) : null}

      {step === "hardware" && hardware ? (
        <div className="onboarding-body">
          <div className="onboarding-grid">
            <div className="onboarding-stat">
              <span className="onboarding-stat-label">Memory</span>
              <span className="onboarding-stat-value">{formatBytes(hardware.memory.totalBytes, 1)}</span>
              <span className="onboarding-stat-sub">{formatBytes(hardware.memory.availableBytes, 1)} usable now · plan with {formatBytes(planRamBytes, 1)}</span>
            </div>
            <div className="onboarding-stat">
              <span className="onboarding-stat-label">Processor</span>
              <span className="onboarding-stat-value onboarding-stat-value-sm">{hardware.cpu.brand || hardware.cpu.manufacturer || "CPU"}</span>
              <span className="onboarding-stat-sub">{hardware.cpu.physicalCores} cores · {hardware.cpu.threads} threads · {hardware.os.arch}</span>
            </div>
            <div className="onboarding-stat">
              <span className="onboarding-stat-label">Graphics</span>
              <span className="onboarding-stat-value onboarding-stat-value-sm">{hardware.gpus[0]?.name ?? "No GPU detected"}</span>
              <span className="onboarding-stat-sub">{hardware.backend.label}</span>
            </div>
            <div className="onboarding-stat">
              <span className="onboarding-stat-label">Storage</span>
              <span className="onboarding-stat-value">{hardware.storage.typeLabel}</span>
              <span className="onboarding-stat-sub">{formatBytes(hardware.storage.freeBytes, 1)} free for models</span>
            </div>
          </div>
          <div className="onboarding-note">
            <CheckCircle2 size={16} />
            <div>
              <strong>{hardware.tierLabel} machine.</strong>{" "}
              Light LLM will plan around {formatBytes(planRamBytes, 1)} of RAM and use the{" "}
              {hardware.backend.type === "cpu" ? "CPU runtime (llama.cpp dispatches the best instructions for your chip)" : hardware.backend.label}.
              Memory-mapped weights, a quantized KV cache and automatic context limits keep the machine responsive.
            </div>
          </div>
        </div>
      ) : null}

      {step === "model" ? (
        <div className="onboarding-body">
          {installed.length > 0 ? (
            <div className="onboarding-section">
              <div className="onboarding-section-title">Already installed</div>
              <div className="choice-list">
                {installed.filter((m) => m.exists !== false).map((m) => {
                  const active = selected?.kind === "installed" && selected.installed.id === m.id;
                  return (
                    <button key={m.id} type="button" className={`choice-row ${active ? "selected" : ""}`} onClick={() => { setChoice({ kind: "installed", installed: m }); setError(null); }}>
                      <span className="radio" aria-hidden="true" />
                      <span className="choice-main">
                        <span className="choice-title">{m.name}</span>
                        <span className="choice-sub">{m.quant} · {formatBytes(m.sizeBytes)} · {m.source === "imported" ? "Imported" : "Downloaded"}</span>
                      </span>
                      <span className="choice-badge">Ready</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {recommendation && recChoice ? (
            <div className="onboarding-section">
              <div className="onboarding-section-title"><Sparkles size={12} /> Recommended for your hardware</div>
              <button
                type="button"
                className={`recommend-card ${selectedVariantId === recChoice.variant.id ? "selected" : ""}`}
                onClick={() => { setChoice(recChoice); setError(null); }}
              >
                <div className="recommend-top">
                  <div>
                    <div className="recommend-name">{recChoice.modelName}</div>
                    <div className="recommend-meta">
                      {recommendation.quant} · {recommendation.paramsLabel} · {formatBytes(recChoice.variant.sizeBytes)}
                    </div>
                  </div>
                  <CompatBadge level={recommendation.level} />
                </div>
                <p className="recommend-reason">{recommendation.reason}</p>
                <div className="recommend-stats">
                  <div><span>Estimated speed</span><strong>{formatSpeed(recommendation.compatibility.estimatedTokensPerSecond)}</strong></div>
                  <div><span>Planned context</span><strong>{recommendation.compatibility.plannedContext.toLocaleString()} tokens</strong></div>
                  <div><span>Memory mode</span><strong>{recommendation.compatibility.mode === "ram" ? "Fits in RAM" : recommendation.compatibility.mode === "tight" ? "Tight fit" : "Disk streaming"}</strong></div>
                  <div><span>Threads</span><strong>{recommendation.config.threads}</strong></div>
                </div>
                <div className="recommend-foot">
                  {recChoice.variant.installed ? "Already installed — ready to load" : recommendation.compatibility.kvCacheType.toUpperCase() + " KV cache · " + recommendation.config.optimizations.slice(0, 3).join(" · ")}
                </div>
              </button>
            </div>
          ) : null}

          {alternates.length > 0 ? (
            <div className="onboarding-section">
              <div className="onboarding-section-title">Other good fits for this machine</div>
              <div className="choice-list">
                {alternates.map((alt) => {
                  const active = selectedVariantId === alt.variant.id;
                  return (
                    <button key={alt.variant.id} type="button" className={`choice-row ${active ? "selected" : ""}`} onClick={() => { setChoice({ kind: "variant", variant: alt.variant, catalogId: alt.catalogId, paramsLabel: alt.paramsLabel, modelName: alt.modelName }); setError(null); }}>
                      <span className="radio" aria-hidden="true" />
                      <span className="choice-main">
                        <span className="choice-title">{alt.modelName} <span className="choice-quant">{alt.variant.quant}</span></span>
                        <span className="choice-sub">{alt.paramsLabel} · {formatBytes(alt.variant.sizeBytes)} · est. {formatSpeed(alt.variant.compatibility.estimatedTokensPerSecond)}</span>
                      </span>
                      <CompatBadge level={alt.variant.compatibility.level} small />
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {!recommendation && installed.length === 0 ? (
            <div className="empty-block">
              <HardDrive size={20} />
              <p>No compatible catalog model was found right now. You can skip setup and try the Models page.</p>
            </div>
          ) : null}
        </div>
      ) : null}

      {step === "download" && selectedVariantChoice ? (
        <div className="onboarding-body">
          <div className="download-card">
            <div className="download-card-top">
              <div>
                <div className="recommend-name">{selectedVariantChoice.modelName}</div>
                <div className="recommend-meta">{selectedVariantChoice.variant.quant} · {formatBytes(selectedVariantChoice.variant.sizeBytes)} · from Hugging Face</div>
              </div>
              <span className="badge badge-neutral"><Loader2 size={12} className="spin" /> {activeJob?.status === "paused" ? "Paused" : activeJob?.status === "verifying" ? "Verifying" : "Downloading"}</span>
            </div>
            <ProgressBar value={activeJob && activeJob.bytesTotal > 0 ? (activeJob.bytesDownloaded / activeJob.bytesTotal) * 100 : 0} />
            <div className="download-stats">
              <span>{formatBytes(activeJob?.bytesDownloaded ?? 0)} / {formatBytes(activeJob?.bytesTotal ?? selectedVariantChoice.variant.sizeBytes)}</span>
              <span>{activeJob?.speedBps ? `${formatBytes(activeJob.speedBps)}/s` : "Starting…"}</span>
              <span>{activeJob?.etaSeconds != null ? `${formatDuration(activeJob.etaSeconds)} left` : ""}</span>
            </div>
            {activeJob && activeJob.filesTotal > 1 ? (
              <div className="download-file">File {activeJob.fileIndex + 1} of {activeJob.filesTotal} · {activeJob.currentFile}</div>
            ) : null}
            <div className="download-hint">You can keep using Light LLM while this finishes. The model starts loading automatically once the checksum is verified.</div>
          </div>
        </div>
      ) : null}

      {step === "loading" ? (
        <div className="onboarding-body">
          <div className="download-card">
            <div className="download-card-top">
              <div>
                <div className="recommend-name">{installedForChoice?.name ?? (selectedVariantChoice ? selectedVariantChoice.modelName : selected && selected.kind === "installed" ? selected.installed.name : "Model")}</div>
                <div className="recommend-meta">{engine?.loadStage || "Loading model weights and allocating the KV cache…"}</div>
              </div>
              <span className="badge badge-neutral"><Loader2 size={12} className="spin" /> {Math.round((engine?.loadProgress ?? 0) * 100)}%</span>
            </div>
            <ProgressBar value={(engine?.loadProgress ?? 0) * 100} />
            <div className="download-hint">Loading can take a few seconds to a minute depending on model size and storage speed. If the first attempt fails, Light LLM automatically retries with a safer plan.</div>
            {engine?.status === "error" && engine.error ? (
              <div className="inline-error">
                <span>{engine.error}</span>
                <button type="button" className="btn sm" onClick={retryLoad}>Retry with safer settings</button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {step === "ready" && engine?.model ? (
        <div className="onboarding-body">
          <div className="ready-hero">
            <div className="ready-icon"><Check size={22} strokeWidth={2.6} /></div>
            <div>
              <div className="ready-title">{engine.model.name} is loaded</div>
              <div className="ready-sub">{engine.model.quant} · loaded in {(engine.model.loadTimeMs / 1000).toFixed(1)}s</div>
            </div>
          </div>
          <div className="onboarding-grid">
            <div className="onboarding-stat">
              <span className="onboarding-stat-label">Context window</span>
              <span className="onboarding-stat-value">{engine.model.actual.contextSize.toLocaleString()}</span>
              <span className="onboarding-stat-sub">tokens, managed automatically</span>
            </div>
            <div className="onboarding-stat">
              <span className="onboarding-stat-label">CPU threads</span>
              <span className="onboarding-stat-value">{engine.model.actual.threads}</span>
              <span className="onboarding-stat-sub">{engine.model.actual.kvCacheKeyType}/{engine.model.actual.kvCacheValueType} KV cache</span>
            </div>
            <div className="onboarding-stat">
              <span className="onboarding-stat-label">Model memory</span>
              <span className="onboarding-stat-value">{formatBytes(engine.model.actual.modelMemoryBytes, 1)}</span>
              <span className="onboarding-stat-sub">{engine.model.actual.useMmap ? "Memory-mapped weights" : "Weights in RAM"}</span>
            </div>
            <div className="onboarding-stat">
              <span className="onboarding-stat-label">Backend</span>
              <span className="onboarding-stat-value onboarding-stat-value-sm">{engine.model.actual.gpuBackend}</span>
              <span className="onboarding-stat-sub">{engine.model.actual.lazyMode === "none" ? "Eager loading" : `Lazy loading: ${engine.model.actual.lazyMode}`}</span>
            </div>
          </div>
          <div className="onboarding-note">
            <CheckCircle2 size={16} />
            <div>
              {engine.model.actual.recovered
                ? `Loaded with automatic recovery: ${engine.model.actual.recoveryNote ?? "a safer memory plan was used."}`
                : `Active optimizations: ${engine.model.config.optimizations.join(", ")}.`}
            </div>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
