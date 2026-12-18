# Light LLM

**Run useful local AI models on the hardware you already own — and see honestly what fits.**

Light LLM is a local inference app for low-resource computers: old laptops, 2–8 GB RAM machines, CPUs without a dedicated GPU, and anything better. It detects the hardware, recommends a model that can really run on it, plans the execution configuration, downloads GGUF models from Hugging Face with checksum verification, runs them through llama.cpp, streams answers in a clean chat UI, measures real performance, and exposes an OpenAI-compatible local API.

> **Status and scope (read this first).** Light LLM is a working local web application: a Node.js/TypeScript server, a React web UI, `node-llama-cpp` (llama.cpp) as the inference engine, and SQLite (`node:sqlite`) for local data. **It is not a Rust/Tauri native desktop app, and this repository does not produce installers.** Rust was the preferred desktop stack, but no Rust toolchain was available in the build environment; the Node + llama.cpp + browser-UI stack is the working implementation. A native shell could wrap the same server later.

![Chat with a local model](shots/d01-chat-reply.png)

## What Light LLM actually does

- **Hardware detection** — CPU model, cores/threads, instruction-set flags, total/available RAM, disk free space and measured write speed, and GPU/backend info from llama.cpp. No invented "supported GPU" claims.
- **Automatic optimizer** — builds a per-model plan: RAM budget, fit level, context size, KV cache type, batch size, thread count, mmap/lazy-loading mode, optional GPU offload, and optional speculative decoding.
- **Honest compatibility badges** — every model variant is marked **Runs well**, **Tight fit**, **Streams from disk**, or **Not practical**. "Not practical" variants cannot be downloaded or loaded on that machine, and the reason is shown.
- **Model manager** — browse a curated catalog of 15 open models with real Hugging Face sources and LFS SHA-256 hashes, download with progress, pause/resume/cancel, import local GGUF files (reference in place or copy into the library), delete entries and their cached files, and inspect RAM/disk requirements before downloading.
- **Chat** — streaming responses, multiple conversations, Markdown with code highlighting, copy, regenerate, stop, per-chat system prompt and sampling controls, model switching, token statistics, and a live loading/generation status.
- **Performance dashboard** — real RAM/CPU/GPU/disk metrics, engine state, loading progress, tokens/s, TTFT, context use, KV cache size, backend, quantization and active optimizations. Includes a benchmark runner that stores measured runs locally.
- **Local API** — OpenAI-compatible `/v1/models`, `/v1/models/:id`, `/v1/chat/completions` (streaming and non-streaming), and `/v1/embeddings`; optional bearer-key auth; configurable port; docs built into the API page.

## What Light LLM does not claim

- **A 100B+ parameter model does not run on 2 GB of RAM.** No compression removes the need to read weights. The planner only allows large models when enough RAM exists for a tight fit, or when enough RAM/disk and storage speed exist to stream weights from storage — and it marks the rest **Not practical**. On the 3.8 GB test machine in this repository, Qwen3 235B and DeepSeek-R1 671B are refused with "Not practical", and the recommended model is Qwen2.5 3B Instruct (Q4_K_M, 1.80 GB).
- **No fake benchmarks.** Every number in [docs/BENCHMARKS.md](docs/BENCHMARKS.md) was measured on the test machine during this build. Estimated speeds shown before download are rough planning estimates and are labelled as estimates.
- **No placeholder downloads.** Downloads use real Hugging Face URLs, resume with HTTP Range, and are verified with SHA-256 before installation. Tests in this build downloaded Qwen2.5 3B, 1.5B, 0.5B and SmolLM2 135M from Hugging Face.
- **Not every path is tested on every platform.** See [Tested vs. untested](#tested-vs-untested).

## Screenshots

| | |
|---|---|
| ![First-launch setup](shots/02-onboarding-model.png) First launch: detected hardware and recommendation | ![Models](shots/d02-models-installed.png) Installed models, import and delete |
| ![Unsupported model](shots/d02-models-unsupported.png) Unsupported variants are refused with reasons | ![Hardware](shots/d03-hardware.png) Hardware report and execution plan |
| ![Benchmarks](shots/d04-performance-history.png) Benchmark history with measured results | ![Settings](shots/d06-settings-top.png) Settings |

More screenshots are in [`shots/`](shots).

## Quick start

Requirements: **Node.js 22.5 or newer** (uses the built-in `node:sqlite`) and npm. Linux, macOS and Windows are supported by the stack; this build was developed and tested on Linux x64.

```bash
npm install
npm run build
npm start
# open http://localhost:3000
```

`npm start` serves the built UI and the API on port 3000 (or `LIGHTLLM_PORT` / `PORT`). Data (SQLite DB, models and partial downloads) is stored in `./data` by default; override with `LIGHTLLM_DATA_DIR`. Model storage can also be changed in Settings or pinned with `LIGHTLLM_MODELS_DIR`.

Development mode (server with reload + Vite dev server):

```bash
npm run dev
```

Other scripts:

| Command | Purpose |
|---|---|
| `npm run typecheck` | TypeScript checks for the web app and server |
| `npm test` | Optimizer/catalog unit tests (`node --test`) |
| `npm run benchmark` | Reproducible benchmark against the running server |
| `npm run build` | Build web UI (`dist/client`) and server bundle (`dist/server/index.js`) |

> `node-llama-cpp` ships prebuilt llama.cpp binaries and may download the matching release for your platform on first install/use, so the first install needs network access.

## First launch

1. Light LLM scans the machine: CPU, flags, RAM, GPU backend, disk free space and storage write speed.
2. It recommends the best model variant that fits, with RAM/disk requirements, fit level, planned context, thread count and an estimated speed range. Alternatives are listed.
3. One click downloads the model from Hugging Face, verifies its SHA-256, and loads it with the optimizer's plan.
4. The chat opens. You can rerun setup later from **Settings → Run setup again**.

The first-launch flow was exercised end to end on real hardware in this build: detection → recommendation (Qwen2.5 3B Q4_K_M) → download → checksum → auto-load → first chat message.

## How the optimizer plans a model

For a machine with total RAM `T`, available RAM `A`, free disk `D` and a model variant of size `S`:

- **Planning RAM** = `min(0.70 × T, 0.95 × A)`. Below 3 GB total RAM the factor drops to `0.62`; the result is floored at 0.6 GB and capped at `0.88 × T`.
- **Runs well**: weights + runtime overhead (0.4 GB) + Q8_0 KV cache for the chosen context fit inside planning RAM. Weights remain memory-mapped; the OS can still reclaim cold pages.
- **Tight fit**: doesn't fit comfortably, but fits under `0.92 × T` with context capped (down to 2048 tokens) or an FP16 KV cache when Q8 is not available. Uses lazy tensor loading and a capped context.
- **Streams from disk**: weights exceed RAM, but planning RAM is at least 2.4 GB, storage is not an HDD, the weights-to-budget ratio is at most 2.5, estimated speed is at least 0.15 tok/s, and disk has room. Weights stay on disk and are demand-paged through mmap.
- **Not practical**: anything else, or when free disk is smaller than the download. These variants cannot be downloaded or loaded.

At runtime the optimizer also decides:

- **Threads**: detected cores/threads with headroom, never more than the available CPU parallelism.
- **Context**: the largest safe power-of-two context that fits the memory budget, clamped to the model's training context. User overrides are clamped and the plan says when they were reduced.
- **KV cache**: Q8_0 when the backend supports it (about half of FP16), else FP16. Flash attention is requested with `auto`.
- **GPU offload**: `auto` lets llama.cpp place as many layers as fit in GPU memory when a working GPU backend is detected; otherwise CPU only.
- **Mmap / lazy loading**: always memory-mapped; lazy tensor loading for tight and streaming modes.
- **Speculative decoding**: same-family installed draft model, only when explicitly enabled in Settings. Off by default because it measured **slower** on the 2-core test CPU (see the benchmark doc).

More detail: [docs/OPTIMIZATION.md](docs/OPTIMIZATION.md).

## Reproducible benchmark (measured on the test machine)

![Light LLM CPU benchmark: tokens per second and time to first token](shots/benchmark-cpu.png)

Test machine: container with AMD Ryzen 7 3800X (2 cores / 2 threads available), 3.8 GiB RAM, no GPU, SSD. Prompt: "Explain in three sentences why memory-mapped model weights help run large models on small machines." Max 64 new tokens, temperature 0. Command: `npm run benchmark -- --max-tokens 64`.

| Model | Quant | tok/s | TTFT | Load | Output tokens | Total |
|---|---|---:|---:|---:|---:|---:|
| Qwen2.5 0.5B Instruct | Q4_K_M | 39.86 | 338 ms | 1.33 s | 50 | 1.60 s |
| Qwen2.5 1.5B Instruct | Q4_K_M | 19.61 | 727 ms | 2.39 s | 62 | 3.91 s |
| Qwen2.5 3B Instruct | Q4_K_M | 9.72 | 2796 ms | 4.76 s | 64 | 9.34 s |
| SmolLM2 135M Instruct | Q4_K_M | 127.04 | 133 ms | 0.96 s | 55 | 0.57 s |

All plans used 4096 context, Q8_0 KV cache, RAM mode and 2 threads. Numbers vary with host load. Speculative decoding with Qwen2.5 0.5B as draft was slower in this environment (1.5B: 9.04 vs 19.61 tok/s; 3B: 0.49 vs 9.72 tok/s), so it is off by default. Full output, method and caveats: [docs/BENCHMARKS.md](docs/BENCHMARKS.md). The chart is generated from the saved run in [`docs/benchmark-cpu.json`](docs/benchmark-cpu.json) with `python3 scripts/benchmark_graph.py` (needs `matplotlib`).

## Tested vs. untested

**Observed working in this build (Linux x64, 2 cores, 3.8 GiB RAM, CPU only):**

- First launch, hardware detection, recommendation and auto-optimize; reopening setup from Settings and **Skip setup**.
- Real Hugging Face downloads with SHA-256 verification; pause, resume (from 20 MB) and cancel; import GGUF by reference; load and delete an imported model without touching the original file.
- Chat streaming over SSE, stop (partial answer saved with an abort stop reason and "Stopped early"), regenerate, conversation persistence and deletion, model switching from the chat selector (loads on send), per-chat and global settings, Markdown rendering with syntax-highlighted code blocks and a code Copy button (clipboard contents not verified by automation).
- Loading plans after a model is already loaded no longer shrink or force a reload (planning credits back the loaded model's memory).
- Unsupported models refused in the UI with reasons (DeepSeek-R1 671B, Qwen3 235B on this machine).
- Benchmark runner from both the UI and `npm run benchmark`, with real results saved to history.
- OpenAI-compatible endpoints with curl: models list, chat completions, streaming SSE, embeddings (576-dim for SmolLM2, 1536-dim for Qwen2.5 1.5B; unit-length vectors with norm 1), and API-key auth (401 without/with wrong key, 200 with the key).
- API-key regenerate (endpoint) and settings save / dirty-state handling in the UI.

**Not tested or not available here:**

- Native desktop app / installers / Rust / Tauri — **not built**.
- GPU offload, CUDA/Vulkan/Metal, integrated GPUs — no GPU exists in the test machine, so this path is implemented through llama.cpp options but **unverified**.
- Disk-streaming mode on real hardware — the planner and tests cover it, but no model large enough to stream was downloaded and run here.
- Automatic load-recovery retry path — implemented, not triggered in testing.
- 100B+ model inference — refused on this machine as not practical; not run.
- Real speculative-decoding speedups — the draft path works (draft model loaded, tokens validated) but measured slower on this 2-core CPU; no hardware with a measured win was available.
- Windows and macOS; deleting a *catalog* model via the UI (deleting an imported model was tested; both use the same endpoint); clearing all conversations via the UI; continuing through a re-run of setup past step 1 (only opening and Skip were tested there; the full forward flow was tested on first launch); the Back button in setup; clipboard copy contents (buttons are present and clickable, but the automated browser could not read the clipboard); the Models-page download buttons (start/pause/resume/cancel were verified through the same API endpoints the buttons call, and download progress was seen in first-launch setup, but the Models-page controls were not clicked through).
- Importing with "copy into library" enabled (import was tested by reference only).
- Benchmarking more than one quantization of the same model (no disk room for a second large variant was available; the runner accepts any installed selection).

If you need a capability from the second list for your use case, treat it as unverified until you test it on your hardware.

## Architecture

```
server/            Node/TypeScript API server
  index.ts         REST + SSE + OpenAI-compatible routes, static UI serving
  engine.ts        llama.cpp lifecycle, chat generation, embeddings, load recovery, streaming helpers
  optimizer.ts     RAM budget, compatibility levels, planning, threads, context, draft selection
  hardware.ts      CPU/RAM/disk/GPU detection and storage probe
  catalog.ts       Curated models/variants (Hugging Face sources, SHA-256, quant metadata)
  downloads.ts     Resumable downloads, progress, pause/resume/cancel, checksum, install
  inspect.ts       GGUF header/tensor inspection for imported models
  db.ts            SQLite persistence (settings, models, conversations, benchmarks)
  settings.ts      Settings validation and persistence
  config.ts        Data/model/port configuration
shared/types.ts    Types and formatters shared by server and UI
src/               React UI (Vite)
  pages/           Chat, Models, Hardware, Performance, API, Settings
  components/      Onboarding, Sidebar, Markdown, UI primitives
scripts/benchmark.ts  Reproducible benchmark CLI
test/              Optimizer and catalog tests
data/              Runtime data: lightllm.db, models (git-ignored)
```

The inference engine is modular behind `LlamaEngine`; quantized GGUF execution, KV cache handling, mmap, GPU layer placement and GPU backends come from llama.cpp via `node-llama-cpp`. Light LLM adds hardware detection, compatibility planning, download/verification, recovery, UI and API around it. See [docs/OPTIMIZATION.md](docs/OPTIMIZATION.md) for what is provided by llama.cpp and what Light LLM decides.

## API

The built-in **API** page has quickstart snippets and every endpoint. Highlights:

```bash
curl http://localhost:3000/v1/models

curl http://localhost:3000/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "qwen2.5-3b:Q4_K_M",
    "messages": [{"role": "user", "content": "What is the capital of France?"}],
    "max_tokens": 64
  }'

# Streaming
curl -N http://localhost:3000/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"smollm2-135m:Q4_K_M","messages":[{"role":"user","content":"Count to five."}],"stream":true}'

# Embeddings
curl http://localhost:3000/v1/embeddings \
  -H "Content-Type: application/json" \
  -d '{"model":"smollm2-135m:Q4_K_M","input":["hello world"]}'
```

Authentication is off by default. Turn on **Require API key** in Settings, then send `Authorization: Bearer <key>` (or `x-api-key`). One generation runs at a time; concurrent generation or embedding requests get `429` with code `busy`. Errors use the OpenAI error envelope. Full reference: [docs/API.md](docs/API.md).

## Data, privacy and safety

- Everything runs locally. Prompts, model files, chats and benchmark records stay in `./data` (or your chosen folder). No telemetry.
- Network access is used only for downloading models from Hugging Face (and optional Hugging Face token for gated/private repos) and fetching llama.cpp binaries through `node-llama-cpp`.
- Models are never advertised as runnable unless the planner's memory, disk and storage checks pass; unsupported plans are rejected server-side, not just hidden in the UI.
- Disk free space is checked before and during downloads; partial files are removed on cancel.

## License

MIT — see [LICENSE](LICENSE).
