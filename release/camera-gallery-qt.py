"""Exercise camera creation, image channels, and benchmark navigation offline or hosted."""
from pathlib import Path
source=Path('release/browser-qt.py').resolve()
exec(source.read_text('utf8').split("print('Chromium'")[0].replace("D=Path(__file__).resolve().parent","D=source.parent"))
view.load(QUrl(sys.argv[1]) if len(sys.argv)>1 else QUrl.fromLocalFile(str(D/'Factory.html')))
until('document.querySelector("#coStart")',15)
def fit():
    wait(180)
    assert js('document.documentElement.scrollWidth<=innerWidth+1'),js('[innerWidth,document.documentElement.scrollWidth]')
def loaded():
    until('Array.from(document.querySelectorAll(".frames img")).every(i=>i.complete&&i.naturalWidth)')
loaded()
assert js('document.querySelectorAll("nav button").length===3&&!document.getElementById("armGenerate")')
snap('camera-create')
click('orange')
assert js('document.getElementById("answer").textContent.startsWith("Correct")')
for i in range(3):
    click('channel'+str(i))
    for j in range(3):
        click('edit'+str(j));loaded()
js('const route=document.getElementById("coRoute");route.value="wrist_horizontal_order";route.dispatchEvent(new Event("change"))')
click('edit1');click('teal');loaded()
assert js('document.getElementById("answer").textContent.startsWith("Correct")')
click('results')
until('document.querySelectorAll(".chartCard svg.cfSvg").length===8',4)
snap('camera-results')
click('figure0');snap('camera-detail');click('saveFigure')
for _ in range(50):
    wait(100)
    if downloads and downloads[0].isFinished():break
import xml.etree.ElementTree as ET
assert ET.parse(scratch/downloads[0].suggestedFileName()).getroot().tag=='{http://www.w3.org/2000/svg}svg'
for i in range(8):
    assert js('document.querySelector("dialog[open] .cfFig svg")!==null')
    click('next')
click('close');click('tab-hard');fit();click('tab-loop');fit()
click('tab-data');until('document.querySelector("#sTableRows tr")')
click('backGallery');click('present');fit();click('present')
for w in (1080,820,390,340):
    view.resize(w,900)
    click('results');fit()
    if w==390:snap('camera-results-mobile')
    click('generate');fit()
    if w==390:snap('camera-create-mobile')
print('PASS camera gallery, previews and responsive layout',flush=True)
view.close()
