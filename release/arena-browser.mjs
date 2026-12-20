// Offline by default. --live checks the public UI without initiating paid runs.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'

const browser = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium',
  '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
  .find(file => file && existsSync(file))
assert(browser, 'Set CHROME_PATH to an installed Chromium browser')
const live = process.argv.includes('--live')
const tasks = process.argv.includes('--tasks')
const url = live ? 'https://physiologic-3d.vercel.app/'+(tasks?'editor':'') : new URL(tasks?'Dynamics.html':'Factory.html', import.meta.url).href
const out = fileURLToPath(new URL('../tmp/arena-qa/', import.meta.url))
mkdirSync(out, { recursive: true })
const profile = mkdtempSync(join(out, 'profile-'))
const chrome = spawn(browser, ['--headless', '--remote-debugging-port=0', '--no-first-run',
  '--no-default-browser-check', '--disable-background-networking', '--disable-sync', '--disable-gpu',
  '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
const stop = setTimeout(() => { chrome.kill(); process.exit(2) }, live ? 180000 : 60000)
let socket
try {
  const port = await new Promise((resolve, reject) => {
    let log = ''
    chrome.once('error', reject)
    chrome.once('exit', code => reject(Error('Browser startup failed ' + code + ' ' + log)))
    chrome.stderr.on('data', d => {
      log += String(d)
      const port = log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]
      if (port) resolve(port)
    })
  })
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
  socket = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl)
  await once(socket, 'open')
  const pending = new Map(), errors = []
  let id = 0
  socket.onmessage = e => {
    const msg = JSON.parse(e.data)
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description)
    pending.get(msg.id)?.(msg)
    pending.delete(msg.id)
  }
  function call(method, params = {}) {
    return new Promise((resolve, reject) => {
      pending.set(++id, m => m.error ? reject(Error(m.error.message)) : resolve(m.result))
      socket.send(JSON.stringify({ id, method, params }))
    })
  }
  async function js(expression) {
    const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
    return r.result.value
  }
  async function wait(expr) {
    for (let n = 0; n < (live ? 1800 : 100); n++) {
      if (await js(expr)) return
      await sleep(60)
    }
    throw Error(expr + ' timed out. ' + await js('document.body.innerText.slice(0,500)') + ' ' + errors)
  }
  const click = selector => js('document.querySelector(' + JSON.stringify(selector) + ').click()')
  async function checkEditor() {
    await wait('document.querySelector("#aeStage")')
    await call('Emulation.setDeviceMetricsOverride', {width:1440, height:900, mobile:false, deviceScaleFactor:1})
    await click('#aeSet0')
    assert.match(await js('aeResult.textContent'), /Teal/)
    const [x, y, scale] = await js(`(() => {
      const r = document.querySelector('[data-drag="A"] circle').getBoundingClientRect()
      return [r.x + r.width/2, r.y + r.height/2, aeStage.getBoundingClientRect().width / 720]
    })()`)
    const move = (type, y, buttons) => call('Input.dispatchMouseEvent', {type, x, y, button:'left', buttons, clickCount:1})
    await move('mousePressed', y, 1)
    await move('mouseMoved', y - 105 * scale, 1)
    await move('mouseReleased', y - 105 * scale, 0)
    assert.match(await js('aeResult.textContent'), /25 mm/)
    assert.equal(await js('aeInspect.disabled'), true)
    await click('#aeSet1')
    assert.match(await js('aeResult.textContent'), /Orange/)
    await click('#aeHide')
    assert.match(await js('aeResult.textContent'), /Cannot determine/)
    await click('#aeSet2')
    assert.match(await js('aeResult.textContent'), /Teal/)
    await click('#aeInspect')
    await wait('document.querySelector("dialog[open] img")?.naturalWidth')
    await click('#close')
    console.log('Editor drag, presets, occlusion and camera evidence passed.')
  }
  async function capture(name, width, height) {
    await call('Emulation.setDeviceMetricsOverride', {width, height, mobile:false, deviceScaleFactor:1})
    await sleep(180)
    await wait('[...document.images].every(i => i.complete && i.naturalWidth)')
    const overflow = await js('document.documentElement.scrollWidth - document.documentElement.clientWidth')
    if (overflow > 1) errors.push(name + ' at ' + width + 'px overflowed by ' + overflow + 'px')
    const r = await call('Page.captureScreenshot', {format:'png', captureBeyondViewport:false})
    writeFileSync(join(out, name + '-' + width + '.png'), Buffer.from(r.data, 'base64'))
    console.log(name, width, 'overflow', overflow)
  }
  await call('Runtime.enable')
  await call('Network.enable')
  if (!live) await call('Network.setBlockedURLs', {urls: ['http://*', 'https://*']})
  await call('Page.navigate', {url})
  if (tasks) {
    await wait('document.querySelector("#verdict")?.textContent==="Pass"')
    if(live)assert.deepEqual(await js('[...document.querySelectorAll("nav a")].map(a=>a.getAttribute("href"))'),['/','/camera','/editor','/#results','/report'])
    await capture('tasks',1440,900)
    await capture('tasks',390,844)
    await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,mobile:false,deviceScaleFactor:1})
    const set=async (selector,value)=>js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');e.value='+JSON.stringify(value)+';e.dispatchEvent(new Event("change"))})()')
    await click('#addRule')
    await set('#rules .criterion:last-child input',10)
    await click('#simulate')
    await wait('verdict.textContent==="Fail"')
    await set('#mode','any')
    await click('#simulate')
    await wait('verdict.textContent==="Pass"')
    await set('#count',5)
    await click('#sweep')
    await wait('document.querySelectorAll("#bars button").length===5')
    await click('#bars button')
    await js('window.blobs={}; const originalURL=URL.createObjectURL; const files={};URL.createObjectURL=b=>{const k=originalURL.call(URL,b);files[k]=b;return k};HTMLAnchorElement.prototype.click=function(){window.blobs[this.download]=files[this.href]}')
    for(const id of ['csv','challenge','ros','saveScene','trace','xml'])await click('#'+id)
    for(const filename of ['sweep.csv','Blind-task.zip','PRIVATE-ros2-replay.zip','scene.json','PRIVATE-replay.json','scene.xml']){
      const data=await js('window.blobs['+JSON.stringify(filename)+'].arrayBuffer().then(b=>Array.from(new Uint8Array(b)))')
      assert(data.length>60)
      writeFileSync(join(out,filename),Buffer.from(data))
    }
    for(const [id,expected] of [['height','Pass'],['wrist','Fail'],['hidden','Pass']]){
      await set('#preset',id)
      await click('#simulate')
      await wait('verdict.textContent==="'+expected+'"')
      await capture('tasks-'+id,1440,900)
    }
    await click('#overhead')
    await click('#setView')
    await click('#simulate')
    await wait('verdict.textContent==="Fail"')
    await set('#preset','single')
    await click('#moveBody')
    await js('camera.scrollIntoView({block:"center"})')
    const [x,y]=await js(`(()=>{
      const b=camera.getBoundingClientRect(),w=camera.width
      const colors=camera.getContext('2d').getImageData(0,camera.height/2,w,1).data
      const orange=Array.from({length:w},(_,i)=>i).filter(i=>colors[i*4]>200&&colors[i*4+1]<160)
      return [b.left+b.width*orange[Math.floor(orange.length/2)]/w,b.top+b.height/2]
    })()`)
    for(const [type,dx,buttons] of [['mousePressed',0,1],['mouseMoved',48,1],['mouseReleased',48,0]]){
      await call('Input.dispatchMouseEvent',{type,x:x+dx,y,button:'left',buttons,clickCount:1})
    }
    assert.ok(await js('document.querySelector("#edit input").valueAsNumber>-.8'))
    await click('#moveBody')
    await click('#add')
    await click('#remove')
    assert.equal(await js('document.querySelectorAll("#objects button").length'),1)
    await js('const transfer=new DataTransfer();transfer.items.add(new File([blobs["scene.json"]],"example.json"));upload.files=transfer.files;upload.dispatchEvent(new Event("change"))')
    await wait('document.querySelectorAll("#rules .criterion").length===2')
    await click('#simulate')
    await wait('verdict.textContent==="Fail"')
    assert.deepEqual(errors,[])
    console.log('Task editor, views, rule logic, sweep, exports and round trip passed.')
  } else {
  await wait('document.readyState==="complete" && document.querySelector("#coStart")')
  await capture(live ? 'live-create' : 'create', 1440, 900)
  if (live) {
    await wait('!document.querySelector("#coStart").disabled')
    await click('.benchCell')
    await wait('document.querySelector("dialog[open] img")?.naturalWidth')
    await click('#close')
    await click('#results')
    await wait('document.querySelector("#openAudit")')
    await capture('live-results', 390, 844)
    await click('#figure0')
    await wait('document.querySelector("dialog[open] svg") && dialogTitle.textContent.includes("Misses")')
    await capture('live-misses',1440,900)
    await click('#close')
    await click('#tab-limits')
    await wait('document.querySelector(".limitPictures img")?.naturalWidth')
    await capture('live-limits',1440,900)
    await js('runOrder.value="second";runOrder.dispatchEvent(new Event("change"))')
    await wait('document.querySelector(".limitsRow").textContent.includes("12/15")')
    await capture('live-limits',390,844)
    await click('#openAudit')
    await wait('document.querySelectorAll(".va pre").length===120')
    await click('#auditBack')
    await click('#settings')
    await wait('document.querySelector("#sTrace")')
    await capture('live-tests', 1440, 900)
    await click('#generate')
    await wait('document.querySelector("#coArena")')
    await click('#coArena')
    await wait('location.hash==="#arena" && document.querySelector("[data-pick]")')
    await capture('live-arena', 390, 844)
    await call('Page.navigate', {url:new URL('report.html', url).href})
    await wait('document.querySelector("#judges") && document.readyState==="complete"')
    assert.equal(await js('document.querySelectorAll("details.model").length'),12)
    await click('#models button')
    assert.equal(await js('document.querySelectorAll("details.model[open]").length'),12)
    await js('document.getElementById("models").scrollIntoView()')
    await capture('live-findings', 390, 844)
    await capture('live-findings', 1440, 900)
  } else if (!process.argv.includes('--create-only')) {
    const sizes = [[1440,900], [1024,768], [768,1024], [390,844], [320,720]]
    await wait('document.fonts.ready.then(()=>true)')
    for(const size of sizes)await capture('create',...size)
    await click('#targets')
    assert.equal(await js('document.querySelectorAll(".sight").length'),0)
    await click('#targets')
    assert.equal(await js('document.querySelectorAll(".sight").length'),4)
    await click('#edit1')
    await click('#channel1')
    await click('#benchZoom')
    await wait('document.querySelector("dialog[open] img")?.naturalWidth')
    await click('#close')
    await click('#edit0')
    await click('#channel0')
    await js('coRoute.value="wrist_horizontal_order";coRoute.dispatchEvent(new Event("change"))')
    await click('#edit1')
    await click('#teal')
    await wait('document.querySelector("#answer").textContent.startsWith("Correct")')
    await js('coRoute.value="";coRoute.dispatchEvent(new Event("change"))')
    await click('#edit0')
    await click('#orange')
    await wait('document.querySelector("#answer").textContent.startsWith("Correct")')
    await click('[aria-label="More scene sets"]')
    assert.equal(await js('document.getElementById("size").textContent'),'37 scenes')
    assert.match(await js('document.getElementById("batchMath").textContent'),/37 scenes/)
    await js('window.savedBlob=null;const captureURL=URL.createObjectURL;URL.createObjectURL=b=>{window.savedBlob=b;return captureURL.call(URL,b)};HTMLAnchorElement.prototype.click=function(){}')
    await click('#coStart')
    assert.equal(await js('window.savedBlob.text().then(t=>JSON.parse(t).settings.triplets)'),11)
    await js('coSets.value=3;coSets.dispatchEvent(new Event("input"))')
    assert.equal(await js('coStart.disabled'),true)
    await js('coSets.value=10;coSets.dispatchEvent(new Event("input"))')
    assert.equal(await js('coStart.disabled'),false)
    await js('document.querySelector(".compareBench").scrollIntoView({block:"center"})')
    await capture('comparison',1440,900)
    await click('.benchCell')
    await wait('document.querySelector("dialog[open] img")?.naturalWidth')
    await click('#close')
    await click('#results')
    await wait('document.querySelector("#rankBy")')
    for(const size of sizes)await capture('results',...size)
    await js('rankBy.value="sets";rankBy.dispatchEvent(new Event("change"))')
    assert.equal(await js('document.querySelectorAll(".rankLine").length'),7)
    await click('#tab-hard')
    assert.equal(await js('document.querySelectorAll(".rankLine").length'),3)
    await click('#settings')
    await wait('document.querySelector("#sTrace")')
    for(const size of sizes)await capture('tests',...size)
    await click('#generate')
    await click('#present')
    assert.equal(await js('document.body.classList.contains("presenting")'),true)
    await click('#present')
    await click('#coArena')
    await wait('location.hash==="#arena" && document.querySelector("[data-pick]")')
    for (const size of sizes) await capture('arena', ...size)
    await click('#arZoom')
    await wait('document.querySelector("dialog[open] img")?.naturalWidth')
    await click('#close')
    for (let i = 0; i < 3; i++) {
      const answer = ['A','B','CANNOT_DETERMINE'][i]
      await click('[data-pick="' + answer + '"]')
      await wait('document.querySelector("#arenaNext")')
      assert.equal(await js('document.querySelector(".arScore strong").textContent'), String(i+1))
      if (!i) {
        await capture('reveal',390,844)
        await click('#arEdit')
        await wait('document.querySelector("#aeStage")')
        assert.match(await js('aeSource.textContent'), /005-critical_flip/)
        await click('#aeDuel')
        await wait('document.querySelector("#arenaNext")')
      }
      await capture('round-' + (i+1),1440,900)
      await click('#arenaNext')
      await sleep(150)
    }
    await wait('location.hash==="#stress" && document.querySelector("#arReplay")')
    for (const size of sizes) await capture('stress', ...size)
    assert.equal(await js('document.querySelectorAll("[data-case]").length'), 20)
    await click('#arReplay')
    await wait('document.querySelector("#arBack")')
    assert.equal(await js('!!document.querySelector("#arRun")'), false)
    for (const size of sizes) await capture('retest', ...size)
    await click('[data-case]')
    await wait('document.querySelector("dialog[open] img")?.naturalWidth')
    await click('#close')
    await click('#ar-editor')
    await wait('location.hash==="#editor" && document.querySelector("#aeStage")')
    for (const size of sizes) await capture('editor', ...size)
    await checkEditor()
    await click('#aeDuel')
    await wait('document.querySelector("#arReset")')
    await click('#arReset')
    assert.equal(await js('document.querySelector(".arScore strong").textContent'), '0')
    await call('Page.navigate', {url:new URL('Arena.html', import.meta.url).href})
    await wait('location.pathname.endsWith("/Arena.html") && document.querySelector("[data-pick]")')
    await click('[data-pick="B"]')
    await wait('document.querySelector("#arenaNext")')
    assert.equal(await js('document.querySelector(".arScore strong").textContent'), '0')
    await click('#arProof')
    await wait('document.querySelector("dialog[open] img")?.naturalWidth')
    assert.equal(await js('document.querySelectorAll("dialog .row strong").length'), 4)
    await click('#close')
    await click('#results')
    await wait('document.querySelector("#openAudit")')
    await click('#openAudit')
    await wait('document.querySelector(".va")')
    assert.equal(await js('document.querySelectorAll(".va pre").length'),120)
    for(const size of sizes) await capture('audit', ...size)
    await click('#auditBack')
    await wait('document.querySelector("#openAudit")')
    await call('Page.navigate',{url:new URL('Vision-Audit.html',import.meta.url).href})
    await wait('document.querySelector(".va")')
    await capture('judge',1440,900)
    await click('.va details details summary')
    assert.equal(await js('document.querySelector(".va details details").open'),true)
  }
  assert.deepEqual(errors, [])
  console.log(live ? 'Live Chromium checks passed.' : 'Offline Chromium checks passed.')
  }
} finally {
  clearTimeout(stop)
  socket?.close()
  chrome.kill()
}
