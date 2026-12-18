import crypto from "node:crypto";
import path from "node:path";
import type { Conversation, GenerationOptions, PublicSettings, SettingsPatch } from "../shared/types.js";
import { DATA_DIR, envHost, envModelsDir } from "./config.js";
import { getSetting, setSetting } from "./db.js";

export const DEFAULT_SYSTEM_PROMPT =
  "You are a helpful, accurate assistant. Give clear and direct answers. If you are not sure about something, say so.";

export interface AppSettings {
  systemPrompt: string;
  temperature: number;
  topP: number;
  topK: number;
  repeatPenalty: number;
  maxTokens: number;
  defaultContextSize: number | null;
  apiPort: number;
  apiAuthEnabled: boolean;
  apiKey: string;
  hfToken: string;
  modelsDir: string;
  onboardingComplete: boolean;
  speculativeDecoding: boolean;
  lastOptimizedAt: number | null;
}

let current: AppSettings | null = null;
let effectivePort = 3000;
let effectiveModelsDir = path.join(DATA_DIR, "models");
let runtimeEnv: { port: boolean; modelsDir: boolean } = { port: false, modelsDir: false };

function generateApiKey(): string {
  return `ll_${crypto.randomBytes(24).toString("hex")}`;
}

function parseBool(v: string | undefined, fallback: boolean): boolean {
  if (v === "true") return true;
  if (v === "false") return false;
  return fallback;
}

function parseNum(v: string | undefined, fallback: number): number {
  if (v == null || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function nullableInt(v: string | undefined): number | null {
  if (v == null || v === "" || v === "null") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

export interface RuntimeSettingsInit {
  effectivePort: number;
  envPortOverride: boolean;
  envModelsDirOverride: boolean;
}

/** Load persisted settings, fill defaults and pin the runtime port/models directory. */
export function initSettings(runtime: RuntimeSettingsInit): AppSettings {
  const storedPort = parseNum(getSetting("apiPort"), runtime.effectivePort);
  const defaults: AppSettings = {
    systemPrompt: getSetting("systemPrompt") ?? DEFAULT_SYSTEM_PROMPT,
    temperature: parseNum(getSetting("temperature"), 0.7),
    topP: parseNum(getSetting("topP"), 0.9),
    topK: parseNum(getSetting("topK"), 40),
    repeatPenalty: parseNum(getSetting("repeatPenalty"), 1.1),
    maxTokens: parseNum(getSetting("maxTokens"), 512),
    defaultContextSize: nullableInt(getSetting("defaultContextSize")),
    apiPort: storedPort,
    apiAuthEnabled: parseBool(getSetting("apiAuthEnabled"), false),
    apiKey: getSetting("apiKey") || generateApiKey(),
    hfToken: getSetting("hfToken") || process.env.HF_TOKEN || "",
    modelsDir: getSetting("modelsDir") || path.join(DATA_DIR, "models"),
    onboardingComplete: parseBool(getSetting("onboardingComplete"), false),
    speculativeDecoding: parseBool(getSetting("speculativeDecoding"), false),
    lastOptimizedAt: nullableInt(getSetting("lastOptimizedAt")),
  };
  if (!getSetting("apiKey")) setSetting("apiKey", defaults.apiKey);
  if (!getSetting("apiPort")) setSetting("apiPort", String(defaults.apiPort));
  if (!getSetting("modelsDir")) setSetting("modelsDir", defaults.modelsDir);

  current = defaults;
  effectivePort = runtime.effectivePort;
  effectiveModelsDir = envModelsDir() ?? path.resolve(defaults.modelsDir);
  runtimeEnv = { port: runtime.envPortOverride, modelsDir: runtime.envModelsDirOverride };
  return defaults;
}

export function getSettings(): AppSettings {
  if (!current) throw new Error("Settings are not initialized");
  return current;
}

export function getEffectivePort(): number {
  return effectivePort;
}

export function getEffectiveModelsDir(): string {
  return effectiveModelsDir;
}

export function isEnvModelsDirOverride(): boolean {
  return runtimeEnv.modelsDir;
}

export function publicSettings(): PublicSettings {
  const s = getSettings();
  const configuredModelsDir = path.resolve(s.modelsDir);
  const restartRequired =
    (!runtimeEnv.port && s.apiPort !== effectivePort) ||
    (!runtimeEnv.modelsDir && configuredModelsDir !== effectiveModelsDir);
  return {
    systemPrompt: s.systemPrompt,
    temperature: s.temperature,
    topP: s.topP,
    topK: s.topK,
    repeatPenalty: s.repeatPenalty,
    maxTokens: s.maxTokens,
    defaultContextSize: s.defaultContextSize,
    apiPort: s.apiPort,
    effectivePort,
    bindHost: envHost() ?? "0.0.0.0",
    apiAuthEnabled: s.apiAuthEnabled,
    apiKey: s.apiKey,
    hasHfToken: Boolean(s.hfToken),
    hfTokenHint: s.hfToken ? `••••${s.hfToken.slice(-4)}` : "",
    modelsDir: configuredModelsDir,
    effectiveModelsDir,
    onboardingComplete: s.onboardingComplete,
    speculativeDecoding: s.speculativeDecoding,
    lastOptimizedAt: s.lastOptimizedAt,
    restartRequired,
  };
}

function finiteNumber(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
}

/** Validate and persist a partial settings update. */
export function patchSettings(patch: SettingsPatch): { ok: boolean; errors: string[] } {
  const s = getSettings();
  const errors: string[] = [];
  const next: AppSettings = { ...s };

  if (patch.systemPrompt !== undefined) {
    if (typeof patch.systemPrompt !== "string") errors.push("System prompt must be text.");
    else if (patch.systemPrompt.length > 12_000) errors.push("System prompt is too long (12,000 characters max).");
    else next.systemPrompt = patch.systemPrompt;
  }
  if (patch.temperature !== undefined) {
    if (!finiteNumber(patch.temperature, 0, 2)) errors.push("Temperature must be between 0 and 2.");
    else next.temperature = patch.temperature;
  }
  if (patch.topP !== undefined) {
    if (!finiteNumber(patch.topP, 0.05, 1)) errors.push("Top P must be between 0.05 and 1.");
    else next.topP = patch.topP;
  }
  if (patch.topK !== undefined) {
    if (!finiteNumber(patch.topK, 0, 500) || !Number.isInteger(patch.topK)) errors.push("Top K must be a whole number between 0 and 500.");
    else next.topK = patch.topK;
  }
  if (patch.repeatPenalty !== undefined) {
    if (!finiteNumber(patch.repeatPenalty, 0.8, 1.5)) errors.push("Repeat penalty must be between 0.8 and 1.5.");
    else next.repeatPenalty = patch.repeatPenalty;
  }
  if (patch.maxTokens !== undefined) {
    if (!finiteNumber(patch.maxTokens, 16, 8192) || !Number.isInteger(patch.maxTokens)) errors.push("Max tokens must be a whole number between 16 and 8192.");
    else next.maxTokens = patch.maxTokens;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "defaultContextSize")) {
    const v = patch.defaultContextSize;
    if (v === null) next.defaultContextSize = null;
    else if (!finiteNumber(v, 512, 131072) || !Number.isInteger(v)) errors.push("Context size must be Auto or a whole number between 512 and 131,072.");
    else next.defaultContextSize = v;
  }
  if (patch.apiPort !== undefined) {
    if (!finiteNumber(patch.apiPort, 1024, 65535) || !Number.isInteger(patch.apiPort)) errors.push("Port must be a whole number between 1024 and 65535.");
    else next.apiPort = patch.apiPort;
  }
  if (patch.apiAuthEnabled !== undefined) {
    if (typeof patch.apiAuthEnabled !== "boolean") errors.push("API auth must be true or false.");
    else next.apiAuthEnabled = patch.apiAuthEnabled;
  }
  if (patch.clearHfToken === true) {
    next.hfToken = "";
  } else if (patch.hfToken !== undefined) {
    if (typeof patch.hfToken !== "string") errors.push("Hugging Face token must be text.");
    else next.hfToken = patch.hfToken.trim();
  }
  if (patch.modelsDir !== undefined) {
    if (typeof patch.modelsDir !== "string" || !patch.modelsDir.trim()) errors.push("Models folder must be a path.");
    else if (!path.isAbsolute(patch.modelsDir.trim())) errors.push("Models folder must be an absolute path.");
    else next.modelsDir = path.resolve(patch.modelsDir.trim());
  }
  if (patch.onboardingComplete !== undefined) {
    if (typeof patch.onboardingComplete !== "boolean") errors.push("onboardingComplete must be true or false.");
    else next.onboardingComplete = patch.onboardingComplete;
  }
  if (patch.speculativeDecoding !== undefined) {
    if (typeof patch.speculativeDecoding !== "boolean") errors.push("Speculative decoding must be true or false.");
    else next.speculativeDecoding = patch.speculativeDecoding;
  }
  if (errors.length) return { ok: false, errors };

  const toStore: Array<keyof AppSettings> = [
    "systemPrompt", "temperature", "topP", "topK", "repeatPenalty", "maxTokens", "defaultContextSize",
    "apiPort", "apiAuthEnabled", "hfToken", "modelsDir", "onboardingComplete", "speculativeDecoding",
  ];
  for (const key of toStore) {
    if (next[key] !== s[key]) setSetting(key, next[key] === null ? "" : String(next[key]));
  }
  current = next;
  return { ok: true, errors: [] };
}

export function regenerateApiKey(): string {
  const s = getSettings();
  const key = generateApiKey();
  s.apiKey = key;
  setSetting("apiKey", key);
  return key;
}

export function markOptimized(at = Date.now()): void {
  const s = getSettings();
  s.lastOptimizedAt = at;
  setSetting("lastOptimizedAt", String(at));
}

/** Effective generation options for a conversation. Null conversation fields use app defaults. */
export function generationOptionsFor(conversation?: Conversation | null): GenerationOptions {
  const s = getSettings();
  return {
    systemPrompt: conversation?.systemPrompt ?? s.systemPrompt,
    temperature: conversation?.temperature ?? s.temperature,
    topP: conversation?.topP ?? s.topP,
    topK: conversation?.topK ?? s.topK,
    repeatPenalty: s.repeatPenalty,
    maxTokens: conversation?.maxTokens ?? s.maxTokens,
    contextSize: conversation?.contextSize ?? s.defaultContextSize,
  };
}
