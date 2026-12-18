# Optimization techniques in Light LLM

This document explains what Light LLM does to make models fit and run on limited hardware, which parts come from llama.cpp (`node-llama-cpp`), and which techniques are planned or not implemented. No technique here removes the fundamental cost of running a large model: weights must be read, and attention/FFN compute still scales with active parameters and context. The goal is to make the best honest use of the RAM, CPU and storage that exist.

## 1. Hardware detection and planning

`server/hardware.ts` collects:

- OS, architecture, CPU manufacturer/brand, physical cores, logical threads, speed, instruction-set flags (SSE4.2, AVX, AVX2, FMA, AVX-512, NEON) and whether the machine is virtualized.
- Total/available RAM, swap and the optimizer's planning budget.
- GPU info from the OS and from llama.cpp's backend (CUDA, Vulkan, Metal, CPU); llama.cpp remains the authority on whether a GPU backend actually works.
- Model-storage free space, filesystem type (HDD vs SSD/NVMe) and a measured sequential write speed sample, used to estimate read speed and streaming feasibility.

`server/optimizer.ts` turns that into an execution plan per model variant:

| Decision | Rule |
|---|---|
| Planning RAM | `min(0.70 × total, 0.95 × available)`; ×0.62 when total < 3 GB; floored at 0.6 GB; capped at 0.88 × total |
| Runs well | weights + 0.4 GB runtime overhead + Q8 KV cache at planned context ≤ planning RAM |
| Tight fit | fits under 0.92 × total with context down to 2048 and FP16 KV fallback; lazy loading on |
| Streams from disk | planning RAM ≥ 2.4 GB, storage not HDD, weights/planning-RAM ≤ 2.5, estimated ≥ 0.15 tok/s, enough disk |
| Not practical | anything else, or free disk < model size; download and load are refused |
| Context | largest safe power of two within budget, clamped to the model's training context; user override is clamped and reported |
| KV cache | Q8_0 when supported, else FP16; cache size computed from the model's KV bytes per token |
| Threads | auto-selected from physical/logical cores with headroom, capped at usable parallelism |
| Batch size | 512 (RAM), 256 (tight), 128 (streaming) |
| GPU layers | `auto` when llama.cpp reports a usable GPU backend, else `0` (CPU only) |
| Lazy mode | `auto` in RAM mode, forced on in tight/streaming modes |
| Speculative draft | same-family installed draft, eligible by size, only if enabled in Settings (off by default) |

`planningView` credits RAM occupied by Light LLM's own currently loaded model back into the "available" figure when re-planning, so loading a model does not make the planner think memory disappeared and trigger a smaller plan or a reload. Raw hardware scans still report measured values.

Estimates for token speed use CPU class, cores, memory mode and empirical factors from this class of hardware; they are deliberately marked **estimated** in the UI and are not benchmark results. The real numbers come from the benchmark runner.

## 2. Extreme quantization (1-bit to 8-bit GGUF)

Light LLM supports GGUF quantization variants published by model authors, including:

- **1-bit / 1.58-bit / ~2-bit**: Unsloth Dynamic `UD-IQ1_S`, `UD-IQ1_M`, `UD-IQ2_XXS`, `UD-IQ2_M`, `UD-Q2_K_XL`, and standard `Q2_K` where authors provide them.
- **3-bit / 4-bit / 5-bit / 6-bit / 8-bit**: `Q3_K_M`, `Q3_K_XL`, `UD-Q3_K_XL`, `Q4_K_M`, `Q5_K_M`, `Q6_K`, `Q8_0`, etc., as published by the model authors.

The catalog is curated from real Hugging Face repositories; each variant stores the actual file list, total byte size and LFS SHA-256 hashes. The optimizer computes effective bits per weight from real file size and parameter count, and uses that with activation parameters (for MoE models) to estimate memory and speed.

**Limits:** Very low-bit variants reduce size at a real quality cost, and "1.58-bit" is an average bits-per-weight of packed ternary-ish representations — not a lossless magic compression. Some extreme quants of 100B+ models still weigh 130–160 GB, and Light LLM will say so. Speed estimation and compatibility for MoE models account for active parameters, but no custom quantization kernels are written here; execution uses llama.cpp's support for these formats.

## 3. Memory mapping (mmap)

Weights are loaded with `useMmap: true`. The GGUF file stays on disk and pages are mapped into the process address space. Benefits:

- Loading does not require reading and copying the whole model into anonymous RAM first.
- The OS can keep hot pages in the page cache and reclaim cold pages under memory pressure.
- RSS can stay near the working set under tight memory, and start-up is fast.

llama.cpp does the mmap and tensor I/O. For imported models, **reference in place** avoids copying a second copy of the file; the library entry points at the original path (removing the entry leaves the original file untouched).

## 4. Layer streaming / disk-backed inference

When weights are much larger than the RAM budget, the planner selects **Streams from disk** mode. Inference then works through llama.cpp's lazy mmap mode and a reduced batch/context, so weight pages are faulted in from storage as layers are evaluated for each token (demand paging), with the OS page cache acting as a cache between layers.

This is real disk-backed execution, not a custom layer scheduler: llama.cpp evaluates the graph layer by layer and the mmap pages stream in; Light LLM plans for it, sets lazy loading and context limits, blocks HDDs and unrealistic ratios, and labels the mode clearly. Performance depends on storage read speed and cache; tokens arrive much slower than with a RAM-resident model.

**Not implemented:** a custom layer prefetch/scheduler, manual layer unloading after use, or treating disk as an explicit weight arena. Also, streaming mode was not run on the test machine because no model large enough to stream was downloaded and benchmarked; the planner and unit tests cover the decisions.

**Not claimed:** 100B+ models "running on 2 GB RAM". With 2 GB, planning RAM is around 1.2 GB; a 100B model's smallest common variant is far larger than that, so the planner marks it Not practical.

## 5. KV cache optimization and context management

- **Quantized KV cache**: `node-llama-cpp`'s `experimentalKvCacheKeyType` / `experimentalKvCacheValueType` set both key and value caches to `Q8_0` where the backend supports it, roughly halving KV memory versus FP16. The plan records the expected type and the engine reports the actual cache type it got; if there is a mismatch, a note is shown.
- **Flash attention**: requested with `auto` — llama.cpp enables it when the backend supports it.
- **Context budgeting**: context is selected from the memory budget and model KV-per-token, not a fixed default; tight and streaming modes cap it. Users can request a specific context; the plan shows when it was clamped.
- **Automatic context shift**: llama.cpp's context-shift handling is enabled by the session for long conversations; the chat surfaces context usage per message.
- **Live memory reporting**: the engine reports model memory and context/KV memory usage from llama.cpp into the metrics API and dashboard.

**Not implemented:** a custom paged-attention allocator, prompt-cache sharing across conversations beyond the loaded context sequence, or KV cache quantization below Q8_0 (e.g. Q4 KV).

## 6. CPU-first inference and thread optimization

- The default backend is CPU via llama.cpp's prebuilt runtime, which uses runtime CPU dispatch to select kernels for the instruction sets the processor actually supports (SSE/AVX/AVX2/AVX-512/NEON), so older x86 CPUs without AVX2 still run the generic-compatible kernels.
- Thread count is chosen from detected physical/logical cores, capped and with headroom so the UI and OS remain responsive. The test container sees 2 threads of a Ryzen 7 3800X; the plan uses 2 threads.
- Batch sizes are reduced in tight/streaming modes to limit peak activation memory.
- **Not implemented:** hand-written kernels or custom SIMD paths; those come from llama.cpp. There is no separate optimized backend for very old CPUs beyond what llama.cpp's dispatch provides, and no overclocking/precision tricks.

## 7. Hybrid CPU/GPU inference

The hardware scan asks llama.cpp which GPU backend is available. When a working backend exists (CUDA, Vulkan, Metal), the plan sets `gpuLayers: "auto"` so llama.cpp fits as many transformer layers as possible into GPU memory and keeps the rest on CPU; the plan notes this and the UI shows GPU layers on the Performance page. With no usable GPU the plan is CPU-only and says so.

**Unverified here:** the test machine has no GPU, so the GPU offload path is implemented through llama.cpp but was not exercised. Integrated GPU support depends on llama.cpp's backend detection on that hardware; Light LLM does not claim GPU acceleration it cannot detect.

## 8. Speculative decoding

Light LLM can pair a larger target model with a smaller same-family draft model already installed (e.g. Qwen2.5 0.5B drafting for Qwen2.5 1.5B/3B), using `DraftSequenceTokenPredictor` inside `node-llama-cpp`/llama.cpp. Eligibility checks: same family, smaller parameters, draft ≤ 1B and ≤ 40% of target, file present, not in streaming mode. The draft is loaded into its own context and proposes tokens that the target verifies; accepted draft tokens are counted from llama.cpp's `tokenPredictions`.

**Measured result on this machine:** speculative decoding was dramatically **slower** on the 2-core CPU (Qwen2.5 1.5B: 19.61 → 9.04 tok/s; Qwen2.5 3B: 9.72 → 0.49 tok/s), because drafting and verification compete for the same two cores and the draft overhead dominates. It is therefore **off by default**, remains available as an opt-in toggle in Settings, and the UI warns to benchmark it before keeping it on. No hardware with a measured speedup was available in this build, so no speedup is advertised. See [BENCHMARKS.md](BENCHMARKS.md).

## 9. Reliability: load recovery, memory errors, disk limits

- **Automatic recovery from failed loading**: if loading a model with the planned configuration fails, the engine retries once with a safer configuration (smaller context, FP16 KV cache, no draft, CPU-only, lazy loading, smaller batch), and reports `recovered` with a note in the UI. If a draft fails to load, generation continues without it. **Not triggered in this build's tests**, but implemented in `server/engine.ts`.
- **Memory-aware errors**: out-of-memory errors during generation are turned into an actionable message (reduce context, choose a smaller quant, close apps). The planner refuses plans that cannot fit, so the UI does not start doomed loads.
- **Disk safety**: the model-manager and downloader require enough free disk before starting; pause/resume re-check free space; cancel deletes partial files immediately; a small free-space margin is kept.
- **One generation at a time**: the engine serializes generation and returns `429 busy` instead of oversubscribing RAM/CPU; streaming disconnects abort generation.
- **Planning view**: the planner accounts for memory already used by the loaded model, so loading a model does not make the app downgrade its plan or reload.

## 10. Sparse activation and MoE

Mixture-of-experts catalog entries (Qwen3 235B A22B, DeepSeek-R1 671B A37B) record total and active parameters. Memory planning uses **total** weights, while rough speed estimates use **active** parameters and expert-routing behaviour is left to llama.cpp. Light LLM does not implement custom sparse activation or expert placement.

## 11. What is explicitly not implemented

- A native Rust/Tauri desktop shell or installers.
- Custom inference kernels, custom quantizers, or custom attention implementations.
- Manual layer prefetching/unloading separate from llama.cpp's mmap + lazy mode.
- Disk-backed KV cache, prompt cache, or multi-user batching.
- Multimodal (image/audio) inference. The chat/data layer is extensible, but only text models are supported and advertised now.
- GPU paths verified on real GPUs (no GPU in the test machine).
