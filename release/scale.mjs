// Run serially, releasing the rows after each shard. No package or image files are saved.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { performance } from 'node:perf_hooks'
import { families, generate, preset } from './engine.mjs'
import { audit, plan } from './delivery.mjs'

const file = new URL('./evidence/scale.json', import.meta.url)
const args = process.argv.slice(2)
const rateArg = args.find(x => x.startsWith('--hourly-rate='))
const rate = rateArg && Number(rateArg.split('=')[1])
assert(args.every(x => x === '--record' || x === rateArg), 'Use node scale.mjs [--record] [--hourly-rate=NUMBER]')
assert(!rateArg || (rateArg !== '--hourly-rate=' && Number.isFinite(rate) && rate >= 0), 'Supply a nonnegative hourly rate')

const host = { cpu: cpus()[0].model.trim(), platform: process.platform, arch: process.arch, node: process.version }
const sha = () => createHash('sha256')
const svgHashes = new Set(), layouts = new Set(), ids = new Set()
const plansDigest = sha(), recordsDigest = sha()
const settings = { mode: 'variation', family: 'route', count: 1000 }
const keys = Object.keys(families)
assert.equal(keys.length, 7)
const distribution = Object.fromEntries(keys.map(key => [key, {}]))
const shards = []
const rejectedReasons = {}
let attempts = 0, generated = 0, audited = 0, accepted = 0, verified = 0
let repeatedSvg = 0, repeatedLayout = 0, svgBytes = 0
let generateMs = 0, auditMs = 0, renderCheckMs = 0
const started = new Date().toISOString()
const start = performance.now()

for (const name of ['warehouse','assembly','inspection','sorting']) {
  for (let i = 1; i <= 3; i++) {
    const seed = 'scale-v1-' + name + '-' + i
    const world = preset(name)
    const t0 = performance.now()
    const batch = generate(world, {...settings, seed})
    const t1 = performance.now()
    // Check every row, including candidates we might later remove as duplicates.
    const check = audit(batch)
    const t2 = performance.now()
    generateMs += t1 - t0
    auditMs += t2 - t1
    assert.equal(batch.rows.length + batch.rejected.length, batch.attempts)
    assert.equal(check.answers.length, batch.rows.length * keys.length)
    assert.equal(check.questions.length, check.answers.length)
    attempts += batch.attempts
    generated += batch.rows.length
    audited += check.answers.length
    for (const {reason} of batch.rejected) rejectedReasons[reason] = (rejectedReasons[reason] || 0) + 1
    const shard = { name, seed, attempts: batch.attempts, engineRejected: batch.rejected.length,
      repeatedSvg: 0, repeatedLayout: 0, accepted: 0 }

    for (const row of batch.rows) {
      const w = row.world
      const svg = plan(w)
      const hash = sha().update(svg).digest('hex')
      // Identical obstacle cells count as a repeat even if scale, goal or robot changes.
      const cells = w.walls.map(([x,y]) => y*w.width+x).sort((a,b)=>a-b)
      const layout = [w.width,w.height,...cells].join(',')
      if (svgHashes.has(hash)) {
        repeatedSvg++
        shard.repeatedSvg++
        continue
      }
      if (layouts.has(layout)) {
        repeatedLayout++
        shard.repeatedLayout++
        continue
      }
      svgHashes.add(hash)
      layouts.add(layout)
      svgBytes += Buffer.byteLength(svg)
      assert.deepEqual(row.tasks.map(task => task.family), keys)
      for (const id of [row.id, ...row.tasks.map(task => task.id)]) {
        assert(!ids.has(id), 'Repeated accepted ID ' + id)
        ids.add(id)
      }
      for (const task of row.tasks) {
        assert(task.verified)
        const counts = distribution[task.family]
        counts[task.answer] = (counts[task.answer] || 0) + 1
        verified++
      }
      // Commit to the order, IDs, questions, answers and the exact delivery SVG bytes.
      plansDigest.update(hash + '\n')
      recordsDigest.update(JSON.stringify([row.id, hash, row.tasks]) + '\n')
      accepted++
      shard.accepted++
    }
    shards.push(shard)
    renderCheckMs += performance.now() - t2
  }
}
const result = {
  settings, shards, attempts, engineRejected: attempts-generated, rejectedReasons,
  generated, auditedQuestions: audited, repeatedSvg, repeatedLayout,
  acceptedPlans: accepted, verifiedQuestions: verified, distribution,
  acceptedSvgBytes: svgBytes, acceptedPlansSha256: plansDigest.digest('hex'),
  acceptedRecordsSha256: recordsDigest.digest('hex')
}
assert(accepted >= 10000)
assert.equal(accepted, generated - repeatedSvg - repeatedLayout)
assert.equal(svgHashes.size, accepted)
assert.equal(layouts.size, accepted)
assert.equal(verified, accepted * keys.length)
assert.equal(ids.size, accepted + verified)
const elapsedMs = performance.now() - start
const round = n => Number(n.toFixed(3))
const measurement = {
  started, host, generateMs: round(generateMs), auditMs: round(auditMs),
  renderCheckMs: round(renderCheckMs), elapsedMs: round(elapsedMs),
  plansPerSecond: round(1000*accepted/elapsedMs), questionsPerSecond: round(1000*verified/elapsedMs)
}
if (args.includes('--record')) {
  writeFileSync(file, JSON.stringify({result, measurement}, null, 2) + '\n')
} else {
  assert.deepEqual(result, JSON.parse(readFileSync(file,'utf8')).result, 'Saved workload results differ')
  console.log('Deterministic results and both SHA-256 digests match the saved run.')
}
console.log({ attempts, generated, repeatedSvg, repeatedLayout, accepted, verified, ...measurement })
if (rateArg) {
  const hypotheticalCost = rate * elapsedMs / 3600000
  console.log({ hypotheticalHourlyRate: rate, hypotheticalCost,
    costPerAcceptedPlan: hypotheticalCost/accepted, costPerVerifiedQuestion: hypotheticalCost/verified })
}
