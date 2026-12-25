import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { rigidPreset, simulateRigid } from './rigid.mjs'

// Full factorial design. Every run begins from rest with a fresh model.
export const grid = {
  mass: [0.6,0.7,0.8,0.9,1,1.1,1.2,1.3,1.4,1.5],
  friction: [0.2,0.3,0.4,0.5,0.6,0.7,0.8],
  force: [8,10,12,14,16,18,20,22,24,26,28,30]
}

export function setup(mass, friction, force) {
  const scene = rigidPreset('push')
  scene.bodies = [{ ...scene.bodies[0], mass, friction }]
  scene.action.force = [force,0,0]
  return scene
}

export async function trial(mass, friction, force) {
  const scene = setup(mass, friction, force)
  const run = await simulateRigid(scene)
  const [x,y,z] = run.frames.at(-1).poses[0].position
  const [cx,cy] = scene.goal.center
  const outcome = run.status === 'inside' ? 'arrival' : x < cx ? 'short' : 'overshoot'
  if (!run.verified || Math.abs(y-cy) > 1e-6 || run.steps !== 1000 || run.stepSeconds !== 0.002)
    throw Error('Unexpected trace or replay disagreement')
  return {
    mass_kg: mass, friction, force_N: force, x_m:x, y_m:y, z_m:z,
    displacement_m: run.displacement, goal_distance_m: run.goalDistance,
    outcome, verified: run.verified, engine: run.engine
  }
}

export function summarize(rows) {
  const counts = { trials:rows.length, verified:0, short:0, arrival:0, overshoot:0,
    pairs:0, gained:0, lost:0, unchanged:0, reversals:0 }
  let index = 0
  for (const friction of grid.friction) for (const mass of grid.mass) {
    let previous, gained = false, reversed = false
    for (const force of grid.force) {
      const row = rows[index++]
      if (mass !== row.mass_kg || friction !== row.friction || force !== row.force_N)
        throw Error('Missing or misordered grid cell')
      const success = row.outcome === 'arrival'
      counts[row.outcome]++
      counts.verified += Number(row.verified)
      if (previous !== undefined) {
        counts.pairs++
        if (previous === success) counts.unchanged++
        else if (success) { counts.gained++; gained = true }
        else { counts.lost++; if (gained) reversed = true }
      }
      previous = success
    }
    if (reversed) counts.reversals++
  }
  if (index !== rows.length) throw Error('Extra rows')
  return counts
}

export function csv(rows) {
  const columns = Object.keys(rows[0])
  return [columns.join(','), ...rows.map(r=>columns.map(key=>r[key]).join(',')), ''].join('\r\n')
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const rows = []
  for (const friction of grid.friction) {
    for (const mass of grid.mass) for (const force of grid.force)
      rows.push(await trial(mass, friction, force))
    console.log(rows.length, 'verified')
  }
  const summary = summarize(rows)
  const study = { grid, summary, example:setup(1,0.4,16), rows }
  writeFileSync(new URL('push.json', import.meta.url), JSON.stringify(study)+'\n')
  writeFileSync(new URL('push.csv', import.meta.url), csv(rows))
  console.log(summary)
}
