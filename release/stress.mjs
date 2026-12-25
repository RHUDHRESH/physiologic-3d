// Assemble matched binary questions from a completed bulk order, offline.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tasks } from './engine.mjs'
import { packageFiles } from './delivery.mjs'
import { zipStore } from './zip.mjs'

const base = fileURLToPath(new URL('../orders-local/',import.meta.url))
const source = process.argv[2] ?? join(base,'million'), out = process.argv[3] ?? join(base,'stress')
const sha = data => createHash('sha256').update(data).digest('hex')
const token = (...keys) => sha(JSON.stringify(['matched-v1',...keys])).slice(0,16)
const manifest = JSON.parse(readFileSync(join(source,'manifest.json')))
assert.equal(manifest.status,'complete')
assert.equal(manifest.shardsSha256,sha(JSON.stringify(manifest.shards)))
const presets = ['warehouse','assembly','inspection','sorting']
const families = ['route','placement','visibility']
const target = 100
const rows = [], pairs = [], byPreset = {}, used = new Set(), layouts = new Set()
const inputs = []

// Only read our own stored ZIP format, after verifying the source archive.
function readShard(shard) {
  const file = shard.private
  assert.match(file.path,/^private\/\d+\.zip$/)
  const data = readFileSync(join(source,file.path))
  assert.equal(sha(data),file.sha256)
  inputs.push(file)
  const files = new Map()
  let at = 0
  while (data.readUInt32LE(at) === 0x04034b50) {
    assert.equal(data.readUInt16LE(at+8),0)
    const size = data.readUInt32LE(at+18), n = data.readUInt16LE(at+26)
    const start = at+30+n+data.readUInt16LE(at+28)
    const name = data.toString('utf8',at+30,at+30+n)
    files.set(name,data.subarray(start,start+size))
    at = start+size
  }
  const lines = name => files.get(name).toString('utf8').trim().split('\n').map(JSON.parse)
  const worlds = new Map(lines('worlds.jsonl').map(({id,world}) => [id,world]))
  return lines('answers.jsonl').filter(t => families.includes(t.family)).map(t => {
    assert(t.verified && ['yes','no'].includes(t.answer))
    return {...t,grid:worlds.get(t.world),shard:shard.index}
  })
}

function retain(t) {
  const world = t.grid
  assert(!used.has(t.world))
  used.add(t.world)
  const layout = [world.width,world.height,...world.walls.map(([x,y]) => y*world.width+x).sort((a,b) => a-b)].join(',')
  assert(!layouts.has(layout))
  layouts.add(layout)
  const item = tasks(world).find(q => q.family === t.family)
  assert(item.verified && item.answer === t.answer)
  const id = token('question',t.id)
  rows.push({id:token('image',t.world),world,tasks:[{id,...item}]})
  return {id,sourceQuestion:t.id,sourceWorld:t.world,shard:t.shard}
}

for (const preset of presets) {
  const counts = byPreset[preset] = Object.fromEntries(families.map(f => [f,0]))
  const waiting = new Map()
  for (const shard of manifest.shards.filter(s => s.preset === preset)) {
    for (const t of readShard(shard)) {
      if (counts[t.family] === target || used.has(t.world)) continue
      const group = t.family + '/' + (t.family === 'placement' ? t.grid.pallet.join(',') : t.grid.robot)
      if (!waiting.has(group)) waiting.set(group,{yes:[],no:[]})
      const queues = waiting.get(group)
      const opposite = queues[t.answer === 'yes' ? 'no' : 'yes']
      while (opposite.length && used.has(opposite.at(-1).world)) opposite.pop()
      if (!opposite.length) { queues[t.answer].push(t); continue }
      const other = opposite.pop()
      const first = retain(t), second = retain(other)
      assert.equal(rows.at(-2).tasks[0].question,rows.at(-1).tasks[0].question)
      assert.notEqual(rows.at(-2).tasks[0].answer,rows.at(-1).tasks[0].answer)
      pairs.push({preset,family:t.family,first,second})
      counts[t.family]++
    }
    if (families.every(f => counts[f] === target)) break
  }
  for (const f of families) assert.equal(counts[f],target,preset+' '+f+' has too few matched pairs')
}

const labels = {yes:0,no:0}, prompts = new Map()
for (const {tasks:[t]} of rows) {
  labels[t.answer]++
  if (!prompts.has(t.question)) prompts.set(t.question,{yes:0,no:0})
  prompts.get(t.question)[t.answer]++
}
const best = ({yes,no}) => Math.max(yes,no)
const majorityAccuracy = best(labels)/rows.length
const questionOnlyAccuracy = [...prompts.values()].reduce((sum,g) => sum+best(g),0)/rows.length
assert.equal(majorityAccuracy,0.5)
assert.equal(questionOnlyAccuracy,0.5)
assert.equal(new Set(rows.flatMap(r => [r.id,r.tasks[0].id])).size,rows.length*2)
const summary = {examples:rows.length,pairs:pairs.length,byPreset,labels,uniqueQuestions:prompts.size,
  majorityAccuracy,questionOnlyAccuracy,sourceShardsSha256:manifest.shardsSha256,inputs}
console.log({examples:rows.length,byPreset,majorityAccuracy,questionOnlyAccuracy})

mkdirSync(out,{recursive:true})
function save(path,data) {
  const file = join(out,path)
  writeFileSync(file+'.part',data,{flush:true})
  renameSync(file+'.part',file)
  return {path,bytes:Buffer.byteLength(data),sha256:sha(data)}
}
const run = {rows,rejected:[],world:null,recipe:{type:'matched-v1',sourceShardsSha256:manifest.shardsSha256}}
// The delivery module independently sorts the opaque question and image IDs.
const files = packageFiles('public',run)
summary.svg = save('svg.zip',zipStore(files))
const audit = packageFiles('private',run)
audit[0].data = 'PRIVATE / Join answers and pair members on id. Recreate with stress.mjs and the original bulk order. See STRESS.md.\n'
audit.push({name:'pairs.jsonl',data:pairs.map(p => JSON.stringify(p)).join('\n')+'\n'})
summary.private = save('private.zip',zipStore(audit))
let sharp
try { sharp = createRequire(import.meta.url)('sharp') }
catch (err) { if (err.code !== 'MODULE_NOT_FOUND') throw err }
if (sharp) {
  files[0].data = files[0].data.replace('SVG','PNG')
  files[1].data = files[1].data.replaceAll('.svg"','.png"')
  for (let i=2;i<files.length;i+=8) {
    await Promise.all(files.slice(i,i+8).map(async file => {
      assert(file.name.endsWith('.svg'))
      file.name = file.name.replace(/\.svg$/,'.png')
      file.data = await sharp(Buffer.from(file.data)).png({compressionLevel:3}).toBuffer()
    }))
  }
  summary.renderer = sharp.versions
}
summary.format = sharp ? 'png' : 'svg'
summary.customer = save('customer.zip',zipStore(files))
save('summary.json',JSON.stringify(summary,null,2)+'\n')
console.log(summary.format,summary.customer)
