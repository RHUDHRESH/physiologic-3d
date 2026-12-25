// All public data is JSON-compatible. No clock, network or global random state.
export const families = Object.freeze({
  route: 'Reachability', distance: 'Shortest distance', sizing: 'Robot clearance',
  visibility: 'Line of sight', capacity: 'Pallet capacity', groups: 'Obstacle groups',
  placement: 'Pallet fit'
})
const names = Object.keys(families)

export function preset(name = 'warehouse') {
  const barrier = (x, n, ...gap) => Array.from({length: n}, (_, y) => [x, y])
    .filter(([, y]) => !gap.includes(y))
  const world = {width: 14, height: 10, cell: 0.5, robot: 1,
    start: [1, 4], goal: [12, 4], pallet: [2, 2], walls: []}
  switch (name) {
    case 'blank': return world
    case 'warehouse': return {...world, walls: [
      ...barrier(7, 10, 4), [2, 1], [3, 1], [4, 1], [2, 7], [3, 7], [4, 7],
      [10, 1], [10, 2], [10, 6], [10, 7], [10, 8]
    ]}
    case 'assembly': return {...world, width: 12, start: [1, 1], goal: [10, 8],
      walls: [...barrier(4, 10, 8), ...barrier(8, 10, 1)]}
    case 'inspection': return {...world, robot: 2, cell: 0.25, start: [1, 1], goal: [11, 6],
      pallet: [3, 2], walls: [...barrier(6, 10, 4, 5), [3, 6], [3, 7], [9, 3], [9, 4]]}
    case 'sorting': return {...world, width: 16, height: 12, start: [1, 9], goal: [12, 1],
      pallet: [3, 2], walls: [3, 7, 11].flatMap(x => [2, 5, 8].flatMap(y => [[x, y], [x + 1, y]]))}
    default: throw new RangeError('Unknown preset')
  }
}

const integer = (x, min, max) => Number.isInteger(x) && x >= min && x <= max
const pair = p => Array.isArray(p) && p.length === 2
const inside = ([x, y], [a, b], w, h) => x >= a && y >= b && x < a + w && y < b + h
const reserved = (w, p) => [w.start, w.goal].some(a => inside(p, a, w.robot, w.robot))

export function validate(w) {
  if (!w || typeof w !== 'object') return ['Expected a grid description.']
  const errors = []
  const {width, height, cell, robot, start, goal, pallet, walls} = w
  if (!integer(width, 2, 40) || !integer(height, 2, 40))
    errors.push('Grid dimensions must be integers from 2 to 40.')
  if (!(Number.isFinite(cell) && cell >= 0.001 && cell <= 100 && +cell.toFixed(3) === cell))
    errors.push('Cell size must be 0.001 to 100 meters with up to three decimal places.')
  if (!pair(pallet) || !integer(pallet[0], 1, 40) || !integer(pallet[1], 1, 40))
    errors.push('Pallet sides must be integers from 1 to 40.')
  if (!Array.isArray(walls)) errors.push('Walls must be an array of [x,y] cells.')
  if (errors.length) return errors
  if (!integer(robot, 1, Math.min(width, height))) return ['Robot side must be a positive whole number of cells that fits the room.']
  const fits = (p, s) => pair(p) && integer(p[0], 0, width - s) && integer(p[1], 0, height - s)
  if (!fits(start, robot)) errors.push('Start footprint extends outside the grid or has invalid coordinates.')
  if (!fits(goal, robot)) errors.push('Goal footprint extends outside the grid or has invalid coordinates.')
  if (errors.length) return errors
  if (Math.abs(start[0] - goal[0]) < robot && Math.abs(start[1] - goal[1]) < robot)
    errors.push('Start and goal footprints overlap.')
  const seen = new Set()
  for (const p of walls) {
    if (!fits(p, 1)) return errors.concat('Every obstacle must be an integer [x,y] cell inside the grid.')
    if (reserved(w, p)) return errors.concat('Obstacle at ' + p + ' overlaps the start or goal.')
    if (seen.has(String(p))) return errors.concat('Duplicate obstacle at ' + p + '.')
    seen.add(String(p))
  }
  return errors
}

function check(w, family = 'route') {
  const errors = validate(w)
  if (errors.length) throw new RangeError(errors.join(' '))
  if (!names.includes(family)) throw new RangeError('Unknown task family')
}

// Generator: summed-area table for constant-time rectangular occupancy tests.
function clearance({width, height, walls}) {
  const stride = width + 1
  const sums = new Uint16Array(stride * (height + 1))
  for (const [x, y] of walls) sums[(y + 1) * stride + x + 1] = 1
  for (let i = stride + 1; i < sums.length; i++) {
    if (i % stride) sums[i] += sums[i - stride] + sums[i - 1] - sums[i - stride - 1]
  }
  return (x, y, a, b) => {
    if (x < 0 || y < 0 || x + a > width || y + b > height) return false
    const top = y * stride + x, bottom = top + b * stride
    return sums[bottom + a] - sums[bottom] === sums[top + a] - sums[top]
  }
}

const directions = [[1,0], [0,1], [-1,0], [0,-1]]
function bfs({width, height, start, goal}, clear, side) {
  if (!clear(...start, side, side) || !clear(...goal, side, side)) return []
  const id = ([x, y]) => y * width + x
  const parent = new Int16Array(width * height).fill(-1)
  const queue = [id(start)]
  parent[queue[0]] = -2
  const target = id(goal)
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i]
    if (k === target) {
      const result = []
      for (let j = k; j >= 0; j = parent[j]) result.push([j % width, Math.floor(j / width)])
      return result.reverse()
    }
    for (const [dx, dy] of directions) {
      const x = k % width + dx, y = Math.floor(k / width) + dy, next = y * width + x
      if (parent[next] === -1 && clear(x, y, side, side)) {
        parent[next] = k
        queue.push(next)
      }
    }
  }
  return []
}

export function path(w) {
  check(w)
  return bfs(w, clearance(w), w.robot)
}

function largest(w, clear) {
  let low = 0, high = Math.min(w.width, w.height)
  while (low < high) {
    const side = Math.ceil((low + high) / 2)
    if (bfs(w, clear, side).length) low = side
    else high = side - 1
  }
  return low
}

function touchesRay({start, goal, robot}, cell) {
  // Parametric clipping against both closed intervals. Tangencies block sight.
  let enter = 0, leave = 1
  for (let axis = 0; axis < 2; axis++) {
    const v = goal[axis] - start[axis], d = cell[axis] - start[axis] - robot / 2
    if (!v) {
      if (d > 0 || d < -1) return false
    } else {
      const a = d / v, b = (d + 1) / v
      enter = Math.max(enter, Math.min(a, b))
      leave = Math.min(leave, Math.max(a, b))
    }
  }
  return enter <= leave
}

function components({walls}) {
  const remaining = new Set(walls.map(String))
  let count = 0
  for (const p of walls) {
    if (!remaining.delete(String(p))) continue
    count++
    const stack = [p]
    while (stack.length) {
      const [x, y] = stack.pop()
      for (const [dx, dy] of directions) {
        const q = [x + dx, y + dy]
        if (remaining.delete(String(q))) stack.push(q)
      }
    }
  }
  return count
}

function slots({width, height, pallet: [a, b]}, clear) {
  let count = 0
  for (let y = 0; y + b <= height; y += b)
    for (let x = 0; x + a <= width; x += a) count += Number(clear(x, y, a, b))
  return count
}

// Independent verifier: square-size DP over raw wall pixels. A* from goal to start
// checks move count, while a descending union sweep checks the widest path.
function verify(w) {
  const {width: n, height: h, start, goal, robot, pallet: [a, b], walls} = w
  const size = n * h
  const side = new Int16Array(size)
  for (const [x, y] of walls) side[y*n + x] = -1
  for (let k = size - 1; k >= 0; k--) {
    side[k] = side[k] === -1 ? 0 : (k % n === n-1 || k >= size-n) ? 1 :
      1 + Math.min(side[k+1], side[k+n], side[k+n+1])
  }
  const from = goal[1]*n + goal[0], to = start[1]*n + start[0]
  function moves() {
    const cost = new Int16Array(size).fill(32767)
    const buckets = []
    function visit(k, g) {
      if (side[k] >= robot && g < cost[k]) {
        cost[k] = g
        const f = g + Math.abs(k % n - start[0]) + Math.abs(Math.floor(k/n) - start[1])
        ;(buckets[f] ??= []).push(k)
      }
    }
    visit(from, 0)
    for (let f = 0; f < buckets.length; f++) {
      while (buckets[f]?.length) {
        const k = buckets[f].pop()
        if (k === to) return cost[k]
        if (k % n) visit(k-1, cost[k]+1)
        if (k % n < n-1) visit(k+1, cost[k]+1)
        visit(k-n, cost[k]+1)
        visit(k+n, cost[k]+1)
      }
    }
    return -1
  }
  const parent = Int16Array.from(side, (_, i) => i)
  function find(k) {
    while (k !== parent[k]) k = parent[k] = parent[parent[k]]
    return k
  }
  function join(x, y) { parent[find(x)] = find(y) }
  const levels = Array.from({length: Math.min(n, h) + 1}, () => [])
  side.forEach((r, k) => levels[r].push(k))
  for (const k of levels[0]) {
    if (k % n && side[k-1] === 0) join(k, k-1)
    if (side[k-n] === 0) join(k, k-n)
  }
  const groups = new Set(levels[0].map(find)).size
  let sizing = levels.length - 1
  for (; sizing > 0; sizing--) {
    for (const k of levels[sizing]) {
      if (k % n && side[k-1] >= sizing) join(k, k-1)
      if (k % n < n-1 && side[k+1] >= sizing) join(k, k+1)
      if (side[k-n] >= sizing) join(k, k-n)
      if (side[k+n] >= sizing) join(k, k+n)
    }
    if (find(from) === find(to)) break
  }
  const [gx, gy] = goal
  const occupied = new Set()
  let placement = gx+a <= n && gy+b <= h, visibility = true
  for (const [x, y] of walls) {
    const col = Math.floor(x/a), row = Math.floor(y/b)
    if ((col+1)*a <= n && (row+1)*b <= h) occupied.add(row*n + col)
    if (x >= gx && x-gx < a && y >= gy && y-gy < b) placement = false
    // Separating axes of segment and unit square: x, y, and segment normal.
    const dx = gx - start[0], dy = gy - start[1]
    const u = 2*x + 1 - robot - start[0] - gx, v = 2*y + 1 - robot - start[1] - gy
    if (Math.abs(u) <= Math.abs(dx)+1 && Math.abs(v) <= Math.abs(dy)+1 &&
        Math.abs(u*dy-v*dx) <= Math.abs(dx)+Math.abs(dy)) visibility = false
  }
  const steps = moves()
  return {route: steps >= 0, distance: steps, sizing, visibility,
    capacity: Math.floor(n/a)*Math.floor(h/b) - occupied.size, groups, placement}
}

function prompts(w) {
  const move = 'Move one cell up, down, left or right per step. Keep the whole square in bounds and off obstacle cells. Start and goal mark its top-left cell.'
  const robot = w.robot + ' by ' + w.robot
  const pallet = w.pallet[0] + ' wide by ' + w.pallet[1] + ' high'
  return {
    route: 'Can the ' + robot + ' cell robot reach the goal from start? ' + move + ' Answer yes or no.',
    distance: 'How far must the ' + robot + ' cell robot travel on a shortest route from start to goal? ' + move + ' Each step is ' + w.cell + ' m. Answer in meters as a number or impossible.',
    sizing: 'What is the largest square robot side in whole cells that can travel from start to goal? ' + move + ' Ignore the drawn robot size. Answer 0 if none.',
    visibility: 'Is the straight line between the centers of the ' + robot + ' cell start and goal footprints clear? Touching any obstacle edge or corner blocks sight. Answer yes or no.',
    capacity: 'Starting at the top left, tile the grid in fixed slots of ' + pallet + ' cells. How many whole slots can each hold one pallet without covering obstacles? Ignore start, goal and robot. Answer with an integer.',
    groups: 'How many distinct groups of obstacle cells are on the grid? Connect cells sharing an edge only. Ignore the room boundary and all markers. Answer with an integer.',
    placement: 'Can one pallet ' + pallet + ' cells fit with its top-left cell on the goal anchor, extending right and down? Stay in bounds and off obstacles. Ignore the robot and markers. Answer yes or no.'
  }
}

function measure(w, family, clear = clearance(w), route) {
  switch (family) {
    case 'route': return (route ?? bfs(w, clear, w.robot)).length > 0
    case 'distance': return (route ?? bfs(w, clear, w.robot)).length - 1
    case 'sizing': return largest(w, clear)
    case 'visibility': return !w.walls.some(p => touchesRay(w, p))
    case 'capacity': return slots(w, clear)
    case 'groups': return components(w)
    case 'placement': return clear(...w.goal, ...w.pallet)
  }
}

function answer(w, family, value) {
  if (family === 'distance') return value < 0 ? 'impossible' : String(value * Math.round(w.cell * 1000) / 1000)
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  return String(value)
}

export function tasks(w) {
  check(w)
  const clear = clearance(w), route = bfs(w, clear, w.robot)
  const questions = prompts(w), reference = verify(w)
  return names.map(family => {
    const raw = measure(w, family, clear, route)
    return {family, question: questions[family], answer: answer(w, family, raw), verified: raw === reference[family]}
  })
}

function copy(w, walls = w.walls) {
  return {width: w.width, height: w.height, cell: w.cell, robot: w.robot, start: [...w.start],
    goal: [...w.goal], pallet: [...w.pallet], walls: walls.map(p => [...p])}
}

function editable(w) {
  const cells = []
  for (let y = 0; y < w.height; y++) for (let x = 0; x < w.width; x++)
    if (!reserved(w, [x, y])) cells.push([x, y])
  const center = ([x, y]) => Math.abs(x - w.width/2) + Math.abs(y - w.height/2)
  return cells.sort((a, b) => center(a) - center(b))
}

function toggle(w, p) {
  const walls = w.walls.filter(q => q[0] !== p[0] || q[1] !== p[1])
  if (walls.length === w.walls.length) walls.push(p)
  return {...w, walls}
}

function flip(w, family, candidates) {
  const before = measure(w, family)
  const occupied = new Set(w.walls.map(String))
  let witness
  if (['route', 'distance', 'sizing'].includes(family)) {
    const side = family === 'sizing' ? before : w.robot
    witness = new Set()
    if (side) for (const [x, y] of bfs(w, clearance(w), side))
      for (let a = x; a < x+side; a++) for (let b = y; b < y+side; b++) witness.add(a + ',' + b)
  }
  for (const p of candidates) {
    // An added obstacle outside a witness cannot break it. Removing a wall can
    // shorten a distance or improve clearance even if a route already exists.
    if (witness && !occupied.has(String(p)) && !witness.has(String(p))) continue
    if (family === 'route' && before && occupied.has(String(p))) continue
    if (family === 'visibility' && !touchesRay(w, p)) continue
    if (family === 'placement' && !inside(p, w.goal, ...w.pallet)) continue
    const trial = toggle(w, p)
    const after = measure(trial, family)
    if (after !== before && verify(w)[family] === before && verify(trial)[family] === after)
      return {world: copy(trial), cell: [...p], before: answer(w, family, before), after: answer(w, family, after)}
  }
  return null
}

export function counterfactual(w, family = 'route') {
  check(w, family)
  return flip(w, family, editable(w))
}

function stream(key) {
  // FNV-1a initializes Mulberry32. Public handles use a separate stream.
  let state = 2166136261
  for (let i = 0; i < key.length; i++) state = Math.imul(state ^ key.charCodeAt(i), 16777619)
  return () => {
    state = (state + 0x6D2B79F5) | 0
    let z = Math.imul(state ^ state >>> 15, 1 | state)
    z ^= z + Math.imul(z ^ z >>> 7, 61 | z)
    return (z ^ z >>> 14) >>> 0
  }
}

function changes(w, pool, count, random) {
  const candidates = pool.slice()
  const cells = new Set(w.walls.map(String))
  for (let i = 0; i < count; i++) {
    const j = i + random() % (pool.length - i)
    const key = String(candidates[j])
    if (!cells.delete(key)) cells.add(key)
    candidates[j] = candidates[i]
  }
  return copy(w, Array.from(cells, s => s.split(',').map(Number)))
}

const layout = w => w.walls.map(([x,y]) => y*w.width+x).sort((a,b) => a-b).join(',')

function vary(w, random) {
  const {width, height} = w
  const robot = 1 + random() % Math.min(3, width, height, Math.floor(Math.max(width, height) / 2))
  const cell = Math.max(0.001, Math.min(100, Math.round(w.cell * (500 + random() % 1001)) / 1000))
  const pallet = [1 + random() % Math.min(4, width), 1 + random() % Math.min(4, height)]
  const anchors = []
  for (let y = 0; y + robot <= height; y++) for (let x = 0; x + robot <= width; x++) anchors.push([x,y])
  const start = anchors[random() % anchors.length]
  const goals = anchors.filter(([x,y]) => Math.abs(x - start[0]) >= robot || Math.abs(y - start[1]) >= robot)
  if (!goals.length) return {...w, cell, pallet}
  const world = {...w, robot, cell, pallet, start, goal: goals[random() % goals.length]}
  return {...world, walls: w.walls.filter(p => !reserved(world, p))}
}

// For monotone answers, find two consecutive prefixes of a shuffled sequence
// of additions or removals on opposite sides of a change. Only for batches.
function boundary(w, family, pool, random) {
  if (family === 'groups') return null
  const initial = measure(w, family)
  const present = new Set(w.walls.map(String))
  for (const adding of [true, false]) {
    const edits = pool.filter(p => present.has(String(p)) !== adding)
    for (let i = edits.length - 1; i > 0; i--) {
      const j = random() % (i + 1)
      const tmp = edits[i]
      edits[i] = edits[j]
      edits[j] = tmp
    }
    const prefix = n => adding ? {...w, walls: w.walls.concat(edits.slice(0,n))}
      : {...w, walls: edits.slice(n)}
    if (!edits.length || measure(prefix(edits.length), family) === initial) continue
    let low = 0, high = edits.length
    while (low + 1 < high) {
      const mid = (low + high) >> 1
      if (measure(prefix(mid), family) === initial) low = mid
      else high = mid
    }
    const base = copy(prefix(low))
    const change = flip(base, family, [edits[low]])
    if (change) return {base, change}
  }
  return null
}

export function generate(w, {mode = 'standard', family = 'route', seed = 42, count = 1, editBudget} = {}) {
  check(w, family)
  if (!['standard','multi','counterfactual','targeted','variation'].includes(mode)) throw new RangeError('Unknown generation mode')
  if (!integer(count, 1, 1000)) throw new RangeError('Count must be an integer from 1 to 1000')
  if (typeof seed !== 'string' && !Number.isFinite(seed)) throw new RangeError('Seed must be a number or string')
  const paired = mode === 'counterfactual', focus = mode === 'targeted'
  const pool = editable(w), seen = new Set(), rows = [], rejected = []
  const random = stream(String(seed))
  const handles = stream(JSON.stringify([String(seed), mode, family, copy(w, []), layout(w)]))
  const id = () => handles().toString(16).padStart(8,'0') + handles().toString(16).padStart(8,'0')
  let attempts = 0, accepted = 0, pivot = null, firstAnswer
  const reject = reason => rejected.push({attempt: attempts, reason})
  if (editBudget !== undefined && !integer(editBudget,1,100)) throw Error('Use an edit budget of 1 to 100 cells.')
  const maxEdits = editBudget ?? Math.max(3, Math.ceil(pool.length / 12))
  const limit = Math.min(20 * count + 12, count + 400)
  while (accepted < count && attempts < limit) {
    attempts++
    const edits = Math.min(pool.length, 1 + random() % maxEdits)
    let base = attempts === 1 ? copy(w) : changes(w, pool, edits, random)
    if (attempts > 1 && mode === 'variation') base = vary(base, random)
    let worlds = [base], cell
    if (paired || focus) {
      let change = flip(base, family, attempts === 1 ? pool : pivot ? [pivot] : [])
      if (!change && attempts > 1) {
        const found = family === 'groups' ? {base, change: flip(base, family, pool)}
          : boundary(base, family, pool, random)
        if (found) ({base, change} = found)
      }
      if (!change) {
        reject('No verified answer change among the tested single-cell edits.')
        if (attempts > 1 && family !== 'groups') break
        continue
      }
      cell = pivot = change.cell
      firstAnswer ??= change.before
      if (paired) worlds = [base, change.world]
      else {
        const binary = ['route','visibility','placement'].includes(family)
        const useOther = binary ? (change.before === firstAnswer) === Boolean(accepted % 2) : Boolean(accepted % 2)
        worlds = [useOther ? change.world : base]
      }
    }
    if (worlds.some(world => seen.has(layout(world)))) {
      reject('Duplicate obstacle layout.')
      continue
    }
    const pairId = paired ? id() : undefined
    const batch = worlds.map(world => {
      const all = tasks(world)
      const selected = mode === 'multi' || mode === 'variation' ? all : all.filter(t => t.family === family)
      return {id: id(), world, tasks: selected.map(t => ({id: id(), ...t})),
        ...(paired ? {pairId} : {}), ...(cell ? {cell: [...cell]} : {})}
    })
    if (batch.some(row => row.tasks.some(t => !t.verified))) {
      reject('Independent check disagreed.')
      continue
    }
    for (const row of batch) {
      seen.add(layout(row.world))
      rows.push(row)
    }
    accepted++
  }
  return {rows, rejected, attempts, accepted, requested: count, mode, family, seed}
}
