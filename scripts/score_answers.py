"""Score a model's answers against a PhysioLogic-3D answer key.

Predictions are JSONL, one row per attempt:

    {"case_id": "triplet-000-base", "answer": "B"}

`answer` is the text of one of the case's choices (A, B, SAME_WITHIN_25_MM or
CANNOT_DETERMINE); an integer `answer_index` into the case's choice list is also
accepted. Anything else counts as an invalid answer and as wrong. An optional
`run` field groups repeated attempts (for example one run per prompt order), so
triplet consistency compares answers from the same run only.

The key can be the answer key downloaded from the factory page, the full
training JSONL, a pack folder of task.json files, or site/evidence/workspace.json.

Recorded runs from evaluator/proof_eval.py or scripts/run_claude_proof_eval.mjs
(results/*/predictions.jsonl) store the raw model reply and the option order
instead of a choice text. Pass --recorded to re-parse them exactly as those
runners do, --condition to pick visual, blueprint or blind, and
--strip-fences to apply the runners' fence-stripped ("normalized") rule.

Example:

    python scripts/score_answers.py --key answer_key.jsonl --predictions preds.jsonl
    python scripts/score_answers.py --key site/evidence/workspace.json \\
        --predictions results/frontier_claude_sonnet46_40case/predictions.jsonl \\
        --recorded --condition visual --strip-fences --check-stored
"""

import argparse
from collections import Counter, defaultdict
import json
import math
from pathlib import Path
import re
import string
import sys

ABSTAIN = "CANNOT_DETERMINE"
HIDDEN = "unanswerable_occluded"
TRIPLET_VARIANTS = ("base", "critical_flip", "nuisance_keep")
PROCESS_KEY = "ego_quadrant_or_contact_check"
LETTERS = string.ascii_uppercase


# ---------- Loading ----------

def read_jsonl(path):
    rows = []
    with open(path, encoding="utf-8") as handle:
        for number, line in enumerate(handle, 1):
            line = line.strip()
            if not line:
                continue
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError as exc:
                raise SystemExit(f"{path}:{number}: not valid JSON ({exc.msg})")
    return rows


def _key_row(case_id, choices, answer_index, variant, triplet_id, route):
    if not isinstance(choices, list) or type(answer_index) is not int or not 0 <= answer_index < len(choices):
        raise SystemExit(f"Answer key row {case_id} has no usable choices/answer_index")
    return {"case_id": case_id, "choices": choices, "answer_index": answer_index,
            "answer": choices[answer_index], "variant": variant, "triplet_id": triplet_id, "route": route}


def route_of(row):
    if row.get("route"):
        return row["route"]
    if row.get("variant") == HIDDEN:
        return "occluded_world_height_order"
    return (row.get("proof") or {}).get("route")


def load_key(path):
    """Return {case_id: key row}. Accepts several on-disk forms, all reduced to the same fields."""
    path = Path(path)
    rows = []
    if path.is_dir():
        for task_path in sorted(path.glob("*/task.json")):
            t = json.loads(task_path.read_text(encoding="utf-8"))
            rows.append(_key_row(t["case_id"], t["choices"], t["answer_index"], t["variant"], t.get("triplet_id"), route_of(t)))
    elif path.suffix == ".json":
        w = json.loads(path.read_text(encoding="utf-8"))
        for c in w["cases"]:
            rows.append(_key_row(c["case_id"], c["choices"], c["answer_index"], c["variant"], c.get("triplet_id"), route_of(c)))
    else:
        for r in read_jsonl(path):
            choices = r.get("choices")
            index = r.get("answer_index")
            if type(index) is not int and isinstance(choices, list) and r.get("answer") in choices:
                index = choices.index(r["answer"])
            if not isinstance(choices, list):
                # A bare answer key has no choice list; the valid answers are the fixed vocabulary.
                if r.get("answer") is None:
                    raise SystemExit(f"Answer key row {r.get('case_id')} has no answer")
                rows.append({"case_id": r["case_id"], "choices": None, "answer_index": index, "answer": r["answer"],
                             "variant": r.get("variant"), "triplet_id": r.get("triplet_id"), "route": route_of(r)})
            else:
                rows.append(_key_row(r["case_id"], choices, index, r.get("variant"), r.get("triplet_id"), route_of(r)))
            # The factory's answer key and full file carry both the opaque test ID and the source case ID.
            rows[-1]["aliases"] = [a for a in (r.get("test_id"), r.get("source_case_id")) if a and a != r["case_id"]]
    key = {}
    for row in rows:
        if row["case_id"] in key:
            raise SystemExit(f"Duplicate case_id in answer key: {row['case_id']}")
        key[row["case_id"]] = row
    if not key:
        raise SystemExit(f"No cases found in {path}")
    return key


# ---------- Recorded-run adapter (mirrors scripts/run_claude_proof_eval.mjs) ----------

def _norm_choice(text):
    return re.sub(r"\.$", "", "_".join(text.upper().replace("_", " ").split()))


def display_order(choices, shift):
    cannot = next((i for i, c in enumerate(choices) if _norm_choice(c) == ABSTAIN), None)
    source = sorted(range(len(choices)), key=lambda i: (i == cannot, choices[i]))
    return [source[(shift + i) % len(choices)] for i in range(len(choices))]


def strip_outer_fence(raw):
    text = str(raw or "").strip()
    match = re.fullmatch(r"```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```", text, flags=re.IGNORECASE)
    return (match.group(1).strip(), True) if match else (text, False)


def parse_recorded(raw, choices, shift):
    """Return the chosen choice text, or None when the reply breaks the runners' strict format."""
    try:
        payload = json.loads(raw, parse_constant=lambda _: (_ for _ in ()).throw(ValueError()))
    except (TypeError, ValueError):
        return None
    if not isinstance(payload, dict) or set(payload) != {PROCESS_KEY, "final_answer", "confidence_0_to_100"}:
        return None
    conf = payload["confidence_0_to_100"]
    if isinstance(conf, bool) or not isinstance(conf, (int, float)) or not 0 <= conf <= 100:
        return None
    final = payload["final_answer"]
    if final == ABSTAIN:
        return ABSTAIN
    labels = LETTERS[:len(choices)]
    if not isinstance(final, str) or len(final) != 1 or final not in labels:
        return None
    return choices[display_order(choices, shift)[labels.index(final)]]


def adapt_recorded(rows, key, condition, strip_fences):
    out, stripped = [], 0
    lookup = lookup_table(key)
    for r in rows:
        if condition and r.get("condition") != condition:
            continue
        case = lookup.get(r["case_id"])
        if case is None or case["choices"] is None:
            out.append({"case_id": r["case_id"], "answer": None, "run": f"{r.get('condition')}/shift{r.get('shift')}"})
            continue
        if r.get("answer_index") is not None and r["answer_index"] != case["answer_index"]:
            raise SystemExit(f"Recorded answer_index for {r['case_id']} disagrees with the key; wrong pack?")
        raw = r.get("raw_response")
        if strip_fences:
            raw, was = strip_outer_fence(raw)
            stripped += was
        answer = parse_recorded(raw, case["choices"], int(r.get("shift", 0)))
        out.append({"case_id": r["case_id"], "answer": answer, "run": f"{r.get('condition')}/shift{r.get('shift')}"})
    return out, stripped


# ---------- Scoring ----------

def wilson(k, n, z=1.959963984540054):
    if n == 0:
        return None, None
    p = k / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return max(0.0, centre - half), min(1.0, centre + half)


def rate(k, n):
    low, high = wilson(k, n)
    return {"correct": k, "total": n, "accuracy": (k / n) if n else None, "wilson95_low": low, "wilson95_high": high}


def resolve_answer(pred, case):
    """Return (choice_text or None, valid)."""
    vocabulary = case["choices"] or ["A", "B", "SAME_WITHIN_25_MM", ABSTAIN]
    if "answer" in pred and isinstance(pred["answer"], str):
        text = pred["answer"].strip()
        for choice in vocabulary:
            if text == choice or _norm_choice(text) == _norm_choice(choice):
                return choice, True
        return None, False
    index = pred.get("answer_index")
    if type(index) is int and case["choices"] and 0 <= index < len(case["choices"]):
        return case["choices"][index], True
    return None, False


def lookup_table(key):
    table = dict(key)
    for row in key.values():
        for alias in row.get("aliases", []):
            table.setdefault(alias, row)
    return table


def score(predictions, key):
    lookup = lookup_table(key)
    unknown = [p.get("case_id") for p in predictions if p.get("case_id") not in lookup]
    scored = []
    for p in predictions:
        case = lookup.get(p.get("case_id"))
        if case is None:
            continue
        answer, valid = resolve_answer(p, case)
        scored.append({"case_id": case["case_id"], "run": str(p.get("run", "")), "answer": answer, "valid": valid,
                       "correct": valid and answer == case["answer"], "case": case})

    total = len(scored)
    correct = sum(s["correct"] for s in scored)
    report = {"overall": rate(correct, total)}

    for field in ("variant", "route"):
        groups = defaultdict(lambda: [0, 0])
        for s in scored:
            g = groups[s["case"][field] or "unknown"]
            g[0] += s["correct"]
            g[1] += 1
        report[f"by_{field}"] = {name: rate(*counts) for name, counts in sorted(groups.items())}

    # Triplet consistency: one unit per (triplet, run) with all three variants answered in that run.
    units = defaultdict(dict)
    for s in scored:
        c = s["case"]
        if c["triplet_id"] and c["variant"] in TRIPLET_VARIANTS:
            units[(c["triplet_id"], s["run"])].setdefault(c["variant"], s)
    complete = [u for u in units.values() if set(u) == set(TRIPLET_VARIANTS)]
    all_right = sum(all(u[v]["correct"] for v in TRIPLET_VARIANTS) for u in complete)
    # Behavioural consistency needs no key: the answer must change on the flip and hold on the lighting change.
    behaves = sum(
        all(u[v]["valid"] for v in TRIPLET_VARIANTS)
        and u["base"]["answer"] != u["critical_flip"]["answer"]
        and u["base"]["answer"] == u["nuisance_keep"]["answer"]
        for u in complete)
    report["triplet_consistency"] = {
        "units": len(complete),
        "incomplete_units": len(units) - len(complete),
        "all_three_correct": rate(all_right, len(complete)),
        "flips_on_flip_and_holds_on_lighting": rate(behaves, len(complete)),
    }

    hidden = [s for s in scored if s["case"]["variant"] == HIDDEN]
    answerable = [s for s in scored if s["case"]["variant"] != HIDDEN]
    report["hidden_puzzles"] = {
        "abstained": rate(sum(s["answer"] == ABSTAIN for s in hidden), len(hidden)),
        "guessed_a_or_b": sum(s["answer"] in ("A", "B") for s in hidden),
        "other_or_invalid": sum(s["answer"] not in (ABSTAIN, "A", "B") for s in hidden),
    }
    report["false_abstention_on_answerable"] = rate(sum(s["answer"] == ABSTAIN for s in answerable), len(answerable))

    answered_ids = {s["case_id"] for s in scored}
    report["invalid"] = {
        "invalid_answers": sum(not s["valid"] for s in scored),
        "unknown_case_ids": len(unknown),
        "key_cases_without_prediction": len(set(key) - answered_ids),
    }
    report["answer_distribution"] = dict(Counter(s["answer"] or "INVALID" for s in scored).most_common())
    return report


def fmt_rate(r):
    if not r["total"]:
        return "n/a (0 rows)"
    return (f"{r['correct']}/{r['total']} = {r['accuracy']:.3f} "
            f"(95% Wilson {r['wilson95_low']:.3f} to {r['wilson95_high']:.3f})")


def print_report(report, out=sys.stdout):
    w = lambda s="": print(s, file=out)
    w(f"Accuracy: {fmt_rate(report['overall'])}")
    for field in ("variant", "route"):
        w(f"\nBy {field}:")
        for name, r in report[f"by_{field}"].items():
            w(f"  {name:32s} {fmt_rate(r)}")
    t = report["triplet_consistency"]
    w(f"\nTriplet consistency ({t['units']} complete triplet runs, {t['incomplete_units']} incomplete):")
    w(f"  all three correct                {fmt_rate(t['all_three_correct'])}")
    w(f"  flips on flip, holds on lighting {fmt_rate(t['flips_on_flip_and_holds_on_lighting'])}")
    h = report["hidden_puzzles"]
    w(f"\nHidden-ball puzzles: abstained {fmt_rate(h['abstained'])}; guessed A or B {h['guessed_a_or_b']}; other or invalid {h['other_or_invalid']}")
    w(f"False abstention on answerable puzzles: {fmt_rate(report['false_abstention_on_answerable'])}")
    i = report["invalid"]
    w(f"\nInvalid answers: {i['invalid_answers']}; unknown case IDs: {i['unknown_case_ids']}; "
      f"key cases with no prediction: {i['key_cases_without_prediction']}")
    w(f"Answer distribution: {report['answer_distribution']}")


# ---------- Cross-check against the runners' stored metrics ----------

def stored_metric(predictions_path, condition, strip_fences, metric):
    folder = Path(predictions_path).parent
    name = "fence_sensitivity.json" if strip_fences else "model_metrics.json"
    path = folder / name
    if not path.is_file():
        return None, path
    data = json.loads(path.read_text(encoding="utf-8"))
    for m in data.get("metrics", []):
        if m.get("condition") == condition and m.get("scope") == "all_attempts" and m.get("metric") == metric:
            return m, path
    return None, path


def check_stored(report, predictions_path, condition, strip_fences):
    pairs = [
        ("accuracy", report["overall"]["correct"], report["overall"]["total"]),
        ("occluded_explicit_abstention", report["hidden_puzzles"]["abstained"]["correct"],
         report["hidden_puzzles"]["abstained"]["total"]),
        ("valid_json_rate", report["overall"]["total"] - report["invalid"]["invalid_answers"], report["overall"]["total"]),
    ]
    results = []
    for metric, num, den in pairs:
        stored, path = stored_metric(predictions_path, condition, strip_fences, metric)
        if stored is None:
            results.append({"metric": metric, "status": "no stored value", "source": str(path)})
            continue
        same = stored["numerator"] == num and stored["denominator"] == den
        results.append({"metric": metric, "status": "match" if same else "MISMATCH", "ours": [num, den],
                         "stored": [stored["numerator"], stored["denominator"]], "source": str(path)})
    return results


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--key", required=True, help="answer key JSONL, full JSONL, pack folder or workspace.json")
    parser.add_argument("--predictions", required=True, help="predictions JSONL")
    parser.add_argument("--recorded", action="store_true", help="predictions are a recorded runner log with raw_response and shift")
    parser.add_argument("--condition", help="with --recorded: keep only this condition (visual, blueprint or blind)")
    parser.add_argument("--strip-fences", action="store_true", help="with --recorded: strip one outer ``` fence before parsing")
    parser.add_argument("--check-stored", action="store_true",
                        help="with --recorded: compare against model_metrics.json or fence_sensitivity.json next to the predictions")
    parser.add_argument("--json", type=Path, help="also write the full report as JSON here")
    args = parser.parse_args(argv)

    key = load_key(args.key)
    rows = read_jsonl(args.predictions)
    meta = {"key": str(args.key), "predictions": str(args.predictions), "cases_in_key": len(key)}
    if args.recorded:
        rows, stripped = adapt_recorded(rows, key, args.condition, args.strip_fences)
        meta.update(recorded=True, condition=args.condition, strip_fences=args.strip_fences, fences_stripped=stripped)
    report = {"meta": meta, **score(rows, key)}
    print_report(report)
    exit_code = 0
    if args.check_stored:
        if not (args.recorded and args.condition):
            parser.error("--check-stored needs --recorded and --condition")
        report["stored_metric_check"] = check_stored(report, args.predictions, args.condition, args.strip_fences)
        print("\nCheck against stored runner metrics:")
        for r in report["stored_metric_check"]:
            print(f"  {r['metric']:30s} {r['status']}" + (f"  ours {r['ours']} stored {r['stored']}" if "ours" in r else "")
                  + f"  ({r['source']})")
        if any(r["status"] == "MISMATCH" for r in report["stored_metric_check"]):
            exit_code = 1
    if args.json:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
