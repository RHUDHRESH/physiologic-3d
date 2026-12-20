// Local fixtures by default. --live sends planner requests only.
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
const url=live?'https://physiologic-3d.vercel.app/camera':new URL('../site/camera.html',import.meta.url).href
const out = fileURLToPath(new URL('../tmp/camera-qa/', import.meta.url))
mkdirSync(out, { recursive: true })
const profile = mkdtempSync(join(out, 'profile-'))
const chrome = spawn(browser, ['--headless', '--remote-debugging-port=0', '--no-first-run',
  '--no-default-browser-check', '--disable-background-networking', '--disable-sync', '--disable-gpu',
  '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
const stop = setTimeout(() => { chrome.kill(); process.exit(2) }, 180000)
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
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type==='warning') console.warn(msg.params.args.map(a=>a.value))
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
    for (let n = 0; n < (live ? 600 : 350); n++) {
      if (await js(expr)) return
      await sleep(60)
    }
    throw Error(expr + ' timed out. ' + await js("document.querySelector('dialog[open]')?.innerText || document.body.innerText.slice(0,500)") + ' ' + errors)
  }
  const click = selector => js('document.querySelector(' + JSON.stringify(selector) + ').click()')
  await call('Runtime.enable')
  await call('Page.enable')
  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:950,mobile:false,deviceScaleFactor:1})
  await call('Network.enable')
  await call('Network.setBlockedURLs',{urls:['*/api/eval*','*/api/camera-eval*']})
  function installFixture(live) {
    const original = window.fetch.bind(window)
    window.requests = []
    window.blocked = []
    window.fetch = async (resource, options={}) => {
      const path = String(resource.url || resource).split('?')[0]
      const method = (options.method || resource.method || 'GET').toUpperCase()
      if (path.endsWith('/api/camera-plan')) {
        if (method === 'GET') return live ? original(resource,options) : Response.json({ready:true})
        const request = JSON.parse(options.body)
        requests.push(request)
        if (live) return original(resource,options)
        if (/4 cameras/i.test(request.text)) return Response.json({error:'Choose one view, two or three.'},{status:422})
        const plan = request.previous
          ? {...request.previous, settings:{...request.previous.settings,colorA:'red'}}
          : {task:'height',tier:2,count:1,views:3,model:'claude-haiku-5-5',settings:{colorA:'orange',colorB:'teal'}}
        return Response.json({plan})
      }
      if (method === 'POST' || path.includes('/api/eval')) {
        blocked.push(path)
        throw Error('Unexpected evaluation request')
      }
      return original(resource,options)
    }
  }
  await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+installFixture.toString()+')('+live+')'})
  await call('Page.navigate',{url})
  await wait("!!document.querySelector('#cbNew') && document.readyState !== 'loading'")
  await click('#cbNew')
  await wait("!!document.querySelector('#cbChatForm textarea')")
  const type = text => js(`(()=>{
    const input=document.querySelector('#cbChatForm textarea')
    input.value=${JSON.stringify(text)}
    input.dispatchEvent(new Event('input',{bubbles:true}))
  })()`)
  const tags = () => js("Array.from(document.querySelectorAll('#cbChatForm [data-tag]'),b=>b.dataset.tag)")
  await type('/')
  assert.deepEqual(await js("Array.from(document.querySelectorAll('[data-command]'),b=>b.dataset.command)"),['height','wrist','occlusion','width','terrain'])
  await click('[data-command="terrain"]')
  await js("Array.from(document.querySelectorAll('#cbChatForm button')).find(b=>b.textContent==='ridge').click()")
  assert(await js("document.querySelector('#cbChatForm textarea').value.includes('ridge')"))
  await type('')
  assert.deepEqual(await tags(),['light','occlusion','camera','height','difficulty','terrain'])
  for (const tag of await tags()) {
    await type('@'+tag.slice(0,2))
    assert.deepEqual(await tags(),[tag])
    await click('#cbChatForm [data-tag="'+tag+'"]')
    if (tag==='terrain') {
      await js("Array.from(document.querySelectorAll('#cbChatForm button')).find(b=>b.textContent==='steps').click()")
      assert(await js("document.querySelector('#cbChatForm textarea').value.includes('steps')"))
      continue
    }
    assert(await js("document.querySelector('#cbChatForm textarea').value.startsWith('@"+tag+" ')"))
  }
  const submit = () => click('button[form="cbChatForm"]')
  await type('Test height with 4 cameras')
  await submit()
  await wait("!!document.querySelector('#cbModal .cb-error')?.textContent")
  assert.match(await js("document.querySelector('#cbModal .cb-error').textContent"),/\bviews?\b|\bcameras?\b/i)
  assert.equal(await js("document.querySelectorAll('#cbModal canvas').length"),0)
  if(live){
    await type('Use 3 cams')
    await submit()
    await wait("document.querySelector('#cbModal').innerText.includes('You asked · Use 3 cams')")
  }
  await type('Can it still tell which ball is higher under dimmer light with at least 90% reliability? Use 1 triplet, tier 2. Make A orange and B teal. Use all three cameras: room, wrist and overhead.')
  await submit()
  const canvases = "Array.from(document.querySelectorAll('#cbModal .cb-preview canvas'))"
  await wait(canvases+'.length===3')
  const pixels = () => js(canvases+'.map(c=>c.toDataURL())')
  const original = await pixels()
  assert.equal(new Set(original).size,3)
  assert(original.every(data=>data.length>3000))
  assert.deepEqual(await js("Array.from(document.querySelectorAll('#cbModal figcaption'),c=>c.textContent.split(' ')[0])"),['Room','Wrist','Overhead'])
  await type('Change marker A to red. Keep everything else unchanged.')
  await submit()
  await wait("document.querySelector('#cbChatForm textarea')?.value===''")
  assert.equal(await js('requests.length'),live?4:3)
  assert.equal(await js('requests.at(-1).previous.views'),3)
  if(live){
    assert.equal(await js('requests.at(-1).previous.metric'),'preserve')
    assert.equal(await js('requests.at(-1).previous.threshold'),90)
    writeFileSync(join(out,'objective.png'),Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'))
  }
  assert.notEqual((await pixels())[0],original[0])
  const before=await pixels()
  await js("document.querySelector('[data-lens=room]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}))")
  const after=await pixels()
  assert.notEqual(before[0],after[0])
  assert.equal(before[1],after[1])
  await js("Array.from(document.querySelectorAll('#cbModal button')).find(b=>b.textContent==='Confirm scene' && !b.hidden).click()")
  await wait("!!document.querySelector('#cbConfirm:not(:disabled)')")
  assert.equal(await js("document.querySelector('#cbFroomAzimuth').valueAsNumber"),-11)
  if(live){
    assert.equal(await js('cbMeasure.value'),'preserve')
    assert.equal(await js('cbMinimum.value'),'90')
  }
  await click('#cbConfirm')
  await wait("location.hash.startsWith('#batch') && Array.from(document.querySelectorAll('.cb-grid img')).filter(img=>img.complete && img.naturalWidth>0).length>=3")
  assert.deepEqual(await js('blocked'),[])
  if(live)assert.match(await js('document.body.innerText'),/Target ≥ 90%/)
  assert.deepEqual(errors,[])
  console.log('Camera chat passed: suggestions, invalid request, three views, edit, review and images.',live?'Live planner':'Mock planner')
} finally {
  clearTimeout(stop)
  socket?.close()
  chrome.kill()
}
