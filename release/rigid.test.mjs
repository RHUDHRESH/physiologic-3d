import test from 'node:test'
import assert from 'node:assert/strict'
import { rigidPreset, validateRigid, simulateRigid, replayRigid } from './rigid.mjs'

const near = (x, y, tol = 1e-9) => assert.ok(Math.abs(x-y) < tol, `${x} should be near ${y}`)
const pose = (frame, id = 'part') => frame.poses.find(p => p.id === id)

test('presets run offline, with normalized quaternions and reproducible endpoints', async () => {
  for (const name of ['push','stack','drop']) {
    const spec = rigidPreset(name)
    assert.deepEqual(validateRigid(spec), [])
    const result = await simulateRigid(spec)
    assert.equal(result.engine, 'MuJoCo 4.1.0')
    assert.equal(result.verified, true)
    assert.equal(result.status, 'inside')
    assert.ok(result.displacement > 1)
    assert.ok(result.peakContacts > 0)
    assert.equal(result.frames.length, 101)
    assert.equal(result.frames[0].t, 0)
    assert.equal(result.frames.at(-1).t, spec.duration)
    for (const frame of result.frames) {
      assert.ok(frame.contacts <= result.peakContacts)
      for (const p of frame.poses) {
        near(Math.hypot(...p.quat), 1)
        assert.ok(p.position.every(Number.isFinite))
        const b = spec.bodies.find(b => b.id === p.id)
        if (b.fixed || frame.t === 0) assert.deepEqual(p.position, b.position)
      }
    }
    assert.deepEqual(spec, rigidPreset(name))
    assert.deepEqual(result, await simulateRigid(spec))
  }
})

test('weaker push misses and replay independently scores edited coordinates', async () => {
  const spec = rigidPreset()
  spec.action.force[0] = 10
  const { status, verified, frames } = await simulateRigid(spec)
  assert.equal(status, 'outside')
  assert.equal(verified, true)
  const [x,y] = spec.goal.center
  pose(frames.at(-1)).position = [x,y,1.12]
  const edited = replayRigid(spec, frames)
  assert.equal(edited.status, 'inside')
  near(edited.displacement, Math.hypot(1.45,1))
})

test('removal omits the support at t=0, changing the beam angle and verdict', async () => {
  const spec = rigidPreset('stack')
  const removed = await simulateRigid(spec)
  assert.ok(removed.frames.every(f => !pose(f,'right')))
  assert.ok(Math.abs(pose(removed.frames.at(-1),'beam').quat[2]) > 0.1)
  spec.action = { type: 'release' }
  const intact = await simulateRigid(spec)
  assert.equal(intact.status, 'outside')
  assert.ok(intact.displacement < 0.01)
})

test('free fall follows semi-implicit Euler exactly through a fractional frame', async () => {
  const spec = rigidPreset('drop')
  spec.duration = 0.203
  spec.goal = { center: [0.25,0], radius: 0.25 }
  const { steps, stepSeconds, status, frames, displacement, peakContacts } = await simulateRigid(spec)
  assert.equal(status, 'inside')
  assert.equal(peakContacts, 0)
  assert.equal(frames.at(-1).t, spec.duration)
  near(displacement, spec.gravity * stepSeconds**2 * steps*(steps+1)/2)
})

test('push applies a world force to a non-first body and preserves fractional impulse', async () => {
  const spec = rigidPreset('drop')
  spec.bodies.reverse()
  spec.bodies.at(-1).yaw = 90
  spec.bodies.at(-1).mass = 2
  spec.gravity = 0
  spec.duration = 0.2
  spec.action = { type: 'push', body: 'part', force: [10,-5,2], seconds: 0.025 }
  const { frames } = await simulateRigid(spec)
  const a = frames.at(-2), b = frames.at(-1)
  near(pose(a).quat[3], Math.SQRT1_2)
  for (let i = 0; i < 3; i++) {
    const v = (pose(b).position[i] - pose(a).position[i]) / (b.t-a.t)
    near(v, spec.action.force[i]*spec.action.seconds/2)
  }
})

test('a separate pusher transfers momentum in a 12-body scene', async () => {
  const spec = {
    gravity: 0, duration: 2, target: 'b1', goal: { center: [0,0], radius: 0.25 },
    action: { type: 'push', body: 'b0', force: [12,0,0], seconds: 0.15 },
    bodies: Array.from({ length: 12 }, (_,i) => ({
      id: 'b'+i, shape: 'sphere', size: [0.2,0.2,0.2],
      position: [-1.8+i*0.31,0,1], mass: 1, friction: 0.5
    }))
  }
  const { frames, peakContacts, displacement, verified } = await simulateRigid(spec)
  assert.ok(peakContacts > 0 && displacement > 0.1 && verified)
  // Internal collisions cancel in the sum of the 12 equal-mass velocities.
  const a = frames.at(-2), b = frames.at(-1)
  const sumX = frame => frame.poses.reduce((x,p) => x+p.position[0], 0)
  near((sumX(b)-sumX(a))/(b.t-a.t), spec.action.force[0]*spec.action.seconds)
})

test('bad numeric inputs, relationships, unsafe strings and sparse arrays fail before simulation', async () => {
  for (const edit of [
    s => s.bodies.push(s.bodies[0]), s => s.bodies = Array(13), s => s.bodies = [],
    s => s.bodies[0].id = 'part"><geom/>', s => s.bodies[0].shape = 'box"/>',
    s => s.bodies[0].color = '<script>', s => s.bodies[0].mass = Infinity,
    s => s.bodies[0].friction = -1, s => s.bodies[0].yaw = NaN,
    s => s.bodies[0].position[2] = 0, s => s.bodies[3].size[0] = 1,
    s => s.bodies[4].size[2] = 0.1, s => s.bodies[1].fixed = 'false',
    s => s.target = 'railB', s => s.target = 'missing', s => s.action.body = 'railA',
    s => s.action.seconds = 0, s => s.action.seconds = 20, s => s.action.force = Array(3),
    s => s.action.type = 'remove', s => s.action.type = 'rotate', s => s.action = null,
    s => s.gravity = '9.81', s => s.duration = -1, s => s.goal.radius = 0,
    s => s.goal.center = [0,NaN], s => s.bodies = Array(3)
  ]) {
    const spec = rigidPreset()
    edit(spec)
    assert.ok(validateRigid(spec).length, edit.toString())
    await assert.rejects(simulateRigid(spec), RangeError)
  }
  assert.ok(validateRigid(null).length)
  assert.throws(() => rigidPreset('unknown'), RangeError)
})

test('initial contact is valid but penetration is rejected for every shape pair', () => {
  const spec = rigidPreset()
  const shapes = ['box','cylinder','sphere']
  for (const first of shapes) for (const second of shapes) {
    spec.bodies = [first,second].map((shape,i) => ({
      shape, id: i ? 'other' : 'part', position: [i*0.4,0,0.2], size: [0.4,0.4,0.4], mass: 1, friction: 0.6
    }))
    assert.deepEqual(validateRigid(spec), [])
    spec.bodies[1].position[0] -= 0.001
    assert.match(validateRigid(spec).join(' '), /overlaps/)
  }
  const bar = { shape: 'box', size: [1,0.1,0.1], yaw: 45, mass: 1, friction: 0.5 }
  spec.bodies = [{ ...bar, id: 'part', position: [0,0,0.05] }, { ...bar, id: 'other', position: [0,0.2,0.05] }]
  assert.deepEqual(validateRigid(spec), [])
  spec.bodies[1].yaw = -45
  assert.match(validateRigid(spec).join(' '), /overlaps/)
})
