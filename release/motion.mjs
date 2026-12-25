import { path, validate } from './engine.mjs'
import loadMujoco from './vendor/mujoco.mjs'

const DT = 0.01 // seconds
const MASS = 10 // kg
const ACCEL = 4 // m/s², vector limit
const INSET = 0.05 // cells per edge
const POSITION_TOLERANCE = 0.02 // cells
const SPEED_TOLERANCE = 0.1 // cells/s
const MAX_STEPS = 30000
let runtime

// All arithmetic in the XML is in metres. Slide coordinates are the body centre.
function modelXML({ width, height, cell, robot, walls }) {
  function box(x, y, w, h) {
    return `<geom type="box" pos="${(x+w/2)*cell} ${(y+h/2)*cell} 0"
      size="${w*cell/2} ${h*cell/2} 0.1"/>`
  }
  const half = (robot / 2 - INSET) * cell
  return `<mujoco>
    <option timestep="${DT}" gravity="0 0 0" integrator="Euler"/>
    <worldbody>
      ${box(-1, 0, 1, height)} ${box(width, 0, 1, height)}
      ${box(0, -1, width, 1)} ${box(0, height, width, 1)}
      ${walls.map(([x,y]) => box(x, y, 1, 1)).join('\n')}
      <body name="cart">
        <joint type="slide" axis="1 0 0"/>
        <joint type="slide" axis="0 1 0"/>
        <geom type="box" size="${half} ${half} 0.1" mass="${MASS}"/>
      </body>
    </worldbody>
  </mujoco>`
}

function corners(route) {
  return route.filter(([x, y], i) => !i || i === route.length - 1 ||
    route[i-1][0] + route[i+1][0] !== 2*x || route[i-1][1] + route[i+1][1] !== 2*y)
}

// Replay uses the top-left anchor. Expand each obstacle by the cart's footprint
// and intersect a line segment with the resulting open rectangle (slab test).
function sweep(w, [x,y], [u,v]) {
  const far = w.robot - INSET
  if (Math.min(x,u) < -INSET || Math.max(x,u) > w.width - far ||
      Math.min(y,v) < -INSET || Math.max(y,v) > w.height - far) return 'boundary'
  for (const [a,b] of w.walls) {
    const left = a - far, right = a + 1 - INSET
    const top = b - far, bottom = b + 1 - INSET
    if (Math.max(x,u) <= left || Math.min(x,u) >= right ||
        Math.max(y,v) <= top || Math.min(y,v) >= bottom) continue
    const tx1 = x === u ? -Infinity : (left - x) / (u - x)
    const tx2 = x === u ? Infinity : (right - x) / (u - x)
    const ty1 = y === v ? -Infinity : (top - y) / (v - y)
    const ty2 = y === v ? Infinity : (bottom - y) / (v - y)
    const enter = Math.max(0, Math.min(tx1,tx2), Math.min(ty1,ty2))
    const leave = Math.min(1, Math.max(tx1,tx2), Math.max(ty1,ty2))
    if (enter < leave) return [a,b]
  }
  return null
}

// A missing route has no physics trace. Independently check connectivity with
// depth-first search over swept legal moves, without using the planner.
function reachable(w) {
  const stack = [w.start], seen = new Set([String(w.start)])
  while (stack.length) {
    const [x,y] = stack.pop()
    if (x === w.goal[0] && y === w.goal[1]) return true
    for (const p of [[x+1,y],[x-1,y],[x,y+1],[x,y-1]]) {
      if (seen.has(String(p)) || sweep(w, [x,y], p)) continue
      seen.add(String(p))
      stack.push(p)
    }
  }
  return false
}

export function replay(w, trace) {
  if (!trace.length) return { status: reachable(w) ? 'missing-trace' : 'no-route' }
  const [x0,y0] = trace[0]
  if (Math.hypot(x0 - w.start[0], y0 - w.start[1]) > 1e-8) return { status: 'invalid-start' }
  for (let i = 0; i < trace.length; i++) {
    if (!trace[i].every(Number.isFinite)) return { status: 'invalid-sample', index: i }
    const obstacle = sweep(w, trace[Math.max(i - 1, 0)], trace[i])
    if (obstacle) return { status: 'collision', index: i, obstacle }
  }
  const [x,y] = trace.at(-1), [u,v] = trace.at(-2) ?? trace[0]
  const terminalSpeed = Math.hypot(u - x, v - y) / DT
  const goalError = Math.hypot(x - w.goal[0], y - w.goal[1])
  const arrived = goalError <= POSITION_TOLERANCE && terminalSpeed <= SPEED_TOLERANCE
  return { status: arrived ? 'success' : 'timeout', terminalSpeed, goalError }
}

function run(mj, model, data, w, route, policy, speed) {
  const { cell, robot, start } = w
  const trace = []
  const pos = data.qpos, vel = data.qvel, force = data.qfrc_applied
  pos[0] = (start[0] + robot/2) * cell
  pos[1] = (start[1] + robot/2) * cell
  let target = 1, peakSpeed = 0, status = 'timeout'
  for (let step = 0; step <= MAX_STEPS; step++) {
    // Check contacts at the position being recorded, before integration.
    mj.mj_step1(model, data)
    const x = pos[0] / cell - robot/2, y = pos[1] / cell - robot/2
    const currentSpeed = Math.hypot(...vel) / cell
    if (!Number.isFinite(x + y + currentSpeed) || Math.abs(data.time - step * DT) > 1e-7) {
      throw new Error('Unstable MuJoCo state')
    }
    trace.push([x,y])
    peakSpeed = Math.max(peakSpeed, currentSpeed)
    if (data.ncon) {
      status = 'collision'
      break
    }
    const dx = route[target][0] - x, dy = route[target][1] - y
    const distance = Math.hypot(dx,dy)
    const settled = distance <= POSITION_TOLERANCE && currentSpeed <= SPEED_TOLERANCE
    if (target === route.length - 1 && settled) {
      status = 'success'
      break
    }
    if (step === MAX_STEPS) break
    // A proportional approach speed can demand more braking than the motors
    // provide. The turn-aware controller also budgets for stopping distance.
    const metres = distance * cell
    let command = Math.min(speed * cell, 5 * metres)
    if (policy === 'turn-aware') command = Math.min(command, Math.sqrt(2 * 0.6 * ACCEL * metres))
    const gain = distance ? command / distance : 0
    const ax = (dx * gain - vel[0]) / 0.04, ay = (dy * gain - vel[1]) / 0.04
    const scale = MASS * Math.min(1, ACCEL / Math.hypot(ax,ay))
    force[0] = scale * ax
    force[1] = scale * ay
    // Do not miss a waypoint entirely if a fast step crossed its end plane.
    const passed = dx * (route[target][0] - route[target-1][0]) +
      dy * (route[target][1] - route[target-1][1]) <= 0
    if (target < route.length - 1 && (distance <= POSITION_TOLERANCE || passed)) target++
    mj.mj_step2(model, data)
  }
  const check = replay(w, trace)
  return {
    status, seconds: (trace.length - 1) / (1 / DT), trace, peakSpeed,
    contactCount: data.ncon, replay: check,
    replayAgrees: check.status === status && (status !== 'collision' || check.index === trace.length - 1)
  }
}

export async function simulate(world, { policy = 'planned', speed = 2 } = {}) {
  if (!['direct','planned','turn-aware'].includes(policy)) throw new RangeError('Unknown motion policy')
  if (!Number.isFinite(speed) || speed < 0.5 || speed > 12) throw new RangeError('Speed must be 0.5–12 cells/s')
  const w = structuredClone(world)
  const errors = validate(w)
  if (errors.length) throw new RangeError(errors.join(' '))
  const route = policy === 'direct' ? [w.start, w.goal] : corners(path(w))
  const settings = { policy, speed, stepSeconds: DT, route }
  if (!route.length) {
    const check = replay(w, [])
    return {
      ...settings, engine: null, status: 'no-route', seconds: 0, trace: [],
      peakSpeed: 0, contactCount: 0, replay: check, replayAgrees: check.status === 'no-route'
    }
  }
  const mj = await (runtime ??= loadMujoco())
  const model = mj.MjModel.from_xml_string(modelXML(w))
  let data
  try {
    data = new mj.MjData(model)
    return { ...settings, engine: 'MuJoCo ' + mj.mj_versionString(), ...run(mj, model, data, w, route, policy, speed) }
  } finally {
    data?.delete()
    model.delete()
  }
}
