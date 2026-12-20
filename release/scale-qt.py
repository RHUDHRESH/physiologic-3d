"""Offline headless presentation checks."""
from pathlib import Path
D=Path(__file__).resolve().parent
exec((D/'browser-qt.py').read_text('utf8').split("print('Chromium'")[0])
for name in ['Scale100','Contact']:
    page(name+'.html','document.body.innerText.length>300')
    snap(name.lower())
    if name=='Scale100':
        for index,expected in [(1,'158,560'),(2,'0 of 360,000'),(0,'201,440')]:
            js(f'document.querySelectorAll("button")[{index}].click()')
            assert expected in js('document.querySelector("output").textContent')
        assert '358,953' in js('document.body.innerText').lower()
    else:
        assert js('document.querySelectorAll("svg").length')==2
        assert '6946ee21961d7fc2' in js('document.body.innerText').lower()
    for width in (1280,1024,768,390,320):
        view.resize(width,840)
        wait(140)
        assert js('document.documentElement.scrollWidth<=innerWidth+1'), (name,width,js('document.documentElement.scrollWidth'))
    view.resize(1440,960)
    wait(200)
page('Compute.html','typeof compareScale==="function"')
assert js('compareScale(reference)').startswith('Reported counts and CSV fingerprints match')
assert 'differ' in js('compareScale({...reference,outputs:{}})')
assert js('(()=>{try{compareScale({...reference,engine:"tampered"})}catch{return true}return false})()')
click('motionKit')
start=time.monotonic()
while not downloads or not downloads[-1].isFinished():
    wait(120)
    if time.monotonic()-start>15:raise TimeoutError('Slurm download')
assert (scratch/'CDAC-100x.zip').read_bytes()==(D/'CDAC-100x.zip').read_bytes()
for width in (1440,768,390,320):
    view.resize(width,950)
    wait(180)
    if width==1440:snap('compute')
    assert js('document.documentElement.scrollWidth<=innerWidth+1'), (width,js('document.documentElement.scrollWidth'))
click('benchmark')
until('document.querySelector("output")?.textContent.includes("201,440")')
js('document.querySelector(".audit a").click()')
until('document.querySelectorAll("svg").length===2 && document.body.innerText.includes("Between two samples")')
view.close()
print('Offline scale presentation passed')
