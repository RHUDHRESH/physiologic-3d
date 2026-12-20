"""Zip separately for shipment. Never collect a partial or unaudited order."""
import sys,json,hashlib,zipfile
from pathlib import Path
def sha(data):return hashlib.sha256(data).hexdigest()
def collect(root,out):
    raw=(root/'manifest.json').read_bytes()
    m=json.loads(raw)
    a=(root/'independent.json').read_bytes()
    audit=json.loads(a)
    if m['status']!='complete' or sha(raw)!=audit['manifestSha256'] or audit['verified']!=m['verifiedQuestions']:
        raise ValueError('Expected an independently checked complete order')
    out.mkdir(exist_ok=True,parents=True)
    for key,label in [('customer','Customer'),('private','PRIVATE')]:
        target=out/(label+'-'+root.name+'.zip')
        if target.exists():raise FileExistsError(target)
        temp=target.with_suffix('.part')
        checks=[]
        with zipfile.ZipFile(temp,'x',zipfile.ZIP_DEFLATED,compresslevel=3) as z:
            for s in m['shards']:
                spec=s[key]
                name=str(s['index']).zfill(6)+'.zip'
                if spec['path']!=key+'/'+name:raise ValueError('Unexpected archive path')
                data=(root/key/name).read_bytes()
                if sha(data)!=spec['sha256']:raise ValueError(name)
                z.writestr(name,data)
                checks.append(spec['sha256']+'  '+name)
            z.writestr('SHA256SUMS.txt','\n'.join(checks)+'\n')
            if key=='private':
                z.writestr('manifest.json',raw)
                z.writestr('independent.json',a)
                z.writestr('README.txt','PRIVATE. Each numbered ZIP corresponds to the same public ZIP. Join by task ID. Keep labels, manifests and seeds away from the evaluated model.\n')
            else:
                z.writestr('README.txt','Extract each numbered ZIP into its own directory. Read questions.jsonl relative to that directory. Render each SVG as pixels before presenting the image and prompt to a visual model. Return one JSONL record with id and prediction for every question.\n')
        with zipfile.ZipFile(temp) as z:
            if z.testzip() or len(z.namelist())!=len(checks)+(4 if key=='private' else 2):raise ValueError('Archive check failed')
        temp.rename(target)
        print(target,target.stat().st_size,sha(target.read_bytes()),flush=True)
if __name__=='__main__':collect(Path(sys.argv[1]).resolve(),Path(sys.argv[2]).resolve())
