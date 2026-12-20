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
page("Atlas.html","document.querySelector('section.active svg')")
assert js('slides.length')==13
for i in range(13):
    assert js('i')==i
    # Report any labels extending outside their slide or colliding on the same line.
    issues=js("""JSON.stringify((()=>{
       const labels=[...slides[i].querySelectorAll('text')],out=[]
       for(const [idx,el] of labels.entries()){
          const b=el.getBBox()
          if(b.x<0 || b.x+b.width>1440 || b.y<0 || b.y+b.height>810) out.push(el.textContent)
          for(const o of labels.slice(0,idx)){
            const c=o.getBBox()
            if(Math.min(b.x+b.width,c.x+c.width)>Math.max(b.x,c.x) && Math.min(b.y+b.height,c.y+c.height)-Math.max(b.y,c.y)>4)
                out.push([o.textContent,el.textContent])
          }
       }
       return out
    })())""")
    print(i+1,issues,flush=True)
    assert json.loads(issues)==[]
    if '--screens' in sys.argv:
        wait(340)
        assert view.grab().toImage().scaledToWidth(960).save(str(D/f'atlas-test-{i+1}.png'))
    click("next")
click("prev")
assert js('i')==11
js("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}))")
assert js('i')==0
js("mode(true)")
assert js("document.body.classList.contains('present')")
js("mode(false)")
view.resize(390,844)
wait(300)
assert js('document.documentElement.scrollWidth<=innerWidth+1')
view.close()
print('Atlas passed Chromium checks')

