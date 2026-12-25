"""Offline Chromium QA, embedded in a PySide6 process with an isolated browser profile."""
from pathlib import Path
import os,sys,json,time,csv,zipfile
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
out=D/('rollout-shots-'+str(time.time_ns()))
out.mkdir(parents=True,exist_ok=True)
scratch=out/('download-'+str(time.time_ns()))
scratch.mkdir(parents=True)
downloads=[]
def download(item):
    name=Path(item.suggestedFileName()).name
    assert name.endswith(('.zip','.csv'))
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
    wait(300)
    im=view.grab().toImage()
    assert len({im.pixelColor(x,y).name() for x in range(5,im.width(),20) for y in range(5,im.height(),20)})>5, 'Blank capture'
    assert im.save(str(out/(name+'.png')))
    print('Captured',name,flush=True)
print('Motion screenshots',out,flush=True)
page('Motion.html','document.querySelector("#matrix button")')
snap('initial')
assert js('document.querySelectorAll("#matrix button").length')==9
js("document.querySelector('[data-policy=planned][data-speed=\"12\"]').click()")
assert js("document.querySelector('#verdict').textContent")=='collision'
click('play')
until("document.getElementById('play').textContent==='Play'")
assert js('document.getElementById("cursor").value===document.getElementById("cursor").max')
snap('contact')
click('start')
js("document.getElementById('board').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))")
assert js("!document.querySelector('#undo').disabled")
click('undo')
js("document.querySelector('#variation').value='varied'")
click('generate')
until("!document.querySelector('#out').disabled",25)
snap('dataset')
for i,name in enumerate(['training','public','private','csv']):
    click(name)
    start=time.monotonic()
    while len(downloads)<=i or not downloads[i].isFinished():
        wait(100)
        if time.monotonic()-start>20:raise AssertionError('Download failed')
    path=scratch/downloads[i].downloadFileName()
    if i<3:
        with zipfile.ZipFile(path) as z:
            assert z.testzip() is None
            f=['episodes','questions','answers'][i]+'.jsonl'
            assert len(z.read(f).splitlines())==[81,27,27][i]
    else:
        data=list(csv.DictReader(path.open()))
        assert len(data)==108
        for r in data:
            ref=[int(t['label']) for t in data if t['split']=='training' and t['layout']!=r['layout'] and t['policy']==r['policy'] and t['speed']==r['speed']]
            assert int(r['label'])==int(r['status']=='success') and float(r['score'])==sum(ref)/len(ref)
    print('Verified',path.name,flush=True)
for w in [1280,1024,768,390,320]:
    view.resize(w,856)
    wait(250)
    if w in [390,1280]:snap('width'+str(w))
    assert js('document.documentElement.scrollWidth<=innerWidth+1'),(w,js('document.documentElement.scrollWidth'))
click('edit')
js("""(()=>{
 const dt=new DataTransfer();
 dt.items.add(new File([JSON.stringify({width:6,height:6,cell:.3,robot:1,start:[0,0],goal:[5,5],pallet:[1,1],walls:[[2,3]]})],'world.json',{type:'application/json'}));
 const input=document.getElementById('upload'); input.files=dt.files; input.dispatchEvent(new Event('change'));
})()""")
until("document.querySelector('#dimensions').textContent.startsWith('6 × 6')")
click('preview')
until("document.querySelector('#matrix button')")
assert js("document.querySelector('#dimensions').textContent.startsWith('6 × 6')")
view.close()
print('Motion checks passed.')



