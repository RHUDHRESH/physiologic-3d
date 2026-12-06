"""Shared input allowlist and paired evaluation protocol."""
from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from io import BytesIO
from string import ascii_uppercase
import json
import re

import numpy as np
from PIL import Image

CONDITIONS = {"A": "raw_images", "B": None, "C0": "som_images", "C1": "som_images", "A1": "raw_images"}
DATA_FIELDS = ["task_id", "seed", "pillar_id", "difficulty_level", "question", "caption",
               "choices", "answer_index", "parameters_json", "diagnostics_json", "raw_images", "som_images"]
ANSWER_RE = re.compile(r"\s*(?:answer\s*:\s*)?([A-D])\s*[.)]?\s*", re.I)


@dataclass(frozen=True)
class ModelInput:
    prompt: str
    images: tuple[bytes, ...] = ()


def load_png(payload: bytes) -> Image.Image:
    with Image.open(BytesIO(payload), formats=("PNG",)) as image:
        return image.convert("RGB")


def make_input(row, condition: str, *, allow_explanation: bool = False) -> ModelInput:
    image_key = CONDITIONS[condition]
    choices = row["choices"]
    if len(choices) != 4 or len(set(choices)) != 4:
        raise ValueError("Expected four distinct answer choices")
    question = row["question"].strip()
    if condition == "B":
        question += "\nScene description: " + row["caption"].strip()
    options = "\n".join(f"{letter}. {choice}" for letter, choice in zip(ascii_uppercase, choices))
    instruction = ("On the first line, give only your answer letter (A, B, C, or D). "
                   "If explaining, put the derivation on a new line." if allow_explanation
                   else "Respond with exactly one letter: A, B, C, or D.")
    prompt = f"{question}\n\n{options}\n\n{instruction}"
    images = tuple(row[image_key]) if image_key else ()
    if image_key and not images:
        raise ValueError(f"Missing image data for condition {condition}")
    return ModelInput(prompt, images)


def parse_answer(text: str, *, first_line: bool = False) -> int | None:
    """Reject malformed or ambiguous answers rather than guessing a letter."""
    answer = text.strip().partition("\n")[0] if first_line else text
    match = ANSWER_RE.fullmatch(answer)
    return ord(match[1].upper()) - ord("A") if match else None


def iter_rows(path, batch_size=24, *, columns=DATA_FIELDS):
    from pyarrow.parquet import ParquetFile

    file = ParquetFile(path)
    for batch in file.iter_batches(batch_size=batch_size, columns=columns):
        yield from batch.to_pylist()


def validate_population(rows, expected_cells=None):
    """Check IDs, valid option indices and the expected number of tasks per cell."""
    seen, seeds, cells = set(), set(), defaultdict(Counter)
    for row in rows:
        task = row["task_id"]
        if task in seen or row["seed"] in seeds:
            raise ValueError(f"Duplicate task or seed: {task}")
        if len(row["choices"]) != 4 or len(set(row["choices"])) != 4:
            raise ValueError(f"Expected four distinct choices: {task}")
        index = row["answer_index"]
        if type(index) is not int or index not in range(4):
            raise ValueError(f"Invalid answer index: {task}")
        seen.add(task)
        seeds.add(row["seed"])
        cells[row["pillar_id"], row["difficulty_level"]][index] += 1
    if not seen:
        raise ValueError("Empty evaluation population")
    if expected_cells is not None and (
        set(cells) != {(p, d) for p in range(1, 5) for d in range(1, 6)}
        or any(sum(counts.values()) != expected_cells for counts in cells.values())
    ):
        raise ValueError(f"Expected 4 × 5 cells with {expected_cells} tasks each")
    return seen, seeds


def prediction_row(row, model, condition, prediction):
    if prediction is not None and (type(prediction) is not int or prediction not in range(4)):
        raise ValueError("Prediction must be a 0-based option index or None")
    diagnostics = json.loads(row["diagnostics_json"])
    realized = {k: diagnostics[k] for k in ("overhang_ratio_realized", "occlusion_pct_realized") if k in diagnostics}
    return {**{name: row[name] for name in DATA_FIELDS[:4]}, "model": model,
            "realized_parameters": realized,
            "condition": condition, "answer_index": row["answer_index"],
            "prediction": prediction, "correct": prediction == row["answer_index"],
            "parameters": json.loads(row["parameters_json"])}


def summarize(rows):
    groups = defaultdict(list)
    seen = set()
    for row in rows:
        prefix = row["model"], row["condition"]
        key = (*prefix, row["task_id"])
        if key in seen:
            raise ValueError(f"Duplicate prediction: {key}")
        seen.add(key)
        p, d = row["pillar_id"], row["difficulty_level"]
        for group in {(0, 0), (p, 0), (0, d), (p, d)}:
            groups[*prefix, *group].append(row)
    return [{"model": name, "condition": condition, "pillar_id": pillar,
             "difficulty_level": tier, "n": len(group),
             "accuracy": float(np.mean([r["correct"] for r in group])),
             "coverage": float(np.mean([r["prediction"] is not None for r in group]))}
            for (name, condition, pillar, tier), group in sorted(groups.items())]


CONTRASTS = {
    "raw_minus_caption": {"A": 1, "B": -1},
    "overlay_minus_caption": {"C0": 1, "B": -1},
    "overlay_minus_raw": {"C0": 1, "A": -1},
    "tuned_overlay_minus_caption": {"C1": 1, "B": -1},
    "overlay_tuning_gain": {"C1": 1, "C0": -1},
    "raw_tuning_gain": {"A1": 1, "A": -1},
    "difference_in_differences": {"C1": 1, "C0": -1, "A1": -1, "A": 1},
}


def paired_contrasts(rows, draws=5000, seed=42):
    """Stratified paired percentile bootstrap, conditional on each evaluated model."""
    if draws < 1:
        raise ValueError("draws must be positive")
    rng = np.random.default_rng(seed)
    models = defaultdict(lambda: defaultdict(dict))
    for row in rows:
        group = models[row["model"]][row["condition"]]
        task = row["task_id"]
        if task in group:
            raise ValueError(f"Duplicate prediction: {task}")
        group[task] = row
    outputs = []
    for model, conditions in sorted(models.items()):
        for name, terms in CONTRASTS.items():
            if not terms.keys() <= conditions.keys():
                continue
            first, *rest = (conditions[c] for c in terms)
            if any(view.keys() != first.keys() for view in rest):
                raise ValueError(f"Task populations differ for {model} {name}")
            strata = defaultdict(list)
            for task, first_row in first.items():
                cell = first_row["pillar_id"], first_row["difficulty_level"]
                identity = (*cell, first_row["seed"], first_row["answer_index"])
                if any(identity != (view[task]["pillar_id"], view[task]["difficulty_level"],
                                    view[task]["seed"], view[task]["answer_index"]) for view in rest):
                    raise ValueError(f"Task metadata differs across conditions: {task}")
                strata[cell].append(sum(weight * int(conditions[c][task]["correct"])
                                        for c, weight in terms.items()))
            for pillar in [0, *sorted({cell[0] for cell in strata})]:
                selected = [np.asarray(v) for cell, v in sorted(strata.items()) if not pillar or cell[0] == pillar]
                n = sum(map(len, selected))
                lo = hi = None
                if all(len(v) >= 2 for v in selected):
                    resampled = sum(v[rng.integers(0, len(v), (draws, len(v)))].sum(1) for v in selected) / n
                    lo, hi = map(float, np.quantile(resampled, (0.025, 0.975)))
                outputs.append({"model": model, "contrast": name, "pillar_id": pillar, "n": n,
                                "estimate": float(sum(v.sum() for v in selected) / n),
                                "ci_low": lo, "ci_high": hi})
    return outputs
