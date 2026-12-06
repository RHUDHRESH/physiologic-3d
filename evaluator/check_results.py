"""Reconcile saved result artifacts against the exact evaluation source rows."""
from argparse import ArgumentParser
from collections import Counter
from pathlib import Path
import json

from .protocol import iter_rows, prediction_row, summarize


def reconcile(eval_path, output, *, expect_complete=True):
    fields = ("task_id", "seed", "pillar_id", "difficulty_level", "answer_index", "parameters_json", "diagnostics_json")
    truth = {row["task_id"]: row for row in iter_rows(eval_path, columns=fields)}
    with (output / "predictions.jsonl").open() as handle:
        predictions = [json.loads(line) for line in handle]
    if not predictions:
        raise ValueError("No predictions saved")
    counts = Counter()
    for row in predictions:
        expected = prediction_row(truth[row["task_id"]], row["model"], row["condition"], row["prediction"])
        if row != expected:
            raise ValueError(f"Saved fields do not match source and prediction: {row['task_id']}")
        counts[row["model"], row["condition"]] += 1
    if expect_complete and any(n != len(truth) for n in counts.values()):
        raise ValueError("At least one model × condition does not cover the entire evaluation split")
    report = json.loads((output / "results_summary.json").read_text())
    if report["metrics"] != summarize(predictions):
        raise ValueError("Summary metrics do not reconcile with prediction rows")
    print(f"Verified {len(predictions)} prediction rows, {len(counts)} model × condition groups, and summary metrics")


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--eval", type=Path, default=Path("data/physiologic_eval_500.parquet"))
    parser.add_argument("--output", type=Path, default=Path("results"))
    parser.add_argument("--pilot", action="store_true")
    args = parser.parse_args()
    reconcile(args.eval, args.output, expect_complete=not args.pilot)


if __name__ == "__main__":
    main()
