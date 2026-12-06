"""Verify the extracted PhysioLogic-3D release using only its consumer artifacts."""

import argparse
from collections import Counter
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path

import nbformat
from IPython.core.inputtransformer2 import TransformerManager
from PIL import Image
import pyarrow.parquet as pq
from tqdm.auto import tqdm

ROOT = Path(__file__).resolve().parent
SPLITS = {
    'eval': ('physiologic_eval_500.parquet', 25),
    'sft': ('physiologic_adaption_sft_1500.parquet', 75),
}
REQUIRED = {
    'task_id', 'seed', 'pillar_id', 'difficulty_level', 'question', 'caption',
    'choices', 'answer_index', 'measurement', 'unit', 'parameters_json',
    'diagnostics_json', 'raw_images', 'som_images',
}


def require(test, message):
    if not test:
        raise ValueError(message)


def inspect_frames(row, decode):
    raw, marked = row['raw_images'], row['som_images']
    label = row['task_id']
    require(len(raw) == len(marked) > 0, f'{label}: unmatched frame counts')
    require(any(a != b for a, b in zip(raw, marked)), f'{label}: no distinct overlay')
    for blob in (*raw, *marked):
        with Image.open(BytesIO(blob)) as image:
            require((image.format, image.mode, image.size) == ('PNG', 'RGB', (768, 384)),
                    f'{label}: frame layout differs from 768×384 RGB PNG')
            if decode:
                image.load()
    return {sha256(blob).digest() for blob in raw}


def verify_data(root, decode):
    known_ids, known_seeds = set(), set()
    raw_digests = {}
    eval_index, split_summary = {}, {}
    for split, (filename, per_cell) in SPLITS.items():
        dataset = pq.ParquetFile(root / 'data' / filename)
        schema = dataset.schema_arrow
        required = REQUIRED | ({'prompt', 'completion'} if split == 'sft' else set())
        require(required <= set(schema.names), f'{split}: missing fields {required - set(schema.names)}')
        require(not schema.metadata, f'{split}: Arrow schema metadata was not removed')
        require(all(not f.nullable for f in schema), f'{split}: nullable top-level field')
        size = per_cell * 20
        require(dataset.metadata.num_rows == size, f'{split}: unexpected row count')
        cells, options, prompts, images = Counter(), Counter(), set(), 0
        with tqdm(total=size, desc=f'Verifying {split} rows', unit='row') as bar:
            for batch in dataset.iter_batches(batch_size=16):
                for row in batch.to_pylist():
                    key, seed = row['task_id'], row['seed']
                    require(key not in known_ids and seed not in known_seeds, f'{key}: repeated ID/seed')
                    require((seed >= 10_000) == (split == 'eval'), f'{key}: incorrect seed range')
                    known_ids.add(key)
                    known_seeds.add(seed)
                    cells[row['pillar_id'], row['difficulty_level']] += 1
                    choices, index = row['choices'], row['answer_index']
                    require(len(choices) == len(set(choices)) == 4 and 0 <= index < 4,
                            f'{key}: invalid choices or answer')
                    options[index] += 1
                    for digest in inspect_frames(row, decode):
                        require(raw_digests.setdefault(digest, split) == split, f'{key}: image crosses splits')
                    images += len(row['raw_images']) + len(row['som_images'])
                    if split == 'eval':
                        eval_index[key] = (seed, row['pillar_id'], row['difficulty_level'], index)
                    else:
                        require(row['prompt'] not in prompts, f'{key}: duplicate SFT prompt')
                        prompts.add(row['prompt'])
                bar.update(batch.num_rows)
        expected = {(p, t): per_cell for p in range(1, 5) for t in range(1, 6)}
        require(cells == expected, f'{split}: unbalanced pillar/tier cells')
        split_summary[split] = {'rows': size, 'cells': len(cells), 'decoded_frames' if decode else 'frame_headers': images,
                                'correct_choice_counts': dict(sorted(options.items()))}
    return eval_index, split_summary


def verify_predictions(root, index):
    keys = set()
    path = root / 'results' / 'predictions.jsonl'
    if not path.exists():
        return 0
    with path.open(encoding='utf-8') as stream:
        for line in stream:
            row = json.loads(line)
            key = row['model'], row['condition'], row['task_id']
            require(key not in keys, f'duplicate prediction: {key}')
            keys.add(key)
            expected = tuple(row[k] for k in ('seed', 'pillar_id', 'difficulty_level', 'answer_index'))
            require(index.get(row['task_id']) == expected, f'prediction/key mismatch: {key}')
            verdict = row.get('prediction')
            require(verdict is None or type(verdict) is int and 0 <= verdict < 4, f'invalid prediction: {key}')
            require(row['correct'] == (verdict == row['answer_index']), f'prediction/scoring mismatch: {key}')
    return len(keys)


def verify_notebook(root):
    path = root / 'notebooks' / 'Colab_GPU_VLM_Eval_and_QLoRA.ipynb'
    notebook = nbformat.read(path, as_version=4)
    nbformat.validate(notebook)
    transform = TransformerManager().transform_cell
    codes = [cell.source for cell in notebook.cells if cell.cell_type == 'code']
    for index, source in enumerate(codes, 1):
        require(source.strip(), f'empty notebook code cell {index}')
        compile(transform(source), f'{path.name}:code-{index}', 'exec')
    return len(codes)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--headers-only', action='store_true', help='skip full PNG decoding')
    args = parser.parse_args()
    index, split_summary = verify_data(ROOT, not args.headers_only)
    summary = {'datasets': split_summary, 'prediction_rows': verify_predictions(ROOT, index),
               'notebook_code_cells_checked': verify_notebook(ROOT)}
    print(json.dumps(summary, indent=2))


if __name__ == '__main__':
    main()
