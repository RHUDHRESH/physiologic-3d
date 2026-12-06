"""Preflight the real Qwen checkpoint and one derivation-supervised optimizer step."""
from argparse import ArgumentParser
from pathlib import Path
import math
import json

from .cpu import write_artifacts
from .vlm import DEFAULT_MODEL, evaluate, load_model, train_overlay_adapter


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--model', default=DEFAULT_MODEL)
    parser.add_argument('--output', type=Path, default=Path('results/gpu_smoke'))
    parser.add_argument('--reuse-base', type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    evaluation = Path('data/physiologic_eval_500.parquet')
    adaptation = Path('data/physiologic_adaption_sft_1500.parquet')
    model, processor = load_model(args.model)
    if args.reuse_base:
        predictions = [json.loads(line) for line in args.reuse_base.read_text().splitlines()]
        assert len(predictions) == 60 and {p['model'] for p in predictions} == {args.model}
    else:
        predictions = evaluate(model, processor, evaluation, args.model, ('A', 'B', 'C0'), 1,
                               args.output / 'progress.jsonl', explanation=True)
    model, tuning = train_overlay_adapter(model, processor, adaptation, args.output / 'adapter',
                                         steps=1, explanation=True)
    if not all(math.isfinite(parameter.detach().float().norm().item())
               for parameter in model.parameters() if parameter.requires_grad):
        raise FloatingPointError('Non-finite adapter parameters after smoke step')
    predictions.extend(evaluate(model, processor, evaluation, args.model, ('A1', 'C1'), 1,
                                args.output / 'progress.jsonl', explanation=True))
    write_artifacts(args.output, predictions, settings={
        'model': args.model, 'population': 'first task per pillar-tier; execution smoke only',
        'qlora': tuning, 'purpose': 'Verify GPU publishing inputs and paired scoring, not recovery.'})


if __name__ == '__main__':
    main()
