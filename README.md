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

Requirements: **Node.js 24 LTS** recommended (the app uses the built-in `node:sqlite` module without flags) and npm. Linux, macOS and Windows are supported by the stack; this build was developed and tested on Linux x64. On an Ubuntu server you can skip this and use the [one-command installer](#install-on-an-ubuntu-vps--server) below.

```bash
npm install
npm run build
npm start
# open http://localhost:3000
```

`npm start` serves the built UI and the API on port 3000 (or `LIGHTLLM_PORT` / `PORT`). Data (SQLite DB, models and partial downloads) is stored in `./data` by default; override with `LIGHTLLM_DATA_DIR`. Model storage can also be changed in Settings or pinned with `LIGHTLLM_MODELS_DIR`. The server listens on all interfaces (`0.0.0.0`) by default; set `LIGHTLLM_HOST=127.0.0.1` to accept local connections only (for example behind a reverse proxy).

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

### Install on an Ubuntu VPS / server

The installer supports **Ubuntu 22.04, 24.04 and 26.04** on x86_64 and arm64. On a fresh server as root (or with sudo):

```bash
curl -fsSL https://raw.githubusercontent.com/itriedcoding/LightLLM/main/install.sh | sudo bash
```

Or from a clone:

```bash
git clone https://github.com/itriedcoding/LightLLM.git
cd LightLLM
sudo bash install.sh
```

What the installer does:

1. Checks Ubuntu version, CPU architecture and port.
2. Installs missing base tools (`git`, `curl`, `tar`, `xz-utils`, `ca-certificates`) with `apt` when needed.
3. Uses an existing working Node.js, or downloads official **Node.js 24 LTS** (SHA-256 verified from nodejs.org) into `/opt/lightllm/.node`. No NodeSource repository or system Node upgrade is needed.
4. Copies the project, runs `npm ci` and `npm run build`.
5. Creates the system user `lightllm`, installs a systemd service named `lightllm`, and starts it.
   - Install directory: `/opt/lightllm`
   - Data directory: `/var/lib/lightllm` (database, chats, downloaded models)
   - Port: `3000`
   - Bind address: `127.0.0.1` (the service is only reachable on the server itself, for a reverse proxy)
6. Waits until the health endpoint answers.

Options (use `bash -s -- <options>` when piping the script):

```bash
# Use another port and put models on a larger disk
curl -fsSL https://raw.githubusercontent.com/itriedcoding/LightLLM/main/install.sh | sudo bash -s -- --port 8080 --data-dir /mnt/models/lightllm

# User install without root or systemd (for containers, or when you have no sudo):
# installs to ~/lightllm, keeps data in ~/lightllm-data, starts a background process
bash install.sh --no-service --port 3000
```

| Option | Meaning |
|---|---|
| `--port <port>` | Port for the web UI and API (default `3000`) |
| `--host <address>` | Bind address (default `127.0.0.1` for the systemd service, `0.0.0.0` for `--no-service`; env `LIGHTLLM_HOST`). Use `127.0.0.1` behind a reverse proxy; use `0.0.0.0` only for direct access on a trusted network |
| `--dir <path>` | Install directory (default `/opt/lightllm`; `~/lightllm` for non-root `--no-service`) |
| `--data-dir <path>` | Data directory for database and models (default `/var/lib/lightllm`; `~/lightllm-data` for non-root `--no-service`) |
| `--branch <name>` | Git branch to install (default `main`) |
| `--repo <url>` | Git repository to clone |
| `--no-service` | Run as a background process instead of a systemd service |
| `--allow-unsupported` | Try on other Ubuntu versions or Linux distributions |
| `-h`, `--help` | Show all options |

With the default systemd install, Light LLM listens only on `127.0.0.1:3000`. For a quick check from your own computer, open an SSH tunnel (`ssh -L 3000:127.0.0.1:3000 user@your-server`) and visit `http://127.0.0.1:3000/`. For public access, follow [Run Light LLM safely on a public server](#run-light-llm-safely-on-a-public-server) below. For direct access on a trusted LAN only, re-run the installer with `--host 0.0.0.0` and allow the port in the firewall (`sudo ufw allow 3000/tcp`). **Never open port 3000 on a public server.**

Service management on a systemd server:

```bash
sudo systemctl status lightllm
sudo systemctl restart lightllm
sudo journalctl -u lightllm -f
# update or repair: run the same install command again (data and models are kept)
```

With `--no-service`, the PID and log files are in the data directory (`lightllm.pid`, `lightllm.log`).

Remove the systemd service (keep or delete `/var/lib/lightllm` yourself):

```bash
sudo systemctl disable --now lightllm
sudo rm /etc/systemd/system/lightllm.service
sudo systemctl daemon-reload
sudo rm -rf /opt/lightllm
sudo userdel lightllm   # optional
```

Notes:

- The script can be piped from GitHub because it clones the repository when it is not already inside a checkout. To install from a local folder (for example a modified fork), run `sudo bash install.sh` from the project folder.
- `npm ci` needs network access (npm registry) and node-llama-cpp downloads prebuilt llama.cpp binaries for Linux x64/arm64.
- The systemd service binds to `127.0.0.1` by default. `--no-service` and `npm start` bind to `0.0.0.0` unless you pass `--host` or set `LIGHTLLM_HOST`. The web UI has no built-in login; on a public server, keep the loopback bind, put an HTTPS reverse proxy with a login in front (see the next section), and enable **Require API key** in Settings → Local API.

### Run Light LLM safely on a public server

Light LLM has no built-in login for the web UI, and its `/api/*` management endpoints do not use the API key. On a public server, do not open port 3000 to the internet. Put an HTTPS reverse proxy in front, protect the UI, and keep the app port closed in the firewall.

**1. DNS and firewall.** Point a DNS record such as `llm.example.com` to the server IP. Allow only SSH, HTTP and HTTPS, and close everything else in your VPS provider's firewall or security group too:

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status verbose
```

The systemd installer binds Light LLM to `127.0.0.1` by default, so port 3000 is not reachable on the public interface. Re-run the installer to update an older service that still listens on `0.0.0.0`. Do not run `ufw allow 3000/tcp`: the proxy talks to Light LLM on `127.0.0.1:3000` inside the server. Port 80 is used for the certificate setup and redirects.

**2. Reverse proxy with HTTPS.** Choose Caddy or nginx.

Caddy (automatic HTTPS):

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
caddy hash-password   # enter a password for the UI, copy the hash it prints
```

Put this in `/etc/caddy/Caddyfile` (replace the domain and the hash):

```
llm.example.com {
    @ui not path /v1/*
    basic_auth @ui {
        admin $2a$14$REPLACE_WITH_THE_HASH_FROM_CADDY
    }
    reverse_proxy 127.0.0.1:3000
}
```

```bash
sudo systemctl reload caddy
```

The UI and `/api/*` then ask for the `admin` password. `/v1/*` skips that password and uses the Light LLM API key instead, so API clients send only `Authorization: Bearer <key>`.

nginx + Certbot:

```bash
sudo apt update && sudo apt install -y nginx certbot python3-certbot-nginx apache2-utils
sudo htpasswd -c /etc/nginx/.htpasswd admin   # enter a password for the UI
```

`/etc/nginx/sites-available/lightllm` (replace the domain):

```nginx
server {
    listen 80;
    server_name llm.example.com;

    location /v1/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }

    location / {
        auth_basic "Light LLM";
        auth_basic_user_file /etc/nginx/.htpasswd;
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/lightllm /etc/nginx/sites-enabled/lightllm
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d llm.example.com
```

`proxy_buffering off` keeps streamed answers flowing token by token. Certbot adds the certificate and the HTTPS redirect.

**3. Turn on the API key.** Open `https://llm.example.com`, go to **Settings → Local API**, enable **Require API key**, and copy the key. Clients send it on every `/v1/*` request:

```bash
curl https://llm.example.com/v1/models -H "Authorization: Bearer ll_..."
```

`x-api-key: ll_...` also works. A missing or wrong key gets HTTP `401`. Regenerating the key invalidates the old one. Use HTTPS only: do not send the key over plain HTTP.

**4. Back up chats, settings and models.** Everything is in the data directory (`/var/lib/lightllm` for the systemd install, `~/lightllm-data` for `--no-service`). `lightllm.db` holds conversations, settings, the API key, installed-model records and benchmarks; `models/` holds downloaded GGUF files. Stop the service first so the database copy is clean:

```bash
# Full backup: database + models (can be large)
sudo systemctl stop lightllm
sudo tar -C /var/lib -czf /root/lightllm-$(date +%F).tar.gz lightllm
sudo systemctl start lightllm

# Database only (small: chats, settings, API key; models must be re-downloaded or copied separately)
sudo systemctl stop lightllm
sudo cp -a /var/lib/lightllm/lightllm.db /root/lightllm-$(date +%F).db
sudo systemctl start lightllm
```

Copy the backup off the server (`scp` or `rsync`), keep more than one copy, and protect it: the database contains your API key. To restore, stop the service, unpack or copy the files back into the data directory, run `sudo chown -R lightllm: /var/lib/lightllm`, and start the service. Imported models that are referenced in place are not in the data directory; back up those files where they live.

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
- `install.sh` on Ubuntu 24.04 x64 (container, no systemd): fresh install that downloaded and checked Node.js v24.24.0, ran `npm ci` and the build, started the background process and passed the health check; imported and ran Qwen2.5 0.5B through the installed server; re-run update that stopped the old process and kept data; install from a separate script copy that cloned the GitHub repository; `--no-service --host 127.0.0.1` bound the server to loopback only.
- `LIGHTLLM_HOST=127.0.0.1`: the server bound only to `127.0.0.1` (checked with `ss`), answered on `127.0.0.1`, and `/api/settings` reported `bindHost: "127.0.0.1"`.

**Not tested or not available here:**

- The systemd part of `install.sh`, and installs on Ubuntu 22.04, 26.04 or arm64. The build environment is Ubuntu 24.04 x64 without systemd, so only the `--no-service` background path was run end to end. The script also handles the systemd service (unit file, `lightllm` user, enable and restart) and other supported Ubuntu versions/architectures, but those paths were not executed here.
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
