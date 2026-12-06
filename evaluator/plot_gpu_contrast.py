"""Plot matched raw and marked test accuracy before and after adapter training."""
from argparse import ArgumentParser
from pathlib import Path
import json

import matplotlib.pyplot as plt
from matplotlib.ticker import PercentFormatter

from plot_results import save_figure


def plot_contrast(summary):
    scores = {row['condition']: row for row in summary['metrics']
              if row['pillar_id'] == row['difficulty_level'] == 0}
    order = ('A', 'A1', 'C0', 'C1')
    totals = {scores[condition]['n'] for condition in order}
    if len(totals) != 1:
        raise ValueError('Plot requires the same number of paired test tasks in all four conditions')
    (n,) = totals
    fig, ax = plt.subplots(figsize=(6.9, 4.2), layout='constrained')
    contrasts = {r['contrast']: r for r in summary['contrasts'] if r['pillar_id'] == 0}
    for a, b, text, contrast, color, mark, delta in [
            ('A', 'A1', 'Raw', 'raw_tuning_gain', '#2166ac', 'o', -0.055),
            ('C0', 'C1', 'Marked', 'overlay_tuning_gain', '#ad4819', 's', 0.055)]:
        p, q = scores[a]['accuracy'], scores[b]['accuracy']
        change = contrasts[contrast]
        label = f'{text}: {100*change["estimate"]:+.1f} pp'
        if change['ci_low'] is not None:
            label += f' [{100*change["ci_low"]:+.1f}, {100*change["ci_high"]:+.1f}]'
        ax.plot([delta, 1 + delta], [p, q], color=color, marker=mark,
                linestyle='-' if a == 'A' else '--', linewidth=2.2, markersize=7, label=label)
        for x, value in ((delta, p), (1 + delta, q)):
            offset = 9 if a == 'A' else -10
            if value < 0.06:
                offset = 9 if a == 'A' else 21
            elif value > 0.94:
                offset = -22 if a == 'A' else -10
            ax.annotate(f'{value:.1%}', xy=(x, value), textcoords='offset points',
                        xytext=(0, offset), va='bottom' if offset > 0 else 'top',
                        ha='center', color=color, fontsize=9)
    ax.set(xlim=(-0.3, 1.3), ylim=(0, 1), ylabel='Held-out accuracy',
           title=f'Qwen2.5-VL-3B adaptation • {n} paired held-out scenes')
    ax.set_xticks([0, 1], ['Base', 'Derivation QLoRA'])
    ax.yaxis.set_major_formatter(PercentFormatter(1))
    ax.grid(axis='y', alpha=0.25)
    ax.spines[['top', 'right']].set_visible(False)
    ax.legend(loc='upper center', bbox_to_anchor=(0.5, -0.15), frameon=False,
              title='Tuning change in percentage points [95% paired interval]')
    return fig


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--summary', type=Path, required=True)
    parser.add_argument('--output', type=Path, default=Path('figures/sft_overlay_contrast'))
    parser.add_argument('--manifest', type=Path)
    args = parser.parse_args()
    summary = json.loads(args.summary.read_text())
    save_figure(plot_contrast(summary), args.output)
    if args.manifest:
        manifest = json.loads(args.manifest.read_text())
        manifest['sft_overlay_contrast'] = {'status': 'exported',
            'files': [args.output.with_suffix(f'.{s}').name for s in ('png', 'pdf', 'svg')]}
        args.manifest.write_text(json.dumps(manifest, indent=2) + '\n')


if __name__ == '__main__':
    main()
