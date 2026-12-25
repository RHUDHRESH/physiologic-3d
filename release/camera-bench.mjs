// Statistics for a recorded robot camera benchmark (benchmark.json): every model asked every scene of one certified order.
// Pure: data in, numbers out. No DOM, network or clock. Rates, intervals, confidences and ECE are fractions from 0 to 1.
// An invalid reply (null: empty, cut off or not one of the choices) counts as a miss in hits/n, and is always reported
// next to it as `invalid`, so a harness fault is never silently read as the model being wrong.
export const modelOrder = ['gemini-3-flash-preview', 'claude-sonnet-5-5', 'gemini-3.1-pro-preview', 'claude-sonnet-4-6', 'claude-haiku-4-5-20251001', 'claude-opus-4-6', 'claude-haiku-5-5']
const variants = ['base', 'critical_flip', 'nuisance_keep', 'unanswerable_occluded']
const choiceOrder = ['A', 'B', 'SAME_WITHIN_25_MM', 'CANNOT_DETERMINE']
const r4 = x => x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4
const rank = v => v == null ? Infinity : (choiceOrder.indexOf(v) + 1 || choiceOrder.length + 1)
const ranked = xs => [...new Set(xs)].sort((a, b) => rank(a) - rank(b) || String(a).localeCompare(String(b)))
const byModel = (a, b) => {
  const i = modelOrder.indexOf(a), j = modelOrder.indexOf(b)
  return (i < 0 ? 1e3 : i) - (j < 0 ? 1e3 : j) || (a < b ? -1 : a > b ? 1 : 0)
}

// Wilson score interval, 95%, as fractions. null when there is nothing to count.
export function wilson(hits, n) {
  if (!n) return null
  const z = 1.959964, p = hits / n, d = 1 + z * z / n
  const mid = (p + z * z / (2 * n)) / d, half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
  return {lo: Math.max(0, mid - half), hi: Math.min(1, mid + half)}
}

// {hits, n, rate, lo, hi} with the Wilson interval; `invalid` is how many of the n were invalid replies.
export function proportion(hits, n, invalid) {
  const w = wilson(hits, n), out = {hits, n, rate: n ? r4(hits / n) : null, lo: w ? r4(w.lo) : null, hi: w ? r4(w.hi) : null}
  if (invalid != null) out.invalid = invalid
  return out
}

// Linear interpolation between order statistics (numpy's default). null for an empty list.
export function quantile(xs, q) {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b)
  if (!s.length) return null
  const h = (s.length - 1) * q, i = Math.floor(h)
  return i + 1 < s.length ? s[i] + (h - i) * (s[i + 1] - s[i]) : s[i]
}

// Reliability over equal-width bins. pairs: [{confidence: 0..100 as stated, right: bool}].
// ECE = sum over bins of (n_b / n) * |accuracy_b - mean confidence_b|. Values outside 0..100 are left out and counted.
export function calibrate(pairs, bins = 10) {
  const given = pairs.filter(p => p && Number.isFinite(p.confidence)), ok = given.filter(p => p.confidence >= 0 && p.confidence <= 100)
  const cells = Array.from({length: bins}, (_, i) => ({lo: r4(i / bins), hi: r4((i + 1) / bins), n: 0, sc: 0, sh: 0}))
  for (const p of ok) {
    const c = cells[Math.min(bins - 1, Math.floor(p.confidence * bins / 100))]
    c.n++; c.sc += p.confidence / 100; c.sh += p.right ? 1 : 0
  }
  const n = ok.length, right = ok.filter(p => p.right).length
  const ece = n ? cells.reduce((e, c) => e + (c.n ? c.n / n * Math.abs(c.sh / c.n - c.sc / c.n) : 0), 0) : null
  const counts = {}
  for (const p of ok) counts[p.confidence] = (counts[p.confidence] || 0) + 1
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
  return {bins: cells.map(c => ({lo: c.lo, hi: c.hi, n: c.n, confidence: c.n ? r4(c.sc / c.n) : null, accuracy: c.n ? r4(c.sh / c.n) : null})),
    ece: r4(ece), n, right, meanConfidence: n ? r4(ok.reduce((s, p) => s + p.confidence, 0) / n / 100) : null, accuracy: n ? r4(right / n) : null,
    distinct: Object.keys(counts).length, mode: top ? {value: +top[0], share: r4(top[1] / n)} : null, outOfRange: given.length - ok.length}
}

// Stated confidence as a score for "this answer is right". AUROC is the Mann-Whitney statistic with ties counted 0.5,
// which equals the trapezoid area under the returned points. null without at least one right and one wrong answer.
export function auroc(pairs) {
  const ok = pairs.filter(p => p && Number.isFinite(p.confidence))
  const pos = ok.filter(p => p.right).map(p => p.confidence), neg = ok.filter(p => !p.right).map(p => p.confidence)
  if (!pos.length || !neg.length) return null
  let wins = 0
  for (const p of pos) for (const q of neg) wins += p > q ? 1 : p === q ? 0.5 : 0
  const cuts = [...new Set([...pos, ...neg])].sort((a, b) => b - a)
  const points = [{fpr: 0, tpr: 0}, ...cuts.map(t => ({fpr: r4(neg.filter(q => q >= t).length / neg.length), tpr: r4(pos.filter(p => p >= t).length / pos.length)}))]
  return {value: r4(wins / (pos.length * neg.length)), positives: pos.length, negatives: neg.length, points}
}

// Simple baselines, computed from the answer key itself. Each returns a run in the recorded shape ({key: {reply}}).
const bestReply = list => {
  const count = {}
  for (const s of list) count[s.answer] = (count[s.answer] || 0) + 1
  const reply = ranked(Object.keys(count)).sort((a, b) => count[b] - count[a] || rank(a) - rank(b))[0] ?? null
  return {reply, hits: reply == null ? 0 : count[reply]}
}
const keyed = xs => (Array.isArray(xs) ? xs : []).filter(s => s && typeof s.key === 'string' && typeof s.answer === 'string')

// The best single reply given to every scene (ties go to the fixed choice order).
export function constantBaseline(scenes) {
  const list = keyed(scenes), {reply, hits} = bestReply(list)
  return {reply, hits, n: list.length, run: Object.fromEntries(list.map(s => [s.key, {reply}]))}
}

// The best fixed reply per distinct question text: the most a model that never looks at the image can score.
// Fitted on the answer key, so it is an in-sample upper bound for a blind answerer, not a trained classifier.
export function textOnlyBaseline(scenes) {
  const list = keyed(scenes), byQ = new Map()
  for (const s of list) { const q = String(s.question ?? ''); if (!byQ.has(q)) byQ.set(q, []); byQ.get(q).push(s) }
  const run = {}
  let hits = 0
  for (const group of byQ.values()) { const b = bestReply(group); hits += b.hits; for (const s of group) run[s.key] = {reply: b.reply} }
  return {questions: byQ.size, hits, n: list.length, run}
}

// Uniform guessing among each scene's listed choices: an expectation, so it carries no interval.
export function randomExpectation(scenes) {
  const list = keyed(scenes).filter(s => Array.isArray(s.choices) && s.choices.length)
  const expectedHits = list.reduce((a, s) => a + 1 / s.choices.length, 0)
  return {expectedHits: r4(expectedHits), n: list.length, rate: list.length ? r4(expectedHits / list.length) : null}
}

// Rule: 'clear' when the model's Wilson 95% interval lies wholly above the baseline's, 'below' when wholly under it,
// otherwise 'overlaps' (touching counts as overlap). A baseline without an interval (an expectation) is a point.
export function verdict(model, best) {
  if (!model || model.lo == null || model.hi == null || !best || best.rate == null) return null
  const lo = best.lo ?? best.rate, hi = best.hi ?? best.rate
  return model.lo > hi ? 'clear' : model.hi < lo ? 'below' : 'overlaps'
}

const replyOf = (run, s) => {
  const r = run && run[s.key]
  return r && typeof r.reply === 'string' && Array.isArray(s.choices) && s.choices.includes(r.reply) ? r.reply : null
}

function modelStats(id, run, scenes) {
  const asked = scenes.filter(s => run[s.key] && typeof run[s.key] === 'object')
  const reply = s => replyOf(run, s), hit = s => reply(s) === s.answer, bad = s => reply(s) == null
  const tally = list => proportion(list.filter(hit).length, list.length, list.filter(bad).length)
  const hidden = asked.filter(s => s.variant === 'unanswerable_occluded'), sets = asked.filter(s => s.variant !== 'unanswerable_occluded')
  const groups = new Map()
  for (const s of sets) {
    if (!s.group) continue
    if (!groups.has(s.group)) groups.set(s.group, {})
    groups.get(s.group)[s.variant] = {hit: hit(s), bad: bad(s)}
  }
  const follow = variant => {
    const ok = [...groups.values()].filter(g => g.base?.hit && g[variant])
    return proportion(ok.filter(g => g[variant].hit).length, ok.length, ok.filter(g => g[variant].bad).length)
  }
  const whole = [...groups.values()].filter(g => g.base && g.critical_flip && g.nuisance_keep)
  const tiers = [...new Set(sets.map(s => s.tier).filter(t => t != null))].sort((a, b) => a - b)
  const routes = [...new Set(asked.map(s => s.route))].sort()
  const slices = []
  for (const variant of variants) for (const tier of [...new Set(asked.filter(s => s.variant === variant).map(s => s.tier ?? null))].sort((a, b) => a - b)) {
    const here = asked.filter(s => s.variant === variant && (s.tier ?? null) === tier)
    slices.push({variant, tier, hits: here.filter(hit).length, n: here.length, invalid: here.filter(bad).length})
  }
  const references = ranked(asked.map(s => s.answer)), replies = ranked(asked.map(reply))
  const pairs = asked.filter(s => !bad(s) && Number.isFinite(run[s.key].confidence)).map(s => ({confidence: run[s.key].confidence, right: hit(s)}))
  const ms = asked.map(s => run[s.key].ms).filter(x => Number.isFinite(x) && x >= 0)
  const served = {}
  for (const s of asked) { const v = run[s.key].served; if (v != null) served[v] = (served[v] || 0) + 1 }
  const invalid = asked.filter(bad).length, valid = asked.length - invalid, hits = asked.filter(hit).length
  const all = proportion(hits, asked.length)
  return {id, answered: asked.length, valid, invalid, errors: asked.filter(s => run[s.key].error).length, partial: asked.length < scenes.length,
    accuracy: {hits, n: asked.length, lo: all.lo, hi: all.hi, rate: all.rate},
    accuracyValid: proportion(hits, valid),
    base: tally(asked.filter(s => s.variant === 'base')), revise: follow('critical_flip'), preserve: follow('nuisance_keep'), abstain: tally(hidden),
    sets: proportion(whole.filter(g => g.base.hit && g.critical_flip.hit && g.nuisance_keep.hit).length, whole.length),
    byTier: tiers.map(tier => ({tier, ...tally(sets.filter(s => s.tier === tier))})),
    byVariant: variants.filter(v => asked.some(s => s.variant === v)).map(variant => ({variant, ...tally(asked.filter(s => s.variant === variant))})),
    byRoute: routes.map(route => ({route, ...tally(asked.filter(s => s.route === route))})),
    slices,
    confusion: {references, replies, counts: references.map(a => replies.map(p => asked.filter(s => s.answer === a && reply(s) === p).length))},
    calibration: calibrate(pairs), auroc: auroc(pairs),
    latency: {medianMs: r4(quantile(ms, 0.5)), p90Ms: r4(quantile(ms, 0.9)), n: ms.length},
    served}
}

// The compact, image-free summary the site ships. Scenes without a recorded entry stay out of every count.
export function summarize(data) {
  const scenes = (Array.isArray(data?.scenes) ? data.scenes : []).filter(s => s && typeof s.key === 'string' && typeof s.answer === 'string')
  const all = data?.runs && typeof data.runs === 'object' ? data.runs : {}
  const isBaseline = id => id.startsWith('baseline:')
  const stats = id => modelStats(id, all[id] && typeof all[id] === 'object' ? all[id] : {}, scenes)
  const runs = Object.fromEntries(Object.entries(all).filter(([id]) => !isBaseline(id)))
  const models = Object.keys(runs).sort(byModel).map(stats).filter(m => m.answered > 0)
  // Baseline runs: scored by the same code as a model, kept out of calibration, ROC, latency, agreement and hardest.
  const references = Object.keys(all).filter(isBaseline).map(stats).filter(m => m.answered > 0).map(m => ({id: m.id, kind: 'baseline',
    answered: m.answered, valid: m.valid, invalid: m.invalid, partial: m.partial, replies: m.confusion.replies, accuracy: m.accuracy, accuracyValid: m.accuracyValid,
    base: m.base, revise: m.revise, preserve: m.preserve, abstain: m.abstain, sets: m.sets, byTier: m.byTier, byVariant: m.byVariant, slices: m.slices}))
    .sort((a, b) => b.accuracy.hits - a.accuracy.hits || (a.id < b.id ? -1 : 1))
  const random = randomExpectation(scenes)
  const top = references.filter(r => !r.partial)[0]
  const bestBaseline = top && (random.rate == null || top.accuracy.rate >= random.rate)
    ? {id: top.id, hits: top.accuracy.hits, n: top.accuracy.n, rate: top.accuracy.rate, lo: top.accuracy.lo, hi: top.accuracy.hi}
    : random.rate != null ? {id: 'baseline:random', expectedHits: random.expectedHits, n: random.n, rate: random.rate} : null
  for (const m of models) m.vsBest = verdict(m.accuracy, bestBaseline)
  const tally = f => { const o = {}; for (const s of scenes) { const k = f(s); o[k] = (o[k] || 0) + 1 } return o }
  const qs = new Map()
  for (const s of scenes) {
    const q = String(s.question ?? '')
    if (!qs.has(q)) qs.set(q, {question: 'Q' + (qs.size + 1), routes: [], scenes: 0, answers: {}})
    const e = qs.get(q); e.scenes++; e.answers[s.answer] = (e.answers[s.answer] || 0) + 1
    if (!e.routes.includes(s.route)) e.routes.push(s.route)
  }
  const tierCount = tally(s => s.tier ?? null)
  const coverage = {answers: Object.fromEntries(ranked(scenes.map(s => s.answer)).map(a => [a, scenes.filter(s => s.answer === a).length])),
    questions: [...qs.values()], tiers: Object.keys(tierCount).map(Number).sort((a, b) => a - b).map(tier => ({tier, scenes: tierCount[tier]})),
    routes: tally(s => s.route)}
  const tokens = ranked(scenes.flatMap(s => s.choices || []))
  const baselines = tokens.map(token => {
    const m = modelStats('always-' + token, Object.fromEntries(scenes.map(s => [s.key, {reply: token}])), scenes)
    return {reply: token, accuracy: m.accuracy, base: m.base, revise: m.revise, preserve: m.preserve, abstain: m.abstain, sets: m.sets}
  }).sort((a, b) => b.accuracy.hits - a.accuracy.hits || rank(a.reply) - rank(b.reply))
  const pair = (a, b) => {
    let same = 0, n = 0
    for (const s of scenes) {
      const x = replyOf(runs[a], s), y = replyOf(runs[b], s)
      if (x != null && y != null) { n++; if (x === y) same++ }
    }
    return {share: n ? r4(same / n) : null, n}
  }
  const grid = models.map(a => models.map(b => pair(a.id, b.id)))
  const hardest = scenes.map(s => {
    const missedBy = [], invalidBy = [], said = {}
    let rightBy = 0
    for (const m of models) {
      if (!runs[m.id]?.[s.key]) continue
      const r = replyOf(runs[m.id], s)
      if (r == null) invalidBy.push(m.id)
      else if (r === s.answer) rightBy++
      else { missedBy.push(m.id); said[m.id] = r }
    }
    return {key: s.key, variant: s.variant, tier: s.tier ?? null, route: s.route ?? null, answer: s.answer, marginMm: s.marginMm ?? null, missedBy, said, rightBy, invalidBy}
  }).filter(h => h.missedBy.length).sort((a, b) => b.missedBy.length - a.missedBy.length || a.rightBy - b.rightBy || (a.key < b.key ? -1 : 1)).slice(0, 12)
  const count = {}
  for (const s of scenes) count[s.variant] = (count[s.variant] || 0) + 1
  const triplets = scenes.filter(s => s.variant !== 'unanswerable_occluded' && s.tier != null)
  const tiers = [...new Set(triplets.map(s => s.tier))].sort((a, b) => a - b).map(tier => {
    const here = triplets.filter(s => s.tier === tier)
    return {tier, scenes: here.length, medianAbsMarginMm: r4(quantile(here.map(s => Math.abs(s.marginMm)).filter(Number.isFinite), 0.5))}
  })
  const st = data?.settings || {}, totals = data?.totals || {}
  return {created: data?.created ?? null,
    settings: {seed: st.seed ?? null, triplets: st.triplets ?? null, hidden: st.hidden ?? null, tiers: Array.isArray(st.tiers) ? st.tiers : []},
    scenes: scenes.length, variants: count, tiers,
    audit: {checksPassed: totals.passed ?? null, checksFailed: totals.failed ?? null, mutationKilled: data?.mutation?.killed ?? null, mutationTotal: data?.mutation?.total ?? null},
    generation: {rendererSeconds: Number.isFinite(totals.rendererSeconds) ? totals.rendererSeconds : null, attempts: totals.attempts ?? null, accepted: totals.accepted ?? null, rejected: totals.rejected ?? null},
    coverage, baselines, references, random, bestBaseline, models, agreement: grid.map(r => r.map(c => c.share)), agreementN: grid.map(r => r.map(c => c.n)), hardest}
}
