import { families, preset, validate, path, tasks, counterfactual, generate } from './engine.mjs'
import { downloadPackage, latestRun, rememberRun, saveBlob } from './delivery.mjs'

const $ = id => document.getElementById(id)
const set = (id, value) => { $(id).textContent = value }
const status = (id, value = '', warn = false) => {
  set(id, value)
  $(id).classList.toggle('warn', warn)
}
const icons = {
  sliders:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',
  grid:'M3 3h18v18H3zM3 12h18M12 3v18',
  box:'m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10',
  file:'M5 2h9l5 5v15H5zM14 2v6h5M9 13h6m-6 4h4',
  question:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9a3 3 0 1 1 4 3q-1 .4-1 2m0 3h.1',
  motion:'M2 12h5l3-9 4 18 3-9h5',
  play:'M6 3l14 9-14 9z',
  replay:'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  pen:'M4 15 17 2l5 5L9 20l-6 1zM14 5l5 5',
  erase:'m3 14 11-11 7 7-10 10H9zM8 9l7 7m-4 4h10',
  start:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  goal:'M5 21V3l14 5-14 5',
  undo:'M4 5v7h7M4 12q4-5 10-5 7 0 7 11',
  redo:'M20 5v7h-7m7 0q-4-5-10-5-7 0-7 11',
  down:'M12 2v13m-5-5 5 5 5-5M3 15v6h18v-6',
  up:'M12 15V2m-5 5 5-5 5 5M3 15v6h18v-6',
  arrow:'M3 12h17m-7-7 7 7-7 7',
  flip:'M3 7h17m-5-5 5 5-5 5M21 17H4m5-5-5 5 5 5',
  chart:'M3 3v18h18M8 16v-5m5 5V5m5 11V8'
}
for (const el of document.querySelectorAll('[data-icon]')) {
  el.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[el.dataset.icon]}"/></svg>`
}
for (const id of ['previewFamily','family']) {
  for (const [key,label] of Object.entries(families)) $(id).add(new Option(label,key))
}
const board = $('board')
let world = preset(), name = 'warehouse', tool = 'wall', isometric = false
let run = null, motion = null, frame, request = 0, highlight = null
const past = [], future = []
let cursor = [0,0]
const eq = (a,b) => a[0] === b[0] && a[1] === b[1]
const meter = value => Number(value.toFixed(3))
const format = n => n.toLocaleString('en-US')
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// One SVG unit equals one cell. Pointer coordinates use the inverse of this same transform.
function draw(svg, w, {iso = false, route = [], pivot, compact = false} = {}) {
  const {width:cols,height:rows,robot,walls} = w
  const scale = Math.max(cols,rows)
  const pad = compact ? .12 : Math.max(.85,scale*.055)
  const projection = iso ? 'matrix(.866 .5 -.866 .5 0 0)' : 'matrix(1 0 0 1 0 0)'
  const bounds = iso ? [-rows*.866,0,(rows+cols)*.866,(cols+rows)*.5] : [0,0,cols,rows]
  svg.setAttribute('viewBox', [bounds[0]-pad,bounds[1]-pad,bounds[2]+2*pad,bounds[3]+2*pad].join(' '))
  const content = [`<g class="plane" transform="${projection}" font-family="var(--mono)" text-anchor="middle">
    <rect width="${cols}" height="${rows}" y=".1" fill="#c1cfc8"/>
    <rect width="${cols}" height="${rows}" fill="#fff" stroke="#819a99" stroke-width=".04"/>`]
  const step = Math.max(1,Math.ceil(scale/20))
  const labelSize = Math.max(.32,scale/44)*(iso ? 1.17 : 1)
  for (let axis=0;axis<2;axis++) {
    for (let i=0;i<(axis?rows:cols);i++) {
      if (i) content.push(`<path d="${axis?`M0 ${i}h${cols}`:`M${i} 0v${rows}`}" stroke="#cbd7d3" stroke-width=".022"/>`)
      if (!compact && i%step === 0) {
        const x = axis ? -pad*.52 : i+.5, y = axis ? i+.5 : -pad*.52
        const orient = iso ? 'matrix(.57735 -.57735 1 1 0 0)' : ''
        content.push(`<text transform="translate(${x} ${y}) ${orient}" font-size="${labelSize}" y="${labelSize*.34}" fill="#496368">${i}</text>`)
      }
    }
  }
  if (route.length) {
    const points = route.map(([x,y]) => [x+robot/2,y+robot/2]).join(' ')
    content.push(`<polyline fill="none" stroke="#087563" stroke-linejoin="round" stroke-width=".105" points="${points}"/>`)
    for (const [x,y] of route.slice(1,-1)) content.push(`<circle cx="${x+robot/2}" cy="${y+robot/2}" r=".092" fill="white" stroke="#087563" stroke-width=".05"/>`)
  }
  for (const [x,y] of [...walls].sort(([x,y],[a,b])=>x+y-a-b)) {
    content.push(`<g data-wall="${x},${y}" transform="translate(${x} ${y})">`)
    if (iso) content.push('<path fill="#102934" d="M0 1h1l-.4-.4h-1z"/><path fill="#263f4a" d="M1 0v1L.6 .6v-1z"/>')
    else content.push('<rect x=".02" y=".07" width=".96" height=".91" rx=".05" fill="#102934"/>')
    content.push(`<rect x=".02" y=".02" width=".96" height=".89" rx=".045" fill="${iso?'#60757a':'#354e58'}" ${iso?'transform="translate(-.4 -.4) scale(1 1.075)"':''}/>
      <path d="M.16 .18h.68" stroke="#ffffff" opacity=".18" stroke-width=".04" ${iso?'transform="translate(-.4 -.4)"':''}/></g>`)
  }
  for (const [pos,letter,color] of [[w.start,'S','#087563'],[w.goal,'G','#be581e']]) {
    const [x,y] = pos
    content.push(`<g transform="translate(${x} ${y})">
      <rect x=".04" y=".04" width="${robot-.08}" height="${robot-.08}" rx=".15" fill="${color}" fill-opacity=".14" stroke="${color}" stroke-width=".055"/>
      <circle cx=".5" cy=".5" r=".36" fill="${color}"/>
      <text x=".5" y=".65" font-size=".46" font-weight="bold" fill="#fff">${letter}</text></g>`)
  }
  if (pivot) content.push(`<rect x="${pivot[0]}" y="${pivot[1]}" width="1" height="1" fill="none" stroke="#d36e30" stroke-width=".11"/>`)
  if (svg === board) content.push(`<rect id="pointer" visibility="hidden" width="1" height="1" fill="#087563" fill-opacity=".2" stroke="#087563" stroke-width=".05"/>
    <path id="trail" fill="none" stroke="#d36e30" stroke-width=".11" stroke-linejoin="round"/>
    <g id="vehicle" visibility="hidden"><rect x=".05" y=".05" width="${robot-.1}" height="${robot-.1}" rx=".15" fill="#102934" stroke="white" stroke-width=".06"/>
    <circle cx="${robot/2}" cy="${robot/2}" r=".17" fill="#68d6ae"/></g>`)
  svg.innerHTML = content.join('') + '</g>'
}

function renderPlan() {
  const route = path(world)
  draw(board,world,{iso:isometric,route,pivot:highlight})
  set('dimensions',`${meter(world.width*world.cell)} × ${meter(world.height*world.cell)} m`)
  set('walls',world.walls.length)
  set('distance',route.length ? meter((route.length-1)*world.cell)+' m' : 'Blocked')
  cursor = [Math.min(cursor[0],world.width-1),Math.min(cursor[1],world.height-1)]
  if (motion) paintMotion(motion.result.trace.length-1)
}
function renderTask() {
  const task = tasks(world).find(t=>t.family===$('previewFamily').value)
  set('question',task.question)
  set('verified',task.verified?'✓ Verified answer':'Check failed')
  $('answer').parentNode.classList.toggle('warn',!task.verified)
  set('answer',task.answer)
}
function clearMotion() {
  request++
  cancelAnimationFrame(frame)
  motion = null
  $('simulate').disabled = $('policy').disabled = $('speed').disabled = false
  $('replay').disabled = true
  status('motionResult','MuJoCo simulates the robot and checks for contact with walls.')
}
function refresh() {
  clearMotion()
  highlight = null
  set('change','')
  status('worldNote')
  $('preset').value = name
  for (const key of ['width','height','cell','robot']) $(key).value = world[key]
  $('palletW').value = world.pallet[0]
  $('palletH').value = world.pallet[1]
  $('undo').disabled = !past.length
  $('redo').disabled = !future.length
  renderPlan()
  renderTask()
}
function commit(next, nextName='custom', remember=true) {
  const errors = validate(next)
  if (errors.length) {
    refresh()
    status('worldNote',errors.join(' '),true)
    return false
  }
  if (remember) {
    past.push({world,name})
    if (past.length>100) past.shift()
  }
  future.length = 0
  world = next
  name = nextName
  refresh()
  return true
}
function restore(from,to) {
  if (!from.length) return
  to.push({world,name})
  const state = from.pop()
  world = state.world
  name = state.name
  refresh()
}
$('undo').onclick = () => restore(past,future)
$('redo').onclick = () => restore(future,past)
$('preset').onchange = e => commit(preset(e.target.value),e.target.value)
for (const id of ['width','height','cell','robot','palletW','palletH']) {
  $(id).onchange = e => {
    const n = e.target.valueAsNumber
    const next = {...world}
    if (id==='palletW') next.pallet = [n,world.pallet[1]]
    else if (id==='palletH') next.pallet = [world.pallet[0],n]
    else next[id] = n
    if (['width','height','robot'].includes(id)) {
      for (const key of ['start','goal']) {
        const [x,y] = next[key]
        next[key] = [Math.min(x,next.width-next.robot),Math.min(y,next.height-next.robot)]
      }
      next.walls = world.walls.filter(([x,y])=>x<next.width && y<next.height)
    }
    const clipped = world.walls.length-next.walls.length
    if (commit(next) && clipped) status('worldNote',`Removed ${clipped} wall cells outside the grid. Use Undo to restore them.`)
  }
}
$('save').onclick = () => saveBlob('world.json',JSON.stringify(world,null,2)+'\n','application/json')
$('importWorld').onclick = () => $('file').click()
$('file').onchange = async e => {
  const file = e.target.files[0]
  if (!file) return
  try {
    if (file.size>1e6) throw Error('Choose a world JSON file smaller than 1 MB.')
    const {width,height,cell,robot,pallet,start,goal,walls} = JSON.parse(await file.text())
    if (commit({width,height,cell,robot,pallet,start,goal,walls})) status('worldNote','World imported.')
  } catch (err) {
    status('worldNote',err instanceof SyntaxError ? 'Invalid JSON. Import a saved world file.' : err.message,true)
  }
  e.target.value=''
}

const help = {wall:'Click or drag to draw walls.',erase:'Click or drag to erase walls.',start:'Select the start cell.',goal:'Select the goal cell.'}
function selectTool(key) {
  tool = key
  for (const el of document.querySelectorAll('[data-tool]')) el.setAttribute('aria-pressed',el.dataset.tool===key)
  set('toolHelp',help[key])
}
for (const el of document.querySelectorAll('[data-tool]')) el.onclick = () => selectTool(el.dataset.tool)
for (const id of ['plan','iso']) $(id).onclick = () => {
  isometric = id==='iso'
  $('plan').setAttribute('aria-pressed',!isometric)
  $('iso').setAttribute('aria-pressed',isometric)
  renderPlan()
}
function point([x,y]) {
  cursor = [x,y]
  $('pointer').setAttribute('transform',`translate(${x} ${y})`)
  $('pointer').setAttribute('visibility','visible')
  set('coords',`X ${x}  Y ${y}`)
}
function hidePoint() {
  $('pointer').setAttribute('visibility','hidden')
  set('coords','')
}
function edit(cell, remember) {
  const exists = world.walls.some(p=>eq(p,cell))
  const next = {...world}
  if (tool==='wall' || tool==='erase') {
    if (exists===(tool==='wall')) return false
    next.walls = exists ? world.walls.filter(p=>!eq(p,cell)) : [...world.walls,cell]
  } else next[tool] = cell
  const errors = validate(next)
  if (errors.length) {
    set('toolHelp',errors[0])
    return false
  }
  selectTool(tool)
  return commit(next,'custom',remember)
}
let drag = null
function handlePointer(e) {
  const pos = new DOMPoint(e.clientX,e.clientY).matrixTransform(board.querySelector('.plane').getScreenCTM().inverse())
  const hit = isometric && tool==='erase' && document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-wall]')
  const cell = hit ? hit.dataset.wall.split(',').map(Number) : [Math.floor(pos.x),Math.floor(pos.y)]
  if (cell[0]<0 || cell[1]<0 || cell[0]>=world.width || cell[1]>=world.height) return hidePoint()
  if (drag && drag.id===e.pointerId) {
    const prev = drag.last || cell
    const dx=cell[0]-prev[0], dy=cell[1]-prev[1], length=Math.max(1,Math.abs(dx),Math.abs(dy))
    for (let i=1;i<=length;i++) {
      const p = [prev[0]+Math.round(dx*i/length),prev[1]+Math.round(dy*i/length)]
      if (edit(p,!drag.changed)) drag.changed = true
    }
    drag.last = cell
    if (tool==='start' || tool==='goal') drag = null
  }
  point(cell)
}
board.onpointerdown = e => {
  if (e.button!==0 || !e.isPrimary) return
  board.setPointerCapture(e.pointerId)
  drag = {id:e.pointerId}
  handlePointer(e)
}
board.onpointermove = handlePointer
board.onlostpointercapture = board.onpointerup = board.onpointercancel = () => { drag = null }
board.onpointerleave = board.onblur = hidePoint
board.onfocus = () => point(cursor)
board.onkeydown = e => {
  const [x,y] = cursor
  const moves = {ArrowRight:[x+1,y],ArrowLeft:[x-1,y],ArrowDown:[x,y+1],ArrowUp:[x,y-1]}
  if (e.key===' ' || e.key==='Enter') edit(cursor,true)
  else if (moves[e.key]) cursor = moves[e.key]
  else return
  e.preventDefault()
  point([Math.max(0,Math.min(world.width-1,cursor[0])),Math.max(0,Math.min(world.height-1,cursor[1]))])
}
$('previewFamily').onchange = () => {
  $('family').value = $('previewFamily').value
  highlight=null
  set('change','')
  renderTask()
  renderPlan()
}
$('flip').onclick = () => {
  const change = counterfactual(world,$('previewFamily').value)
  if (!change) return set('change','No single wall edit changes this answer.')
  const added = change.world.walls.length>world.walls.length
  commit(change.world)
  highlight = change.cell
  renderPlan()
  set('change',`${added?'Added':'Removed'} a wall at (${change.cell.join(', ')}). Answer changed from ${change.before} to ${change.after}. Use Undo to compare.`)
}

function paintMotion(index) {
  if (index<0) return
  const {trace} = motion.result
  const [x,y] = trace[index], center = world.robot/2
  const step = Math.max(1,Math.floor(index/600))
  let points = ''
  for (let i=0;i<index;i+=step) points += (i?'L':'M')+(trace[i][0]+center)+' '+(trace[i][1]+center)
  $('trail').setAttribute('d', points+(points?'L':'M')+(x+center)+' '+(y+center))
  $('vehicle').setAttribute('visibility','visible')
  $('vehicle').setAttribute('transform',`translate(${x} ${y})`)
}
function replay() {
  cancelAnimationFrame(frame)
  const last = motion.result.trace.length-1
  if (reduced() || last<=0) return paintMotion(last)
  const duration = Math.min(4500, motion.result.seconds*1000)
  const start = performance.now()
  function advance() {
    const index = Math.min(last,Math.floor(last*(performance.now()-start)/duration))
    paintMotion(index)
    if (index<last) frame = requestAnimationFrame(advance)
  }
  advance()
}
$('replay').onclick = replay
function motionSummary(result) {
  const {status:outcome,seconds,replayAgrees,peakSpeed,contactCount,trace} = result
  const label = {success:'Reached goal',collision:'Collision',timeout:'Timed out','no-route':'No route'}[outcome]
  const stats = trace.length ? ` · ${seconds.toFixed(2)} s · Peak ${peakSpeed.toFixed(2)} cells/s · ${contactCount} contacts` : ''
  const check = replayAgrees ? 'Independent check agrees.' : 'Independent check disagrees.'
  status('motionResult',label+stats+'. '+check,outcome!=='success'||!replayAgrees)
  $('replay').disabled = !trace.length
}
for (const key of ['speed','policy']) $(key).onchange = () => {
  clearMotion()
  renderPlan()
}
$('simulate').onclick = async () => {
  if (!$('speed').reportValidity()) return
  clearMotion()
  renderPlan()
  const id = request, policy = $('policy').value, speed = $('speed').valueAsNumber
  status('motionResult','Running simulation…')
  $('simulate').disabled = $('policy').disabled = $('speed').disabled = true
  try {
    const {simulate} = await import('./motion.mjs')
    if (request!==id) return
    const result = await simulate(world,{policy,speed})
    if (request!==id) return
    motion = {world,policy,speed,result}
    motionSummary(result)
    replay()
  } catch (err) {
    if (request===id) status('motionResult','Simulation failed. '+err.message,true)
  } finally {
    if (request===id) $('simulate').disabled = $('policy').disabled = $('speed').disabled = false
  }
}

const modes = {
  standard:'Generate one question per world for the selected family.',
  multi:'Ask all seven task families about each world.',
  counterfactual:'Each pair differs by one wall cell that changes the answer.',
  targeted:'Focus on one family and keep worlds where one wall edit changes the answer.',
  variation:'Vary the walls, markers, scale and footprints. Ask all seven task families per world.'
}
const allFamilies = mode => mode==='multi' || mode==='variation'
const units = mode => mode==='counterfactual' ? 'pairs' : 'worlds'
function updateRecipe() {
  const mode = $('mode').value, count = $('count').valueAsNumber
  $('family').parentElement.hidden = allFamilies(mode)
  set('modeHelp',modes[mode])
  set('quantity',mode==='counterfactual'?'Pairs':'Worlds')
  const per = allFamilies(mode)?Object.keys(families).length:mode==='counterfactual'?2:1
  set('estimate',$('count').checkValidity()?`Up to ${format(count*per)} questions. Duplicate layouts are rejected.`:'Enter a whole number from 1 to 1,000.')
}
$('mode').onchange = $('count').oninput = updateRecipe
// Parse a short, explicit grammar. Unknown text must not silently change the order.
function parseOrder(text) {
  const pattern = /^(?:(?:make|generate|create) )?(\d+) (.+?) (worlds?|pairs?)(?:,? (?:with |using )?seed ([\w-]{1,100}))?\.?$/i
  const match = text.trim().replace(/\s+/g,' ').match(pattern)
  if (!match) throw Error('Use a quantity, task family and “worlds” or “pairs”. For example, “25 distance pairs, seed west-1”.')
  const [,count,description,unit,seed] = match
  if (+count<1 || +count>1000) throw Error('Enter a quantity from 1 to 1,000.')
  const pair = /^pair/i.test(unit)
  const words = description.toLowerCase()
  let mode = pair ? 'counterfactual' : 'standard', family = 'route'
  if (!pair && ['multi-task','multi','multitask','variation','varied'].includes(words)) {
    mode = words.startsWith('multi') ? 'multi' : 'variation'
  } else {
    if (!pair && words.startsWith('targeted ')) mode = 'targeted'
    const term = words.replace(pair ? /^counterfactual / : /^(?:standard|targeted) /,'')
    family = Object.keys(families).find(key=>key===term || families[key].toLowerCase()===term)
    if (!family) throw Error('Use a task family from the list, such as “shortest distance” or “line of sight”.')
  }
  return {mode,family,count:+count,seed:seed || $('seed').value.trim() || '42'}
}
function populateRecipe(recipe) {
  for (const key of ['mode','family','seed','count']) $(key).value = recipe[key]
  updateRecipe()
}
let settingsChanged = false
$('recipe').oninput = () => { settingsChanged = true; status('orderResult') }
$('applyOrder').onclick = () => {
  try {
    const recipe = parseOrder($('instruction').value)
    settingsChanged = true
    populateRecipe(recipe)
    const family = allFamilies(recipe.mode)?'All families':families[recipe.family]
    status('orderResult',`${$('mode').selectedOptions[0].text} · ${family} · ${recipe.count} ${units(recipe.mode)} · Seed ${recipe.seed}. Review the settings below, then generate.`)
  } catch (err) { status('orderResult',err.message,true) }
}
$('instruction').onkeydown = e => {
  if (e.key==='Enter') {
    e.preventDefault()
    $('applyOrder').click()
  }
}
function source() {
  draw($('sourceBoard'),world,{compact:true})
  set('sourceName',$('preset').selectedOptions[0].textContent)
  set('sourceInfo',`${world.width} × ${world.height} cells · ${world.cell} m each`+(motion?' · Motion included':''))
  updateRecipe()
}
function showRun() {
  const {rows,rejected,recipe,elapsedMs} = run
  const questions = rows.flatMap(r=>r.tasks)
  const reasons = new Map(), freq = new Map()
  for (const {reason} of rejected) reasons.set(reason,(reasons.get(reason)||0)+1)
  const duplicates = rejected.filter(r=>/duplicate/i.test(r.reason)).length
  for (const t of questions) {
    if (!freq.has(t.family)) freq.set(t.family,new Map())
    const group = freq.get(t.family)
    group.set(t.answer,(group.get(t.answer)||0)+1)
  }
  const empty = !rows.length
  $('emptyRun').hidden = true
  $('stats').hidden = false
  $('inspect').hidden = empty
  const family = allFamilies(recipe.mode) ? 'All families' : families[recipe.family]
  const mode = [...$('mode').options].find(o=>o.value===recipe.mode).text
  set('summary',`${mode} · ${family} · Seed ${recipe.seed} · Requested ${format(recipe.count)} ${units(recipe.mode)}`)
  const elapsed = elapsedMs<1000 ? Math.max(.1,elapsedMs).toFixed(1)+' ms' : (elapsedMs/1000).toFixed(2)+' s'
  const stats = [
    ['Worlds',format(rows.length)],['Questions',format(questions.length)],['Elapsed',elapsed],
    ['Verified',format(questions.filter(t=>t.verified).length)],['Rejected',format(rejected.length)],['Duplicates',format(duplicates)]
  ]
  $('numbers').innerHTML = stats.map(([key,value])=>`<div>${key}<strong>${value}</strong></div>`).join('')
  const warnings = []
  const accepted = rows.length/(recipe.mode==='counterfactual'?2:1)
  if (accepted<recipe.count) warnings.push(`Only ${accepted} of ${recipe.count} ${units(recipe.mode)} passed. Try a larger layout or another family.`)
  $('distribution').replaceChildren()
  if (empty) set('distribution','No accepted tasks.')
  for (const [key,counts] of freq) {
    const count = [...counts.values()].reduce((a,b)=>a+b)
    const sorted = [...counts].sort((a,b)=>b[1]-a[1])
    if (count>1 && sorted[0][1]/count>.9) warnings.push(`${families[key]} has the same answer on more than 90% of tasks.`)
    const item = document.createElement('div')
    item.className = 'freq'
    item.innerHTML = `<span>${families[key]}</span><div class="track"><span style="width:${100*count/questions.length}%"></span></div><strong>${format(count)}</strong><small></small>`
    item.lastChild.textContent = sorted.slice(0,5).map(([answer,n])=>`${answer} × ${format(n)}`).join('  ·  ')+(counts.size>5?`  ·  ${counts.size-5} more answers`:'')
    $('distribution').append(item)
  }
  $('warnings').replaceChildren()
  for (const [reason,n] of reasons) warnings.push(`${n} × ${reason}`)
  if (run.motion && !run.motion.result.replayAgrees) warnings.push('Studio motion failed its independent check.')
  if (!warnings.length) warnings.push('All answers passed independent verification. No duplicate layouts found.')
  for (const text of warnings) {
    const msg = document.createElement('p')
    msg.textContent = text
    if (!text.startsWith('All answers')) msg.className = 'warn'
    $('warnings').append(msg)
  }
  $('data').hidden = empty
  $('emptyData').hidden = !empty
  status('downloadNote')
  if (empty) return
  set('dataInfo',`${format(rows.length)} worlds · ${format(questions.length)} questions · Seed ${recipe.seed}`)
  const options = document.createDocumentFragment()
  rows.forEach((r,i)=>{
    const suffix = r.pairId ? ` · Pair ${Math.floor(i/2)+1}${i%2?'B':'A'}` : ''
    options.append(new Option((i+1)+suffix,i))
  })
  $('worldIndex').replaceChildren(options)
  inspectWorld()
}
function inspectWorld() {
  const row = run.rows[$('worldIndex').value]
  draw($('sampleBoard'),row.world,{pivot:row.cell})
  $('taskIndex').replaceChildren(...row.tasks.map((t,i)=>new Option(families[t.family],i)))
  inspectTask()
}
function inspectTask() {
  const row = run.rows[$('worldIndex').value], task = row.tasks[$('taskIndex').value]
  const {width,height,cell,robot,pallet} = row.world
  set('dataQuestion',task.question)
  set('dataAnswer',task.answer)
  set('dataVerified',task.verified?'✓ Verified answer':'Check failed')
  const pivot = row.cell ? ` ${row.pairId?'Paired worlds differ':'Answer changes'} at (${row.cell.join(', ')}).` : ''
  set('pair',`${width} × ${height} grid · ${cell} m per cell · Robot ${robot} × ${robot} · Pallet ${pallet.join(' × ')}.${pivot}`)
  set('ids',`World  ${row.id}\nTask   ${task.id}`+(row.pairId?'\nPair   '+row.pairId:''))
}
$('worldIndex').onchange = inspectWorld
$('taskIndex').onchange = inspectTask
$('editSample').onclick = () => {
  const row = run.rows[$('worldIndex').value]
  $('previewFamily').value = $('family').value = row.tasks[$('taskIndex').value].family
  commit(row.world)
  location.hash = 'studio'
}
const nextFrame = () => new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)))
$('recipe').onsubmit = async event => {
  event.preventDefault()
  if ($('generate').disabled) return
  const recipe = {
    mode:$('mode').value, family:$('family').value, seed:$('seed').value.trim(), count:$('count').valueAsNumber
  }
  if (!recipe.seed) return status('progress','Enter a seed.',true)
  if (allFamilies(recipe.mode)) recipe.family = 'route'
  const sourceWorld = world, sourceMotion = motion, sourceName = name
  $('generate').disabled = true
  status('progress','Generating and verifying tasks…')
  try {
    await nextFrame()
    const start = performance.now()
    const result = generate(sourceWorld,recipe)
    const elapsedMs = performance.now()-start
    run = {...result,world:sourceWorld,sourceName,recipe,elapsedMs,motion:sourceMotion}
    showRun()
    const saved = await rememberRun(run)
    status('progress',saved ? 'Results saved on this device.' : 'Local storage unavailable. Download this run before leaving.',!saved)
  } catch (err) {
    status('progress',err.message,true)
  } finally {
    $('generate').disabled = false
  }
}
for (const key of ['public','private']) $(key).onclick = async () => {
  $(key).disabled = true
  const selected = run
  status('downloadNote','Verifying and packing files…')
  try {
    await nextFrame()
    await downloadPackage(key,selected)
    status('downloadNote',key==='public'?'Customer-Evaluation.zip is ready.':'PRIVATE-Audit.zip is ready. Keep it separate from the model inputs.')
  } catch (err) {
    status('downloadNote',err.message,true)
  } finally {
    $(key).disabled = false
  }
}

const params = new URLSearchParams(location.search)
const familyParam = params.get('family'), modeParam = params.get('mode')
if (Object.hasOwn(families,familyParam)) $('family').value = $('previewFamily').value = familyParam
if (Object.hasOwn(modes,modeParam)) $('mode').value = modeParam
function navigate() {
  const pages = ['studio','factory','datasets']
  const requested = location.hash.slice(1)
  const current = pages.includes(requested) ? requested : modeParam ? 'factory' : 'studio'
  for (const id of pages) {
    $(id).hidden = current!==id
    const link = document.querySelector(`.mast nav [href="#${id}"]`)
    if (current===id) link.setAttribute('aria-current','page')
    else link.removeAttribute('aria-current')
    if (current===id) document.title = link.textContent+' · PhysioLogic-3D'
  }
  if (current==='factory') source()
  window.scrollTo(0,0)
}
selectTool('wall')
refresh()
navigate()
window.addEventListener('hashchange',navigate)
const initial = world
const restoreOrder = params.get('reuse')==='1' || ['#factory','#datasets'].includes(location.hash)
latestRun().then(saved=>{
  if (run) return
  if (saved) {
    run = saved
    showRun()
    if (restoreOrder && world===initial && !settingsChanged && !validate(saved.world).length) {
      const recipe = {...saved.recipe}
      if (Object.hasOwn(modes,modeParam)) recipe.mode = modeParam
      if (Object.hasOwn(families,familyParam)) recipe.family = familyParam
      populateRecipe(recipe)
      $('previewFamily').value = recipe.family
      commit(saved.world,saved.sourceName || 'custom')
      if (saved.motion) {
        motion = saved.motion
        $('policy').value = motion.policy
        $('speed').value = motion.speed
        motionSummary(motion.result)
        renderPlan()
      }
      source()
    }
  } else if (params.get('reuse')==='1') {
    status('progress','Previous world unavailable. Review the source layout before generating.',true)
  }
}).catch(()=>status('progress','Could not load the previous run.',true))
