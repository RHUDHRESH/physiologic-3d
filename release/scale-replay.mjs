// Independent two-axis semi-implicit Euler integration. No producer or MuJoCo imports.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { Worker, isMainThread, parentPort, workerData, threadId } from 'node:worker_threads'
import { gzipSync, gunzipSync } from 'node:zlib'

const rates = [100, 200, 400]
const families = ['warehouse', 'assembly', 'inspection', 'sorting']
const policies = ['direct', 'planned', 'turn-aware']
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const code = sha(readFileSync(new URL(import.meta.url)))
const point = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
const wallName = p => 'wall(' + p.join(',') + ')'

function integrate(world, ep, hz) {
  const { cell, width, height, walls, robot } = world
  const { route, speed, trace, policy } = ep
  const dt = 1 / hz, stride = hz / 100
  const offset = robot / 2, half = offset - 0.05, reach = half + 0.5
  const wx = Float64Array.from(walls, p => p[0] + 0.5)
  const wy = Float64Array.from(walls, p => p[1] + 0.5)
  let cx = (world.start[0] + offset) * cell, cy = (world.start[1] + offset) * cell
  let vx = 0, vy = 0, peak = 0, target = 1, closest = Infinity
  let matched = 0, maxError2 = 0
  const braking = policy === 'turn-aware'
  for (let step = 0; ; step++) {
    const u = cx / cell, v = cy / cell, x = u - offset, y = v - offset
    // The reference trace contributes only to the running comparison.
    if (step % stride === 0 && matched < trace.length) {
      const sample = trace[matched++]
      const ex = x - sample[0], ey = y - sample[1]
      maxError2 = Math.max(maxError2, ex * ex + ey * ey)
    }
    const current = Math.sqrt(vx * vx + vy * vy) / cell
    peak = Math.max(peak, current)
    const boundary = Math.min(u, v, width - u, height - v) - half
    let gap = boundary, nearest = -1
    for (let i = 0; i < wx.length; i++) {
      const gx = Math.abs(u - wx[i]) - reach
      if (gx >= gap) continue
      const gy = Math.abs(v - wy[i]) - reach
      if (gy < gap) {
        gap = Math.max(gx, gy)
        nearest = i
      }
    }
    closest = Math.min(gap, closest)
    const tx = route[target][0], ty = route[target][1]
    const dx = tx - x, dy = ty - y, distance = Math.sqrt(dx * dx + dy * dy)
    const last = target === route.length - 1
    const arrived = last && distance <= 0.02 && current <= 0.1
    if (gap < 0 || arrived || step === 300 * hz) {
      const contacts = []
      if (boundary < 0) contacts.push('boundary')
      if (gap < 0) {
        for (let i = 0; i < wx.length; i++) {
          if (Math.abs(u - wx[i]) < reach && Math.abs(v - wy[i]) < reach)
            contacts.push(wallName(walls[i]))
        }
      }
      assert([x,y,peak,closest,maxError2].every(Number.isFinite))
      return {
        status: gap < 0 ? 'collision' : arrived ? 'success' : 'timeout',
        seconds: step / hz, peak_cells_s: peak,
        first_contact: gap >= 0 ? '' : nearest < 0 ? 'boundary' : wallName(walls[nearest]),
        contacts_at_stop: contacts.join('|'), min_gap_m: closest * cell,
        final_x: x, final_y: y, matched, max_error_cells: Math.sqrt(maxError2),
        max_error_m: Math.sqrt(maxError2) * cell,
      }
    }
    const metres = distance * cell
    let requested = Math.min(speed * cell, 5 * metres)
    if (braking) requested = Math.min(requested, Math.sqrt(4.8 * metres))
    const gain = distance ? requested / distance : 0
    const ax = (dx * gain - vx) / 0.04, ay = (dy * gain - vy) / 0.04
    const norm = Math.sqrt(ax * ax + ay * ay)
    const forceScale = 10 * (norm > 4 ? 4 / norm : 1)
    // Even on a waypoint crossing the current force uses the old target.
    const previous = route[target - 1]
    if (!last && (distance <= 0.02 || dx * (tx - previous[0]) + dy * (ty - previous[1]) <= 0)) target++
    vx += (ax * forceScale / 10) * dt
    vy += (ay * forceScale / 10) * dt
    cx += vx * dt
    cy += vy * dt
  }
}

function compare({ spec, layouts, episodes }) {
  const worlds = new Map(layouts.map(l => [l.id, l.world]))
  assert(families.includes(spec.family) && worlds.size === 100 && layouts.length === 100 && episodes.length === 900)
  for (const w of worlds.values()) {
    assert([w.width,w.height,w.robot,w.cell].every(x => Number.isFinite(x) && x > 0) && w.walls.every(point))
  }
  const trials = new Set()
  return episodes.map(ep => {
    const { id, layout, policy, speed, route, trace, replay } = ep
    const w = worlds.get(layout), trial = JSON.stringify([layout, policy, speed])
    assert(w && policies.includes(policy) && [2,6,12].includes(speed) && !trials.has(trial), trial)
    trials.add(trial)
    assert(route.length >= 2 && route.every(point))
    assert.deepEqual(route[0], w.start)
    assert.deepEqual(route.at(-1), w.goal)
    assert(trace.length && trace.every(point) && Number.isFinite(ep.peakSpeed))
    assert(ep.stepSeconds === 0.01 && ep.seconds === (trace.length - 1) / 100)
    assert(['success','collision','timeout'].includes(ep.status))
    const row = { family: spec.family, id, layout, policy, speed, cell_m: w.cell, robot: w.robot,
      reference: ep.status, reference_seconds: ep.seconds, reference_peak_cells_s: ep.peakSpeed }
    for (const hz of rates) row[hz] = integrate(w, ep, hz)
    row.replay_status = replay.status
    row.replay_index = replay.index ?? null
    row.replay_obstacle = Array.isArray(replay.obstacle) ? wallName(replay.obstacle) : replay.obstacle ?? ''
    row.contact_agrees = replay.status === row[100].status &&
      row[100].contacts_at_stop.split('|').includes(row.replay_obstacle) &&
      (replay.status !== 'collision' || replay.index / 100 === row[100].seconds)
    return row
  })
}

function empty() {
  return { episodes: 0, integrations: 0, near_margin_m: 0.001, replay_contact_disagreements: 0,
    swept_verdict_changes: 0, swept_collision_index_changes: 0, swept_transitions: {},
    reference_outcomes: {}, changes_200_to_400_hz: 0, changed_at_both_faster_rates: 0,
    results: rates.map(hz => ({ hz, dt_ms: 1000 / hz, outcomes: {}, by_policy: {},
      verdict_changes: 0, transitions: {}, changed_ids: [], matched_poses: 0,
      max_error_cells: 0, max_error_m: 0, max_abs_time_difference_s: 0,
      max_abs_peak_difference_cells_s: 0, changed_stop_times: 0, multiple_contacts: 0,
      near_margin_by_outcome: {} })) }
}
function count(obj, key) { obj[key] = (obj[key] || 0) + 1 }
function summarize(rows, report = empty()) {
  for (const r of rows) {
    report.episodes++
    count(report.reference_outcomes, r.reference)
    if (r.replay_status !== r.reference) {
      report.swept_verdict_changes++
      count(report.swept_transitions, r.reference + ' to ' + r.replay_status)
    } else if (r.reference === 'collision' && r.replay_index / 100 !== r.reference_seconds) {
      report.swept_collision_index_changes++
    }
    if (!r.contact_agrees) report.replay_contact_disagreements++
    if (r[200].status !== r[400].status) report.changes_200_to_400_hz++
    if (r[200].status !== r.reference && r[400].status !== r.reference) report.changed_at_both_faster_rates++
    for (const s of report.results) {
      const p = r[s.hz]
      report.integrations++
      count(s.outcomes, p.status)
      count(s.by_policy[r.policy] ??= {}, p.status)
      if (p.status !== r.reference) {
        s.verdict_changes++
        s.changed_ids.push(r.id)
        count(s.transitions, r.reference + ' to ' + p.status)
      }
      s.matched_poses += p.matched
      s.max_error_cells = Math.max(s.max_error_cells, p.max_error_cells)
      s.max_error_m = Math.max(s.max_error_m, p.max_error_m)
      s.max_abs_time_difference_s = Math.max(s.max_abs_time_difference_s, Math.abs(p.seconds - r.reference_seconds))
      s.max_abs_peak_difference_cells_s = Math.max(s.max_abs_peak_difference_cells_s, Math.abs(p.peak_cells_s - r.reference_peak_cells_s))
      if (p.seconds !== r.reference_seconds) s.changed_stop_times++
      if (p.contacts_at_stop.includes('|')) s.multiple_contacts++
      if (Math.abs(p.min_gap_m) <= report.near_margin_m) count(s.near_margin_by_outcome, p.status)
    }
  }
  return report
}

function agrees(report) {
  const base = report.results[0]
  return !base.verdict_changes && !base.changed_stop_times &&
    base.max_error_cells <= 1e-7 && base.max_abs_peak_difference_cells_s <= 1e-7
}

function atomic(file, data) {
  const tmp = file + '.' + process.pid + '.' + threadId + '.part'
  writeFileSync(tmp, data)
  renameSync(tmp, file)
}
const part = i => String(i).padStart(3, '0')
function processShard(root, i) {
  const name = part(i)
  const file = join(root, 'replay', name + '.jsonl.gz')
  const marker = join(root, 'replay', name + '.json')
  const input = readFileSync(join(root, 'shards', name + '.json.gz'))
  const source = sha(input)
  if (existsSync(marker) && existsSync(file)) {
    const saved = JSON.parse(readFileSync(marker))
    if (saved.code === code && saved.source === source && saved.output === sha(readFileSync(file)))
      return saved
  }
  const batch = JSON.parse(gunzipSync(input))
  assert.equal(batch.spec.family, families[i % 4])
  if (batch.spec.index !== undefined) assert.equal(batch.spec.index, i)
  const rows = compare(batch)
  const output = gzipSync(rows.map(r => JSON.stringify(r)).join('\n') + '\n', {level: 1})
  const saved = { code, source, output: sha(output), report: summarize(rows),
    layouts: batch.layouts.map(l => l.id), ids: rows.map(r => r.id) }
  atomic(file, output)
  atomic(marker, JSON.stringify(saved))
  return saved
}

function merge(total, shard) {
  for (const [key, value] of Object.entries(shard)) {
    if (key === 'changed_ids') total[key].push(...value)
    else if (typeof value === 'object') merge(total[key] ??= {}, value)
    else if (key.startsWith('max_')) total[key] = Math.max(total[key], value)
    else if (['hz','dt_ms','near_margin_m'].includes(key)) assert.equal(total[key], value)
    else total[key] = (total[key] || 0) + value
  }
}

async function run(root, workers, parts) {
  assert(root && Number.isInteger(workers) && workers >= 1 && workers <= 4)
  assert(Number.isInteger(parts) && parts >= 1 && parts <= 400)
  const dir = join(root, 'replay')
  mkdirSync(dir, {recursive: true})
  const jobs = new Set(Array.from({length: parts}, (_, i) => i))
  const shards = new Array(parts)
  const pool = []
  let completed = 0, stopping = false
  async function consume() {
    const worker = new Worker(new URL(import.meta.url), {workerData: root})
    pool.push(worker)
    while (!stopping) {
      let index
      while (jobs.size && !stopping) {
        for (const i of jobs) {
          if (existsSync(join(root, 'shards', part(i) + '.json.gz'))) { index = i; break }
        }
        if (index !== undefined) break
        await sleep(1500)
      }
      if (index === undefined) return
      jobs.delete(index)
      shards[index] = await new Promise((resolve, reject) => {
        worker.once('error', reject)
        worker.once('message', data => {
          worker.off('error', reject)
          resolve(data)
        })
        worker.postMessage(index)
      })
      completed++
      if (completed % 10 === 0 || completed === parts) console.log('Replay shards', completed, '/', parts)
    }
  }
  try {
    await Promise.all(Array.from({length: Math.min(workers, parts)}, consume))
  } finally {
    stopping = true
    await Promise.all(pool.map(w => w.terminate()))
  }
  const ids = new Set(), layouts = new Set(), report = empty()
  const files = {}
  for (const [i, shard] of shards.entries()) {
    for (const id of shard.ids) { assert(id && !ids.has(id), id); ids.add(id) }
    for (const id of shard.layouts) { assert(id && !layouts.has(id), id); layouts.add(id) }
    merge(report, shard.report)
    files[part(i)] = {source: shard.source, output: shard.output}
  }
  assert.equal(report.episodes, parts * 900)
  assert.equal(ids.size, report.episodes)
  assert.equal(layouts.size, parts * 100)
  assert.equal(report.integrations, parts * 2700)
  const summary = {...report, layouts: layouts.size, parts, baseline_agrees: agrees(report), code, files}
  atomic(join(dir, parts === 400 ? 'summary.json' : 'sample-' + parts + '.json'), JSON.stringify(summary, null, 2) + '\n')
  for (const s of report.results) console.log(s.hz, s.outcomes, s.verdict_changes, s.max_error_cells)
  if (!summary.baseline_agrees) console.warn('Baseline disagreement. Inspect the replay JSONL files.')
}

function check(root) {
  const expected = JSON.parse(readFileSync(join(root, 'reintegration', 'reintegration.json')))
  const report = empty()
  for (const family of families) {
    const input = readFileSync(join(root, 'comparisons', family + '.json.gz'))
    assert.equal(sha(input), expected.files[family + '.json.gz'])
    summarize(compare(JSON.parse(gunzipSync(input))), report)
  }
  assert(agrees(report))
  for (const key of ['episodes','reference_outcomes','changes_200_to_400_hz','replay_contact_disagreements'])
    assert.deepEqual(report[key], expected[key])
  for (const [i, s] of report.results.entries()) {
    for (const [k, value] of Object.entries(expected.results[i])) {
      if (k.startsWith('max_')) assert(Math.abs(value - s[k]) < 1e-9, k)
      else assert.deepEqual(s[k], value)
    }
    console.log(s.hz, s.outcomes, s.verdict_changes, s.max_error_cells)
  }
}

if (!isMainThread) parentPort.on('message', i => parentPort.postMessage(processShard(workerData, i)))
else if (process.argv[2] === '--check') check(process.argv[3] ?? 'orders-local')
else await run(process.argv[2], Number(process.argv[3] ?? 4), Number(process.argv[4] ?? 400))
