"""Package only the standalone AWS demo, proof runtime, and reproducibility checks."""

from hashlib import sha256
from pathlib import Path
from subprocess import check_output
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
FILES = (
    'Dockerfile.demo', 'Dockerfile.demo.dockerignore',
    'generator/physics_verifier.py', 'generator/scene_composer.py', 'generator/som_renderer.py',
    'proof/generate.py', 'proof/optical.py', 'proof/scenes.py', 'proof/README.md',
    'validator/gates.py', 'validator/mutation_audit.py', 'validator/sanity_checks.py', 'validator/sensor_geometry.py',
    'demo/server.py', 'demo/requirements.txt', 'demo/static/index.html', 'demo/static/app.js', 'demo/static/style.css',
    'demo/static/showcase.html', 'demo/static/showcase.js', 'demo/static/showcase.css',
    'demo/smoke_http.py', 'demo/browser_smoke.py', 'demo/showcase_smoke.py', 'demo/package_demo.py',
    'demo/AWS_RUNBOOK.md', 'demo/LOCAL_DOCKER_VERIFICATION.md',
    'demo-review/proof-demo-desktop.png', 'demo-review/proof-demo-mobile.png', 'demo-review/live-comparison.png',
    'demo-review/showcase-desktop.png', 'demo-review/showcase-mobile.png', 'tests/test_demo_api.py',
)


def write_readable(archive, entry, content):
    info = ZipInfo(entry)
    info.create_system = 3  # Unix modes are otherwise lost by writestr().
    info.external_attr = 0o100644 << 16
    archive.writestr(info, content, compress_type=ZIP_DEFLATED)


def main():
    destination = ROOT.parent / 'physiologic_3d_aws_showcase.zip'
    temporary = destination.with_suffix('.zip.tmp')
    paths = {name: name for name in FILES}
    found = check_output(['find', 'demo/static/evidence', '-type', 'f', '-print0'], cwd=ROOT)
    for name in sorted(filter(None, found.decode().split('\0'))):
        if Path(name).suffix in {'.json', '.png', '.webp', '.svg', '.jpg', '.jpeg'}:
            paths[name] = name
    if 'demo/static/evidence/evidence.json' not in paths:
        raise ValueError('Expected the verified showcase snapshot before packaging')
    paths['README.md'] = 'demo/DEMO_START_HERE.md'
    paths['demo/DEMO_START_HERE.md'] = 'demo/DEMO_START_HERE.md'
    # Use the same allowlist under both modern and legacy Docker builders.
    paths['.dockerignore'] = 'Dockerfile.demo.dockerignore'
    with ZipFile(temporary, 'w', compression=ZIP_DEFLATED) as archive:
        manifest = []
        for target, source in paths.items():
            entry = f'physiologic_3d_aws_demo/{target}'
            content = (ROOT / source).read_bytes()
            write_readable(archive, entry, content)
            manifest.append(f'{sha256(content).hexdigest()}  {entry}')
        write_readable(archive, 'physiologic_3d_aws_demo/SHA256SUMS.txt', '\n'.join(manifest) + '\n')
    with ZipFile(temporary) as archive:
        broken = archive.testzip()
    if broken:
        raise ValueError(f'Corrupt archive member: {broken}')
    temporary.replace(destination)
    print(f'{destination.name}: {destination.stat().st_size:,} bytes')


if __name__ == '__main__':
    main()
