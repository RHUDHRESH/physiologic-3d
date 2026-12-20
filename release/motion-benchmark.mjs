// Rebuild from a fixed sampling rule. No outcome-based filtering.
import { writeFile } from 'node:fs/promises'
import { generate, path, preset } from './engine.mjs'
import { simulate } from './motion.mjs'

const seed = 20261219
const families = ['warehouse', 'assembly', 'inspection', 'sorting']
const policies = ['direct', 'planned', 'turn-aware']
const speeds = [2, 6, 12]
const layouts = []
let engine

for (const family of families) {
  const rows = generate(preset(family), { seed: seed + '-' + family, mode: 'multi', count: 128 }).rows
  // Skip the unedited preset. Compare motion only where a grid route exists.
  const sample = rows.slice(1).filter(row => path(row.world).length).slice(0, 24)
  if (sample.length !== 24) throw new Error('Insufficient reachable variants for ' + family)
  for (const { id, world } of sample) {
    const results = []
    for (const policy of policies) for (const speed of speeds) {
      const r = await simulate(world, { policy, speed })
      engine ??= r.engine
      results.push({
        policy, speed, status: r.status, seconds: r.seconds,
        peakSpeed: +r.peakSpeed.toFixed(6), contactCount: r.contactCount,
        replayAgrees: r.replayAgrees, obstacle: r.replay.obstacle ?? null
      })
    }
    layouts.push({ family, id, world, results })
  }
}

const summary = []
const runs = layouts.flatMap(({ family, results }) => results.map(r => ({ family, ...r })))
for (const family of ['all', ...families]) for (const policy of policies) for (const speed of speeds) {
  const batch = runs.filter(r => (family === 'all' || r.family === family) && r.policy === policy && r.speed === speed)
  const arrived = batch.filter(r => r.status === 'success')
  summary.push({
    family, policy, speed, runs: batch.length, success: arrived.length,
    collision: batch.filter(r => r.status === 'collision').length,
    timeout: batch.filter(r => r.status === 'timeout').length,
    noRoute: batch.filter(r => r.status === 'no-route').length,
    agreements: batch.filter(r => r.replayAgrees).length,
    meanSuccessSeconds: arrived.length ? +(arrived.reduce((s,r) => s + r.seconds, 0) / arrived.length).toFixed(3) : null
  })
}
const agreements = runs.filter(r => r.replayAgrees).length
const report = { engine, seed, worlds: layouts.length, runs: runs.length, agreements, summary, layouts }
await writeFile(new URL('./evidence/motion.json', import.meta.url), JSON.stringify(report) + '\n')
console.table(summary.filter(row => row.family === 'all'))
if (agreements !== runs.length) throw new Error('Inspect motion replay discrepancies')
