"""Export benchmark figures from evaluation rows and dataset audit artifacts."""

import argparse
from collections import Counter, defaultdict
from functools import partial
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.ticker import PercentFormatter

from app_gradio import CONDITIONS, MODELS, PILLAR_LABELS, prediction_rows

ROOT = Path(__file__).resolve().parent
TIERS = range(1, 6)
COLORS = ["#3077ab", "#c46a10", "#208171", "#9d5483", "#6758a0", "#726b60"]
MARKERS = ["o", "s", "^", "D", "X", "v"]
LINESTYLES = ["-", "--", ":", "-."]
PILLAR_SHORT = {1: "Exo-to-ego", 2: "Stack stability", 3: "Grasp affordance", 4: "Rollout failures"}


class PlotUnavailable(Exception):
    """A known limitation of the input data, recorded in the figure manifest."""


def style_axes(ax):
    ax.spines[["top", "right"]].set_visible(False)
    ax.set_axisbelow(True)
    ax.grid(axis="y", color="#dedede", linewidth=0.7)


def unique_rows(rows):
    keys = [(row["model"], row["condition"], row["task_id"]) for row in rows]
    if len(set(keys)) != len(keys):
        raise ValueError("Duplicate model/condition/task rows in predictions")
    return rows


def accuracy(values):
    return sum(row["correct"] for row in values) / len(values)


def tier_accuracy(rows):
    if not rows:
        raise PlotUnavailable("No evaluation predictions were recorded.")
    groups = defaultdict(list)
    display_rows = [row for row in rows if row["model"] != "uniform_chance_seed42" or row["condition"] == "A"]
    if not display_rows:
        raise PlotUnavailable("No plot-eligible rows for the available evaluation conditions.")
    for row in display_rows:
        groups[row["pillar_id"], row["difficulty_level"], row["model"], row["condition"]].append(row)
    methods = sorted({(row["model"], row["condition"]) for row in display_rows})
    all_cell_sizes = {len(group) for group in groups.values()}
    sample_note = (f"n={min(all_cell_sizes)} per plotted cell" if len(all_cell_sizes) == 1
                   else f"n={min(all_cell_sizes)}–{max(all_cell_sizes)} per plotted cell")
    fig = plt.figure(figsize=(9, 6.7 + max(0, (len(methods) - 1) // 3 - 1) * 0.32), layout="constrained")
    grid = fig.add_gridspec(3, 2, height_ratios=(1, 1, 0.32 + 0.12 * ((len(methods) - 1) // 3)))
    axes = [fig.add_subplot(grid[row, col]) for row in range(2) for col in range(2)]
    handles = []
    for index, (pillar, ax) in enumerate(zip(PILLAR_LABELS, axes)):
        for number, (model, condition) in enumerate(methods):
            cells = [groups.get((pillar, tier, model, condition)) for tier in TIERS]
            values = [accuracy(cell) if cell else np.nan for cell in cells]
            symbol = MARKERS[number % len(MARKERS)]
            name = MODELS.get(model, model)
            label = f"{name} (input-independent)" if model == "uniform_chance_seed42" else (
                f"{name} · {CONDITIONS.get(condition, condition)}"
            )
            line, = ax.plot(list(TIERS), values, marker=symbol, markersize=4.5, linewidth=1.4,
                            linestyle=LINESTYLES[number % len(LINESTYLES)], color=COLORS[number % len(COLORS)],
                            label=label)
            if index == 0:
                handles.append(line)
        ax.set(title=f"{pillar}. {PILLAR_SHORT[pillar]}", ylim=(0, 1.03), xticks=list(TIERS))
        ax.set_yticks(np.linspace(0, 1, 5), labels=["0%", "25%", "50%", "75%", "100%"])
        ax.tick_params(axis="x", labelbottom=index >= 2)
        ax.tick_params(axis="y", labelleft=index % 2 == 0)
        style_axes(ax)
    legend = fig.add_subplot(grid[-1, :])
    legend.set_axis_off()
    legend.legend(handles=handles, loc="center", ncol=min(2, len(handles)), frameon=False, fontsize=8.5)
    fig.supxlabel("Nominal difficulty tier")
    fig.supylabel("Accuracy (all attempted items)")
    fig.suptitle(f"Accuracy by tier and pillar\n{sample_note}; abstentions count as incorrect", fontsize=13)
    return fig


def yaw_occlusion_coverage(rows):
    if not rows:
        raise PlotUnavailable("No evaluation rows to check for joint yaw/occlusion coverage.")
    scenes = {}
    for row in rows:
        parameters = row["parameters"]
        key = row["task_id"]
        yaw = parameters.get("yaw_deg")
        occlusion = parameters.get("occlusion_pct")
        signature = row["pillar_id"], yaw, occlusion
        if key in scenes and signature != scenes[key]:
            raise ValueError(f"Inconsistent scene parameters for {key}")
        scenes[key] = signature
    counts = Counter((pillar, yaw is not None, occlusion is not None) for pillar, yaw, occlusion in scenes.values())
    patterns = [(True, False, "Yaw only"), (False, True, "Occlusion only"), (True, True, "Both"), (False, False, "Neither")]
    fig, ax = plt.subplots(figsize=(7.4, 3.6), layout="constrained")
    positions = np.arange(len(PILLAR_LABELS))
    left = np.zeros(len(positions))
    for index, (has_yaw, has_occ, label) in enumerate(patterns):
        values = np.array([counts[pillar, has_yaw, has_occ] for pillar in PILLAR_LABELS])
        bars = ax.barh(positions, values, left=left, label=label, color=COLORS[index], height=0.6)
        ax.bar_label(bars, labels=[str(n) if n > 0 else "" for n in values], label_type="center", color="white", fontsize=9)
        left += values
    ax.set_yticks(positions, list(PILLAR_SHORT.values()))
    ax.invert_yaxis()
    n_joint = sum(counts[pillar, True, True] for pillar in PILLAR_LABELS)
    ax.set(xlabel=f"Unique evaluated tasks ({n_joint} with both settings recorded)",
           title="Coverage of wrist-yaw and requested occlusion settings")
    ax.spines[["top", "right"]].set_visible(False)
    ax.legend(frameon=False, ncol=4, loc="upper center", bbox_to_anchor=(0.5, -0.22))
    return fig, n_joint


def yaw_occlusion_accuracy(rows):
    """Describe within-pillar accuracy on observed, jointly sampled settings."""
    eligible = [row for row in rows if row["pillar_id"] == 3 and row["model"] != "uniform_chance_seed42"
                and row["parameters"].get("yaw_deg") is not None
                and row["parameters"].get("occlusion_pct") is not None]
    if not eligible:
        raise PlotUnavailable("No non-chance grasp evaluation rows record both yaw and requested occlusion.")
    yaw_edges = np.array([15, 70, 125, 180])
    occlusion_edges = np.array([0, 20, 40, 65])
    groups = defaultdict(list)
    for row in eligible:
        yaw = row["parameters"]["yaw_deg"]
        occlusion = row["parameters"]["occlusion_pct"]
        if not (yaw_edges[0] <= yaw <= yaw_edges[-1] and occlusion_edges[0] <= occlusion <= occlusion_edges[-1]):
            raise ValueError("Grasp setting outside published bounds")
        yaw_bin = min(np.searchsorted(yaw_edges, yaw, side="right") - 1, 2)
        occ_bin = min(np.searchsorted(occlusion_edges, occlusion, side="right") - 1, 2)
        groups[row["model"], row["condition"], int(occ_bin), int(yaw_bin)].append(row)
    methods = sorted({(model, condition) for model, condition, _, _ in groups})
    min_support = 5
    if not any(len(cell) >= min_support for cell in groups.values()):
        raise PlotUnavailable(f"No within-grasp yaw–occlusion cell has at least {min_support} evaluated tasks.")
    fig, axes = plt.subplots(1, len(methods), figsize=(3.15 * len(methods) + 0.85, 4.0),
                             layout="constrained", squeeze=False, sharey=True)
    fig.get_layout_engine().set(w_pad=0.10, wspace=0.12)
    ax_list = list(axes.flat)
    for ax, (model, condition) in zip(ax_list, methods):
        matrix = np.full((3, 3), np.nan)
        sizes = np.zeros((3, 3), dtype=int)
        for occ_bin, yaw_bin in np.ndindex(matrix.shape):
            cell = groups.get((model, condition, occ_bin, yaw_bin), [])
            sizes[occ_bin, yaw_bin] = len(cell)
            if len(cell) >= min_support:
                matrix[occ_bin, yaw_bin] = accuracy(cell)
        mesh = ax.pcolormesh(yaw_edges, occlusion_edges, np.ma.masked_invalid(matrix), cmap="cividis", vmin=0, vmax=1,
                             edgecolors="white", linewidth=1.0)
        ax.set_facecolor("#e9e9e9")
        for occ_bin, yaw_bin in np.ndindex(matrix.shape):
            x = np.mean(yaw_edges[yaw_bin:yaw_bin + 2])
            y = np.mean(occlusion_edges[occ_bin:occ_bin + 2])
            value, n = matrix[occ_bin, yaw_bin], sizes[occ_bin, yaw_bin]
            label = f"{value:.0%}\nn={n}" if np.isfinite(value) else f"n={n}"
            color = "white" if np.isfinite(value) and value < 0.5 else "black"
            ax.text(x, y, label, color=color, ha="center", va="center", fontsize=8.5)
        ax.set_xticks(yaw_edges)
        ax.set_yticks(occlusion_edges)
        ax.set_title(f"{MODELS.get(model, model)}\n{CONDITIONS.get(condition, condition)}", fontsize=10)
    fig.colorbar(mesh, ax=ax_list, label="Accuracy", format=PercentFormatter(1), shrink=0.82)
    fig.supxlabel("Wrist-camera yaw setting (°)")
    fig.supylabel("Requested occlusion (%)")
    fig.suptitle(f"Accuracy across jointly sampled grasp settings\nAccepted tasks pooled over tiers; gray cells have n < {min_support}", fontsize=12)
    return fig


def validator_funnel(audit):
    envelope = audit.get("generation", audit) if audit else {}
    generation = envelope.get("splits", {})
    if not generation or not all("cells" in record for record in generation.values()):
        raise PlotUnavailable("The dataset audit does not provide generation counters.")
    phases = ("eval", "sft")
    if not all(phase in generation and generation[phase]["completed"] for phase in phases):
        raise PlotUnavailable("Generation counters were not available for both completed splits.")
    cells = [list(generation[phase]["cells"].values()) for phase in phases]
    attempts = [sum(cell["attempts"] for cell in split) for split in cells]
    accepted = [sum(cell["accepted"] for cell in split) for split in cells]
    rejected = [sum(sum(cell["rejections"].values()) for cell in split) for split in cells]
    if any(a != b + c for a, b, c in zip(attempts, accepted, rejected)):
        raise ValueError("Attempts do not reconcile with accepted and rejected counts")
    if not all(a > 0 and b >= 0 for a, b in zip(attempts, rejected)):
        raise ValueError("Invalid validation counts")
    fig, ax = plt.subplots(figsize=(6.8, 3.6), layout="constrained")
    positions = np.arange(2)
    yes = ax.barh(positions, accepted, label="Accepted", color=COLORS[2], height=0.53)
    no = ax.barh(positions, rejected, left=accepted, label="Rejected", color=COLORS[1], height=0.53)
    ax.bar_label(yes, labels=[f"{count:,}" for count in accepted], label_type="center", color="white", fontsize=9)
    xmax = max(attempts)
    for i, (a, b) in enumerate(zip(attempts, rejected)):
        note = f"{a:,} attempts\n{b:,} rejected ({b / a:.0%})"
        ax.text(a + 0.021 * xmax, i, note, va="center", fontsize=8.5)
    ax.set_yticks(positions, ["Evaluation", "Adaptation SFT"])
    ax.invert_yaxis()
    ax.set(xlim=(0, xmax * 1.24), xlabel="Generated scene attempts", title="Scene validation funnel")
    ax.spines[["top", "right"]].set_visible(False)
    ax.legend(handles=[yes, no], loc="upper center", bbox_to_anchor=(0.5, -0.24), ncol=2, frameon=False)
    return fig


def sft_contrast(rows):
    conditions = ("A", "A1", "C0", "C1")
    grouped = defaultdict(dict)
    for row in rows:
        grouped[row["model"], row["condition"]][row["task_id"]] = row
    observations = []
    for model in sorted({row["model"] for row in rows}):
        mappings = [grouped[model, condition] for condition in conditions]
        ids = sorted(set.intersection(*(set(mapping) for mapping in mappings)))
        if not ids or any(not any(mapping[key]["prediction"] is not None for key in ids) for mapping in mappings):
            continue
        observations.append((model, len(ids), [accuracy([mapping[key] for key in ids]) for mapping in mappings]))
    if not observations:
        raise PlotUnavailable("No model has saved base/tuned predictions for raw and overlay inputs on matching task IDs.")
    fig, axes = plt.subplots(1, len(observations), figsize=(4.4 * len(observations), 4.0), layout="constrained", squeeze=False)
    for ax, (model, count, values) in zip(axes.flat, observations):
        for i, label in enumerate(("Raw images", "Set-of-marks")):
            points = values[2 * i:2 * i + 2]
            ax.plot([0, 1], points, color=COLORS[i], marker=MARKERS[i], linestyle=LINESTYLES[i], label=label)
        ax.set(ylim=(0, 1.03), title=f"{model} (n={count} paired tasks)", ylabel="Accuracy (all paired items)")
        ax.set_xticks([0, 1], ["Base", "Tuned"])
        ax.set_xlim(-0.18, 1.18)
        ax.yaxis.set_major_formatter(PercentFormatter(1))
        ax.legend(frameon=False, loc="lower center", bbox_to_anchor=(0.5, -0.32), ncol=2)
        style_axes(ax)
    fig.suptitle("Raw and overlay accuracy before and after adaptation")
    return fig


def save_figure(figure, stem):
    kwargs = dict(dpi=300, bbox_inches="tight", pad_inches=0.12, facecolor="white")
    figure.savefig(stem.with_suffix(".png"), **kwargs)
    figure.savefig(stem.with_suffix(".pdf"), **kwargs)
    figure.savefig(stem.with_suffix(".svg"), **kwargs)
    plt.close(figure)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--predictions", type=Path, default=ROOT / "results" / "predictions.jsonl")
    parser.add_argument("--audit", type=Path, default=ROOT / "data" / "dataset_audit.json")
    parser.add_argument("--output", type=Path, default=ROOT / "figures")
    args = parser.parse_args()
    rows = unique_rows(prediction_rows(args.predictions))
    audit = json.loads(args.audit.read_text(encoding="utf-8")) if args.audit.is_file() else None
    args.output.mkdir(parents=True, exist_ok=True)
    plots = {
        "accuracy_by_tier": partial(tier_accuracy, rows),
        "yaw_occlusion_accuracy": partial(yaw_occlusion_accuracy, rows),
        "validator_funnel": partial(validator_funnel, audit),
        "sft_overlay_contrast": partial(sft_contrast, rows),
    }
    manifest = {}
    for name, make in plots.items():
        try:
            result = make()
        except PlotUnavailable as exc:
            manifest[name] = {"status": "skipped", "reason": str(exc)}
        else:
            save_figure(result, args.output / name)
            manifest[name] = {"status": "exported", "files": [f"{name}.{suffix}" for suffix in ("png", "pdf", "svg")]}
    if manifest["yaw_occlusion_accuracy"]["status"] == "skipped":
        name = "yaw_occlusion_coverage"
        try:
            figure, _ = yaw_occlusion_coverage(rows)
        except PlotUnavailable as exc:
            manifest[name] = {"status": "skipped", "reason": str(exc)}
        else:
            save_figure(figure, args.output / name)
            manifest[name] = {"status": "exported", "files": [f"{name}.{suffix}" for suffix in ("png", "pdf", "svg")]}
    print(json.dumps(manifest, indent=2))
    (args.output / "figure_manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
