"""Build and checksum a release ZIP without including runtime state or credentials."""

import argparse
from hashlib import file_digest, sha256
import json
from pathlib import Path
import re
from subprocess import check_output
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

from tqdm.auto import tqdm

ROOT = Path(__file__).resolve().parent
ALLOWED_DIRS = {'generator', 'validator', 'data', 'evaluator', 'notebooks', 'figures', 'results', 'tests', 'SUBMISSION_REPORT.assets'}
ALLOWED_TYPES = {'.py', '.ipynb', '.parquet', '.png', '.svg', '.pdf', '.json', '.jsonl', '.csv', '.txt', '.md', '.yaml', '.yml', '.toml', '.xml'}
EXCLUDE = re.compile(r'(^|[-_.])(smoke|scratch|tmp|secret|credentials|checkpoint|token|venv)([-_.]|$)', re.I)
PROOF_DIRS = {'proof', 'judges', 'docs', 'harbor'}
PROOF_TYPES = {'.npy', '.npz', '.sh', '.pptx', '.mp4', '.webm'}


def release_inputs(proof=False):
    found = check_output(['find', '.', '-type', 'f', '-print0'], cwd=ROOT)
    for relative_name in sorted(filter(None, found.decode().split('\0'))):
        relative = Path(relative_name)
        path = ROOT / relative
        types = ALLOWED_TYPES | (PROOF_TYPES if proof else set())
        directories = ALLOWED_DIRS | (PROOF_DIRS if proof else set())
        if not path.is_file() or path.is_symlink():
            continue
        if proof and (path.name == 'Dockerfile' or relative.as_posix() == '.dockerignore'):
            if relative.parts[0] in directories or len(relative.parts) == 1:
                yield path
            continue
        if path.suffix not in types or (len(relative.parts) > 1 and relative.parts[0] not in directories):
            continue
        if 'adapter' in relative.parts:
            continue
        if not proof and (relative.parts[:2] == ('data', 'proof')
                          or any(part.startswith(('proof_', 'recovery_', 'test_proof_', 'test_recovery_'))
                                 for part in relative.parts)
                          or relative.name in {'PROOF_EDITION_REPORT.md', 'JUDGES_START_HERE.md',
                                               'export_recovery.py', 'audit_recovery.py', 'gates.py',
                                               'mutation_audit.py', 'sensor_geometry.py'}):
            continue
        if any(part.startswith(('.', '__')) or EXCLUDE.search(part) for part in relative.parts):
            continue
        yield path


def package(output, proof=False):
    manifest = []
    temporary = output.with_suffix('.zip.tmp')
    with ZipFile(temporary, 'w', compression=ZIP_DEFLATED, compresslevel=3) as archive:
        for path in tqdm(list(release_inputs(proof)), desc='Packing release', unit='file'):
            name = (Path(ROOT.name) / path.relative_to(ROOT)).as_posix()
            if path.suffix == '.ipynb':
                notebook = json.loads(path.read_text(encoding='utf-8'))
                for cell in notebook['cells']:
                    if cell['cell_type'] == 'code':
                        cell['outputs'] = []
                        cell['execution_count'] = None
                portable = (json.dumps(notebook, ensure_ascii=False, indent=1) + '\n').encode()
                digest = sha256(portable).hexdigest()
                archive.writestr(name, portable)
            else:
                with path.open('rb') as handle:
                    digest = file_digest(handle, 'sha256').hexdigest()
                compression = ZIP_STORED if path.suffix in {'.parquet', '.png', '.pdf'} else ZIP_DEFLATED
                archive.write(path, name, compress_type=compression)
            manifest.append(f'{digest}  {name}')
        archive.writestr(f'{ROOT.name}/SHA256SUMS.txt', '\n'.join(manifest) + '\n')
    with ZipFile(temporary) as archive:
        failure = archive.testzip()
    if failure:
        raise ValueError(f'ZIP integrity check failed: {failure}')
    temporary.replace(output)
    print(f'{output}: {len(manifest)} files, {output.stat().st_size:,} bytes')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path)
    parser.add_argument('--proof', action='store_true')
    args = parser.parse_args()
    name = 'physiologic_3d_proof_edition.zip' if args.proof else 'physiologic_3d_submission.zip'
    package(args.output or ROOT.parent / name, proof=args.proof)


if __name__ == '__main__':
    main()
