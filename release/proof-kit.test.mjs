import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {proofKit, readProofPredictions} from './proof-kit.mjs'
import {zipStore} from './zip.mjs'

const evidence = new URL('../site/evidence/', import.meta.url)
const {cases, pilots} = JSON.parse(readFileSync(new URL('workspace.json', evidence)))
const traces = pilots[0].traces.filter(t => t.condition === 'visual')
const cameras = new Map(cases.map(c => [c.case_id, readFileSync(new URL(c.images.camera, evidence))]))
const cameraBytes = id => cameras.get(id)
const kit = proofKit(cases, traces, cameraBytes)
const files = new Map(kit.files.map(f => [f.name, f.data]))
const rows = name => files.get(name).trim().split('\n').map(line => JSON.parse(line))
const tasks = rows('tasks.jsonl')
const template = rows('predictions.jsonl')
const sceneFor = task => cases.find(c => files.get(task.image) === cameras.get(c.case_id))
const lines = entries => entries.map(row => JSON.stringify(row)).join('\r\n')
const score = text => readProofPredictions(cases, traces, text)

test('ZIP is reproducible and contains only unlabelled visual tasks, instructions and template', () => {
  assert.equal(kit.taskCount, 160)
  assert.equal(kit.imageCount, 40)
  assert.equal(files.size, 43)
  assert.equal(tasks.length, 160)
  assert.equal(new Set(tasks.map(t => t.id)).size, 160)
  assert.deepEqual(template, tasks.map(({id}) => ({id, prediction: ''})))
  const zip = zipStore(kit.files)
  assert.deepEqual(zip, zipStore(proofKit([...cases].reverse(), [...traces].reverse(), cameraBytes).files))
  assert.doesNotMatch(Buffer.from(zip).toString('latin1'), /triplet-|occluded-|answer_index|ground_truth|source_index|process_truth|critical_flip|nuisance_keep/)
  for (const row of tasks) {
    assert.deepEqual(Object.keys(row), ['id', 'image', 'question', 'choices'])
    assert.match(row.image, /^images\/[a-f0-9]{8}\.png$/)
    assert.match(row.id, /^[a-f0-9]{8}$/)
    assert.equal(row.question, sceneFor(row).question)
    assert.deepEqual(Object.keys(row.choices), ['A', 'B', 'C', 'D'])
  }
  for (const scene of cases) {
    const trials = tasks.filter(row => sceneFor(row) === scene)
    const original = traces.filter(t => t.case_id === scene.case_id)
    assert.deepEqual(trials.map(row => Object.values(row.choices)).sort(),
      original.map(t => t.displayed.map(d => d.text)).sort())
  }
})

test('reversed predictions score by ID and displayed letter, independently of pilot responses', () => {
  const answers = tasks.map(task => ({
    id: task.id,
    prediction: Object.keys(task.choices).find(k => task.choices[k] === sceneFor(task).answer_text)
  }))
  const perfect = score('\uFEFF' + lines(answers.reverse()) + '\n')
  assert.equal(perfect.length, 160)
  for (const [i, t] of perfect.entries()) {
    const truth = traces[i].displayed.find(d => d.is_ground_truth)
    assert.equal(t.case_id, traces[i].case_id)
    assert.equal(t.shift, traces[i].shift)
    assert.equal(t.strict_correct, true)
    assert.equal(t.strict_valid, true)
    assert.equal(t.raw_response, truth.letter)
    assert.equal(t.normalized.semantic_text, truth.text)
    assert.equal(t.normalized.confidence, null)
  }
  const fixed = score(lines(template.map(({id}) => ({id, prediction: 'A'}))))
  assert.equal(fixed.filter(t => t.strict_correct).length, 40)
  assert.ok(fixed.every(t => t.normalized.semantic_text === t.displayed[0].text))
})

test('malformed, incomplete, ambiguous and foreign uploads fail before scoring', () => {
  const valid = template.map(({id}) => ({id, prediction: 'D'}))
  assert.throws(() => score(''), /Missing 160/)
  assert.throws(() => score(lines(valid.slice(1))), /Missing 1 of 160/)
  assert.throws(() => score(lines([...valid, valid[0]])), /Duplicate/)
  assert.throws(() => score(lines([{id: 'foreign', prediction: 'D'}])), /Unknown/)
  assert.throws(() => score('null'), /Unknown/)
  assert.throws(() => score('{'), /Invalid JSON/)
  for (const prediction of ['', 'a', 'D ', 'E', 'CANNOT_DETERMINE', ['B'], 1, null, undefined]) {
    assert.throws(() => score(lines([{id: valid[0].id, prediction}])), /prediction/)
  }
  assert.throws(() => score(lines([{...valid[0], answer: 'A'}])), /prediction/)
  assert.throws(() => proofKit(cases, traces.slice(1), cameraBytes), /four visual/)
  assert.throws(() => proofKit(cases, traces, () => undefined), /Missing camera/)
})
