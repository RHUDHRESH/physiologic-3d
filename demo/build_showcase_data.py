"""Build the small static evidence package from released, measured artifacts."""

import argparse
from collections import Counter, defaultdict
from io import BytesIO
import json
from math import isclose
from pathlib import Path
import shutil

from PIL import Image
import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parents[1]
FAMILY = {1: "Exo-to-ego frame discrepancy", 2: "Counterfactual stack stability",
          3: "Cluttered grasp affordance", 4: "Rollout failure localization"}
CONDITIONS = {"A": ("Base raw", "base", "raw"), "B": ("Base caption only", "base", "caption"),
              "C0": ("Base set-of-marks", "base", "overlay"), "A1": ("Tuned raw", "tuned", "raw"),
              "C1": ("Tuned set-of-marks", "tuned", "overlay")}
LEGACY = "results/qwen3b_constrained"
EVAL = "data/physiologic_eval_500.parquet"
PROOF = "results/proof_seed42_release"
PILOTS = ("results/proof_qwen_pilot", "results/proof_smolvlm_pilot")
AUDIT = "data/dataset_audit.json"
DIAGNOSTICS = ("measurement_method", "visible_cue", "settle_steps", "timestep_s", "dominance_gap_mm",
               "control_displacement_mm", "final_displacement_mm", "topple_count", "overhang_ratio_realized",
               "occlusion_pct_realized", "collision_free_approaches", "grasp_family", "first_failure_frame",
               "failure_class", "corrective_translation_mm", "corrective_rotation_deg", "rollout_model")
PROOF_DIAGNOSTICS = ("margin_m", "margin_px", "visible_pixels", "reference_pixels", "labels_by_dt",
                     "settled_contact_count", "shortcut_rule", "mirror_rule")
FIGURES = {"accuracy_by_tier": "qwen_accuracy_by_tier",
           "yaw_occlusion_accuracy": "qwen_yaw_occlusion_accuracy",
           "sft_overlay_contrast": "sft_overlay_contrast",
           "validator_funnel": "validator_funnel"}


def read(path):
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


def subset(row, fields):
    return {field: row[field] for field in fields if field in row}


def checked_assets(output, assets):
    for asset in assets:
        path = Path(asset)
        if path.is_absolute() or ".." in path.parts or not (output / path).is_file():
            raise ValueError(f"Invalid local asset reference: {asset}")
        with Image.open(output / path) as image:
            image.verify()


def write_image(png, output, local_path):
    target = output / local_path
    target.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(BytesIO(png)) as image:
        image = image.convert("RGB")
        image.save(target, "WEBP", lossless=True, method=4)
    return local_path


def copy_asset(source, output, local_path):
    target = output / local_path
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(ROOT / source, target)
    return local_path


def legacy_evaluation(output):
    summary = read(f"{LEGACY}/results_summary.json")
    with (ROOT / LEGACY / "predictions.jsonl").open(encoding="utf-8") as source:
        rows = [json.loads(line) for line in source if line.strip()]
    attempts, correct, covered = Counter(), Counter(), Counter()
    by_condition = defaultdict(set)
    for row in rows:
        condition, task = row["condition"], row["task_id"]
        if task in by_condition[condition]:
            raise ValueError(f"Duplicate prediction in {condition}: {task}")
        by_condition[condition].add(task)
        for pillar in (0, row["pillar_id"]):
            for tier in (0, row["difficulty_level"]):
                key = condition, pillar, tier
                attempts[key] += 1
                correct[key] += int(row["correct"])
                covered[key] += int(row["prediction"] is not None)
    if set(by_condition) != set(CONDITIONS) or any(ids != by_condition["A"] for ids in by_condition.values()):
        raise ValueError("Legacy conditions do not share the same complete evaluation population")
    metrics = []
    for row in summary["metrics"]:
        key = tuple(row[field] for field in ("condition", "pillar_id", "difficulty_level"))
        n = attempts[key]
        if n != row["n"] or not isclose(row["accuracy"], correct[key] / n) or not isclose(row["coverage"], covered[key] / n):
            raise ValueError(f"Accuracy disagrees with logged predictions: {key}")
        metrics.append({**subset(row, ("condition", "pillar_id", "difficulty_level", "n", "accuracy", "coverage")),
                        "correct": correct[key]})
    metric_keys = [(row["condition"], row["pillar_id"], row["difficulty_level"]) for row in metrics]
    if len(metric_keys) != len(set(metric_keys)) or set(metric_keys) != set(attempts):
        raise ValueError("Missing or duplicated legacy accuracy strata")
    pooled = {row["condition"]: row for row in metrics if row["pillar_id"] == row["difficulty_level"] == 0}
    conditions = [{"key": key, "label": label, "weights": weights, "input": input_kind,
                   **subset(pooled[key], ("n", "correct", "accuracy", "coverage"))}
                  for key, (label, weights, input_kind) in CONDITIONS.items()]
    stack = read(f"{LEGACY}/stack_shortcut_audit.json")
    for key in CONDITIONS:
        selected = [row for row in stack if row["condition"] == key]
        if {row["population"] for row in selected} != {"stack", "non_stack"} or any(
            sum(row[field] for row in selected) != pooled[key][field] for field in ("n", "correct")
        ):
            raise ValueError(f"Stack and non-stack rows do not reconcile for {key}")
    return {"model": summary["protocol"]["model"], "population": summary["protocol"]["population"],
            "decoding": summary["protocol"]["decoding"], "qlora": summary["protocol"]["qlora"],
            "conditions": conditions, "metrics": metrics,
            "contrasts": [subset(row, ("contrast", "pillar_id", "n", "estimate", "ci_low", "ci_high"))
                          for row in summary["contrasts"]],
            "stack_audit": stack, "gallery": legacy_gallery(output)}


def legacy_gallery(output):
    columns = ("task_id", "seed", "pillar_id", "difficulty_level", "question", "choices", "answer_index",
               "measurement", "unit", "parameters_json", "diagnostics_json", "raw_images", "som_images")
    selected = {}
    parquet = pq.ParquetFile(ROOT / EVAL)
    for batch in parquet.iter_batches(batch_size=16, columns=columns):
        for row in batch.to_pylist():
            key = row["pillar_id"], row["difficulty_level"]
            if key in selected:
                continue
            case_id = row["task_id"]
            images = {kind: [write_image(png, output, f"gallery/{case_id}/{kind}-{index}.webp")
                             for index, png in enumerate(row[frames], start=1)]
                      for kind, frames in (("camera", "raw_images"), ("overlay", "som_images"))}
            if not images["camera"] or len(images["camera"]) != len(images["overlay"]):
                raise ValueError(f"Missing visual pairs for {case_id}")
            selected[key] = {"case_id": case_id, "family": FAMILY[key[0]], "tier": key[1], "images": images,
                             "parameters": json.loads(row["parameters_json"]),
                             "diagnostics": subset(json.loads(row["diagnostics_json"]), DIAGNOSTICS),
                             **subset(row, ("seed", "pillar_id", "question", "choices", "answer_index", "measurement", "unit"))}
        if len(selected) == 20:
            break
    if set(selected) != {(pillar, tier) for pillar in FAMILY for tier in range(1, 6)}:
        raise ValueError("Legacy gallery does not cover each family and difficulty cell")
    return [selected[key] for key in sorted(selected)]


def proof_cases(output):
    manifest = read(f"{PROOF}/manifest.json")
    tasks = [read(f"{PROOF}/{case_id}/task.json") for case_id in manifest["case_ids"]]
    chosen_triplets = {}
    for row in tasks:
        if row["variant"] == "base":
            chosen_triplets.setdefault(row["proof"]["route"], row["triplet_id"])
    selected = [row for row in tasks if row["triplet_id"] in chosen_triplets.values()]
    selected.append(next(row for row in tasks if row["variant"] == "unanswerable_occluded"))
    items = []
    for row in selected:
        case_id, proof = row["case_id"], row["proof"]
        images = {kind: copy_asset(f"{PROOF}/{case_id}/{name}", output, f"proof/{case_id}/{kind}.png")
                  for kind, name in (("camera", "view_3d_multiview.png"), ("blueprint", "view_2d_blueprint.png"))}
        items.append({"route": proof["route"], "tier": row["difficulty_level"], "images": images,
                      "diagnostics": subset(proof, PROOF_DIAGNOSTICS),
                      **subset(row, ("case_id", "triplet_id", "seed", "variant", "question", "choices", "answer_index",
                                     "called_shot_2d_shortcut", "called_shot_chiral_mirror"))})
    return {"counts": manifest["counts"], "seed": manifest["seed"], "release_cases": len(tasks),
            "routes": manifest["routes"], "answer_counts": manifest["answer_counts"], "items": items}


def pilot_stats(document, condition):
    population = {(row["scope"], row["metric"]): row for row in document["metrics"] if row["condition"] == condition}
    get = lambda metric: population["all_attempts", metric]
    accuracy = get("accuracy")
    valid = get("valid_json_rate")
    robust = population["case_all_shifts", "permutation_robust_accuracy"]
    if accuracy["denominator"] != valid["denominator"]:
        raise ValueError("Pilot accuracy and validity populations disagree")
    result = {"valid": int(valid["numerator"]), "correct": int(accuracy["numerator"]),
              "n": accuracy["denominator"], "robust_correct": int(robust["numerator"]),
              "robust_n": robust["denominator"], "accuracy_ci_low": accuracy["cluster_ci_low"],
              "accuracy_ci_high": accuracy["cluster_ci_high"]}
    for metric in ("occluded_explicit_abstention", "occluded_hallucination", "occluded_invalid_response",
                   "cvmr_given_correct_and_comparable", "shortcut_capture_among_answered_errors"):
        result[metric] = subset(get(metric), ("numerator", "denominator", "estimate"))
    return result


def proof_pilots():
    pilots, matched = [], None
    for location in PILOTS:
        strict, normalized = read(f"{location}/model_metrics.json"), read(f"{location}/fence_sensitivity.json")
        config = strict["config"]
        population = subset(config, ("pack_sha256", "case_count", "cluster_count", "requests_per_runner",
                                     "occluded_count", "cyclic_shifts"))
        if population != subset(normalized["config"], population) or matched not in (None, population):
            raise ValueError("Pilot scope or inputs differ across scoring modes/models")
        matched = population
        conditions = [{"key": condition, "strict": pilot_stats(strict, condition),
                       "normalized": pilot_stats(normalized, condition),
                       "wrappers_removed": normalized["stripped_wrappers"].get(condition, 0)}
                      for condition in ("visual", "blueprint", "blind")]
        for condition in conditions:
            for view in ("strict", "normalized"):
                stats = condition[view]
                if stats["robust_n"] != config["case_count"] or stats["n"] * len(conditions) != config["requests_per_runner"]:
                    raise ValueError("Pilot metric denominators do not match the scheduled population")
        pilots.append({"model": config["model"], "case_count": config["case_count"], "cluster_count": config["cluster_count"],
                       "requests": config["requests_per_runner"], "occluded_count": config["occluded_count"],
                       "description": "Matched proof pilot with four cyclic option positions; normalization removes at most one outer JSON fence from the same response.",
                       "conditions": conditions})
    return pilots


def validation():
    data = read(AUDIT)
    generation = []
    for split in ("eval", "sft"):
        cells = data["generation"]["splits"][split]["cells"].values()
        attempts = sum(cell["attempts"] for cell in cells)
        accepted = sum(cell["accepted"] for cell in cells)
        reasons = Counter()
        for cell in cells:
            reasons.update(cell["rejections"])
        rejected = sum(reasons.values())
        if attempts != accepted + rejected:
            raise ValueError(f"Generation does not reconcile for {split}")
        generation.append({"split": split, "attempts": attempts, "accepted": accepted,
                           "rejected": rejected, "rejections": dict(reasons)})
    docker = read("judges/container_verification.json")
    harbor = read("judges/harbor_verification.json")["harbor"]
    if harbor["oracle"]["tasks"] != harbor["nop"]["tasks"]:
        raise ValueError("Harbor check populations disagree")
    gate = read("results/proof_gate_report.json")
    mutations = read("results/proof_mutation_report.json")
    return {"generation": generation, "dataset_gates": data["gates"], "dataset_passed": data["all_gates_passed"],
            "docker": {**docker, "network_mode": "host", "isolated_network_verified": False,
                       "timing_scope": "CPU application runtime after container start"},
            "harbor": {"version": "0.25.0", "n": harbor["oracle"]["tasks"], "oracle": harbor["oracle"]["mean_reward"],
                       "nop": harbor["nop"]["mean_reward"], "network_mode": "host", "model_evaluation": False},
            "proof_gates": subset(gate, ("passed", "n_cases", "gates")),
            "mutations": subset(mutations, ("passed", "executed", "killed", "total", "clean_passed"))}


def build(output):
    output.mkdir(parents=True, exist_ok=True)
    legacy, proofs = legacy_evaluation(output), proof_cases(output)
    figures = {key: {"path": copy_asset(f"figures/{stem}.png", output, f"figures/{stem}.png")}
               for key, stem in FIGURES.items()}
    snapshot = {"schema_version": 1, "legacy": legacy, "proofs": proofs, "pilots": proof_pilots(),
                "validation": validation(), "figures": figures,
                "provenance": {
                    "legacy": {"sources": [EVAL, f"{LEGACY}/results_summary.json", f"{LEGACY}/stack_shortcut_audit.json"]},
                    "proofs": {"sources": [f"{PROOF}/manifest.json", "results/proof_gate_report.json"]},
                    "pilots": {"sources": [f"{folder}/{name}.json" for folder in PILOTS
                                          for name in ("model_metrics", "fence_sensitivity")]},
                    "validation": {"sources": [AUDIT, "results/proof_mutation_report.json", "judges/container_verification.json",
                                               "judges/harbor_verification.json"]}}}
    paths = [entry["path"] for entry in figures.values()]
    paths += [path for row in legacy["gallery"] for views in row["images"].values() for path in views]
    paths += [path for row in proofs["items"] for path in row["images"].values()]
    checked_assets(output, paths)
    destination = output / "evidence.json"
    temporary = destination.with_suffix(".tmp")
    temporary.write_text(json.dumps(snapshot, ensure_ascii=False, sort_keys=True, allow_nan=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(destination)
    print(f"{len(paths)} verified assets; {destination.stat().st_size:,} JSON bytes")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "demo" / "static" / "evidence")
    args = parser.parse_args()
    build(args.output)


if __name__ == "__main__":
    main()
