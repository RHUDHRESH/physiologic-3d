"""Check local and notebook links, five holdouts and live thresholds."""
from pathlib import Path
D=Path(__file__).resolve().parent
exec((D/'browser-qt.py').read_text('utf8').split("print('Chromium'")[0])
page('Compute.html','document.getElementById("risk")')
click('risk')
until('document.getElementById("trade")?.textContent.includes("141 more")')
assert js('document.querySelector("a[download]").href.endsWith("/Colab-Motion.ipynb")')
snap('risk')
for i,n in enumerate([417,104,143,236,487]):
    js(f'document.querySelector("select").selectedIndex={i};update()')
    assert js('document.querySelectorAll("tbody tr")[1].cells[2].textContent')==str(n)
    js('document.getElementById("level").value=0;update()')
    assert js('Array.from(document.querySelectorAll("tbody tr")).every(r=>r.cells[2].textContent==="0")')
    click('reset')
    assert js('document.getElementById("value").textContent')=='0.50'
for width in [1024,768,390,320]:
    view.resize(width,820)
    wait(150)
    assert js('document.documentElement.scrollWidth<=innerWidth+1'), (width,js('document.documentElement.scrollWidth'))
view.close()
print('All five experiments, threshold and widths passed.')
