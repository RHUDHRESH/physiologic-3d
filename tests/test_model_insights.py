"""Recompute headline numbers in site/evidence/model_insights.json straight from the saved model replies.

The parsing here is deliberately written separately from scripts/build_model_insights.py, so a bug in one
does not hide in the other. Run: python3 -m pytest tests/test_model_insights.py -q
"""
from collections import defaultdict
from math import comb
from pathlib import Path
import json
import re
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
INSIGHTS = ROOT / "site" / "evidence" / "model_insights.json"
CASES = {c["case_id"]: c for c in json.loads((ROOT / "site" / "evidence" / "workspace.json").read_text(encoding="utf-8"))["cases"]}
FENCE = re.compile(r"^```(?:json)?\s*\n(.*?)\n```$", re.S | re.I)


def rows(folder):
    return [json.loads(line) for line in (ROOT / "results" / folder / "predictions.jsonl").read_text(encoding="utf-8").splitlines()]


def normalized_correct(row):
    """Strip one outer fence, read final_answer, map the shown letter back to the original choice."""
    case = CASES[row["case_id"]]
    text = row["raw_response"].strip()
    match = FENCE.match(text)
    try:
        payload = json.loads(match.group(1) if match else text)
    except ValueError:
        return False
    if not isinstance(payload, dict) or sorted(payload) != sorted(
            ["ego_quadrant_or_contact_check", "final_answer", "confidence_0_to_100"]):
        return False
    conf = payload["confidence_0_to_100"]
    if isinstance(conf, bool) or not isinstance(conf, (int, float)) or not 0 <= conf <= 100:
        return False
    choices = case["choices"]
    final = payload["final_answer"]
    if final == "CANNOT_DETERMINE":
        return choices[case["answer_index"]] == "CANNOT_DETERMINE"
    shown = sorted(range(len(choices)), key=lambda i: (choices[i] == "CANNOT_DETERMINE", choices[i]))
    shown = shown[row["shift"]:] + shown[:row["shift"]]
    letters = "ABCD"[:len(choices)]
    if not isinstance(final, str) or len(final) != 1 or final not in letters:
        return False
    return shown[letters.index(final)] == case["answer_index"]


def normalized_valid(row):
    """True when the reply parses as a well-formed v1 answer after stripping one outer fence."""
    case = CASES[row["case_id"]]
    text = row["raw_response"].strip()
    match = FENCE.match(text)
    try:
        payload = json.loads(match.group(1) if match else text)
    except ValueError:
        return False
    if not isinstance(payload, dict) or sorted(payload) != sorted(
            ["ego_quadrant_or_contact_check", "final_answer", "confidence_0_to_100"]):
        return False
    conf = payload["confidence_0_to_100"]
    if isinstance(conf, bool) or not isinstance(conf, (int, float)) or not 0 <= conf <= 100:
        return False
    final = payload["final_answer"]
    return final == "CANNOT_DETERMINE" or (isinstance(final, str) and final in "ABCD"[:len(case["choices"])] and len(final) == 1)


def model(data, key):
    return next(m for m in data["models"] if m["key"] == key)


def stored(folder, fname, condition, scope, metric):
    for m in json.loads((ROOT / "results" / folder / fname).read_text(encoding="utf-8"))["metrics"]:
        if (m["condition"], m["scope"], m["metric"]) == (condition, scope, metric):
            return int(m["numerator"]), int(m["denominator"])
    raise KeyError(metric)


class ModelInsightsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads(INSIGHTS.read_text(encoding="utf-8"))

    def test_haiku_fence_normalized_accuracy(self):
        logged = rows("frontier_claude_haiku45_40case")
        for cond in ("visual", "blueprint", "blind"):
            sel = [r for r in logged if r["condition"] == cond]
            k = sum(normalized_correct(r) for r in sel)
            acc = model(self.data, "haiku45")["conditions"][cond]["accuracy"]
            self.assertEqual((acc["k"], acc["n"]), (k, len(sel)), cond)
            self.assertEqual((k, len(sel)),
                             stored("frontier_claude_haiku45_40case", "fence_sensitivity.json", cond, "all_attempts", "accuracy"))
            # Strict scoring (no fence stripping) gives zero, as the run's model_metrics.json says.
            self.assertEqual(sum(r["correct"] for r in sel), 0)
            self.assertEqual(model(self.data, "haiku45")["strict_accuracy"][cond]["k"], 0)

    def test_sonnet_accuracy_matches_logged_correct(self):
        logged = rows("frontier_claude_sonnet46_40case")
        for cond in ("visual", "blueprint", "blind"):
            sel = [r for r in logged if r["condition"] == cond]
            acc = model(self.data, "sonnet46")["conditions"][cond]["accuracy"]
            self.assertEqual(acc["k"], sum(r["correct"] for r in sel))
            self.assertEqual(acc["k"], sum(normalized_correct(r) for r in sel))

    def test_sonnet_visual_vs_blind_mcnemar(self):
        logged = rows("frontier_claude_sonnet46_40case")
        by = defaultdict(dict)
        for r in logged:
            by[r["case_id"], r["shift"]][r["condition"]] = r["correct"]
        b = sum(v["visual"] and not v["blind"] for v in by.values())
        c = sum(v["blind"] and not v["visual"] for v in by.values())
        test = next(t for t in model(self.data, "sonnet46")["paired_tests"] if (t["a"], t["b"]) == ("visual", "blind"))
        self.assertEqual((test["only_a_right"], test["only_b_right"], test["n_pairs"]), (b, c, len(by)))
        p = min(1.0, 2 * sum(comb(b + c, i) for i in range(min(b, c) + 1)) / 2 ** (b + c))
        self.assertAlmostEqual(test["mcnemar_exact_p"], round(p, 6), places=6)

    def test_sonnet_triplet_consistency(self):
        logged = [r for r in rows("frontier_claude_sonnet46_40case") if r["condition"] == "visual"]
        groups = defaultdict(dict)
        for r in logged:
            if r["variant"] != "unanswerable_occluded":
                groups[r["triplet_id"], r["shift"]][r["variant"]] = r["correct"]
        k = sum(all(g.values()) for g in groups.values())
        cell = model(self.data, "sonnet46")["conditions"]["visual"]["triplet_consistency"]
        self.assertEqual((cell["k"], cell["n"]), (k, len(groups)))

    def test_attempt_grid_matches_accuracy(self):
        for key, folder in (("sonnet46", "frontier_claude_sonnet46_40case"), ("haiku45", "frontier_claude_haiku45_40case")):
            logged = rows(folder)
            for cond in ("visual", "blueprint", "blind"):
                codes = model(self.data, key)["conditions"][cond]["attempts"]
                for r in (r for r in logged if r["condition"] == cond):
                    self.assertEqual(codes[r["case_id"]][r["shift"]] == "R", normalized_correct(r), (key, r["case_id"]))
                acc = model(self.data, key)["conditions"][cond]["accuracy"]
                self.assertEqual(sum(c.count("R") for c in codes.values()), acc["k"])

    def test_letter_counts_recomputed(self):
        for key, folder in (("sonnet46", "frontier_claude_sonnet46_40case"), ("haiku45", "frontier_claude_haiku45_40case")):
            for cond in ("visual", "blueprint", "blind"):
                counts = dict.fromkeys("ABCD", 0)
                for r in rows(folder):
                    if r["condition"] != cond:
                        continue
                    text = r["raw_response"].strip()
                    match = FENCE.match(text)
                    try:
                        final = json.loads(match.group(1) if match else text).get("final_answer")
                    except (ValueError, AttributeError):
                        continue
                    if normalized_valid(r) and final in counts:
                        counts[final] += 1
                self.assertEqual(model(self.data, key)["conditions"][cond]["letter_choice"]["counts"], counts, (key, cond))

    def test_confusion_totals(self):
        for m in self.data["models"]:
            for cond, c in m["conditions"].items():
                total = sum(sum(row.values()) for row in c["confusion"]["counts"].values())
                self.assertEqual(total, c["accuracy"]["n"], (m["key"], cond))

    def test_every_stored_check_matches(self):
        for m in self.data["models"]:
            self.assertTrue(m["stored_checks"], m["key"])
            self.assertTrue(m["stored_checks_all_match"], m["key"])
            self.assertEqual(m["strict_reparse_mismatches"], [], m["key"])

    def test_low_sample_flags(self):
        def walk(node):
            if isinstance(node, dict):
                if "low_sample" in node and "n" in node:
                    self.assertEqual(node["low_sample"], node["n"] < self.data["settings"]["low_sample_threshold"])
                for v in node.values():
                    walk(v)
            elif isinstance(node, list):
                for v in node:
                    walk(v)
        walk(self.data)

    def test_pilots_are_separate(self):
        groups = {m["key"]: m["group"] for m in self.data["models"]}
        self.assertEqual(groups, {"sonnet46": "frontier", "haiku45": "frontier", "qwen25vl3b": "pilot", "smolvlm2": "pilot"})
        for m in self.data["models"]:
            if m["group"] == "pilot":
                self.assertEqual(m["n_puzzles"], 7)
                self.assertNotIn(m["name"], json.dumps(self.data["takeaways"]))

    def test_build_is_deterministic_and_current(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "insights.json"
            subprocess.run([sys.executable, str(ROOT / "scripts" / "build_model_insights.py"), "--out", str(out)],
                           check=True, capture_output=True)
            self.assertEqual(out.read_bytes(), INSIGHTS.read_bytes())


if __name__ == "__main__":
    unittest.main()
