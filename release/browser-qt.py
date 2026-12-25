"""Offline Chromium QA, embedded in a PySide6 process with an isolated browser profile."""
from pathlib import Path
import os,sys,json,time,tempfile,zipfile
D=Path(__file__).resolve().parent
assets=Path(sys.prefix)/'Library'
if (assets/'share/qt6/resources/v8_context_snapshot.bin').is_file():
    os.environ['PATH']=str(assets/'bin')+os.pathsep+os.environ['PATH']
    os.environ['QTWEBENGINE_RESOURCES_PATH']=str(assets/'share/qt6/resources')
    os.environ['QTWEBENGINE_LOCALES_PATH']=str(assets/'share/qt6/translations/qtwebengine_locales')
    os.environ['QTWEBENGINEPROCESS_PATH']=str(assets/'lib/qt6/QtWebEngineProcess.exe')
os.environ['QT_QPA_PLATFORM']='offscreen'
os.environ['QT_QUICK_BACKEND']='software'
os.environ['QT_OPENGL']='software'
os.environ['QTWEBENGINE_CHROMIUM_FLAGS']='--single-process --disable-gpu --disable-gpu-compositing --disable-background-networking'
from PySide6.QtCore import QUrl,QTimer,QEventLoop
from PySide6.QtWidgets import QApplication
from PySide6.QtWebEngineWidgets import QWebEngineView
from PySide6.QtWebEngineCore import QWebEngineProfile,QWebEnginePage,qWebEngineChromiumVersion
from PySide6.QtGui import QImage
app=QApplication([])
profile=QWebEngineProfile()
view=QWebEngineView(profile)
view.resize(1440,960)
view.show()
out=Path.cwd()/'screenshots'/'factory'
out.mkdir(parents=True,exist_ok=True)
scratch=Path.cwd()/'tmp'/('download-'+str(time.time_ns()))
scratch.mkdir(parents=True)
downloads=[]
def download(item):
    name=Path(item.suggestedFileName()).name
    assert name.endswith(('.zip','.json','.csv','.pdf','.ipynb','.svg')), name
    item.setDownloadDirectory(str(scratch))
    item.setDownloadFileName(name)
    downloads.append(item)
    item.accept()
profile.downloadRequested.connect(download)
def wait(ms):
    loop=QEventLoop()
    QTimer.singleShot(ms,loop.quit)
    loop.exec()
def js(code):
    result=[]
    view.page().runJavaScript(code,lambda value:result.append(value))
    start=time.monotonic()
    while not result:
        wait(10)
        if time.monotonic()-start>12:raise TimeoutError(code)
    return result[0]
def until(code,timeout=12):
    start=time.monotonic()
    while not js('Boolean('+code+')'):
        wait(50)
        if time.monotonic()-start>timeout:raise AssertionError((code,js('document.body?.innerText.slice(0,350)')))
def page(name,test,query=''):
    u=QUrl.fromLocalFile(str(D/name))
    if query:u.setQuery(query)
    view.load(u)
    until('location.href==='+json.dumps(u.toString(QUrl.FullyEncoded))+' && document.readyState==="complete" && ('+test+')')
def click(id):js('document.getElementById('+json.dumps(id)+').click()')
def snap(name):
    for delay in (400,450,700,1200):
        wait(delay)
        im=view.grab().toImage()
        if len({im.pixelColor(x,y).name() for x in range(5,im.width(),20) for y in range(5,im.height(),20)})>5:
            break
    else:raise AssertionError('Blank capture: '+name)
    assert im.save(str(out/(name+'.png')))
    print('Captured',name,flush=True)
def check_zip(i,expected,private=False):
    start=time.monotonic()
    while len(downloads)<=i or not downloads[i].isFinished():
        wait(100)
        if time.monotonic()-start>12:raise AssertionError('Download timed out')
    item=downloads[i]
    print(item.state(),item.interruptReasonString(),item.downloadDirectory(),flush=True)
    wait(500)
    with zipfile.ZipFile(scratch/item.downloadFileName()) as z:
        assert z.testzip() is None
        n='answers.jsonl' if private else 'questions.jsonl'
        assert len(z.read(n).splitlines())==expected
        if not private:assert 'answers.jsonl' not in z.namelist()
    print('Download validated',item.downloadFileName(),expected,flush=True)
print('Chromium',qWebEngineChromiumVersion(),flush=True)
page('Classic.html','document.querySelector("#machine svg")')
snap('order-desk')
click('start')
until('document.getElementById("badge").textContent==="Quality hold"')
js('document.querySelector(".tabs").scrollIntoView()');click('defect')
until('document.getElementById("caught").textContent.includes("99 of 100")')
snap('quality-hold')
click('repair')
until('document.getElementById("badge").textContent==="Passed"')
assert '50.0%' in js('document.getElementById("hist").textContent')
snap('quality-repaired')
js('document.querySelector("[data-tab=delivery]").click()')
click('public');check_zip(0,100)
click('private');check_zip(1,100,True)
snap('delivery')
page('Production.html','document.querySelector("#bars b")')
snap('production')
page('Lab.html','document.querySelector("#question").textContent')
snap('tabletop')
page('Studio.html','document.querySelector("#board rect")')
snap('world')
click('iso');snap('isometric');click('plan')
js("document.getElementById('preset').value='assembly';document.getElementById('preset').dispatchEvent(new Event('change'));document.getElementById('policy').value='planned';document.getElementById('speed').value=12;document.getElementById('simulate').click()")
until('document.querySelector("#motionResult").textContent.includes("0.82")')
snap('collision')
js("location.hash='factory'");until('!document.querySelector("#factory").hidden')
js("document.getElementById('mode').value='multi';document.getElementById('mode').dispatchEvent(new Event('change'));document.getElementById('count').value=100;document.getElementById('generate').click()")
until('document.getElementById("progress").textContent.includes("saved")')
page('Studio.html','document.querySelector("#scores .row")','view=evaluation')
assert '100 worlds' in js('document.getElementById("source").textContent')
assert 'Latest local' in js('document.getElementById("source").textContent')
snap('evaluation')
page('Studio.html','document.querySelector("#choices button")','view=evidence')
snap('evidence')
page('Stage.html','document.querySelector("section:not([hidden])")')
snap('stage')
page('Rules.html','document.querySelector("#grid svg")')
assert js('document.querySelector("#verdict").textContent')=='yes'
snap('rules')
click('next');click('view');click('prev')
js('const threshold=document.querySelector("#clauses input");threshold.value=2;threshold.dispatchEvent(new Event("input",{bubbles:true}))')
assert js('document.getElementById("public").disabled')
click('run')
until('document.querySelector("#verdict").textContent==="no"')
click('public');check_zip(2,100)
click('private');check_zip(3,100,True)
page('Motion.html','document.querySelector("#matrix button")')
snap('motion')
page('Data.html','document.querySelector("#metric").textContent.includes("AUC")')
snap('data')
click('held')
assert js("document.getElementById('metric').textContent")=='AUC 0.992'
snap('held-out')
js("document.getElementById('notes').value='recheck speed';document.getElementById('decision').value='Flagged';document.querySelector('#edit button').click()")
assert js("document.getElementById('saved').textContent")=='1 annotated'
page('Atlas.html','document.querySelectorAll("section").length===13')
snap('atlas')
for i in range(1,13):
    click('next')
    assert js('document.querySelector("#jump").value')==str(i)
    snap('atlas-'+str(i+1))
page('Compute.html','document.querySelector("#cmd").textContent')
snap('compute')
click('pilot')
assert js('Number(document.querySelector("#plans").value)<1440000')
view.resize(390,844)
page('Rules.html','document.querySelector("#grid svg")')
assert js('document.documentElement.scrollWidth<=innerWidth+1')
page('Classic.html','document.querySelector("#machine svg")')
snap('mobile')
assert js('document.documentElement.scrollWidth<=innerWidth+1')
view.close()
print('All offline Chromium checks passed.')
