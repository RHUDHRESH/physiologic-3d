"""Tests for scripts/score_answers.py, scripts/to_hf_dataset.py and the browser export builders."""

import json
from pathlib import Path
import shutil
import subprocess
import sys

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import score_answers  # noqa: E402
import to_hf_dataset  # noqa: E402

WORKSPACE = ROOT / "site" / "evidence" / "workspace.json"
SONNET = ROOT / "results" / "frontier_claude_sonnet46_40case" / "predictions.jsonl"
HAIKU = ROOT / "results" / "frontier_claude_haiku45_40case" / "predictions.jsonl"


def _stored(folder, name, condition, metric):
    data = json.loads((folder / name).read_text(encoding="utf-8"))
    row = next(m for m in data["metrics"] if m["condition"] == condition and m["scope"] == "all_attempts" and m["metric"] == metric)
    return row["numerator"], row["denominator"]


@pytest.mark.parametrize("path,strip,stored_file", [
    (SONNET, False, "model_metrics.json"),
    (SONNET, True, "fence_sensitivity.json"),
    (HAIKU, False, "model_metrics.json"),
    (HAIKU, True, "fence_sensitivity.json"),
])
@pytest.mark.parametrize("condition", ["visual", "blueprint", "blind"])
def test_scorer_reproduces_stored_runner_metrics(path, strip, stored_file, condition):
    key = score_answers.load_key(WORKSPACE)
    rows, _ = score_answers.adapt_recorded(score_answers.read_jsonl(path), key, condition, strip)
    report = score_answers.score(rows, key)
    folder = path.parent
    assert (report["overall"]["correct"], report["overall"]["total"]) == _stored(folder, stored_file, condition, "accuracy")
    hidden = report["hidden_puzzles"]["abstained"]
    assert (hidden["correct"], hidden["total"]) == _stored(folder, stored_file, condition, "occluded_explicit_abstention")


@pytest.mark.parametrize("run", ["proof_qwen_pilot", "proof_smolvlm_pilot"])
@pytest.mark.parametrize("strip,stored_file", [(False, "model_metrics.json"), (True, "fence_sensitivity.json")])
@pytest.mark.parametrize("condition", ["visual", "blueprint", "blind"])
def test_scorer_reproduces_open_model_pilots(run, strip, stored_file, condition):
    key = score_answers.load_key(ROOT / "results" / "proof_seed42_release")
    path = ROOT / "results" / run / "predictions.jsonl"
    rows, _ = score_answers.adapt_recorded(score_answers.read_jsonl(path), key, condition, strip)
    report = score_answers.score(rows, key)
    assert (report["overall"]["correct"], report["overall"]["total"]) == _stored(path.parent, stored_file, condition, "accuracy")


def test_perfect_and_invalid_predictions(tmp_path):
    key = score_answers.load_key(WORKSPACE)
    perfect = [{"case_id": k, "answer": v["answer"]} for k, v in key.items()]
    report = score_answers.score(perfect, key)
    assert report["overall"]["accuracy"] == 1.0
    assert report["triplet_consistency"]["all_three_correct"]["correct"] == 12
    assert report["triplet_consistency"]["flips_on_flip_and_holds_on_lighting"]["correct"] == 12
    assert report["hidden_puzzles"]["abstained"]["correct"] == 4
    assert report["invalid"] == {"invalid_answers": 0, "unknown_case_ids": 0, "key_cases_without_prediction": 0}

    broken = perfect[:-2] + [{"case_id": perfect[-2]["case_id"], "answer": "maybe"}, {"case_id": "nope", "answer": "A"}]
    report = score_answers.score(broken, key)
    assert report["invalid"]["invalid_answers"] == 1
    assert report["invalid"]["unknown_case_ids"] == 1
    assert report["invalid"]["key_cases_without_prediction"] == 1
    assert report["overall"]["total"] == 39


def test_wilson_interval_known_value():
    low, high = score_answers.wilson(124, 160)
    assert round(low, 3) == 0.704 and round(high, 3) == 0.833
    assert score_answers.wilson(0, 0) == (None, None)


def test_scorer_cli_with_bare_answer_key(tmp_path):
    key = score_answers.load_key(WORKSPACE)
    key_path = tmp_path / "key.jsonl"
    key_path.write_text("".join(json.dumps({"case_id": k, "answer": v["answer"], "answer_index": v["answer_index"],
                                            "variant": v["variant"], "triplet_id": v["triplet_id"], "route": v["route"]}) + "\n"
                                for k, v in key.items()))
    preds = tmp_path / "preds.jsonl"
    preds.write_text("".join(json.dumps({"case_id": k, "answer": "A"}) + "\n" for k in key))
    out = tmp_path / "report.json"
    assert score_answers.main(["--key", str(key_path), "--predictions", str(preds), "--json", str(out)]) == 0
    report = json.loads(out.read_text())
    assert report["overall"]["correct"] == 18  # 18 of the 40 seed-42 answers are A (workspace.json pack.answer_counts)


def test_hf_dataset_from_workspace(tmp_path):
    pa = pytest.importorskip("pyarrow.parquet")
    out = tmp_path / "hf"
    assert to_hf_dataset.main(["--workspace", str(WORKSPACE), "--output", str(out)]) == 0
    seen = {}
    total = 0
    for split in to_hf_dataset.SPLITS:
        table = pa.read_table(out / "data" / f"{split}.parquet").to_pylist()
        total += len(table)
        for row in table:
            for field in ("triplet_id", "seed", "group_id"):
                if row[field] is not None:
                    assert seen.setdefault((field, row[field]), split) == split, f"{field} {row[field]} crosses splits"
            assert row["camera_image"]["bytes"][:8] == b"\x89PNG\r\n\x1a\n"
    assert total == 40
    report = json.loads((out / "split_report.json").read_text())
    assert report["leakage_problems"] == []
    assert all(report["splits"][s]["cases"] > 0 for s in to_hf_dataset.SPLITS)
    card = (out / "DATASET_CARD.md").read_text()
    assert "Leakage check (no triplet_id, seed or group in more than one split): passed." in card
    assert "| A | " in card and "| CANNOT_DETERMINE | " in card


def test_groups_merge_shared_seeds():
    rows = [{"case_id": "a", "triplet_id": "t1", "seed": 1}, {"case_id": "b", "triplet_id": "t1", "seed": 1},
            {"case_id": "c", "triplet_id": None, "seed": 1}, {"case_id": "d", "triplet_id": None, "seed": 2}]
    groups = to_hf_dataset.groups_of(rows)
    assert groups["a"] == groups["b"] == groups["c"]
    assert groups["d"] != groups["a"]


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_browser_export_builders():
    result = subprocess.run(["node", str(ROOT / "tests" / "test_exports_js.mjs")], capture_output=True, text=True)
    assert result.returncode == 0, result.stdout + result.stderr
