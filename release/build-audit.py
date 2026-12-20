from pathlib import Path
import gzip, json, zipfile
D=Path(__file__).resolve().parent
root=D/'reproduction'/'comparisons'
if not root.is_dir():root=D.parent/'orders-local'/'comparisons'
items=[]
expected={}
for group in ['warehouse','assembly','inspection','sorting']:
    source=json.loads(gzip.decompress((root/(group+'.json.gz')).read_bytes()))
    for item in source['layouts']:
        tasks=[]
        for e in source['episodes']:
            if e['layout']==item['id']:
                expected[e['id']]=[e['status'],e['seconds']]
                tasks.append({k:e[k] for k in ('id','route','policy','speed')})
        items.append(dict(family=group,id=item['id'],world=item['world'],tasks=tasks))
assert len(items)==400 and len(expected)==3600
dest=D/'Robot-Audit.pyz'
with zipfile.ZipFile(dest,'w') as z:
    for name,b in [('__main__.py',(D/'portable-audit.py').read_bytes()),('reintegrate.py',(D/'reintegrate.py').read_bytes()),
        ('inputs.json',json.dumps(items,separators=(',',':')).encode()),('reference.json',json.dumps(expected).encode())]:
        z.writestr(zipfile.ZipInfo(name,date_time=(2026,12,19,0,0,0)),b,compress_type=zipfile.ZIP_DEFLATED)
print(dest.name,dest.stat().st_size)
