import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, Eye, EyeOff, FolderOpen, HardDrive, Info, KeyRound, Lock, RefreshCw, RotateCcw, Save,
  Server, ShieldCheck, SlidersHorizontal, Sparkles, Trash2, X,
} from "lucide-react";
import type { PublicSettings, SettingsPatch } from "../../shared/types";
import { api, ApiError } from "../lib/api";
import { useApp } from "../store";
import { CopyButton, Modal, PageHeader, Spinner, Switch } from "../components/ui";

interface Draft {
  systemPrompt: string;
  temperature: number;
  topP: number;
  topK: number;
  repeatPenalty: number;
  maxTokens: number;
  defaultContextSize: number | null;
  speculativeDecoding: boolean;
  apiAuthEnabled: boolean;
  apiPort: number;
  modelsDir: string;
}

function draftFrom(s: PublicSettings): Draft {
  return {
    systemPrompt: s.systemPrompt,
    temperature: s.temperature,
    topP: s.topP,
    topK: s.topK,
    repeatPenalty: s.repeatPenalty,
    maxTokens: s.maxTokens,
    defaultContextSize: s.defaultContextSize,
    speculativeDecoding: s.speculativeDecoding,
    apiAuthEnabled: s.apiAuthEnabled,
    apiPort: s.apiPort,
    modelsDir: s.modelsDir,
  };
}

function baseKey(s: PublicSettings): string {
  return JSON.stringify({ ...draftFrom(s), effectivePort: s.effectivePort, effectiveModelsDir: s.effectiveModelsDir, hasHfToken: s.hasHfToken, onboardingComplete: s.onboardingComplete, lastOptimizedAt: s.lastOptimizedAt });
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

export function SettingsPage() {
  const { settings, patchSettings, applySettings, refreshModels, refreshEngine, setOnboardingOpen, navigate, toast, engine } = useApp();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [hfToken, setHfToken] = useState("");
  const [clearHf, setClearHf] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"key" | "clearChats" | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const settingsKey = settings ? baseKey(settings) : "";
  useEffect(() => {
    if (settings) {
      setDraft(draftFrom(settings));
      setClearHf(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsKey]);

  const baseline = useMemo(() => (settings ? draftFrom(settings) : null), [settingsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = Boolean(draft && baseline && JSON.stringify(draft) !== JSON.stringify(baseline));
  const hfDirty = Boolean(hfToken.trim() || clearHf);

  if (!settings || !draft) {
    return (
      <div className="settings-page">
        <PageHeader title="Settings" description="Defaults for generation, the local API, storage and setup." />
        <div className="panel-loading"><Spinner size={18} /> Loading settings…</div>
      </div>
    );
  }

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d));

  const portChanged = draft.apiPort !== settings.effectivePort;
  const dirChanged = draft.modelsDir.trim() !== settings.effectiveModelsDir;

  const save = async () => {
    setError(null);
    if (!draft.modelsDir.trim() || (!draft.modelsDir.trim().startsWith("/") && !/^[A-Za-z]:[\\/]/.test(draft.modelsDir.trim()))) {
      setError("Models folder must be an absolute path, for example /home/you/models or C:\\models.");
      return;
    }
    if (!Number.isInteger(draft.apiPort) || draft.apiPort < 1024 || draft.apiPort > 65535) {
      setError("Port must be a whole number between 1024 and 65535.");
      return;
    }
    const patch: SettingsPatch = { ...draft, modelsDir: draft.modelsDir.trim() };
    if (clearHf) patch.clearHfToken = true;
    else if (hfToken.trim()) patch.hfToken = hfToken.trim();
    setSaving(true);
    try {
      const saved = await patchSettings(patch);
      setHfToken("");
      setClearHf(false);
      await Promise.all([refreshModels(), refreshEngine()]);
      if (saved.restartRequired) {
        toast("Settings saved. Restart the Light LLM server to apply the new port or models folder.", "info");
      } else {
        toast("Settings saved.", "success");
      }
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Could not save settings.";
      setError(message);
      toast(message, "error");
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    setDraft(draftFrom(settings));
    setHfToken("");
    setClearHf(false);
    setError(null);
  };

  const regenerateKey = async () => {
    setConfirmBusy(true);
    try {
      const { settings: next } = await api.regenerateApiKey();
      applySettings(next);
      setShowKey(true);
      setConfirm(null);
      toast("A new API key was generated. Old keys no longer work.", "success");
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not regenerate the key.", "error");
    } finally {
      setConfirmBusy(false);
    }
  };

  const clearChats = async () => {
    setConfirmBusy(true);
    try {
      await api.clearConversations();
      setConfirm(null);
      toast("All conversations were deleted.", "info");
      if (window.location.hash.startsWith("#/settings")) navigate("settings");
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not clear conversations.", "error");
    } finally {
      setConfirmBusy(false);
    }
  };

  const runSetupAgain = async () => {
    try {
      await patchSettings({ onboardingComplete: false });
      setOnboardingOpen(true);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not open setup.", "error");
    }
  };

  return (
    <div className="settings-page">
      <PageHeader
        title="Settings"
        description="Defaults for generation, the local API, model storage and first-time setup."
        actions={
          dirty || hfDirty ? (
            <>
              <button type="button" className="btn ghost" onClick={discard} disabled={saving}>
                <RotateCcw size={14} /> Discard
              </button>
              <button type="button" className="btn primary" onClick={() => void save()} disabled={saving}>
                {saving ? <Spinner size={14} /> : <Save size={15} />} {saving ? "Saving…" : "Save changes"}
              </button>
            </>
          ) : (
            <span className="saved-pill"><ShieldCheck size={13} /> All changes saved</span>
          )
        }
      />

      {error ? (
        <div className="inline-error page-error" role="alert">
          <span>{error}</span>
          <button type="button" className="icon-btn" onClick={() => setError(null)} aria-label="Dismiss"><X size={15} /></button>
        </div>
      ) : null}
      {settings.restartRequired ? (
        <div className="settings-banner">
          <AlertTriangle size={16} />
          <div>
            <strong>Restart required.</strong> The server is still running with port {settings.effectivePort} and models folder <code>{settings.effectiveModelsDir}</code>. Restart the server to apply the saved port or models folder.
          </div>
        </div>
      ) : null}

      <div className="settings-layout">
        <div className="settings-main">
          {/* Generation defaults */}
          <section className="settings-card">
            <div className="settings-card-head">
              <span className="settings-icon"><SlidersHorizontal size={16} /></span>
              <div>
                <h2>Generation defaults</h2>
                <p>New conversations start with these values. Each chat can override them from the sliders button in the chat header.</p>
              </div>
            </div>
            <div className="settings-card-body">
              <label className="field">
                <span className="field-label">Default system prompt</span>
                <textarea
                  className="input textarea"
                  rows={4}
                  value={draft.systemPrompt}
                  onChange={(e) => set("systemPrompt", e.target.value)}
                  placeholder="You are a helpful, accurate assistant…"
                />
                <span className="field-hint">Sent at the start of every new conversation unless a chat overrides it. {settings.systemPrompt === draft.systemPrompt ? "" : "Modified."}</span>
              </label>

              <div className="field">
                <div className="field-row">
                  <span className="field-label">Temperature</span>
                  <span className="field-value">{draft.temperature.toFixed(2)}</span>
                </div>
                <input type="range" className="range" min={0} max={2} step={0.05} value={draft.temperature} onChange={(e) => set("temperature", Number(e.target.value))} />
                <span className="field-hint">0 is deterministic and focused; higher values (0.7–1.0) give more variety.</span>
              </div>

              <div className="field">
                <div className="field-row">
                  <span className="field-label">Top P</span>
                  <span className="field-value">{draft.topP.toFixed(2)}</span>
                </div>
                <input type="range" className="range" min={0.05} max={1} step={0.01} value={draft.topP} onChange={(e) => set("topP", Number(e.target.value))} />
                <span className="field-hint">Nucleus sampling cutoff. Most setups work well between 0.8 and 1.0.</span>
              </div>

              <div className="settings-field-grid">
                <label className="field">
                  <span className="field-label">Top K</span>
                  <input
                    type="number"
                    className="input"
                    min={0}
                    max={500}
                    step={1}
                    value={draft.topK}
                    onChange={(e) => set("topK", e.target.value === "" ? 0 : clamp(Math.round(Number(e.target.value) || 0), 0, 500))}
                  />
                  <span className="field-hint">0 disables top-K. Typical: 40.</span>
                </label>
                <label className="field">
                  <span className="field-label">Repeat penalty</span>
                  <input
                    type="number"
                    className="input"
                    min={0.8}
                    max={1.5}
                    step={0.01}
                    value={draft.repeatPenalty}
                    onChange={(e) => set("repeatPenalty", e.target.value === "" ? 1 : clamp(Number(e.target.value) || 1, 0.8, 1.5))}
                  />
                  <span className="field-hint">1.0 means off. Typical: 1.1.</span>
                </label>
                <label className="field">
                  <span className="field-label">Max new tokens</span>
                  <input
                    type="number"
                    className="input"
                    min={16}
                    max={8192}
                    step={16}
                    value={draft.maxTokens}
                    onChange={(e) => set("maxTokens", e.target.value === "" ? 16 : clamp(Math.round(Number(e.target.value) || 16), 16, 8192))}
                  />
                  <span className="field-hint">Upper bound per response. 16–8192.</span>
                </label>
                <label className="field">
                  <span className="field-label">Context length</span>
                  <div className="input-with-action">
                    <input
                      type="number"
                      className="input"
                      min={512}
                      max={131072}
                      step={512}
                      value={draft.defaultContextSize ?? ""}
                      placeholder="Auto"
                      onChange={(e) => set("defaultContextSize", e.target.value === "" ? null : clamp(Math.round(Number(e.target.value) || 512), 512, 131072))}
                    />
                    {draft.defaultContextSize != null ? (
                      <button type="button" className="btn sm" onClick={() => set("defaultContextSize", null)}>Auto</button>
                    ) : null}
                  </div>
                  <span className="field-hint">Auto lets the optimizer choose the largest safe context. Larger uses more KV cache memory.</span>
                </label>
              </div>

              <div className="settings-divider" />
              <Switch
                checked={draft.speculativeDecoding}
                onChange={(v) => set("speculativeDecoding", v)}
                label="Speculative decoding with a draft model"
                description="When a small compatible draft model (same family, already installed and safe for memory) is available, use it to propose tokens and verify them with the main model. Off by default: on the 2-core CPU test machine it was slower than plain generation, so benchmark it on your hardware before keeping it on. Off means the main model always generates alone."
              />
            </div>
          </section>

          {/* Local API */}
          <section className="settings-card">
            <div className="settings-card-head">
              <span className="settings-icon"><Server size={16} /></span>
              <div>
                <h2>Local API</h2>
                <p>OpenAI-compatible endpoint for apps and agents. It shares the same loaded model and memory plan as chat.</p>
              </div>
            </div>
            <div className="settings-card-body">
              <Switch
                checked={draft.apiAuthEnabled}
                onChange={(v) => set("apiAuthEnabled", v)}
                label="Require API key"
                description="When on, every /v1 request must send Authorization: Bearer <key> or x-api-key: <key>. Turn this on if other devices can reach this computer."
              />
              <div className="settings-divider" />

              <div className="field">
                <div className="field-row">
                  <span className="field-label">API key</span>
                  <button type="button" className="link-btn" onClick={() => setShowKey((v) => !v)}>
                    {showKey ? <EyeOff size={13} /> : <Eye size={13} />} {showKey ? "Hide" : "Show"}
                  </button>
                </div>
                <div className="key-row">
                  <code className="key-value">{showKey ? settings.apiKey : `${settings.apiKey.slice(0, 7)}${"•".repeat(Math.max(12, settings.apiKey.length - 10))}`}</code>
                  <CopyButton text={settings.apiKey} label="Copy" />
                  <button type="button" className="btn sm" onClick={() => setConfirm("key")}>
                    <RefreshCw size={13} /> Regenerate
                  </button>
                </div>
                <span className="field-hint">{settings.apiAuthEnabled ? "Required by /v1 requests while authentication is on." : "Kept for later; requests do not need it while authentication is off."} Regenerating takes effect immediately and breaks old keys.</span>
              </div>

              <div className="settings-field-grid">
                <label className="field">
                  <span className="field-label">API port</span>
                  <input
                    type="number"
                    className="input"
                    min={1024}
                    max={65535}
                    step={1}
                    value={draft.apiPort}
                    onChange={(e) => set("apiPort", e.target.value === "" ? 1024 : clamp(Math.round(Number(e.target.value) || 3000), 1024, 65535))}
                  />
                  <span className="field-hint">
                    {portChanged ? `Restart required: currently serving on ${settings.effectivePort}.` : `Serving the app and API on ${settings.effectivePort}.`} Range 1024–65535.
                  </span>
                </label>
                <div className="field">
                  <span className="field-label">Base URL</span>
                  <div className="readonly-box">http://localhost:{portChanged ? draft.apiPort : settings.effectivePort}/v1</div>
                  <span className="field-hint">See the API page for examples and endpoint docs.</span>
                </div>
              </div>
            </div>
          </section>

          {/* Storage */}
          <section className="settings-card">
            <div className="settings-card-head">
              <span className="settings-icon"><HardDrive size={16} /></span>
              <div>
                <h2>Storage &amp; Hugging Face</h2>
                <p>Where downloaded models live, and the token used for gated or private repositories.</p>
              </div>
            </div>
            <div className="settings-card-body">
              <label className="field">
                <span className="field-label">Models folder</span>
                <input
                  className="input mono"
                  value={draft.modelsDir}
                  onChange={(e) => set("modelsDir", e.target.value)}
                  placeholder="/path/to/models"
                  spellCheck={false}
                />
                <span className="field-hint">
                  Absolute path. Downloading and importing use this folder. {dirChanged ? "Restart the Light LLM server to apply; existing files are not moved automatically. " : ""}
                  Models are stored in <code>{settings.effectiveModelsDir}</code>.
                </span>
              </label>
              <div className="settings-field-grid">
                <label className="field">
                  <span className="field-label">Hugging Face token <span className="field-optional">optional</span></span>
                  <input
                    type="password"
                    className="input"
                    value={hfToken}
                    onChange={(e) => { setHfToken(e.target.value); if (e.target.value) setClearHf(false); }}
                    placeholder={settings.hasHfToken ? `Saved (${settings.hfTokenHint}) — type to replace` : "hf_… for gated or private repos"}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <span className="field-hint">
                    Needed only for gated models (for example some Llama releases) or private repositories. Public models download without a token.
                  </span>
                </label>
                <div className="field">
                  <span className="field-label">Saved token</span>
                  <div className="token-status">
                    {clearHf ? (
                      <span className="badge badge-runs-tight">Will be removed on save</span>
                    ) : settings.hasHfToken ? (
                      <>
                        <span className="badge badge-runs-well"><Lock size={11} /> Saved {settings.hfTokenHint}</span>
                        <button type="button" className="link-btn" onClick={() => { setClearHf(true); setHfToken(""); }}>Remove token</button>
                      </>
                    ) : (
                      <span className="badge badge-neutral">No token saved</span>
                    )}
                  </div>
                  <span className="field-hint">The token is stored locally in Light LLM's SQLite database and never shown in full again.</span>
                </div>
              </div>
            </div>
          </section>
        </div>

        <aside className="settings-side">
          <section className="settings-side-card">
            <div className="settings-side-icon"><Sparkles size={16} /></div>
            <h3>First-time setup</h3>
            <p>Walk through hardware detection, a recommended model and loading it again.</p>
            <button type="button" className="btn sm" onClick={() => void runSetupAgain()}>
              Run setup again
            </button>
          </section>

          <section className="settings-side-card">
            <div className="settings-side-icon"><KeyRound size={16} /></div>
            <h3>Quick API check</h3>
            <p>After changing auth or port, test the endpoint from a terminal. Restart first if the port changed.</p>
            <CopyButton
              className="side-copy"
              label="Copy curl"
              text={`curl http://localhost:${portChanged ? draft.apiPort : settings.effectivePort}/v1/models${draft.apiAuthEnabled ? ' \\\n  -H "Authorization: Bearer YOUR_API_KEY"' : ""}`}
              onCopied={() => toast("curl command copied.", "success")}
            />
          </section>

          <section className="settings-side-card settings-side-danger">
            <div className="settings-side-icon"><Trash2 size={16} /></div>
            <h3>Conversation history</h3>
            <p>Delete every conversation and message stored on this computer. Installed models, benchmarks and settings stay.</p>
            <button type="button" className="btn sm danger-hover" onClick={() => setConfirm("clearChats")} disabled={engine?.status === "generating"}>
              <Trash2 size={13} /> Clear all conversations
            </button>
            {engine?.status === "generating" ? <span className="field-hint">Stop the current response first.</span> : null}
          </section>

          <section className="settings-side-card settings-side-meta">
            <div className="settings-side-icon"><FolderOpen size={16} /></div>
            <h3>About this install</h3>
            <dl className="side-meta-list">
              <div><dt>Version</dt><dd>Light LLM 0.1.0</dd></div>
              <div><dt>Last optimized</dt><dd>{settings.lastOptimizedAt ? new Date(settings.lastOptimizedAt).toLocaleString() : "Not yet"}</dd></div>
              <div><dt>Onboarding</dt><dd>{settings.onboardingComplete ? "Complete" : "Not finished"}</dd></div>
            </dl>
          </section>
        </aside>
      </div>

      <Modal
        open={confirm === "key"}
        onClose={() => { if (!confirmBusy) setConfirm(null); }}
        title="Regenerate API key?"
        width={440}
        footer={
          <>
            <button type="button" className="btn ghost" onClick={() => setConfirm(null)} disabled={confirmBusy}>Cancel</button>
            <button type="button" className="btn primary" onClick={() => void regenerateKey()} disabled={confirmBusy}>
              {confirmBusy ? <Spinner size={14} /> : <RefreshCw size={14} />} Regenerate key
            </button>
          </>
        }
      >
        <p className="confirm-text">Apps using the current key will start getting 401 errors immediately. You will need to copy the new key into each app.</p>
      </Modal>

      <Modal
        open={confirm === "clearChats"}
        onClose={() => { if (!confirmBusy) setConfirm(null); }}
        title="Clear all conversations?"
        width={440}
        footer={
          <>
            <button type="button" className="btn ghost" onClick={() => setConfirm(null)} disabled={confirmBusy}>Cancel</button>
            <button type="button" className="btn danger" onClick={() => void clearChats()} disabled={confirmBusy}>
              {confirmBusy ? <Spinner size={14} /> : <Trash2 size={14} />} Delete all conversations
            </button>
          </>
        }
      >
        <p className="confirm-text">Every conversation and message will be permanently deleted from this computer. Models, benchmarks and settings are not affected. This cannot be undone.</p>
      </Modal>
    </div>
  );
}
