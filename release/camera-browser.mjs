// Offline by default. --live checks the public UI without initiating paid runs.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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
const offline=process.argv.includes('--offline')
const url=offline?new URL('Camera-Demo-Offline.html',import.meta.url).href:live?'https://physiologic-3d.vercel.app/camera':new URL('../site/camera.html',import.meta.url).href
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
  await call('Runtime.enable')
  await call('Emulation.setDeviceMetricsOverride',{width:1440,height:950,mobile:false,deviceScaleFactor:1})
  await call('Page.navigate',{url})
  await wait('!!window.makeStudy')
  if(process.argv.includes('--verify-images')){
   const root=new URL('../site/study-v2/',import.meta.url)
   const refs=JSON.parse(readFileSync(new URL('references.json',root)))
   const fresh=await js('makeStudy()')
   assert.equal(fresh.length,refs.length)
   for(const [i,s] of fresh.entries()){
    const ref=refs[i]
    for(const field of ['task','question','variant','tier','answer','marginMm'])assert.equal(s[field],ref[field])
    const png=readFileSync(new URL('public/'+ref.id+'.png',root))
    assert(png.equals(Buffer.from(s.camera.split(',')[1],'base64')),'PNG mismatch '+ref.id)
   }
   console.log('Verified all',fresh.length,'camera composites byte for byte')
  }
  if(process.argv.includes('--capture')){
   const dir=fileURLToPath(new URL('../site/study-v2/',import.meta.url))
   assert(!existsSync(join(dir,'references.json')),'Refuse to overwrite locked references')
   const scenes=await js('makeStudy()')
   mkdirSync(join(dir,'public'),{recursive:true})
   for(const s of scenes){
    writeFileSync(join(dir,'public',s.id+'.png'),Buffer.from(s.camera.split(',')[1],'base64'))
    delete s.camera
   }
   writeFileSync(join(dir,'references.json'),JSON.stringify(scenes,null,2))
   writeFileSync(join(dir,'public/manifest.json'),JSON.stringify(scenes.map(({id,question,choices})=>({id,question,choices})).sort((a,b)=>a.id.localeCompare(b.id)),null,2))
   console.log('Captured',scenes.length)
  }
  const snap=async name=>{
    await sleep(450)
    const {data}=await call('Page.captureScreenshot',{format:'png'})
    writeFileSync(join(out,name+'.png'),Buffer.from(data,'base64'))
  }
  const change=(selector,value)=>js(`(()=>{const el=document.querySelector('${selector}');el.value='${value}';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  const canGenerate="!!document.querySelector('.wc-generate:not(:disabled)')"
  if(offline){
    await wait("document.querySelectorAll('[data-la-gap]').length===4")
    await click('#cbFindings')
    assert.equal(await js("document.querySelectorAll('.cb-findings article').length"),4)
    assert.match(await js("document.querySelector('.cb-findings').innerText"),/Fix to test/)
    await snap('model-findings')
    await click('[data-la-expand]')
    await snap('reference-heatmap')
    await click('[data-la-slice]')
    await wait("document.querySelectorAll('.la-gallery img').length===2")
    await js("Array.from(document.querySelectorAll('[data-la-gap]')).find(node=>node.innerText.includes('+25.0')).click()")
    await wait("document.querySelectorAll('.la-triplets img').length===12")
    await js("Promise.all(Array.from(document.querySelectorAll('.la-triplets img'),img=>{img.loading='eager';return img.decode()})).then(()=>true)")
    await snap('flip-triplets')
    await click('.la-photo')
    await wait("document.querySelector('#cbModal img')?.naturalWidth===1024")
    await click('#cbClose')
    await click('a[href="#design"]')
  }
  await wait("!!document.querySelector('#wc-count')")
  assert.equal(await js("document.querySelector('#wc-count').value"),'')
  assert.equal(await js("document.querySelector('[data-task][aria-pressed=true]')"),null)
  assert.equal(await js(canGenerate),false)
  await snap('design')
  assert.equal(await js("!!document.querySelector('#cbNew,#cbPrompt,#cbEdit,#cbReview')"),false)
  const goal=metric=>'input[type=radio][name=test-goal][value="'+metric+'"]'
  const checkedGoal=()=>js("document.querySelector('[name=test-goal]:checked')?.value??null")
  const checkGoals=async (hidden=false)=>{
    await wait("!!document.querySelector('[name=test-goal]')")
    const options=await js("Array.from(document.querySelectorAll('input[type=radio][name=test-goal]'),el=>el.value).sort()")
    assert.deepEqual(options,[...(hidden?['abstain']:[]),'accuracy','complete','preserve','revise'])
    assert.equal(await js("!!document.querySelector('[name=test-goal]:required')"),true)
    assert.equal(await js("!!document.querySelector('#cbGoal,#cbMeasure,#cbReword')"),false)
  }
  await change('#wc-count','1')
  await wait("document.querySelector('.wc-pages strong').textContent==='1 / 1'")
  assert.equal(await js(canGenerate),false,'A count alone cannot select an objective')
  await change('#wc-count','')
  await click('[data-task=height]')
  await wait("!!document.querySelector('[data-task=height][aria-pressed=true]')")
  assert.equal(await js(canGenerate),false,'An objective alone cannot select a batch size')
  await change('#wc-count','1')
  await click('[data-objects="3"]')
  await wait(canGenerate)
  assert.equal(await js("document.querySelector('#wc-heightC').value"),'150')
  assert.equal(await js("document.querySelector('[data-choice=colorC]').value"),'magenta')
  assert.equal(await js("document.querySelector('[data-ball=C]').hidden"),false)
  assert.equal(await js("document.querySelectorAll('[data-bound=heightC]').length"),2)
  await change('#wc-heightC','300')
  await wait(canGenerate)
  assert.equal(await js("document.querySelector('[data-variant] span').textContent"),'Ball C highest')
  await snap('three-balls')
  const marker='[data-choice=markerShape]', terrain='[data-choice=terrain]'
  const value=selector=>js(`document.querySelector('${selector}').value`)
  assert.equal(await value(marker),'sphere')
  if(!live){
    const room=()=>js("document.querySelector('[data-feed=room] canvas').toDataURL()")
    const renders=new Set([await room()])
    for(const [shape,ground] of [['cube','steps'],['cylinder','ridge']]){
      await change(marker,shape)
      await wait(canGenerate)
      const changedShape=await room()
      assert(!renders.has(changedShape),shape+' must change the camera pixels')
      renders.add(changedShape)
      assert.equal(await value('#wc-heightC'),'300')
      assert.equal(await value('[data-choice=shape]'),'cylinder','Pillar shape is independent')
      assert.equal(await js("document.querySelector('[data-variant] span').textContent"),'Marker C highest')
      await click('[data-section=layout]')
      await change(terrain,ground)
      await wait(canGenerate)
      const changedTerrain=await room()
      assert(!renders.has(changedTerrain),ground+' must change the camera pixels')
      renders.add(changedTerrain)
      await click('[data-section=objects]')
      assert.equal(await value(marker),shape)
      await snap(shape+'-'+ground)
      await click('.wc-generate')
      await checkGoals()
      if(shape==='cylinder')assert.equal(await checkedGoal(),'accuracy','Reopened settings retain the selected goal')
      await click(goal('accuracy'))
      if(!await js("!!document.querySelector('[name=test-model]:checked')"))await click('[name=test-model]')
      await wait("!!document.querySelector('#cbConfirm:not(:disabled)')")
      await click('#cbConfirm')
      await wait("document.querySelectorAll('#cbSets img').length===3 && document.querySelector('#cbSets img').naturalWidth>0")
      await click('[data-scene]')
      const detail=await js("JSON.parse(document.querySelector('#cbInner pre').textContent)")
      assert.equal(detail.settings.markerShape,shape)
      assert.equal(detail.settings.goal,'Overall accuracy')
      assert.equal(detail.settings.terrain,ground)
      assert.equal(detail.settings.heightC,300)
      assert(detail.proof.room.terrainPixels>=40)
      assert.equal(await js(`document.querySelector('#cbInner p').textContent.split(' ${shape}').length-1`),3)
      await click('#cbClose')
      await click('#cbAudit')
      await click('#cbReplay')
      await wait("document.querySelector('#cbTrace').innerText.includes('3 byte-identical')")
      await click('#cbClose')
      await click('a[href="#design"]')
      await wait(canGenerate)
      assert.equal(await value(marker),shape)
      assert.equal(await value(terrain),ground)
    }
    await click('[data-objects="2"]')
    await wait(canGenerate)
    assert.equal(await value(marker),'cylinder')
    await click('[data-action=defaults]')
    await wait(canGenerate)
    assert.equal(await value(marker),'sphere')
    console.log('Verified cube/steps and cylinder/ridge camera pixels, scene settings and replay')
  }
  await click('[data-task=width]')
  assert.equal(await js("document.querySelector('[data-objects],#wc-heightC,[data-choice=colorC],[data-choice=markerShape]')"),null)
  await change('#wc-views','3')
  await wait(canGenerate)
  await click('.wc-generate')
  const haiku='[name=test-model][value="claude-haiku-5-5"]'
  const assertBlocked=async reason=>{
    // Allow preview verification to finish before checking the required fields.
    await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
    assert.equal(await js("document.querySelector('#cbConfirm').disabled"),true,reason)
  }
  await checkGoals()
  assert.equal(await checkedGoal(),null)
  assert.equal(await js("document.querySelectorAll('[name=test-model]:checked').length"),0)
  await assertBlocked('No goal or model')
  await click(haiku)
  await assertBlocked('Missing goal')
  await click(haiku)
  await click(goal('complete'))
  await click(goal('revise'))
  assert.equal(await checkedGoal(),'revise')
  await assertBlocked('Missing model')
  await click(haiku)
  await wait("!!document.querySelector('#cbConfirm:not(:disabled)')")
  await snap('settings')
  assert.equal(await js("document.querySelectorAll('#cbInner canvas').length"),3)
  await click('#cbConfirm')
  await wait("document.querySelector('.cb-grid img')?.naturalWidth===1536")
  assert(await js("document.querySelector('#cbContent').innerText.includes('Correct revision')"))
  await snap('batch')
  await click('#cbAudit')
  await click('#cbReplay')
  await wait("document.querySelector('#cbTrace').innerText.includes('3 byte-identical')")
  assert.match(await js("cbInner.innerText"),/7\/7 planted/)
  await snap('audit')
  await click('#cbClose')
  if(!live){
    const picker='[aria-label="Switch batch or report"]'
    const sceneIds=()=>js("Array.from(document.querySelectorAll('[data-scene]'),el=>el.dataset.scene)")
    const initialIds=await sceneIds(), initialSession=await value(picker)
    const sessionCount=()=>js(`document.querySelector('${picker}').options.length`)
    const before=await sessionCount()
    await click('#cbAddTest')
    await wait("!!document.querySelector('[data-decision=height]')")
    await snap('add-test')
    await click('[data-decision=height]')
    await checkGoals()
    assert.equal(await checkedGoal(),null,'New test needs a new objective')
    await assertBlocked('Add test requires a goal')
    assert.equal(await js(`document.querySelector('${haiku}').checked`),true)
    await click(goal('preserve'))
    await wait("!!document.querySelector('#cbConfirm:not(:disabled)')")
    await click('#cbConfirm')
    await wait("document.querySelector('#cbContent').innerText.includes('Lighting consistency') && document.querySelector('.cb-grid img')?.naturalWidth===1536")
    const addedIds=await sceneIds(), addedSession=await value(picker)
    assert.equal(addedIds.length,3)
    assert(addedIds.every(id=>!initialIds.includes(id)))
    assert.equal(await sessionCount(),before+1)
    assert.notEqual(addedSession,initialSession)
    await snap('added-test')
    await change(picker,initialSession)
    await wait("document.querySelector('#cbContent').innerText.includes('Correct revision')")
    assert.deepEqual(await sceneIds(),initialIds)
    await change(picker,addedSession)
    await wait("document.querySelector('#cbContent').innerText.includes('Lighting consistency')")
    assert.deepEqual(await sceneIds(),addedIds)
    await click('#cbAddTest')
    await click('[data-decision=hidden]')
    await checkGoals(true)
    assert.equal(await checkedGoal(),null)
    await click(goal('abstain'))
    assert.equal(await checkedGoal(),'abstain')
    await click('#cbClose')
    assert.deepEqual(await sceneIds(),addedIds)
    console.log('Verified Add test creates a separate height batch and preserves the original width batch')
  }
  if(live){
    await click('#cbEval')
    await wait("document.querySelectorAll('[name=cbModel]').length>=3")
    await snap('evaluate')
    if(process.argv.includes('--paid')){
      assert.equal(await js("document.querySelectorAll('[name=cbModel]:checked').length"),1)
      assert.equal(await js("document.querySelector('[name=cbModel]:checked').value"),'claude-haiku-5-5')
      await click('#cbRun')
      await wait("!!document.querySelector('[data-la-slice]')")
      console.log('Live width run',await js("document.querySelector('.la tbody').innerText"))
      assert.match(await js("document.querySelector('.la tbody').innerText"),/3\/3/)
    }else await click('#cbClose')
    await js("location.hash='benchmark'")
    await wait("document.querySelectorAll('[data-la-select] option').length===4")
    await snap('benchmark')
    assert.equal(await js("!!document.querySelector('#cbReview,[data-insight]')"),false)
    assert.deepEqual(await js("Array.from(document.querySelectorAll('[data-la-gap]'),node=>node.innerText.trim()).sort()"),['+25.0 pp','-33.3 pp','0.0 pp','0.0 pp'])
    await js("document.querySelector('[data-la-triplets]').scrollIntoView({block:'start'})")
    await snap('flip-gap')
    await js("Array.from(document.querySelectorAll('[data-la-gap]')).find(node=>node.innerText.includes('+25.0')).click()")
    await wait("document.querySelectorAll('.la-triplets .la-row').length===12")
    await js("Promise.all(Array.from(document.querySelectorAll('.la-triplets img'),img=>{img.loading='eager';return img.decode()})).then(()=>true)")
    assert(await js("Array.from(document.querySelectorAll('.la-triplets .la-row')).every((e,i,rows)=>e.offsetTop===rows[i-i%3].offsetTop)"))
    assert.match(await js("document.querySelector('.la-gallery').innerText"),/Original[\s\S]*Flip[\s\S]*Keep/)
    await snap('flip-triplets')
    await click('[data-la-clear]')
    await click('[data-la-expand]')
    await wait("document.querySelector('[data-la-full]').open")
    await snap('reference-heatmap')
    await click('[data-la-slice]')
    await wait("!document.querySelector('[data-la-full]').open && document.querySelector('.la-photo img')?.naturalWidth>0")
    await snap('reference-tile')

    await click('#cbAudit')
    await click('#cbReplay')
    await wait("document.querySelector('#cbTrace').innerText.includes('18/18 labels')")
    await snap('verify')
    await click('#cbClose')
    await change('[data-la-hx]','variant')
    await change('[data-la-hy]','task')
    await change('[data-la-display]','counts')
    assert.equal(await js("document.querySelectorAll('[data-la-slice]').length"),9)
    assert(await js("Array.from(document.querySelectorAll('[data-la-slice]')).every(b=>getComputedStyle(b).borderRadius==='0px' && b.offsetWidth>=40 && b.offsetHeight>=30)"))
    await js("document.querySelector('[data-la-hx]').scrollIntoView({block:'center'})")
    await snap('heatmap')
    await click('[data-la-slice]')
    await wait("document.querySelector('.la-photo img')?.naturalWidth>0")
    await snap('evidence')
    await click('.la-photo')
    await wait("document.querySelector('#cbModal img')?.naturalWidth===1024")
    await snap('inspect')
    await click('#cbClose')
    await change('[data-la-x]','marginMm')
    await change('[data-la-y]','confidence')
    await change('[data-la-curve]','pr')
    await change('[data-la-cutoff]',85)
    await js("document.querySelector('[data-la-plot]').scrollIntoView()")
    await snap('graphs')
    await click('[data-la-point]')
    assert.equal(await js("!!document.querySelector('#cbReview,#cbAsk')"),false)
    for(const width of [390,768,1150]){
      await call('Emulation.setDeviceMetricsOverride',{width,height:850,mobile:false,deviceScaleFactor:1})
      await js('window.scrollTo(0,0)')
      await snap('charts-'+width)
      assert(await js('document.documentElement.scrollWidth<=innerWidth+1'),'Overflow at '+width)
    }
    for(const [slug,n] of [['sonnet','4/6'],['haiku','6/9'],['gemini','12/12']]){
      await change('#cbStudyPicker',slug)
      await wait("!!document.querySelector('.la tbody')?.innerText.includes('"+n+"')")
      await wait("!!document.querySelector('.la-preview img')?.naturalWidth")
    }
    await click('#cbExtend')
    await wait("document.querySelector('#cbChallengePics canvas')")
    await snap('extend')
    await click('#cbExtendNow')
    await wait("document.querySelectorAll('#cbSets img').length===12")
    assert(await js("document.querySelector('[aria-label=\"Switch batch or report\"]').options.length===2"))
    console.log('Verified three separate follow-ups and a fresh 12-scene extension')
  }
  console.log('Camera browser checks passed',live?'live':'local')
  assert.deepEqual(errors,[])
}finally{clearTimeout(stop);socket?.close();chrome.kill()}
