"""Compile separate, seed-isolated SFT supervision with typed recovery vectors."""

import argparse
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from contextlib import nullcontext
import json
import math
import multiprocessing as mp
import os
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
from tqdm import tqdm

from dataset_schema import CELLS, FILENAMES, PER_CELL, SFT_SCHEMA
from generate_benchmark import load_other_hashes, render_candidate
from sft_supervision import compile_unique_sft

SEED_START, SEED_STOP = 110_000, 130_000
DATA = Path(__file__).resolve().parent / 'data'
RECOVERY_SCHEMA = SFT_SCHEMA.append(pa.field('recovery', pa.struct([
    pa.field('applicable', pa.bool_(), nullable=False),
    *(pa.field(f'd{axis}_mm', pa.float64(), nullable=False) for axis in 'xyz'),
]), nullable=False))


def recovery_target(row):
    diagnostics = json.loads(row['diagnostics_json'])
    applicable = row['pillar_id'] == 4
    if applicable != ('corrective_translation_mm' in diagnostics):
        raise ValueError(f"Invalid recovery applicability for {row['task_id']}")
    xyz = diagnostics['corrective_translation_mm'] if applicable else (0.0, 0.0, 0.0)
    dx, dy, dz = map(float, xyz)
    if not all(map(math.isfinite, (dx, dy, dz))):
        raise ValueError(f"Nonfinite recovery target for {row['task_id']}")
    return dict(applicable=applicable, dx_mm=dx, dy_mm=dy, dz_mm=dz)


def finish_row(row, seen_prompts):
    row['task_id'] = f"recovery-sft-{row['seed']}"
    row.update(compile_unique_sft(row, seen_prompts))
    row['recovery'] = recovery_target(row)
    return row


def render_pool(workers):
    return (ProcessPoolExecutor(max_workers=workers, mp_context=mp.get_context('spawn'))
            if workers > 1 else nullcontext())


def check_renderer():
    import mujoco

    if mujoco.__version__ != '3.3.7' or os.environ.get('MUJOCO_GL') != 'osmesa':
        raise RuntimeError('Set MUJOCO_GL=osmesa and install mujoco==3.3.7 before rendering.')


def compile_corpus(output, eval_path, per_cell, master_seed, workers):
    check_renderer()
    evaluation = pq.ParquetFile(eval_path)
    if evaluation.metadata.num_rows != len(CELLS) * PER_CELL['eval']:
        raise ValueError('Expected the canonical 500-row evaluation manifest.')
    excluded = set(evaluation.read(columns=['seed'])['seed'].to_pylist())
    seen_hashes = load_other_hashes(eval_path)
    rng = np.random.default_rng(np.random.SeedSequence([master_seed, SEED_START]))
    permutation = rng.permutation(np.arange(SEED_START, SEED_STOP)).tolist()
    available = [seed for seed in permutation if seed not in excluded]
    streams = {cell: iter(available[i::len(CELLS)]) for i, cell in enumerate(CELLS)}
    rejections = {cell: Counter() for cell in CELLS}
    attempts = Counter()
    seen_prompts = set()
    output.parent.mkdir(parents=True, exist_ok=True)
    staging = output.with_suffix('.parquet.part')
    try:
        with render_pool(workers) as executor, pq.ParquetWriter(
            staging, RECOVERY_SCHEMA, compression='zstd', compression_level=3, use_dictionary=False,
        ) as writer, tqdm(total=per_cell * len(CELLS), desc='Compiling recovery SFT', unit='scene') as progress:
            render = executor.map if executor else map
            for _ in range(per_cell):
                accepted = {}
                for _ in range(64):
                    requests = [('sft', next(streams[cell]), *cell) for cell in CELLS if cell not in accepted]
                    for request, (row, frame_hashes, reason) in zip(requests, render(render_candidate, requests)):
                        cell = request[2:]
                        attempts[cell] += 1
                        if reason is None and seen_hashes & frame_hashes:
                            reason = 'duplicate-rendered-frame'
                        if reason is not None:
                            rejections[cell][reason] += 1
                            continue
                        seen_hashes.update(frame_hashes)
                        accepted[cell] = row
                        progress.update()
                    if len(accepted) == len(CELLS):
                        break
                else:
                    raise RuntimeError(f'Could not fill cells {set(CELLS) - accepted.keys()}')
                rows = [finish_row(accepted[cell], seen_prompts) for cell in CELLS]
                writer.write_table(pa.Table.from_pylist(rows, schema=RECOVERY_SCHEMA))
        staging.replace(output)
    finally:
        staging.unlink(missing_ok=True)
    ledger = {'master_seed': master_seed, 'candidate_interval': [SEED_START, SEED_STOP],
              'canonical_eval_seeds_in_interval': len(excluded.intersection(range(SEED_START, SEED_STOP))),
              'cells': {f'{p}:{d}': {'accepted': per_cell, 'attempts': attempts[p, d],
                                   'rejections': dict(rejections[p, d])} for p, d in CELLS}}
    output.with_suffix('.generation.json').write_text(json.dumps(ledger, sort_keys=True, indent=2) + '\n')
    print(f'Exported {per_cell * len(CELLS)} rows to {output}', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=DATA / 'proof' / FILENAMES['sft'])
    parser.add_argument('--eval', type=Path, default=DATA / FILENAMES['eval'])
    parser.add_argument('--per-cell', type=int, default=PER_CELL['sft'])
    parser.add_argument('--master-seed', type=int, default=42)
    parser.add_argument('--workers', type=int, default=1)
    args = parser.parse_args()
    if args.master_seed < 0 or min(args.workers, args.per_cell) <= 0:
        parser.error('Use a nonnegative master seed and positive counts.')
    protected = {(DATA / name).resolve() for name in FILENAMES.values()} | {args.eval.resolve()}
    if args.output.resolve() in protected:
        parser.error('Recovery output must be distinct from the legacy splits.')
    if args.per_cell != PER_CELL['sft'] and args.output.resolve() == (DATA / 'proof' / FILENAMES['sft']).resolve():
        parser.error('Use a separate --output for a smoke run.')
    compile_corpus(args.output, args.eval, args.per_cell, args.master_seed, args.workers)


if __name__ == '__main__':
    main()
