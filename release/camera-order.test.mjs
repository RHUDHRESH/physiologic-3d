import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {planOrder, checkChunk, mergeOrder, blindKit, answerKey, leakCheck, readPredictions, scoreOrder, verdict, reorder, certificate, wilson, tierGuide, analyze, marginBins, orderLimits} from './camera-order.mjs'

const png = 'data:image/png;base64,iVBOR'
const question = 'Which marker center is higher along world +Z?'
// A renderer reply in the shape the live service returns, without real pixels.
function reply(chunk, fail = 0) {
  const cases = []
  for (let t = 0; t < chunk.triplets; t++) {
    const route = t % 2 ? 'world_height_order' : 'wrist_horizontal_order'
    for (const [variant, answer] of [['base', 'A'], ['critical_flip', 'B'], ['nuisance_keep', 'A']]) {
      cases.push({id: `triplet-00${t}-${variant}`, variant, route, triplet_id: 'triplet-00' + t, tier: chunk.tier, seed: chunk.seed + t,
        question, choices: ['B', 'A', 'SAME_WITHIN_25_MM', 'CANNOT_DETERMINE'], answer, camera: png + chunk.seed + t + variant.replace('_', ''),
        measurements: {margin_mm: variant === 'critical_flip' ? -60 - t : 60 + t}, parameters: {tier: chunk.tier}})
    }
  }
  for (let h = 0; h < chunk.occluded; h++) {
    cases.push({id: 'occluded-00' + h, variant: 'unanswerable_occluded', route: 'world_height_order', triplet_id: null, tier: chunk.tier, seed: chunk.seed + 90 + h,
      question, choices: ['A', 'CANNOT_DETERMINE', 'B', 'SAME_WITHIN_25_MM'], answer: 'CANNOT_DETERMINE', camera: png + chunk.seed + 'h' + h, measurements: {margin_mm: null}})
  }
  return {seed: chunk.seed, cases, summary: {passed: !fail, elapsed_seconds: 2.5, gates: {G1: {pass: 10 - fail, ...(fail ? {fail} : {}), not_applicable: 1}, G2: {pass: 30}}},
    generation: {attempts: {total: chunk.triplets + chunk.occluded + 1, accepted: chunk.triplets + chunk.occluded}, rejections: {total: 1, by_reason: {too_close: 1}}},
    mutation: chunk.body.audit ? {passed: true, killed: 20, total: 20, mutations: []} : null}
}
// The desk always salts with 16 random bytes, so the shared fixture does too.
const SALT = '0f1e2d3c4b5a69788796a5b4c3d2e1f0'
const build = (input, fail, salt = SALT) => { const plan = planOrder(input); return mergeOrder(plan, plan.chunks.map((c, i) => reply(c, i === 1 ? fail : 0)), salt) }
const sha = text => createHash('sha256').update(text).digest('hex').slice(0, 16)
const sweep = {seed: 42, triplets: 10, hidden: 4, tiers: [1, 2, 3, 4, 5]}

test('a sweep gives every tier the same number of sets and stays inside renderer limits', () => {
  const plan = planOrder(sweep)
  assert.equal(plan.scenes, 34)
  assert.equal(plan.chunks.reduce((n, c) => n + c.scenes, 0), 34)
  for (const t of [1, 2, 3, 4, 5]) assert.equal(plan.chunks.filter(c => c.tier === t).reduce((n, c) => n + c.triplets, 0), 2)
  assert.ok(plan.chunks.every(c => c.triplets >= 1 && c.triplets <= 3 && c.occluded <= 2 && c.body.seed === c.seed))
  assert.equal(new Set(plan.chunks.map(c => c.seed)).size, plan.chunks.length)
  assert.deepEqual(plan.chunks.map(c => c.body.audit), [true, false, false, false, false])
  assert.deepEqual(planOrder(sweep), plan)
})

test('a mixed order leaves the tier to the renderer and splits large orders', () => {
  const plan = planOrder({seed: 999990, triplets: 7, hidden: 0, route: 'world_height_order', objects: 'varied', audit: false})
  assert.deepEqual(plan.chunks.map(c => c.triplets), [3, 3, 1])
  assert.ok(plan.chunks.every(c => !('tier' in c.body) && c.body.routes[0] === 'world_height_order' && c.body.objects === 'varied' && !c.body.audit))
  assert.ok(plan.chunks.every(c => c.seed >= 0 && c.seed <= 999999))
})

test('invalid orders are refused with a reason', () => {
  assert.throws(() => planOrder({seed: 42, triplets: 3, tiers: [1, 2, 3, 4, 5]}), /at least 5 sets/)
  assert.throws(() => planOrder({seed: 42, triplets: 1, hidden: 3}), /0 to 2 hidden/)
  assert.throws(() => planOrder({seed: -1, triplets: 1}), /seed/)
  assert.throws(() => planOrder({seed: 1, triplets: 61}), /1 to 60/)
  assert.throws(() => planOrder({seed: 1, triplets: 2, tiers: [6]}), /tiers/)
})

test('a reply is accepted only when it matches its request', () => {
  const [chunk] = planOrder(sweep).chunks, good = reply(chunk)
  assert.equal(checkChunk(chunk, good), '')
  assert.match(checkChunk(chunk, {...good, seed: 1}), /incomplete/)
  assert.match(checkChunk(chunk, {...good, cases: good.cases.slice(1)}), /incomplete/)
  assert.match(checkChunk(chunk, {...good, cases: good.cases.map((c, i) => i ? c : {...c, answer: 'Z'})}), /question or answer/)
  assert.match(checkChunk(chunk, {...good, cases: good.cases.map((c, i) => i ? c : {...c, camera: 'x'})}), /camera image/)
  assert.match(checkChunk(chunk, {...good, cases: good.cases.map((c, i) => i ? c : {...c, tier: 5})}), /difficulty/)
})

test('merging adds every gate count and keeps sets from different chunks apart', () => {
  const order = build(sweep)
  assert.equal(order.totals.scenes, 34)
  assert.equal(order.totals.passed, 5 * 40)
  assert.equal(order.totals.failed, 0)
  assert.equal(order.totals.notApplicable, 5)
  assert.equal(order.totals.rejected, 5)
  assert.deepEqual(order.reasons, {too_close: 5})
  assert.equal(new Set(order.scenes.map(s => s.id)).size, 34)
  assert.equal(new Set(order.scenes.filter(s => s.group).map(s => s.group)).size, 10)
  assert.equal(order.margins.minMm, 60)
  assert.equal(order.mutation.killed, 20)
  assert.ok(order.complete && order.verified)
})

test('a failed check or a missing chunk holds the order', () => {
  const failed = build(sweep, 2)
  assert.equal(failed.totals.failed, 2)
  assert.equal(failed.verified, false)
  assert.equal(certificate(failed, [], 'now').status, 'HELD')
  const plan = planOrder(sweep), partial = mergeOrder(plan, [reply(plan.chunks[0])])
  assert.equal(partial.complete, false)
  assert.equal(partial.verified, false)
})

test('the blind kit carries no answers, pairing or edit names', () => {
  const order = build(sweep), kit = blindKit(order), check = leakCheck(order, kit)
  assert.deepEqual(check.findings, [])
  assert.equal(kit.tasks.length, 34)
  assert.equal(kit.images.length, 34)
  const text = kit.files.map(f => f.data).join('')
  for (const word of ['triplet', 'occluded', 'critical_flip', 'nuisance', '"answer"', 'margin']) assert.ok(!text.includes(word), word)
  assert.deepEqual(kit.tasks.map(t => t.id), kit.tasks.map(t => t.id).sort())
  const leaky = {...kit, tasks: kit.tasks.map(t => ({...t, variant: 'base'}))}
  assert.equal(leakCheck(order, leaky).passed, false)
  assert.equal(answerKey(order).trim().split('\n').length, 34)
})

test('predictions are matched by public ID and bad files are refused', () => {
  const order = build(sweep), kit = blindKit(order)
  const key = new Map(order.scenes.map(s => [s.id, s]))
  const perfect = kit.tasks.map(t => JSON.stringify({id: t.id, prediction: key.get(t.id).answer})).join('\n')
  const read = readPredictions(order, perfect)
  assert.equal(read.missing, 0)
  assert.equal(scoreOrder(order, read.answers).all.hits, 34)
  const partial = readPredictions(order, perfect.split('\n').slice(0, 30).join('\n'))
  assert.equal(partial.missing, 4)
  const s = scoreOrder(order, partial.answers)
  assert.equal(s.all.n, 34)
  assert.equal(s.all.hits, 30)
  assert.equal(s.invalid, 4)
  assert.throws(() => readPredictions(order, perfect + '\n' + perfect.split('\n')[0]), /twice/)
  assert.throws(() => readPredictions(order, '{"id":"nope","prediction":"A"}'), /not in this order/)
  assert.throws(() => readPredictions(order, 'not json'), /valid JSON/)
  assert.throws(() => readPredictions(order, ''), /empty/)
  assert.equal(readPredictions(order, JSON.stringify({id: kit.tasks[0].id, prediction: ' cannot determine '})).answers[key.get(kit.tasks[0].id).key], 'CANNOT_DETERMINE')
})

test('a model that never changes its answer is held', () => {
  const order = build(sweep)
  const always = Object.fromEntries(order.scenes.map(s => [s.key, 'A']))
  const score = scoreOrder(order, always), v = verdict(score)
  assert.deepEqual(score.base, {n: 10, hits: 10})
  assert.deepEqual(score.revise, {n: 10, hits: 0})
  assert.deepEqual(score.preserve, {n: 10, hits: 10})
  assert.deepEqual(score.abstain, {n: 4, hits: 0})
  assert.deepEqual(score.unsafe, {n: 4, hits: 4})
  assert.deepEqual(score.sets, {n: 10, hits: 0})
  assert.equal(v.state, 'hold')
  assert.deepEqual(v.thin, ['abstain'])
  assert.deepEqual(v.checks.map(c => c.state), ['pass', 'hold', 'pass', 'hold'])
  assert.equal(v.tiers.length, 5)
  assert.equal(v.tiers[4].gapMm, tierGuide[5].gapMm)
})

test('a perfect model is accepted and unasked scenes stay out of the counts', () => {
  const order = build(sweep)
  const perfect = Object.fromEntries(order.scenes.map(s => [s.key, s.answer]))
  assert.equal(verdict(scoreOrder(order, perfect)).state, 'accept')
  const some = Object.fromEntries(order.scenes.filter(s => s.variant === 'base').map(s => [s.key, s.answer]))
  const score = scoreOrder(order, some), v = verdict(score)
  assert.equal(score.all.n, 10)
  assert.equal(score.revise.n, 0)
  assert.equal(v.state, 'incomplete')
  const failing = Object.fromEntries(order.scenes.filter(s => s.variant !== 'unanswerable_occluded').map(s => [s.key, 'A']))
  assert.equal(verdict(scoreOrder(order, failing)).state, 'hold')
  assert.equal(verdict(scoreOrder(order, perfect), {revise: 100, preserve: 100, abstain: 100}).state, 'accept')
})

test('revise and preserve count only sets whose first answer was right', () => {
  const order = build({seed: 7, triplets: 2, hidden: 0})
  const answers = Object.fromEntries(order.scenes.map(s => [s.key, s.answer]))
  const firstBase = order.scenes.find(s => s.variant === 'base')
  answers[firstBase.key] = 'B'
  const score = scoreOrder(order, answers)
  assert.deepEqual(score.revise, {n: 1, hits: 1})
  assert.deepEqual(score.sets, {n: 2, hits: 1})
  assert.deepEqual(score.misses, [firstBase.key])
})

test('a follow-up order aims at the tiers and question that were missed', () => {
  const order = build(sweep)
  const answers = Object.fromEntries(order.scenes.map(s => [s.key, s.tier >= 4 && s.route === 'world_height_order' && s.variant === 'critical_flip' ? 'A' : s.answer]))
  const next = reorder(order, scoreOrder(order, answers))
  assert.deepEqual(next.tiers, [4, 5])
  assert.equal(next.route, 'world_height_order')
  assert.equal(next.seed, 43)
  assert.doesNotThrow(() => planOrder(next))
  const clean = reorder(order, scoreOrder(order, Object.fromEntries(order.scenes.map(s => [s.key, s.answer]))))
  assert.equal(clean.missed, 0)
  assert.doesNotThrow(() => planOrder(clean))
})

test('the certificate records the order, the checks and how to rebuild it', () => {
  const order = build(sweep), cert = certificate(order, [{name: 'tasks.jsonl', sha256: 'ab', bytes: 3}], '2026-12-20T02:00:00Z')
  assert.equal(cert.status, 'VERIFIED')
  assert.equal(cert.order.scenes, 34)
  assert.equal(cert.verification.checks_passed, 200)
  assert.deepEqual(cert.verification.planted_mistakes, {caught: 20, planted: 20, on_request_seed: 42})
  assert.equal(cert.reproduce.length, 5)
  assert.ok(cert.reproduce[0].includes('"seed":42'))
  assert.equal(cert.fairness.public_kit_leak_check.passed, true)
  assert.ok(!JSON.stringify(cert).includes('iVBOR'))
})

test('the interval narrows as evidence grows', () => {
  assert.equal(wilson(0, 0), null)
  const small = wilson(5, 10), large = wilson(500, 1000)
  assert.ok(small[0] < 25 && small[1] > 75)
  assert.ok(large[0] > 46 && large[1] < 54)
})

const perfectAnswers = order => Object.fromEntries(order.scenes.map(s => [s.key, s.answer]))
// Trapezoid area under an ROC step curve.
const area = pts => pts.slice(1).reduce((a, p, i) => a + (p.fpr - pts[i].fpr) * (p.tpr + pts[i].tpr) / 2, 0)

test('slices count asked sets by variant and tier and put each miss in its own cell', () => {
  const order = build(sweep), answers = perfectAnswers(order)
  const flips = order.scenes.filter(s => s.variant === 'critical_flip' && s.tier === 3)
  for (const s of flips) answers[s.key] = 'A'
  answers[order.scenes.find(s => s.variant === 'base' && s.tier === 1).key] = null
  for (const s of order.scenes.filter(s => !s.group)) answers[s.key] = 'A'
  const {slices} = analyze(order, answers)
  assert.deepEqual(slices.tiers, [1, 2, 3, 4, 5])
  assert.deepEqual(slices.rows.map(r => r.variant), ['base', 'critical_flip', 'nuisance_keep'])
  assert.ok(slices.rows.every(r => r.cells.map(c => c.tier).join() === '1,2,3,4,5'))
  const cells = slices.rows.flatMap(r => r.cells)
  assert.equal(cells.reduce((n, c) => n + c.n, 0), order.scenes.filter(s => s.group).length)
  assert.equal(cells.reduce((n, c) => n + c.misses, 0), 3)
  assert.deepEqual(slices.rows[1].cells[2], {tier: 3, n: 2, misses: 2})
  assert.deepEqual(slices.rows[0].cells[0], {tier: 1, n: 2, misses: 1})
  // A hidden scene at tier 4 is asked too, but it is not part of a set.
  const some = Object.fromEntries(order.scenes.filter(s => s.variant === 'base' && s.tier <= 2 || !s.group && s.tier === 4).map(s => [s.key, s.answer]))
  assert.equal(Object.keys(some).length, 5)
  const part = analyze(order, some).slices
  assert.deepEqual(part.tiers, [1, 2])
  assert.deepEqual(part.rows.map(r => r.cells.map(c => c.n)), [[2, 2], [0, 0], [0, 0]])
  assert.deepEqual(analyze(build({seed: 7, triplets: 2, hidden: 0}), {}).slices, {tiers: [], rows: [
    {variant: 'base', cells: []}, {variant: 'critical_flip', cells: []}, {variant: 'nuisance_keep', cells: []}]})
  const mixed = build({seed: 7, triplets: 2, hidden: 0})
  assert.deepEqual(analyze(mixed, perfectAnswers(mixed)).slices.tiers, [0])
})

test('the confusion table counts every asked scene and gives invalid replies the last column', () => {
  const order = build(sweep), answers = perfectAnswers(order)
  const [flip] = order.scenes.filter(s => s.variant === 'critical_flip')
  const [hidden1, hidden2] = order.scenes.filter(s => s.variant === 'unanswerable_occluded')
  answers[flip.key] = 'SAME_WITHIN_25_MM'
  answers[hidden1.key] = null
  answers[hidden2.key] = 'A'
  delete answers[order.scenes.find(s => s.variant === 'base').key]
  const {confusion} = analyze(order, answers)
  assert.deepEqual(confusion.references, ['A', 'B', 'CANNOT_DETERMINE'])
  assert.deepEqual(confusion.replies, ['A', 'B', 'SAME_WITHIN_25_MM', 'CANNOT_DETERMINE', null])
  assert.deepEqual(confusion.counts, [
    [19, 0, 0, 0, 0],
    [0, 9, 1, 0, 0],
    [1, 0, 0, 2, 1]])
  assert.equal(confusion.counts.flat().reduce((a, b) => a + b, 0), 33)
  assert.deepEqual(analyze(order, perfectAnswers(order)).confusion.replies, ['A', 'B', 'CANNOT_DETERMINE'])
  answers[flip.key] = 'Z'
  assert.deepEqual(analyze(order, answers).confusion.replies, ['A', 'B', 'CANNOT_DETERMINE', 'Z', null])
})

test('the margin ROC is empty without both misses and hits and ranks misses by closeness', () => {
  const order = build(sweep)
  assert.equal(analyze(order, perfectAnswers(order)).roc, null)
  assert.equal(analyze(order, Object.fromEntries(order.scenes.map(s => [s.key, null]))).roc, null)
  assert.equal(analyze(order, {}).roc, null)
  // Hidden scenes are always missed here, but they carry no margin and stay out.
  const missWhere = pick => Object.fromEntries(order.scenes.map(s => [s.key, s.marginMm == null || pick(Math.abs(s.marginMm)) ? 'SAME_WITHIN_25_MM' : s.answer]))
  const close = analyze(order, missWhere(m => m === 60)).roc
  assert.equal(close.auc, 1)
  assert.deepEqual([close.positives, close.negatives], [15, 15])
  assert.deepEqual(close.points, [{fpr: 0, tpr: 0}, {fpr: 0, tpr: 1}, {fpr: 1, tpr: 1}])
  const far = analyze(order, missWhere(m => m === 61)).roc
  assert.equal(far.auc, 0)
  assert.deepEqual(far.points, [{fpr: 0, tpr: 0}, {fpr: 1, tpr: 0}, {fpr: 1, tpr: 1}])
  const tier = analyze(order, Object.fromEntries(order.scenes.map(s => [s.key, s.tier === 2 || s.marginMm === -61 ? 'SAME_WITHIN_25_MM' : s.answer]))).roc
  // Misses: 3 at 60 mm, 7 at 61 mm. Hits: 12 at 60 mm, 8 at 61 mm. (36 / 2 + 24 + 56 / 2) / 200.
  assert.ok(Math.abs(tier.auc - 0.35) < 1e-12, String(tier.auc))
  for (const roc of [close, far, tier]) assert.ok(Math.abs(area(roc.points) - roc.auc) < 1e-12, String(roc.auc))
})

test('the AUC is the chance a missed scene was closer than a hit one, ties counting half', () => {
  const scene = (key, marginMm) => ({key, answer: 'A', marginMm, group: null, variant: 'base', tier: null})
  const order = {scenes: [scene('a', 10), scene('b', -20), scene('c', 20), scene('d', 30), scene('e', null), scene('f', 5)]}
  const roc = analyze(order, {a: 'B', b: null, c: 'A', d: 'A', e: 'B'}).roc
  // Misses {10, 20} against hits {20, 30}: 1 + 1 + 0.5 (the tie at 20) + 1 = 3.5 of 4 pairs.
  assert.equal(roc.auc, 0.875)
  assert.deepEqual([roc.positives, roc.negatives], [2, 2])
  assert.deepEqual(roc.points, [{fpr: 0, tpr: 0}, {fpr: 0, tpr: 0.5}, {fpr: 0.5, tpr: 1}, {fpr: 1, tpr: 1}])
  assert.equal(area(roc.points), 0.875)
})

test('margin bins count every scene with a margin in contiguous bins from zero', () => {
  const order = build(sweep), bins = marginBins(order)
  assert.deepEqual(bins, [{from: 0, to: 25, n: 0}, {from: 25, to: 50, n: 0}, {from: 50, to: 75, n: 30}])
  assert.equal(bins.reduce((n, b) => n + b.n, 0), order.scenes.filter(s => s.marginMm != null).length)
  const fine = marginBins(order, 1)
  assert.equal(fine.length, 62)
  assert.ok(fine.every((b, i) => b.from === i && b.to === i + 1))
  assert.deepEqual([fine[60].n, fine[61].n], [15, 15])
  assert.deepEqual(marginBins({scenes: [{marginMm: -25}, {marginMm: 0}, {marginMm: 24.9}, {marginMm: null}]}), [{from: 0, to: 25, n: 2}, {from: 25, to: 50, n: 1}])
  assert.deepEqual(marginBins({scenes: [{marginMm: null}]}), [])
})

test('abstaining on most first scenes cannot earn an accept', () => {
  const order = build({seed: 9, triplets: 60, hidden: 20, tiers: [1, 2, 3, 4, 5]})
  const sets = [...new Set(order.scenes.filter(s => s.group).map(s => s.group))].slice(0, 10)
  const answers = Object.fromEntries(order.scenes.map(s => [s.key, sets.includes(s.group) ? s.answer : 'CANNOT_DETERMINE']))
  const v = verdict(scoreOrder(order, answers))
  assert.equal(v.checks[0].key, 'base')
  assert.equal(v.checks[0].state, 'hold')
  assert.equal(v.state, 'hold')
  assert.equal(verdict(scoreOrder(order, Object.fromEntries(order.scenes.map(s => [s.key, 'CANNOT_DETERMINE'])))).state, 'hold')
})

test('a failed checker self-test holds the order and a salt changes every public ID', () => {
  const plan = planOrder(sweep), batches = plan.chunks.map(c => reply(c))
  assert.equal(mergeOrder(plan, batches).verified, true)
  const weak = batches.map((b, i) => i ? b : {...b, mutation: {passed: false, killed: 19, total: 20, mutations: []}})
  assert.equal(mergeOrder(plan, weak).verified, false)
  const plain = mergeOrder(plan, batches).scenes.map(s => s.id), salted = mergeOrder(plan, batches, 'a1b2').scenes.map(s => s.id)
  assert.equal(salted.filter(id => plain.includes(id)).length, 0)
  assert.throws(() => readPredictions(mergeOrder(plan, batches, 'a1b2'), JSON.stringify({id: plain[0], prediction: 'A'})))
  const bad = {...batches[0], cases: batches[0].cases.map((c, i) => i ? c : {...c, camera: c.camera + '" onerror="x'})}
  assert.notEqual(checkChunk(plan.chunks[0], bad), '')
})

// An attacker holds the public IDs and this source, and guesses the private key of the first ID.
// Every step of an FNV-style mix is a bijection, so one right guess rebuilds the ID of every other key.
function walkBack(ids, keys) {
  const inv = m => { let x = m; for (let i = 0; i < 5; i++) x = Math.imul(x, 2 - Math.imul(m, x)); return x }
  const unshift = (y, k) => { let x = y; for (let i = 0; i < 32; i++) x = y ^ x >>> k; return x }
  const P = [16777619, 3266489917], M = [0x85ebca6b, 0xc2b2ae35], S = [15, 13], tail = k => ',' + JSON.stringify(k) + ']'
  const out = (st, k, L) => { for (const ch of tail(k)) st = Math.imul(st ^ ch.charCodeAt(0), P[L]); st = Math.imul(st ^ st >>> S[L], M[L]); return ((st ^ st >>> 16) >>> 0).toString(16).padStart(8, '0') }
  const known = new Set(ids)
  let best = {}
  for (const guess of keys) {
    const mid = [0, 1].map(L => {
      let st = unshift(Math.imul(unshift(parseInt(ids[0].slice(8 * L, 8 * L + 8), 16), 16), inv(M[L])), S[L])
      for (const ch of [...tail(guess)].reverse()) st = Math.imul(st, inv(P[L])) ^ ch.charCodeAt(0)
      return st
    })
    const found = {}
    for (const k of keys) { const id = out(mid[0], k, 0) + out(mid[1], k, 1); if (known.has(id)) found[id] = k }
    if (Object.keys(found).length > Object.keys(best).length) best = found
  }
  return best
}

test('a public ID cannot be walked back to its private key without the salt', () => {
  const order = build(sweep), ids = blindKit(order).tasks.map(t => t.id)
  const names = [...['000', '001', '002'].flatMap(t => ['base', 'critical_flip', 'nuisance_keep'].map(v => 'triplet-' + t + '-' + v)), 'occluded-000', 'occluded-001']
  const keys = [...Array(25).keys()].flatMap(c => names.map(n => 'c' + String(c).padStart(2, '0') + '/' + n))
  assert.ok(order.scenes.every(s => keys.includes(s.key)))
  assert.ok(Object.keys(walkBack(ids, keys)).length <= 1)
  for (const s of order.scenes) assert.equal(s.id, sha(JSON.stringify(['scene', SALT, s.key])))
})

test('an order without a long random salt fails the leak scan, since its IDs can be rebuilt from the seed', () => {
  const plan = planOrder(sweep), batches = plan.chunks.map(c => reply(c))
  for (const salt of ['', 'a1b2']) {
    const order = mergeOrder(plan, batches, salt)
    assert.match(leakCheck(order).findings.join(' '), /not salted/)
    assert.equal(certificate(order, [], 'now').status, 'HELD')
  }
  assert.deepEqual(leakCheck(mergeOrder(plan, batches, SALT)).findings, [])
})

test('the certificate says why it is held, and a self-test that misses or never returns holds it', () => {
  const plan = planOrder(sweep), batches = plan.chunks.map(c => reply(c)), cert = order => certificate(order, [], 'now')
  const good = cert(mergeOrder(plan, batches, SALT))
  assert.equal(good.status, 'VERIFIED')
  assert.deepEqual(good.held_reasons, [])
  const weak = cert(mergeOrder(plan, batches.map((b, i) => i ? b : {...b, mutation: {passed: false, killed: 19, total: 20, mutations: []}}), SALT))
  assert.equal(weak.status, 'HELD')
  assert.deepEqual(weak.held_reasons, ['The checker self-test missed 1 of 20 planted mistakes.'])
  // A reply that drops the self-test it was asked for is not a pass, and neither is one that planted nothing.
  const dropped = mergeOrder(plan, batches.map(b => ({...b, mutation: null})), SALT)
  assert.equal(dropped.verified, false)
  assert.deepEqual(cert(dropped).held_reasons, ['The checker self-test was requested but no result came back.'])
  const none = mergeOrder(plan, batches.map((b, i) => i ? b : {...b, mutation: {passed: true, killed: 0, total: 0, mutations: []}}), SALT)
  assert.equal(none.verified, false)
  assert.equal(cert(none).status, 'HELD')
  const off = planOrder({...sweep, audit: false})
  assert.equal(mergeOrder(off, off.chunks.map(c => reply(c)), SALT).verified, true)
  assert.deepEqual(cert(build(sweep, 2)).held_reasons, ['A check failed: 2 answer checks did not pass.', 'A check failed: 1 of 5 renderer requests did not pass its own checks.'])
  const partial = cert(mergeOrder(plan, [batches[0]], SALT))
  assert.equal(partial.status, 'HELD')
  assert.equal(partial.held_reasons[0], 'The order is incomplete: 7 of 34 scenes arrived.')
  const unsalted = cert(mergeOrder(plan, batches))
  assert.equal(unsalted.held_reasons.length, 1)
  assert.match(unsalted.held_reasons[0], /^The blind kit leak scan found: .*not salted/)
  // A stale or hand-built order that says it is not verified is never stamped VERIFIED.
  const stale = cert({...mergeOrder(plan, batches, SALT), verified: false, holds: []})
  assert.equal(stale.status, 'HELD')
  assert.equal(stale.held_reasons.length, 1)
})

test('the kit and its predictions template name the order, and a file for another order is refused', () => {
  const order = build(sweep), kit = blindKit(order), fp = kit.fingerprint
  assert.equal(fp, sha(JSON.stringify(['order', SALT, kit.tasks.map(t => t.id)])))
  const readme = kit.files.find(f => f.name === 'README.txt').data, template = kit.files.find(f => f.name === 'predictions.jsonl').data
  assert.ok(readme.includes(fp))
  assert.deepEqual(JSON.parse(template.split('\n')[0]), {order: fp})
  assert.equal(certificate(order, [], 'now').order.fingerprint, fp)
  const blank = readPredictions(order, template)
  assert.deepEqual([blank.supplied, blank.missing], [34, 0])
  const key = new Map(order.scenes.map(s => [s.id, s]))
  const rows = kit.tasks.map(t => JSON.stringify({id: t.id, prediction: key.get(t.id).answer}))
  assert.equal(readPredictions(order, [JSON.stringify({order: fp}), ...rows].join('\n')).supplied, 34)
  assert.equal(readPredictions(order, rows.join('\n')).supplied, 34)
  // Same plan and renderer replies, another salt: another order.
  const other = build(sweep, 0, 'ffeeddccbbaa99887766554433221100'), otherKit = blindKit(other)
  assert.notEqual(otherKit.fingerprint, fp)
  assert.throws(() => readPredictions(order, [JSON.stringify({order: otherKit.fingerprint}), ...rows].join('\n')), /different order/)
  assert.equal(otherKit.tasks.filter(t => key.has(t.id)).length, 0)
  assert.throws(() => readPredictions(order, otherKit.tasks.map(t => JSON.stringify({id: t.id, prediction: 'A'})).join('\n')), /not in this order/)
  assert.throws(() => readPredictions(order, JSON.stringify({order: fp})), /no rows/)
  assert.throws(() => readPredictions(order, JSON.stringify({order: fp}) + '\nnot json'), /^Error: Line 2 /)
})

const loud = {seed: 731942, triplets: 10, hidden: 4, tiers: [1, 2, 3, 4, 5]}
const seedsOf = order => [order.plan.seed, ...order.plan.chunks.map(c => c.seed), ...order.scenes.map(s => s.sceneSeed)]
const numbersIn = text => new Set((text.match(/\b\d+\b/g) || []).map(Number))

test('the public kit never carries a seed, the salt or a private name, and the leak scan catches one that does', () => {
  const order = build(loud), kit = blindKit(order)
  const text = kit.files.map(f => f.name + '\n' + f.data).join('\n') + kit.images.map(i => i.name).join('\n'), shown = numbersIn(text)
  assert.deepEqual(seedsOf(order).filter(n => shown.has(n)), [])
  assert.ok(!text.includes(SALT))
  for (const s of order.scenes) for (const secret of [s.key, s.group, s.variant].filter(Boolean)) assert.ok(!text.includes(secret), secret)
  assert.ok(!/tier|difficulty|seed|curl|mujoco/i.test(text))
  assert.ok(kit.tasks.every(t => Object.keys(t).join() === 'id,image,question,choices'))
  assert.deepEqual(leakCheck(order, kit).findings, [])
  const add = (name, extra) => ({...kit, files: kit.files.map(f => f.name === name ? {...f, data: f.data + extra + '\n'} : f)})
  for (const extra of ['Order 731942', 'Request ' + order.plan.chunks[3].seed, 'Scene ' + order.scenes[5].sceneSeed, SALT, 'seed: see the test owner'])
    for (const name of ['README.txt', 'predictions.jsonl']) assert.equal(leakCheck(order, add(name, extra)).passed, false, name + ': ' + extra)
  // Numbers the kit shows anyway, the row count and the renderer's own question text, are not a seed.
  const small = build({seed: 34, triplets: 10, hidden: 4, tiers: [1, 2, 3, 4, 5]})
  assert.deepEqual(leakCheck(small).findings, [])
  const two = build({seed: 2, triplets: 4, hidden: 0})
  const grid = {...two, scenes: two.scenes.map(s => ({...s, question: 'The tabletop displays a calibrated 2 cm square grid. ' + s.question}))}
  assert.deepEqual(leakCheck(grid).findings, [])
  // A renderer that writes a scene seed into one question is caught.
  const loose = {...order, scenes: order.scenes.map((s, i) => i ? s : {...s, question: s.question + ' Scene ' + s.sceneSeed + '.'})}
  assert.equal(leakCheck(loose).passed, false)
  assert.ok(!leakCheck(loose).findings.join(' ').includes(String(order.scenes[0].sceneSeed)))
})

test('the seed and the rebuild commands live only in the private certificate', () => {
  const order = build(loud), files = [{name: 'tasks.jsonl', sha256: 'ab', bytes: 3}]
  const mine = certificate(order, files, '2026-12-20T02:00:00Z'), shared = certificate(order, files, '2026-12-20T02:00:00Z', 'public')
  assert.deepEqual([mine.audience, shared.audience], ['private', 'public'])
  assert.equal(mine.reproduce.length, 5)
  assert.ok(mine.reproduce[0].includes('"seed":731942'))
  assert.deepEqual(shared.reproduce, [])
  // Only an exact 'private' gets the seed. A typo gets the shareable form.
  for (const typo of ['Private', 'privat', true]) assert.deepEqual([certificate(order, files, 'now', typo).audience, certificate(order, files, 'now', typo).reproduce], ['public', []])
  const text = JSON.stringify(shared), shown = numbersIn(text)
  assert.deepEqual(seedsOf(order).filter(n => shown.has(n)), [])
  assert.ok(!/curl|mujoco|seed":\d/.test(text))
  for (const cert of [mine, shared]) assert.ok(!JSON.stringify(cert).includes(SALT))
  assert.deepEqual([shared.status, shared.held_reasons, shared.order.fingerprint, shared.order.scenes], [mine.status, mine.held_reasons, mine.order.fingerprint, 34])
  const kit = blindKit(order)
  assert.ok(!kit.files.some(f => /certificate/i.test(f.name) || f.data.includes('reproduce')))
})

test('the certificate reports the best constant answer per question as a baseline, not a ceiling', () => {
  // A fixed reply can only be chosen per question the model can read. The fixture uses one question text for every scene.
  const order = build({seed: 5, triplets: 1, hidden: 2}), fair = certificate(order, [], 'now').fairness
  assert.equal(fair.constant_answer_ceiling_percent, 40)
  assert.equal(fair.per_question_constant_ceiling_percent, 40)
  assert.match(fair.note, /baselines a model must beat/)
  assert.match(fair.note, /not ceilings on .*cheat/)
  // Rebuilt with the scorer: the best fixed reply for each question, summed.
  for (const o of [build(sweep), order, build({seed: 9, triplets: 7, hidden: 5})]) {
    let hits = 0
    for (const route of new Set(o.scenes.map(s => s.question)))
      hits += Math.max(...['A', 'B', 'SAME_WITHIN_25_MM', 'CANNOT_DETERMINE'].map(c => scoreOrder(o, Object.fromEntries(o.scenes.filter(s => s.question === route).map(s => [s.key, c]))).all.hits))
    assert.equal(certificate(o, [], 'now').fairness.per_question_constant_ceiling_percent, +(100 * hits / o.scenes.length).toFixed(1))
  }
})

test('a follow-up order is always one the planner accepts, and it counts every missed scene', () => {
  const orders = []
  for (const tiers of [[], [2], [1, 4], [1, 2, 3], [1, 2, 3, 4, 5]]) for (const triplets of [1, 2, 3, 5, 7]) for (const hidden of [0, 1, 2, 3]) {
    let plan
    try { plan = planOrder({seed: 999999, triplets, hidden, tiers}) } catch { continue }
    orders.push(mergeOrder(plan, plan.chunks.map(c => reply(c)), SALT))
  }
  // A renderer can name a question this desk cannot order by itself.
  const odd = orders.slice(0, 8).map(o => ({...o, scenes: o.scenes.map(s => ({...s, route: 'world_depth_order'}))}))
  const patterns = [() => true, () => false, s => !s.group, s => !!s.group, s => s.tier === 5, s => s.variant === 'critical_flip', s => s.route === 'world_height_order']
  let checked = 0
  for (const order of [...orders, ...odd]) for (const miss of patterns) {
    const score = scoreOrder(order, Object.fromEntries(order.scenes.map(s => [s.key, miss(s) ? 'SAME_WITHIN_25_MM' : s.answer])))
    const next = reorder(order, score)
    assert.doesNotThrow(() => planOrder(next), JSON.stringify(next))
    assert.equal(next.missed, score.misses.length)
    checked++
  }
  assert.ok(checked > 300, String(checked))
  // Only hidden scenes missed: the follow-up keeps the sets and asks for hidden scenes.
  const order = build(sweep), next = reorder(order, scoreOrder(order, Object.fromEntries(order.scenes.map(s => [s.key, s.group ? s.answer : 'A']))))
  assert.deepEqual([next.missed, next.triplets, next.hidden], [4, 10, 4])
  assert.doesNotThrow(() => planOrder(next))
})

// mulberry32, so the random orders are the same on every run.
const prng = seed => () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }

test('200 random orders the planner accepts all stay inside renderer limits', () => {
  const rand = prng(20261220), pick = n => Math.floor(rand() * n), [lo, hi] = orderLimits.triplets
  let accepted = 0, refused = 0, most = 0
  while (accepted < 200) {
    const input = {seed: pick(1000000), triplets: lo + pick(hi - lo + 1), hidden: pick(orderLimits.hidden[1] + 1), tiers: [1, 2, 3, 4, 5].filter(() => rand() < 0.5),
      route: ['', 'wrist_horizontal_order', 'world_height_order'][pick(3)], objects: rand() < 0.5 ? 'classic' : 'varied', audit: rand() < 0.5}
    let plan
    try { plan = planOrder(input) } catch { refused++; continue }
    accepted++
    const {chunks} = plan, what = JSON.stringify(input)
    most = Math.max(most, chunks.length)
    assert.ok(chunks.length >= 1 && chunks.length <= 25, what)
    for (const c of chunks) {
      assert.ok(c.triplets >= 1 && c.triplets <= orderLimits.chunkTriplets, what)
      assert.ok(c.occluded >= 0 && c.occluded <= orderLimits.chunkHidden, what)
      assert.ok(Number.isInteger(c.seed) && c.seed >= 0 && c.seed <= 999999, what)
      assert.equal(c.scenes, 3 * c.triplets + c.occluded)
      assert.deepEqual([c.body.seed, c.body.triplets, c.body.occluded, c.body.tier, c.body.audit], [c.seed, c.triplets, c.occluded, c.tier ?? undefined, input.audit && c.index === 0])
    }
    assert.equal(new Set(chunks.map(c => c.seed)).size, chunks.length, what)
    assert.equal(chunks.reduce((n, c) => n + c.scenes, 0), plan.scenes)
    assert.equal(plan.scenes, 3 * input.triplets + input.hidden)
    assert.equal(chunks.reduce((n, c) => n + c.occluded, 0), input.hidden)
    const shares = (input.tiers.length ? input.tiers : [null]).map(t => chunks.filter(c => c.tier === t).reduce((n, c) => n + c.triplets, 0))
    assert.equal(shares.reduce((a, b) => a + b, 0), input.triplets)
    assert.ok(Math.max(...shares) - Math.min(...shares) <= 1, what)
  }
  assert.ok(refused > 0 && most > 10, refused + ' ' + most)
})

test('a tampered renderer reply cannot be certified', () => {
  const plan = planOrder({seed: 3, triplets: 6, hidden: 2, tiers: [1, 2]}), good = plan.chunks.map(c => reply(c))
  // A failed self-test on the request that asked for it stands, even if a later request sends a passing one.
  const late = good.map((b, i) => i === 0 ? {...b, mutation: {passed: false, killed: 3, total: 20, mutations: []}} : i === 1 ? {...b, mutation: {passed: true, killed: 20, total: 20, mutations: []}} : b)
  assert.equal(mergeOrder(plan, late, 's'.repeat(32)).verified, false)
  // One planted mistake is not the promised self-test.
  assert.equal(mergeOrder(plan, good.map((b, i) => i ? b : {...b, mutation: {passed: true, killed: 1, total: 1, mutations: []}}), 's'.repeat(32)).verified, false)
  const gates = g => ({...good[0], summary: {...good[0].summary, gates: g}})
  assert.notEqual(checkChunk(plan.chunks[0], gates({})), '')
  assert.notEqual(checkChunk(plan.chunks[0], gates({G1: {pass: 10, fail: -2}})), '')
  const hidden = good.find(b => b.cases.some(c => c.variant === 'unanswerable_occluded')), at = good.indexOf(hidden)
  assert.notEqual(checkChunk(plan.chunks[at], {...hidden, cases: hidden.cases.map(c => c.variant === 'unanswerable_occluded' ? {...c, answer: 'A'} : c)}), '')
})
