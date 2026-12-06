"""Verify the upgraded corpus from disk."""

import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import json
import math
from pathlib import Path
import re

import pyarrow.parquet as pq
from tqdm import tqdm

from audit_dataset import (
    completion_valid, image_signature, pairwise_diversity, physical_label_valid, reported_exposure_valid,
)
from dataset_schema import CELLS, FILENAMES, PER_CELL
from export_recovery import (
    DATA, RECOVERY_SCHEMA, SEED_START, SEED_STOP, check_renderer, recovery_target, render_pool,
)
from generate_benchmark import load_other_hashes, render_candidate
from sft_supervision import compile_unique_sft


def digest(path):
    hasher = sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1 << 20), b''):
            hasher.update(chunk)
    return hasher.hexdigest()


def recovery_matches_knob(diagnostics, parameters, xyz):
    axis, knob = {
        'slip': (1, 'slip_mm'), 'hover': (2, 'hover_mm'),
        'graze': (1, 'lateral_excursion_mm'), 'closure': (0, 'drawer_gap_mm'),
    }[diagnostics['failure_class']]
    expected = tuple(-parameters[knob] if i == axis else 0. for i in range(3))
    return all(math.isclose(a, b, rel_tol=0, abs_tol=1e-9) for a, b in zip(xyz, expected))


def replay(rows, workers):
    check_renderer()
    requests = [('sft', row['seed'], row['pillar_id'], row['difficulty_level']) for row in rows]
    exclude = {'task_id', 'prompt', 'completion', 'recovery'}
    with render_pool(workers) as executor:
        render = executor.map if executor else map
        return sum(
            reason is None and all(observed[key] == value for key, value in expected.items() if key not in exclude)
            for expected, (observed, _, reason) in zip(rows, render(render_candidate, requests))
        )


def proof_membership(directory):
    manifest = json.loads((directory / 'manifest.json').read_text())
    case_ids = manifest['case_ids']
    if not case_ids or set(case_ids) != {item.parent.name for item in directory.glob('*/task.json')}:
        raise ValueError(f'Proof case folders do not match {directory}/manifest.json')
    tasks = [json.loads((directory / case / 'task.json').read_text()) for case in case_ids]
    if len({task['case_id'] for task in tasks}) != len(case_ids) or any(
        task['case_id'] != case for task, case in zip(tasks, case_ids)
    ):
        raise ValueError('Proof case identifiers must be unique and match the manifest.')
    return {task['seed'] for task in tasks}


def audit(path, eval_path, proof_eval_dir, per_cell, workers):
    proof_seeds = proof_membership(proof_eval_dir) if proof_eval_dir else None
    gates = []

    def gate(name, passed, value, threshold):
        gates.append(dict(gate=name, passed=bool(passed), value=float(value), threshold=threshold))

    parquet = pq.ParquetFile(path)
    schema_ok = parquet.schema_arrow.equals(RECOVERY_SCHEMA, check_metadata=True)
    if not schema_ok:
        raise ValueError(f'Expected exact non-nullable recovery schema: {parquet.schema_arrow}')
    gate('schema', schema_ok, int(schema_ok), 'exact schema with no metadata')
    expected = len(CELLS) * per_cell
    gate('row_count', parquet.metadata.num_rows == expected, parquet.metadata.num_rows, f'= {expected}')
    replay_positions = {int(i * (expected - 1) / 7) for i in range(8)} | {3, 7, 11, 15, 19}
    ids, seeds, order, prompts, replays = [], [], [], [], []
    rendered, seen_prompts = set(), set()
    failures = defaultdict(list)
    panels = defaultdict(set)
    p4_count = 0
    for batch in tqdm(parquet.iter_batches(batch_size=16), desc='Auditing recovery Parquet', unit='batch'):
        batch.validate(full=True)
        for row in batch.to_pylist():
            identifier, seed, pillar, tier = (row[key] for key in ('task_id', 'seed', 'pillar_id', 'difficulty_level'))
            if len(ids) in replay_positions:
                replays.append(row)
            p4_count += pillar == 4
            ids.append(identifier)
            seeds.append(seed)
            order.append((pillar, tier))
            prompts.append(row['prompt'])
            diagnostics = json.loads(row['diagnostics_json'])
            parameters = json.loads(row['parameters_json'])
            images, overlays = row['raw_images'], row['som_images']
            raw_hashes = [image_signature(image, panels) for image in images]
            overlay_hashes = [image_signature(image, panels) for image in overlays]
            frame_hashes = set(raw_hashes + overlay_hashes)
            valid_choices = (len(row['choices']) == 4 and len(set(row['choices'])) == 4
                             and all(choice.strip() for choice in row['choices']) and 0 <= row['answer_index'] < 4)
            options = re.findall(r'^([A-D])\. (.+)$', row['prompt'], flags=re.M)
            target = row['recovery']
            xyz = tuple(target[f'd{axis}_mm'] for axis in 'xyz')
            expected_text = compile_unique_sft(row, seen_prompts)
            checks = {
                'seed_and_identifier': SEED_START <= seed < SEED_STOP and identifier == f'recovery-sft-{seed}',
                'text_and_parameters': bool(row['question'].strip() and row['caption'].strip()) and isinstance(parameters, dict),
                'physical_label': valid_choices and math.isfinite(row['measurement']) and physical_label_valid(row, diagnostics),
                'frame_pairs': len(images) == len(overlays) == (4 if pillar == 4 else 1),
                'overlay_changes_pixels': all(a != b for a, b in zip(raw_hashes, overlay_hashes)),
                'row_frame_disjointness': not (frame_hashes & rendered),
                'recorded_target_exposure': reported_exposure_valid(diagnostics, len(images)),
                'prompt_options': [label for label, _ in options] == list('ABCD') and len({text for _, text in options}) == 4,
                'full_supervision_recompile': all(row[key] == value for key, value in expected_text.items()),
                'completion': valid_choices and completion_valid(row),
                'typed_recovery': target == recovery_target(row) and all(map(math.isfinite, xyz))
                and (math.isclose(math.hypot(*xyz), row['measurement'], rel_tol=0, abs_tol=1e-9)
                     if target['applicable'] else xyz == (0., 0., 0.)),
                'signed_correction_against_scene_knob': not target['applicable'] or
                recovery_matches_knob(diagnostics, parameters, xyz),
            }
            for name, passed in checks.items():
                if not passed:
                    failures[name].append(identifier)
            rendered.update(frame_hashes)
    for name in checks:
        gate(name, not failures[name], len(failures[name]), '0 violating rows')
    mismatches = len(order) - sum(a == b for a, b in zip(order, CELLS * per_cell))
    gate('interleaving', order == list(CELLS * per_cell), mismatches, '0 mismatched positions')
    gate('unique_ids', len(set(ids)) == expected, len(set(ids)), f'= {expected}')
    gate('unique_seeds', len(set(seeds)) == expected, len(set(seeds)), f'= {expected}')
    gate('unique_prompts', len(set(prompts)) == expected, len(set(prompts)), f'= {expected}')
    gate('applicable_vectors', p4_count == 5 * per_cell, p4_count, f'= {5 * per_cell} Pillar 4 rows')
    eval_seeds = pq.read_table(eval_path, columns=['seed'])['seed'].to_pylist()
    gate('canonical_eval_population', len(eval_seeds) == len(set(eval_seeds)) == 500, len(set(eval_seeds)), '= 500 unique seeds')
    shared_seeds = set(seeds) & set(eval_seeds)
    gate('canonical_eval_seed_overlap', not shared_seeds, len(shared_seeds), '= 0')
    shared_frames = rendered & load_other_hashes(eval_path)
    gate('canonical_eval_packed_frame_overlap', not shared_frames, len(shared_frames), '= 0')
    if proof_seeds is not None:
        shared = set(seeds) & proof_seeds
        reserved = proof_seeds.intersection(range(SEED_START, SEED_STOP))
        gate('proof_eval_seed_overlap', not shared, len(shared), '= 0')
        gate('proof_eval_allocation_overlap', not reserved, len(reserved), '= 0')
    diversity = pairwise_diversity(prompts, ids)
    gate('tfidf_cosine_p99', diversity['p99'] < .72, diversity['p99'], '< 0.72')
    stems = {prompt.rsplit('\n\n', 2)[-2] for prompt in prompts if '\n\n' in prompt}
    if per_cell == PER_CELL['sft']:
        gate('distinct_question_stems', len(stems) >= 24, len(stems), '>= 24')
    ledger = json.loads(path.with_suffix('.generation.json').read_text())
    counts = Counter(f'{p}:{d}' for p, d in order)
    reconciled = sum(counts[cell] == entry['accepted'] == entry['attempts'] - sum(entry['rejections'].values())
                     for cell, entry in ledger['cells'].items())
    gate('generation_reconciliation', reconciled == len(CELLS) == len(ledger['cells']), reconciled, f'= {len(CELLS)} cells')
    passed_replay = replay(replays, workers)
    gate('raw_scene_replay', passed_replay == len(replays) == len(replay_positions), passed_replay,
         f'= {len(replay_positions)} exact CPU row replays before text compilation')
    gate('min_seed', min(seeds) >= SEED_START, min(seeds), f'>= {SEED_START}')
    gate('max_seed', max(seeds) < SEED_STOP, max(seeds), f'< {SEED_STOP}')
    return {'rows': len(ids), 'seed_min': min(seeds), 'seed_max': max(seeds), 'counts_by_cell': dict(counts),
            'corpus_sha256': digest(path), 'canonical_eval_sha256': digest(eval_path),
            'proof_eval_manifest': str(proof_eval_dir) if proof_eval_dir else None,
            'frame_hashes': len(rendered), 'diversity': diversity, 'gates': gates,
            'failure_examples': {name: ids[:5] for name, ids in failures.items() if ids},
            'all_gates_passed': all(result['passed'] for result in gates)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--path', type=Path, default=DATA / 'proof' / FILENAMES['sft'])
    parser.add_argument('--eval', type=Path, default=DATA / FILENAMES['eval'])
    parser.add_argument('--proof-eval-dir', type=Path)
    parser.add_argument('--per-cell', type=int, default=PER_CELL['sft'])
    parser.add_argument('--workers', type=int, default=1)
    args = parser.parse_args()
    if args.per_cell < 1 or args.workers < 1:
        parser.error('Use positive counts.')
    report = audit(args.path, args.eval, args.proof_eval_dir, args.per_cell, args.workers)
    args.path.with_suffix('.audit.json').write_text(json.dumps(report, sort_keys=True, indent=2) + '\n')
    for result in report['gates']:
        print(f"{'PASS' if result['passed'] else 'FAIL'} {result['gate']}: {result['value']} ({result['threshold']})")
    return 0 if report['all_gates_passed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
