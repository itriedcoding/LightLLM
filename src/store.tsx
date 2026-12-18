import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type {
  DownloadJob,
  EngineState,
  HardwareInfo,
  InstalledModel,
  ModelsResponse,
  NavView,
  PublicSettings,
  RecommendedModel,
  SettingsPatch,
} from "../shared/types";
import { api, ApiError } from "./lib/api";

export interface Route {
  view: NavView;
  params: URLSearchParams;
}

const VIEWS: NavView[] = ["chat", "models", "hardware", "performance", "api", "settings"];

function parseHash(): Route {
  const raw = window.location.hash.replace(/^#\/?/, "");
  const [pathPart, queryPart = ""] = raw.split("?");
  const view = (VIEWS as string[]).includes(pathPart) ? (pathPart as NavView) : "chat";
  return { view, params: new URLSearchParams(queryPart) };
}

export interface Toast {
  id: number;
  message: string;
  tone: "info" | "error" | "success";
}

interface AppContextValue {
  route: Route;
  navigate: (view: NavView, params?: Record<string, string | null | undefined>) => void;
  settings: PublicSettings | null;
  hardware: HardwareInfo | null;
  engine: EngineState | null;
  installed: InstalledModel[];
  modelsData: ModelsResponse | null;
  recommendation: RecommendedModel | null;
  downloads: DownloadJob[];
  activeDownloads: DownloadJob[];
  booted: boolean;
  bootError: string | null;
  refreshEngine: () => Promise<EngineState | null>;
  refreshModels: (showSpinner?: boolean) => Promise<ModelsResponse | null>;
  refreshInstalled: () => Promise<void>;
  refreshHardware: (force?: boolean) => Promise<HardwareInfo | null>;
  refreshSettings: () => Promise<PublicSettings | null>;
  applySettings: (settings: PublicSettings) => void;
  applyEngine: (engine: EngineState) => void;
  patchSettings: (patch: SettingsPatch) => Promise<PublicSettings>;
  onboardingOpen: boolean;
  setOnboardingOpen: (open: boolean) => void;
  toasts: Toast[];
  toast: (message: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: number) => void;
  retryBoot: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<Route>(() => parseHash());
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [hardware, setHardware] = useState<HardwareInfo | null>(null);
  const [engine, setEngine] = useState<EngineState | null>(null);
  const [modelsData, setModelsData] = useState<ModelsResponse | null>(null);
  const [booted, setBooted] = useState(false);
  const [bootAttempt, setBootAttempt] = useState(0);
  const [bootError, setBootError] = useState<string | null>(null);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const autoOpened = useRef(false);
  const modelsRef = useRef<ModelsResponse | null>(null);
  modelsRef.current = modelsData;

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = useCallback((view: NavView, params?: Record<string, string | null | undefined>) => {
    const q = new URLSearchParams();
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v != null && v !== "") q.set(k, v);
      }
    }
    const qs = q.toString();
    window.location.hash = `#/${view}${qs ? `?${qs}` : ""}`;
  }, []);

  const toast = useCallback((message: string, tone: Toast["tone"] = "info") => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), tone === "error" ? 7000 : 4200);
  }, []);
  const dismissToast = useCallback((id: number) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);

  const refreshSettings = useCallback(async () => {
    try {
      const { settings: s } = await api.settings();
      setSettings(s);
      return s;
    } catch {
      return null;
    }
  }, []);

  const refreshEngine = useCallback(async () => {
    try {
      const { engine: e } = await api.engine();
      setEngine(e);
      return e;
    } catch {
      return null;
    }
  }, []);

  const refreshHardware = useCallback(async (force = false) => {
    try {
      const res = await api.hardware(force);
      setHardware(res.hardware);
      return res.hardware;
    } catch {
      return null;
    }
  }, []);

  const refreshModels = useCallback(async () => {
    try {
      const res = await api.models();
      modelsRef.current = res;
      setModelsData(res);
      return res;
    } catch {
      return null;
    }
  }, []);

  const refreshInstalled = useCallback(async () => {
    try {
      const res = await api.downloads();
      setModelsData((prev) => (prev ? { ...prev, downloads: res.downloads, installed: res.installed } : prev));
    } catch {
      /* ignore */
    }
  }, []);

  const retryBoot = useCallback(() => {
    setBootError(null);
    setBooted(false);
    setBootAttempt((n) => n + 1);
  }, []);

  // Initial boot
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [{ settings: s }, hwRes, eRes] = await Promise.all([api.settings(), api.hardware(), api.engine()]);
        if (cancelled) return;
        setSettings(s);
        setHardware(hwRes.hardware);
        setEngine(eRes.engine);
      } catch (err) {
        if (cancelled) return;
        setBootError(err instanceof ApiError ? err.message : "Could not start Light LLM.");
        setBooted(true);
        return;
      }
      // Catalog view is larger; load it after the shell is ready.
      const mRes = await refreshModels();
      if (cancelled) return;
      setBooted(true);
      if (!autoOpened.current && mRes) {
        const current = await refreshSettings();
        if (current && !current.onboardingComplete) {
          autoOpened.current = true;
          setOnboardingOpen(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshModels, refreshSettings, bootAttempt]);

  const patchSettings = useCallback(async (patch: SettingsPatch) => {
    const { settings: s } = await api.patchSettings(patch);
    setSettings(s);
    return s;
  }, []);

  const applySettings = useCallback((s: PublicSettings) => setSettings(s), []);
  const applyEngine = useCallback((e: EngineState) => setEngine(e), []);

  // Engine polling: faster while loading or generating.
  useEffect(() => {
    if (!booted || bootError) return;
    let cancelled = false;
    let timer: number | undefined;
    let lastStatus = "";
    const tick = async () => {
      const e = await refreshEngine();
      if (cancelled) return;
      const status = e?.status ?? "";
      if ((status === "loading" || status === "generating") !== (lastStatus === "loading" || lastStatus === "generating")) {
        lastStatus = status;
      }
      timer = window.setTimeout(tick, status === "loading" || status === "generating" ? 700 : 2500);
    };
    timer = window.setTimeout(tick, 2500);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [booted, bootError, refreshEngine]);

  // Download polling: lightweight endpoint while any download is active.
  const activeCount = modelsData?.downloads.filter((d) => d.status === "downloading" || d.status === "queued" || d.status === "verifying").length ?? 0;
  const pausedCount = modelsData?.downloads.filter((d) => d.status === "paused" || d.status === "error").length ?? 0;
  useEffect(() => {
    if (!booted || (activeCount === 0 && pausedCount === 0)) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const res = await api.downloads();
        if (cancelled) return;
        const prev = modelsRef.current;
        const prevIds = new Set((prev?.downloads ?? []).map((d) => d.id));
        const newIds = new Set(res.downloads.map((d) => d.id));
        let finished = false;
        for (const id of prevIds) if (!newIds.has(id)) finished = true;
        setModelsData((cur) => (cur ? { ...cur, downloads: res.downloads, installed: res.installed } : cur));
        if (finished || (prev && prev.installed.length !== res.installed.length)) {
          await refreshModels();
          await refreshEngine();
        }
      } catch {
        /* keep polling */
      }
    };
    const timer = window.setInterval(tick, activeCount > 0 ? 700 : 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [booted, activeCount, pausedCount, refreshEngine, refreshModels]);

  const recommendation = modelsData?.recommendation ?? null;
  const value = useMemo<AppContextValue>(
    () => ({
      route,
      navigate,
      settings,
      hardware,
      engine,
      installed: modelsData?.installed ?? [],
      modelsData,
      recommendation,
      downloads: modelsData?.downloads ?? [],
      activeDownloads: (modelsData?.downloads ?? []).filter((d) => d.status === "downloading" || d.status === "queued" || d.status === "verifying"),
      booted,
      bootError,
      refreshEngine,
      refreshModels,
      refreshInstalled,
      refreshHardware,
      refreshSettings,
      applySettings,
      applyEngine,
      patchSettings,
      onboardingOpen,
      setOnboardingOpen,
      toasts,
      toast,
      dismissToast,
      retryBoot,
    }),
    [
      route, navigate, settings, hardware, engine, modelsData, recommendation, booted, bootError,
      refreshEngine, refreshModels, refreshInstalled, refreshHardware, refreshSettings, applySettings, applyEngine,
      patchSettings, onboardingOpen, toasts, toast, dismissToast, retryBoot,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
