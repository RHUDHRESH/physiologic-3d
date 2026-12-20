// Deterministic Slurm array worker. No RPC, network or scheduler dependency.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync,readFileSync,writeFileSync,renameSync } from 'node:fs'
import { join } from 'node:path'
import { generate,preset } from './engine.mjs'
import { packageFiles } from './delivery.mjs'
import { zipStore } from './zip.mjs'

const [stage,root,num] = process.argv.slice(2)
const sha = data => createHash('sha256').update(data).digest('hex')
const read = path => readFileSync(join(root,path))
const raw = read('plan.json'), config = JSON.parse(raw), planHash = sha(raw)
const part = Number(num)
assert(Number.isInteger(part) && part >= 0 && part < config.parts)
assert(['scan','export'].includes(stage))
for (const [name,hash] of Object.entries(config.sources)) {
  assert(/^[a-z_.-]+$/.test(name))
  assert.equal(sha(readFileSync(new URL(name,import.meta.url))),hash,'Changed source '+name)
}
const name = config.presets[part % config.presets.length], grid = preset(name)
const dir = 'work/'+part+'/'
mkdirSync(join(root,dir),{recursive:true})
function save(path,data) {
  const target = join(root,path)
  writeFileSync(target+'.part',data,{flush:true})
  renameSync(target+'.part',target)
  return {path,sha256:sha(data),bytes:data.length}
}
const saveJson = (file,obj) => save(dir+file,Buffer.from(JSON.stringify(obj)+'\n'))
function layout({width,height,walls}) {
  assert(width*height <= 192)
  const key = Buffer.alloc(26)
  key[0]=width
  key[1]=height
  for (const [x,y] of walls) {
    const k = y*width+x
    key[2+(k>>3)] |= 1 << (k%8)
  }
  return key
}
function batch(start) {
  const recipe = {mode:'variation',family:'route',seed:config.seed+'-'+part+'-'+start,
    count:Math.min(1000,config.candidates-start)}
  const run = generate(grid,recipe)
  assert.equal(run.rows.length,recipe.count,'Candidate generation shortfall')
  return {recipe,run}
}
if (stage === 'scan') {
  const keys = Buffer.alloc(config.candidates*26)
  let attempts = 0
  for (let start=0;start<config.candidates;start+=1000) {
    const {run} = batch(start)
    attempts += run.attempts
    run.rows.forEach((r,i) => layout(r.world).copy(keys,26*(start+i)))
  }
  const index = save(dir+'layouts.bin',keys)
  saveJson('scan.json',{planHash,part,attempts,index})
  console.log('Scanned',part,name,config.candidates,'candidate layouts')
} else {
  const keys = read(dir+'layouts.bin'), input = read(dir+'selection.json')
  const selected = JSON.parse(input)
  assert.equal(selected.part,part)
  assert.equal(selected.planHash,planHash)
  assert.equal(selected.scanHash,sha(keys))
  const keep = new Set(selected.indices)
  assert.equal(keep.size,config.quota)
  const shards = []
  let total = 0
  for (let start=0;start<config.candidates && total<config.quota;start+=1000) {
    const selectedRows = []
    for (let i=0;i<1000;i++) if (keep.has(start+i)) selectedRows.push(i)
    if (!selectedRows.length) continue
    const {run,recipe} = batch(start)
    const rows = selectedRows.map(i => {
      const r = run.rows[i], offset = 26*(start+i)
      const key = layout(r.world)
      assert(key.equals(keys.subarray(offset,offset+26)),'Layout mismatch during replay')
      // The original engine uses a seeded 32-bit stream. Derive handles from
      // the unique grid and domain instead, then independently check all IDs.
      const handle = kind => sha(config.seed+'/'+key.toString('hex')+'/'+kind).slice(0,16)
      return {...r,id:handle('world'),tasks:r.tasks.map(t => ({...t,id:handle(t.family)}))}
    })
    const lot = {world:grid,rows,rejected:run.rejected,
      recipe:{...recipe,selectedRows,part,start,rootSeed:config.seed}}
    const index = part*Math.ceil(config.candidates/1000)+start/1000+1
    const file = String(index).padStart(6,'0')+'.zip'
    const customer = save('customer/'+file,zipStore(packageFiles('public',lot)))
    const audit = packageFiles('private',lot)
    audit[0].data = 'PRIVATE / Join on id. Replay with cluster.mjs and the matching plan. See cluster.md for row selection and handle derivation.\n'
    const privateFile = save('private/'+file,zipStore(audit))
    shards.push({index,preset:name,part,start,seed:recipe.seed,acceptedPlans:rows.length,
      verifiedQuestions:rows.length*7,customer,private:privateFile})
    total += rows.length
  }
  assert.equal(total,config.quota)
  saveJson('export.json',{planHash,part,selectionHash:sha(input),shards})
  console.log('Exported',part,name,total,'plans in',shards.length,'ZIP pairs')
}
