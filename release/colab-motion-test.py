"""Execute the shipped notebook offline, cross-check all metrics and optional transfer runs."""
import csv,json,os,sys,zipfile
from pathlib import Path
import nbformat
root=Path(__file__).resolve().parent
work=root.parent/'orders-local'/'notebook-test'
work.mkdir(parents=True,exist_ok=True)
os.chdir(work)
nb=nbformat.read(root/'Colab-Motion.ipynb',as_version=4)
nbformat.validate(nb)
ns={}
for c in nb.cells:
    if c.cell_type=='code':
        print(c.id,flush=True)
        exec(compile(c.source,c.id,'exec'),ns)
from sklearn.metrics import roc_auc_score
def check(folder):
    metrics=json.loads((folder/'metrics.json').read_bytes())
    with (folder/'predictions.csv').open() as fp: rows=list(csv.DictReader(fp))
    assert len(rows)==metrics['test']==len({r['layout'] for r in rows})
    assert {r['layout'] for r in rows}=={r['shuffled_layout'] for r in rows}
    assert all(r['layout']!=r['shuffled_layout'] for r in rows)
    for model,values in metrics['metrics'].items():
        y=[int(r['collision']) for r in rows]
        p=[float(r[model]) for r in rows]
        assert abs(roc_auc_score(y,p)-values['auc'])<1e-10
        assert sum(a==1 and b<.5 for a,b in zip(y,p))==values['missed']
        assert sum(a==0 and b>=.5 for a,b in zip(y,p))==values['false_alarms']
    print('Cross-check passed',folder,flush=True)
check(work/'motion-study')
if (work.parent/'motion-study/predictions.csv').exists():
    assert (work/'motion-study/predictions.csv').read_bytes()==(work.parent/'motion-study/predictions.csv').read_bytes()
with zipfile.ZipFile(work/'Motion-Study.zip') as z:
    assert z.testzip() is None and set(z.namelist())=={'risk.png','settings.pt','map.pt','predictions.csv','metrics.json'}
if '--transfer' in sys.argv:
    for family in ns['FAMILIES']:
        ns['run'](ns['payload'],holdout=family,output=family)
        check(work/family)
