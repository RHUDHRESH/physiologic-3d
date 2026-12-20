from pathlib import Path
source=Path('release/browser-qt.py').resolve()
exec(source.read_text('utf8').split("print('Chromium'")[0].replace("D=Path(__file__).resolve().parent","D=source.parent"))
live=len(sys.argv)>1
view.load(QUrl('https://physiologic-3d.vercel.app/') if live else QUrl.fromLocalFile(str(D/'Factory.html')))
until('document.querySelector("#armGenerate")',35)
click('modeSensors')
until('document.querySelector("#shot0 img")?.naturalWidth',35)
snap('sensor-live' if live else 'sensor-workspace')
click('sSweep');until('document.querySelector("#sweepImage")?.naturalWidth');wait(600);snap('sensor-sweep');click('close')
click('channeldepth');click('sCal');click('close');click('lighting');click('camE');click('sTrace');click('close')
for k in range(16):
 click('sGroup'+str(k))
 assert js('!!document.querySelector("#shot1")')
for wid in (390,320,768,1440):
 view.resize(wid,920);wait(150)
 assert js('document.documentElement.scrollWidth<=innerWidth+1'),wid
 if wid==390:snap('sensor-small')
click('sensorResults');until('document.querySelector("#sBlind")');snap('sensor-score')
if not live:
 for i,key in enumerate(('sBlind','sTrain')):
  click(key)
  for t in range(90):
   wait(110)
   if len(downloads)>i and downloads[i].isFinished():break
  print(js('document.getElementById("toast").innerText'))
  with zipfile.ZipFile(scratch/downloads[i].suggestedFileName()) as z:
   assert z.testzip()==None and len(z.namelist())==(43,365)[i]
click('generate');until('document.querySelector(".sgen")');snap('sensor-create')
click('modeGrid');until('document.querySelector("#preview svg")')
print('Camera study passed',flush=True)
view.close()
