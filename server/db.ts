import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import type {
  BenchmarkRecord,
  Conversation,
  ConversationSummary,
  InstalledModel,
  Message,
  MessageStats,
} from "../shared/types.js";

let db: DatabaseSync | null = null;

function mustDb(): DatabaseSync {
  if (!db) throw new Error("Database is not initialized");
  return db;
}

export function initDb(dbPath: string): void {
  if (db) return;
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      model_id TEXT,
      system_prompt TEXT,
      temperature REAL,
      top_p REAL,
      top_k INTEGER,
      max_tokens INTEGER,
      context_size INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('user','assistant')),
      content TEXT NOT NULL,
      stats_json TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at);
    CREATE TABLE IF NOT EXISTS installed_models (
      id TEXT PRIMARY KEY,
      catalog_id TEXT,
      variant_id TEXT,
      name TEXT NOT NULL,
      family TEXT NOT NULL,
      quant TEXT NOT NULL,
      params_b REAL NOT NULL,
      active_params_b REAL NOT NULL,
      kv_bytes_per_token REAL NOT NULL,
      context_length INTEGER NOT NULL,
      size_bytes INTEGER NOT NULL,
      path TEXT NOT NULL,
      files_json TEXT NOT NULL,
      source TEXT NOT NULL,
      copied INTEGER NOT NULL DEFAULT 0,
      architecture TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS benchmarks (
      id TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL,
      prompt TEXT NOT NULL,
      max_tokens INTEGER NOT NULL,
      results_json TEXT NOT NULL
    );
  `);
}

export function closeDb(): void {
  if (db) {
    try { db.close(); } catch { /* ignore */ }
    db = null;
  }
}

/* ----------------------------- settings ----------------------------- */

export function getSetting(key: string): string | undefined {
  const row = mustDb().prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value;
}

export function setSetting(key: string, value: string): void {
  mustDb()
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(key, value);
}

/* --------------------------- conversations -------------------------- */

type ConversationRow = {
  id: string;
  title: string;
  model_id: string | null;
  system_prompt: string | null;
  temperature: number | null;
  top_p: number | null;
  top_k: number | null;
  max_tokens: number | null;
  context_size: number | null;
  created_at: number;
  updated_at: number;
};

function mapConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    title: row.title,
    modelId: row.model_id,
    systemPrompt: row.system_prompt,
    temperature: row.temperature,
    topP: row.top_p,
    topK: row.top_k,
    maxTokens: row.max_tokens,
    contextSize: row.context_size,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export function listConversations(): ConversationSummary[] {
  const rows = mustDb()
    .prepare(
      `SELECT c.*,
        (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count,
        COALESCE((SELECT m.content FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1), '') AS preview
       FROM conversations c
       ORDER BY c.updated_at DESC`,
    )
    .all() as Array<ConversationRow & { message_count: number; preview: string }>;
  return rows.map((row) => ({
    ...mapConversation(row),
    messageCount: Number(row.message_count) || 0,
    preview: String(row.preview ?? "").replace(/\s+/g, " ").slice(0, 180),
  }));
}

export function getConversation(id: string): Conversation | null {
  const row = mustDb().prepare("SELECT * FROM conversations WHERE id = ?").get(id) as ConversationRow | undefined;
  return row ? mapConversation(row) : null;
}

export interface CreateConversationInput {
  id: string;
  title: string;
  modelId?: string | null;
  systemPrompt?: string | null;
  temperature?: number | null;
  topP?: number | null;
  topK?: number | null;
  maxTokens?: number | null;
  contextSize?: number | null;
}

export function createConversation(input: CreateConversationInput): Conversation {
  const now = Date.now();
  mustDb()
    .prepare(
      `INSERT INTO conversations (id, title, model_id, system_prompt, temperature, top_p, top_k, max_tokens, context_size, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.id,
      input.title,
      input.modelId ?? null,
      input.systemPrompt ?? null,
      input.temperature ?? null,
      input.topP ?? null,
      input.topK ?? null,
      input.maxTokens ?? null,
      input.contextSize ?? null,
      now,
      now,
    );
  return getConversation(input.id)!;
}

const CONVERSATION_COLUMNS: Record<string, string> = {
  title: "title",
  modelId: "model_id",
  systemPrompt: "system_prompt",
  temperature: "temperature",
  topP: "top_p",
  topK: "top_k",
  maxTokens: "max_tokens",
  contextSize: "context_size",
};

export type ConversationPatch = Partial<Omit<Conversation, "id" | "createdAt" | "updatedAt">>;

export function updateConversation(id: string, patch: ConversationPatch, touch = true): Conversation | null {
  const sets: string[] = [];
  const values: Array<string | number | null> = [];
  for (const [key, column] of Object.entries(CONVERSATION_COLUMNS)) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) {
      const v = (patch as Record<string, unknown>)[key];
      if (v === undefined) continue;
      sets.push(`${column} = ?`);
      values.push(v === null ? null : (v as string | number));
    }
  }
  if (touch) {
    sets.push("updated_at = ?");
    values.push(Date.now());
  }
  if (!sets.length) return getConversation(id);
  values.push(id);
  mustDb().prepare(`UPDATE conversations SET ${sets.join(", ")} WHERE id = ?`).run(...values);
  return getConversation(id);
}

export function deleteConversation(id: string): boolean {
  const res = mustDb().prepare("DELETE FROM conversations WHERE id = ?").run(id);
  return Number(res.changes) > 0;
}

export function deleteAllConversations(): void {
  mustDb().exec("DELETE FROM conversations");
}

/* ------------------------------ messages ----------------------------- */

type MessageRow = {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  stats_json: string | null;
  created_at: number;
};

function mapMessage(row: MessageRow): Message {
  let stats: MessageStats | null = null;
  if (row.stats_json) {
    try { stats = JSON.parse(row.stats_json) as MessageStats; } catch { stats = null; }
  }
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    createdAt: Number(row.created_at),
    stats,
  };
}

export function listMessages(conversationId: string): Message[] {
  const rows = mustDb()
    .prepare("SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC")
    .all(conversationId) as MessageRow[];
  return rows.map(mapMessage);
}

export function getMessage(id: string): Message | null {
  const row = mustDb().prepare("SELECT * FROM messages WHERE id = ?").get(id) as MessageRow | undefined;
  return row ? mapMessage(row) : null;
}

export function addMessage(input: {
  id: string;
  conversationId: string;
  role: "user" | "assistant";
  content: string;
  stats?: MessageStats | null;
  createdAt?: number;
}): Message {
  const createdAt = input.createdAt ?? Date.now();
  mustDb()
    .prepare("INSERT INTO messages (id, conversation_id, role, content, stats_json, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(input.id, input.conversationId, input.role, input.content, input.stats ? JSON.stringify(input.stats) : null, createdAt);
  return getMessage(input.id)!;
}

export function updateMessage(id: string, content: string, stats: MessageStats | null): Message | null {
  mustDb().prepare("UPDATE messages SET content = ?, stats_json = ? WHERE id = ?").run(content, stats ? JSON.stringify(stats) : null, id);
  return getMessage(id);
}

export function deleteMessage(id: string): boolean {
  const res = mustDb().prepare("DELETE FROM messages WHERE id = ?").run(id);
  return Number(res.changes) > 0;
}

/** Remove the last assistant message if the conversation ends with one (for regenerate). */
export function deleteTrailingAssistant(conversationId: string): boolean {
  const last = mustDb()
    .prepare("SELECT id, role FROM messages WHERE conversation_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1")
    .get(conversationId) as { id: string; role: string } | undefined;
  if (!last || last.role !== "assistant") return false;
  mustDb().prepare("DELETE FROM messages WHERE id = ?").run(last.id);
  return true;
}

/* -------------------------- installed models ------------------------- */

type InstalledRow = {
  id: string;
  catalog_id: string | null;
  variant_id: string | null;
  name: string;
  family: string;
  quant: string;
  params_b: number;
  active_params_b: number;
  kv_bytes_per_token: number;
  context_length: number;
  size_bytes: number;
  path: string;
  files_json: string;
  source: "catalog" | "imported";
  copied: number;
  architecture: string | null;
  created_at: number;
};

function mapInstalled(row: InstalledRow): InstalledModel {
  let files: string[] = [];
  try {
    const parsed = JSON.parse(row.files_json) as unknown;
    if (Array.isArray(parsed)) files = parsed.map(String);
  } catch { /* ignore */ }
  if (!files.length && row.path) files = [row.path];
  let exists = false;
  try { exists = fs.existsSync(row.path); } catch { exists = false; }
  return {
    id: row.id,
    catalogId: row.catalog_id,
    variantId: row.variant_id,
    name: row.name,
    family: row.family,
    quant: row.quant,
    paramsB: Number(row.params_b),
    activeParamsB: Number(row.active_params_b),
    kvBytesPerToken: Number(row.kv_bytes_per_token),
    contextLength: Number(row.context_length),
    sizeBytes: Number(row.size_bytes),
    path: row.path,
    files,
    source: row.source,
    copied: Boolean(row.copied),
    architecture: row.architecture,
    createdAt: Number(row.created_at),
    exists,
  };
}

export function listInstalled(): InstalledModel[] {
  const rows = mustDb().prepare("SELECT * FROM installed_models ORDER BY created_at DESC").all() as InstalledRow[];
  return rows.map(mapInstalled);
}

export function getInstalled(id: string): InstalledModel | null {
  const row = mustDb().prepare("SELECT * FROM installed_models WHERE id = ?").get(id) as InstalledRow | undefined;
  return row ? mapInstalled(row) : null;
}

export type InstalledInput = Omit<InstalledModel, "createdAt" | "exists"> & { createdAt?: number };

export function upsertInstalled(m: InstalledInput): InstalledModel {
  mustDb()
    .prepare(
      `INSERT INTO installed_models
       (id, catalog_id, variant_id, name, family, quant, params_b, active_params_b, kv_bytes_per_token, context_length, size_bytes, path, files_json, source, copied, architecture, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         catalog_id = excluded.catalog_id, variant_id = excluded.variant_id, name = excluded.name, family = excluded.family,
         quant = excluded.quant, params_b = excluded.params_b, active_params_b = excluded.active_params_b,
         kv_bytes_per_token = excluded.kv_bytes_per_token, context_length = excluded.context_length,
         size_bytes = excluded.size_bytes, path = excluded.path, files_json = excluded.files_json,
         source = excluded.source, copied = excluded.copied, architecture = excluded.architecture`,
    )
    .run(
      m.id,
      m.catalogId,
      m.variantId,
      m.name,
      m.family,
      m.quant,
      m.paramsB,
      m.activeParamsB,
      m.kvBytesPerToken,
      m.contextLength,
      m.sizeBytes,
      m.path,
      JSON.stringify(m.files),
      m.source,
      m.copied ? 1 : 0,
      m.architecture,
      m.createdAt ?? Date.now(),
    );
  return getInstalled(m.id)!;
}

export function deleteInstalled(id: string): boolean {
  const res = mustDb().prepare("DELETE FROM installed_models WHERE id = ?").run(id);
  return Number(res.changes) > 0;
}

/* ------------------------------ benchmarks --------------------------- */

type BenchmarkRow = {
  id: string;
  created_at: number;
  prompt: string;
  max_tokens: number;
  results_json: string;
};

export function insertBenchmark(record: BenchmarkRecord): void {
  mustDb()
    .prepare("INSERT INTO benchmarks (id, created_at, prompt, max_tokens, results_json) VALUES (?, ?, ?, ?, ?)")
    .run(record.id, record.createdAt, record.prompt, record.maxTokens, JSON.stringify(record.results));
}

export function listBenchmarks(limit = 12): BenchmarkRecord[] {
  const rows = mustDb().prepare("SELECT * FROM benchmarks ORDER BY created_at DESC LIMIT ?").all(limit) as BenchmarkRow[];
  return rows.map((row) => {
    let results: BenchmarkRecord["results"] = [];
    try { results = JSON.parse(row.results_json) as BenchmarkRecord["results"]; } catch { results = []; }
    return { id: row.id, createdAt: Number(row.created_at), prompt: row.prompt, maxTokens: Number(row.max_tokens), results };
  });
}

export function deleteBenchmark(id: string): boolean {
  const res = mustDb().prepare("DELETE FROM benchmarks WHERE id = ?").run(id);
  return Number(res.changes) > 0;
}
