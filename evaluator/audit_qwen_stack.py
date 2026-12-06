"""Audit how much of the Qwen gain is concentrated in the skewed stack pillar."""
from argparse import ArgumentParser
from collections import defaultdict
import json
from pathlib import Path

from .protocol import iter_rows


def main():
    parser = ArgumentParser(description=__doc__)
    parser.parse_args()
    root = Path('results/qwen3b_constrained')
    predictions = [json.loads(line) for line in (root / 'predictions.jsonl').read_text().splitlines()]
    truth = {row['task_id']: row for row in iter_rows('data/physiologic_eval_500.parquet',
             columns=['task_id', 'choices', 'answer_index', 'pillar_id'])}
    groups = defaultdict(list)
    for row in predictions:
        groups[row['condition'], 'stack' if row['pillar_id'] == 2 else 'non_stack'].append(row)
    records = []
    stable = 'No more than 20 mm'
    for (condition, population), rows in sorted(groups.items()):
        n = len(rows)
        correct = sum(r['correct'] for r in rows)
        stack = population == 'stack'
        records.append({'condition': condition, 'population': population, 'n': n, 'correct': correct,
                        'accuracy': correct / n,
                        'stable_predicted': sum(truth[r['task_id']]['choices'][r['prediction']] == stable for r in rows) if stack else None,
                        'stable_reference': sum(truth[r['task_id']]['choices'][r['answer_index']] == stable for r in rows) if stack else None})
    (root / 'stack_shortcut_audit.json').write_text(json.dumps(records, indent=2) + '\n')
    print(json.dumps(records))


if __name__ == '__main__':
    main()
