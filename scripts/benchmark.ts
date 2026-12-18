/**
 * Reproducible Light LLM benchmark runner.
 *
 * Runs the same prompt through one or more installed models (or quantizations)
 * using the local Light LLM server and saves the measurement in the app's
 * benchmark history. Every number printed here is measured during this run;
 * nothing is estimated or copied from another machine.
 *
 * Usage (with the Light LLM server running):
 *   npm run benchmark
 *   npm run benchmark -- --models qwen2.5-1.5b:Q4_K_M,qwen2.5-3b:Q4_K_M
 *   npm run benchmark -- --max-tokens 64 --prompt "Explain what a KV cache is."
 *   npm run benchmark -- --json
 *
 * Options:
 *   --base-url <url>     Server address (default: LIGHTLLM_URL or http://127.0.0.1:3000)
 *   --models <ids>       Comma-separated installed model ids (default: all installed)
 *   --prompt <text>      Prompt sent to every model (default below)
 *   --max-tokens <n>     Output token budget, 8..256 (default: 64)
 *   --json               Print the raw saved benchmark record as JSON
 *
 * Notes:
 *   - Models are loaded one after another, and the first token of every run is
 *     generated fresh. A model already loaded with the same plan reports
 *     "reused" as its load time.
 *   - Speed depends on CPU, cores, RAM, storage and the model quant. Expect
 *     different numbers on different hardware.
 *   - For a fair speculative-decoding comparison, run once with the Settings
 *     toggle off and once with it on, using the same model and prompt.
 */

import type { BenchmarkRecord, HardwareInfo, InstalledModel } from "../shared/types.js";

const DEFAULT_PROMPT = "Explain in three sentences why memory-mapped model weights help run large models on small machines.";

interface Args {
  baseUrl: string;
  models: string[] | null;
  prompt: string;
  maxTokens: number;
  json: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    baseUrl: process.env.LIGHTLLM_URL || "http://127.0.0.1:3000",
    models: null,
    prompt: DEFAULT_PROMPT,
    maxTokens: 64,
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const next = (): string => {
      const value = argv[i + 1];
      if (value == null) throw new Error(`Missing value for ${flag}`);
      i += 1;
      return value;
    };
    if (flag === "--base-url") args.baseUrl = next().replace(/\/+$/, "");
    else if (flag === "--models") args.models = next().split(",").map((s) => s.trim()).filter(Boolean);
    else if (flag === "--prompt") args.prompt = next();
    else if (flag === "--max-tokens") args.maxTokens = Number(next());
    else if (flag === "--json") args.json = true;
    else if (flag === "--help" || flag === "-h") {
      console.log("Usage: npm run benchmark -- [--base-url url] [--models id1,id2] [--prompt text] [--max-tokens 8..256] [--json]");
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }
  if (!Number.isFinite(args.maxTokens)) throw new Error("--max-tokens must be a number.");
  args.maxTokens = Math.max(8, Math.min(256, Math.floor(args.maxTokens)));
  if (!args.prompt.trim()) throw new Error("--prompt must not be empty.");
  return args;
}

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`${init?.method ?? "GET"} ${url} returned non-JSON (${res.status}): ${text.slice(0, 200)}`);
  }
  if (!res.ok) {
    const message = (body as { error?: { message?: string } | string })?.error;
    throw new Error(typeof message === "string" ? message : message?.message || `${init?.method ?? "GET"} ${url} failed with HTTP ${res.status}`);
  }
  return body as T;
}

function round(n: number, digits = 2): string {
  return Number.isFinite(n) ? n.toFixed(digits) : "—";
}

function printTable(record: BenchmarkRecord): void {
  const headers = ["Model", "Quant", "tok/s", "TTFT (ms)", "Load (ms)", "Out tok", "Total (s)", "Threads", "Ctx", "KV", "Mode", "Draft"];
  const rows = record.results.map((r) => [
    r.name,
    r.quant,
    r.error ? "—" : round(r.tokensPerSecond),
    r.error ? "—" : String(Math.round(r.timeToFirstTokenMs)),
    r.error ? "—" : r.loadMs > 0 ? String(Math.round(r.loadMs)) : "reused",
    r.error ? "—" : String(r.outputTokens),
    r.error ? "—" : round(r.totalMs / 1000, 2),
    r.error ? "—" : String(r.threads),
    r.error ? "—" : String(r.contextSize),
    r.error ? "—" : r.kvCacheType.toUpperCase(),
    r.error ? "—" : r.mode,
    r.error ? "—" : r.speculativeDecoding ? r.draftModelName ?? "on" : "off",
  ]);
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((row) => (row[i] ?? "").length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd();
  console.log(line(headers));
  console.log(widths.map((w) => "-".repeat(w)).join("  "));
  for (let i = 0; i < rows.length; i += 1) console.log(line(rows[i]));
  const failures = record.results.filter((r) => r.error);
  for (const failure of failures) console.log(`  ! ${failure.name}: ${failure.error}`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  let hardware: HardwareInfo | null = null;
  try {
    const hw = await getJson<{ hardware: HardwareInfo }>(`${args.baseUrl}/api/hardware`);
    hardware = hw.hardware;
  } catch {
    // Hardware details are context only; continue if this endpoint is unavailable.
  }

  const installedList = await getJson<{ installed: InstalledModel[] }>(`${args.baseUrl}/api/downloads`);
  const usable = installedList.installed.filter((m) => m.exists !== false);
  if (!usable.length) {
    console.error("No installed models found. Download a model in Light LLM first, then run the benchmark again.");
    process.exitCode = 1;
    return;
  }
  const modelIds = args.models ?? usable.map((m) => m.id);
  for (const id of modelIds) {
    if (!usable.some((m) => m.id === id)) {
      console.error(`Model '${id}' is not installed. Installed models:\n  ${usable.map((m) => m.id).join("\n  ")}`);
      process.exitCode = 1;
      return;
    }
  }

  if (!args.json) {
    console.log("Light LLM benchmark — numbers are measured now on this machine.\n");
    if (hardware) {
      console.log(`Hardware : ${`${hardware.cpu.manufacturer} ${hardware.cpu.brand}`.trim()} · ${hardware.cpu.physicalCores} cores / ${hardware.cpu.threads} threads · ${(hardware.memory.totalBytes / 1024 ** 3).toFixed(1)} GiB RAM · backend ${hardware.backend.label}`);
      console.log(`Platform : ${hardware.os.platform} ${hardware.os.release} (${hardware.os.arch})`);
    }
    console.log(`Prompt   : ${args.prompt}`);
    console.log(`Max tokens: ${args.maxTokens} · temperature 0 · models: ${modelIds.join(", ")}\n`);
    console.log("Running… (models are loaded one after another; this can take a minute on slow CPUs)\n");
  }

  const res = await getJson<{ record: BenchmarkRecord; benchmarks: BenchmarkRecord[] }>(`${args.baseUrl}/api/benchmarks/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ modelIds, prompt: args.prompt.trim(), maxTokens: args.maxTokens }),
  });

  if (args.json) {
    console.log(JSON.stringify(res.record, null, 2));
    return;
  }

  printTable(res.record);
  console.log(`\nSaved to benchmark history · id ${res.record.id} · ${new Date(res.record.createdAt).toISOString()}`);
  for (const r of res.record.results) {
    if (!r.error && r.outputPreview) {
      console.log(`\n[${r.name}] ${r.outputPreview.replace(/\s+/g, " ").trim()}${r.outputPreview.length >= 240 ? "…" : ""}`);
    }
  }
  console.log("\nNotes:");
  console.log("  - TTFT is measured from the generation request to the first streamed token.");
  console.log("  - Load time is the real model load; 'reused' means the model was already loaded with the same plan.");
  console.log("  - tok/s = generated tokens divided by generation time after the first token.");
  if (res.record.results.some((r) => r.error)) process.exitCode = 1;
}

main().catch((err) => {
  const message = (err as Error)?.message || String(err);
  console.error(`Benchmark failed: ${message}`);
  if (message.includes("fetch failed")) console.error("Is the Light LLM server running? Start it with `npm start` and check --base-url.");
  process.exitCode = 1;
});
