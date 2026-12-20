from pathlib import Path
source=Path('release/browser-qt.py').resolve()
exec(source.read_text('utf8').split("print('Chromium'")[0].replace("D=Path(__file__).resolve().parent","D=source.parent"))
live=len(sys.argv)>1
url=QUrl('https://physiologic-3d.vercel.app/') if live else QUrl.fromLocalFile(str(D/'Factory.html'))
url.setFragment('arm')
view.load(url)
until('document.querySelector("#vScene svg")',30)
def choose(id,val):
    js('(()=>{const e=document.getElementById('+json.dumps(id)+');e.value='+json.dumps(val)+';e.dispatchEvent(new Event("input",{bubbles:true}));})()')
def size(w):
    view.resize(w,940);wait(450)
    assert js('document.documentElement.scrollWidth<=innerWidth+1'), (w,js("document.documentElement.scrollWidth"))

until('document.querySelector("#armGenerate")')
wait(650);snap('arm-live' if live else 'arm-studio')
assert js('!!document.querySelector("#vScene .armSpatial")')
choose('arm_angle',215);click('arm_plan')
assert not js('!!document.querySelector("#vScene .armSpatial")')
click('arm_spatial')
click('compareBends');wait(550);snap('arm-comparison');click('tryBend1');until('document.querySelector("#arm_answer").innerText.includes("NO")');click('arm_parts');click('task_pick')
choose('arm_family','pick');choose('arm_count',100)
click('arm_reveal');wait(550);snap('arm-pick')
click('armGenerate');until('document.querySelector("#vblind")')
until('document.querySelector("#pickReport .arCase")')
wait(560);snap('arm-data')
js('document.querySelector("#pickReport .arCase").click()')
until('document.querySelector("#whyPick").innerText.includes("Pick failed")')
wait(400);snap('arm-failure')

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

click('vEdit');until('document.querySelector("#armGenerate")')
assert js('document.getElementById("arm_count").value')=='100'
click('arm_parts');click('guideBack');click('chooseparts');click('task_right');until('document.querySelector("#vMake")')
print('Arm workflow passed',flush=True)
view.close()
