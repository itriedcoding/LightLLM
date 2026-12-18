import { Activity, Braces, Boxes, Cpu, MessageSquare, Settings as SettingsIcon, Zap } from "lucide-react";
import type { NavView } from "../../shared/types";
import { formatBytes } from "../../shared/types";
import { useApp } from "../store";
import { ProgressBar } from "./ui";

const NAV: Array<{ view: NavView; label: string; icon: typeof MessageSquare }> = [
  { view: "chat", label: "Chat", icon: MessageSquare },
  { view: "models", label: "Models", icon: Boxes },
  { view: "hardware", label: "Hardware", icon: Cpu },
  { view: "performance", label: "Performance", icon: Activity },
  { view: "api", label: "API", icon: Braces },
  { view: "settings", label: "Settings", icon: SettingsIcon },
];

export function Sidebar() {
  const { route, navigate, engine, activeDownloads, downloads, installed } = useApp();

  const loaded = engine?.model ?? null;
  let engineTone: "green" | "amber" | "red" | "gray" = "gray";
  let engineTitle = "No model loaded";
  let engineSub = installed.length ? `${installed.length} installed` : "Choose a model";
  let engineTarget: NavView = installed.length ? "models" : "models";
  if (engine?.status === "ready" && loaded) {
    engineTone = "green";
    engineTitle = loaded.name;
    engineSub = `Ready · ${loaded.actual.threads} threads`;
    engineTarget = "chat";
  } else if (engine?.status === "generating" && loaded) {
    engineTone = "green";
    engineTitle = loaded.name;
    engineSub = `Generating · ${(engine.live?.tokensPerSecond ?? 0).toFixed(1)} tok/s`;
    engineTarget = "chat";
  } else if (engine?.status === "loading") {
    engineTone = "amber";
    engineTitle = engine.loadStage || "Loading model…";
    engineSub = `${Math.round(engine.loadProgress * 100)}%`;
    engineTarget = "performance";
  } else if (engine?.status === "error") {
    engineTone = "red";
    engineTitle = "Model failed to load";
    engineSub = "Open to see details";
    engineTarget = "chat";
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <a className="brand" href="#/chat" aria-label="Light LLM home">
          <span className="brand-mark"><Zap size={14} strokeWidth={2.6} fill="currentColor" /></span>
          <span className="brand-text">
            <span className="brand-name">Light LLM</span>
            <span className="brand-sub">Local inference</span>
          </span>
        </a>
      </div>

      <nav className="nav" aria-label="Main navigation">
        {NAV.map((item) => {
          const Icon = item.icon;
          const active = route.view === item.view;
          return (
            <a key={item.view} href={`#/${item.view}`} className={`nav-item ${active ? "active" : ""}`} aria-current={active ? "page" : undefined} title={item.label}>
              <Icon size={16} strokeWidth={active ? 2.3 : 1.9} />
              <span className="nav-label">{item.label}</span>
              {item.view === "models" && activeDownloads.length > 0 ? <span className="nav-count">{activeDownloads.length}</span> : null}
            </a>
          );
        })}
      </nav>

      <div className="sidebar-bottom">
        {activeDownloads.length > 0 ? (
          <div className="download-mini" role="status">
            <div className="download-mini-row">
              <span className="download-mini-title">{activeDownloads.length === 1 ? "Downloading" : `${activeDownloads.length} downloads`}</span>
              <span className="download-mini-pct">
                {activeDownloads.length === 1 && activeDownloads[0].bytesTotal > 0 ? `${Math.round((activeDownloads[0].bytesDownloaded / activeDownloads[0].bytesTotal) * 100)}%` : ""}
              </span>
            </div>
            <ProgressBar tone="light" value={activeDownloads.length === 1 && activeDownloads[0].bytesTotal > 0 ? (activeDownloads[0].bytesDownloaded / activeDownloads[0].bytesTotal) * 100 : 12} />
            {activeDownloads.length === 1 ? (
              <div className="download-mini-sub">
                {formatBytes(activeDownloads[0].bytesDownloaded)} / {formatBytes(activeDownloads[0].bytesTotal)}
                {activeDownloads[0].speedBps > 0 ? ` · ${formatBytes(activeDownloads[0].speedBps)}/s` : ""}
              </div>
            ) : null}
          </div>
        ) : downloads.some((d) => d.status === "paused" || d.status === "error") ? (
          <a className="download-mini download-mini-paused" href="#/models">
            <span className="download-mini-title">{downloads.filter((d) => d.status === "paused" || d.status === "error").length} unfinished download(s)</span>
            <span className="download-mini-sub">Open Models to resume</span>
          </a>
        ) : null}

        <button type="button" className={`engine-chip engine-${engineTone}`} onClick={() => navigate(engineTarget)} title={engineSub}>
          <span className="engine-chip-dot" aria-hidden="true" />
          <span className="engine-chip-text">
            <span className="engine-chip-title">{engineTitle}</span>
            <span className="engine-chip-sub">{engineSub}</span>
          </span>
          {engine?.status === "loading" ? <span className="engine-chip-pct">{Math.round(engine.loadProgress * 100)}%</span> : null}
        </button>
        <div className="sidebar-meta">v0.1.0 · running locally</div>
      </div>
    </aside>
  );
}
