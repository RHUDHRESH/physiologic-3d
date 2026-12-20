import { generate, preset, validate } from './engine.mjs'
import { latestRun, saveBlob } from './delivery.mjs'

const labels = ['A','B','neither']
const policies = ['fixed','random','informed']
const alternates = [2,3,4]
const names = ['warehouse','assembly','inspection','sorting']

function random(seed) {
  let value = seed >>> 0
  return n => {
    value = (Math.imul(1664525, value) + 1013904223) >>> 0
    return Math.floor((value / 4294967296) * n)
  }
}

// Public geometry only. Cameras sit in the free cells nearest the four corners.
export function sceneFor(world, seed) {
  const errors = validate(world)
  if (errors.length) throw new RangeError(errors.join(' '))
  const { width, height, walls } = world
  const floor = []
  const occupied = new Set(walls.map(String))
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    if (!occupied.has(x+','+y)) floor.push([x,y])
  }
  if (floor.length < 6) throw new RangeError('The camera task needs six free cells. Choose another floor plan.')
  const cameras = [[0,0],[width-1,0],[width-1,height-1],[0,height-1]].map(([u,v]) => {
    const cost = ([x,y]) => (x-u)**2 + (y-v)**2
    const p = floor.reduce((a,b) => cost(a) <= cost(b) ? a : b)
    return floor.splice(floor.indexOf(p),1)[0]
  })
  const draw = random(seed)
  const bays = [0,1].map(() => floor.splice(draw(floor.length),1)[0])
  return { width, height, walls, cameras, bays }
}

// Ray from a cell centre. Return the distance parameter at the first closed wall.
function hit(scene, camera, dx, dy) {
  const [x,y] = scene.cameras[camera-1]
  let nearest = Infinity
  for (const [u,v] of scene.walls) {
    const left = u-x-0.5, top = v-y-0.5
    if ((!dx && u !== x) || (!dy && v !== y)) continue
    const enter = Math.max(0, dx ? (dx>0 ? left : left+1)/dx : -Infinity,
      dy ? (dy>0 ? top : top+1)/dy : -Infinity)
    const leave = Math.min(dx ? (dx>0 ? left+1 : left)/dx : Infinity,
      dy ? (dy>0 ? top+1 : top)/dy : Infinity)
    if (enter <= leave) nearest = Math.min(nearest, enter)
  }
  return nearest
}

function visible(scene, camera, [x,y]) {
  const [a,b] = scene.cameras[camera-1]
  return hit(scene, camera, x-a, y-b) > 1
}

export function observe(scene, camera, truth) {
  if (![1,...alternates].includes(camera) || !labels.includes(truth)) throw new RangeError('Invalid camera or tag')
  return { camera, bays: scene.bays.map((p,i) =>
    visible(scene, camera, p) ? (truth === labels[i] ? 'tag' : 'empty') : 'hidden') }
}

// Only public geometry and the first observation reach the selection policy.
export function requestCamera(scene, first, policy, seed) {
  if (!policies.includes(policy)) throw new RangeError('Unknown camera policy')
  if (answer([first]) !== 'abstain') return null
  if (policy === 'fixed') return { camera: 2 }
  if (policy === 'random') return { camera: alternates[random(seed)(3)] }
  const gains = alternates.map(c => scene.bays.filter((p,i) =>
    first.bays[i] === 'hidden' && visible(scene,c,p)).length)
  const best = Math.max(...gains)
  return { camera: alternates[gains.indexOf(best)], gains, tied: gains.filter(g => g === best).length > 1 }
}

export function answer(views) {
  for (const view of views) {
    const index = view.bays.indexOf('tag')
    if (index !== -1) return labels[index]
  }
  if ([0,1].every(i => views.some(v => v.bays[i] === 'empty'))) return 'neither'
  return 'abstain'
}

// Independent check by enumerating all three possible hidden states under the
// observed cameras. More than one compatible state requires abstention.
function score(row, scene, views, truth) {
  const response = answer(views)
  const compatible = labels.filter(l => views.every(v => {
    const other = observe(scene, v.camera, l)
    return v.bays.every((b,i) => b === other.bays[i])
  }))
  row.cases++
  if (response === truth) row.correct++
  else if (response === 'abstain') row.abstained++
  else row.wrong++
  if (compatible.length > 1) row.ambiguous++
  if ((compatible.length > 1) === (response === 'abstain')) row.abstentionAgreements++
}

export function benchmark(seed = 714203) {
  const summary = ['initial', ...policies].map(policy => ({
    policy, cases:0, correct:0, abstained:0, wrong:0, ambiguous:0,
    abstentionAgreements:0, requests:0, tied:0
  }))
  const layouts = []
  const draw = random(seed)
  for (const family of names) {
    const rows = generate(preset(family), { mode:'multi', seed:seed+'-'+family, count:49 }).rows.slice(1)
    if (rows.length !== 48) throw new Error('Insufficient camera layouts')
    for (const { id, world } of rows) {
      const scene = sceneFor(world, draw(2**32))
      const cameraSeed = draw(2**32)
      const cases = labels.map(truth => {
        const first = observe(scene,1,truth)
        score(summary[0],scene,[first],truth)
        const results = policies.map((policy,i) => {
          const row = summary[i+1]
          const request = requestCamera(scene,first,policy,cameraSeed)
          const views = [first]
          if (request) {
            row.requests++
            if (request.tied) row.tied++
            views.push(observe(scene,request.camera,truth))
          }
          score(row,scene,views,truth)
          return { policy, request, after:answer(views) }
        })
        return { truth, before:answer([first]), results }
      })
      layouts.push({family,id,scene,cameraSeed,cases})
    }
  }
  return { seed, worlds:layouts.length, cases:summary[0].cases, summary, layouts }
}

// Rendering accepts the observation, never the hidden label.
export function renderView(scene, view) {
  const { width, height, cameras, bays, walls } = scene
  const [a,b] = cameras[view.camera-1]
  const cells = [], lines = [], markers = []
  const occupied = new Set(walls.map(String))
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    const paint = occupied.has(x+','+y) ? '#213943' :
      visible(scene,view.camera,[x,y]) ? '#d4efe2' : 'url(#stripe)'
    cells.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="${paint}" stroke="#fff" stroke-width=".025"/>`)
  }
  const marker = ([x,y], text, fill, color, round) => {
    markers.push(`<g transform="translate(${x+.5} ${y+.5})">
      <rect x="-.41" y="-.41" width=".82" height=".82" rx="${round ? .41 : .12}" fill="${fill}" stroke="#102934" stroke-width=".04"/>
      <text y=".17" text-anchor="middle" font-family="Arial" font-weight="700" font-size=".48" fill="${color}">${text}</text></g>`)
  }
  cameras.forEach((p,i) => marker(p, i+1, i+1===view.camera ? '#087563' : '#fff', i+1===view.camera ? '#fff' : '#102934', true))
  bays.forEach(([x,y],i) => {
    const dx=x-a, dy=y-b, t=Math.min(1,hit(scene,view.camera,dx,dy))
    lines.push(`<path d="M${a+.5} ${b+.5}l${dx*t} ${dy*t}" stroke="${t<1 ? '#ad4f16' : '#087563'}" stroke-width=".07" stroke-dasharray=".17 .09"/>`)
    marker([x,y],labels[i], view.bays[i]==='tag' ? '#d36e30' : view.bays[i]==='empty' ? '#fff' : '#cbd6da','#102934',false)
  })
  const map = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Camera ${view.camera} visibility. A ${view.bays[0]}, B ${view.bays[1]}">
    <defs><pattern id="stripe" width=".22" height=".22" patternUnits="userSpaceOnUse">
    <rect width=".22" height=".22" fill="#f3f5f5"/><path d="M0 .22L.22 0" stroke="#ced8d9" stroke-width=".035"/></pattern></defs>
    ${cells.join('')}${lines.join('')}${markers.join('')}</svg>`

  // Cylindrical range panorama. Wall height scales inversely with range.
  const strip = []
  for (let x=0; x<600; x++) {
    const angle = (x/600 - .125) * 2*Math.PI
    const dx = Math.sin(angle), dy = -Math.cos(angle)
    const boundary = Math.min(dx ? ((dx>0 ? width : 0)-a-.5)/dx : Infinity,
      dy ? ((dy>0 ? height : 0)-b-.5)/dy : Infinity)
    const wall = hit(scene,view.camera,dx,dy)
    const d = Math.min(boundary,wall)
    const h = Math.min(44, 39/d)
    strip.push(`<rect x="${x}" y="${48-h}" width="1.1" height="${2*h}" fill="${wall<boundary ? '#304e5c' : '#92acb1'}"/>`)
  }
  bays.forEach(([x,y],i) => {
    if (view.bays[i] === 'hidden') return
    const angle = Math.atan2(x-a,b-y)
    const px = (600*(angle/(2*Math.PI)+1.125))%600
    const py = 48+Math.min(44,39/Math.hypot(x-a,y-b))
    const tx = Math.min(586,Math.max(14,px)), ty = 16+21*i
    strip.push(`<path d="M${tx} ${ty}L${px} ${py}" stroke="#102934" stroke-width="1.5"/>
      <circle cx="${px}" cy="${py}" r="4" fill="#102934"/>
      <circle cx="${tx}" cy="${ty}" r="10" fill="${view.bays[i]==='tag' ? '#d36e30' : '#fff'}" stroke="#102934"/>
      <text x="${tx}" y="${ty+5}" font-weight="bold">${labels[i]}</text>`)
  })
  const scan = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 116" role="img" aria-label="360 degree wall range panorama from camera ${view.camera}" font-family="Arial" font-size="14" fill="#102934" text-anchor="middle">
    <rect width="600" height="48" fill="#edf4f7"/><rect y="48" width="600" height="48" fill="#d4efe2"/>
    ${strip.join('')}${['North','East','South','West'].map((word,i)=>`<text x="${75+150*i}" y="112">${word}</text>`).join('')}</svg>`
  return { map, scan }
}

async function connect() {
  const el = id => document.getElementById(id)
  const [saved,report] = await Promise.all([latestRun(),fetch('./evidence/perception.json').then(r=>r.json())])
  if (saved?.world && !validate(saved.world).length && saved.world.width*saved.world.height-saved.world.walls.length>=6) {
    el('floor').add(new Option('Latest Studio order','latest',true,true))
  }
  let scene, truth, seed=67, views, choice, cameraSeed
  function show(index) {
    const view = views[index]
    const {map,scan} = renderView(scene,view)
    el('map').innerHTML = map
    el('scan').innerHTML = scan
    el('title').textContent = 'Camera '+view.camera
    el('original').setAttribute('aria-pressed',String(index===0))
    el('second').setAttribute('aria-pressed',String(index===1))
  }
  function update() {
    const first = views[0]
    const policy = el('policy').value
    const requested = views.length>1
    const decided = answer([first])!=='abstain'
    choice = decided ? null : policies.includes(policy) ? requestCamera(scene,first,policy,cameraSeed) : {camera:Number(policy)}
    el('observation').innerHTML = views.map(v =>
      `<div class="row"><b>Cam ${v.camera}</b><span>A · ${v.bays[0]}</span><span>B · ${v.bays[1]}</span></div>`).join('')
    const verdict = a => a==='abstain' ? 'Abstain' : a==='neither' ? 'Neither bay' : 'Bay '+a
    el('decision').textContent = 'First view · '+verdict(answer([first]))+(requested ? '  →  Both views · '+verdict(answer(views)) : '')
    el('choice').textContent = !choice ? 'The first view resolves this case. Try another case to request a view.' :
      choice.gains ? 'New bays in cameras 2, 3 and 4 respectively — '+choice.gains.join(', ')+'. '+(choice.tied ? 'Ties favor the lower camera number. ' : '')+'Selected camera '+choice.camera+'.' :
      'Selected camera '+choice.camera+'.'
    el('request').textContent = requested ? 'View acquired' : choice ? 'Request camera '+choice.camera : 'No view needed'
    el('request').disabled = requested || !choice
    el('second').disabled = !requested
    el('policy').disabled = requested
    show(views.length-1)
  }
  function reset() {
    views = [observe(scene,1,truth)]
    update()
  }
  function start() {
    const floor = el('floor').value
    scene = sceneFor(floor==='latest' ? saved.world : preset(floor), seed)
    truth = labels[random(seed*2741)(3)]
    cameraSeed = seed*7129
    el('case').textContent = 'Live case '+seed+' / '+scene.width+' × '+scene.height+' cells'
    reset()
  }
  el('floor').onchange = () => { seed=67; start() }
  el('policy').onchange = update
  el('next').onclick = () => { seed++; start() }
  el('reset').onclick = reset
  el('request').onclick = () => {
    views.push(observe(scene,choice.camera,truth))
    update()
  }
  el('original').onclick = () => show(0)
  el('second').onclick = () => show(1)
  el('save').onclick = () => saveBlob('camera-observations.json',JSON.stringify({
    scene, views, request: views.length===1 ? null : choice, prediction:answer(views)
  },null,2),'application/json')
  el('download').onclick = () => saveBlob('perception.json',JSON.stringify(report)+'\n','application/json')
  el('uncertain').onclick = () => {
    const row = report.layouts.find(l=>l.cases.some(c=>c.results[2].after==='abstain'))
    scene = row.scene
    truth = row.cases.find(c=>c.results[2].after==='abstain').truth
    cameraSeed = row.cameraSeed
    el('floor').value=row.family
    el('policy').value='informed'
    el('case').textContent = 'Benchmark / '+row.family+' / '+row.id
    reset()
    el('request').click()
    el('title').scrollIntoView({block:'center'})
  }
  function results({summary,cases}) {
    const titles = ['First view','Fixed camera','Seeded random','Most revealed']
    el('bars').innerHTML = summary.map((r,i) => {
      const pct = (100*r.correct/cases).toFixed(1)
      return `<div class="bar ${i===0?'warn':''}"><span>${titles[i]}</span><span class="railbar"><i style="width:${pct}%"></i></span><b>${r.correct}/${cases} · ${pct}%</b></div>`
    }).join('')
    const r = summary[3]
    el('stats').textContent = r.abstentionAgreements+'/'+cases+' informed abstention decisions matched the ambiguity check.'
    el('interpret').textContent = `Each selector requested ${r.requests} views. The informed rule encountered ${r.tied} ties and abstained on ${r.abstained} unresolved trials. It gave ${r.wrong} wrong answers.`
  }
  el('rerun').onclick = () => {
    const fresh = benchmark(report.seed)
    results(fresh)
    el('stats').textContent += JSON.stringify(fresh)===JSON.stringify(report) ? ' Local rerun matched all saved trials.' : ' Local rerun differs from the saved trials.'
  }
  results(report)
  start()
}

if (typeof document !== 'undefined') connect().catch(err => { document.getElementById('decision').textContent = err.message })
