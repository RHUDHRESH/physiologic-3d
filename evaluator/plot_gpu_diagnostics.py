"""Export Qwen diagnostic figures without overwriting the CPU probe figures."""
from argparse import ArgumentParser
import json
from pathlib import Path

from plot_results import (MODELS, prediction_rows, save_figure, tier_accuracy, unique_rows,
                          yaw_occlusion_accuracy)


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--predictions', type=Path, required=True)
    parser.add_argument('--output', type=Path, default=Path('figures'))
    args = parser.parse_args()
    rows = unique_rows(prediction_rows(args.predictions))
    models = {r['model'] for r in rows}
    if len(models) != 1 or len(rows) != 2500 or {r['condition'] for r in rows} != {'A', 'B', 'C0', 'A1', 'C1'}:
        raise ValueError('Expected one full five-condition Qwen comparison')
    MODELS[next(iter(models))] = 'Qwen2.5-VL-3B'
    baseline = [row for row in rows if row['condition'] in {'A', 'B', 'C0'}]
    manifest_path = args.output / 'figure_manifest.json'
    manifest = json.loads(manifest_path.read_text())
    for name, figure in (('qwen_accuracy_by_tier', tier_accuracy(rows)),
                         ('qwen_yaw_occlusion_accuracy', yaw_occlusion_accuracy(baseline))):
        save_figure(figure, args.output / name)
        manifest[name] = {'status': 'exported', 'files': [f'{name}.{s}' for s in ('png', 'pdf', 'svg')]}
    manifest_path.write_text(json.dumps(manifest, indent=2) + '\n')


if __name__ == '__main__':
    main()
