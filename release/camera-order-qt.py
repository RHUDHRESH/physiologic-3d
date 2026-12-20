"""Browser check for the robot camera order desk. Needs the hosted renderer.
Run from the project root: python release/camera-order-qt.py http://127.0.0.1:PORT/ [model]"""
from pathlib import Path
source=Path('release/browser-qt.py').resolve()
exec(source.read_text('utf8').split("print('Chromium'")[0].replace("D=Path(__file__).resolve().parent","D=source.parent"))
base=sys.argv[1] if len(sys.argv)>1 else 'https://physiologic-3d.vercel.app/'
view.load(QUrl(base))
until('document.querySelector("#coStart")',35)
until('document.querySelector(".corder #coStart")')
snap('camera-order-empty')
def setv(id,value):js('(()=>{const e=document.getElementById(%s);e.value=%s;e.dispatchEvent(new Event("change"))})()'%(json.dumps(id),json.dumps(str(value))))
setv('coSets',3)
assert js('document.getElementById("coStart").disabled') and 'at least 5 sets' in js('document.querySelector(".coCard [role=status]").innerText')
setv('coSeed',7301);setv('coSets',2);setv('coHidden',1);setv('coLevel','4')
assert not js('document.getElementById("coStart").disabled')
click('coStart')
until('document.querySelector("#coBlind")||document.querySelector("#coResume")',150)
print(js('document.querySelector(".corder").innerText.slice(0,900)'),flush=True)
assert js('!!document.querySelector("#coBlind")'),'order did not complete'
snap('camera-order-certified')
click('coCert');until('document.querySelector(".cert")');snap('camera-order-certificate');click('close')
for i,key in enumerate(('coBlind','coPrivate')):
 click(key)
 for t in range(90):
  wait(110)
  if len(downloads)>i and downloads[i].isFinished():break
 with zipfile.ZipFile(scratch/downloads[i].suggestedFileName()) as z:
  assert z.testzip()==None
  names=z.namelist();print(downloads[i].suggestedFileName(),len(names),flush=True)
  if i==0:
   assert sum(n.startswith('images/') for n in names)==7 and 'tasks.jsonl' in names and 'MANIFEST.sha256.txt' in names
   text=z.read('tasks.jsonl').decode()+z.read('predictions.jsonl').decode()+' '.join(names)
   assert not any(w in text for w in ('triplet','occluded','critical_flip','nuisance','"answer"'))
   import hashlib
   for line in z.read('MANIFEST.sha256.txt').decode().strip().split('\n'):
    digest,name=line.split('  ');assert hashlib.sha256(z.read(name)).hexdigest()==digest,name
  else:
   assert {'answers.jsonl','certificate.json','certificate.html','verification.json'}<=set(names)
   cert=json.loads(z.read('certificate.json'));print(json.dumps({k:cert[k] for k in ('status','order','verification')})[:900],flush=True)
   assert cert['status']=='VERIFIED' and cert['verification']['checks_failed']==0 and len(cert['files'])==10
if len(sys.argv)>2:
 setv('coModel',sys.argv[2]);click('coLive')
 until('document.querySelector(".coVerdict")||document.querySelector("#coTestStatus.coWarn")',120)
 print(js('document.querySelector(".corder").innerText.split("3 · Model verdict")[1].slice(0,1200)'),flush=True)
 snap('camera-order-verdict')
for wid in (390,768,1440):
 view.resize(wid,920);wait(200)
 assert js('document.documentElement.scrollWidth<=innerWidth+1'),wid
 if wid==390:snap('camera-order-phone')
print('Camera order passed',flush=True)
view.close()
