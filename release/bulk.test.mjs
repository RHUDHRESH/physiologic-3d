import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { dirname, join, resolve } from 'node:path'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { preset,generate } from './engine.mjs'
import { packageFiles } from './delivery.mjs'
import { zipStore } from './zip.mjs'

const cli = fileURLToPath(new URL('./bulk.mjs',import.meta.url))
function scratch(t) {
  const parent = resolve('tmp')
  mkdirSync(parent,{recursive:true})
  const dir = mkdtempSync(join(parent,'bulk-test-'))
  assert.equal(dirname(dir),parent)
  t.after(() => rmSync(dir,{recursive:true,force:true,maxRetries:3}))
  return dir
}
const manifest = out => JSON.parse(readFileSync(join(out,'manifest.json')))
async function run(out,args,onLog = () => {}) {
  const child = new Worker(cli,{argv:['--out',out,...args],stdout:true})
  child.stdout.on('data',onLog)
  assert.deepEqual(await once(child,'exit'),[0])
}
test('an interrupted CLI resumes with different concurrency and matches a clean run',async t => {
  const root = scratch(t), out = join(root,'partial'), fresh = join(root,'fresh')
  const args = ['--plans','537','--shard-size','45','--seed','fixture']
  const blocker = join(out,'private','000005.zip')
  await assert.rejects(run(out,args,chunk => {
    if (String(chunk).includes('running 0/')) mkdirSync(blocker)
  }),/rename/)
  rmSync(blocker,{recursive:true})
  const partial = manifest(out)
  assert.equal(partial.status,'failed')
  assert(partial.acceptedPlans > 0 && partial.acceptedPlans < 537)
  await run(out,['--resume','--workers','1'])
  await run(fresh,[...args,'--workers','3'])
  const done = manifest(out)
  assert.equal(done.status,'complete')
  assert.equal(done.acceptedPlans,537)
  assert.equal(done.verifiedQuestions,3759)
  assert(done.repeatedSvg > 0)
  assert.deepEqual(done.shards,manifest(fresh).shards)
  for (const distribution of Object.values(done.distribution))
    assert.equal(Object.values(distribution).reduce((a,b) => a+b),537)
  await run(out,['--resume'])
  assert.deepEqual(manifest(out),done)
  await assert.rejects(run(out,['--resume','--seed','different']),/matching production settings/)
  await assert.rejects(run(out,[]),/empty output directory/)
  for (const kind of ['customer','private','state']) {
    const file = join(out,done.shards[0][kind].path)
    const original = readFileSync(file)
    const damaged = Buffer.from(original)
    damaged[0] ^= 1
    writeFileSync(file,damaged)
    await assert.rejects(run(out,['--resume']),/hash mismatch/)
    writeFileSync(file,original)
  }
})

test('custom grid inside a server worker reproduces exact customer bytes',async t => {
  const root = scratch(t), out = join(root,'custom'), file = join(root,'world.json')
  const world = preset('inspection')
  writeFileSync(file,JSON.stringify(world))
  const worker = new Worker(cli,{argv:['--out',out,'--world',file,'--plans','11']})
  assert.deepEqual(await once(worker,'exit'),[0])
  const result = manifest(out)
  assert.deepEqual(result.config.world,world)
  assert.equal(result.verifiedQuestions,77)
  const {seed,count,customer} = result.shards[0]
  const batch = generate(world,{mode:'variation',family:'route',seed,count})
  assert.deepEqual(readFileSync(join(out,customer.path)),Buffer.from(zipStore(packageFiles('public',batch))))
  await run(out,['--resume'])
})
