# Benchmarks — measured, reproducible, no estimates

Everything in this file was measured on the build machine during development. Figures are not copied from other hardware or invented. Expect different results on your machine.

![Light LLM CPU benchmark: tokens per second and time to first token](../shots/benchmark-cpu.png)

The picture is rendered from the real saved benchmark record in [`benchmark-cpu.json`](benchmark-cpu.json). Regenerate it with `python3 scripts/benchmark_graph.py` (requires `matplotlib`).

## Test machine

- **CPU:** AMD Ryzen 7 3800X 8-Core Processor, container limit **2 cores / 2 physical cores / 2 threads**
- **RAM:** 3.8 GiB total (≈ 3.4 GiB available idle, ≈ 2.7 GB planning budget)
- **GPU:** none; backend **CPU** (llama.cpp runtime dispatch)
- **Storage:** SSD, measured write speed ≈ 712 MB/s (probe from the Hardware page)
- **OS:** Linux (Ubuntu 24.04 userland), x64, Node.js 22+
- **Engine:** `node-llama-cpp` 3.22.4 (llama.cpp), Q8_0 KV cache, 4096-token context, 2 threads, mmap, RAM mode, speculative decoding **off**
- **Date:** 2026-12-18

## Method

The benchmark runner uses the same local server and engine as the app:

```bash
npm run benchmark -- --max-tokens 64
```

- Prompt (same for every model): *"Explain in three sentences why memory-mapped model weights help run large models on small machines."*
- Temperature 0, top_p 1, top_k 1, no repeat penalty (fixed system prompt), max 64 new tokens.
- Models run one after another. Each run loads the model if needed; the first token of every run is generated fresh.
- **TTFT** = milliseconds from generation request to first streamed token (includes prompt processing).
- **tok/s** = output tokens divided by generation time after the first token.
- **Load** = measured model load time; the benchmark records load time of the run.
- Results are also stored in the app's benchmark history and can be seen on the **Performance** page.

Raw output from the no-draft run (`npm run benchmark -- --max-tokens 64`, saved record `777761f9-6dc8-424e-b964-85a00c6392a2`):

```
Model                         Quant   tok/s   TTFT (ms)  Load (ms)  Out tok  Total (s)  Threads  Ctx   KV    Mode  Draft
----------------------------  ------  ------  ---------  ---------  -------  ---------  -------  ----  ----  ----  -----
Qwen2.5 0.5B Instruct Q4_K_M  Q4_K_M  39.86   338        1330       50       1.60       2        4096  Q8_0  ram   off
Qwen2.5 1.5B Instruct Q4_K_M  Q4_K_M  19.61   727        2391       62       3.91       2        4096  Q8_0  ram   off
Qwen2.5 3B Instruct Q4_K_M    Q4_K_M  9.72    2796       4762       64       9.34       2        4096  Q8_0  ram   off
SmolLM2 135M Instruct Q4_K_M  Q4_K_M  127.04  133        958        55       0.57       2        4096  Q8_0  ram   off
```

Notes on this run:

- Output lengths differ (50/62/64/55) because models stopped at end-of-sequence or the 64-token limit.
- Qwen2.5 3B (1.80 GB) and the others fit in RAM on this 3.8 GiB machine, so the planner chose RAM mode. Loading 3B took 4.76 s; generation is CPU-bound at ~9.7 tok/s on 2 threads.
- SmolLM2 135M's answer quality is weak (it is included as a speed floor and draft/import test); throughput is high because the model is tiny.
- Earlier individual runs on the same VM showed variance (for example SmolLM2 135M at 81.6–127 tok/s and Qwen2.5 3B at 7.4–9.7 tok/s across runs). Run the command yourself to compare on your machine.

## Speculative decoding: measured, and why it is off by default

With **Settings → Speculative decoding** enabled, the optimizer used installed Qwen2.5 0.5B Instruct Q4_K_M as the draft model for Qwen2.5 1.5B and 3B. Command:

```bash
# after enabling the toggle in Settings
npm run benchmark -- --models "qwen2.5-1.5b:Q4_K_M,qwen2.5-3b:Q4_K_M" --max-tokens 64
```

Same prompt and settings. Saved record `c7450c3d-72ee-439a-a9f4-c3934f4c4ed1`:

| Model | Draft | tok/s | TTFT | Load | Output | Total |
|---|---|---:|---:|---:|---:|---:|
| Qwen2.5 1.5B Q4_K_M | none (off) | 19.61 | 727 ms | 2.39 s | 62 | 3.91 s |
| Qwen2.5 1.5B Q4_K_M | Qwen2.5 0.5B Q4_K_M | 9.04 | 1634 ms | 3.53 s | 57 | 8.01 s |
| Qwen2.5 3B Q4_K_M | none (off) | 9.72 | 2796 ms | 4.76 s | 64 | 9.34 s |
| Qwen2.5 3B Q4_K_M | Qwen2.5 0.5B Q4_K_M | 0.49 | 3774 ms | 6.59 s | 64 | 133.44 s |

On this 2-thread CPU, speculative decoding is **2.2× slower for 1.5B and about 20× slower for 3B**. The draft model works (it loads, proposes and validates tokens; validation counts are recorded in message stats), but drafting and verification share the same two cores and the overhead dominates. Light LLM therefore ships it **off by default** and warns in Settings to benchmark before keeping it on. We did not have hardware where it produced a measured speedup, so no speedup is claimed. Larger-core CPUs or GPU-backed setups may behave differently; measure with `npm run benchmark` in both configurations.

## What is not benchmarked

- **Disk-streaming mode** (models larger than the RAM budget): no such model was downloaded/run on this machine. The planner's thresholds and tests cover the decision, but there is no observed throughput here.
- **GPU / hybrid CPU+GPU**: the test machine has no GPU. GPU layer offload relies on llama.cpp's backend and is unverified.
- **100B+ parameter models** (Qwen3 235B, DeepSeek-R1 671B): refused by the planner on this machine because the smallest variants need ≈ 100–190 GB of storage and far more RAM than available. No inference was attempted.
- **Other quantization levels of the same model**: the catalog offers Q2–Q8 variants, but only Q4_K_M variants were installed and measured here due to disk limits (3.8 GB free after downloads). To compare quantizations on your machine, install two variants and select both in the Performance page benchmark runner.
- **Other prompts / longer contexts**: results depend on prompt length and generation length. The runner's `--prompt` and `--max-tokens` options let you reproduce a different workload.

## Reproduce on your machine

1. Start Light LLM: `npm run build && npm start`.
2. Install one or more models in the Models page.
3. Run:

```bash
npm run benchmark
npm run benchmark -- --models qwen2.5-1.5b:Q4_K_M,qwen2.5-3b:Q4_K_M --max-tokens 64 --prompt "Your prompt"
npm run benchmark -- --json   # raw saved record
```

The script prints the detected hardware alongside the results so the numbers carry their context. Every run is saved to the in-app benchmark history.

## Regenerate the benchmark graph

The committed picture uses saved record `777761f9-6dc8-424e-b964-85a00c6392a2` from the no-draft run above, stored with its hardware details in [`benchmark-cpu.json`](benchmark-cpu.json).

```bash
python3 -m pip install matplotlib   # if it is not installed
python3 scripts/benchmark_graph.py  # writes shots/benchmark-cpu.png
```

To chart a new run on your machine, save its record (for example `npm run benchmark -- --json > my-run.json`) and adapt the small wrapper in `benchmark-cpu.json`, then run `python3 scripts/benchmark_graph.py my-run.json shots/my-benchmark.png`.
