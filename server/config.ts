import path from "node:path";

/** Data directory for SQLite, models and caches. Defaults to ./data in the project folder. */
export const DATA_DIR = path.resolve(process.env.LIGHTLLM_DATA_DIR || path.join(process.cwd(), "data"));
export const DB_PATH = path.join(DATA_DIR, "lightllm.db");
export const DEFAULT_MODELS_DIR = path.join(DATA_DIR, "models");

/** Optional hard override. When set, modelsDir changes in Settings wait until the env var is removed. */
export function envModelsDir(): string | null {
  const v = process.env.LIGHTLLM_MODELS_DIR;
  return v ? path.resolve(v) : null;
}

/** Optional bind address. Defaults to all interfaces (0.0.0.0); use 127.0.0.1 behind a reverse proxy. */
export function envHost(): string | null {
  const v = process.env.LIGHTLLM_HOST?.trim();
  return v ? v : null;
}

/** Optional hard override for the listening port. */
export function envPort(): number | null {
  const raw = process.env.LIGHTLLM_PORT ?? process.env.PORT;
  if (!raw) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
}

export const PACKAGE_VERSION = "0.1.0";
