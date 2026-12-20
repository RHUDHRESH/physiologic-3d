"""Package the offline job planner, Slurm scripts and notebook without any keys."""
import io,base64,zipfile,json,hashlib
from pathlib import Path
D=Path(__file__).resolve().parent
def archive(names):
    b=io.BytesIO()
    with zipfile.ZipFile(b,'w') as z:
        for name in names:
            info=zipfile.ZipInfo(name,(2026,12,19,0,0,0))
            info.external_attr=0o100644<<16
            z.writestr(info,(D/name).read_bytes(),compress_type=zipfile.ZIP_DEFLATED)
    return b.getvalue()
mini=json.loads((D/'cluster-mini.json').read_bytes())
for name,sha in mini['config']['sources'].items():
    assert hashlib.sha256((D/name).read_bytes()).hexdigest()==sha
cluster=archive(['cluster-submit.sh','cluster.md','cluster-mini.json','LICENSE',*mini['config']['sources']])
(D/'Cluster-Factory.zip').write_bytes(cluster)
template=(D/'compute-template.txt').read_text('utf8')
audit=(D/'Robot-Audit.pyz').read_bytes()
with zipfile.ZipFile(io.BytesIO(audit)) as z:
    template=template.replace('INPUT_DIGEST',hashlib.sha256(z.read('inputs.json')).hexdigest())
template=template.replace('AUDIT_FILE',base64.b64encode(audit).decode())
reference=json.loads((D/'evidence/scale100.json').read_bytes())
template=template.replace('SCALE_REFERENCE',json.dumps(reference))
for name,raw in [('MOTION_ARCHIVE',(D/'CDAC-100x.zip').read_bytes()),('CLUSTER_FILE',cluster),('COLAB_FILE',(D/'Colab-Factory.ipynb').read_bytes()),('GRADER',(D/'colab_factory.py').read_bytes())]:
    template=template.replace(name,base64.b64encode(raw).decode())
(D/'Compute.html').write_text(template,encoding='utf8')
