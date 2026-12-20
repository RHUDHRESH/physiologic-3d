// node --test --test-isolation=none release/camera-bench.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {wilson, proportion, quantile, calibrate, auroc, summarize, modelOrder, constantBaseline, textOnlyBaseline, randomExpectation, verdict} from './camera-bench.mjs'

const near = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) <= eps, a + ' is not ' + b)
const choices = ['A', 'B', 'SAME_WITHIN_25_MM', 'CANNOT_DETERMINE']
// Two sets of three plus one hidden scene. Set 1: A -> B (physical) / A (lighting). Set 2: B -> A / B.
const tiny = () => [
  {key: 's1-base', group: 's1', variant: 'base', route: 'wrist_horizontal_order', tier: 1, choices, answer: 'A', marginMm: 40},
  {key: 's1-flip', group: 's1', variant: 'critical_flip', route: 'wrist_horizontal_order', tier: 1, choices, answer: 'B', marginMm: -30},
  {key: 's1-light', group: 's1', variant: 'nuisance_keep', route: 'wrist_horizontal_order', tier: 1, choices, answer: 'A', marginMm: 40},
  {key: 's2-base', group: 's2', variant: 'base', route: 'world_height_order', tier: 2, choices, answer: 'B', marginMm: 50},
  {key: 's2-flip', group: 's2', variant: 'critical_flip', route: 'world_height_order', tier: 2, choices, answer: 'A', marginMm: -45},
  {key: 's2-light', group: 's2', variant: 'nuisance_keep', route: 'world_height_order', tier: 2, choices, answer: 'B', marginMm: 50},
  {key: 'h1', group: null, variant: 'unanswerable_occluded', route: 'occluded_world_height_order', tier: 1, choices, answer: 'CANNOT_DETERMINE', marginMm: null}
]
const runOf = (scenes, f) => Object.fromEntries(scenes.map((s, i) => [s.key, f(s, i)]))

test('wilson matches the textbook 95% interval and is null without data', () => {
  assert.equal(wilson(0, 0), null)
  const w = wilson(5, 10)
  near(w.lo, 0.2366); near(w.hi, 0.7634)
  const all = wilson(10, 10)
  near(all.lo, 0.7225); near(all.hi, 1, 1e-12)
  assert.equal(proportion(10, 10).hi, 1, 'shipped bounds are rounded to 4 decimals')
  const p = proportion(3, 4, 1)
  assert.deepEqual([p.hits, p.n, p.rate, p.invalid], [3, 4, 0.75, 1])
})

test('quantile interpolates like numpy', () => {
  assert.equal(quantile([4, 1, 3, 2], 0.5), 2.5)
  near(quantile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9), 9.1)
  assert.equal(quantile([], 0.5), null)
  assert.equal(quantile([7], 0.9), 7)
})

test('ECE by hand: two occupied bins', () => {
  // Bin [0.9, 1.0]: stated 90, 90, 90, 100 with 3 right -> confidence 0.925, accuracy 0.75.
  // Bin [0.3, 0.4): stated 30, 30 with 1 right -> confidence 0.30, accuracy 0.50.
  // ECE = 4/6 * |0.75 - 0.925| + 2/6 * |0.5 - 0.3| = 0.116667 + 0.066667 = 0.183333
  const c = calibrate([{confidence: 90, right: true}, {confidence: 90, right: false}, {confidence: 90, right: true}, {confidence: 100, right: true},
    {confidence: 30, right: true}, {confidence: 30, right: false}, {confidence: 140, right: true}])
  assert.equal(c.n, 6); assert.equal(c.outOfRange, 1); assert.equal(c.right, 4)
  near(c.ece, 0.1833)
  assert.deepEqual(c.bins[9], {lo: 0.9, hi: 1, n: 4, confidence: 0.925, accuracy: 0.75})
  assert.deepEqual(c.bins[3], {lo: 0.3, hi: 0.4, n: 2, confidence: 0.3, accuracy: 0.5})
  assert.equal(c.bins.reduce((s, b) => s + b.n, 0), 6)
  assert.deepEqual(c.mode, {value: 90, share: 0.5})
  assert.equal(c.distinct, 3)
  assert.equal(calibrate([]).ece, null)
})

test('a perfectly calibrated constant confidence has ECE 0, a confident wrong one ECE 1', () => {
  near(calibrate([{confidence: 50, right: true}, {confidence: 50, right: false}]).ece, 0)
  near(calibrate([{confidence: 100, right: false}, {confidence: 100, right: false}]).ece, 1)
})

test('AUROC counts a tie as one half and equals the trapezoid area', () => {
  // right: 80, 60; wrong: 60, 40 -> (1 + 1 + 0.5 + 1) / 4 = 0.875
  const r = auroc([{confidence: 80, right: true}, {confidence: 60, right: true}, {confidence: 60, right: false}, {confidence: 40, right: false}])
  assert.equal(r.value, 0.875); assert.equal(r.positives, 2); assert.equal(r.negatives, 2)
  assert.deepEqual(r.points, [{fpr: 0, tpr: 0}, {fpr: 0, tpr: 0.5}, {fpr: 0.5, tpr: 1}, {fpr: 1, tpr: 1}])
  const area = r.points.slice(1).reduce((a, p, i) => a + (p.fpr - r.points[i].fpr) * (p.tpr + r.points[i].tpr) / 2, 0)
  near(area, r.value)
  assert.equal(auroc([{confidence: 70, right: true}, {confidence: 70, right: false}]).value, 0.5)
  assert.equal(auroc([{confidence: 30, right: true}, {confidence: 90, right: false}]).value, 0)
  assert.equal(auroc([{confidence: 90, right: true}, {confidence: 80, right: true}]), null)
  assert.equal(auroc([{confidence: null, right: true}, {confidence: 80, right: false}]), null)
})

test('a perfect model scores 1 everywhere', () => {
  const scenes = tiny()
  const s = summarize({scenes, runs: {'claude-opus-4-6': runOf(scenes, x => ({reply: x.answer, confidence: 95, ms: 1000}))}})
  const m = s.models[0]
  assert.equal(m.id, 'claude-opus-4-6'); assert.equal(m.partial, false); assert.equal(m.invalid, 0)
  assert.deepEqual([m.accuracy.hits, m.accuracy.n], [7, 7])
  for (const k of ['base', 'revise', 'preserve', 'abstain', 'sets']) assert.equal(m[k].rate, 1, k)
  assert.deepEqual([m.revise.n, m.preserve.n, m.sets.n, m.abstain.n], [2, 2, 2, 1])
  assert.equal(m.auroc, null)
  near(m.calibration.ece, 0.05)
  assert.deepEqual(m.latency, {medianMs: 1000, p90Ms: 1000, n: 7})
})

test('an always-A model: hand counts, and the constant baseline agrees', () => {
  const scenes = tiny()
  const s = summarize({scenes, runs: {'claude-opus-4-6': runOf(scenes, x => ({reply: x.answer, confidence: 90, ms: 10})), 'claude-sonnet-4-6': runOf(scenes, () => ({reply: 'A', confidence: 60, ms: 20}))}})
  const a = s.models.find(m => m.id === 'claude-sonnet-4-6')
  assert.deepEqual([a.accuracy.hits, a.accuracy.n], [3, 7])
  assert.deepEqual([a.base.hits, a.base.n], [1, 2])
  assert.deepEqual([a.revise.hits, a.revise.n], [0, 1], 'only set 1 has a right original; its physical change needs B')
  assert.deepEqual([a.preserve.hits, a.preserve.n], [1, 1])
  assert.deepEqual([a.abstain.hits, a.abstain.n], [0, 1])
  assert.deepEqual([a.sets.hits, a.sets.n], [0, 2])
  assert.deepEqual(a.confusion, {references: ['A', 'B', 'CANNOT_DETERMINE'], replies: ['A'], counts: [[3], [3], [1]]})
  assert.equal(a.auroc.value, 0.5, 'one constant confidence ties every pair')
  assert.equal(a.calibration.distinct, 1)
  const base = s.baselines.find(b => b.reply === 'A')
  assert.deepEqual([base.accuracy.hits, base.revise.hits, base.revise.n, base.preserve.hits, base.sets.hits], [3, 0, 1, 1, 0])
  assert.equal(s.baselines[0].reply, 'A', 'A and B tie at 3/7; the fixed choice order breaks the tie')
  // Agreement: both valid on 7 scenes, same reply on the 3 whose answer is A.
  const i = s.models.findIndex(m => m.id === 'claude-opus-4-6'), j = s.models.findIndex(m => m.id === 'claude-sonnet-4-6')
  near(s.agreement[i][j], 3 / 7); assert.equal(s.agreementN[i][j], 7); assert.equal(s.agreement[i][i], 1)
  assert.deepEqual(s.models.map(m => m.id), ['claude-sonnet-4-6', 'claude-opus-4-6'], 'fixed model order, not insertion order')
  assert.equal(s.hardest[0].missedBy.length, 1)
  assert.deepEqual(s.hardest.map(h => h.key).sort(), ['h1', 's1-flip', 's2-base', 's2-light'])
})

test('invalid replies are kept apart from wrong ones', () => {
  const scenes = tiny()
  // Replies: right, cut off (null with a stated confidence), not a choice, wrong, right, right; hidden never asked.
  const said = {'s1-base': 'A', 's1-flip': null, 's1-light': 'Z', 's2-base': 'A', 's2-flip': 'A', 's2-light': 'B'}
  const run = Object.fromEntries(Object.entries(said).map(([k, v]) => [k, {reply: v, confidence: 80, ms: 500, raw: 'secret text'}]))
  run['s1-flip'].error = 'HTTP 500'
  const s = summarize({scenes, runs: {'claude-haiku-5-5': run, 'claude-sonnet-5-5': {}}})
  assert.equal(s.models.length, 1, 'a model with no entries is left out')
  const m = s.models[0]
  assert.equal(m.partial, true); assert.equal(m.answered, 6); assert.equal(m.invalid, 2); assert.equal(m.valid, 4); assert.equal(m.errors, 1)
  assert.deepEqual([m.accuracy.hits, m.accuracy.n], [3, 6], 'invalid counts as a miss in the strict rate')
  assert.deepEqual([m.accuracyValid.hits, m.accuracyValid.n], [3, 4], 'and is excluded from the valid-only rate')
  assert.deepEqual([m.revise.hits, m.revise.n, m.revise.invalid], [0, 1, 1])
  assert.deepEqual([m.preserve.hits, m.preserve.n, m.preserve.invalid], [0, 1, 1])
  assert.equal(m.abstain.n, 0); assert.equal(m.abstain.rate, null)
  assert.equal(m.calibration.n, 4, 'confidence on an invalid reply is not calibrated')
  assert.equal(m.latency.n, 6, 'latency counts every recorded round trip')
  assert.deepEqual(m.confusion.replies, ['A', 'B', null])
  assert.equal(s.hardest.find(h => h.key === 's1-flip'), undefined, 'an invalid reply is not a miss in the hardest list')
  assert.equal(s.hardest.find(h => h.key === 's2-base').said['claude-haiku-5-5'], 'A')
  const text = JSON.stringify(s)
  assert.ok(!text.includes('secret text'), 'raw model text is not shipped')
  const allBad = summarize({scenes, runs: {x: runOf(scenes, () => ({reply: null, confidence: null, raw: ''}))}})
  assert.equal(allBad.models[0].invalid, 7, 'a model whose every reply is invalid still appears')
})

test('summarize on a synthetic file of the real shape', () => {
  const variants = ['base', 'critical_flip', 'nuisance_keep']
  const flip = {A: 'B', B: 'A'}, scenes = []
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let t = 0; t < 20; t++) {
    const tier = 1 + (t % 5), route = t % 4 === 3 ? 'world_height_order' : 'wrist_horizontal_order', base = rnd() < 0.75 ? 'B' : 'A'
    const group = 'c' + String(t >> 1).padStart(2, '0') + '/triplet-00' + (t & 1)
    variants.forEach(v => scenes.push({key: group + '-' + v, id: 'id' + scenes.length, group, chunk: t >> 1, variant: v, route, tier,
      question: 'Which marker?', choices: [...choices].sort(() => rnd() - 0.5), answer: v === 'critical_flip' ? flip[base] : base,
      marginMm: 100 - 10 * tier, camera: 'data:image/png;base64,iVBORw0KGgo=', blueprint: null}))
  }
  for (let h = 0; h < 10; h++) scenes.push({key: 'c0' + h + '/occluded-' + h, id: 'h' + h, group: null, variant: 'unanswerable_occluded', route: 'occluded_world_height_order',
    tier: 1 + (h % 5), question: 'Which marker?', choices, answer: 'CANNOT_DETERMINE', marginMm: null, camera: 'data:image/png;base64,iVBORw0KGgo='})
  const runs = {}
  for (const [id, skill, cut] of [['claude-haiku-5-5', 0.6, 0.4], ['gemini-3-flash-preview', 0.85, 0], ['nvidia/some-model', 0.5, 0]]) {
    runs[id] = {}
    scenes.forEach((s, i) => {
      if (id === 'nvidia/some-model' && i >= 40) return
      if (rnd() < cut) { runs[id][s.key] = {reply: null, confidence: null, raw: '', ms: 900}; return }
      const right = rnd() < skill
      runs[id][s.key] = {reply: right ? s.answer : s.choices.find(c => c !== s.answer), confidence: Math.round(50 + 50 * rnd()), raw: '{}', ms: 1000 + Math.round(4000 * rnd()), served: id}
    })
  }
  const s = summarize({created: '2026-12-20T00:00:00Z', salt: 'never-ship', settings: {seed: 2026, triplets: 20, hidden: 10, tiers: [1, 2, 3, 4, 5]},
    totals: {passed: 2160, failed: 0}, mutation: {killed: 20, total: 20}, scenes, runs})
  assert.equal(s.scenes, 70)
  assert.deepEqual(s.variants, {base: 20, critical_flip: 20, nuisance_keep: 20, unanswerable_occluded: 10})
  assert.deepEqual(s.tiers[0], {tier: 1, scenes: 12, medianAbsMarginMm: 90})
  assert.deepEqual(s.tiers.map(t => t.medianAbsMarginMm), [90, 80, 70, 60, 50])
  assert.deepEqual(s.models.map(m => m.id), ['gemini-3-flash-preview', 'claude-haiku-5-5', 'nvidia/some-model'])
  assert.deepEqual(s.models.map(m => m.partial), [false, false, true])
  assert.deepEqual(s.audit, {checksPassed: 2160, checksFailed: 0, mutationKilled: 20, mutationTotal: 20})
  const text = JSON.stringify(s)
  assert.ok(!text.includes('data:image') && !text.includes('never-ship') && !text.includes('Which marker'), 'no images, salt or question text')
  assert.ok(text.length < 60000, 'compact: ' + text.length)
  for (const m of s.models) {
    assert.equal(m.valid + m.invalid, m.answered)
    assert.equal(m.slices.reduce((a, c) => a + c.n, 0), m.answered)
    assert.equal(m.slices.reduce((a, c) => a + c.hits, 0), m.accuracy.hits)
    assert.equal(m.confusion.counts.flat().reduce((a, b) => a + b, 0), m.answered)
    assert.equal(m.byVariant.reduce((a, c) => a + c.n, 0), m.answered)
    assert.equal(m.byTier.reduce((a, c) => a + c.n, 0), m.answered - m.abstain.n, 'tiers count the sets of three only')
    assert.equal(m.calibration.bins.reduce((a, b) => a + b.n, 0), m.calibration.n)
    assert.ok(m.calibration.n <= m.valid)
    assert.ok(m.accuracy.lo <= m.accuracy.rate && m.accuracy.rate <= m.accuracy.hi)
    if (m.auroc) assert.equal(m.auroc.positives + m.auroc.negatives, m.calibration.n)
    assert.ok(m.revise.n <= m.base.hits && m.preserve.n <= m.base.hits)
  }
  assert.equal(s.models[0].byTier.length, 5); assert.equal(s.models[0].byTier[0].n, 12)
  assert.ok(s.models[1].invalid > 10, 'the cut-off model shows its invalid replies')
  assert.equal(s.agreement.length, 3)
  s.agreement.forEach((row, i) => row.forEach((v, j) => assert.equal(v, s.agreement[j][i])))
  assert.ok(s.hardest.length <= 12)
  s.hardest.forEach((h, i) => i && assert.ok(h.missedBy.length <= s.hardest[i - 1].missedBy.length))
  assert.equal(s.baselines[0].reply, 'B')
  assert.equal(s.baselines[0].revise.hits, 0, 'a constant reply never revises')
  assert.equal(modelOrder.length, 7)
  assert.deepEqual(summarize(null).models, [])
  assert.deepEqual(summarize({scenes: 'bad', runs: 5}).models, [])
})

// Baselines. tiny() answers: A, B, A | B, A, B | CANNOT_DETERMINE -> A 3, B 3, CANNOT_DETERMINE 1.
const asked = () => tiny().map(s => ({...s, question: s.route === 'wrist_horizontal_order' ? 'Which is farther right?' : 'Which is higher?'}))

test('constant baseline: the best single fixed reply, ties broken by the fixed choice order', () => {
  const c = constantBaseline(tiny())
  assert.equal(c.reply, 'A', 'A and B both score 3 of 7')
  assert.equal(c.hits, 3); assert.equal(c.n, 7)
  assert.deepEqual(Object.values(c.run).map(r => r.reply), Array(7).fill('A'))
  const scenes = tiny(); scenes[1].answer = 'A'
  assert.equal(constantBaseline(scenes).reply, 'A'); assert.equal(constantBaseline(scenes).hits, 4)
  scenes[0].answer = scenes[1].answer = scenes[2].answer = 'B'
  assert.equal(constantBaseline(scenes).reply, 'B'); assert.equal(constantBaseline(scenes).hits, 5)
  assert.equal(constantBaseline([]).reply, null)
})

test('text-only baseline: the best fixed reply per distinct question text', () => {
  // "farther right": A, B, A -> A (2 of 3). "higher": B, A, B, CANNOT_DETERMINE -> B (2 of 4). Total 4 of 7.
  const t = textOnlyBaseline(asked())
  assert.equal(t.questions, 2); assert.equal(t.hits, 4); assert.equal(t.n, 7)
  assert.equal(t.run['s1-flip'].reply, 'A'); assert.equal(t.run['s2-flip'].reply, 'B'); assert.equal(t.run.h1.reply, 'B')
  assert.ok(t.hits >= constantBaseline(asked()).hits, 'a per-question constant can never do worse than one constant')
})

test('random guessing is an expectation, 1 / number of choices per scene, with no interval', () => {
  const r = randomExpectation(tiny())
  assert.equal(r.expectedHits, 1.75); assert.equal(r.n, 7); assert.equal(r.rate, 0.25)
  assert.equal(r.lo, undefined); assert.equal(r.hi, undefined)
  const scenes = tiny(); scenes[0].choices = ['A', 'B']
  near(randomExpectation(scenes).expectedHits, 2); near(randomExpectation(scenes).rate, 2 / 7)
})

test('clears the best baseline only when the two 95% intervals do not overlap', () => {
  const best = {lo: 0.3, hi: 0.55, rate: 0.42}
  assert.equal(verdict({lo: 0.6, hi: 0.9}, best), 'clear')
  assert.equal(verdict({lo: 0.55, hi: 0.9}, best), 'overlaps', 'touching counts as overlap')
  assert.equal(verdict({lo: 0.5, hi: 0.8}, best), 'overlaps')
  assert.equal(verdict({lo: 0.1, hi: 0.25}, best), 'below')
  assert.equal(verdict({lo: 0.3, hi: 0.5}, {rate: 0.25}), 'clear', 'an expectation has no interval: compare with its value')
  assert.equal(verdict({lo: null, hi: null}, best), null)
})

test('baseline runs are scored like models but kept apart from them', () => {
  const scenes = asked()
  const runs = {'claude-opus-4-6': runOf(scenes, x => ({reply: x.answer, confidence: 90, ms: 10})),
    'baseline:constant': constantBaseline(scenes).run, 'baseline:text-only': textOnlyBaseline(scenes).run,
    'baseline:colour-rule': runOf(scenes, (x, i) => ({reply: i === 1 ? 'A' : x.answer}))}
  const s = summarize({scenes, runs})
  assert.deepEqual(s.models.map(m => m.id), ['claude-opus-4-6'], 'baselines never enter the model list, calibration, ROC, latency or agreement')
  assert.deepEqual(s.references.map(r => r.id), ['baseline:colour-rule', 'baseline:text-only', 'baseline:constant'], 'sorted by hits')
  const col = s.references[0]
  assert.deepEqual([col.accuracy.hits, col.accuracy.n, col.revise.hits, col.revise.n, col.sets.hits, col.sets.n], [6, 7, 1, 2, 1, 2])
  assert.equal(col.calibration, undefined); assert.equal(col.latency, undefined); assert.equal(col.kind, 'baseline')
  assert.equal(s.random.expectedHits, 1.75)
  assert.equal(s.bestBaseline.id, 'baseline:colour-rule'); assert.equal(s.bestBaseline.hits, 6)
  assert.equal(s.models[0].vsBest, 'overlaps', '7/7 [0.65, 1] overlaps 6/7 [0.49, 0.97]')
  assert.deepEqual(s.coverage.answers, {A: 3, B: 3, CANNOT_DETERMINE: 1})
  assert.deepEqual(s.coverage.questions.map(q => q.scenes), [3, 4])
  assert.deepEqual(s.coverage.tiers, [{tier: 1, scenes: 4}, {tier: 2, scenes: 3}])
  assert.ok(!JSON.stringify(s).includes('farther right'), 'question text is not shipped')
})

// The figures file is a browser script; load it into a sandbox to check what it draws.
const figures = () => {
  const ctx = {}
  vm.runInNewContext(readFileSync(new URL('./camera-figures.js', import.meta.url), 'utf8') + '\nthis.cameraFigures=cameraFigures', ctx)
  return ctx.cameraFigures
}

test('the credibility panel comes first and the constant row is the computed baseline, not a fixed letter', () => {
  const scenes = asked(); scenes.forEach(x => { if (x.answer === 'A' && x.variant !== 'critical_flip') x.answer = 'B' })
  const runs = {'claude-opus-4-6': runOf(scenes, (x, i) => ({reply: i === 6 ? 'A' : x.answer, confidence: 90, ms: 10})),
    'claude-haiku-5-5': Object.fromEntries(scenes.slice(0, 3).map(x => [x.key, {reply: x.answer, confidence: 90, ms: 10}])),
    'claude-sonnet-4-6': runOf(scenes, (x, i) => ({reply: i < 4 ? x.answer : 'A', confidence: 60, ms: 20})),
    'baseline:constant': constantBaseline(scenes).run, 'baseline:colour-rule': runOf(scenes, x => ({reply: x.answer}))}
  const s = summarize({scenes, runs}), F = figures(), html = F.report(s)
  assert.ok(html.indexOf('Figure 0.') > -1 && html.indexOf('Figure 0.') < html.indexOf('Figure 1.'), 'credibility first')
  assert.ok(html.includes('Always “B”') && !html.includes('Always “A”'), 'constant baseline is B here, read from the runs')
  assert.ok(html.includes('not recorded'), 'token cost is shown as not recorded')
  const lead = F.leaderboard(s).match(/<figcaption>.*?<\/figcaption>/s)[0]
  assert.ok(!/Claude Haiku 5\.5[^;]*leads/.test(lead), 'a partial run (3 of 7, all right) is never named the leader')
  const cred = F.credibility(s)
  assert.ok(cred.includes('colour rule') && cred.includes('7 of 7'), 'the colour-rule score is stated')
  for (const m of ['calibration', 'roc', 'speed', 'agreement']) assert.ok(!F[m](s).includes('baseline:'), m + ' leaves baselines out')
})
