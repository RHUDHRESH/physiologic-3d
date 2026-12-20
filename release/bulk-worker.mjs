// A worker keeps one bounded engine batch until the coordinator selects its rows.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'
import { families, generate } from './engine.mjs'
import { packageFiles, plan } from './delivery.mjs'
import { zipStore } from './zip.mjs'

const sha = data => createHash('sha256').update(data).digest('hex')
const names = Object.keys(families)
function keysFor({id, world, tasks}) {
  assert.equal(tasks.length, names.length)
  assert(tasks.every((t,i) => t.verified && t.family === names[i]))
  const {width,height,walls} = world
  const cells = walls.map(([x,y]) => y*width+x).sort((a,b) => a-b)
  return [sha(plan(world)), [width,height,...cells].join(','), id, ...tasks.map(t => t.id)]
}

function save(path, data) {
  const file = join(workerData.out, path)
  const temp = join(workerData.out, '.state', path.replace('/', '-')+'.part')
  writeFileSync(temp, data, {flush:true})
  renameSync(temp, file)
  return {path, bytes:Buffer.byteLength(data), sha256:sha(data)}
}

let batch, keys
parentPort.on('message', msg => {
  if (msg.config) {
    batch = generate(msg.world, msg.config)
    assert.equal(batch.rows.length + batch.rejected.length, batch.attempts)
    keys = batch.rows.map(keysFor)
    const reasons = {}
    for (const {reason} of batch.rejected) reasons[reason] = (reasons[reason] || 0) + 1
    parentPort.postMessage({keys, reasons, attempts:batch.attempts})
    return
  }
  const {stem, keep, recipe, world} = msg
  const rows = keep.map(i => batch.rows[i])
  const run = {world, rows, rejected:batch.rejected, recipe:{...recipe, selectedRows:keep}}
  // Both branches recompute questions and answers using the release delivery audit.
  const customer = save('customer/'+stem+'.zip', zipStore(packageFiles('public',run)))
  const files = packageFiles('private',run)
  files.find(f => f.name === 'README.txt').data =
    'PRIVATE / Keep separate from evaluation inputs. Join answers by id. Run generate(world, recipe) from recipe.json and retain only the zero-based recipe.selectedRows. See BULK.md for whole-run replay. No motion simulation.\n'
  const {verified, distribution} = JSON.parse(files.find(f => f.name === 'verification.json').data)
  assert.equal(verified, rows.length*names.length)
  const privateZip = save('private/'+stem+'.zip', zipStore(files))
  const state = save('.state/'+stem+'.json',JSON.stringify(keep.map(i => keys[i])))
  batch = keys = null
  parentPort.postMessage({customer,private:privateZip,state,verifiedQuestions:verified,distribution})
})
