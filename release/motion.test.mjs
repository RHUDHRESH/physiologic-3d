import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { path, preset } from './engine.mjs'
import { simulate, replay } from './motion.mjs'

test('same path, different dynamics on the assembly floor', async () => {
  const w = preset('assembly')
  const slow = await simulate(w)
  const fast = await simulate(w, { speed: 12 })
  const braked = await simulate(w, { policy: 'turn-aware', speed: 12 })
  assert.equal(slow.engine, 'MuJoCo 4.1.0')
  assert.deepEqual(slow.route, fast.route)
  assert.deepEqual(fast.route, braked.route)
  assert.equal(slow.status, 'success')
  assert.equal(fast.status, 'collision')
  assert.ok(fast.contactCount > 0)
  assert.deepEqual(fast.replay.obstacle, [4,1])
  assert.equal(braked.status, 'success')
  assert.ok(braked.seconds < slow.seconds)
  assert.ok(braked.peakSpeed < braked.speed)
  for (const r of [slow, fast, braked]) {
    assert.equal(r.replayAgrees, true)
    assert.equal(Math.round(r.seconds / r.stepSeconds), r.trace.length - 1)
    // Check the recorded acceleration independently, including start from rest.
    let [x,y] = w.start, vx = 0, vy = 0
    for (const [u,v] of r.trace) {
      const a = (u-x)*w.cell/r.stepSeconds, b = (v-y)*w.cell/r.stepSeconds
      assert.ok(Math.hypot(a-vx, b-vy) / r.stepSeconds <= 4 + 1e-8)
      x = u
      y = v
      vx = a
      vy = b
    }
  }
})

test('blocked route prevents planning, direct control still hits a wall', async () => {
  const w = preset('warehouse')
  w.walls.push([7,4])
  const r = await simulate(w)
  assert.equal(r.status, 'no-route')
  assert.equal(r.engine, null)
  assert.equal(r.replayAgrees, true)
  assert.deepEqual(r.trace, [])
  assert.equal((await simulate(w, { policy: 'direct' })).status, 'collision')
  assert.equal(replay(preset('warehouse'), []).status, 'missing-trace')
})

test('swept replay catches clipping, jumps through walls, bad starts and excessive terminal speed', () => {
  const w = preset('blank')
  assert.equal(replay(w, [w.start, w.goal]).status, 'timeout')
  assert.equal(replay(w, [w.goal, w.goal]).status, 'invalid-start')
  assert.equal(replay(w, [w.start, [-1,4]]).obstacle, 'boundary')
  w.walls.push([7,4])
  assert.deepEqual(replay(w, [w.start, w.goal, w.goal]).obstacle, [7,4])
  w.walls = [[7,5]]
  assert.equal(replay(w, [w.start, [7,4.04]]).status, 'timeout')
  assert.equal(replay(w, [w.start, [7,4.06]]).status, 'collision')
})

test('large cart, repeatability and invalid inputs', async () => {
  const w = preset('inspection')
  const a = await simulate(w)
  assert.equal(a.status, 'success')
  assert.deepEqual(a, await simulate(w))
  await assert.rejects(simulate(w, { speed: Infinity }), RangeError)
  await assert.rejects(simulate(w, { policy: 'unknown' }), RangeError)
  await assert.rejects(simulate({ ...w, cell: 0 }), RangeError)
})

test('benchmark uses distinct reachable layouts and reproducible examples', async () => {
  const report = JSON.parse(await readFile(new URL('./evidence/motion.json', import.meta.url)))
  assert.equal(report.layouts.length, 96)
  assert.equal(report.runs, 864)
  assert.equal(report.agreements, report.runs)
  const keys = new Set()
  for (const { family, world, results } of report.layouts) {
    assert.ok(path(world).length)
    keys.add(family + JSON.stringify([...world.walls].sort()))
    assert.equal(results.length, 9)
  }
  assert.equal(keys.size, 96)
  for (const i of [0, 24, 48, 72]) {
    const { world, results } = report.layouts[i]
    for (const r of results) {
      const run = await simulate(world, r)
      assert.equal(run.status, r.status)
      assert.equal(run.seconds, r.seconds)
      assert.equal(run.replayAgrees, r.replayAgrees)
    }
  }
})
