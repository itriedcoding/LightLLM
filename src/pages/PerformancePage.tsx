import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, AlertTriangle, CheckCircle2, Cpu, Gauge, HardDrive, Info, Layers, MemoryStick, Monitor,
  Play, Sparkles, Timer, Trash2, TrendingUp, X, Zap,
} from "lucide-react";
import type { BenchmarkRecord, BenchmarkRun, PerformanceMetrics } from "../../shared/types";
import { formatBytes, formatDuration, formatSpeed } from "../../shared/types";
import { api, ApiError } from "../lib/api";
import { useApp } from "../store";
import { PageHeader, Spinner } from "../components/ui";

const DEFAULT_PROMPT = "Explain in three sentences why memory-mapped model weights help run large models on small machines.";

function Meter({ value, tone = "dark" }: { value: number; tone?: "dark" | "light" | "warn" | "danger" }) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return (
    <div className={`meter meter-${tone}`} aria-hidden="true">
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

function historyTime(ts: number): string {
  const d = new Date(ts);
  const diff = Date.now() - ts;
  if (diff < 60_000) return "Just now";
  if (diff < 86_400_000) return `Today, ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function PerformancePage() {
  const { installed, engine, navigate, toast, activeDownloads, refreshEngine } = useApp();
  const usable = useMemo(() => installed.filter((m) => m.exists !== false), [installed]);

  const [metrics, setMetrics] = useState<PerformanceMetrics | null>(null);
  const [metricsError, setMetricsError] = useState(false);
  const [benchmarks, setBenchmarks] = useState<BenchmarkRecord[]>([]);
  const [benchmarksLoaded, setBenchmarksLoaded] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [maxTokens, setMaxTokens] = useState(64);
  const [running, setRunning] = useState(false);
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [runError, setRunError] = useState<string | null>(null);
  const [lastRecordId, setLastRecordId] = useState<string | null>(null);
  const initializedSelection = useRef(false);

  const loadBenchmarks = useCallback(async () => {
    try {
      const { benchmarks: list } = await api.benchmarks();
      setBenchmarks(list);
    } catch {
      /* keep existing list */
    } finally {
      setBenchmarksLoaded(true);
    }
  }, []);

  useEffect(() => {
    void loadBenchmarks();
  }, [loadBenchmarks]);

  // Keep the default selection valid as models are installed or removed.
  useEffect(() => {
    setSelectedIds((prev) => {
      const valid = prev.filter((id) => usable.some((m) => m.id === id));
      if (valid.length) return valid;
      if (!initializedSelection.current && usable.length) {
        initializedSelection.current = true;
        // Preselect the loaded model, otherwise the first installed model.
        return [engine?.model?.id && usable.some((m) => m.id === engine.model!.id) ? engine.model.id : usable[0].id];
      }
      return valid;
    });
  }, [usable, engine?.model?.id]);

  // Live metrics every second.
  useEffect(() => {
    let cancelled = false;
    let failures = 0;
    const tick = async () => {
      try {
        const m = await api.metrics();
        if (cancelled) return;
        failures = 0;
        setMetrics(m);
        setMetricsError(false);
      } catch {
        if (cancelled) return;
        failures += 1;
        if (failures >= 2) setMetricsError(true);
      }
    };
    void tick();
    const timer = window.setInterval(tick, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  // Elapsed timer while a benchmark runs.
  useEffect(() => {
    if (!running || runStartedAt == null) return;
    const timer = window.setInterval(() => setElapsed((Date.now() - runStartedAt) / 1000), 500);
    return () => window.clearInterval(timer);
  }, [running, runStartedAt]);

  const toggleModel = (id: string) => {
    if (running) return;
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const runBenchmark = async () => {
    setRunError(null);
    if (!selectedIds.length) {
      setRunError("Select at least one installed model to benchmark.");
      return;
    }
    if (!prompt.trim()) {
      setRunError("Enter a benchmark prompt.");
      return;
    }
    if (engine?.status === "generating") {
      setRunError("Light LLM is generating a response. Stop it before running a benchmark.");
      return;
    }
    setRunning(true);
    setRunStartedAt(Date.now());
    setElapsed(0);
    try {
      const res = await api.runBenchmark({ modelIds: selectedIds, prompt: prompt.trim(), maxTokens });
      setBenchmarks(res.benchmarks);
      setLastRecordId(res.record.id);
      toast("Benchmark finished and saved. Numbers are measured on this machine.", "success");
      void refreshEngine();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "The benchmark could not run.";
      setRunError(message);
      toast(message, "error");
    } finally {
      setRunning(false);
      setRunStartedAt(null);
    }
  };

  const deleteBenchmark = async (id: string) => {
    try {
      await api.deleteBenchmark(id);
      setBenchmarks((prev) => prev.filter((b) => b.id !== id));
      if (lastRecordId === id) setLastRecordId(null);
      toast("Benchmark record deleted.", "info");
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not delete the benchmark.", "error");
    }
  };

  const sys = metrics?.system ?? null;
  const eng = metrics?.engine ?? null;
  const loaded = engine?.model ?? null;
  const isGenerating = engine?.status === "generating";
  const isBusy = running || isGenerating || engine?.status === "loading";

  return (
    <div className="performance-page">
      <PageHeader
        title="Performance"
        description="Live system usage, the active inference plan and reproducible benchmarks measured on this computer."
        actions={
          <span className={`live-pill ${metricsError ? "live-pill-error" : ""}`}>
            <span className="live-dot" /> {metricsError ? "Reconnecting…" : "Live · updates every second"}
          </span>
        }
      />

      {/* live tiles */}
      <section className="live-tiles" aria-label="Live system metrics">
        <div className="live-tile">
          <div className="live-tile-head"><span className="live-tile-label"><Cpu size={14} /> CPU</span><span className="live-tile-unit">{sys?.cpu.cores ?? "—"} cores</span></div>
          <div className="live-tile-value">{sys ? `${Math.round(sys.cpu.usagePercent)}%` : "—"}</div>
          <Meter value={sys?.cpu.usagePercent ?? 0} tone={(sys?.cpu.usagePercent ?? 0) > 85 ? "danger" : "dark"} />
          <div className="live-tile-sub">Overall processor utilization</div>
        </div>
        <div className="live-tile">
          <div className="live-tile-head"><span className="live-tile-label"><MemoryStick size={14} /> Memory</span><span className="live-tile-unit">{sys ? formatBytes(sys.memory.totalBytes, 1) : "—"}</span></div>
          <div className="live-tile-value">{sys ? `${Math.round(sys.memory.usagePercent)}%` : "—"}</div>
          <Meter value={sys?.memory.usagePercent ?? 0} tone={(sys?.memory.usagePercent ?? 0) > 85 ? "danger" : "dark"} />
          <div className="live-tile-sub">{sys ? `${formatBytes(sys.memory.usedBytes, 1)} used · ${formatBytes(sys.memory.availableBytes, 1)} available` : "Waiting for first sample…"}</div>
        </div>
        <div className="live-tile">
          <div className="live-tile-head"><span className="live-tile-label"><Monitor size={14} /> GPU</span><span className="live-tile-unit">{sys?.gpu.available ? sys.gpu.label : "Not available"}</span></div>
          <div className="live-tile-value">{sys ? (sys.gpu.usagePercent != null ? `${Math.round(sys.gpu.usagePercent)}%` : "—") : "—"}</div>
          <Meter value={sys?.gpu.usagePercent ?? 0} tone="dark" />
          <div className="live-tile-sub">
            {sys?.gpu.available
              ? sys.gpu.vramTotalBytes
                ? `VRAM ${sys.gpu.vramUsedBytes != null ? formatBytes(sys.gpu.vramUsedBytes, 1) : "—"} / ${formatBytes(sys.gpu.vramTotalBytes, 1)}`
                : sys.gpu.label
              : "No GPU utilization source detected. Inference runs on the CPU."}
          </div>
        </div>
        <div className="live-tile">
          <div className="live-tile-head"><span className="live-tile-label"><HardDrive size={14} /> Disk</span><span className="live-tile-unit">{sys?.disk.typeLabel ?? "—"}</span></div>
          <div className="live-tile-value">{sys ? `${Math.round(sys.disk.usagePercent)}%` : "—"}</div>
          <Meter value={sys?.disk.usagePercent ?? 0} tone={(sys?.disk.usagePercent ?? 0) > 92 ? "danger" : "dark"} />
          <div className="live-tile-sub">
            {sys ? `${formatBytes(sys.disk.freeBytes, 1)} free of ${formatBytes(sys.disk.totalBytes, 1)}` : ""}
            {sys?.disk.writeMBps != null ? ` · write ${sys.disk.writeMBps.toFixed(1)} MB/s` : ""}
            {sys?.disk.readMBps != null ? ` · read ${sys.disk.readMBps.toFixed(1)} MB/s` : ""}
          </div>
        </div>
      </section>

      {/* engine + inference */}
      <div className="perf-two-col">
        <section className="perf-card engine-card">
          <div className="perf-card-head">
            <div>
              <h2 className="section-title">Inference engine</h2>
              <p className="section-sub">{eng?.backend ?? engine?.backend.label ?? "Detecting backend…"}</p>
            </div>
            <span className={`engine-state-pill state-${engine?.status ?? "idle"}`}>
              {engine?.status === "generating" ? <Zap size={12} /> : engine?.status === "loading" ? <Spinner size={11} /> : <span className="loaded-dot" />}
              {engine?.status === "ready" ? "Loaded" : engine?.status === "generating" ? "Generating" : engine?.status === "loading" ? "Loading" : engine?.status === "error" ? "Error" : "Idle"}
            </span>
          </div>

          {engine?.status === "loading" ? (
            <div className="engine-loading">
              <div className="engine-loading-row">
                <Spinner size={14} />
                <span>{engine.loadStage || "Loading model weights…"}</span>
                <strong>{Math.round(engine.loadProgress * 100)}%</strong>
              </div>
              <Meter value={engine.loadProgress * 100} tone="dark" />
            </div>
          ) : null}

          {loaded ? (
            <>
              <div className="engine-model-row">
                <div>
                  <div className="engine-model-name">{loaded.name} <span className="chip">{loaded.quant}</span></div>
                  <div className="engine-model-meta">{loaded.paramsLabel} · downloaded in {loaded.actual.architecture} · loaded {formatDuration(loaded.loadTimeMs / 1000)} ago at {new Date(loaded.loadedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>
                </div>
              </div>
              <div className="perf-metrics-grid">
                <div className="perf-metric">
                  <span className="perf-metric-label">Generation speed</span>
                  <span className="perf-metric-value">{formatSpeed(isGenerating ? eng?.liveTokensPerSecond ?? engine?.live?.tokensPerSecond ?? 0 : eng?.lastGeneration?.tokensPerSecond ?? engine?.lastGeneration?.tokensPerSecond ?? null)}</span>
                  <span className="perf-metric-sub">{isGenerating ? "live, current response" : eng?.lastGeneration ? "last completed response" : "run a chat to measure"}</span>
                </div>
                <div className="perf-metric">
                  <span className="perf-metric-label">Time to first token</span>
                  <span className="perf-metric-value">{eng?.lastGeneration ? `${Math.round(eng.lastGeneration.timeToFirstTokenMs)} ms` : "—"}</span>
                  <span className="perf-metric-sub">prompt processing + first token</span>
                </div>
                <div className="perf-metric">
                  <span className="perf-metric-label">Context usage</span>
                  <span className="perf-metric-value">
                    {(eng?.contextUsed ?? 0).toLocaleString()} <span className="perf-metric-unit">/ {(eng?.contextSize ?? loaded.actual.contextSize).toLocaleString()}</span>
                  </span>
                  <span className="perf-metric-sub">last response context tokens</span>
                </div>
                <div className="perf-metric">
                  <span className="perf-metric-label">KV cache</span>
                  <span className="perf-metric-value">{formatBytes(loaded.config.kvCacheBytes)}</span>
                  <span className="perf-metric-sub">{loaded.actual.kvCacheKeyType}/{loaded.actual.kvCacheValueType} quantized cache</span>
                </div>
                <div className="perf-metric">
                  <span className="perf-metric-label">Model memory</span>
                  <span className="perf-metric-value">{formatBytes(loaded.actual.modelMemoryBytes, 1)}</span>
                  <span className="perf-metric-sub">{loaded.actual.useMmap ? "memory-mapped weights" : "weights in RAM"}</span>
                </div>
                <div className="perf-metric">
                  <span className="perf-metric-label">CPU threads</span>
                  <span className="perf-metric-value">{loaded.actual.threads}</span>
                  <span className="perf-metric-sub">batch {loaded.config.batchSize} · flash attention {loaded.actual.flashAttention}</span>
                </div>
              </div>
              <div className="engine-config-row">
                <div className="engine-config-item"><span>Context window</span><strong>{loaded.actual.contextSize.toLocaleString()} tokens</strong></div>
                <div className="engine-config-item"><span>Execution mode</span><strong>{loaded.config.mode === "ram" ? "Fits in RAM" : loaded.config.mode === "tight" ? "Tight fit" : "Disk streaming"}</strong></div>
                <div className="engine-config-item"><span>GPU layers</span><strong>{loaded.actual.gpuLayers === 0 ? "CPU only" : `${loaded.actual.gpuLayers} layers (${loaded.actual.gpuBackend})`}</strong></div>
                <div className="engine-config-item"><span>Lazy loading</span><strong>{loaded.actual.lazyMode === "none" ? "Off" : loaded.actual.lazyMode}</strong></div>
                <div className="engine-config-item"><span>Speculative decoding</span><strong>{loaded.actual.draftModelName ?? "Off"}</strong></div>
                <div className="engine-config-item"><span>Load recovery</span><strong>{loaded.actual.recovered ? "Used safer retry" : "Clean load"}</strong></div>
              </div>
              {loaded.actual.recovered && loaded.actual.recoveryNote ? (
                <div className="perf-note"><Info size={13} /> {loaded.actual.recoveryNote}</div>
              ) : null}
              <div className="engine-opts">
                <div className="detail-label"><Layers size={12} /> Active memory &amp; speed optimizations</div>
                <div className="engine-opts-list">
                  {(eng?.activeOptimizations?.length ? eng.activeOptimizations : loaded.config.optimizations).map((o) => (
                    <span key={o} className="highlight-chip">{o}</span>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="engine-idle">
              <div className="engine-idle-icon"><Gauge size={20} /></div>
              <div>
                <div className="engine-idle-title">No model loaded</div>
                <p>
                  {activeDownloads.length
                    ? "A download is in progress. Load a model once it finishes to see live inference metrics here."
                    : "Load an installed model to see context usage, KV cache size, token speed and active optimizations."}
                </p>
                <div className="engine-idle-actions">
                  <button type="button" className="btn sm primary" onClick={() => navigate("models")}>Open Models</button>
                  {usable.length ? <button type="button" className="btn sm" onClick={() => navigate("chat")}>Go to Chat</button> : null}
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="perf-card system-card">
          <div className="perf-card-head">
            <div>
              <h2 className="section-title">Active model loading</h2>
              <p className="section-sub">What happens between clicking Load and the first token.</p>
            </div>
          </div>
          <ol className="pipeline">
            <li className={engine?.status === "loading" ? "active" : loaded ? "done" : ""}>
              <span className="pipeline-num">1</span>
              <div><strong>Plan memory</strong><span>Re-check RAM, disk streaming and context against the real budget.</span></div>
            </li>
            <li className={engine?.status === "loading" ? "active" : loaded ? "done" : ""}>
              <span className="pipeline-num">2</span>
              <div><strong>Map weights</strong><span>Open the GGUF with memory mapping and lazy tensor loading, so layers are read on demand.</span></div>
            </li>
            <li className={engine?.status === "loading" ? "active" : loaded ? "done" : ""}>
              <span className="pipeline-num">3</span>
              <div><strong>Allocate KV cache</strong><span>Reserve the quantized KV cache for the planned context length; keep it small with Q8_0.</span></div>
            </li>
            <li className={engine?.status === "generating" ? "active" : engine?.status === "ready" ? "done" : ""}>
              <span className="pipeline-num">4</span>
              <div><strong>Generate</strong><span>Stream tokens with the thread count and sampling settings chosen for this machine.</span></div>
            </li>
          </ol>
          <div className="perf-note perf-note-warn">
            <Info size={13} /> Speed estimates in the model library are rough planning numbers from CPU class, core count and memory mode. The live metrics and benchmarks on this page are real measurements.
          </div>
        </section>
      </div>

      {/* benchmarks */}
      <section className="section benchmark-section">
        <div className="section-head">
          <div>
            <h2 className="section-title">Benchmarks</h2>
            <p className="section-sub">Run the same prompt across installed models or quantizations to compare real speed and time to first token. Results are stored locally.</p>
          </div>
        </div>

        <div className="benchmark-layout">
          <div className="perf-card benchmark-form">
            <div className="detail-label">New benchmark</div>
            {runError ? (
              <div className="inline-error" role="alert">
                <span>{runError}</span>
                <button type="button" className="icon-btn" onClick={() => setRunError(null)} aria-label="Dismiss"><X size={15} /></button>
              </div>
            ) : null}

            <div className="field">
              <div className="field-row">
                <span className="field-label">Installed models</span>
                <span className="field-value">{selectedIds.length} selected</span>
              </div>
              {usable.length === 0 ? (
                <div className="bench-empty-models">
                  <p>No installed models. Download one from Models first.</p>
                  <button type="button" className="btn sm" onClick={() => navigate("models", { model: undefined })}>Open Models</button>
                </div>
              ) : (
                <div className="bench-model-list">
                  {usable.map((m) => {
                    const checked = selectedIds.includes(m.id);
                    const isLoaded = engine?.model?.id === m.id;
                    return (
                      <button key={m.id} type="button" className={`bench-model ${checked ? "checked" : ""}`} onClick={() => toggleModel(m.id)} disabled={running} role="checkbox" aria-checked={checked}>
                        <span className={`checkbox ${checked ? "checked" : ""}`}>{checked ? <CheckCircle2 size={13} /> : null}</span>
                        <span className="bench-model-main">
                          <span className="bench-model-name">{m.name} {isLoaded ? <span className="chip chip-loaded"><span className="loaded-dot" /> Loaded</span> : null}</span>
                          <span className="bench-model-meta">{m.quant} · {formatBytes(m.sizeBytes)} · {m.paramsB >= 1 ? `${m.paramsB < 10 ? m.paramsB.toFixed(1).replace(/\.0$/, "") : Math.round(m.paramsB)}B params` : `${Math.round(m.paramsB * 1000)}M params`} · {Math.round(m.contextLength / 1024)}K ctx</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              <span className="field-hint">Tip: install two quantizations of the same model (for example Q4_K_M and Q2_K) to compare quality against speed on your hardware.</span>
            </div>

            <label className="field">
              <span className="field-label">Prompt</span>
              <textarea className="input textarea" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} disabled={running} maxLength={4000} />
              <span className="field-hint">Sent with temperature 0 and a fixed system prompt so runs are repeatable.</span>
            </label>

            <div className="bench-form-row">
              <label className="field bench-tokens-field">
                <span className="field-label">Max new tokens</span>
                <input type="number" className="input" min={8} max={256} step={8} value={maxTokens} onChange={(e) => setMaxTokens(Math.max(8, Math.min(256, Math.round(Number(e.target.value) || 32))))} disabled={running} />
                <span className="field-hint">8–256. Higher values take longer.</span>
              </label>
              <div className="bench-run-side">
                <button type="button" className="btn primary bench-run-btn" onClick={() => void runBenchmark()} disabled={running || !selectedIds.length || !usable.length}>
                  {running ? <Spinner size={14} /> : <Play size={15} />} {running ? `Running… ${elapsed.toFixed(0)}s` : "Run benchmark"}
                </button>
                <span className="field-hint">
                  {running
                    ? `Measured live: ${engine?.model?.name ?? "model"}${engine?.loadStage ? ` · ${engine.loadStage}` : ""}. Models run one after another and the first token of each is generated fresh.`
                    : isGenerating
                      ? "Stop the current chat response before benchmarking."
                      : "Each model is loaded if needed, run once, and measured. This can take a few minutes on slow hardware."}
                </span>
              </div>
            </div>
          </div>

          <div className="benchmark-history">
            <div className="detail-label">Saved runs <span className="detail-count">{benchmarks.length}</span></div>
            {!benchmarksLoaded ? (
              <div className="panel-loading"><Spinner size={16} /> Loading benchmark results…</div>
            ) : benchmarks.length === 0 ? (
              <div className="bench-empty">
                <div className="bench-empty-icon"><TrendingUp size={20} /></div>
                <h3>No benchmarks yet</h3>
                <p>Run one above to measure real tokens per second, time to first token and load time for your installed models.</p>
              </div>
            ) : (
              benchmarks.map((rec) => <BenchmarkCard key={rec.id} record={rec} highlight={rec.id === lastRecordId} onDelete={() => void deleteBenchmark(rec.id)} />)
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

function modeLabel(mode: BenchmarkRun["mode"]): string {
  if (mode === "ram") return "RAM";
  if (mode === "tight") return "Tight";
  if (mode === "stream") return "Stream";
  return "—";
}

function BenchmarkCard({ record, highlight, onDelete }: { record: BenchmarkRecord; highlight: boolean; onDelete: () => void }) {
  const bestTps = Math.max(0, ...record.results.filter((r) => !r.error).map((r) => r.tokensPerSecond));
  return (
    <article className={`bench-record ${highlight ? "highlight" : ""}`}>
      <div className="bench-record-head">
        <div>
          <div className="bench-record-time"><Timer size={13} /> {historyTime(record.createdAt)}</div>
          <div className="bench-record-prompt" title={record.prompt}>“{record.prompt}”</div>
          <div className="bench-record-meta">{record.maxTokens} max new tokens · {record.results.length} configuration{record.results.length === 1 ? "" : "s"}</div>
        </div>
        <button type="button" className="icon-btn danger-hover" onClick={onDelete} aria-label="Delete benchmark record" title="Delete record"><Trash2 size={15} /></button>
      </div>
      <div className="bench-table-wrap">
        <table className="bench-table">
          <thead>
            <tr>
              <th>Model</th>
              <th>Config</th>
              <th className="num">tok/s</th>
              <th className="num">TTFT</th>
              <th className="num">Load</th>
              <th className="num">Tokens</th>
            </tr>
          </thead>
          <tbody>
            {record.results.map((r, i) => (
              <tr key={i} className={r.error ? "row-error" : ""}>
                <td>
                  <div className="bench-model-cell">{r.name}{bestTps > 0 && !r.error && r.tokensPerSecond === bestTps ? <span className="chip chip-rec"><Sparkles size={10} /> Fastest</span> : null}</div>
                  <div className="bench-sub">{r.quant} · {r.paramsLabel}</div>
                  {r.error ? <div className="bench-error"><AlertTriangle size={12} /> {r.error}</div> : null}
                </td>
                <td>
                  {r.error ? <span className="muted">—</span> : (
                    <>
                      <div className="bench-config">{r.threads} threads · {r.contextSize.toLocaleString()} ctx · {r.kvCacheType.toUpperCase()}</div>
                      <div className="bench-sub">{modeLabel(r.mode)} mode{r.speculativeDecoding ? ` · draft: ${r.draftModelName ?? "on"}` : ""}</div>
                    </>
                  )}
                </td>
                <td className="num bench-tps">{r.error ? "—" : formatSpeed(r.tokensPerSecond)}</td>
                <td className="num">{r.error ? "—" : `${Math.round(r.timeToFirstTokenMs)} ms`}</td>
                <td className="num">{r.error ? "—" : r.loadMs > 0 ? `${(r.loadMs / 1000).toFixed(1)} s` : "reused"}</td>
                <td className="num">{r.error ? "—" : `${r.outputTokens} out${r.promptTokens ? ` / ${r.promptTokens} in` : ""}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {record.results.some((r) => r.outputPreview && !r.error) ? (
        <details className="bench-output">
          <summary>Output preview</summary>
          {record.results.map((r, i) => (
            r.outputPreview && !r.error ? (
              <div key={i} className="bench-output-item">
                <div className="bench-output-title">{r.name} · {r.quant}</div>
                <pre>{r.outputPreview}</pre>
              </div>
            ) : null
          ))}
        </details>
      ) : null}
    </article>
  );
}
