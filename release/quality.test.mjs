import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generate, preset } from './engine.mjs'
import { inspectQuality, patchOrder } from './quality.mjs'

function order(mode = 'standard', count = 100, family = 'route', world = preset()) {
  const recipe = {mode, family, count, seed: 42}
  return {world, recipe, ...generate(world, recipe), elapsedMs: 1}
}

test('warehouse seed 42 regenerates a balanced set without altering the source', () => {
  const initial = order()
  const saved = structuredClone(initial)
  const before = inspectQuality(initial)
  assert.equal(before.eligible, false)
  assert.deepEqual(before.families, [{family:'route', total:100, majority:91, guess:'yes', percent:91}])
  const {run, reason} = patchOrder(initial)
  assert.deepEqual(initial, saved)
  assert.equal(run.recipe.mode, 'targeted')
  assert.equal(run.recipe.batches.length,1)
  assert.equal(run.recipe.batches[0].sources[0].recipe.mode,'targeted')
  assert.deepEqual(run.rows, generate(run.world, run.recipe).rows)
  const after = inspectQuality(run)
  assert.equal(after.eligible, true)
  assert.equal(after.verified, 100)
  assert.equal(after.families[0].percent, 50)
  assert.match(reason, /91% to 50%/)
  assert.equal(patchOrder(run).run, run)
})

test('checks every family, then discloses the narrower scope', () => {
  const initial = order('multi')
  const report = inspectQuality(initial)
  assert.equal(report.families.length, 7)
  assert.equal(report.total, 700)
  assert.equal(report.eligible, false)
  const {run, reason} = patchOrder(initial)
  assert.equal(run.recipe.family, 'route')
  assert.match(reason, /Reachability only.*multi/)
  assert.equal(inspectQuality(run).total, 100)
  initial.rows[0].tasks.pop()
  assert.equal(inspectQuality(initial, {maxMajority:100}).eligible, false)
})

test('acceptance uses actual rows and the configured threshold, ignoring stale metadata', () => {
  const run = order('targeted')
  run.rows.length = 95
  assert.equal(inspectQuality(run).yieldPercent, 95)
  assert.equal(inspectQuality(run).eligible, true)
  assert.equal(inspectQuality(run, {minYield:96}).eligible, false)
  const paired = order('counterfactual', 10)
  assert.equal(inspectQuality(paired).accepted, 10)
  assert.equal(inspectQuality(paired).eligible, true)
  paired.rows.pop()
  assert.equal(inspectQuality(paired, {minYield:80}).eligible, false)
})

test('recomputes answers and detects IDs, geometry and prompt tampering', () => {
  const run = order('targeted', 10)
  for (const edit of [
    (a,b) => { a.id = b.id },
    (a,b) => { a.tasks[0].id = b.tasks[0].id },
    (a,b) => { a.world = {...b.world, walls: b.world.walls.slice().reverse()}; a.tasks[0].answer = b.tasks[0].answer },
    a => { a.tasks[0].answer = 'wrong' },
    a => { a.tasks[0].question = 'changed' },
    a => { a.tasks[0].verified = false },
    a => { a.world.walls.push(a.world.goal) }
  ]) {
    const copy = structuredClone(run)
    edit(...copy.rows)
    assert.equal(inspectQuality(copy, {maxMajority:100}).eligible, false)
  }
})

test('impossible concentration or missing data keeps the original and explains why', () => {
  const original = order('standard', 10)
  const result = patchOrder(original, {maxMajority:40})
  assert.equal(result.run, original)
  assert.match(result.reason, /Original kept.*40%/)
  const empty = {...original, rows:[]}
  assert.equal(inspectQuality(empty).eligible, false)
  assert.equal(patchOrder(empty).run, empty)
})
