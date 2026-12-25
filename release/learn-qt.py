"""Offline Chromium QA, embedded in a PySide6 process with an isolated browser profile."""
from pathlib import Path
import os,sys,json,time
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
from PySide6.QtWebEngineCore import QWebEngineProfile
app=QApplication([])
profile=QWebEngineProfile()
view=QWebEngineView(profile)
view.resize(1440,960)
view.show()
scratch=D/('learn-check-'+str(time.time_ns()))
scratch.mkdir()
downloads=[]
def download(item):
    name=Path(item.suggestedFileName()).name
    assert name.endswith(('.jsonl','.json'))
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

page('Learn.html', 'document.querySelector("#example svg")')
assert js("document.querySelector('.score b').textContent") == '0.9624'
assert js("document.querySelectorAll('.bar').length") == 5
for width in [1440, 800, 390, 320]:
    view.resize(width, 960)
    wait(120)
    assert js("document.documentElement.scrollWidth<=innerWidth"), width
    print(width,js("document.getElementById('position').textContent"))
    if '--screens' in sys.argv:
        assert view.grab().toImage().save(str(scratch/f'learn-{width}.png'))
click('next')
assert js("document.getElementById('position').textContent.startsWith('2 /')")
js("document.querySelector('#metric').value='accuracy';document.querySelector('#metric').onchange()")
assert js("document.querySelector('.score b').textContent") == '87.1%'
js("document.querySelector('#seed').value='43';document.querySelector('#budget').value='12'")
click('run')
until("document.querySelector('#message').textContent.startsWith('Seed 43')")
js("document.querySelector('#filter').value='all';document.querySelector('#filter').onchange()")
assert js("document.querySelector('#position').textContent.includes('/ 240')")
for i, name in enumerate(['recipe','download']):
    click(name)
    start=time.monotonic()
    while len(downloads)<=i or not downloads[i].isFinished():
        wait(50)
        if time.monotonic()-start>10:raise TimeoutError(name)
    wait(100)
recipe=json.loads((scratch/'route-43-12-recipe.json').read_text())
predictions=(scratch/'route-43-12-predictions.jsonl').read_text()
assert recipe['seed']==43 and recipe['budget']==12
assert len(predictions.splitlines())==240
page('Data.html', 'document.querySelector("#metric").textContent.length>0')
js("openData(parseData('predictions.jsonl',"+json.dumps(predictions)+"),'predictions.jsonl')")
assert js("document.querySelector('#positive').value")=='yes'
assert js("document.querySelector('#score').value")=='score'
assert abs(js("curve.auc")-recipe['metrics']['score']['auc'])<1e-10
print('AUC reproduced by Data lab',js("curve.auc"),flush=True)
if '--screens' in sys.argv:
    print(scratch)
else:
    (scratch/'route-43-12-recipe.json').unlink()
    (scratch/'route-43-12-predictions.jsonl').unlink()
    scratch.rmdir()
view.close()
