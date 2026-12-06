"""Score four answer-token logits under matched base and derivation-QLoRA conditions."""
from argparse import ArgumentParser
from itertools import batched
from pathlib import Path
from string import ascii_uppercase
from time import perf_counter

from tqdm.auto import tqdm

from .cpu import write_artifacts
from .protocol import load_png, make_input, prediction_row
from .vlm import (DEFAULT_MODEL, check_disjoint, conversation, load_model, select_eval_rows,
                  train_overlay_adapter)


def infer_batch(model, processor, rows, condition):
    import torch

    items = [make_input(row, condition, allow_explanation=True) for row in rows]
    texts = [processor.apply_chat_template(conversation(item), tokenize=False, add_generation_prompt=True)
             for item in items]
    frames = [load_png(payload) for item in items for payload in item.images]
    encoded = processor(text=texts, images=frames or None, return_tensors='pt', padding=True)
    if frames and encoded['image_grid_thw'].shape[0] != len(frames):
        raise ValueError('Batched camera groups were not preserved')
    if not frames and 'pixel_values' in encoded:
        raise ValueError('Caption-only scoring got pixels')
    tokenizer = processor.tokenizer
    tokens = [tokenizer.encode(x, add_special_tokens=False) for x in ascii_uppercase[:4]]
    if any(len(x) != 1 for x in tokens) or len({x[0] for x in tokens}) != 4:
        raise ValueError('The four constrained answers must have distinct single-token IDs')
    if not encoded.attention_mask[:, -1].all():
        raise ValueError('Batched scoring requires left padding')
    with torch.inference_mode():
        logits = model(**encoded.to(model.device), use_cache=False).logits[:, -1, [x[0] for x in tokens]]
        if not torch.isfinite(logits).all():
            raise FloatingPointError('Non-finite answer logits')
        return logits.argmax(-1).tolist()


def evaluate_contrast(model, processor, rows, conditions, model_label, batch_size):
    model.eval()
    processor.tokenizer.padding_side = 'left'
    predictions = []
    with tqdm(total=len(rows) * len(conditions), desc='Scoring ' + ','.join(conditions), unit='item') as bar:
        for condition in conditions:
            for group in batched(rows, batch_size):
                guesses = infer_batch(model, processor, group, condition)
                predictions.extend(prediction_row(row, model_label, condition, guess)
                                   for row, guess in zip(group, guesses, strict=True))
                bar.update(len(group))
    return predictions


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--per-cell', type=int, default=25)
    parser.add_argument('--batch-size', type=int, default=4)
    parser.add_argument('--steps', type=int, default=120)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    evaluation = Path('data/physiologic_eval_500.parquet')
    adaptation = Path('data/physiologic_adaption_sft_1500.parquet')
    check_disjoint(evaluation, adaptation)
    rows = list(select_eval_rows(evaluation, args.per_cell))
    if len(rows) != 20 * args.per_cell:
        raise ValueError('Incomplete held-out strata')
    started = perf_counter()
    model, processor = load_model()
    processor.tokenizer.padding_side = 'left'
    label = f'{DEFAULT_MODEL}:constrained-letter:steps{args.steps}:n{len(rows)}'
    # Regression check that batching does not change the chosen option on a
    # single-frame and a four-frame example, for both visual and blind inputs.
    probes = (rows[0], rows[-1])
    for condition in ('A', 'B', 'C0'):
        batched_probes = infer_batch(model, processor, probes, condition)
        single_probes = [infer_batch(model, processor, (row,), condition)[0] for row in probes]
        if batched_probes != single_probes:
            raise ValueError(f'Unstable batched answer at preflight for {condition}')
    base = evaluate_contrast(model, processor, rows, ('A', 'B', 'C0'), label, args.batch_size)
    settings = {'model': DEFAULT_MODEL, 'checkpoint_revision': getattr(model.config, '_commit_hash', None),
                'population': f'first {args.per_cell} tasks per pillar × tier of the held-out split',
                'decoding': 'highest first response token logit constrained to A/B/C/D, no abstention',
                'qlora': 'base evaluated; training pending'}
    write_artifacts(args.output, base, settings=settings)
    model, tuning = train_overlay_adapter(model, processor, adaptation, args.output / 'adapter',
                                         steps=args.steps, explanation=True, log_step=None)
    tuned = evaluate_contrast(model, processor, rows, ('A1', 'C1'), label, args.batch_size)
    settings.update(qlora=tuning, wall_seconds=perf_counter() - started)
    summary = write_artifacts(args.output, base + tuned, settings=settings)
    print([r for r in summary['metrics'] if r['pillar_id'] == r['difficulty_level'] == 0], flush=True)


if __name__ == '__main__':
    main()
