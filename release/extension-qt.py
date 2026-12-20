"""Run after building all four labs. Reuses the isolated Chromium profile and download harness."""
from pathlib import Path
D=Path(__file__).resolve().parent
exec((D/'browser-qt.py').read_text('utf8').split("print('Chromium'")[0])
import io
from PIL import Image
def receive(index):
    start=time.monotonic()
    while len(downloads)<=index or not downloads[index].isFinished():
        wait(100)
        if time.monotonic()-start>20:raise AssertionError('Download timed out')
    return zipfile.ZipFile(scratch/downloads[index].downloadFileName())
def check_width():
    for width in (1024,768,390,320):
        view.resize(width,840);wait(140)
        assert js('document.documentElement.scrollWidth<=innerWidth+1'), (width,js('document.documentElement.scrollWidth'))
    view.resize(1440,960);wait(150)
page('Dynamics.html','document.querySelector("#result").textContent==="inside"')
snap('dynamics')
click('images')
with receive(0) as z:
    assert len(z.namelist())==5 and z.testzip() is None
    data=json.loads(z.read('annotations.json'))
    for record in data['views']:
        rgb=Image.open(io.BytesIO(z.read(record['rgb'])))
        mask=Image.open(io.BytesIO(z.read(record['mask']))).getchannel('R')
        assert rgb.size==mask.size==(1080,700)
        hist=mask.histogram()
        for obj in record['objects']:
            assert hist[obj['index']]==obj['pixels']>0
            x,y,w,h=obj['bbox']
            assert mask.point(lambda k:255 if k==obj['index'] else 0).getbbox()==(x,y,x+w,y+h)
print('Two PNG cameras and visible masks verified')
click('sweep')
until('document.querySelectorAll("#bars button").length===17')
assert js("document.querySelectorAll('#bars button.in').length>0 && document.querySelectorAll('#bars button.in').length<17")
js("document.querySelector('#bars button').click()")
assert js("document.querySelector('#result').textContent")== 'outside'
click('evidence')
with receive(1) as z:
    assert len(z.namelist())==17 and not z.testzip()
    for name in z.namelist():
        item=json.loads(z.read(name));assert item['run']['verified']
click('blind')
until("document.querySelector('#report').textContent.includes('verified')",30)
with receive(2) as z:
    prompts=[json.loads(row) for row in z.read('questions.jsonl').splitlines()]
    assert all(set(p)=={'id','question','image'} and p['image'] in z.namelist() for p in prompts)
    assert len(prompts)+2==len(z.namelist())
    print('Checked',len(prompts),'blind images')
click('keys')
with receive(3) as z:
    answers=[json.loads(row) for row in z.read('answers.jsonl').splitlines()]
    assert [p['id'] for p in prompts]==[a['id'] for a in answers]
    assert set(a['answer'] for a in answers)=={'yes','no'}
click('project')
until("document.querySelector('#images').disabled===false")
for step in range(80):
    if len(downloads)>4 and downloads[4].isFinished():break
    wait(100)
project=(scratch/downloads[4].downloadFileName()).read_text('utf8')
js("document.querySelector('section').scrollIntoView()")
snap('sweep')
check_width()
for name in ('drop','stack'):
    js("document.getElementById('preset').value='"+name+"';document.getElementById('preset').dispatchEvent(new Event('change'))")
    click('simulate');until('document.querySelector("#result").textContent==="inside"')
    click('play')
    js("scrollTo(0,0)")
    snap(name)
click('add')
assert js("document.querySelectorAll('#objects button').length")==5
click('remove')
assert js("document.querySelectorAll('#objects button').length")==4
for file,test,name in [('Annotate.html','document.querySelectorAll("#drawing polygon").length===4','annotate'),('Learn.html','document.querySelector("#example svg")','learn'),('Trials.html','document.querySelector("#heat").textContent.length>5','trials')]:
    page(file,test)
    snap(name)
    if name=='annotate':
        js("(()=>{const transfer=new DataTransfer();transfer.items.add(new File(["+json.dumps(project)+"],'views.project.json'));const input=document.getElementById('project');input.files=transfer.files;input.dispatchEvent(new Event('change'))})()")
        until("document.getElementById('picture').naturalWidth===1080")
        snap('review-3d')
    check_width()
page('Classic.html','document.querySelector("#machine svg")')
js("document.querySelector('.directory').open=true")
snap('directory')
js("document.getElementById('briefPanel').open=true")
click('exampleBrief');click('applyBrief')
assert js('document.querySelector("#count").value')=='50',js("document.getElementById('parsed').textContent")
assert js('document.querySelector("#mode").value')=='counterfactual'
assert js('document.querySelector("#family").value')=='visibility'
snap('brief')
page('Failure.html','document.querySelector("#board0 svg")')
snap('failure')
js("document.querySelector('#speeds button[data-speed=\"9\"]').click()")
click('hit')
check_width()
page('Push.html','document.querySelectorAll("#matrix td button").length===120')
snap('push')
js("document.querySelector('#matrix td button').click()")
check_width()
page('Compute.html','document.querySelector("#audit")')
report=D/'reproduction'/'portable-run'/'report.json'
if not report.is_file():report=D.parent/'orders-local'/'portable-run'/'report.json'
js("(()=>{const transfer=new DataTransfer();transfer.items.add(new File(["+json.dumps(report.read_text())+"],'report.json'));const input=document.getElementById('auditReport');input.files=transfer.files;input.dispatchEvent(new Event('change'))})()")
until("document.querySelector('#check').textContent.startsWith('Summary matches')")
js("document.querySelector('#audit').scrollIntoView()")
snap('audit')
check_width()
view.close()
print('Extension checks complete.')
