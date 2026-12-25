import test from 'node:test'
import assert from 'node:assert/strict'
import {interpretBrief as parse} from './brief.mjs'
import {validateOrder} from './desk-core.mjs'
import {families, preset} from './engine.mjs'

const routing = '100 warehouse navigation tasks for model evaluation, robot side 2, seed 42, batch size 25, PNG, max majority 70%'
const paired = '50 paired inspection visibility problems'

test('requested settings are ready to merge into Factory orders', () => {
  const a = parse(routing), b = parse(paired)
  assert.deepEqual(a.patch, {count:100, preset:'warehouse', family:'route', purpose:'evaluate',
    seed:'42', batch:25, format:'png', maxMajority:70})
  assert.equal(a.robot, 2)
  assert.deepEqual(b.patch, {count:50, preset:'inspection', family:'visibility', mode:'counterfactual'})
  assert.ok(!('robot' in b))
  assert.ok(b.matched.includes('Count · 50 pairs'))
  for (const text of [routing, paired]) {
    const {patch, robot, warnings, matched} = parse(text)
    assert.deepEqual(warnings, [])
    assert.equal(matched.length, Object.keys(patch).length + Number(robot !== undefined))
    const world = preset(patch.preset)
    if (robot !== undefined) world.robot = robot
    validateOrder({world, mode:'standard', purpose:'evaluate', brief:text, batch:100, seed:'42',
      minYield:100, maxMajority:70, format:'jsonl', target:85, cost:null, ...patch})
  }
})

test('all Factory capabilities, sampling modes and format combinations', () => {
  for (const [key, label] of Object.entries(families)) {
    assert.deepEqual(parse('2 ' + label + ' tasks').patch, {count:2, family:key})
  }
  for (const [mode, phrase] of Object.entries({standard:'standard', multi:'multi-task', variation:'vary dimensions',
    counterfactual:'counterfactual', targeted:'decision boundary'})) {
    assert.equal(parse(phrase).patch.mode, mode)
  }
  for (const [format, phrase] of Object.entries({png:'JSONL + PNG', hf:'ImageFolder + PNG',
    json:'JSON + SVG', csv:'CSV + SVG', jsonl:'JSONL + SVG'})) {
    assert.deepEqual(parse(phrase).patch, {format})
  }
  assert.deepEqual(parse('20 multi-task plans for training').patch, {count:20, mode:'multi', purpose:'train'})
  assert.deepEqual(parse('assembly, human review').patch, {preset:'assembly', purpose:'review'})
  assert.deepEqual(parse('sorting stress test').patch, {preset:'sorting', purpose:'stress'})
})

test('numbers, quality limits and opaque seed tokens', () => {
  assert.deepEqual(parse('1,000 tasks, batch size 15, top answer ≤ 70%, min yield >= 95%, required model score 0%, hourly cost 1.5').patch,
    {count:1000, batch:15, minYield:95, maxMajority:70, target:0, cost:1.5})
  assert.deepEqual(parse('Seed Train-007_NAVIGATION').patch, {seed:'Train-007_NAVIGATION'})
  assert.deepEqual(parse('Seed 0007').patch, {seed:'0007'})
  assert.deepEqual(parse('seed png').patch, {seed:'png'})
})

test('contradictory choices are omitted, independent fields remain available', () => {
  for (const phrase of ['warehouse or inspection', 'navigation and visibility', 'seed 42, seed 43',
    'training and model evaluation', 'CSV + PNG', 'structured JSON or JSONL', 'standard and paired',
    '10 plans, 20 plans', 'batch 3, batch 4', 'robot side 2, robot side 3']) {
    const result = parse('min yield 90%, ' + phrase)
    assert.deepEqual(result.patch, {minYield:90}, phrase)
    assert.equal(result.robot, undefined)
    assert.ok(result.warnings.length, phrase)
  }
})

test('out-of-range values and unsupported units never become valid settings', () => {
  for (const phrase of ['1,001 plans', '-2 tasks', '0 problems', '3.5 problems', 'batch -1', 'batch 1.1',
    'robot side 2.5', 'robot side 0', 'robot side 3 meters', 'robot side 1.5m', 'robot side 41',
    'min yield 0%', 'max majority 125%', 'top answer >= 70%', 'model score -1%', 'hourly cost -2',
    'seed ' + 'a'.repeat(61), 'seed', '30 to 90 plans', 'no PNG', 'SVG', 'PDF', 'custom grid', 'video',
    'no known fields', '', null, 'x'.repeat(601)]) {
    const result = parse(phrase)
    assert.deepEqual(result.patch, {}, phrase)
    assert.equal(result.robot, undefined, phrase)
    assert.ok(result.warnings.length, phrase)
  }
})

test('partial matches never add defaults or run text', () => {
  assert.deepEqual(parse('inspection').patch, {preset:'inspection'})
  const result = parse('100 multi-task reachability questions')
  assert.deepEqual(result.patch, {mode:'multi'})
  assert.equal(result.warnings.length, 2)
  const input = 'seed <script>throw(1)</script> warehouse'
  assert.deepEqual(parse(input).patch, {preset:'warehouse'})
  assert.deepEqual(parse(routing), parse(routing))
})
