"""Exercise the order builder, generated results and private measurements in Chromium."""
from pathlib import Path
import csv
source=Path(__file__).resolve().parent/'browser-qt.py'
exec(source.read_text('utf8').split("print('Chromium'")[0].replace("D=Path(__file__).resolve().parent","D=source.parent"))
url=QUrl('https://physiologic-3d.vercel.app/') if 'live' in sys.argv else QUrl.fromLocalFile(str((D/('../site/index.html' if 'site' in sys.argv else 'Factory.html')).resolve()))
url.setFragment('order')
view.load(url)
until('document.querySelector("#armGenerate")',30)
def active():
    return js('!document.getElementById("armGenerate").disabled')
def typein(key,value):
    js('(()=>{const input=document.getElementById('+json.dumps(key)+'); input.value='+json.dumps(value)+';input.dispatchEvent(new Event("input",{bubbles:true}))})()')
def fetch(i,button):
    click(button)
    for _ in range(80):
        wait(100)
        if len(downloads)>i and downloads[i].isFinished():
            return scratch/downloads[i].suggestedFileName()
    raise AssertionError(button)
def size(w):
    view.resize(w,900);wait(410)
    assert js('document.documentElement.scrollWidth<=innerWidth+1')
    assert js('!document.querySelector("dialog[open]")||document.querySelector("dialog").scrollWidth<=document.querySelector("dialog").clientWidth+1'),w
assert active(),js('document.body.innerText.slice(-550)')
typein('orderBrief','Generate 50 tests with 3 kg force');click('applyBriefArm');assert not active()
typein('orderBrief','');typein('orderMode','grip');assert not active()
for i,key in [(1,'post'),(2,'close'),(3,'any'),(0,'balanced')]:
    click('briefExample'+str(i))
    assert active(),js('document.body.innerText.slice(-600)')
    assert js('document.querySelector("#orderMode").value')==key
    click('aoNext')
size(1440);snap('arm-request')
for w in (1024,768,390,320):
    size(w)
    if w==390:snap('arm-request-mobile')
size(1440)
click('armGenerate');until('document.querySelector("#armMeasurements")')
wait(500);snap('arm-request-result')
csv_path=fetch(0,'armMeasurements')
rows=list(csv.DictReader(csv_path.open(encoding='utf8')))
assert len(rows)==100 and sum(r['reference_answer']=='YES' for r in rows)==50
assert all(30<=float(r['part_width_mm'])<=80 for r in rows)
recipe=json.loads(fetch(1,'armRecipeDownload').read_text())
assert recipe['request']['mode']=='balanced'
click('arImprove');until('document.querySelector("#arChanges .arOption")')
click('vEdit');click('armReview');assert active()
if js('!!document.getElementById("aoLoadRecent")'):
    click('briefExample2');click('aoLoadRecent')
    assert js('document.getElementById("orderMode").value==="balanced"')
click('briefExample1')
js('(()=>{const data=new DataTransfer();data.items.add(new File(['+json.dumps(json.dumps(recipe))+'],"recipe.json"));const el=document.getElementById("orderFile");el.files=data.files;el.dispatchEvent(new Event("change"))})()')
until('document.getElementById("orderMode")?.value==="balanced"')
click('armGenerate');until('document.querySelector("#armMeasurements")')
assert fetch(2,'armMeasurements').read_bytes()==csv_path.read_bytes()
print('Arm batch review, constraints, report, replay and identical regenerated CSV passed',flush=True)
view.close()
