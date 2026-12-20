"""Run the local static site against the on-disk reference, keeping network calls local."""
from pathlib import Path
import threading
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
D=Path(__file__).resolve().parents[1]/'release'
exec((D/'browser-qt.py').read_text('utf8').split("print('Chromium'")[0].replace("D=Path(__file__).resolve().parent",""))
from PySide6.QtWebEngineCore import QWebEngineUrlRequestInterceptor
class Filter(QWebEngineUrlRequestInterceptor):
    def interceptRequest(self,info):
        if info.requestUrl().host() not in ('127.0.0.1',''):info.block(True)
guard=Filter()
profile.setUrlRequestInterceptor(guard)
class Local(SimpleHTTPRequestHandler):
    def __init__(self,*a,**k):super().__init__(*a,directory=str(D.parent/'site'),**k)
    def log_message(self,*a):pass
    def do_GET(self):
        if self.path.startswith('/api/'):
            self.send_error(503)
        else:super().do_GET()
server=ThreadingHTTPServer(('127.0.0.1',0),Local)
threading.Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:'+str(server.server_port)+'/'
view.load(QUrl(url))
until('document.body?.dataset.page==="puzzles" && document.querySelector("#groups img")',20)
assert js("Array.from(document.querySelectorAll('.sidenav a span'),e=>e.textContent).join('/')")=='Settings/Generate/Data'
def route(page,parent):
    js('location.hash='+json.dumps(page))
    until('document.body.dataset.page==='+json.dumps(page))
    assert js('document.querySelector(".sidenav [aria-current]").dataset.page')==parent
    assert js('document.querySelector("#section-nav [aria-current]").getAttribute("href")')=='#'+page
for width,height in ((1440,900),(768,960),(390,840),(320,750)):
    view.resize(width,height);wait(350)
    if width!=320:snap('site-three-'+str(width))
    print(width,js('document.documentElement.scrollWidth'),flush=True)
for page,parent in [('build','build'),('robotics','build'),('puzzles','puzzles'),('scale','puzzles'),('data','data'),('models','data'),('overview','data'),('export','data')]:
    route(page,parent)
    wait(100)
    print(page,js('document.documentElement.scrollWidth'),flush=True)
    if js('document.documentElement.scrollWidth>document.documentElement.clientWidth'):
        print(js('JSON.stringify([...document.querySelectorAll("body *")].filter(e=>e.getBoundingClientRect().right>document.documentElement.clientWidth+1).map(e=>[e.tagName,e.className,e.id]).slice(0,5))'))
view.resize(1440,900)
route('build','build');snap('site-settings')
route('data','data');snap('site-data')
view.close()
server.shutdown()
print('Three-way navigation passed')
