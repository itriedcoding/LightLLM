import { useCallback, useEffect, useState } from "react";
import {
  Activity, ArrowRight, Boxes, Check, Cpu, Gauge, HardDrive, Info, Layers, MemoryStick, Monitor,
  RefreshCw, Server, Sparkles, Timer, X, Zap,
} from "lucide-react";
import type { ExecutionConfig, HardwareInfo } from "../../shared/types";
import { formatBytes, formatSpeed } from "../../shared/types";
import { api, ApiError } from "../lib/api";
import { useApp } from "../store";
import { CompatBadge, PageHeader, Spinner } from "../components/ui";

const TIERS: Array<{ key: HardwareInfo["tier"]; label: string; target: string; detail: string }> = [
  { key: "2gb", label: "2 GB RAM", target: "Extremely compressed, small-footprint models", detail: "0.5B–0.6B class models at 4-bit, short context, smallest KV cache." },
  { key: "4gb", label: "4 GB RAM", target: "Optimized quantized models", detail: "~1.5B–3B class models at 4-bit, or smaller models with more context." },
  { key: "8gb", label: "8 GB RAM", target: "More capable quantized models", detail: "7B–8B class models at 4-bit with a comfortable context window." },
  { key: "16gb", label: "16 GB RAM", target: "Larger quantized models", detail: "14B class models at 4-bit, or 8B models at higher precision." },
  { key: "32gb+", label: "32 GB+ RAM", target: "Advanced local inference", detail: "32B–72B class models at 3–4 bit. 100B+ needs 128 GB+ for practical speeds." },
];

function lastOptimizedLabel(ts: number | null | undefined): string {
  if (!ts) return "Not optimized yet";
  const d = new Date(ts);
  const diff = Date.now() - ts;
  let rel: string;
  if (diff < 60_000) rel = "just now";
  else if (diff < 3_600_000) rel = `${Math.floor(diff / 60_000)} min ago`;
  else if (diff < 86_400_000) rel = `${Math.floor(diff / 3_600_000)} h ago`;
  else rel = d.toLocaleDateString();
  return `${rel} · ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}

function FeatureBadge({ label, supported }: { label: string; supported: boolean }) {
  return (
    <span className={`feature-badge ${supported ? "on" : "off"}`} title={supported ? `${label} supported` : `${label} not detected`}>
      {supported ? <Check size={11} /> : <X size={11} />} {label}
    </span>
  );
}

export function HardwarePage() {
  const { hardware, refreshHardware, refreshModels, refreshSettings, refreshEngine, recommendation, settings, engine, toast, navigate } = useApp();
  const [detecting, setDetecting] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [optimizedAt, setOptimizedAt] = useState<number | null>(null);
  const [savedConfig, setSavedConfig] = useState<ExecutionConfig | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!hardware) void refreshHardware(false);
  }, [hardware, refreshHardware]);

  const detectAgain = async () => {
    setDetecting(true);
    setError(null);
    try {
      await refreshHardware(true);
      await refreshModels();
      toast("Hardware re-detected with a fresh storage speed test.", "success");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not re-detect hardware.");
    } finally {
      setDetecting(false);
    }
  };

  const optimize = useCallback(async () => {
    setOptimizing(true);
    setError(null);
    try {
      const res = await api.optimize();
      setSavedConfig(res.config);
      setOptimizedAt(res.savedAt);
      await Promise.all([refreshHardware(false), refreshModels(), refreshEngine(), refreshSettings()]);
      toast("Hardware analyzed. The optimized execution plan was saved.", "success");
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Could not optimize. Try again.";
      setError(message);
      toast(message, "error");
    } finally {
      setOptimizing(false);
    }
  }, [refreshEngine, refreshHardware, refreshModels, refreshSettings, toast]);

  if (!hardware) {
    return (
      <div className="hardware-page">
        <PageHeader title="Hardware" description="What this machine can do, and how Light LLM plans to use it." />
        <div className="panel-loading"><Spinner size={18} /> Detecting hardware…</div>
      </div>
    );
  }

  const hw = hardware;
  const plan = savedConfig ?? recommendation?.config ?? null;
  const lastOptimized = Math.max(optimizedAt ?? 0, settings?.lastOptimizedAt ?? 0) || null;
  const gpuNames = hw.gpus.length ? hw.gpus : [];
  const backendIsCpu = hw.backend.type === "cpu" || hw.backend.type === "unknown";
  const anyGpu = gpuNames.length > 0;

  return (
    <div className="hardware-page">
      <PageHeader
        title="Hardware"
        description="Light LLM measures your real RAM, CPU, GPU and storage, then builds an execution plan around the limits."
        actions={
          <>
            <button type="button" className="btn" onClick={() => void detectAgain()} disabled={detecting || optimizing}>
              <RefreshCw size={15} className={detecting ? "spin" : ""} /> {detecting ? "Detecting…" : "Detect again"}
            </button>
            <button type="button" className="btn primary" onClick={() => void optimize()} disabled={optimizing || detecting}>
              {optimizing ? <Spinner size={14} /> : <Sparkles size={15} />} {optimizing ? "Optimizing…" : "Optimize Automatically"}
            </button>
          </>
        }
      />

      {error ? (
        <div className="inline-error page-error" role="alert">
          <span>{error}</span>
          <button type="button" className="icon-btn" onClick={() => setError(null)} aria-label="Dismiss"><X size={15} /></button>
        </div>
      ) : null}

      <div className="hardware-top">
        <section className="tier-card">
          <div className="tier-card-kicker">Detected tier</div>
          <div className="tier-card-value">{hw.tierLabel}</div>
          <p className="tier-card-desc">
            {TIERS.find((t) => t.key === hw.tier)?.detail ?? "General purpose local inference."}
          </p>
          <div className="tier-card-meta">
            <span><Cpu size={13} /> {hw.cpu.physicalCores} cores / {hw.cpu.threads} threads</span>
            <span><MemoryStick size={13} /> {formatBytes(hw.memory.totalBytes, 1)} RAM</span>
            <span><HardDrive size={13} /> {hw.storage.typeLabel}</span>
          </div>
        </section>

        <section className="plan-card">
          <div className="plan-card-head">
            <div>
              <div className="detail-label">Optimized execution plan</div>
              <div className="plan-status">
                {optimizing ? "Analyzing and saving…" : lastOptimized ? `Optimized plan · ${lastOptimizedLabel(lastOptimized)}` : "Live plan from this scan · not optimized yet"}
              </div>
            </div>
            {recommendation ? <CompatBadge level={recommendation.level} /> : null}
          </div>
          {recommendation ? (
            <div className="plan-target">
              <div className="plan-target-main">
                <span className="plan-target-label">Default model for this machine</span>
                <span className="plan-target-name">{recommendation.name} <span>{recommendation.quant}</span></span>
                <span className="plan-target-reason">{recommendation.reason}</span>
              </div>
              <button type="button" className="btn sm" onClick={() => navigate("models", { model: recommendation.catalogId })}>
                Open model <ArrowRight size={14} />
              </button>
            </div>
          ) : (
            <p className="muted">No compatible model was found for this machine. Free some disk space or check the report below.</p>
          )}
          {plan ? (
            <>
              <div className="plan-grid">
                <div><span>Threads</span><strong>{plan.threads}</strong></div>
                <div><span>Context</span><strong>{plan.contextSize.toLocaleString()}</strong></div>
                <div><span>KV cache</span><strong>{plan.kvCacheType.toUpperCase()}</strong></div>
                <div><span>Memory mode</span><strong>{plan.mode === "ram" ? "Fits in RAM" : plan.mode === "tight" ? "Tight fit" : plan.mode === "stream" ? "Disk streaming" : "Disabled"}</strong></div>
                <div><span>Model memory</span><strong>{formatBytes(plan.modelMemoryBytes, 1)}</strong></div>
                <div><span>KV memory</span><strong>{formatBytes(plan.kvCacheBytes)}</strong></div>
                <div><span>Max new tokens</span><strong>{plan.maxTokens}</strong></div>
                <div><span>Speculative decoding</span><strong>{plan.speculativeDecoding ? plan.draftModelName ?? "On" : "Off"}</strong></div>
              </div>
              <div className="plan-optimizations">
                {plan.optimizations.map((o) => <span key={o} className="highlight-chip">{o}</span>)}
              </div>
              {plan.notes.length ? (
                <ul className="plan-notes">
                  {plan.notes.map((n, i) => <li key={i}>{n}</li>)}
                </ul>
              ) : null}
            </>
          ) : null}
          <div className="plan-hint">
            <Info size={13} />
            <span>
              <strong>Optimize Automatically</strong> re-measures storage speed and recalculates quantization fit, threads, context, KV cache, memory mapping, offloading and speculative decoding for the current conditions. Every load recalculates with the same rules, so the plan stays accurate.
            </span>
          </div>
        </section>
      </div>

      <section className="section">
        <div className="section-head">
          <div>
            <h2 className="section-title">System report</h2>
            <p className="section-sub">Measured on {new Date(hw.detectedAt).toLocaleString()} · {hw.os.distro} {hw.os.release} ({hw.os.arch})</p>
          </div>
        </div>
        <div className="report-grid">
          <div className="report-card">
            <div className="report-card-head"><span className="report-icon"><Cpu size={16} /></span><h3>Processor</h3></div>
            <div className="report-primary">{hw.cpu.brand || hw.cpu.manufacturer || "Unknown CPU"}</div>
            <div className="report-sub">{hw.cpu.manufacturer} · {hw.cpu.architecture} · {hw.cpu.speedGhz ? `${hw.cpu.speedGhz.toFixed(2)} GHz` : "speed unknown"}</div>
            <dl className="report-list">
              <div><dt>Cores / threads</dt><dd>{hw.cpu.physicalCores} physical / {hw.cpu.threads} logical</dd></div>
              <div><dt>Virtualization</dt><dd>{hw.cpu.features.hypervisor ? "Running in a virtual machine" : "Bare metal or container"}</dd></div>
              <div><dt>Runtime dispatch</dt><dd>{hw.cpu.features.avx2 || hw.cpu.features.neon ? "Modern kernels available; llama.cpp picks them at runtime" : "Legacy-friendly kernels; llama.cpp falls back automatically"}</dd></div>
            </dl>
            <div className="feature-row">
              <FeatureBadge label="SSE4.2" supported={hw.cpu.features.sse42} />
              <FeatureBadge label="AVX" supported={hw.cpu.features.avx} />
              <FeatureBadge label="AVX2" supported={hw.cpu.features.avx2} />
              <FeatureBadge label="FMA" supported={hw.cpu.features.fma} />
              <FeatureBadge label="AVX-512" supported={hw.cpu.features.avx512} />
              <FeatureBadge label="NEON" supported={hw.cpu.features.neon} />
            </div>
            {!hw.cpu.features.avx2 && !hw.cpu.features.neon ? (
              <p className="report-note">No AVX2 or NEON detected. Inference still works through the CPU runtime's compatible kernels, at lower speed. Light LLM will not enable optimizations that need missing instructions.</p>
            ) : null}
          </div>

          <div className="report-card">
            <div className="report-card-head"><span className="report-icon"><MemoryStick size={16} /></span><h3>Memory</h3></div>
            <div className="report-primary">{formatBytes(hw.memory.totalBytes, 1)} total</div>
            <div className="report-sub">{formatBytes(hw.memory.availableBytes, 1)} available · {formatBytes(hw.memory.usedBytes, 1)} in use</div>
            <div className="memory-bars">
              <div className="memory-bar-row">
                <div className="memory-bar-label"><span>Physical RAM</span><span>{Math.round((hw.memory.usedBytes / Math.max(1, hw.memory.totalBytes)) * 100)}% used</span></div>
                <div className="memory-bar"><span style={{ width: `${Math.min(100, (hw.memory.usedBytes / Math.max(1, hw.memory.totalBytes)) * 100)}%` }} /></div>
              </div>
              <div className="memory-bar-row">
                <div className="memory-bar-label"><span>Planning budget</span><span>{formatBytes(hw.memory.planningBudgetBytes, 1)} ({Math.round((hw.memory.planningBudgetBytes / Math.max(1, hw.memory.totalBytes)) * 100)}%)</span></div>
                <div className="memory-bar"><span className="memory-bar-plan" style={{ width: `${Math.min(100, (hw.memory.planningBudgetBytes / Math.max(1, hw.memory.totalBytes)) * 100)}%` }} /></div>
              </div>
            </div>
            <dl className="report-list">
              <div><dt>Swap</dt><dd>{hw.memory.swapTotalBytes > 0 ? `${formatBytes(hw.memory.swapTotalBytes, 1)} total · ${formatBytes(hw.memory.swapUsedBytes, 1)} used` : "Not configured"}</dd></div>
              <div><dt>How the budget works</dt><dd>72% of total RAM or 95% of currently available RAM, whichever is lower (62% on 2 GB systems), so the OS keeps room to breathe.</dd></div>
            </dl>
          </div>

          <div className="report-card">
            <div className="report-card-head"><span className="report-icon"><Monitor size={16} /></span><h3>Graphics &amp; backend</h3></div>
            <div className="report-primary">{gpuNames[0]?.name ?? "No GPU detected"}</div>
            <div className="report-sub">
              {hw.backend.label}
              {hw.backend.llamaVersion ? ` · llama.cpp ${hw.backend.llamaVersion}` : ""}
            </div>
            {gpuNames.length > 0 ? (
              <ul className="gpu-list">
                {gpuNames.map((g, i) => (
                  <li key={i}>
                    <span>{g.name}</span>
                    <span className="gpu-meta">
                      {g.vendor}{g.vramBytes ? ` · ${formatBytes(g.vramBytes, 1)} VRAM` : ""}{g.integrated ? " · integrated" : ""} · via {g.source}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="report-note">CPU-only machine. Light LLM runs entirely on the processor using the runtime-dispatched CPU backend; no GPU is required.</p>
            )}
            <dl className="report-list">
              <div><dt>Backend type</dt><dd>{hw.backend.type.toUpperCase()} · {hw.backend.buildType ?? "build unknown"}</dd></div>
              <div><dt>GPU offloading</dt><dd>{hw.backend.supportsGpuOffloading ? "Available in this build when a compatible GPU is present" : "Not available in this build"}</dd></div>
              <div><dt>Memory mapping</dt><dd>{hw.backend.supportsMmap === false ? "Unavailable" : "Supported by llama.cpp"}</dd></div>
              {hw.backend.cpuMathCores ? <div><dt>CPU math cores</dt><dd>{hw.backend.cpuMathCores}{hw.backend.maxThreads ? ` · max ${hw.backend.maxThreads} threads` : ""}</dd></div> : null}
            </dl>
            {anyGpu && backendIsCpu ? (
              <p className="report-note">A GPU was detected, but the active llama.cpp backend is CPU-only ({hw.backend.label}). The GPU will not be used for inference. Install a CUDA, Vulkan or Metal build of node-llama-cpp to enable acceleration.</p>
            ) : null}
            {hw.backend.error ? <p className="report-note">Backend note: {hw.backend.error}</p> : null}
          </div>

          <div className="report-card">
            <div className="report-card-head"><span className="report-icon"><HardDrive size={16} /></span><h3>Storage</h3></div>
            <div className="report-primary">{hw.storage.typeLabel}</div>
            <div className="report-sub">{hw.storage.modelsPath}</div>
            <dl className="report-list">
              <div><dt>Free space</dt><dd>{formatBytes(hw.storage.freeBytes, 1)} of {formatBytes(hw.storage.totalBytes, 1)}</dd></div>
              <div><dt>Measured write speed</dt><dd>{hw.storage.measuredWriteMBps != null ? `${Math.round(hw.storage.measuredWriteMBps)} MB/s (16 MB fsync probe)` : "Could not measure"}</dd></div>
              <div><dt>Estimated read speed</dt><dd>~{Math.round(hw.storage.estimatedReadMBps)} MB/s ({hw.storage.type.toLowerCase() === "hdd" ? "spinning disk" : "solid state"})</dd></div>
            </dl>
            {hw.storage.type === "hdd" ? (
              <p className="report-note">A hard drive is too slow for on-demand layer streaming. Models must fit in RAM on this machine; Light LLM will not offer disk streaming here.</p>
            ) : (
              <p className="report-note">Disk streaming can use this drive when a model overflows RAM by a modest amount and the estimated speed stays usable. Otherwise Light LLM marks the model as not practical.</p>
            )}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2 className="section-title">Memory tiers</h2>
            <p className="section-sub">What each class of machine is planned for. The highlighted row is this computer.</p>
          </div>
        </div>
        <div className="tier-table" role="table" aria-label="Memory tiers">
          <div className="tier-row tier-row-head" role="row">
            <span role="columnheader">Memory</span>
            <span role="columnheader">Target</span>
            <span role="columnheader">What that means in practice</span>
          </div>
          {TIERS.map((t) => (
            <div key={t.key} className={`tier-row ${hw.tier === t.key ? "current" : ""}`} role="row">
              <span className="tier-cell-mem" role="cell">
                {t.label}
                {hw.tier === t.key ? <span className="chip chip-loaded"><span className="loaded-dot" /> This machine</span> : null}
              </span>
              <span role="cell">{t.target}</span>
              <span role="cell" className="tier-cell-detail">{t.detail}</span>
            </div>
          ))}
        </div>
        <p className="fine-print">
          These tiers guide recommendations; they are not promises. Whether a model actually fits depends on your OS, open apps, context length and quantization. Light LLM checks the real numbers above before it offers a download or load. 100B+ models are only offered when memory and storage genuinely allow them, and they are not advertised for 2–8 GB machines.
        </p>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2 className="section-title">How the optimizer decides</h2>
            <p className="section-sub">The same rules run before every download, load and chat request.</p>
          </div>
        </div>
        <div className="decision-grid">
          <div className="decision-item">
            <span className="decision-icon"><Gauge size={16} /></span>
            <h3>Memory budget</h3>
            <p>Planning RAM is the lower of 72% of total RAM and 95% of what is currently available. Weights, runtime overhead and the KV cache must fit in that budget to count as “runs well”.</p>
          </div>
          <div className="decision-item">
            <span className="decision-icon"><Layers size={16} /></span>
            <h3>KV cache &amp; context</h3>
            <p>The KV cache is stored in Q8_0 (about half of FP16) and context starts at the largest length that fits. Requests above the safe limit are clamped and the chat tells you.</p>
          </div>
          <div className="decision-item">
            <span className="decision-icon"><Activity size={16} /></span>
            <h3>Disk streaming</h3>
            <p>Memory-mapped weights let the OS load layers on demand. Streaming is only offered when available RAM is at least 2.4 GB, the drive is not a hard disk, the overflow is at most 2.5× the budget, and estimated speed is at least 0.15 tok/s.</p>
          </div>
          <div className="decision-item">
            <span className="decision-icon"><Timer size={16} /></span>
            <h3>Threads &amp; drafting</h3>
            <p>Threads use physical cores, leaving one logical thread for the system on small chips. Speculative decoding turns on when a compatible same-family draft model is installed and memory allows.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
