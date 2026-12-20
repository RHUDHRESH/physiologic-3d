"""Create the compute-only bundle and a separate private reference archive."""
from pathlib import Path
from zipfile import ZipFile,ZipInfo,ZIP_DEFLATED
from hashlib import sha256
import json,re,sys,subprocess,uuid
D=Path(__file__).resolve().parent
P=D.parent
O=P/'orders-local'/'scale100'
def digest(b):return sha256(b).hexdigest()
def pack(name,files):
    path=P/name
    for filename,data in files.items():
        if re.search(rb'(?<![a-zA-Z0-9+/])(?:sk-ant-[a-zA-Z0-9_-]{16,}|AIza[a-zA-Z0-9_-]{35}|AQ\.[a-zA-Z0-9_-]{40,}|-----BEGIN (?:RSA )?PRIVATE KEY)',data):
            raise ValueError('Review '+filename)
    files['SHA256SUMS']=''.join(digest(b)+'  '+f+'\n' for f,b in sorted(files.items())).encode()
    with ZipFile(path,'w') as z:
        for f,b in files.items():
            info=ZipInfo(f,(2026,12,19,0,0,0))
            info.external_attr=(0o100755 if f.endswith('.sh') else 0o100644)<<16
            z.writestr(info,b,compress_type=ZIP_DEFLATED,compresslevel=5)
    with ZipFile(path) as z:
        if set(z.namelist())!=set(files) or any(z.read(k)!=v for k,v in files.items()):
            raise ValueError('ZIP mismatch')
    print(name,len(files),path.stat().st_size,digest(path.read_bytes()),flush=True)
    return path
def source():
    files={f:(D/f).read_bytes() for f in """scale100.mjs engine.mjs motion.mjs scale-replay.mjs scale-report.py
    scale-contact.py scale-dashboard.py scale-slurm.sh scale-slurm-test.py SCALE-100X.md SCALE-REPLAY.md
    SCALE-SLURM.md LICENSE vendor/mujoco.mjs vendor/mujoco.wasm vendor/mujoco-LICENSE.txt""".split()}
    files['scale-slurm.sh']=files['scale-slurm.sh'].replace(b'\r\n',b'\n')
    path=pack('CDAC-100x.zip',files)
    (D/path.name).write_bytes(path.read_bytes())
    return path
def smoke(archive):
    t=P/'tmp'/('check-scale-'+uuid.uuid4().hex)
    t.mkdir(parents=True)
    with ZipFile(archive) as z:z.extractall(t)
    def run(*argv):subprocess.run(argv,cwd=t,check=True)
    run(sys.executable,'scale-slurm-test.py')
    run('node','scale100.mjs','plan','test-out')
    for i in (0,14,399):run('node','scale100.mjs','shard','test-out',str(i))
    run('node','scale-replay.mjs','test-out','1','1')
    run(sys.executable,'scale-contact.py','test-out','case.html')
    for f in ['plan.json','shards/000.json.gz','shards/014.json.gz','shards/399.json.gz','replay/000.jsonl.gz']:
        if (O/f).read_bytes()!=(t/'test-out'/f).read_bytes():raise ValueError(f)
    if (t/'case.html').read_bytes()!=(D/'Contact.html').read_bytes():raise ValueError('case study')
    print('Fresh ZIP reproduced plan, three trace batches, one replay batch and diagram exactly.')
def results():
    files={f:(D/f).read_bytes() for f in 'Scale100.html Contact.html SCALE-100X.md SCALE-REPLAY.md'.split()}
    audit=json.loads((O/'audit.json').read_bytes())
    for f,h in {**audit['inputs'],**audit['outputs']}.items():
        files[f]=(O/f).read_bytes()
        if digest(files[f])!=h:raise ValueError(f)
    for f in ('audit.json','shards/014.json.gz','replay/014.jsonl.gz'):
        files[f]=(O/f).read_bytes()
    for p in sorted((O/'plans').glob('*.json')):
        files['plans/'+p.name]=p.read_bytes()
    for name in ('contact.png','scale100.png'):
        files['screenshots/'+name]=(P/'screenshots'/'factory'/name).read_bytes()
    return pack('PhysioLogic-100x-Results.zip',files)
if __name__=='__main__':
    archive=source()
    if '--smoke' in sys.argv:smoke(archive)
    if '--source-only' not in sys.argv:results()
