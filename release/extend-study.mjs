// --capture renders locally. Only --run sends requests, one per unanswered image.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {setTimeout as sleep} from 'node:timers/promises'
import {evaluate, models, replay} from './camera-core.mjs'
import {harderPlans} from './camera-harder.mjs'
import {checkBatch} from './camera-check.mjs'
import {auditPair} from './camera-pixels.mjs'

const source = new URL('../site/study-v2/', import.meta.url)
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const rows = file => fs.readFileSync(file,'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse)
const picture = id => 'public/' + id + '.png'
const byId = (a,b) => a.id.localeCompare(b.id)
const manifest = scenes => scenes.map(({id,question,choices})=>({id,question,choices})).sort(byId)

export function studies() {
  const scenes = json(new URL('references.json',source))
  const runs = replay(scenes,rows(new URL('responses.jsonl',source)))
  return [
    ['haiku','claude-haiku-5-5',3],
    ['sonnet','claude-sonnet-4-6',2],
    ['gemini','gemini-3-flash-preview',4]
  ].map(([slug,model,count])=>{
    const plans = harderPlans(scenes,runs.find(r=>r.id===model))
    assert.equal(plans.length,count,'Unexpected selection for '+model)
    const dir = new URL('../site/extensions/'+slug+'/', import.meta.url)
    return {name:models[model]+' · Camera follow-up',model,plans,file:path=>new URL(path,dir)}
  })
}

function validate({plans},scenes) {
  assert.equal(scenes.length,plans.length*3)
  const audit = checkBatch(scenes)
  assert.deepEqual(audit.errors,[])
  assert.equal(audit.duplicates,0)
  for (const s of scenes) {
    const plan = plans[s.group-1]
    assert.match(s.id,/^[a-f0-9-]{36}$/)
    assert.equal(s.task,plan.task)
    assert.equal(s.sourceTier,plan.sourceTier)
    assert.equal(s.tier,plan.settings.tier)
    for (const [key,value] of Object.entries(plan.settings)) assert.deepEqual(s.settings[key],value,key)
    assert.deepEqual(s.choices,['A','B','SAME_WITHIN_25_MM','CANNOT_DETERMINE'])
    const png = Buffer.from(s.camera.split(',')[1],'base64')
    const pixel = auditPair(s,s,png)
    assert.equal(pixel.derived,s.answer,'Image disagrees with reference for '+s.id+' at '+pixel.signedMm+' mm')
    assert.equal(pixel.sha256,s.sha256)
  }
  return audit.counts
}

export function loadStudy(study) {
  const {file,model} = study
  const scenes = json(file('references.json'))
  assert.deepEqual(json(file('public/manifest.json')),manifest(scenes))
  for (const s of scenes) {
    assert.match(s.id,/^[a-f0-9-]{36}$/)
    s.camera = 'data:image/png;base64,'+fs.readFileSync(file(picture(s.id))).toString('base64')
  }
  const referenceCounts = validate(study,scenes)
  const log = file('responses.jsonl')
  const records = fs.existsSync(log) ? rows(log) : []
  for (const r of records) {
    assert(r.model===model && r.served===model && r.shift===0 && !r.direct && typeof r.raw==='string')
  }
  const [run] = replay(scenes,records) // Reject duplicate or foreign responses before resuming.
  return {scenes,referenceCounts,records,run,log}
}

async function render(js,sets) {
  const ids = new Set(json(new URL('references.json',source)).map(s=>s.id))
  const batches = []
  for (const study of sets) {
    const scenes = []
    for (const [i,{settings,sourceTier,description}] of study.plans.entries()) {
      const group = await js('window.captureSettings('+JSON.stringify(settings)+','+(i+1)+')')
      assert.equal(group.length,3)
      for (const s of group) {
        assert(!ids.has(s.id),'Reused ID')
        ids.add(s.id)
        const png = Buffer.from(s.camera.split(',')[1],'base64')
        const {sha256} = auditPair(s,s,png)
        scenes.push({...s,sourceTier,description,sha256})
      }
    }
    validate(study,scenes)
    batches.push({study,scenes})
  }
  // Save only after every batch passes both geometry and PNG checks.
  for (const {study:{name,file},scenes} of batches) {
    fs.mkdirSync(file('public/'),{recursive:true})
    const write = (path,data)=>fs.writeFileSync(file(path),data,{flag:'wx'})
    for (const s of scenes) {
      write(picture(s.id),Buffer.from(s.camera.split(',')[1],'base64'))
      delete s.camera
    }
    write('public/manifest.json',JSON.stringify(manifest(scenes),null,2)+'\n')
    write('references.json',JSON.stringify(scenes,null,2)+'\n')
    console.log(name,scenes.length,'verified images')
  }
}

async function capture(sets) {
  for (const {file} of sets) assert(!fs.existsSync(file('references.json')) && !fs.existsSync(file('responses.jsonl')), 'Refusing to overwrite saved study')
  const browser = [process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/chromium',
    '/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
    .find(path=>path && fs.existsSync(path))
  assert(browser,'Set CHROME_PATH to an installed Chromium browser')
  const tmp = new URL('../tmp/',import.meta.url)
  fs.mkdirSync(tmp,{recursive:true})
  const profile = fs.mkdtempSync(fileURLToPath(new URL('extension-profile-',tmp)))
  const chrome = spawn(browser,['--headless','--remote-debugging-port=0','--no-first-run',
    '--no-default-browser-check','--disable-background-networking','--disable-sync','--disable-gpu',
    '--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']})
  const stop = setTimeout(()=>{ chrome.kill(); process.exit(2) },120000)
  let socket
  try {
    const port = await new Promise((resolve,reject)=>{
      let log = ''
      chrome.once('error',reject)
      chrome.once('exit',code=>reject(Error('Browser startup failed '+code+' '+log)))
      chrome.stderr.on('data',d=>{
        log+=String(d)
        const port=log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]
        if (port) resolve(port)
      })
    })
    const tabs = await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()
    socket = new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl)
    await once(socket,'open')
    let id = 0
    async function call(method,params) {
      socket.send(JSON.stringify({id:++id,method,params}))
      while (true) {
        const [event] = await once(socket,'message')
        const msg = JSON.parse(event.data)
        if (msg.id!==id) continue
        if (msg.error) throw Error(msg.error.message)
        return msg.result
      }
    }
    async function js(expression) {
      const r = await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
      if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
      return r.result.value
    }
    await call('Page.navigate',{url:new URL('../site/camera.html',import.meta.url).href})
    for (let i=0; i<200; i++) {
      if (await js('!!window.captureSettings')) return await render(js,sets)
      await sleep(100)
    }
    throw Error('Rebuild camera.html with captureSettings enabled')
  } finally { clearTimeout(stop); socket?.close(); chrome.kill() }
}

async function run(sets) {
  const batches = sets.map(study=>({...study,...loadStudy(study)}))
  const ids = batches.flatMap(b=>b.scenes.map(s=>s.id))
  assert.equal(new Set(ids).size,27)
  await Promise.all(batches.map(async ({scenes,model,run,log})=>{
    for (const s of scenes.sort(byId)) {
      if (run?.answers[s.id]) continue
      try {
        const r = await evaluate(s,model,'https://physiologic-3d.vercel.app',0)
        assert.equal(r.served,model)
        fs.appendFileSync(log,JSON.stringify(r)+'\n')
        console.log(model,r.id,r.latency_ms)
      } catch (e) {
        console.error(model,s.id,e.message)
        process.exitCode = 1
        break
      }
    }
  }))
}

if (import.meta.main) {
  const [, ,mode,...extra] = process.argv
  assert(!extra.length && ['--capture','--run'].includes(mode),'Use --capture or --run')
  if (mode==='--capture') await capture(studies())
  else await run(studies())
}
