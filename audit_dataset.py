"""Audit exported Parquet, rendered pixels, split lineage, and exact pairwise SFT diversity."""

import argparse
from collections import Counter, defaultdict
from hashlib import sha256
from io import BytesIO
import json
from math import isfinite
from pathlib import Path
import re

import numpy as np
from PIL import Image
import pyarrow.parquet as pq
from sklearn.feature_extraction.text import TfidfVectorizer
from tqdm import tqdm

from dataset_schema import CELLS, FILENAMES, FRAME_SIZE, PER_CELL, PILLARS, SCHEMAS, SEED_BOUNDS, task_id

FORBIDDEN = re.compile(r"ground truth|simulator|telemetry|provided JSON|answer key|according to context", re.I)
COMPLETION = re.compile(r"\s*<think>(?P<steps>.*?)</think>\s*<answer>(?P<answer>.*?)</answer>\s*", re.S)
STEP_START = re.compile(r"^([1-4])\.\s+I\b", re.M)


def image_signature(png, panel_hashes):
    with Image.open(BytesIO(png)) as image:
        if image.format != "PNG" or image.mode != "RGB" or image.size != FRAME_SIZE:
            raise ValueError(f"Unexpected image format: {image.format} {image.mode} {image.size}")
        digest = sha256(image.tobytes()).digest()
        width, height = FRAME_SIZE
        split_at = width // 2
        panel_hashes["exo"].add(sha256(image.crop((0, 0, split_at, height)).tobytes()).digest())
        panel_hashes["wrist"].add(sha256(image.crop((split_at, 0, width, height)).tobytes()).digest())
        return digest


def physical_label_valid(row, diagnostics):
    """Cross-check label mapping against stored measurements, without importing the factory."""
    pillar, value = row["pillar_id"], row["measurement"]
    choice = row["choices"][row["answer_index"]]
    if pillar == 1:
        x, y, _ = diagnostics["wrist_local_relative_mm"]
        expected = (("Wrist-image right" if x >= 0 else "Wrist-image left") if abs(x) >= abs(y)
                    else ("Wrist-image up" if y >= 0 else "Wrist-image down"))
        return (np.isclose(value, max(abs(x), abs(y)), atol=1e-9, rtol=0)
                and abs(abs(x) - abs(y)) >= 12 and choice == expected and row["unit"] == "mm")
    if pillar == 2:
        expected = ("No more than 20 mm" if value <= 20 else "Over 20 mm and at most 75 mm" if value <= 75
                    else "Over 75 mm and at most 115 mm" if value <= 115 else "Over 115 mm")
        return (choice == expected and value >= 0 and row["unit"] == "mm"
                and all(abs(value - cut) > 3 for cut in (20, 75, 115))
                and diagnostics["control_displacement_mm"] <= 4 and diagnostics["duration_s"] == 1.0)
    if pillar == 3:
        safe_count = len(diagnostics["collision_free_approaches"])
        expected = ("Zero approaches", "One approach", "Two approaches", "Three or more approaches")
        return (0 <= safe_count <= 4 and value == safe_count and choice == expected[min(3, safe_count)]
                and row["unit"] == "approaches")
    if pillar == 4:
        frame, expected = {
            "slip": (2, "Frame 2: payload slips at pickup"), "hover": (3, "Frame 3: insertion stops above tray"),
            "graze": (3, "Frame 3: gripper or load grazes tray obstacle"),
            "closure": (4, "Frame 4: drawer stays partly open"),
        }[diagnostics["failure_class"]]
        return (diagnostics["first_failure_frame"] == frame and choice == expected and row["unit"] == "mm"
                and np.isclose(value, np.linalg.norm(diagnostics["corrective_translation_mm"]), atol=1e-9, rtol=0))
    return False


def reported_exposure_valid(diagnostics, n_frames):
    frames = diagnostics.get("view_exposure", [])
    if len(frames) != n_frames:
        return False
    for frame in frames:
        views = [frame.get("exo", {}), frame.get("wrist", {})]
        if not views[0] or views[0].keys() != views[1].keys():
            return False
        for target in views[0]:
            if not any(metrics[target]["fraction"] >= 0.012 and metrics[target]["contrast_rgb"] >= 24.0
                       and metrics[target]["entropy_bits"] >= 0.35 for metrics in views):
                return False
    return True


def completion_valid(row):
    text = row["completion"]
    match = COMPLETION.fullmatch(text)
    if match is None or not 900 <= len(text) <= 2600:
        return False
    steps, answer = match["steps"], match["answer"]
    if STEP_START.findall(steps) != list("1234") or FORBIDDEN.search(steps):
        return False
    choice = row["choices"][row["answer_index"]]
    # Compiler uses shortest round-trippable numeric text; validate against the exported value.
    quantity = f"{row['measurement']} {row['unit']}"
    return answer.startswith(f"{'ABCD'[row['answer_index']]}. {choice}") and f"{quantity}." in answer


def pairwise_diversity(prompts, ids):
    """Default word-unigram scikit-learn TF-IDF, fit on SFT prompts only; exact off-diagonal pairs."""
    vectors = TfidfVectorizer(dtype=np.float64).fit_transform(prompts)
    cosine = (vectors @ vectors.T).toarray()
    left, right = np.triu_indices(len(prompts), k=1)
    values = np.clip(cosine[left, right], 0.0, 1.0)
    top = np.argsort(-values, kind="stable")[:10]
    return {
        "method": "scikit-learn default word-unigram TF-IDF; exact off-diagonal cosine, i<j, linear quantile",
        "pairs": len(values), "p99": float(np.quantile(values, 0.99)),
        "max": float(values.max()), "pairs_at_or_above_0_72": int(np.count_nonzero(values >= 0.72)),
        "highest_pairs": [{"left": ids[left[i]], "right": ids[right[i]], "cosine": float(values[i])} for i in top],
    }


def audit_split(path, split, expected_per_cell, gate):
    parquet = pq.ParquetFile(path)
    expected = expected_per_cell * len(CELLS)
    schema_ok = parquet.schema_arrow.equals(SCHEMAS[split], check_metadata=True)
    gate(split, "explicit_schema_no_metadata", schema_ok, int(schema_ok), "exact expected schema")
    if not schema_ok:
        raise ValueError(f"Schema does not match expected contract: {parquet.schema_arrow}")
    failures = defaultdict(list)
    cells, answers, by_cell_answers, frames = Counter(), Counter(), defaultdict(Counter), Counter()
    verdicts_by_pillar = defaultdict(Counter)
    ids, seeds, order, prompts, completion_lengths = [], [], [], [], []
    unique_hashes = set()
    panel_hashes = defaultdict(lambda: defaultdict(set))
    duplicate_frames = 0
    lower_seed, upper_seed = SEED_BOUNDS[split]
    with tqdm(total=parquet.metadata.num_rows, desc=f"Auditing {split}", unit="scene") as progress:
        for batch in parquet.iter_batches(batch_size=16):
            for row in batch.to_pylist():
                identifier, seed = row["task_id"], row["seed"]
                pillar, tier = row["pillar_id"], row["difficulty_level"]
                key = f"{pillar}:{tier}"
                ids.append(identifier)
                seeds.append(seed)
                order.append((pillar, tier))
                cells[key] += 1
                choices = row["choices"]
                index = row["answer_index"]
                valid_answer = (len(choices) == 4 and all(isinstance(x, str) and x.strip() for x in choices)
                                and len(set(choices)) == 4 and 0 <= index < 4)
                if not valid_answer:
                    failures["invalid_answer"].append(identifier)
                else:
                    answers[str(index)] += 1
                    by_cell_answers[key][str(index)] += 1
                    verdicts_by_pillar[str(pillar)][choices[index]] += 1
                if identifier != task_id(split, seed) or not lower_seed <= seed < upper_seed:
                    failures["seed_or_identifier"].append(identifier)
                if not isfinite(row["measurement"]) or not row["unit"].strip():
                    failures["measurement"].append(identifier)
                if not row["question"].strip() or not row["caption"].strip():
                    failures["empty_text"].append(identifier)
                for field in ("parameters_json", "diagnostics_json"):
                    try:
                        entity = json.loads(row[field])
                        if not isinstance(entity, dict):
                            failures[field].append(identifier)
                        elif field == "diagnostics_json":
                            if not reported_exposure_valid(entity, len(row["raw_images"])):
                                failures["reported_target_exposure"].append(identifier)
                            if valid_answer and not physical_label_valid(row, entity):
                                failures["physical_label_consistency"].append(identifier)
                    except (ValueError, KeyError, TypeError):
                        failures[field].append(identifier)
                raw, overlay = row["raw_images"], row["som_images"]
                frames[str(len(raw))] += 1
                expected_frames = 4 if pillar == 4 else 1
                if len(raw) != len(overlay) or len(raw) != expected_frames:
                    failures["frame_pair_count"].append(identifier)
                try:
                    raw_hashes = [image_signature(view, panel_hashes[pillar, "raw"]) for view in raw]
                    overlay_hashes = [image_signature(view, panel_hashes[pillar, "som"]) for view in overlay]
                    if any(before == after for before, after in zip(raw_hashes, overlay_hashes)):
                        failures["unchanged_overlay"].append(identifier)
                    row_hashes = set(raw_hashes + overlay_hashes)
                    duplicate_frames += len(unique_hashes & row_hashes)
                    unique_hashes.update(row_hashes)
                except (TypeError, ValueError, OSError):
                    failures["invalid_frame"].append(identifier)
                if split == "sft":
                    prompts.append(row["prompt"])
                    completion_lengths.append(len(row["completion"]))
                    options = re.findall(r"^([A-D])\. (.+)$", row["prompt"], flags=re.M)
                    if [label for label, _ in options] != list("ABCD") or len({value for _, value in options}) != 4:
                        failures["prompt_options"].append(identifier)
                    if not valid_answer or not completion_valid(row):
                        failures["completion"].append(identifier)
                progress.update()
    gate(split, "row_count", len(ids) == expected, len(ids), f"= {expected}")
    balanced = sum(cells[f"{pillar}:{tier}"] == expected_per_cell for pillar, tier in CELLS)
    gate(split, "balance_by_pillar_tier", balanced == len(CELLS) == len(cells), balanced,
         f"{len(CELLS)} cells with {expected_per_cell} rows per cell")
    mismatches = len(order) - sum(actual == target for actual, target in zip(order, CELLS * expected_per_cell))
    gate(split, "round_robin", order == list(CELLS * expected_per_cell), mismatches, "0 mismatches")
    gate(split, "unique_task_ids", len(set(ids)) == len(ids), len(set(ids)), f"= {expected}")
    gate(split, "unique_seeds", len(set(seeds)) == len(seeds), len(set(seeds)), f"= {expected}")
    gate(split, "unique_rendered_frames_across_rows", duplicate_frames == 0, duplicate_frames, "0 duplicate pixels")
    checks = ("seed_or_identifier", "invalid_answer", "measurement", "empty_text", "parameters_json",
              "diagnostics_json", "reported_target_exposure", "physical_label_consistency",
              "frame_pair_count", "unchanged_overlay", "invalid_frame")
    if split == "sft":
        checks += ("completion", "prompt_options")
    for check in checks:
        gate(split, f"{check}_violations", not failures[check], len(failures[check]), "= 0")
    stats = {
        "rows": len(ids), "counts_by_cell": dict(cells), "answer_counts": dict(answers),
        "answer_counts_by_cell": dict(by_cell_answers), "raw_pair_count_histogram": dict(frames),
        "verdict_counts_by_pillar": dict(verdicts_by_pillar),
        "failure_examples": {check: rows[:10] for check, rows in failures.items() if rows},
    }
    if completion_lengths:
        stats["completion_chars"] = {"min": min(completion_lengths), "max": max(completion_lengths)}
    measurements = {"ids": ids, "seeds": seeds, "image_hashes": unique_hashes,
                    "panel_hashes": panel_hashes, "prompts": prompts}
    return stats, measurements


def make_report(data_dir, smoke_per_cell):
    gates = []
    report = {"gates": gates, "splits": {}}

    def gate(split, name, passed, value, threshold):
        gates.append(dict(split=split, gate=name, passed=bool(passed), value=float(value), threshold=threshold))

    split_data = {}
    for split, filename in FILENAMES.items():
        expected = PER_CELL[split] if smoke_per_cell is None else smoke_per_cell
        report["splits"][split], split_data[split] = audit_split(data_dir / filename, split, expected, gate)
    for field in ("ids", "seeds", "image_hashes"):
        shared = set(split_data["eval"][field]) & set(split_data["sft"][field])
        gate("cross_split", f"shared_{field}", len(shared) == 0, len(shared), "= 0")
    eval_panels, sft_panels = (split_data[s]["panel_hashes"] for s in ("eval", "sft"))
    # Output images are pairs; shared isolated subviews are a separate dependence diagnostic.
    report["shared_distinct_panel_hashes"] = {
        f"{pillar}:{mode}:{view}": len(eval_panels[pillar, mode][view] & sft_panels[pillar, mode][view])
        for pillar in PILLARS for mode in ("raw", "som") for view in ("exo", "wrist")
    }
    prompts = split_data["sft"]["prompts"]
    unique_prompts = len(set(prompts))
    expected_prompts = len(CELLS) * (PER_CELL["sft"] if smoke_per_cell is None else smoke_per_cell)
    gate("sft", "unique_prompt_count", unique_prompts == expected_prompts, unique_prompts, f"= {expected_prompts}")
    report["diversity"] = pairwise_diversity(prompts, split_data["sft"]["ids"])
    without_coordinates = [re.sub(r"\(\d+, \d+\)|column \d+, row \d+", "", prompt) for prompt in prompts]
    lexical = pairwise_diversity(without_coordinates, split_data["sft"]["ids"])
    report["diversity"]["p99_without_transcribed_coordinates"] = lexical["p99"]
    stems = [prompt.rsplit("\n\n", 2)[-2] for prompt in prompts if "\n\n" in prompt]
    template_count = len(set(stems))
    report["diversity"]["distinct_question_stems"] = template_count
    if smoke_per_cell is None:
        gate("sft", "distinct_question_stems", template_count >= 24, template_count, ">= 24")
    gate("sft", "tfidf_cosine_p99", report["diversity"]["p99"] < 0.72,
         report["diversity"]["p99"], "< 0.72")
    generation_path = data_dir / "generation_audit.json"
    if generation_path.exists():
        report["generation"] = json.loads(generation_path.read_text())
        for split in FILENAMES:
            log = report["generation"]["splits"].get(split, {})
            cells = log.get("cells", {})
            good = log.get("completed", False) and set(cells) == {f"{p}:{t}" for p, t in CELLS}
            bad_counts = sum((row["attempts"] != (row["accepted"] + sum(row["rejections"].values())))
                             or (row["accepted"] != report["splits"][split]["counts_by_cell"].get(cell))
                             for cell, row in cells.items())
            gate(split, "generation_ledger_reconciliation", good and not bad_counts, bad_counts,
                 "0 discrepant cells and split marked complete")
    else:
        gate("cross_split", "generation_ledger_present", False, 0, "= 1")
    report["all_gates_passed"] = all(row["passed"] for row in gates)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=Path("data"))
    parser.add_argument("--smoke-per-cell", type=int, help="Expected row count per cell for smoke splits.")
    args = parser.parse_args()
    report = make_report(args.data_dir, args.smoke_per_cell)
    destination = args.data_dir / "dataset_audit.json"
    destination.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
    for gate in report["gates"]:
        print(f"{'PASS' if gate['passed'] else 'FAIL'} {gate['split']}/{gate['gate']}: {gate['value']} ({gate['threshold']})")
    print(f"Audit: {destination}")
    return 0 if report["all_gates_passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
