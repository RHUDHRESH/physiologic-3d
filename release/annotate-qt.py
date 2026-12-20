"""Exercise local annotation workflows in Chromium using an offscreen Qt profile."""
import base64
import os
from pathlib import Path
import sys
import time
import json

assets = Path(sys.prefix) / 'Library'
if (assets / 'share/qt6/resources/v8_context_snapshot.bin').is_file():
    os.environ.update(PATH=str(assets / 'bin') + os.pathsep + os.environ['PATH'],
                      QTWEBENGINE_RESOURCES_PATH=str(assets / 'share/qt6/resources'),
                      QTWEBENGINE_LOCALES_PATH=str(assets / 'share/qt6/translations/qtwebengine_locales'),
                      QTWEBENGINEPROCESS_PATH=str(assets / 'lib/qt6/QtWebEngineProcess.exe'))
os.environ.update(QT_QPA_PLATFORM='offscreen', QT_QUICK_BACKEND='software', QT_OPENGL='software',
                  QTWEBENGINE_CHROMIUM_FLAGS='--single-process --disable-gpu --disable-gpu-compositing --disable-background-networking')
from PySide6.QtCore import QUrl, QTimer, QEventLoop, QPoint, Qt, QBuffer, QIODevice
from PySide6.QtWidgets import QApplication
from PySide6.QtTest import QTest
from PySide6.QtWebEngineWidgets import QWebEngineView
from PySide6.QtWebEngineCore import QWebEngineProfile

app = QApplication([])
profile = QWebEngineProfile()
view = QWebEngineView(profile)
view.resize(1440, 950)
view.show()


def wait(ms):
    loop = QEventLoop()
    QTimer.singleShot(ms, loop.quit)
    loop.exec()


def js(code):
    result = []
    view.page().runJavaScript(code, result.append)
    start = time.monotonic()
    while not result:
        wait(10)
        assert time.monotonic() - start < 15, code
    return result[0]


def until(code):
    start = time.monotonic()
    while not js('Boolean(' + code + ')'):
        wait(40)
        assert time.monotonic() - start < 10, (code, js('document.body.innerText.slice(0,500)'))


def capture():
    buf = QBuffer()
    buf.open(QIODevice.WriteOnly)
    assert view.grab().save(buf, 'PNG')
    print('PNG=' + base64.b64encode(buf.data()).decode())


def point(x, y):
    coords = js(f'JSON.stringify(new DOMPoint({x},{y}).matrixTransform(board.getScreenCTM()))')
    p = json.loads(coords)
    return QPoint(round(p['x']), round(p['y']))


def drag(start, end):
    target = view.focusProxy()
    QTest.mousePress(target, Qt.LeftButton, Qt.NoModifier, point(*start))
    QTest.mouseMove(target, point(*end))
    QTest.mouseRelease(target, Qt.LeftButton, Qt.NoModifier, point(*end))
    wait(75)


def check():
    view.load(QUrl.fromLocalFile(str(Path(__file__).with_name('Annotate.html').resolve())))
    until("document.querySelectorAll('#drawing polygon').length===4 && $('picture').naturalWidth===1024")
    wait(250)
    if '--preview' in sys.argv:
        capture()
        view.resize(390, 844)
        wait(200)
        capture()
        view.resize(1440, 950)
        wait(200)
    js("$('next').click();$('prev').click();$('box').click()")
    drag((440, 430), (380, 310))
    until('objects().length===5')
    assert abs(js('area(objects()[4].points)') - 7200) < 400
    js("$('select').click()")
    drag((400, 350), (450, 380))
    assert abs(js('objects()[4].points[0][0]') - 430) < 3
    drag((430, 340), (395, 345))
    assert abs(js('objects()[4].points[0][0]') - 395) < 3
    js("$('assign').value=2;$('assign').dispatchEvent(new Event('change'));$('delete').click()")
    assert js('objects().length') == 4
    js("$('undo').click()")
    assert js('objects()[4].label') == 2
    js("$('polygon').click()")
    for x, y in [(600, 320), (680, 400), (560, 410)]:
        QTest.mouseClick(view.focusProxy(), Qt.LeftButton, Qt.NoModifier, point(x, y))
        wait(50)
    js("$('finish').click()")
    assert js('objects().length') == 6
    js("$('select').click()")
    drag((620, 370), (660, 390))
    assert abs(js('objects()[5].points[0][0]') - 640) < 3
    js("""window.confirm=()=>true;
      window.upload=(id,files)=>{
        const d=new DataTransfer()
        files.forEach(f=>d.items.add(f));$(id).files=d.files;$(id).dispatchEvent(new Event('change'))
      }
      const canvas=document.createElement('canvas')
      canvas.width=240;canvas.height=160
      canvas.toBlob(jpg=>canvas.toBlob(png=>upload('files',[
        new File([jpg],'photo.jpg',{type:'image/jpeg'}),new File([png],'frame.png',{type:'image/png'})
      ]),'image/png'),'image/jpeg')""")
    until('!demo && data.images.length===2')
    js("$('name').value='Wheel';$('add').requestSubmit()")
    drag((20, 25), (150, 125))
    until('objects().length===1 && objects()[0].label===1')
    js("$('next').click();$('prev').click()")
    assert js('objects()[0].label') == 1
    js("$('save').click();$('export').click()")
    start = time.monotonic()
    while len(items) < 2 or not all(item.isFinished() for item in items):
        wait(50)
        assert time.monotonic() - start < 10
    wait(100)
    project = (Path(folder) / 'annotations.project.json').read_text()
    coco = json.loads((Path(folder) / 'instances.json').read_text())
    assert coco['annotations'][0]['category_id'] == 2 and len(coco['images']) == 2
    assert coco['images'][1]['file_name'] == 'frame.png'
    js("$('delete').click();upload('project',[new File([" + json.dumps(project) + "],'saved.json')])")
    until("objects().length===1 && !document.querySelector('main').inert")
    js("upload('project',[new File(['{}'],'broken.json')])")
    until("$('message').textContent.startsWith('Import failed')")
    assert js('objects().length') == 1
    for width in [1024, 850, 768, 390, 320]:
        view.resize(width, 844)
        wait(100)
        assert js('document.documentElement.scrollWidth <= innerWidth+1'), width


if __name__ == '__main__':
    folder = Path.cwd() / ('annotation-test-' + str(time.time_ns()))
    folder.mkdir()
    items = []

    def accept(item):
        assert item.suggestedFileName() in ['instances.json', 'annotations.project.json']
        item.setDownloadDirectory(str(folder))
        item.setDownloadFileName(item.suggestedFileName())
        items.append(item)
        item.accept()

    profile.downloadRequested.connect(accept)
    try:
        check()
        print('Annotation Chromium checks passed.')
    finally:
        view.close()
        for name in ['instances.json', 'annotations.project.json']:
            (folder / name).unlink(missing_ok=True)
        folder.rmdir()
