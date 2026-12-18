#!/usr/bin/env python3
"""Render the measured CPU benchmark picture for the repository.

Reads docs/benchmark-cpu.json (real benchmark record saved by Light LLM) and
writes shots/benchmark-cpu.png. Every bar uses a measured value from the JSON
file; nothing is estimated.

Requires: matplotlib (python3 -m pip install matplotlib)
Usage: python3 scripts/benchmark_graph.py [input.json] [output.png]
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import FuncFormatter

ROOT = Path(__file__).resolve().parent.parent
INPUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "docs" / "benchmark-cpu.json"
OUTPUT = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "shots" / "benchmark-cpu.png"

BLACK = "#111111"
GRAY = "#6b6b6b"
LIGHT = "#e6e6e6"
BAR_DARK = "#111111"
BAR_MID = "#8c8c8c"


def short_name(name: str) -> str:
    name = re.sub(r"\s+Instruct.*$", "", name)
    name = re.sub(r"\s+Q\d.*$", "", name)
    return name.strip()


def style_axis(ax) -> None:
    ax.set_facecolor("white")
    for side in ("top", "right", "left"):
        ax.spines[side].set_visible(False)
    ax.spines["bottom"].set_color(LIGHT)
    ax.spines["bottom"].set_linewidth(1.0)
    ax.tick_params(axis="both", colors=GRAY, labelsize=10, length=0, pad=8)
    ax.grid(axis="x", color=LIGHT, linewidth=0.9, zorder=0)
    ax.set_axisbelow(True)


def main() -> None:
    data = json.loads(INPUT.read_text(encoding="utf-8"))
    record = data["record"]
    hw = data["hardware"]
    st = data["settings"]

    results = [r for r in record["results"] if not r.get("error")]
    # Sort by throughput, fastest at the top after inverting the y axis.
    results.sort(key=lambda r: r["tokensPerSecond"])
    labels = [short_name(r["name"]) for r in results]
    speeds = [r["tokensPerSecond"] for r in results]
    ttfts = [r["timeToFirstTokenMs"] for r in results]
    outputs = [r["outputTokens"] for r in results]
    y = list(range(len(results)))

    plt.rcParams.update({
        "font.family": "DejaVu Sans",
        "axes.unicode_minus": False,
    })
    fig = plt.figure(figsize=(9.0, 5.0), dpi=200, facecolor="white")
    gs = fig.add_gridspec(1, 2, width_ratios=[1.55, 1.0], left=0.175, right=0.965, top=0.715, bottom=0.215, wspace=0.36)
    ax_speed = fig.add_subplot(gs[0, 0])
    ax_ttft = fig.add_subplot(gs[0, 1], sharey=ax_speed)

    # ---------- throughput ----------
    style_axis(ax_speed)
    max_speed = max(speeds)
    ax_speed.set_xlim(0, max_speed * 1.32)
    ax_speed.set_xticks([0, 40, 80, 120])
    ax_speed.set_xticklabels(["0", "40", "80", "120"])
    bars = ax_speed.barh(y, speeds, height=0.52, color=BAR_DARK, zorder=3)
    for bar, value in zip(bars, speeds):
        ax_speed.text(bar.get_width() + max_speed * 0.025, bar.get_y() + bar.get_height() / 2,
                      f"{value:.2f} tok/s", va="center", ha="left", fontsize=10.5, color=BLACK, fontweight="bold")
    ax_speed.set_yticks(y)
    ax_speed.set_yticklabels(labels, fontsize=11, color=BLACK)
    ax_speed.set_title("TOKENS PER SECOND", loc="left", fontsize=9.5, fontweight="bold", color=GRAY, pad=12)

    # ---------- time to first token ----------
    style_axis(ax_ttft)
    max_ttft = max(ttfts)
    ax_ttft.set_xlim(0, max_ttft * 1.38)
    ax_ttft.set_xticks([0, 1000, 2000, 3000])
    ax_ttft.set_xticklabels(["0", "1000", "2000", "3000"])
    ax_ttft.xaxis.set_major_formatter(FuncFormatter(lambda v, _pos: f"{int(v):,}"))
    bars2 = ax_ttft.barh(y, ttfts, height=0.52, color=BAR_MID, zorder=3)
    for bar, value in zip(bars2, ttfts):
        ax_ttft.text(bar.get_width() + max_ttft * 0.03, bar.get_y() + bar.get_height() / 2,
                     f"{int(round(value)):,} ms", va="center", ha="left", fontsize=10.5, color=BLACK, fontweight="bold")
    ax_ttft.tick_params(axis="y", labelleft=False)
    ax_ttft.set_title("TIME TO FIRST TOKEN", loc="left", fontsize=9.5, fontweight="bold", color=GRAY, pad=12)

    # ---------- header ----------
    fig.text(0.045, 0.935, "Light LLM · CPU benchmark", fontsize=19, fontweight="bold", color=BLACK, va="top")
    subtitle = (
        f"{hw['cpu']} · {hw['cores']} cores / {hw['threads']} threads available · {hw['ramGiB']} GiB RAM · no GPU · llama.cpp CPU backend"
    )
    fig.text(0.045, 0.878, subtitle, fontsize=9.6, color=GRAY, va="top")

    # ---------- footer ----------
    foot1 = (
        f"{st['quant']} · {st['contextSize']:,} context · {st['kvCache']} KV cache · {st['threads']} threads · "
        f"{st['mode']} mode · temperature {st['temperature']} · up to {st['maxTokens']} new tokens · speculative decoding {'on' if st['speculativeDecoding'] else 'off'}"
    )
    foot2 = (
        f"Real measurements from the test machine (output length {min(outputs)}–{max(outputs)} tokens; tok/s excludes the first token). "
        f"Source: docs/benchmark-cpu.json"
    )
    fig.text(0.045, 0.125, foot1, fontsize=8.6, color=GRAY, va="top")
    fig.text(0.045, 0.083, foot2, fontsize=8.6, color=GRAY, va="top")

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(OUTPUT, dpi=200, facecolor="white")
    plt.close(fig)
    print(f"Wrote {OUTPUT.relative_to(ROOT) if OUTPUT.is_relative_to(ROOT) else OUTPUT}")


if __name__ == "__main__":
    main()
