"""Prove that the factory's default recipe still writes byte-identical packs.

The check generates seed 42 with 12 triplets three ways and compares the sha256
of every output file:

1. ``baseline``: the generator as it was at ``--baseline-ref`` (a git commit from
   before the recipe controls were added), run from a temporary git worktree.
2. ``cli_defaults``: the current tree's CLI with no new flags.
3. ``api_explicit_defaults``: the current tree's ``generate()`` with every new
   keyword spelled out at its default value (skipped if the tree has no such
   keywords yet).

With ``--against-json`` the baseline hashes come from a recorded JSON file
instead of a git worktree, so the check also runs on a checkout without history.

Run from the repository root:

    MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa \
        python scripts/check_default_identity.py --output scripts/default_identity_seed42_t12.json

Exit status is 0 only if every file in every run matches the baseline.
Hashes depend on the MuJoCo, OSMesa/EGL, NumPy and Pillow builds, so compare
runs made on the same machine image (the JSON records the versions used).
"""

import argparse
import hashlib
import inspect
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
from tempfile import TemporaryDirectory

REPO = Path(__file__).resolve().parents[1]
DEFAULT_BASELINE_REF = 'b9dac25'
SEED, TRIPLETS = 42, 12


def tree_hashes(root):
    root = Path(root)
    return {path.relative_to(root).as_posix(): hashlib.sha256(path.read_bytes()).hexdigest()
            for path in sorted(root.rglob('*')) if path.is_file()}


def compare(baseline, candidate):
    missing = sorted(set(baseline) - set(candidate))
    extra = sorted(set(candidate) - set(baseline))
    changed = sorted(name for name in set(baseline) & set(candidate) if baseline[name] != candidate[name])
    return {'identical': not (missing or extra or changed), 'files': len(candidate),
            'missing': missing, 'extra': extra, 'changed': changed}


def git(*args, cwd=REPO):
    return subprocess.run(['git', *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


def run_cli(source_root, output, extra=()):
    subprocess.run([sys.executable, '-m', 'proof.generate', '--output', str(output), '--seed', str(SEED),
                    '--triplets', str(TRIPLETS), *extra], cwd=source_root, check=True,
                   stdout=subprocess.DEVNULL, env={**os.environ, 'PYTHONHASHSEED': '0'})
    return tree_hashes(output)


def baseline_from_ref(ref, scratch):
    worktree = scratch / 'baseline-worktree'
    git('worktree', 'add', '--detach', str(worktree), ref)
    try:
        return run_cli(worktree, scratch / 'baseline-pack'), git('rev-parse', ref)
    finally:
        git('worktree', 'remove', '--force', str(worktree))


def environment():
    versions = {'python': platform.python_version()}
    for name in ('mujoco', 'numpy', 'PIL'):
        try:
            versions[name] = __import__(name).__version__
        except Exception as error:  # record, never hide, a missing dependency
            versions[name] = f'unavailable: {error}'
    versions['MUJOCO_GL'] = os.environ.get('MUJOCO_GL')
    versions['platform'] = platform.platform()
    return versions


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--baseline-ref', default=DEFAULT_BASELINE_REF,
                        help='git commit whose generator defines the expected bytes')
    parser.add_argument('--against-json', type=Path,
                        help='use the baseline_sha256 map of a previous report instead of a git worktree')
    parser.add_argument('--record-only', action='store_true',
                        help='only generate and record the baseline hashes (use before changing the generator)')
    parser.add_argument('--output', type=Path, help='where to write the JSON report')
    args = parser.parse_args(argv)

    report = {'seed': SEED, 'triplets': TRIPLETS, 'environment': environment(),
              'current_commit': git('rev-parse', 'HEAD'),
              'current_tree_dirty': bool(git('status', '--porcelain', '--', 'proof'))}
    with TemporaryDirectory(prefix='identity-') as scratch:
        scratch = Path(scratch)
        if args.against_json:
            recorded = json.loads(args.against_json.read_text())
            baseline = recorded['baseline_sha256']
            report['baseline'] = {'source': str(args.against_json), 'commit': recorded.get('baseline_commit')}
            report['baseline_commit'] = recorded.get('baseline_commit')
        else:
            baseline, commit = baseline_from_ref(args.baseline_ref, scratch)
            report['baseline'] = {'source': f'git worktree at {args.baseline_ref}', 'commit': commit}
            report['baseline_commit'] = commit
        report['baseline_files'] = len(baseline)
        report['baseline_sha256'] = baseline
        runs = {}
        if not args.record_only:
            runs['cli_defaults'] = compare(baseline, run_cli(REPO, scratch / 'cli-defaults'))
            sys.path.insert(0, str(REPO))
            from proof import generate as module
            keywords = inspect.signature(module.generate).parameters
            if {'routes', 'tier', 'occluded'} <= set(keywords):
                explicit = scratch / 'api-explicit'
                # Trees with the objects option also spell out its classic value, which must change nothing.
                look = {'objects': 'classic'} if 'objects' in keywords else {}
                module.generate(explicit, SEED, TRIPLETS, routes=list(module.ROUTES), tier=None, occluded=4, **look)
                runs['api_explicit_defaults'] = compare(baseline, tree_hashes(explicit))
            else:
                runs['api_explicit_defaults'] = {'skipped': 'generate() has no recipe keywords in this tree'}
        report['runs'] = runs
        checked = [run for run in runs.values() if 'identical' in run]
        report['identical'] = bool(checked) and all(run['identical'] for run in checked)
    rendered = json.dumps(report, indent=2, sort_keys=True) + '\n'
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(rendered)
    summary = {name: {k: run.get(k) for k in ('identical', 'files', 'skipped') if k in run} for name, run in runs.items()}
    print(json.dumps({'baseline_files': len(baseline), 'runs': summary, 'identical': report['identical']}, indent=2))
    return 0 if (args.record_only or report['identical']) else 1


if __name__ == '__main__':
    raise SystemExit(main())
