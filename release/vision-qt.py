from pathlib import Path
source=Path('release/browser-qt.py').resolve()
exec(source.read_text('utf8').split("print('Chromium'")[0].replace("D=Path(__file__).resolve().parent","D=source.parent"))
live=len(sys.argv)>1
view.load(QUrl('https://physiologic-3d.vercel.app/') if live else QUrl.fromLocalFile(str(D/'Factory.html')))
until('document.querySelector("#armGenerate")',30);click('new')
wait(600);snap('create-equipment');click('choosearm');wait(600);snap('create-tests');click('guideBack');click('chooseparts');click('task_right')
def choose(id,val):
    js('(()=>{const e=document.getElementById('+json.dumps(id)+');e.value='+json.dumps(val)+';e.dispatchEvent(new Event("input",{bubbles:true}));})()')
def size(w):
    view.resize(w,940);wait(450)
    assert js('document.documentElement.scrollWidth<=innerWidth+1'), (w,js("document.documentElement.scrollWidth"))
wait(550);snap('vision-live' if live else 'vision-home')
for w in (390,320,768,1024,1366):
    size(w)
    if w==390:snap('vision-phone')
click('new');wait(450);snap('vision-choose');click('chooseparts');click('task_right')
for k in ('right','higher','nearest','count','occlusion','clearance','mixed'):
    choose('vSkill',k);click('vShuffle');wait(60)
    assert js('!!document.querySelector("#vScene svg")'),k
    if k=='clearance':
        choose('v_grip',38);click('vReveal');wait(600);snap('vision-grip')
choose('vCount',100);click('vMake');until('document.querySelector("#vblind")')
wait(600);snap('vision-data')
for i,key in enumerate(('vblind','vprivate','vtrain','vcsv')):
    click(key)
    for t in range(70):
        wait(120)
        if len(downloads)>i and downloads[i].isFinished():break
    with zipfile.ZipFile(scratch/downloads[i].suggestedFileName()) as z:
        assert z.testzip()==None
        if key=='vprivate': preds=[dict(id=r["id"],prediction=r["answer"]) for r in map(json.loads,z.read('answers.jsonl').splitlines())]
        if key=='vblind': ids={r['id'] for r in map(json.loads,z.read('questions.jsonl').splitlines())}
assert {r['id'] for r in preds}==ids and len(preds)==100
preds[0]['prediction']='wrong'
js('(()=>{const data=new DataTransfer();data.items.add(new File(['+json.dumps('\n'.join(map(json.dumps,preds)))+'],"test.jsonl"));const e=document.querySelector("#vPredictions");e.files=data.files;e.dispatchEvent(new Event("change"))})()')
until('document.body.innerText.includes("99 / 100")')
click('vFails');until('document.querySelector("#vIdx").innerText==="1 of 1"')
size(390);size(1440)
click('vEdit');click('vRules');until('document.querySelector("#crRules")');wait(550);snap('vision-rules')
click('crBack');click('vCamera');click('task_hidden');until('document.querySelector(".sgen")')
print('Test builder passed',flush=True)
view.close()
