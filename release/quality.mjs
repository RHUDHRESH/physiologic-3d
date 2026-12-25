import { families, generate, tasks, validate } from './engine.mjs';

const percent = (n, total) => total ? 100 * n / total : 0
const display = value => Number(value.toFixed(2)) + '%'
const inRange = n => Number.isFinite(n) && n >= 0 && n <= 100

// The order unit is a pair in counterfactual mode and a world otherwise.
// Retries cost time but do not reduce the fraction of the order delivered.
export function inspectQuality(run, {maxMajority = 70, minYield = 95} = {}) {
  const {rows, recipe} = run
  const paired = recipe.mode === 'counterfactual'
  const requested = recipe.count
  const expected = ['multi', 'variation'].includes(recipe.mode)
    ? Object.keys(families) : [recipe.family ?? 'route']
  const counts = new Map(expected.map(f => [f, new Map()]))
  const layouts = new Set(), ids = new Set(), pairs = new Map()
  let validIds = true, complete = true, verified = 0, total = 0
  function record(id) {
    if (typeof id !== 'string' || !/^[a-f0-9]{16}$/.test(id) || ids.has(id)) validIds = false
    ids.add(id)
  }
  for (const row of rows) {
    record(row.id)
    if (paired) {
      if (!pairs.has(row.pairId)) {
        record(row.pairId)
        pairs.set(row.pairId, [])
      }
      pairs.get(row.pairId).push(row)
    }
    const valid = !validate(row.world).length
    const gold = valid ? tasks(row.world) : []
    if (valid) {
      const {width, height, walls} = row.world
      const cells = walls.map(([x, y]) => y * width + x).sort((a, b) => a - b)
      layouts.add([width, height, ...cells].join(','))
    }
    const items = Array.isArray(row.tasks) ? row.tasks : []
    if (items.length !== expected.length || !expected.every(f => items.some(t => t.family === f))) complete = false
    for (const t of items) {
      record(t.id)
      total++
      const reference = gold.find(g => g.family === t.family)
      if (reference?.verified && t.verified === true &&
          reference.question === t.question && reference.answer === t.answer) verified++
      const histogram = counts.get(t.family)
      if (histogram) histogram.set(t.answer, (histogram.get(t.answer) ?? 0) + 1)
    }
  }
  const accepted = paired ? [...pairs.values()].filter(group =>
    group.length === 2 && group[0].tasks?.[0]?.answer !== group[1].tasks?.[0]?.answer
  ).length : rows.length
  const yieldPercent = percent(accepted, requested)
  const distribution = [...counts].map(([family, histogram]) => {
    const total = [...histogram.values()].reduce((a, b) => a + b, 0)
    const [guess, majority] = [...histogram].sort((a, b) => b[1] - a[1])[0] ?? ['', 0]
    return {family, total, majority, guess, percent: percent(majority, total)}
  })
  const checks = []
  const check = (name, pass, detail) => checks.push({name, pass, detail})
  check('Order yield', Number.isInteger(requested) && requested > 0 && accepted > 0 &&
    accepted <= requested && inRange(minYield) && yieldPercent >= minYield,
    `${accepted}/${requested} ${paired ? 'pairs' : 'worlds'} delivered (${display(yieldPercent)}). Minimum ${minYield}%.`)
  check('Question coverage', complete && total > 0 && (!paired || accepted * 2 === rows.length),
    `${total} questions. Expected ${expected.length} per world${paired ? ' in complete answer-changing pairs' : ''}.`)
  check('Unique IDs', validIds && total > 0, validIds && total ? `${ids.size} distinct identifiers.` : 'Missing, invalid or repeated identifiers.')
  check('Unique layouts', layouts.size > 0 && layouts.size === rows.length,
    `${layouts.size} distinct obstacle layouts across ${rows.length} worlds.`)
  check('Independent verification', verified === total && total > 0,
    `${verified}/${total} prompts and answers match the recomputed checks.`)
  const over = distribution.filter(x => !x.total || x.percent > maxMajority)
  check('Answer concentration', inRange(maxMajority) && !over.length,
    `Maximum ${maxMajority}% per family. ` + (over.length
      ? over.map(x => families[x.family] + ' ' + (x.total ? display(x.percent) : 'missing')).join(', ')
      : 'All families within limit.'))
  return {eligible: checks.every(c => c.pass), checks, families: distribution, requested,
    accepted, yieldPercent, uniqueLayouts: layouts.size, verified, total}
}

export function patchOrder(run, spec = {}) {
  const before = inspectQuality(run, spec)
  const unchanged = reason => ({run, reason})
  if (before.eligible) return unchanged('The order already passes every check. No change made.')
  const weakest = before.families.reduce((a, b) => a.percent >= b.percent ? a : b)
  const limit = spec.maxMajority ?? 70
  if (!inRange(limit) || !inRange(spec.minYield ?? 95))
    return unchanged('Keep both thresholds between 0 and 100. No change made.')
  if (!weakest.total || weakest.percent <= limit)
    return unchanged('Targeting answer balance cannot fix the failed checks. Review the order and regenerate it.')
  const family = weakest.family
  // The new candidate has its own generator call. Never replay the old batch list.
  const recipe = {family, mode:'targeted', seed:run.recipe.seed ?? 42, count:run.recipe.count}
  if(run.recipe.editBudget!==undefined)recipe.editBudget=run.recipe.editBudget
  const scope = `Targeted ${families[family]} only, ${recipe.count} worlds instead of the original ${run.recipe.mode} order.`
  const start = performance.now()
  const result = generate(run.world, recipe)
  const ms=performance.now()-start
  const batch={index:1,accepted:result.accepted,requested:recipe.count,rejected:result.rejected.length,ms,
    sources:[{recipe,keep:result.rows.map((_,i)=>i)}]}
  const candidate = {...result, world:run.world, sourceName:run.sourceName,
    recipe:{...recipe,batch:recipe.count,batches:[batch]},elapsedMs:ms}
  const after = inspectQuality(candidate, spec)
  candidate.elapsedMs=performance.now()-start
  const next = after.families[0]
  if (!after.eligible || next.percent >= weakest.percent) {
    const failed = after.checks.filter(c => !c.pass).map(c => c.detail)
    return unchanged(`Original kept. ${scope} ${failed.join(' ') || 'No reduction in concentration.'}`)
  }
  return {run: candidate, reason: `${scope} Most common answer share fell from ${display(weakest.percent)} to ${display(next.percent)}. Score fresh predictions on this new set.`}
}
