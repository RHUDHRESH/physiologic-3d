"""Rescore saved proof responses after removing one outer JSON Markdown fence only."""
from argparse import ArgumentParser
from collections import Counter
import json
from pathlib import Path
import re

from .proof_eval import audit_metrics, display_order, parse_response, score, verify_cases

FENCE = re.compile(r'```(?:json)?\s*\n(.*?)\n```', flags=re.S | re.I)


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--cases', type=Path, required=True)
    parser.add_argument('--run', type=Path, required=True)
    args = parser.parse_args()
    truth = {case['case_id']: case for case, _ in verify_cases(args.cases)}
    strict = json.loads((args.run / 'model_metrics.json').read_text())
    config = strict['config']
    rows, wrappers = [], Counter()
    for line in (args.run / 'predictions.jsonl').read_text().splitlines():
        logged = json.loads(line)
        raw = logged['raw_response']
        match = FENCE.fullmatch(raw.strip())
        if match:
            wrappers[logged['condition']] += 1
        candidate = match.group(1) if match else raw
        task = truth[logged['case_id']]
        order = display_order(task['choices'], logged['shift'])
        rescored = parse_response(candidate, order, task['choices'])
        rows.append(score(task, logged['condition'], logged['shift'], rescored))
    metrics = audit_metrics(rows, draws=config['bootstrap_draws'])
    artifact = {'kind': 'post_hoc_outer_json_fence_sensitivity_not_new_inference', 'config': config,
                'stripped_wrappers': wrappers, 'metrics': metrics}
    (args.run / 'fence_sensitivity.json').write_text(json.dumps(artifact, indent=2, allow_nan=False) + '\n')
    for outcome in (strict, artifact):
        print(outcome['kind'], {(r['condition'], r['scope'], r['metric']): (r['numerator'], r['denominator'])
                               for r in outcome['metrics'] if r['metric'] in
                               ('accuracy','valid_json_rate','triplet_consistency','permutation_robust_accuracy',
                                'occluded_explicit_abstention','occluded_hallucination')})


if __name__ == '__main__':
    main()
