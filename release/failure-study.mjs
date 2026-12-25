import {readFileSync, writeFileSync, existsSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {path,generate,preset} from './engine.mjs'
import {simulate} from './motion.mjs'

const file = name=>new URL(name,import.meta.url)
const seed = 'failure-diagnostics-v1-warehouse'
const requireThat = (ok,message)=>{if(!ok)throw Error(message)}
const signature = w=>[w.width,w.height,...w.walls.map(([x,y])=>x+y*w.width).sort((a,b)=>a-b)].join(',')
const seen = new Set()
const base = existsSync(file('reproduction/comparisons/warehouse.json.gz')) ?
  'reproduction/comparisons/' : '../orders-local/comparisons/'
const load = family=>JSON.parse(gunzipSync(readFileSync(file(base+family+'.json.gz'))))
let source, original, count=0
for (const family of ['warehouse','assembly','inspection','sorting']) {
  const {spec,layouts,episodes} = load(family)
  for (const row of layouts) seen.add(signature(row.world))
  const turns = episodes.filter(e=>e.policy==='turn-aware')
  count += turns.length
  for (const e of turns.filter(e=>e.status!=='success')) {
    requireThat(!source && e.speed===12 && e.replay.obstacle==='boundary','Unexpected failure cohort')
    const row = layouts.find(r=>r.id===e.layout)
    original = turns.filter(t=>t.layout===e.layout)
    source={family,seed:spec.seed,episode:e.id,...row}
  }
}
requireThat(source && count===1200,'Comparison missing')
source.trials=count
const w = source.world
function add(cohort,world,id,edit) {
  const key = signature(world)
  if (seen.has(key) || !path(world).length) return
  seen.add(key)
  cohort.push({id,world,edit})
}

// Enumerate before simulating either arm. Forbid overlap even when anchors differ.
const targeted=[],random=[],matched=[]
for (let y=0;y<w.height;y++) for (let x=0;x<w.width;x++) {
  if ([w.start,w.goal].some(([a,b])=>x===a && y===b)) continue
  const walls=w.walls.filter(([a,b])=>x!==a || y!==b)
  const action=walls.length===w.walls.length?'add':'remove'
  if(action==='add') walls.push([x,y])
  add(targeted,{...w,walls},'edit-'+x+'-'+y,{action,x,y})
}
for (const row of generate(preset('warehouse'),{mode:'variation',seed,count:1000}).rows.slice(1)) {
  add(random,row.world,row.id)
  if(random.length===targeted.length) break
}
// Second control matches length scale, anchors and robot dimensions as well.
for (const row of generate(w,{mode:'standard',seed:seed+'-matched',count:1000}).rows.slice(1)) {
  add(matched,row.world,row.id)
  if(matched.length===targeted.length) break
}
requireThat(targeted.length===random.length && targeted.length===matched.length,'Unequal budgets')
async function trial(world,speed) {
  const run=await simulate(world,{policy:'turn-aware',speed})
  requireThat(run.replayAgrees && ['collision','success'].includes(run.status),'Check trace')
  return run
}
const sweep=[]
for (const speed of [12,11,10,9,8,7,6,5,4,3,2]) {
  const r=await trial(w,speed)
  const ref=original.find(e=>e.speed===speed)
  if(ref) requireThat(ref.status===r.status && ref.trace.length===r.trace.length &&
    ref.trace.every(([x,y],i)=>Math.hypot(x-r.trace[i][0],y-r.trace[i][1])<1e-10),'Replay mismatch')
  sweep.push(r)
}
console.log(sweep.map(e=>[e.speed,e.status,e.seconds,Math.min(...e.trace.map(p=>p[1]))]))
const groups={targeted,random,matched}
const summary={}
for (const [key,rows] of Object.entries(groups)) {
  const totals={layouts:rows.length,collisions:0,recoveries:0,regressions:0,cappedCollisions:0,sameRoute:0}
  for (const row of rows) {
    const before=await trial(row.world,12),after=await trial(row.world,6)
    const trim=({speed,status,seconds,peakSpeed,contactCount,replay})=>({speed,status,seconds,peakSpeed,contactCount,replay})
    row.before=trim(before)
    row.after=trim(after)
    row.sameRoute=JSON.stringify(before.route)===JSON.stringify(sweep[0].route)
    totals.sameRoute+=Number(row.sameRoute)
    totals.collisions+=Number(before.status==='collision')
    totals.recoveries+=Number(before.status==='collision' && after.status==='success')
    totals.regressions+=Number(before.status==='success' && after.status==='collision')
    totals.cappedCollisions+=Number(after.status==='collision')
  }
  summary[key]=totals
  console.log(key,totals)
}
writeFileSync(file('failure-study.json'),JSON.stringify({format:'failure-diagnostics-v1',seed,source,sweep,groups,summary})+'\n')
