"""Measure the real answer gap per difficulty tier, for the factory form's difficulty hint.

For each tier 1-5 this builds four-triplet packs (no hidden-ball puzzles) for a few seeds and
reads, from every accepted puzzle, the settled-physics margin the generator recorded:
the vertical distance between the ball centers (height question) or their distance along the
wrist camera's horizontal axis (left-right question). Output: scripts/tier_gaps.json.

    MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa python scripts/measure_tier_gaps.py
"""

import contextlib
import io
import json
from multiprocessing import Pool
from pathlib import Path
import statistics
import sys
from tempfile import TemporaryDirectory

REPO = Path(__file__).resolve().parents[1]
SEEDS = range(100, 104)
TRIPLETS = 4


def measure(job):
    sys.path.insert(0, str(REPO))
    from proof.generate import build_pack
    seed, tier = job
    rows = []
    with TemporaryDirectory() as work, contextlib.redirect_stdout(io.StringIO()):
        case_ids, _ = build_pack(Path(work), seed, TRIPLETS, tier=tier, occluded=0)
        for case_id in case_ids:
            task = json.loads((Path(work) / case_id / 'task.json').read_text())
            rows.append({'tier': task['difficulty_level'], 'route': task['proof']['route'],
                         'margin_mm': task['proof']['margin_m'] * 1_000, 'margin_px': task['proof']['margin_px']})
    return rows


def main():
    jobs = [(seed, tier) for tier in range(1, 6) for seed in SEEDS]
    with Pool() as pool:
        rows = [row for batch in pool.map(measure, jobs) for row in batch]
    summary = {}
    for tier in range(1, 6):
        for route in ('world_height_order', 'wrist_horizontal_order'):
            mm = [r['margin_mm'] for r in rows if r['tier'] == tier and r['route'] == route]
            px = [r['margin_px'] for r in rows if r['tier'] == tier and r['route'] == route]
            summary.setdefault(str(tier), {})[route] = {
                'puzzles': len(mm), 'min_mm': round(min(mm), 1), 'median_mm': round(statistics.median(mm), 1),
                'max_mm': round(max(mm), 1), 'min_px': round(min(px), 1), 'max_px': round(max(px), 1)}
    report = {'seeds': list(SEEDS), 'triplets_per_pack': TRIPLETS, 'by_tier': summary}
    (REPO / 'scripts' / 'tier_gaps.json').write_text(json.dumps(report, indent=2, sort_keys=True) + '\n')
    print(json.dumps(summary, indent=1))


if __name__ == '__main__':
    main()
