import loadMujoco from './vendor/mujoco.mjs'

const MAX_DT = 0.002
const EPS = 1e-6
let runtime

export function rigidPreset(name = 'push') {
  const orange = '#ed713b', blue = '#468bbf', yellow = '#f0bd48', violet = '#926fce'
  function part(id, shape, size, position, color, fixed = false) {
    return { id, shape, size, position, color, fixed, yaw: 0, mass: 1, friction: 0.4 }
  }
  const base = { gravity: 9.81, duration: 2, target: 'part' }
  if (name === 'push') return {
    ...base,
    bodies: [
      part('part', 'box', [0.42,0.42,0.24], [-0.9,0,0.12], orange),
      part('railA', 'box', [2,0.1,0.15], [-0.1,0.48,0.075], blue, true),
      part('railB', 'box', [2,0.1,0.15], [-0.1,-0.48,0.075], blue, true),
      part('post', 'cylinder', [0.42,0.42,0.54], [-0.7,0.94,0.27], yellow),
      part('ball', 'sphere', [0.38,0.38,0.38], [0.9,-0.92,0.19], violet)
    ],
    action: { type: 'push', body: 'part', force: [15.6,0,0], seconds: 0.25 },
    goal: { center: [0.55,0], radius: 0.33 }
  }
  if (name === 'stack') return {
    ...base,
    bodies: [
      part('left', 'box', [0.42,0.56,0.68], [-0.58,0,0.34], blue, true),
      part('right', 'box', [0.42,0.56,0.68], [0.58,0,0.34], violet, true),
      part('beam', 'box', [1.9,0.6,0.14], [0,0,0.75], yellow),
      part('part', 'box', [0.38,0.38,0.38], [0.5,0,1.01], orange)
    ],
    action: { type: 'remove', body: 'right', force: [0,0,0], seconds: 0.25 },
    goal: { center: [1.1,0], radius: 0.4 }
  }
  if (name === 'drop') return {
    ...base,
    bodies: [
      part('part', 'sphere', [0.38,0.38,0.38], [0,0,1.49], orange),
      part('drum', 'cylinder', [0.72,0.72,0.6], [-0.39,0,0.3], blue, true),
      part('stop', 'box', [0.2,1,0.4], [1.3,0,0.2], yellow, true)
    ],
    action: { type: 'release', body: 'part', force: [0,0,0], seconds: 0.25 },
    goal: { center: [0.9,0], radius: 0.35 }
  }
  throw new RangeError('Unknown rigid-body preset')
}

const inRange = (x, min, max) => Number.isFinite(x) && x >= min && x <= max
function vector(v, n, limit) {
  if (!Array.isArray(v) || v.length !== n) return false
  for (let i = 0; i < n; i++) if (!inRange(v[i], -limit, limit)) return false
  return true
}
const yaw = body => (body.yaw ?? 0) * Math.PI / 180
const dot = (a,b) => a[0]*b[0] + a[1]*b[1]
function axes(body) {
  const c = Math.cos(yaw(body)), s = Math.sin(yaw(body))
  return [[c,s],[-s,c]]
}

// Before release every cylinder is upright and boxes have only yaw. For
// round shapes compare the centre to the nearest point on the other solid.
function overlaps(a, b) {
  if (b.shape === 'sphere' || (b.shape === 'cylinder' && a.shape === 'box')) [a,b] = [b,a]
  const delta = a.position.map((x,i) => x - b.position[i])
  const dz = Math.abs(delta[2]) - b.size[2]/2
  if (dz >= a.size[2]/2 - EPS) return false
  if (a.shape === 'box') {
    const u = axes(a), v = axes(b)
    const extent = (body, basis, axis) =>
      (Math.abs(dot(basis[0],axis))*body.size[0] + Math.abs(dot(basis[1],axis))*body.size[1])/2
    return [...u,...v].every(axis =>
      Math.abs(dot(delta,axis)) < extent(a,u,axis) + extent(b,v,axis) - EPS)
  }
  if (b.shape === 'sphere') return Math.hypot(...delta) < (a.size[0]+b.size[0])/2 - EPS
  const dxy = b.shape === 'box'
    ? Math.hypot(...axes(b).map((axis,i) => Math.max(0, Math.abs(dot(delta,axis)) - b.size[i]/2)))
    : Math.max(0, Math.hypot(delta[0],delta[1]) - b.size[0]/2)
  const distance = a.shape === 'sphere' ? Math.hypot(dxy, Math.max(0,dz)) : dxy
  return distance < a.size[0]/2 - EPS
}

export function validateRigid(spec) {
  const errors = []
  if (!inRange(spec?.gravity, 0, 30)) errors.push('Gravity must be 0–30 m/s².')
  if (!inRange(spec?.duration, 0.05, 10)) errors.push('Duration must be 0.05–10 seconds.')
  if (!vector(spec?.goal?.center, 2, 3) || !inRange(spec?.goal?.radius, 0.01, 3))
    errors.push('Goal coordinates must be within ±3 m and radius 0.01–3 m.')
  // Camera scenes can append up to 12 fixed terrain boxes to at most nine
  // marker, pillar and enclosure bodies. Preserve the 12-body editor limit.
  const cameraTerrain = Array.isArray(spec?.bodies) && spec.bodies.length > 12 &&
    spec.bodies.length <= 21 && spec.action?.type === 'release' &&
    Number.isInteger(spec.terrainBlockCount) && inRange(spec.terrainBlockCount, 1, 12) &&
    spec.bodies.length - spec.terrainBlockCount <= 9 &&
    spec.bodies.slice(-spec.terrainBlockCount).every((b,i) =>
      b?.fixed === true && b.shape === 'box' && b.id === 'terrainBlock'+i)
  if (!Array.isArray(spec?.bodies) || (!cameraTerrain && !inRange(spec.bodies.length, 1, 12)))
    return [...errors, 'Provide 1–12 bodies.']
  const { bodies, action } = spec
  const ids = new Map(), solids = []
  for (const [i,b] of bodies.entries()) {
    if (typeof b?.id !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(b.id)) {
      errors.push(`Body ${i+1} needs an ID starting with a letter, using up to 32 letters, digits, underscores or hyphens.`)
      continue
    }
    const id = b.id
    if (ids.has(id)) errors.push(`Duplicate body ID ${id}.`)
    ids.set(id,b)
    if (!inRange(b.mass, 0.05, 50)) errors.push(`${id} needs mass 0.05–50 kg.`)
    if (!inRange(b.friction, 0, 2)) errors.push(`${id} needs friction 0–2.`)
    if (b.fixed !== undefined && typeof b.fixed !== 'boolean') errors.push(`${id} needs a boolean fixed setting.`)
    if (b.color !== undefined && (typeof b.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(b.color)))
      errors.push(`${id} needs a color like #ed713b.`)
    if (!['box','sphere','cylinder'].includes(b.shape)) errors.push(`${id} needs a box, sphere or cylinder shape.`)
    else if (!vector(b.size, 3, 2) || b.size.some(x => x < 0.04))
      errors.push(`${id} dimensions must be 0.04–2 m.`)
    else if (b.shape !== 'box' && (b.size[0] !== b.size[1] || (b.shape === 'sphere' && b.size[0] !== b.size[2])))
      errors.push(`${id} needs equal diameters.`)
    else if (!vector(b.position, 3, 3) || b.position[2] < b.size[2]/2 - EPS)
      errors.push(`${id} must start on or above the floor with coordinates within ±3 m.`)
    else if (b.yaw !== undefined && !inRange(b.yaw, -360, 360)) errors.push(`${id} needs yaw within ±360 degrees.`)
    else {
      for (const other of solids) if (overlaps(b, other)) errors.push(`${id} overlaps ${other.id} at the start.`)
      solids.push(b)
    }
  }
  if (!ids.has(spec.target) || ids.get(spec.target).fixed) errors.push('Choose a movable target.')
  if (!['push','release','remove'].includes(action?.type)) return [...errors, 'Choose push, release or remove.']
  if ((action.type !== 'release' || action.body !== undefined) && !ids.has(action.body))
    errors.push('Choose an existing body for the action.')
  if (action.type === 'remove' && action.body === spec.target) errors.push('Cannot remove the target.')
  if (action.type === 'push') {
    if (ids.get(action.body)?.fixed) errors.push('Choose a movable body to push.')
    if (!vector(action.force, 3, 100)) errors.push('Each push force component must be within ±100 N.')
    if (!inRange(action.seconds, 0, spec.duration) || !action.seconds)
      errors.push('Push time must be positive and no longer than the simulation.')
  }
  return errors
}

function modelXML(bodies, gravity, dt) {
  // Body zero is the world. The remaining bodies follow the input array in
  // order, so no user-supplied names or other text need to enter the XML.
  const parts = bodies.map(b => {
    const half = b.size.map(x => x/2)
    const size = b.shape === 'sphere' ? [half[0]] : b.shape === 'cylinder' ? [half[0],half[2]] : half
    const angle = yaw(b)/2
    const color = (b.color||'#3986a0').slice(1).match(/../g).map(v=>parseInt(v,16)/255).join(' ')
    return `<body name="${b.id}" pos="${b.position.join(' ')}" quat="${Math.cos(angle)} 0 0 ${Math.sin(angle)}">
      ${b.fixed ? '' : '<freejoint/>'}
      <geom type="${b.shape}" size="${size.join(' ')}" mass="${b.mass}" rgba="${color} 1"
        priority="1" friction="${b.friction} 0.005 0.0001"/>
    </body>`
  })
  return `<mujoco>
    <option timestep="${dt}" gravity="0 0 ${-gravity}" integrator="Euler" cone="elliptic"/>
    <worldbody>
      <geom type="plane" size="0 0 0.05"/>
      ${parts.join('\n')}
    </worldbody>
  </mujoco>`
}

// Check the verdict from the exported coordinates independently of MuJoCo's
// final state. This verifies the measurement, not the integration itself.
export function replayRigid(spec, frames) {
  const point = frame => frame.poses.find(p => p.id === spec.target).position
  const [x,y,z] = point(frames[0]), [u,v,w] = point(frames.at(-1))
  const [cx,cy] = spec.goal.center
  const inside = (u-cx)**2 + (v-cy)**2 <= spec.goal.radius**2
  return { status: inside ? 'inside' : 'outside', displacement: Math.sqrt((u-x)**2 + (v-y)**2 + (w-z)**2) }
}

function run(mj, model, data, spec, bodies, steps, stepSeconds) {
  const { action, goal, duration } = spec
  const target = bodies.findIndex(b => b.id === spec.target)
  const forceIndex = (1 + bodies.findIndex(b => b.id === action.body)) * 6
  const frames = []
  let peakContacts = 0
  for (let i = 0; i <= steps; i++) {
    // step1 synchronizes world positions, orientations and contacts to t.
    mj.mj_step1(model, data)
    const t = i === steps ? duration : i * stepSeconds
    if (Math.abs(data.time - t) > 1e-7 || !data.qpos.every(Number.isFinite) || !data.qvel.every(Number.isFinite))
      throw new Error('Unstable rigid-body simulation')
    peakContacts = Math.max(peakContacts, data.ncon)
    if (i % 10 === 0 || i === steps) {
      const pos = data.xpos, quat = data.xquat
      const poses = bodies.map(({ id }, j) => ({
        id, position: Array.from(pos.subarray(3*j+3, 3*j+6)), quat: Array.from(quat.subarray(4*j+4, 4*j+8))
      }))
      frames.push({ t, poses, contacts: data.ncon })
    }
    if (i === steps) break
    if (action.type === 'push') {
      // Scale the final partial step to preserve the requested impulse.
      const fraction = Math.min(1, Math.max(0, (action.seconds - t)/stepSeconds))
      const force = data.xfrc_applied
      for (let j = 0; j < 3; j++) force[forceIndex+j] = action.force[j] * fraction
    }
    mj.mj_step2(model, data)
  }
  const offset = (target+1)*3
  const [x,y,z] = data.xpos.subarray(offset, offset+3)
  const [u,v,w] = bodies[target].position
  const displacement = Math.hypot(x-u,y-v,z-w)
  const goalDistance = Math.hypot(x-goal.center[0],y-goal.center[1])
  const status = goalDistance <= goal.radius ? 'inside' : 'outside'
  const replay = replayRigid(spec, frames)
  const verified = replay.status === status && Math.abs(replay.displacement - displacement) < 1e-9
  return { engine: 'MuJoCo ' + mj.mj_versionString(), steps, stepSeconds, frames,
    status, displacement, goalDistance, peakContacts, replay, verified }
}

export function rigidXML(spec) {
  const errors=validateRigid(spec)
  if(errors.length)throw new RangeError(errors.join(' '))
  const bodies=spec.bodies.filter(b=>spec.action.type!=='remove'||b.id!==spec.action.body)
  return modelXML(bodies,spec.gravity,spec.duration/Math.ceil(spec.duration/MAX_DT))
}

export async function simulateRigid(input) {
  const spec = structuredClone(input)
  const errors = validateRigid(spec)
  if (errors.length) throw new RangeError(errors.join(' '))
  const { action, gravity, duration } = spec
  const bodies = spec.bodies.filter(b => action.type !== 'remove' || b.id !== action.body)
  const steps = Math.ceil(duration/MAX_DT), dt = duration/steps
  const mj = await (runtime ??= loadMujoco())
  const model = mj.MjModel.from_xml_string(modelXML(bodies, gravity, dt))
  let data
  try {
    data = new mj.MjData(model)
    return run(mj, model, data, spec, bodies, steps, dt)
  } finally {
    data?.delete()
    model.delete()
  }
}
