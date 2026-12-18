import { useEffect } from "react";
import { AlertTriangle, RefreshCw, X, Zap } from "lucide-react";
import { useApp } from "./store";
import { Sidebar } from "./components/Sidebar";
import { Onboarding } from "./components/Onboarding";
import { Spinner } from "./components/ui";
import { ChatPage } from "./pages/ChatPage";
import { ModelsPage } from "./pages/ModelsPage";
import { HardwarePage } from "./pages/HardwarePage";
import { PerformancePage } from "./pages/PerformancePage";
import { ApiPage } from "./pages/ApiPage";
import { SettingsPage } from "./pages/SettingsPage";

function Toasts() {
  const { toasts, dismissToast } = useApp();
  if (!toasts.length) return null;
  return (
    <div className="toast-host" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone}`} role={t.tone === "error" ? "alert" : "status"}>
          <span className="toast-msg">{t.message}</span>
          <button type="button" className="toast-close" onClick={() => dismissToast(t.id)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function App() {
  const { booted, bootError, settings, route, retryBoot } = useApp();

  // Start each page at the top when navigating.
  useEffect(() => {
    const main = document.querySelector(".main");
    if (main) main.scrollTop = 0;
  }, [route.view]);

  if (bootError) {
    return (
      <div className="boot-screen">
        <div className="boot-card">
          <div className="boot-mark"><AlertTriangle size={20} /></div>
          <h1>Light LLM could not start</h1>
          <p>{bootError}</p>
          <p className="boot-hint">Make sure the local server is running, then try again.</p>
          <div className="boot-actions">
            <button type="button" className="btn primary" onClick={retryBoot}><RefreshCw size={15} /> Try again</button>
            <button type="button" className="btn" onClick={() => window.location.reload()}>Reload page</button>
          </div>
        </div>
      </div>
    );
  }

  if (!booted || !settings) {
    return (
      <div className="boot-screen">
        <div className="boot-loading">
          <div className="boot-brand"><span className="brand-mark"><Zap size={15} strokeWidth={2.6} fill="currentColor" /></span> Light LLM</div>
          <div className="boot-loading-row"><Spinner size={15} /> Detecting your hardware…</div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="main">
        <div className={`page page-${route.view}`}>
          {route.view === "chat" ? <ChatPage /> : null}
          {route.view === "models" ? <ModelsPage /> : null}
          {route.view === "hardware" ? <HardwarePage /> : null}
          {route.view === "performance" ? <PerformancePage /> : null}
          {route.view === "api" ? <ApiPage /> : null}
          {route.view === "settings" ? <SettingsPage /> : null}
        </div>
      </main>
      <Onboarding />
      <Toasts />
    </div>
  );
}
