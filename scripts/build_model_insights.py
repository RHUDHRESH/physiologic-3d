"""Where do AI models get these puzzles wrong? Rebuild the model-insight statistics from recorded runs.

Reads the saved model replies in results/*/predictions.jsonl and the puzzle metadata in
site/evidence/workspace.json, rescores every reply, and writes site/evidence/model_insights.json.

Scoring. Every number uses the repo's "fence-normalized" rule, the same one that produced each run's
fence_sensitivity.json (evaluator/audit_proof_format.py): strip one outer ```json ... ``` Markdown fence if
the whole reply is wrapped in one, then apply the strict v1 parser (evaluator/proof_eval.py parse_response).
The parser is re-implemented here with the standard library so this script runs without the evaluator's
dependencies; the script then checks its own counts against the stored fence_sensitivity.json and
model_metrics.json files and records every comparison in the output ("stored_checks").

Run:  python3 scripts/build_model_insights.py
Needs Python 3.10+ and numpy. Output is byte-for-byte deterministic (fixed bootstrap seed, no timestamps).
"""
from __future__ import annotations

from argparse import ArgumentParser
from collections import defaultdict
from hashlib import sha256
from itertools import product
from math import ceil, comb, erfc, exp, floor, pi, sqrt
from pathlib import Path
from string import ascii_uppercase
import json
import re

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "site" / "evidence" / "model_insights.json"
WORKSPACE = ROOT / "site" / "evidence" / "workspace.json"

RELEASE = ROOT / "results" / "proof_seed42_release"  # task.json per case: the allowed intermediate-check answers
RUNS = [  # (key, folder, display name, group)
    ("sonnet46", "frontier_claude_sonnet46_40case", "Claude Sonnet 4.6", "frontier"),
    ("haiku45", "frontier_claude_haiku45_40case", "Claude Haiku 4.5", "frontier"),
    ("qwen25vl3b", "proof_qwen_pilot", "Qwen2.5-VL 3B", "pilot"),
    ("smolvlm2", "proof_smolvlm_pilot", "SmolVLM2 2.2B", "pilot"),
]
CONDITIONS = ("visual", "blueprint", "blind")
CONDITION_LABELS = {"visual": "3D camera pictures", "blueprint": "Blueprint drawing", "blind": "No picture"}
VARIANTS = ("base", "critical_flip", "nuisance_keep", "unanswerable_occluded")
VARIANT_LABELS = {"base": "Original", "critical_flip": "One thing changed", "nuisance_keep": "Only the lights changed",
                  "unanswerable_occluded": "Ball hidden"}
ROUTES = ("wrist_horizontal_order", "world_height_order", "occluded_world_height_order")
ROUTE_LABELS = {"wrist_horizontal_order": "Left or right, from the wrist camera",
                "world_height_order": "Which ball is higher",
                "occluded_world_height_order": "Which is higher, one ball hidden"}
TRIPLET = ("base", "critical_flip", "nuisance_keep")
OCCLUDED = "unanswerable_occluded"
PROCESS_KEY = "ego_quadrant_or_contact_check"
ABSTAIN = "CANNOT_DETERMINE"
LOW_SAMPLE = 10          # cells with fewer attempts than this are flagged low_sample
BOOT_DRAWS = 2000
BOOT_SEED = 42
Z95 = 1.959963984540054
FENCE = re.compile(r"```(?:json)?\s*\n(.*?)\n```", flags=re.S | re.I)  # same pattern as audit_proof_format.py

# Fixed bin edges for the "which setting breaks models" analysis (answerable puzzles only).
BINS = {
    "margin_mm": ([80.0, 120.0], "mm", "Gap between the balls in the direction asked about"),
    "margin_px": ([60.0, 110.0], "px", "That gap measured in image pixels"),
    "min_visible_px": ([1550.0, 1700.0], "px", "Pixels of the less visible ball (smallest of both balls in both cameras)"),
}


# ---------------------------------------------------------------- parsing (mirror of evaluator/proof_eval.py)

def _no_duplicates(pairs):
    out = {}
    for k, v in pairs:
        if k in out:
            raise ValueError("duplicate key")
        out[k] = v
    return out


def _reject_constant(_):
    raise ValueError("non-finite constant")


def abstention_index(choices):
    normalized = ["_".join(c.upper().replace("_", " ").split()).rstrip(".") for c in choices]
    hits = [i for i, c in enumerate(normalized) if c == ABSTAIN]
    if len(hits) > 1:
        raise ValueError("ambiguous abstention option")
    return hits[0] if hits else None


def display_order(choices, shift):
    cannot = abstention_index(choices)
    source = sorted(range(len(choices)), key=lambda i: (i == cannot, choices[i]))
    return tuple(source[(shift + i) % len(choices)] for i in range(len(choices)))


INVALID = {"valid": False, "prediction": None, "abstained": False, "confidence": None, "process": None, "letter": None}


def parse_reply(text, order, choices):
    """Same acceptance rules as proof_eval.parse_response. Also returns confidence, the intermediate check
    and the displayed letter chosen (None when the model wrote CANNOT_DETERMINE literally)."""
    try:
        payload = json.loads(text, object_pairs_hook=_no_duplicates, parse_constant=_reject_constant)
        json.dumps(payload, allow_nan=False)
    except (TypeError, ValueError, RecursionError):
        return dict(INVALID)
    if not isinstance(payload, dict) or set(payload) != {PROCESS_KEY, "final_answer", "confidence_0_to_100"}:
        return dict(INVALID)
    conf = payload["confidence_0_to_100"]
    if isinstance(conf, bool) or not isinstance(conf, (int, float)) or not 0 <= conf <= 100:
        return dict(INVALID)
    final = payload["final_answer"]
    cannot = abstention_index(choices)
    base = {"valid": True, "confidence": conf / 100, "process": payload[PROCESS_KEY]}
    if final == ABSTAIN:
        return {**base, "prediction": cannot, "abstained": True, "letter": None}
    labels = ascii_uppercase[:len(order)]
    if not isinstance(final, str) or len(final) != 1 or final not in labels:
        return dict(INVALID)
    pred = order[labels.index(final)]
    return {**base, "prediction": pred, "abstained": pred == cannot, "letter": final}


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def comparable_process(pred, truth, options=None):
    """Same rule as proof_eval.comparable_process: with public options, the check must be one of them."""
    if pred is None or truth is None or (pred == "unobservable" and truth != "unobservable"):
        return False
    if options is not None:
        return canonical(pred) in {canonical(v) for v in options}
    if isinstance(truth, str):
        return isinstance(pred, str) and bool(pred.strip())
    return type(pred) is type(truth)


def rescore(raw, choices, shift, answer_index, normalize, process_truth=None, process_options=None):
    text = raw if raw is not None else ""
    match = FENCE.fullmatch(text.strip()) if normalize else None
    order = display_order(choices, shift)
    parsed = parse_reply(match.group(1) if match else text, order, choices)
    pred = parsed["prediction"]
    compare = comparable_process(parsed["process"], process_truth, process_options)
    return {"valid": parsed["valid"], "prediction": pred, "abstained": parsed["abstained"],
            "correct": bool(parsed["valid"] and pred == answer_index), "fenced": bool(match),
            "answer_text": choices[pred] if pred is not None else None,
            "confidence": parsed["confidence"], "letter": parsed["letter"],
            "truth_letter": ascii_uppercase[order.index(answer_index)],
            "process_expected": process_truth is not None, "process_comparable": compare,
            "process_correct": compare and canonical(parsed["process"]) == canonical(process_truth)}


# ---------------------------------------------------------------- statistics

def wilson(k, n):
    if not n:
        return None, None
    p = k / n
    end = 1 + Z95 * Z95 / n
    centre = (p + Z95 * Z95 / (2 * n)) / end
    radius = Z95 * sqrt((p * (1 - p) + Z95 * Z95 / (4 * n)) / n) / end
    return max(0.0, centre - radius), min(1.0, centre + radius)


def r6(x):
    return None if x is None else round(float(x), 6)


def cell(hits, clusters=None):
    """hits: list of bools. Returns k, n, rate, Wilson 95% CI and the low-sample flag."""
    k, n = int(sum(hits)), len(hits)
    lo, hi = wilson(k, n)
    out = {"k": k, "n": n, "rate": r6(k / n) if n else None, "ci_low": r6(lo), "ci_high": r6(hi),
           "low_sample": n < LOW_SAMPLE}
    if clusters is not None:
        out["n_question_sets"] = len(set(clusters))
    return out


def cluster_bootstrap(values_by_cluster, draws=BOOT_DRAWS, seed=BOOT_SEED):
    """Percentile CI of sum(values)/count over clusters resampled with replacement."""
    keys = sorted(values_by_cluster)
    if len(keys) < 2:
        return None, None
    sums = np.array([float(np.sum(values_by_cluster[k])) for k in keys])
    counts = np.array([len(values_by_cluster[k]) for k in keys], dtype=float)
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, len(keys), size=(draws, len(keys)))
    est = sums[idx].sum(1) / counts[idx].sum(1)
    return r6(np.quantile(est, 0.025)), r6(np.quantile(est, 0.975))


def mcnemar_exact(b, c):
    n = b + c
    if n == 0:
        return 1.0
    tail = sum(comb(n, i) for i in range(min(b, c) + 1))
    return min(1.0, 2 * tail / 2 ** n)


HIST_EDGES = np.round(np.arange(-1.0, 1.0001, 0.025), 3)


def histogram(values):
    counts, _ = np.histogram(np.clip(values, -1, 1), bins=HIST_EDGES)
    return {"start": -1.0, "step": 0.025, "counts": [int(c) for c in counts]}


def cluster_signflip(diff_by_cluster, full=False):
    """Exact two-sided sign-flip permutation test on per-cluster summed paired differences."""
    d = np.array([float(np.sum(diff_by_cluster[k])) for k in sorted(diff_by_cluster)])
    if len(d) > 20:
        raise ValueError("too many clusters for exact enumeration")
    signs = np.array(list(product((1.0, -1.0), repeat=len(d))))
    sums = signs @ d
    observed = abs(d.sum())
    p = r6(np.mean(np.abs(sums) >= observed - 1e-9))
    if full:
        n = sum(len(v) for v in diff_by_cluster.values())
        return p, 2 ** len(d), histogram(sums / n)
    return p, 2 ** len(d)


def bootstrap_draws(values_by_cluster, draws=BOOT_DRAWS, seed=BOOT_SEED):
    keys = sorted(values_by_cluster)
    sums = np.array([float(np.sum(values_by_cluster[k])) for k in keys])
    counts = np.array([len(values_by_cluster[k]) for k in keys], dtype=float)
    idx = np.random.default_rng(seed).integers(0, len(keys), size=(draws, len(keys)))
    return sums[idx].sum(1) / counts[idx].sum(1)


def logistic_case_level(cases):
    """Binomial logistic fit of k-correct-of-n per case on one predictor, by IRLS. Quasi-binomial SE."""
    x = np.array([c[0] for c in cases], float)
    k = np.array([c[1] for c in cases], float)
    m = np.array([c[2] for c in cases], float)
    X = np.column_stack([np.ones_like(x), x])
    beta = np.zeros(2)
    for _ in range(100):
        eta = X @ beta
        p = 1 / (1 + np.exp(-eta))
        w = m * p * (1 - p)
        if np.any(w <= 1e-12):
            return None
        z = eta + (k - m * p) / w
        new = np.linalg.solve(X.T @ (w[:, None] * X), X.T @ (w * z))
        if np.max(np.abs(new - beta)) < 1e-10:
            beta = new
            break
        beta = new
    else:
        return None
    p = 1 / (1 + np.exp(-(X @ beta)))
    w = m * p * (1 - p)
    cov = np.linalg.inv(X.T @ (w[:, None] * X))
    pearson = float(np.sum((k - m * p) ** 2 / (m * p * (1 - p))))
    dispersion = max(1.0, pearson / (len(cases) - 2))
    se = sqrt(cov[1, 1] * dispersion)
    if abs(beta[1]) > 10 or se > 10:  # near-separation: estimates are not meaningful
        return None
    return {"slope": float(beta[1]), "se": se, "dispersion": dispersion,
            "p_value": erfc(abs(beta[1] / se) / sqrt(2))}


# ---------------------------------------------------------------- data

def file_sha(path):
    return sha256(path.read_bytes()).hexdigest()


def release_tasks():
    tasks = {}
    for f in sorted(RELEASE.glob("*/task.json")):
        t = json.loads(f.read_text(encoding="utf-8"))
        tasks[t["case_id"]] = t
    return tasks


def release_digest():
    h = sha256()
    for f in sorted(RELEASE.glob("*/task.json")):
        h.update(f.relative_to(ROOT).as_posix().encode() + b"\0" + f.read_bytes())
    return h.hexdigest()


def load_cases():
    w = json.loads(WORKSPACE.read_text(encoding="utf-8"))
    tasks = release_tasks()
    cases = {}
    for c in w["cases"]:
        task = tasks.get(c["case_id"])
        if task is not None and (task["choices"] != c["choices"] or task["answer_index"] != c["answer_index"]
                                 or task.get("process_state") != c.get("process_state")):
            raise SystemExit(f"{c['case_id']}: release task.json disagrees with workspace.json")
        t, p = c.get("telemetry") or {}, c.get("parameters") or {}
        vp = t.get("visible_pixels") or {}
        pixels = [v for cam in vp.values() for v in cam.values()]
        cases[c["case_id"]] = {
            "case_id": c["case_id"], "cluster": c.get("triplet_id") or c.get("cluster_id") or c["case_id"],
            "variant": c["variant"], "route": c["route"], "tier": c["tier"], "seed": c["seed"],
            "choices": c["choices"], "answer_index": c["answer_index"],
            "margin_mm": t.get("margin_mm"), "margin_px": t.get("margin_px"),
            "min_visible_px": min(pixels) if pixels else None,
            "wrist_yaw_deg": p.get("wrist_azimuth_deg"),
            "shortcut_trap": c.get("called_shot_2d_shortcut") is not None,
            "shortcut_index": c["choices"].index(c["called_shot_2d_shortcut"]) if c.get("called_shot_2d_shortcut") else None,
            "mirror_index": c["choices"].index(c["called_shot_chiral_mirror"]) if c.get("called_shot_chiral_mirror") else None,
            "process_state": c.get("process_state"),
            "process_options": task.get("process_state_options") if task else None,
            "answer_text": c["choices"][c["answer_index"]],
            "light_position": p.get("light_position"),
            "max_optical_fit_error_mm": max((v for v in (t.get("optical_fit_error_mm") or {}).values() if v is not None),
                                            default=None),
        }
    return cases


def load_run(folder, cases):
    run = ROOT / "results" / folder
    rows, problems = [], []
    for line in (run / "predictions.jsonl").read_text(encoding="utf-8").splitlines():
        logged = json.loads(line)
        case = cases.get(logged["case_id"])
        if case is None:
            raise SystemExit(f"{folder}: case {logged['case_id']} missing from workspace.json")
        if case["seed"] != logged["seed"] or case["answer_index"] != logged["answer_index"] \
                or case["variant"] != logged["variant"] or case["tier"] != logged["difficulty_level"]:
            raise SystemExit(f"{folder}: case {logged['case_id']} disagrees with workspace.json")
        strict = rescore(logged["raw_response"], case["choices"], logged["shift"], case["answer_index"], False)
        if (strict["valid"], strict["prediction"], strict["correct"]) != \
                (logged["valid_json"], logged["prediction"], logged["correct"]):
            problems.append(f"{logged['case_id']} {logged['condition']} shift {logged['shift']}")
        norm = rescore(logged["raw_response"], case["choices"], logged["shift"], case["answer_index"], True,
                       case["process_state"], case["process_options"])
        norm["pred_text"] = norm.pop("answer_text")
        rows.append({**case, "condition": logged["condition"], "shift": logged["shift"], **norm,
                     "strict_correct": strict["correct"]})
    rows.sort(key=lambda r: (r["condition"], r["case_id"], r["shift"]))
    return rows, problems


# ---------------------------------------------------------------- metrics per model

def acc_cell(rows):
    """Accuracy with Wilson CI on attempts plus a percentile CI from resampling whole question sets."""
    out = cell([r["correct"] for r in rows], [r["cluster"] for r in rows])
    by_cluster = defaultdict(list)
    for r in rows:
        by_cluster[r["cluster"]].append(float(r["correct"]))
    out["cluster_ci"] = list(cluster_bootstrap(by_cluster))
    return out


def triplet_groups(rows):
    groups = defaultdict(dict)
    for r in rows:
        if r["variant"] in TRIPLET:
            groups[r["cluster"], r["shift"]][r["variant"]] = r
    return [(key, g) for key, g in sorted(groups.items()) if set(g) == set(TRIPLET)]


def condition_metrics(rows):
    answerable = [r for r in rows if r["variant"] != OCCLUDED]
    hidden = [r for r in rows if r["variant"] == OCCLUDED]
    out = {"accuracy": acc_cell(rows)}
    out["answerable_accuracy"] = acc_cell(answerable)
    out["valid_reply"] = cell([r["valid"] for r in rows])
    out["by_variant"] = {v: acc_cell([r for r in rows if r["variant"] == v]) for v in VARIANTS
                         if any(r["variant"] == v for r in rows)}
    out["by_route"] = {v: acc_cell([r for r in rows if r["route"] == v]) for v in ROUTES
                       if any(r["route"] == v for r in rows)}
    tiers = sorted({r["tier"] for r in rows})
    out["by_tier"] = {str(t): acc_cell([r for r in rows if r["tier"] == t]) for t in tiers}
    out["by_route_tier"] = {route: {str(t): acc_cell(sel) for t in tiers
                                    if (sel := [r for r in rows if r["route"] == route and r["tier"] == t])}
                            for route in ROUTES if any(r["route"] == route for r in rows)}

    trip = triplet_groups(rows)
    substantive = lambda r: r["valid"] and not r["abstained"]
    out["triplet_consistency"] = cell([all(g[v]["correct"] for v in TRIPLET) for _, g in trip],
                                      [k[0] for k, _ in trip])
    flips = [(k, g) for k, g in trip if substantive(g["base"]) and substantive(g["critical_flip"])]
    out["flip_sensitivity"] = cell([g["base"]["pred_text"] != g["critical_flip"]["pred_text"] for _, g in flips],
                                   [k[0] for k, _ in flips])
    base_right = [(k, g) for k, g in trip if g["base"]["correct"]]
    out["flip_correct_given_base_correct"] = cell(
        [g["critical_flip"]["correct"] and g["base"]["pred_text"] != g["critical_flip"]["pred_text"]
         for _, g in base_right], [k[0] for k, _ in base_right])
    keeps = [(k, g) for k, g in trip if substantive(g["base"]) and substantive(g["nuisance_keep"])]
    out["nuisance_stability"] = cell([g["base"]["pred_text"] == g["nuisance_keep"]["pred_text"] for _, g in keeps],
                                     [k[0] for k, _ in keeps])

    out["abstains_when_hidden"] = cell([r["abstained"] for r in hidden], [r["cluster"] for r in hidden])
    out["guesses_when_hidden"] = cell([r["valid"] and not r["abstained"] for r in hidden], [r["cluster"] for r in hidden])
    out["false_abstention"] = cell([r["abstained"] for r in answerable], [r["cluster"] for r in answerable])

    per_case = defaultdict(list)
    for r in rows:
        per_case[r["case_id"]].append(r)
    complete = [obs for _, obs in sorted(per_case.items()) if len(obs) >= 2]
    all_valid = [obs for obs in complete if all(o["valid"] for o in obs)]
    out["rotation_consistency"] = cell(
        [len({"__abstain__" if o["abstained"] else o["pred_text"] for o in obs}) == 1 for obs in all_valid],
        [obs[0]["cluster"] for obs in all_valid])
    out["right_in_every_rotation"] = cell([all(o["correct"] for o in obs) for obs in complete],
                                         [obs[0]["cluster"] for obs in complete])
    out["by_rotation"] = {str(s): acc_cell([r for r in rows if r["shift"] == s]) for s in sorted({r["shift"] for r in rows})}
    out["by_route_variant"] = {route: {v: acc_cell(sel) for v in VARIANTS
                                       if (sel := [r for r in rows if r["route"] == route and r["variant"] == v])}
                               for route in ROUTES if any(r["route"] == route for r in rows)}
    out["collapse"] = cell([g["base"]["pred_text"] == g["critical_flip"]["pred_text"] == g["nuisance_keep"]["pred_text"]
                            for _, g in trip if all(substantive(g[v]) for v in TRIPLET)])
    out["answered"] = cell([substantive(r) for r in rows])
    out["abstained_any"] = cell([r["abstained"] for r in rows])
    out.update(deep_metrics(rows, trip))
    return out


def chi2_sf_df3(x):
    """Survival function of the chi-square distribution with 3 degrees of freedom (closed form)."""
    return erfc(sqrt(x / 2)) + sqrt(2 * x / pi) * exp(-x / 2)


def deep_metrics(rows, trip):
    """Confidence, mistakes, letter position, intermediate check and per-attempt codes for one condition."""
    out = {}
    valid = [r for r in rows if r["confidence"] is not None]
    answered = [r for r in rows if r["valid"] and not r["abstained"]]

    # Calibration, same binning as evaluator/proof_metrics.py (10 bins, min(int(conf*10), 9)).
    bins = [{"n": 0, "right": 0, "conf_sum": 0.0} for _ in range(10)]
    for r in valid:
        b = bins[min(int(r["confidence"] * 10), 9)]
        b["n"] += 1
        b["right"] += int(r["correct"])
        b["conf_sum"] += r["confidence"]
    ece_num = sum(abs(b["right"] - b["conf_sum"]) for b in bins)
    out["calibration"] = {
        "bins": [{"low": i / 10, "high": (i + 1) / 10, "n": b["n"], "right": b["right"],
                  "accuracy": r6(b["right"] / b["n"]) if b["n"] else None,
                  "mean_confidence": r6(b["conf_sum"] / b["n"]) if b["n"] else None,
                  "low_sample": b["n"] < LOW_SAMPLE} for i, b in enumerate(bins)],
        "ece": {"k": r6(ece_num), "n": len(valid), "rate": r6(ece_num / len(valid)) if valid else None},
        "brier": r6(sum((r["confidence"] - r["correct"]) ** 2 for r in valid) / len(valid)) if valid else None,
        "mean_confidence_right": r6(np.mean([r["confidence"] for r in valid if r["correct"]])) if any(r["correct"] for r in valid) else None,
        "mean_confidence_wrong": r6(np.mean([r["confidence"] for r in valid if not r["correct"]])) if any(not r["correct"] for r in valid) else None,
        "auroc": auroc([r["confidence"] for r in valid if r["correct"]], [r["confidence"] for r in valid if not r["correct"]]),
        "hist_right": [sum(1 for r in valid if r["correct"] and min(int(r["confidence"] * 10), 9) == i) for i in range(10)],
        "hist_wrong": [sum(1 for r in valid if not r["correct"] and min(int(r["confidence"] * 10), 9) == i) for i in range(10)],
    }
    high = [r for r in valid if r["confidence"] >= 0.8]
    out["high_confidence_error"] = cell([not r["correct"] for r in high])

    # Risk-coverage: answer only when confidence is at least t; accuracy among the answers kept.
    curve = []
    for t in sorted({r["confidence"] for r in answered}, reverse=True):
        kept = [r for r in answered if r["confidence"] >= t]
        curve.append({"threshold": r6(t), "coverage": r6(len(kept) / len(rows)), "kept": len(kept),
                      "right": sum(r["correct"] for r in kept), "accuracy": r6(sum(r["correct"] for r in kept) / len(kept))})
    out["risk_coverage"] = curve

    # What was answered against what was true.
    preds = ("A", "B", "SAME_WITHIN_25_MM", ABSTAIN, "UNREADABLE")
    truths = [t for t in ("A", "B", ABSTAIN) if any(r["answer_text"] == t for r in rows)]
    conf_m = {t: {p: 0 for p in preds} for t in truths}
    for r in rows:
        conf_m[r["answer_text"]][r["pred_text"] if r["valid"] else "UNREADABLE"] += 1
    out["confusion"] = {"rows": truths, "cols": list(preds), "counts": conf_m}

    wrong = [r for r in rows if not r["correct"]]
    kinds = {"wrong_ball": 0, "said_same": 0, "said_cannot_tell": 0, "guessed_when_hidden": 0, "unreadable": 0}
    for r in wrong:
        if not r["valid"]:
            kinds["unreadable"] += 1
        elif r["answer_text"] == ABSTAIN:
            kinds["guessed_when_hidden"] += 1
        elif r["abstained"]:
            kinds["said_cannot_tell"] += 1
        elif r["pred_text"] == "SAME_WITHIN_25_MM":
            kinds["said_same"] += 1
        else:
            kinds["wrong_ball"] += 1
    out["error_types"] = {"n_wrong": len(wrong), "n": len(rows), "counts": kinds}

    # Called shots: among answered errors where a preregistered trap exists, how often the trap answer was chosen.
    for name, key in (("shortcut_capture", "shortcut_index"), ("mirror_capture", "mirror_index")):
        elig = [r for r in rows if r[key] is not None and not r["correct"] and r["valid"] and not r["abstained"]]
        out[name] = cell([r["prediction"] == r[key] for r in elig])

    # Letter position: which displayed letter the model picked, and accuracy by where the right answer was shown.
    letters = [r["letter"] for r in rows if r["letter"] is not None]
    counts = {L: letters.count(L) for L in "ABCD"}
    n_l = len(letters)
    chi2 = sum((c - n_l / 4) ** 2 / (n_l / 4) for c in counts.values()) if n_l else None
    out["letter_choice"] = {"counts": counts, "n": n_l, "chi2": r6(chi2),
                            "p_uniform": r6(chi2_sf_df3(chi2)) if n_l else None,
                            "literal_cannot_determine": sum(1 for r in rows if r["valid"] and r["letter"] is None)}
    out["by_truth_letter"] = {L: acc_cell(sel) for L in "ABCD" if (sel := [r for r in rows if r["truth_letter"] == L])}

    # Intermediate check ("which ball is higher in the world"), asked alongside every answer.
    exp_rows = [r for r in rows if r["process_expected"]]
    grid = {"right_right": 0, "right_wrong": 0, "right_missing": 0, "wrong_right": 0, "wrong_wrong": 0, "wrong_missing": 0}
    for r in exp_rows:
        a = "right" if r["correct"] else "wrong"
        b = "right" if r["process_correct"] else ("wrong" if r["process_comparable"] else "missing")
        grid[f"{a}_{b}"] += 1
    out["process_grid"] = {"n": len(exp_rows), "counts": grid}
    elig = [r for r in exp_rows if r["correct"]]
    out["process_missing_when_right"] = cell([not r["process_comparable"] for r in elig])
    elig = [r for r in elig if r["process_comparable"]]
    out["right_answer_wrong_check"] = cell([not r["process_correct"] for r in elig])
    out["process_accuracy"] = cell([r["process_correct"] for r in exp_rows])

    # The 8 right/wrong patterns over (original, one thing changed, lights changed).
    pats = {a + b + c: 0 for a in "RW" for b in "RW" for c in "RW"}
    for _, g in trip:
        pats["".join("R" if g[v]["correct"] else "W" for v in TRIPLET)] += 1
    out["triplet_patterns"] = {"n": len(trip), "counts": pats}

    # One code per attempt: R right, W wrong ball, S said same, C said cannot tell, H named a ball when hidden, X unreadable.
    codes = defaultdict(lambda: ["-"] * 4)
    for r in rows:
        codes[r["case_id"]][r["shift"]] = attempt_code(r)
    out["attempts"] = {k: "".join(v) for k, v in sorted(codes.items())}
    return out


def attempt_code(r):
    if r["correct"]:
        return "R"
    if not r["valid"]:
        return "X"
    if r["answer_text"] == ABSTAIN:
        return "H"
    if r["abstained"]:
        return "C"
    return "S" if r["pred_text"] == "SAME_WITHIN_25_MM" else "W"


def auroc(pos, neg):
    """Probability that a right answer carries higher confidence than a wrong one (ties count half)."""
    if not pos or not neg:
        return None
    wins = sum((p > q) + 0.5 * (p == q) for p in pos for q in neg)
    return r6(wins / (len(pos) * len(neg)))


def paired_test(rows, a, b):
    """Matched case x rotation pairs: condition a vs condition b."""
    ra = {(r["case_id"], r["shift"]): r for r in rows if r["condition"] == a}
    rb = {(r["case_id"], r["shift"]): r for r in rows if r["condition"] == b}
    keys = sorted(set(ra) & set(rb))
    both = sum(ra[k]["correct"] and rb[k]["correct"] for k in keys)
    a_only = sum(ra[k]["correct"] and not rb[k]["correct"] for k in keys)
    b_only = sum(rb[k]["correct"] and not ra[k]["correct"] for k in keys)
    neither = len(keys) - both - a_only - b_only
    diff_by_cluster = defaultdict(list)
    for k in keys:
        diff_by_cluster[ra[k]["cluster"]].append(int(ra[k]["correct"]) - int(rb[k]["correct"]))
    n = len(keys)
    p_mc = mcnemar_exact(a_only, b_only)
    p_perm, n_perm, null_hist = cluster_signflip(diff_by_cluster, full=True)
    acc_a, acc_b = (both + a_only) / n, (both + b_only) / n
    return {
        "a": a, "b": b, "n_pairs": n, "n_question_sets": len(diff_by_cluster), "low_sample": n < LOW_SAMPLE,
        "both_right": both, "only_a_right": a_only, "only_b_right": b_only, "both_wrong": neither,
        "accuracy_a": r6(acc_a), "accuracy_b": r6(acc_b), "difference": r6(acc_a - acc_b),
        "difference_cluster_bootstrap_ci": list(cluster_bootstrap(diff_by_cluster)),
        "discordant_odds_ratio": r6(a_only / b_only) if b_only else None,
        "mcnemar_exact_p": r6(p_mc),
        "cluster_permutation_p": p_perm, "cluster_permutation_assignments": n_perm,
        "conservative_p": r6(max(p_mc, p_perm)),
        "null_histogram": null_hist,
        "bootstrap_histogram": histogram(bootstrap_draws(diff_by_cluster)) if len(diff_by_cluster) > 1 else None,
    }


def composition(sel):
    puzzles = {r["case_id"]: r for r in sel}.values()
    out = {"variants": {}, "routes": {}}
    for r in puzzles:
        out["variants"][r["variant"]] = out["variants"].get(r["variant"], 0) + 1
        out["routes"][r["route"]] = out["routes"].get(r["route"], 0) + 1
    return {k: dict(sorted(v.items())) for k, v in out.items()}


def binned(name, sel, **extra):
    return {"label": name, **extra, "n_puzzles": len({r["case_id"] for r in sel}), **acc_cell(sel),
            "made_of": composition(sel)}


def factor_bins(rows):
    """Accuracy on answerable puzzles split by scene settings, for one model and condition."""
    answerable = [r for r in rows if r["variant"] != OCCLUDED]
    out = {}
    for key, (edges, unit, label) in BINS.items():
        bounds = [None, *edges, None]
        bins = []
        for lo, hi in zip(bounds[:-1], bounds[1:]):
            sel = [r for r in answerable if r[key] is not None and (lo is None or r[key] >= lo) and (hi is None or r[key] < hi)]
            name = (f"under {lo if lo is not None else hi:g} {unit}" if lo is None
                    else f"{lo:g} {unit} or more" if hi is None else f"{lo:g} to {hi:g} {unit}")
            bins.append(binned(name, sel, low=lo, high=hi))
        out[key] = {"label": label, "bins": bins}
    tiers = sorted({r["tier"] for r in answerable})
    out["tier"] = {"label": "Difficulty tier set by the factory", "bins": [
        binned(f"Tier {t}", sel) for t in tiers if (sel := [r for r in answerable if r["tier"] == t])]}
    out["shortcut_trap"] = {"label": "Whether a naive flat reading of the picture points to the wrong ball", "bins": [
        binned(name, sel) for name, flag in (("No trap", False), ("Trap: the flat reading is wrong", True))
        if (sel := [r for r in answerable if r["shortcut_trap"] == flag])],
        "note": "The trap is the factory's preregistered 2D-shortcut answer (called_shot_2d_shortcut)."}
    wrist = [r for r in answerable if r["route"] == "wrist_horizontal_order" and r["wrist_yaw_deg"] is not None]
    out["wrist_yaw_sign"] = {"label": "Wrist camera turned left or right (left/right puzzles only)", "bins": [
        binned(name, sel)
        for name, test in (("Turned left (negative yaw)", lambda y: y < 0), ("Turned right (positive yaw)", lambda y: y > 0))
        if (sel := [r for r in wrist if test(r["wrist_yaw_deg"])])]}
    yaws = sorted({abs(r["wrist_yaw_deg"]) for r in wrist})
    out["wrist_yaw_abs"] = {"label": "How far the wrist camera is turned (left/right puzzles only)", "bins": [
        binned(f"{y:g} degrees", sel)
        for y in yaws if (sel := [r for r in wrist if abs(r["wrist_yaw_deg"]) == y])]}
    tier_of_yaw = defaultdict(set)
    for r in wrist:
        tier_of_yaw[abs(r["wrist_yaw_deg"])].add(r["tier"])
    out["wrist_yaw_abs"]["confounded_with_tier"] = all(len(v) == 1 for v in tier_of_yaw.values()) and \
        len({next(iter(v)) for v in tier_of_yaw.values()}) == len(tier_of_yaw)
    return out


def ranks(values):
    order = sorted(range(len(values)), key=lambda i: values[i])
    out = [0.0] * len(values)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and values[order[j + 1]] == values[order[i]]:
            j += 1
        for k in range(i, j + 1):
            out[order[k]] = (i + j) / 2 + 1
        i = j + 1
    return np.array(out)


def spearman(rows, key, draws=10000, seed=BOOT_SEED):
    """Per answerable puzzle: setting value against share of the 4 orders answered right."""
    per = defaultdict(list)
    for r in rows:
        if r["variant"] != OCCLUDED and r[key] is not None:
            per[r["case_id"]].append(r)
    pts = [(obs[0][key], sum(o["correct"] for o in obs) / len(obs)) for _, obs in sorted(per.items())]
    if len(pts) < 10:
        return {"n_puzzles": len(pts), "rho": None, "p_value": None}
    x, y = ranks([a for a, _ in pts]), ranks([b for _, b in pts])
    if np.std(x) == 0 or np.std(y) == 0:
        return {"n_puzzles": len(pts), "rho": None, "p_value": None, "note": "One of the two does not vary."}
    rho = float(np.corrcoef(x, y)[0, 1])
    rng = np.random.default_rng(seed)
    perm = np.array([np.corrcoef(x, rng.permutation(y))[0, 1] for _ in range(draws)])
    p = (np.sum(np.abs(perm) >= abs(rho) - 1e-12) + 1) / (draws + 1)
    return {"n_puzzles": len(pts), "rho": r6(rho), "p_value": r6(p), "permutation_draws": draws,
            "points": [{"x": r6(a), "y": r6(b)} for a, b in pts]}


def logistic_margin(rows):
    answerable = [r for r in rows if r["variant"] != OCCLUDED and r["margin_mm"] is not None]
    per_case = defaultdict(list)
    for r in answerable:
        per_case[r["case_id"]].append(r)
    cases = [(obs[0]["margin_mm"] / 10.0, sum(o["correct"] for o in obs), len(obs)) for _, obs in sorted(per_case.items())]
    right = sum(c[1] for c in cases)
    wrong = sum(c[2] for c in cases) - right
    base = {"predictor": "margin_mm per 10 mm", "n_puzzles": len(cases), "n_attempts": right + wrong,
            "n_right": right, "n_wrong": wrong, "fit": None}
    if len(cases) < 20 or min(right, wrong) < 10:
        base["skipped"] = "Too few puzzles or too few right/wrong answers (needs 20 puzzles and 10 of each)."
        return base
    fit = logistic_case_level(cases)
    if fit is None:
        base["skipped"] = "The fit did not converge or the data separate perfectly."
        return base
    lo, hi = fit["slope"] - Z95 * fit["se"], fit["slope"] + Z95 * fit["se"]
    base["fit"] = {"odds_ratio_per_10mm": r6(np.exp(fit["slope"])), "ci_low": r6(np.exp(lo)), "ci_high": r6(np.exp(hi)),
                   "p_value": r6(fit["p_value"]), "dispersion": r6(fit["dispersion"]),
                   "note": "One predictor, not adjusted for skill. Fit on per-puzzle counts (right out of 4 rotations), "
                           "standard error inflated by the Pearson dispersion when above 1."}
    return base


def model_agreement(rows_a, rows_b):
    """Two models on the same attempts: who is right where, Cohen's kappa, and an exact McNemar test."""
    out = {}
    for cond in CONDITIONS:
        a = {(r["case_id"], r["shift"]): r for r in rows_a if r["condition"] == cond}
        b = {(r["case_id"], r["shift"]): r for r in rows_b if r["condition"] == cond}
        keys = sorted(set(a) & set(b))
        n = len(keys)
        both = sum(a[k]["correct"] and b[k]["correct"] for k in keys)
        a_only = sum(a[k]["correct"] and not b[k]["correct"] for k in keys)
        b_only = sum(b[k]["correct"] and not a[k]["correct"] for k in keys)
        neither = n - both - a_only - b_only
        po = (both + neither) / n
        pa, pb = (both + a_only) / n, (both + b_only) / n
        pe = pa * pb + (1 - pa) * (1 - pb)
        same = sum(attempt_code(a[k]) == attempt_code(b[k]) and (a[k]["pred_text"] == b[k]["pred_text"]) for k in keys)
        diff_by_cluster = defaultdict(list)
        for k in keys:
            diff_by_cluster[a[k]["cluster"]].append(int(a[k]["correct"]) - int(b[k]["correct"]))
        p_perm, _ = cluster_signflip(diff_by_cluster)
        out[cond] = {"n_pairs": n, "both_right": both, "only_first_right": a_only, "only_second_right": b_only,
                     "both_wrong": neither, "agreement_on_correctness": r6(po),
                     "kappa": r6((po - pe) / (1 - pe)) if pe < 1 else None,
                     "same_answer": cell([attempt_code(a[k]) == attempt_code(b[k]) and a[k]["pred_text"] == b[k]["pred_text"] for k in keys]),
                     "mcnemar_exact_p": r6(mcnemar_exact(a_only, b_only)), "cluster_permutation_p": p_perm}
    return out


def puzzle_table(cases):
    out = []
    for cid, c in sorted(cases.items(), key=lambda kv: (kv[1]["variant"] == "unanswerable_occluded", kv[1]["cluster"],
                                                        VARIANTS.index(kv[1]["variant"]))):
        out.append({"case_id": cid, "question_set": c["cluster"], "variant": c["variant"], "route": c["route"],
                    "tier": c["tier"], "answer": c["answer_text"], "margin_mm": c["margin_mm"], "margin_px": c["margin_px"],
                    "min_visible_px": c["min_visible_px"], "wrist_yaw_deg": c["wrist_yaw_deg"],
                    "shortcut_trap": c["shortcut_trap"], "max_optical_fit_error_mm": c["max_optical_fit_error_mm"]})
    return out


def lighting_shift(cases, rows):
    """Per question set: how far the light moved in the lights-only version, and how often the answer was kept."""
    by_set = defaultdict(dict)
    for c in cases.values():
        by_set[c["cluster"]][c["variant"]] = c
    out = []
    for cluster, vs in sorted(by_set.items()):
        if "base" not in vs or "nuisance_keep" not in vs:
            continue
        move = float(np.linalg.norm(np.array(vs["nuisance_keep"]["light_position"]) - np.array(vs["base"]["light_position"])))
        groups = [g for (cl, _), g in triplet_groups(rows) if cl == cluster]
        comp = [g for g in groups if all(g[v]["valid"] and not g[v]["abstained"] for v in ("base", "nuisance_keep"))]
        out.append({"question_set": cluster, "light_move_m": r6(move), "comparable": len(comp),
                    "kept": sum(g["base"]["pred_text"] == g["nuisance_keep"]["pred_text"] for g in comp),
                    "right_both": sum(g["base"]["correct"] and g["nuisance_keep"]["correct"] for g in groups),
                    "n": len(groups)})
    return out


def difficulty_ranking(models):
    front = [m for m in models if m["group"] == "frontier"]
    totals = defaultdict(lambda: {"right": 0, "n": 0, "by": {}})
    for m in front:
        for cond in CONDITIONS:
            for cid, codes in m["conditions"][cond]["attempts"].items():
                t = totals[cid]
                k = codes.count("R")
                t["right"] += k
                t["n"] += len(codes.replace("-", ""))
                t["by"][f"{m['key']}:{cond}"] = k
    rows = [{"case_id": cid, "right": t["right"], "n": t["n"], "rate": r6(t["right"] / t["n"]), "by": t["by"]}
            for cid, t in totals.items()]
    return sorted(rows, key=lambda r: (r["rate"], r["case_id"]))


# ---------------------------------------------------------------- comparison with stored metrics

STORED = [  # (our metric path, stored scope, stored metric)
    (("accuracy",), "all_attempts", "accuracy"),
    (("valid_reply",), "all_attempts", "valid_json_rate"),
    (("abstains_when_hidden",), "all_attempts", "occluded_explicit_abstention"),
    (("guesses_when_hidden",), "all_attempts", "occluded_hallucination"),
    (("triplet_consistency",), "all_triplets", "triplet_consistency"),
    (("flip_sensitivity",), "all_triplets", "critical_answer_change"),
    (("flip_correct_given_base_correct",), "all_triplets", "flip_rel_given_correct_base"),
    (("nuisance_stability",), "all_triplets", "nuisance_invariance"),
    (("rotation_consistency",), "case_all_shifts", "permutation_invariance"),
    (("right_in_every_rotation",), "case_all_shifts", "permutation_robust_accuracy"),
    (("answered",), "all_attempts", "substantive_answer_rate"),
    (("abstained_any",), "all_attempts", "explicit_abstention_rate"),
    (("collapse",), "all_triplets", "collapse"),
    (("calibration", "ece"), "all_attempts", "ece_all_valid_confidence"),
    (("high_confidence_error",), "all_attempts", "high_confidence_error_among_high_confidence"),
    (("right_answer_wrong_check",), "all_attempts", "cvmr_given_correct_and_comparable"),
    (("process_missing_when_right",), "all_attempts", "process_missing_given_correct_eligible"),
    (("shortcut_capture",), "all_attempts", "shortcut_capture_among_answered_errors"),
    (("mirror_capture",), "all_attempts", "mirror_capture_among_answered_errors"),
]


def stored_checks(folder, conditions, strict_conditions):
    run = ROOT / "results" / folder
    out = []
    for fname, ours, label in (("fence_sensitivity.json", conditions, "normalized"),
                               ("model_metrics.json", strict_conditions, "strict")):
        stored = {(m["condition"], m["scope"], m["metric"]): m for m in json.loads((run / fname).read_text(encoding="utf-8"))["metrics"]}
        for cond in CONDITIONS:
            for path, scope, metric in STORED:
                s = stored.get((cond, scope, metric))
                mine = ours[cond]
                for p in path:
                    mine = mine[p]
                if s is None:
                    continue
                k, n = float(s["numerator"]), int(s["denominator"])
                out.append({"file": f"results/{folder}/{fname}", "scoring": label, "condition": cond,
                            "metric": metric, "stored": [k, n], "recomputed": [mine["k"], mine["n"]],
                            "match": abs(k - mine["k"]) < 1e-6 and n == mine["n"]})
    return out


# ---------------------------------------------------------------- plain-language takeaways (computed, not assumed)

def half_up(x):
    return floor(x + 0.5 + 1e-9)


def pct(x):
    return f"{half_up(100 * x):d}%"


def frac(c):
    return f"{c['k']} of {c['n']}"


def p_sentence(p):
    for limit, words in ((0.001, "less than 1 time in 1,000"), (0.01, None), (0.05, None)):
        if p < limit:
            return words or f"fewer than {ceil(p * 1000)} times in 1,000"
    return f"about {max(1, round(p * 100))} times in 100"


def overlap(a, b):
    """Do two accuracy ranges overlap? Uses the question-set bootstrap range when both have one."""
    ra = a["cluster_ci"] if a.get("cluster_ci") and None not in a["cluster_ci"] else [a["ci_low"], a["ci_high"]]
    rb = b["cluster_ci"] if b.get("cluster_ci") and None not in b["cluster_ci"] else [b["ci_low"], b["ci_high"]]
    if None in ra or None in rb:
        return True
    return ra[0] <= rb[1] and rb[0] <= ra[1]


def dominant(bin_, skip_routes=False):
    """Name the puzzle type that makes up at least 75% of a bin, if one does."""
    n = bin_["n_puzzles"]
    groups = (("variants", VARIANT_LABELS),) + (() if skip_routes else (("routes", ROUTE_LABELS),))
    for group, labels in groups:
        for key, count in bin_["made_of"][group].items():
            if n >= 2 and count / n >= 0.75:
                return f"{count} of its {n} puzzles are \u201c{labels[key]}\u201d"
    return None


SETTING_PHRASES = {
    "margin_mm": lambda b: f"the balls are {b} apart",
    "margin_px": lambda b: f"the gap in the picture is {b}",
    "min_visible_px": lambda b: f"the less visible ball covers {b}",
    "tier": lambda b: f"the puzzle is {b.lower()}",
    "wrist_yaw_sign": lambda b: f"the wrist camera is {b[0].lower() + b[1:]}",
    "shortcut_trap": lambda b: "a naive flat reading points to the wrong ball" if b.startswith("Trap") else "there is no trap",
}
SETTING_FACTORS = ("margin_mm", "margin_px", "min_visible_px", "tier", "wrist_yaw_sign", "shortcut_trap")


COND_PHRASE = {"visual": "With camera pictures", "blueprint": "With the blueprint", "blind": "With no picture"}


def condition_takeaways(front, cond):
    out, lead = {}, COND_PHRASE[cond]

    parts = []
    for m in front:
        cells = m["conditions"][cond]["by_variant"]
        worst = min(cells, key=lambda v: (cells[v]["rate"], v))
        best = max(cells, key=lambda v: (cells[v]["rate"], v))
        parts.append(f"{m['name']} is weakest on \u201c{VARIANT_LABELS[worst]}\u201d "
                     f"({pct(cells[worst]['rate'])}, {frac(cells[worst])}) and strongest on "
                     f"\u201c{VARIANT_LABELS[best]}\u201d ({pct(cells[best]['rate'])}, {frac(cells[best])}).")
    out["heatmap"] = f"{lead}: " + " ".join(parts)

    parts = []
    for m in front:
        rt = m["conditions"][cond]["by_route"]
        a, b = rt["wrist_horizontal_order"], rt["world_height_order"]
        verdict = "the ranges overlap, so neither is clearly harder" if overlap(a, b) else "the ranges do not overlap"
        parts.append(f"{m['name']} scores {pct(a['rate'])} on left/right and {pct(b['rate'])} on height ({verdict}).")
    out["skills"] = (f"{lead}: " + " ".join(parts) +
                     " Each difficulty tier holds one question set per skill, so a single tier cell rests on one scene.")

    parts = []
    for m in front:
        c = m["conditions"][cond]
        tc, fs, ns = c["triplet_consistency"], c["flip_sensitivity"], c["nuisance_stability"]
        text = f"{m['name']} gets all three versions of a question set right {pct(tc['rate'])} of the time ({frac(tc)})"
        if fs["n"]:
            text += (f"; when the scene changes so the answer should flip, it changes its answer {pct(fs['rate'])} "
                     f"of the time ({frac(fs)}), and it keeps its answer under new lighting {pct(ns['rate'])} ({frac(ns)}).")
        else:
            text += "; it gave no direct answers to compare across versions."
        parts.append(text)
    out["steadiness"] = f"{lead}: " + " ".join(parts)

    parts = []
    for m in front:
        fb = m["factors"][cond]
        usable = {k: [b for b in fb[k]["bins"] if b["n"] >= LOW_SAMPLE] for k in SETTING_FACTORS}
        rates = [b["rate"] for k in SETTING_FACTORS for b in usable[k]]
        if max(rates) - min(rates) < 1e-9:
            parts.append(f"{m['name']} scores {pct(rates[0])} in every setting, so no setting stands out.")
            continue
        rate, key, b = min(((b["rate"], k, b) for k in SETTING_FACTORS for b in usable[k]),
                           key=lambda o: (o[0], o[1], o[2]["label"]))
        text = (f"{m['name']} does worst when {SETTING_PHRASES[key](b['label'])}: "
                f"{pct(rate)} ({frac(b)}, {b['n_puzzles']} puzzles)")
        dom = dominant(b, skip_routes=key.startswith("wrist_yaw"))
        text += f"; {dom}, so the setting and the puzzle type are tangled." if dom else "."
        trap = {x["label"].startswith("Trap"): x for x in fb["shortcut_trap"]["bins"]}
        if True in trap and False in trap:
            t, f = trap[True], trap[False]
            text += (f" Where a naive flat reading points to the wrong ball it is right {pct(t['rate'])} ({frac(t)}), "
                     f"against {pct(f['rate'])} ({frac(f)}) elsewhere"
                     + (" (ranges overlap)." if overlap(t, f) else " (ranges do not overlap)."))
        parts.append(text)
    out["settings"] = f"{lead}: " + " ".join(parts)
    if cond == "blind":
        out["settings"] += " No picture was shown here, so any gap between settings can only be chance."
    return out


AGREEMENT, RANKING = [None], [None]  # set in main before takeaways are written
LETTER_POS = {"A": "first", "B": "second", "C": "third", "D": "fourth"}


def deep_takeaways(front, cond, agreement, ranking):
    out, lead = {}, COND_PHRASE[cond]
    parts = []
    for m in front:
        cal = m["conditions"][cond]["calibration"]
        if cal["auroc"] is None:
            parts.append(f"{m['name']} gave no mix of right and wrong answers to compare.")
            continue
        sep = ("its confidence does separate right from wrong" if cal["auroc"] >= 0.6
               else "its confidence says almost nothing about whether it is right")
        parts.append(f"{m['name']} averages {pct(cal['mean_confidence_right'] or 0)} confidence when right and "
                     f"{pct(cal['mean_confidence_wrong'] or 0)} when wrong, so {sep} (AUROC {cal['auroc']:.2f}, "
                     f"calibration error {cal['ece']['rate']:.2f}).")
    out["calibration"] = f"{lead}: " + " ".join(parts)

    parts = []
    for m in front:
        hc = m["conditions"][cond]["high_confidence_error"]
        parts.append(f"{m['name']} is wrong on {frac(hc)} answers it gave with at least 80% confidence ({pct(hc['rate'])})."
                     if hc["n"] else f"{m['name']} never stated 80% confidence or more.")
    out["confidence_hist"] = f"{lead}: " + " ".join(parts)

    parts = []
    for m in front:
        curve = m["conditions"][cond]["risk_coverage"]
        if len(curve) < 2:
            parts.append(f"{m['name']} gives too few distinct confidence levels to trade coverage for accuracy.")
            continue
        top, full = curve[0], curve[-1]
        mid = next((c for c in curve if c["coverage"] >= 0.5), full)
        parts.append(f"Keeping only {m['name']}'s most confident answers ({pct(mid['coverage'])} of questions), it would be right "
                     f"{pct(mid['accuracy'])} of the time, against {pct(full['accuracy'])} over all its direct answers.")
    out["risk_coverage"] = f"{lead}: " + " ".join(parts)

    parts = []
    for m in front:
        e = m["conditions"][cond]["error_types"]
        if not e["n_wrong"]:
            continue
        top = max(e["counts"], key=lambda k: (e["counts"][k], k))
        names = {"wrong_ball": "picking the wrong ball", "said_same": "saying the balls are level",
                 "said_cannot_tell": "saying \u201ccannot tell\u201d on a puzzle it could answer",
                 "guessed_when_hidden": "naming a ball when one is hidden", "unreadable": "unreadable replies"}
        parts.append(f"{m['name']}: {e['counts'][top]} of its {e['n_wrong']} mistakes come from {names[top]}.")
    out["errors"] = f"{lead}: " + " ".join(parts)

    parts = []
    for m in front:
        lc = m["conditions"][cond]["letter_choice"]
        bt = m["conditions"][cond]["by_truth_letter"]
        if not lc["n"]:
            continue
        lo = min(lc["counts"], key=lambda k: (lc["counts"][k], k))
        hi = max(lc["counts"], key=lambda k: (lc["counts"][k], k))
        worst = min(bt, key=lambda k: (bt[k]["rate"], k))
        if lc["p_uniform"] < 0.01:
            parts.append(f"{m['name']} favours some answer slots: it picks the {LETTER_POS[hi]} letter {lc['counts'][hi]} times "
                         f"and the {LETTER_POS[lo]} only {lc['counts'][lo]} times out of {lc['n']} (chance would give {lc['n'] // 4} each, "
                         f"p = {lc['p_uniform']:.2g}). When the right answer sits {LETTER_POS[worst]} it is right {frac(bt[worst])}.")
        else:
            parts.append(f"{m['name']} spreads its picks evenly over the four slots (p = {lc['p_uniform']:.2g}).")
    out["letters"] = f"{lead}: " + " ".join(parts)

    parts = []
    for m in front:
        c = m["conditions"][cond]
        rw = c["right_answer_wrong_check"]
        if rw["n"]:
            parts.append(f"When {m['name']} gets the answer right, its own \u201cwhich ball is higher\u201d check is wrong "
                         f"{pct(rw['rate'])} of the time ({frac(rw)}).")
        else:
            parts.append(f"{m['name']} gave no checkable intermediate answers here.")
    out["process"] = f"{lead}: " + " ".join(parts)

    parts = []
    for m in front:
        tp = m["conditions"][cond]["triplet_patterns"]
        top = max(tp["counts"], key=lambda k: (tp["counts"][k], k))
        desc = {"R": "right", "W": "wrong"}
        parts.append(f"{m['name']}'s most common pattern is {desc[top[0]]} on the original, {desc[top[1]]} after the change, "
                     f"{desc[top[2]]} under new lighting ({tp['counts'][top]} of {tp['n']}).")
    out["patterns"] = f"{lead}: " + " ".join(parts)

    ag = agreement["by_condition"][cond]
    out["agreement"] = (f"{lead}: both models are right on {ag['both_right']} of {ag['n_pairs']} attempts and both wrong on "
                        f"{ag['both_wrong']}; Sonnet alone is right on {ag['only_first_right']}, Haiku alone on {ag['only_second_right']}. "
                        f"Agreement beyond chance (kappa) is {ag['kappa']:.2f}"
                        + (", so they tend to fail on different questions." if ag["kappa"] is not None and ag["kappa"] < 0.2 else "."))

    parts = []
    names = {"margin_mm": "the gap in mm", "margin_px": "the gap in pixels", "min_visible_px": "how visible the balls are"}
    for m in front:
        sps = {k: v for k, v in m["spearman"][cond].items() if v["rho"] is not None}
        if not sps:
            continue
        key = min(sps, key=lambda k: (sps[k]["p_value"], k))
        sp = sps[key]
        adj = min(1.0, sp["p_value"] * len(sps))
        parts.append(f"{m['name']}: of the {len(sps)} settings tested, the strongest link is with {names[key]}, rank correlation "
                     f"{sp['rho']:.2f} (p = {adj:.2g} after allowing for {len(sps)} tries, {sp['n_puzzles']} puzzles)"
                     + ("." if adj < 0.05 else ", which could be chance."))
    out["scatter"] = f"{lead}: " + (" ".join(parts) if parts else "no setting varies with accuracy here.")

    parts = []
    for m in front:
        rows = m["lighting"][cond]
        comp = sum(r["comparable"] for r in rows)
        kept = sum(r["kept"] for r in rows)
        worst = min(rows, key=lambda r: (r["kept"] / r["comparable"] if r["comparable"] else 2, r["question_set"]))
        if comp:
            parts.append(f"{m['name']} keeps its answer {kept} of {comp} times; its least steady set is {worst['question_set']} "
                         f"({worst['kept']} of {worst['comparable']}).")
    moves = {r["light_move_m"] for m in front for r in m["lighting"][cond]}
    tail = f" The light moved {next(iter(moves)):.2f} m in every set, so distance cannot explain the differences." if len(moves) == 1 else ""
    out["lighting"] = f"{lead}: " + " ".join(parts) + tail

    parts = []
    for m in front:
        c = m["conditions"][cond]
        rot = c["by_rotation"]
        if not rot:
            continue
        lo = min(rot, key=lambda k: (rot[k]["rate"], k))
        hi = max(rot, key=lambda k: (rot[k]["rate"], -int(k)))
        rc = c["rotation_consistency"]
        spread = (f"is right on {rot[lo]['k']} of {rot[lo]['n']} in every order" if rot[lo]["k"] == rot[hi]["k"] else
                  f"ranges from {rot[lo]['k']} of {rot[lo]['n']} right (order {int(lo) + 1}) to "
                  f"{rot[hi]['k']} of {rot[hi]['n']} (order {int(hi) + 1})")
        parts.append(f"{m['name']} {spread}, and gives the same answer in all 4 orders on {rc['k']} of {rc['n']} puzzles.")
    out["rotation"] = f"{lead}: " + " ".join(parts)

    codes = [m["conditions"][cond]["attempts"] for m in front]
    both_all_wrong = [cid for cid in codes[0] if codes[0][cid].count("R") == 0 and codes[1].get(cid, "").count("R") == 0]
    out["every_answer"] = (f"{lead}: {len(both_all_wrong)} of {len(codes[0])} puzzles are missed by both models in all 4 choice orders"
                           + (f" ({', '.join(both_all_wrong[:4])}{', ...' if len(both_all_wrong) > 4 else ''})." if both_all_wrong else "."))
    return out


def takeaways(models):
    front = [m for m in models if m["group"] == "frontier"]
    out = {"by_condition": {c: condition_takeaways(front, c) for c in CONDITIONS}}
    for c in CONDITIONS:
        out["by_condition"][c].update(deep_takeaways(front, c, AGREEMENT[0], RANKING[0]))
    hardest = RANKING[0][:3]
    out["ranking"] = ("Hardest puzzles across both models and all three picture types: "
                      + "; ".join(f"{r['case_id']} ({r['right']} of {r['n']} right)" for r in hardest) + ".")

    parts, ps = [], []
    for m in front:
        t = next(x for x in m["paired_tests"] if x["a"] == "visual" and x["b"] == "blind")
        ps.append(t["conservative_p"])
        gap = half_up(100 * t["difference"])
        sentence = (f"{m['name']} is right {pct(t['accuracy_a'])} of the time with camera pictures and "
                    f"{pct(t['accuracy_b'])} with none ({'+' if gap >= 0 else ''}{gap} points, {t['n_pairs']} matched questions).")
        blind = m["conditions"]["blind"]
        fa, ans = blind["false_abstention"], blind["answerable_accuracy"]
        if fa["n"] and fa["rate"] >= 0.9:
            sentence += (f" With no picture it says \u201ccannot tell\u201d on {frac(fa)} answerable questions, "
                         "so that score measures refusing, not guessing.")
        elif ans["n"] and ans["ci_low"] <= 0.5 <= ans["ci_high"]:
            sentence += (f" With no picture it is right on {frac(ans)} answerable questions, "
                         "level with picking A or B at random.")
        parts.append(sentence)
    out["pictures"] = " ".join(parts)
    worst_p = max(ps)
    out["pictures_p"] = (f"If pictures made no difference, a gap this large would show up by chance {p_sentence(worst_p)} "
                         f"for either model (largest p = {worst_p:.2g}, from the stricter of two exact tests).")

    parts = []
    for m in front:
        t = next(x for x in m["paired_tests"] if x["a"] == "visual" and x["b"] == "blueprint")
        gap = half_up(100 * t["difference"])
        verdict = ("both exact tests call it clear" if t["conservative_p"] < 0.05 else
                   "neither exact test calls it clear" if min(t["mcnemar_exact_p"], t["cluster_permutation_p"]) >= 0.05 else
                   f"McNemar alone gives p = {t['mcnemar_exact_p']:.2g}, but once questions are grouped by scene "
                   f"p = {t['cluster_permutation_p']:.2g}, so it is not clear")
        parts.append(f"{m['name']}: camera pictures {pct(t['accuracy_a'])}, blueprint {pct(t['accuracy_b'])} "
                     f"({'+' if gap >= 0 else ''}{gap} points); {verdict}.")
    out["blueprint"] = " ".join(parts)
    return out


# ---------------------------------------------------------------- main

def main():
    parser = ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    cases = load_cases()
    models, inputs = [], [{"path": "site/evidence/workspace.json", "sha256": file_sha(WORKSPACE)},
                          {"path": "results/proof_seed42_release/*/task.json", "sha256": release_digest()}]
    for key, folder, name, group in RUNS:
        pred = ROOT / "results" / folder / "predictions.jsonl"
        inputs.append({"path": f"results/{folder}/predictions.jsonl", "sha256": file_sha(pred)})
        rows, problems = load_run(folder, cases)
        by_cond = {c: [r for r in rows if r["condition"] == c] for c in CONDITIONS}
        strict_rows = {c: [{**r, "correct": r["strict_correct"]} for r in by_cond[c]] for c in CONDITIONS}
        conditions = {c: condition_metrics(by_cond[c]) for c in CONDITIONS}
        meta = json.loads((ROOT / "results" / folder / "model_metrics.json").read_text(encoding="utf-8"))["config"]
        model = {
            "key": key, "name": name, "model_id": meta["model"], "group": group, "run": f"results/{folder}",
            "pack_sha256": meta.get("pack_sha256"),
            "n_puzzles": len({r["case_id"] for r in rows}), "n_question_sets": len({r["cluster"] for r in rows}),
            "n_rotations": len({r["shift"] for r in rows}), "n_replies": len(rows),
            "fenced_replies": {c: sum(r["fenced"] for r in by_cond[c]) for c in CONDITIONS},
            "strict_accuracy": {c: cell([r["correct"] for r in strict_rows[c]]) for c in CONDITIONS},
            "strict_reparse_mismatches": problems,
            "conditions": conditions,
            "paired_tests": [paired_test(rows, "visual", "blind"), paired_test(rows, "visual", "blueprint"),
                             paired_test(rows, "blueprint", "blind")],
            "factors": {c: factor_bins(by_cond[c]) for c in CONDITIONS},
            "margin_logistic": {c: logistic_margin(by_cond[c]) for c in CONDITIONS},
            "lighting": {c: lighting_shift(cases, by_cond[c]) for c in CONDITIONS},
            "spearman": {c: {k: spearman(by_cond[c], k) for k in ("margin_mm", "margin_px", "min_visible_px")}
                         for c in CONDITIONS},
        }
        model["_rows"] = rows
        strict_metrics = {c: {"accuracy": model["strict_accuracy"][c],
                              **{k: v for k, v in conditions[c].items() if k != "accuracy"}} for c in CONDITIONS}
        checks = stored_checks(folder, conditions, strict_metrics)
        # Only accuracy is re-derived under strict scoring here; other strict rows would compare normalized counts.
        checks = [x for x in checks if x["scoring"] == "normalized" or x["metric"] == "accuracy"]
        model["stored_checks"] = checks
        model["stored_checks_all_match"] = all(x["match"] for x in checks)
        models.append(model)

    front = [m for m in models if m["group"] == "frontier"]
    agreement = {"first": front[0]["key"], "second": front[1]["key"],
                 "by_condition": model_agreement(front[0]["_rows"], front[1]["_rows"])}
    for m in models:
        m.pop("_rows")
    out = {
        "schema_version": 2,
        "title": "Where AI models get it wrong",
        "command": "python3 scripts/build_model_insights.py",
        "test_command": "python3 -m pytest tests/test_model_insights.py -q",
        "inputs": inputs,
        "scoring": {
            "name": "fence-normalized",
            "rule": "Strip one outer ```json Markdown fence when it wraps the whole reply, then apply the strict v1 JSON "
                    "parser. Same rule as evaluator/audit_proof_format.py, which wrote each run's fence_sensitivity.json.",
            "why": "Claude Haiku 4.5 wrapped all 480 replies in a Markdown fence, so strict scoring marks every reply invalid. "
                   "Strict accuracy is kept per model under strict_accuracy for comparison.",
        },
        "settings": {
            "low_sample_threshold": LOW_SAMPLE, "ci": "Wilson 95% on attempts (ci_low, ci_high) and a 95% percentile bootstrap over question sets (cluster_ci)",
            "cluster_bootstrap": {"draws": BOOT_DRAWS, "seed": BOOT_SEED, "unit": "question set (triplet, or a single hidden-ball puzzle)"},
            "bins": {k: {"edges": v[0], "unit": v[1]} for k, v in BINS.items()},
            "notes": [
                "Each puzzle is asked 4 times with the choices rotated, and the 3 versions of a question set share a scene, "
                "so attempts are not independent. Wilson intervals on attempts are therefore too narrow; the cluster "
                "bootstrap and the cluster permutation test resample whole question sets instead.",
                "The 7-puzzle pilots (Qwen, SmolVLM) used a 7-case pack with different hash; their case ids, seeds and "
                "answers match the 40-case pack. They are reported separately and are too small to support conclusions.",
                "Cells with fewer than 10 attempts are flagged low_sample.",
            ],
        },
        "labels": {"conditions": CONDITION_LABELS, "variants": VARIANT_LABELS, "routes": ROUTE_LABELS},
        "models": models,
        "puzzles": puzzle_table(cases),
        "difficulty_ranking": difficulty_ranking(models),
        "agreement": agreement,
        "attempt_codes": {"R": "Right", "W": "Wrong ball", "S": "Said the balls are level", "C": "Said cannot tell",
                          "H": "Named a ball although it was hidden", "X": "Reply could not be read"},
    }
    AGREEMENT[0], RANKING[0] = out["agreement"], out["difficulty_ranking"]
    out["takeaways"] = takeaways(models)
    text = json.dumps(out, indent=1, ensure_ascii=False, allow_nan=False) + "\n"
    args.out.write_text(text, encoding="utf-8", newline="\n")
    bad = [(m["key"], x) for m in models for x in m["stored_checks"] if not x["match"]]
    shown = args.out.resolve().relative_to(ROOT) if args.out.resolve().is_relative_to(ROOT) else args.out
    print(f"wrote {shown} ({len(text)} bytes, sha256 {sha256(text.encode()).hexdigest()[:16]})")
    for m in models:
        print(f"  {m['name']:<18} " + "  ".join(
            f"{c} {m['conditions'][c]['accuracy']['k']}/{m['conditions'][c]['accuracy']['n']}" for c in CONDITIONS)
            + f"  stored checks {'all match' if m['stored_checks_all_match'] else 'MISMATCH'}"
            + (f"  strict re-parse mismatches {len(m['strict_reparse_mismatches'])}" if m["strict_reparse_mismatches"] else ""))
    for key, x in bad:
        print(f"  MISMATCH {key} {x['file']} {x['condition']} {x['metric']}: stored {x['stored']} recomputed {x['recomputed']}")


if __name__ == "__main__":
    main()
