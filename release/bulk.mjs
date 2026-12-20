// Offline bulk production. Run as a CLI or as a Node worker with argv.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, renameSync, mkdirSync, readdirSync, existsSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { Worker } from 'node:worker_threads'
import { families, preset, validate } from './engine.mjs'

const sha = data => createHash('sha256').update(data).digest('hex')
const readJson = file => JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))
const pad = i => String(i).padStart(6,'0')
const numeric = (value,max) => {
  const n = Number(value)
  assert(Number.isInteger(n) && n > 0 && n <= max, 'Expected integer in 1..'+max+', got '+value)
  return n
}
const {values:args} = parseArgs({options:{
  out:{type:'string'}, plans:{type:'string'}, workers:{type:'string'}, seed:{type:'string'},
  'shard-size':{type:'string'}, resume:{type:'boolean'}, world:{type:'string'}, help:{type:'boolean'}
}})
const usage = 'node bulk.mjs --out DIR [--plans 144000] [--workers 4] [--seed bulk-v1] [--shard-size 1000] [--world FILE.json] [--resume]'
const totals = ['attempts','generated','engineRejected','repeatedSvg','repeatedLayout','repeatedId',
  'unused','acceptedPlans','verifiedQuestions']
const empty = () => Object.fromEntries(totals.map(k => [k,0]))
function accumulate(target,source) {
  for (const [key,count] of Object.entries(source)) target[key] = (target[key] || 0) + count
}

// Select in generation order even if workers reply out of order. Sharing one ID set
// catches cross-kind collisions as well as repeats of existing question IDs.
function registry() {
  const svgs = new Set(), layouts = new Set(), ids = new Set()
  return ([svg,layout,...handles]) => {
    if (svgs.has(svg)) return 'repeatedSvg'
    if (layouts.has(layout)) return 'repeatedLayout'
    assert.equal(handles.length, 1 + Object.keys(families).length)
    assert.equal(new Set(handles).size,handles.length)
    if (handles.some(id => ids.has(id))) return 'repeatedId'
    for (const id of handles) ids.add(id)
    svgs.add(svg)
    layouts.add(layout)
    return null
  }
}

function lane(out) {
  const worker = new Worker(new URL('./bulk-worker.mjs',import.meta.url),{workerData:{out}})
  let pending, failure
  function fail(error) {
    failure = error
    pending?.reject(error)
  }
  worker.on('error',fail)
  worker.on('exit',code => fail(Error('Generation worker exited with code '+code)))
  worker.on('message',reply => {
    pending.resolve(reply)
    pending = null
  })
  return {
    send(data) {
      if (failure) throw failure
      assert(!pending)
      return new Promise((resolve,reject) => {
        pending = {resolve,reject}
        worker.postMessage(data)
      })
    },
    close:() => worker.terminate()
  }
}

async function produce(out) {
  const path = join(out,'manifest.json')
  const saved = args.resume ? readJson(path) : null
  const old = saved?.config
  const world = args.world ? readJson(args.world) : old?.world
  if (world !== undefined) assert.deepEqual(validate(world),[],'Invalid custom grid')
  const config = {
    plans:numeric(args.plans ?? old?.plans ?? 144000,1000000),
    shardSize:numeric(args['shard-size'] ?? old?.shardSize ?? 1000,1000),
    seed:args.seed ?? old?.seed ?? 'bulk-v1',
    ...(world ? {world} : {})
  }
  assert(config.seed.length && config.seed.length <= 256, 'Seed must contain 1 to 256 characters')
  const sources = Object.fromEntries(['engine.mjs','delivery.mjs','zip.mjs','bulk.mjs','bulk-worker.mjs']
    .map(file => [file,sha(readFileSync(new URL(file,import.meta.url)))]))
  const names = world ? ['custom'] : ['warehouse','assembly','inspection','sorting']
  const workers = Math.min(names.length, numeric(args.workers ?? 4,4),config.plans)
  const remaining = Object.fromEntries(names.map((n,i) =>
    [n, Math.floor(config.plans/names.length) + Number(i < config.plans%names.length)]))
  const admit = registry()
  const manifest = {
    version:1, status:'running', config, sources, started:saved?.started ?? new Date().toISOString(),
    workers, ...empty(), customerBytes:0, privateBytes:0, rejectedReasons:{}, distribution:{}, shards:[]
  }
  function commit(shard) {
    assert.equal(shard.index,manifest.shards.length+1)
    assert.equal(shard.attempts,shard.generated+shard.engineRejected)
    assert.equal(shard.generated,shard.acceptedPlans+shard.unused+shard.repeatedLayout+shard.repeatedId+shard.repeatedSvg)
    assert.equal(shard.verifiedQuestions,shard.acceptedPlans*Object.keys(families).length)
    remaining[shard.preset] -= shard.acceptedPlans
    assert(remaining[shard.preset] >= 0)
    for (const key of totals) manifest[key] += shard[key]
    manifest.customerBytes += shard.customer.bytes
    manifest.privateBytes += shard.private.bytes
    accumulate(manifest.rejectedReasons,shard.rejectedReasons)
    for (const [family,counts] of Object.entries(shard.distribution))
      accumulate(manifest.distribution[family] ??= {},counts)
    manifest.shards.push(shard)
  }
  const start = performance.now()
  function checkpoint() {
    manifest.elapsedMs = Math.round(performance.now()-start)+(saved?.elapsedMs ?? 0)
    manifest.updated = new Date().toISOString()
    manifest.shardsSha256 = sha(JSON.stringify(manifest.shards))
    writeFileSync(path+'.part',JSON.stringify(manifest,null,2)+'\n',{flush:true})
    renameSync(path+'.part',path)
    console.log(manifest.status,manifest.acceptedPlans+'/'+config.plans,'plans,',
      manifest.verifiedQuestions,'verified questions,',manifest.shards.length,'shards')
  }
  if (saved) {
    assert.equal(saved.version,1)
    assert.deepEqual(saved.config,config,'Resume requires matching production settings')
    assert.deepEqual(saved.sources,sources,'Source files have changed since this run')
    assert.equal(saved.shardsSha256,sha(JSON.stringify(saved.shards)),'Damaged shard manifest')
    for (const shard of saved.shards) {
      for (const [kind,folder,ext] of [['customer','customer','zip'],['private','private','zip'],['state','.state','json']]) {
        const entry = shard[kind]
        assert.equal(entry.path,folder+'/'+pad(shard.index)+'.'+ext)
        const data = readFileSync(join(out,entry.path))
        assert.equal(data.length,entry.bytes,entry.path+' length mismatch')
        assert.equal(sha(data),entry.sha256,entry.path+' hash mismatch')
        if (kind === 'state') {
          const keys = JSON.parse(data)
          assert.equal(keys.length,shard.acceptedPlans)
          for (const row of keys) assert.equal(admit(row),null,'Duplicate in previous run')
        }
      }
      commit(shard)
    }
    for (const key of [...totals,'customerBytes','privateBytes','distribution','rejectedReasons'])
      assert.deepEqual(saved[key],manifest[key],'Damaged manifest total '+key)
    if (saved.status === 'complete') {
      assert.equal(manifest.acceptedPlans,config.plans)
      console.log('Verified complete run,',manifest.verifiedQuestions,'questions')
      return
    }
  }
  checkpoint()
  const pool = []
  try {
    for (let i=0;i<workers;i++) pool.push(lane(out))
    while (manifest.acceptedPlans < config.plans) {
      const waiting = names.filter(n => remaining[n]), round = []
      while (waiting.length) {
        const jobs = waiting.splice(0,workers).map((name,i) => {
          const index = manifest.shards.length+round.length+i+1
          const target = Math.min(remaining[name],config.shardSize)
          // Each seed starts with the original grid. Leave room for duplicates
          // even when the final quota only needs one more accepted plan.
          const count = index <= names.length ? target :
            Math.min(Math.max(config.shardSize,8), Math.max(8,target+Math.ceil(target/10)+1))
          const recipe = {mode:'variation',family:'route',seed:config.seed+'-'+name+'-'+index,count}
          const grid = world ?? preset(name)
          return {index,name,target,recipe,grid,worker:pool[i]}
        })
        const replies = await Promise.all(jobs.map(j => j.worker.send({config:j.recipe,world:j.grid})))
        const selected = jobs.map(({name,index,target,recipe},i) => {
          const {keys,reasons,attempts} = replies[i]
          const shard = {...empty(),index,preset:name,seed:recipe.seed,count:recipe.count,
            attempts,generated:keys.length,engineRejected:attempts-keys.length,rejectedReasons:reasons}
          const keep = []
          keys.forEach((row,k) => {
            const reason = keep.length >= target ? 'unused' : admit(row)
            if (reason) shard[reason]++
            else keep.push(k)
          })
          assert(keep.length,'No new layouts in shard '+index+'. This world may have exhausted its variations.')
          shard.acceptedPlans = keep.length
          return {keep,shard}
        })
        const results = await Promise.all(jobs.map(({worker,index,grid,recipe},i) =>
          worker.send({stem:pad(index),keep:selected[i].keep,recipe,world:grid})))
        results.forEach((result,i) => round.push({...selected[i].shard,...result}))
      }
      // A checkpoint always ends on a full preset round regardless of pool size.
      round.forEach(commit)
      if (manifest.acceptedPlans === config.plans) manifest.status = 'complete'
      checkpoint()
    }
  } catch (err) {
    manifest.status = 'failed'
    manifest.error = err.message
    checkpoint()
    throw err
  } finally {
    await Promise.all(pool.map(w => w.close()))
  }
}

async function main() {
  if (args.help) return console.log(usage)
  assert(args.out,usage)
  const out = resolve(args.out)
  mkdirSync(out,{recursive:true})
  const lock = join(out,'.bulk.lock')
  if (existsSync(lock)) {
    const pid = numeric(readFileSync(lock,'utf8'),2147483647)
    try { process.kill(pid,0) }
    catch (err) {
      if (err.code !== 'ESRCH') throw err
      unlinkSync(lock)
    }
  }
  writeFileSync(lock,String(process.pid),{flag:'wx'})
  try {
    if (!args.resume) assert(readdirSync(out).length === 1,'Choose an empty output directory or use --resume')
    for (const dir of ['customer','private','.state']) mkdirSync(join(out,dir),{recursive:true})
    await produce(out)
  } finally {
    unlinkSync(lock)
  }
}
await main()
