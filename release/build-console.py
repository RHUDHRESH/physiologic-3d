"""Create an offline production record from an independently audited order."""
from pathlib import Path
from zipfile import ZipFile
import json,hashlib,base64,sys
D=Path(__file__).resolve().parent
root=Path(sys.argv[1]) if len(sys.argv)>1 else D.parent/'orders-local'/'million'
dest=D/'evidence'/'million.json'
if (root/'manifest.json').exists():
    raw=(root/'manifest.json').read_bytes()
    m=json.loads(raw)
    audit=json.loads((root/'independent.json').read_bytes())
    assert hashlib.sha256(raw).hexdigest()==audit['manifestSha256']
    assert m['status']=='complete' and audit['verified']==m['verifiedQuestions']
    previews={}
    for s in m['shards'][:8]:
        data=root/s['customer']['path']
        assert hashlib.sha256(data.read_bytes()).hexdigest()==s['customer']['sha256']
        with ZipFile(data) as z:
            q=json.loads(z.read('questions.jsonl').splitlines()[0])
            q['image']='data:image/svg+xml;base64,'+base64.b64encode(z.read(q['image'])).decode()
            previews[s['index']]=q
    for s in m['shards']:
        for name in ('distribution','state','rejectedReasons'):s.pop(name,None)
    record=dict(id='snapshot',manifest=m,audit=audit,previews=previews)
    dest.write_text(json.dumps(record,separators=(',',':')),encoding='utf8')
data=dest.read_text('utf8')
output=(D/'console-template.txt').read_text('utf8').replace('/*BASE*/',(D/'studio.css').read_text('utf8')).replace('SNAPSHOT_DATA',data.replace('<',r'\u003c'))
(D/'Production.html').write_text(output,encoding='utf8')
print('Offline console',len(output),'characters')
