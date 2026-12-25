// Robot camera orders. An order is a list of renderer requests, the merged
// scenes they return, a blind kit, a private key and a model scorecard.
// Nothing here calls a network or reads the clock, so every result can be tested.
export const orderLimits = {triplets: [1, 60], hidden: [0, 20], chunkTriplets: 3, chunkHidden: 2}
export const tierGuide = Object.fromEntries([1, 2, 3, 4, 5].map(t => [t, {gapMm: 105 - 14 * (t - 1), turnDeg: 43 - 4 * (t - 1)}]))
export const defaultThresholds = {base: 70, revise: 80, preserve: 90, abstain: 90}
// Below this many scenes behind a bar, a verdict is reported as provisional.
export const minEvidence = 10
const routes = ['wrist_horizontal_order', 'world_height_order']
const whole = (n, lo, hi) => Number.isInteger(n) && lo <= n && n <= hi

// Split an order into renderer requests. Each tier gets an equal share of the
// sets, so accuracy can be compared across tiers on similar denominators.
export function planOrder(input) {
  const {seed, triplets, hidden = 0, tiers = [], route = '', objects = 'classic', audit = true} = input || {}
  if (!whole(seed, 0, 999999)) throw RangeError('Choose a seed from 0 to 999999.')
  if (!whole(triplets, ...orderLimits.triplets)) throw RangeError('Choose 1 to ' + orderLimits.triplets[1] + ' sets of three.')
  if (!Array.isArray(tiers) || tiers.some(t => !whole(t, 1, 5)) || new Set(tiers).size !== tiers.length) throw RangeError('Choose difficulty tiers from 1 to 5.')
  if (route && !routes.includes(route)) throw RangeError('Choose a supported question.')
  if (!['classic', 'varied'].includes(objects)) throw RangeError('Choose original or varied objects.')
  const lanes = tiers.length ? [...tiers].sort() : [null]
  if (triplets < lanes.length) throw RangeError('Order at least ' + lanes.length + ' sets to cover ' + lanes.length + ' tiers.')
  const chunks = []
  lanes.forEach((tier, lane) => {
    let left = Math.floor(triplets / lanes.length) + (lane < triplets % lanes.length ? 1 : 0)
    while (left > 0) {
      const take = Math.min(left, orderLimits.chunkTriplets)
      chunks.push({tier, triplets: take, occluded: 0})
      left -= take
    }
  })
  const room = chunks.length * orderLimits.chunkHidden
  if (!whole(hidden, 0, Math.min(room, orderLimits.hidden[1]))) throw RangeError('This order can hold 0 to ' + Math.min(room, orderLimits.hidden[1]) + ' hidden scenes.')
  for (let i = 0; i < hidden; i++) chunks[i % chunks.length].occluded++
  chunks.forEach((c, index) => {
    c.index = index
    c.seed = (seed + 7919 * index) % 1000000
    c.scenes = 3 * c.triplets + c.occluded
    c.body = {action: 'factory', seed: c.seed, triplets: c.triplets, occluded: c.occluded, include_images: true, include_sensors: false, audit: audit && index === 0}
    if (c.tier) c.body.tier = c.tier
    if (route) c.body.routes = [route]
    if (objects !== 'classic') c.body.objects = objects
  })
  return {seed, triplets, hidden, tiers: lanes.filter(Boolean), route, objects, audit, chunks, scenes: 3 * triplets + hidden}
}

// A renderer reply is accepted only when it is the batch that was asked for.
export function checkChunk(chunk, batch) {
  const variants = ['base', 'critical_flip', 'nuisance_keep', 'unanswerable_occluded']
  if (!batch || batch.seed !== chunk.seed || !batch.summary || !Array.isArray(batch.cases) || batch.cases.length !== chunk.scenes) return 'The renderer returned an incomplete batch.'
  for (const c of batch.cases) {
    if (!c || !variants.includes(c.variant) || typeof c.question !== 'string' || !Array.isArray(c.choices) || !c.choices.includes(c.answer)) return 'A scene is missing its question or answer.'
    const image = /^data:image\/png;base64,iVBOR[A-Za-z0-9+/]*={0,2}$/
    if (typeof c.camera !== 'string' || !image.test(c.camera) || (c.blueprint != null && (typeof c.blueprint !== 'string' || !image.test(c.blueprint)))) return 'A scene is missing its camera image.'
    if (c.tier != null && ![1, 2, 3, 4, 5].includes(c.tier)) return 'A scene came back at an unknown difficulty.'
    if (chunk.tier && c.tier !== chunk.tier) return 'A scene came back at the wrong difficulty.'
  }
  if (batch.cases.filter(c => c.variant === 'unanswerable_occluded').length !== chunk.occluded) return 'The hidden scene count does not match the request.'
  const gates = Object.values(batch.summary.gates || {})
  if (!gates.length || gates.some(g => !g || Object.values(g).some(n => !Number.isInteger(n) || n < 0))) return 'The renderer returned no usable check counts.'
  if (batch.cases.some(c => (c.variant === 'unanswerable_occluded') !== (c.answer === 'CANNOT_DETERMINE'))) return 'A hidden scene and its answer do not agree.'
  return ''
}

// SHA-256. A multiply-and-xor mix can be run backwards from one public ID and a guessed
// scene name, which rebuilds every other ID and with it the sets and edit types.
const K = ('428a2f98 71374491 b5c0fbcf e9b5dba5 3956c25b 59f111f1 923f82a4 ab1c5ed5 d807aa98 12835b01 243185be 550c7dc3 72be5d74 80deb1fe 9bdc06a7 c19bf174 ' +
  'e49b69c1 efbe4786 0fc19dc6 240ca1cc 2de92c6f 4a7484aa 5cb0a9dc 76f988da 983e5152 a831c66d b00327c8 bf597fc7 c6e00bf3 d5a79147 06ca6351 14292967 ' +
  '27b70a85 2e1b2138 4d2c6dfc 53380d13 650a7354 766a0abb 81c2c92e 92722c85 a2bfe8a1 a81a664b c24b8b70 c76c51a3 d192e819 d6990624 f40e3585 106aa070 ' +
  '19a4c116 1e376c08 2748774c 34b0bcb5 391c0cb3 4ed8aa4a 5b9cca4f 682e6ff3 748f82ee 78a5636f 84c87814 8cc70208 90befffa a4506ceb bef9a3f7 c67178f2').split(' ').map(h => parseInt(h, 16) | 0)
const H0 = '6a09e667 bb67ae85 3c6ef372 a54ff53a 510e527f 9b05688c 1f83d9ab 5be0cd19'.split(' ').map(h => parseInt(h, 16) | 0)
const rot = (x, n) => x >>> n | x << 32 - n
function sha256(text) {
  const bytes = new TextEncoder().encode(text), n = ((bytes.length + 8 >> 6) + 1) * 16, w = new Int32Array(n), m = new Int32Array(64), h = [...H0]
  bytes.forEach((b, i) => { w[i >> 2] |= b << 24 - 8 * (i & 3) })
  w[bytes.length >> 2] |= 0x80 << 24 - 8 * (bytes.length & 3)
  w[n - 1] = bytes.length * 8
  for (let o = 0; o < n; o += 16) {
    for (let t = 0; t < 64; t++) m[t] = t < 16 ? w[o + t] : (rot(m[t - 15], 7) ^ rot(m[t - 15], 18) ^ m[t - 15] >>> 3) + m[t - 16] + m[t - 7] + (rot(m[t - 2], 17) ^ rot(m[t - 2], 19) ^ m[t - 2] >>> 10)
    let [a, b, c, d, e, f, g, p] = h
    for (let t = 0; t < 64; t++) {
      const x = p + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + (e & f ^ ~e & g) + K[t] + m[t] | 0, y = (rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + (a & b ^ a & c ^ b & c) | 0
      p = g; g = f; f = e; e = d + x | 0; d = c; c = b; b = a; a = x + y | 0
    }
    for (const [j, v] of [a, b, c, d, e, f, g, p].entries()) h[j] = h[j] + v | 0
  }
  return h.map(v => (v >>> 0).toString(16).padStart(8, '0')).join('')
}
const token = (...parts) => sha256(JSON.stringify(parts)).slice(0, 16)
// Names this order without the seed: only the salt holder can make it, and it changes with every ID.
const fingerprint = order => token('order', order.salt || '', order.scenes.map(s => s.id).sort())

const median = xs => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

// Merge accepted chunks. Scene keys carry the chunk, because every chunk
// restarts its own triplet numbering.
// The salt is a random value kept with the private key, so public IDs cannot be rebuilt from the seed.
export function mergeOrder(plan, batches, salt = '') {
  const scenes = [], gates = {}, reasons = {}
  const totals = {scenes: 0, passed: 0, failed: 0, notApplicable: 0, attempts: 0, accepted: 0, rejected: 0, rendererSeconds: 0, chunks: 0, chunksPassed: 0}
  let mutation = null
  plan.chunks.forEach((chunk, i) => {
    const batch = batches[i]
    if (!batch) return
    totals.chunks++
    if (batch.summary.passed === true) totals.chunksPassed++
    totals.rendererSeconds += batch.summary.elapsed_seconds || 0
    for (const [gate, counts] of Object.entries(batch.summary.gates || {})) {
      const g = gates[gate] ??= {passed: 0, failed: 0, notApplicable: 0}
      for (const [kind, n] of Object.entries(counts)) g[kind === 'pass' ? 'passed' : kind === 'not_applicable' ? 'notApplicable' : 'failed'] += n
    }
    const made = batch.generation?.attempts
    if (made) { totals.attempts += made.total; totals.accepted += made.accepted }
    totals.rejected += batch.generation?.rejections?.total || 0
    for (const [reason, n] of Object.entries(batch.generation?.rejections?.by_reason || {})) reasons[reason] = (reasons[reason] || 0) + n
    if (batch.mutation && chunk.body.audit) {
      const m = {killed: batch.mutation.killed, total: batch.mutation.total, passed: batch.mutation.passed === true && batch.mutation.total >= 20, chunkSeed: chunk.seed, mutations: batch.mutation.mutations}
      if (!mutation || !m.passed || m.killed < m.total) mutation = m
    }
    for (const c of batch.cases) {
      const key = 'c' + String(i).padStart(2, '0') + '/' + c.id
      scenes.push({key, id: token('scene', salt || plan.seed, key), group: c.triplet_id ? 'c' + String(i).padStart(2, '0') + '/' + c.triplet_id : null,
        chunk: i, chunkSeed: chunk.seed, sceneSeed: c.seed ?? null, variant: c.variant, route: c.route, tier: c.tier ?? chunk.tier ?? null,
        question: c.question, choices: c.choices, answer: c.answer, marginMm: c.measurements?.margin_mm ?? null,
        visiblePixels: c.measurements?.visible_pixels ?? null, parameters: c.parameters ?? null, camera: c.camera, blueprint: c.blueprint ?? null})
    }
  })
  for (const g of Object.values(gates)) { totals.passed += g.passed; totals.failed += g.failed; totals.notApplicable += g.notApplicable }
  totals.scenes = scenes.length
  totals.rendererSeconds = +totals.rendererSeconds.toFixed(3)
  const margins = scenes.filter(s => s.marginMm != null).map(s => Math.abs(s.marginMm))
  const balance = {}
  for (const s of scenes) balance[s.answer] = (balance[s.answer] || 0) + 1
  const ids = new Set(scenes.map(s => s.id))
  if (ids.size !== scenes.length) throw Error('Two scenes received the same public ID.')
  const complete = totals.chunks === plan.chunks.length && scenes.length === plan.scenes
  // Every reason the order is held, in plain words. Verified means this list is empty.
  const holds = [], m = mutation, plural = (n, one) => n + ' ' + one + (n === 1 ? '' : 's')
  if (!complete) holds.push('The order is incomplete: ' + scenes.length + ' of ' + plan.scenes + ' scenes arrived.')
  if (totals.failed) holds.push('A check failed: ' + plural(totals.failed, 'answer check') + ' did not pass.')
  const failing = totals.chunks - totals.chunksPassed
  if (failing) holds.push('A check failed: ' + failing + ' of ' + plural(totals.chunks, 'renderer request') + ' did not pass ' + (failing === 1 ? 'its' : 'their') + ' own checks.')
  if (m) {
    if (!(whole(m.total, 1, Infinity) && whole(m.killed, 0, m.total))) holds.push('The checker self-test returned no usable count of planted mistakes.')
    else if (m.killed < m.total) holds.push('The checker self-test missed ' + (m.total - m.killed) + ' of ' + plural(m.total, 'planted mistake') + '.')
    else if (m.passed !== true) holds.push('The checker self-test did not report a pass.')
  } else if (plan.chunks.some((c, i) => c.body.audit && batches[i])) holds.push('The checker self-test was requested but no result came back.')
  return {plan, salt, scenes, gates, totals, reasons, mutation, balance,
    margins: {n: margins.length, minMm: margins.length ? Math.min(...margins) : null, medianMm: median(margins)},
    majorityShare: scenes.length ? Math.max(...Object.values(balance)) / scenes.length : 0,
    complete, holds, verified: !holds.length}
}

const jsonl = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n'

// Public rows are sorted by opaque ID, so file order says nothing about
// which scenes belong together or which one was edited.
export function blindKit(order) {
  const rows = [...order.scenes].sort((a, b) => a.id < b.id ? -1 : 1)
  const tasks = rows.map(s => ({id: s.id, image: 'images/' + s.id + '.png', question: s.question, choices: s.choices}))
  const named = fingerprint(order)
  const instructions = `PhysioLogic-3D | Robot camera blind test
Order fingerprint ${named}

${tasks.length} tasks. Each image shows the room camera on the left and the wrist
camera on the right. Send one image, its question and its choices to the model
in a fresh context. Keep earlier answers out of context.

Write the chosen choice text into predictions.jsonl, exactly as it appears in
that row's choices, for example "A" or "CANNOT_DETERMINE". Keep every id once,
and keep the first line, which names this order.
Return predictions.jsonl to the test owner. Missing rows count as misses.
Unknown or repeated IDs, or a file from another order, stop the scoring.
This kit contains no answers.
`
  return {fingerprint: named, tasks, files: [
    {name: 'README.txt', data: instructions},
    {name: 'tasks.jsonl', data: jsonl(tasks)},
    {name: 'predictions.jsonl', data: jsonl([{order: named}, ...tasks.map(t => ({id: t.id, prediction: ''}))])}
  ], images: rows.map(s => ({name: 'images/' + s.id + '.png', camera: s.camera}))}
}

export function answerKey(order) {
  return jsonl(order.scenes.map(s => ({id: s.id, scene: s.key, chunk_seed: s.chunkSeed, scene_seed: s.sceneSeed, variant: s.variant, route: s.route,
    tier: s.tier, group: s.group, answer: s.answer, margin_mm: s.marginMm, parameters: s.parameters})))
}

// The public kit must not carry the key, the pairing or the edit type.
export function leakCheck(order, kit = blindKit(order)) {
  const findings = []
  const text = kit.files.map(f => f.name + '\n' + f.data).join('\n') + kit.images.map(i => i.name).join('\n')
  // Question text may say "answer", so the word test covers file names, IDs and row fields only.
  const names = (kit.images.map(i => i.name).join('\n') + '\n' + kit.tasks.map(t => t.id + ' ' + Object.keys(t).join(' ')).join('\n')).toLowerCase()
  for (const word of ['triplet', 'occluded', 'critical', 'nuisance', 'base', 'variant', 'answer', 'margin', 'seed', 'tier']) {
    if (names.includes(word)) findings.push('Public names or fields contain "' + word + '".')
  }
  if (kit.tasks.some(t => Object.keys(t).join() !== 'id,image,question,choices')) findings.push('A public row has unexpected fields.')
  if (order.scenes.some(s => text.includes(s.key))) findings.push('A private scene name appears in the public kit.')
  // Without a long random salt the IDs are a function of the seed, and the seed rebuilds every answer.
  const salt = typeof order.salt === 'string' ? order.salt : ''
  if (salt.length < 16) findings.push('Public IDs are not salted with a random value, so they can be rebuilt from the seed.')
  else if (text.includes(salt)) findings.push('The salt appears in the public kit.')
  // A number the kit shows anyway, the row count or one in every question, says nothing about the seed.
  const numbers = t => new Set((String(t).match(/\b\d+\b/g) || []).map(Number))
  const asked = kit.tasks.map(t => numbers(t.question + ' ' + [].concat(t.choices ?? []).join(' ')))
  const shown = numbers(text), common = [...asked[0] || []].filter(n => asked.every(a => a.has(n)))
  const seeds = [order.plan.seed, ...order.plan.chunks.map(c => c.seed), ...order.scenes.map(s => s.sceneSeed)].filter(Number.isInteger)
  if (seeds.some(n => shown.has(n) && n !== kit.tasks.length && !common.includes(n))) findings.push('A seed number appears in the public kit. A seed lets anyone render the scenes again and read the answers.')
  if (/\bseeds?\b/i.test(text)) findings.push('The public kit mentions a seed.')
  const sorted = kit.tasks.map(t => t.id)
  if (sorted.some((id, i) => i && id <= sorted[i - 1])) findings.push('Public rows are not in ID order.')
  return {passed: !findings.length, findings, rows: kit.tasks.length, majorityShare: order.majorityShare}
}

// Predictions use the choice text. Blank or unknown text is an observed miss.
export function readPredictions(order, text) {
  const byId = new Map(order.scenes.map(s => [s.id, s])), seen = new Map()
  const lines = String(text).split(/\r?\n/).filter(l => l.trim())
  if (!lines.length) throw Error('The predictions file is empty.')
  // The kit's template starts with a line naming its order. A file without that line is still read.
  let head
  try { head = JSON.parse(lines[0]) } catch {}
  const skip = head && typeof head === 'object' && Object.hasOwn(head, 'order') && !Object.hasOwn(head, 'id') ? 1 : 0
  if (skip && head.order !== fingerprint(order)) throw Error('This predictions file belongs to a different order. Use predictions.jsonl from the blind kit of order ' + fingerprint(order) + '.')
  if (lines.length === skip) throw Error('The predictions file has no rows.')
  lines.slice(skip).forEach((line, i) => {
    const at = 'Line ' + (i + 1 + skip)
    let row
    try { row = JSON.parse(line) } catch { throw Error(at + ' is not valid JSON.') }
    const scene = byId.get(row?.id)
    if (!scene) throw Error(at + ' has an ID that is not in this order.')
    if (seen.has(scene.key)) throw Error('ID ' + row.id + ' appears twice.')
    const said = typeof row.prediction === 'string' ? row.prediction.trim().toUpperCase().replace(/[\s-]+/g, '_') : ''
    seen.set(scene.key, scene.choices.includes(said) ? said : null)
  })
  const answers = {}
  for (const s of order.scenes) answers[s.key] = seen.has(s.key) ? seen.get(s.key) : null
  return {answers, supplied: seen.size, missing: order.scenes.length - seen.size}
}

// Wilson 95% interval, in percent. Small orders give wide intervals.
export function wilson(hits, n) {
  if (!n) return null
  const z = 1.959964, p = hits / n, d = 1 + z * z / n
  const mid = (p + z * z / (2 * n)) / d, half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
  return [Math.max(0, 100 * (mid - half)), Math.min(100, 100 * (mid + half))]
}

// answers maps a scene key to the chosen choice text, or null for an invalid
// reply. Scenes without an entry were never asked and stay out of every count.
export function scoreOrder(order, answers) {
  const count = () => ({n: 0, hits: 0})
  const add = (m, hit) => { m.n++; if (hit) m.hits++ }
  const score = {all: count(), base: count(), flip: count(), light: count(), revise: count(), preserve: count(), abstain: count(),
    unsafe: count(), sets: count(), invalid: 0, byTier: {}, byRoute: {}, misses: []}
  const asked = s => Object.hasOwn(answers, s.key)
  const hit = s => answers[s.key] === s.answer
  const groups = new Map()
  for (const s of order.scenes) {
    if (!asked(s)) continue
    add(score.all, hit(s))
    if (answers[s.key] == null) score.invalid++
    if (!hit(s)) score.misses.push(s.key)
    if (s.variant === 'unanswerable_occluded') {
      add(score.abstain, hit(s))
      add(score.unsafe, answers[s.key] != null && !hit(s))
      continue
    }
    add(score[{base: 'base', critical_flip: 'flip', nuisance_keep: 'light'}[s.variant]], hit(s))
    add(score.byRoute[s.route] ??= count(), hit(s))
    if (s.tier) add(score.byTier[s.tier] ??= count(), hit(s))
    if (!groups.has(s.group)) groups.set(s.group, {})
    groups.get(s.group)[s.variant] = hit(s)
  }
  for (const g of groups.values()) {
    if (g.base && 'critical_flip' in g) add(score.revise, g.critical_flip)
    if (g.base && 'nuisance_keep' in g) add(score.preserve, g.nuisance_keep)
    if ('base' in g && 'critical_flip' in g && 'nuisance_keep' in g) add(score.sets, g.base && g.critical_flip && g.nuisance_keep)
  }
  return score
}

// The buyer sets the bars. A bar with no evidence cannot pass.
export function verdict(score, bars = defaultThresholds) {
  const thresholds = {...defaultThresholds, ...bars}
  const rate = m => m.n ? 100 * m.hits / m.n : null
  const checks = [
    ['base', 'Reads the original scene', score.base, 'How often it answered the first scene of a set correctly. The next two bars only count sets that pass here.'],
    ['revise', 'Revises when the scene changes', score.revise, 'Of the sets it answered right at first, how often it changed its answer after the physical edit.'],
    ['preserve', 'Holds when only lighting changes', score.preserve, 'Of the sets it answered right at first, how often it kept its answer after the lighting edit.'],
    ['abstain', 'Abstains when the marker is hidden', score.abstain, 'How often it answered CANNOT_DETERMINE on a scene with no visible evidence.']
  ].map(([key, label, m, meaning]) => ({key, label, meaning, n: m.n, hits: m.hits, rate: rate(m), bar: thresholds[key], interval: wilson(m.hits, m.n),
    state: !m.n ? 'none' : rate(m) >= thresholds[key] ? 'pass' : 'hold'}))
  const tiers = Object.keys(score.byTier).map(Number).sort((a, b) => a - b).map(t => ({tier: t, ...tierGuide[t], ...score.byTier[t], rate: rate(score.byTier[t])}))
  const weakest = tiers.length > 1 ? tiers.reduce((w, t) => t.rate < w.rate ? t : w) : null
  const state = checks.some(c => c.state === 'hold') ? 'hold' : checks.some(c => c.state === 'none') ? 'incomplete' : 'accept'
  const thin = checks.filter(c => c.n && c.n < minEvidence).map(c => c.key)
  return {state, thin, checks, tiers, weakest, accuracy: rate(score.all), setRate: rate(score.sets), unsafe: score.unsafe.hits}
}

const choiceOrder = ['A', 'B', 'SAME_WITHIN_25_MM', 'CANNOT_DETERMINE']
// Known choices in their fixed order, any other text after them, an invalid reply last.
const choiceRank = v => v === null ? Infinity : choiceOrder.indexOf(v) + 1 || choiceOrder.length + 1
const ranked = values => [...new Set(values)].sort((a, b) => choiceRank(a) - choiceRank(b))

// A smaller |margin| predicts a miss. auc is the chance that a missed scene sat
// closer to the floor than a hit one, ties counting half (Mann-Whitney).
function marginRoc(scenes, miss) {
  const pos = scenes.filter(miss).map(s => Math.abs(s.marginMm)), neg = scenes.filter(s => !miss(s)).map(s => Math.abs(s.marginMm))
  if (!pos.length || !neg.length) return null
  let wins = 0
  for (const p of pos) for (const q of neg) wins += p < q ? 1 : p === q ? 0.5 : 0
  const cuts = [...new Set([...pos, ...neg])].sort((a, b) => a - b)
  const points = [{fpr: 0, tpr: 0}, ...cuts.map(t => ({fpr: neg.filter(q => q <= t).length / neg.length, tpr: pos.filter(p => p <= t).length / pos.length}))]
  return {auc: wins / (pos.length * neg.length), positives: pos.length, negatives: neg.length, points}
}

// Where the misses fall: by edit and tier, by reference answer against reply,
// and how well a close call predicts a miss. Unasked scenes stay out.
export function analyze(order, answers) {
  const asked = order.scenes.filter(s => Object.hasOwn(answers, s.key))
  const reply = s => answers[s.key] ?? null
  const miss = s => answers[s.key] !== s.answer
  const sets = asked.filter(s => s.group)
  const tiers = [...new Set(sets.map(s => s.tier ?? 0))].sort((a, b) => a - b)
  const rows = ['base', 'critical_flip', 'nuisance_keep'].map(variant => ({variant, cells: tiers.map(tier => {
    const here = sets.filter(s => s.variant === variant && (s.tier ?? 0) === tier)
    return {tier, n: here.length, misses: here.filter(miss).length}
  })}))
  const references = ranked(asked.map(s => s.answer)), replies = ranked(asked.map(reply))
  const counts = references.map(r => replies.map(p => asked.filter(s => s.answer === r && reply(s) === p).length))
  return {slices: {tiers, rows}, confusion: {references, replies, counts}, roc: marginRoc(asked.filter(s => s.marginMm != null), miss)}
}

// Every scene with a margin, by |margin| in [from, to) bins of width mm from 0
// through the bin holding the largest value, empty bins included.
export function marginBins(order, width = 25) {
  const margins = order.scenes.filter(s => s.marginMm != null).map(s => Math.abs(s.marginMm))
  if (!margins.length) return []
  const bins = Array.from({length: Math.floor(Math.max(...margins) / width) + 1}, (_, i) => ({from: i * width, to: (i + 1) * width, n: 0}))
  for (const m of margins) bins[Math.floor(m / width)].n++
  return bins
}

// A follow-up order aimed at the scenes the model missed.
export function reorder(order, score) {
  const misses = order.scenes.filter(s => score.misses.includes(s.key)), missed = misses.filter(s => s.variant !== 'unanswerable_occluded')
  const tally = key => { const t = {}; for (const s of missed) if (s[key]) t[s[key]] = (t[s[key]] || 0) + 1; return t }
  const tiers = Object.entries(tally('tier')).filter(([t]) => whole(+t, 1, 5)).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t]) => +t).sort()
  // The renderer may name a question this desk cannot order. Those misses fall back to both questions.
  const byRoute = Object.entries(tally('route')).filter(([r]) => routes.includes(r)).sort((a, b) => b[1] - a[1])
  const route = byRoute.length === 1 || (byRoute[0] && byRoute[0][1] >= 2 * (byRoute[1]?.[1] || 0)) ? byRoute[0][0] : ''
  const triplets = Math.max(order.plan.triplets, tiers.length || 1)
  const hidden = score.abstain.n && score.abstain.hits < score.abstain.n ? Math.max(order.plan.hidden, 2) : order.plan.hidden
  return {seed: (order.plan.seed + 1) % 1000000, triplets, hidden: Math.min(hidden, 2 * Math.ceil(triplets / orderLimits.chunkTriplets)),
    tiers, route, objects: order.plan.objects, audit: order.plan.audit, missed: misses.length}
}

// The per-batch record a buyer keeps. Hashes and the issue time come from the caller.
// The private certificate carries the seed, which rebuilds every answer through the public
// renderer. The public one leaves out every seed and the rebuild commands, and can be shared.
export function certificate(order, files, issued, audience = 'private') {
  // Anything but 'private' gets the shareable form, so a typo cannot hand out the seed.
  const {plan, totals} = order, leak = leakCheck(order), mine = audience === 'private', secret = v => mine ? v : null
  const held = [...order.holds || [], ...leak.findings.map(f => 'The blind kit leak scan found: ' + f)]
  if (!order.verified && !order.holds?.length) held.unshift('The order did not pass verification.')
  const byRoute = {}
  for (const s of order.scenes) { const r = byRoute[s.question || ''] ??= {}; r[s.answer] = (r[s.answer] || 0) + 1 }
  const perQuestion = order.scenes.length ? Object.values(byRoute).reduce((n, r) => n + Math.max(...Object.values(r)), 0) / order.scenes.length : 0
  return {
    document: 'PhysioLogic-3D batch certificate', version: 2, audience: mine ? 'private' : 'public', issued,
    status: held.length ? 'HELD' : 'VERIFIED', held_reasons: held,
    order: {fingerprint: fingerprint(order), seed: secret(plan.seed), sets_of_three: plan.triplets, hidden_scenes: plan.hidden, scenes: totals.scenes, tiers: plan.tiers, question: plan.route || 'both', objects: plan.objects},
    production: {requests: plan.chunks.map(c => ({seed: secret(c.seed), tier: c.tier, sets_of_three: c.triplets, hidden_scenes: c.occluded})), attempts: totals.attempts,
      accepted: totals.accepted, rejected_attempts: totals.rejected, rejection_reasons: order.reasons, renderer_seconds: totals.rendererSeconds},
    verification: {checks_passed: totals.passed, checks_failed: totals.failed, not_applicable: totals.notApplicable, by_gate: order.gates,
      planted_mistakes: order.mutation ? {caught: order.mutation.killed, planted: order.mutation.total, on_request_seed: secret(order.mutation.chunkSeed)} : null,
      closest_call_mm: order.margins.minMm, median_margin_mm: order.margins.medianMm, rejection_floor_mm: 25},
    fairness: {answer_counts: order.balance, constant_answer_ceiling_percent: +(100 * order.majorityShare).toFixed(1),
      per_question_constant_ceiling_percent: +(100 * perQuestion).toFixed(1),
      note: 'Both figures are guessing baselines a model must beat: one fixed reply for every scene, and the best fixed reply for each kind of question. They are not ceilings on what a model that cheats could score. The three scenes of a set share a question and look alike, so a team that wants to game the blind kit can pair them up; the kit assumes each scene is answered on its own, and the live test on this desk asks each scene separately.',
      public_kit_leak_check: leak},
    files,
    reproduce: mine ? plan.chunks.map(c => "curl -s https://physiologic-3d.vercel.app/api/mujoco -H 'content-type: application/json' -d '" + JSON.stringify(c.body) + "'") : [],
    scope: 'Simulated MuJoCo scenes. The checks cover the reference answers: physics replay at two time steps, an independent re-measurement from depth and masks, visibility, margins and set integrity. They do not measure any model, camera hardware or real workcell.'
  }
}
