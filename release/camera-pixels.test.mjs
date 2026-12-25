import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { audit, auditPair } from './camera-pixels.mjs'

const read = name => readFileSync(new URL('../site/study-v2/' + name, import.meta.url))
const refs = JSON.parse(read('references.json'))
const prompts = JSON.parse(read('public/manifest.json'))
const png = ref => read('public/' + ref.id + '.png')
const prompt = ref => prompts.find(p => p.id === ref.id)

test('all frozen composites reproduce the saved audit and the public scene set', () => {
  const report = audit()
  assert.deepEqual(report, JSON.parse(read('pixel-audit.json')))
  assert.equal(report.total, 18)
  assert.equal(report.matched, 18)
  assert.equal(new Set(report.scenes.map(s => s.sha256)).size, 18)
  assert.deepEqual(report.scenes.map(s => s.id).sort(), prompts.map(p => p.id).sort())
  for (const scene of report.scenes) {
    const ref = refs.find(r => r.id === scene.id)
    for (const view of ['room','wrist']) {
      for (const marker of ['A','B']) {
        const count = scene[view][marker].count
        const expected = ref.proof[view][marker]
        assert.ok(Math.abs(count - expected) <= 0.03 * expected)
      }
    }
    if (scene.signedMm !== null) assert.ok(Math.abs(Math.abs(scene.signedMm) - ref.marginMm) < 1)
  }
})

test('an incorrect label is rejected even without reference marker geometry', () => {
  const ref = refs.find(r => r.task === 'height' && r.answer === 'A')
  const calibration = name => ({pixelsPerMetre:ref.proof[name].pixelsPerMetre})
  const wrong = {id:ref.id, room:ref.room, wrist:ref.wrist, answer:'B',
    proof:{room:calibration('room'), wrist:calibration('wrist')}}
  const result = auditPair(wrong, prompt(ref), png(ref))
  assert.equal(result.derived, 'A')
  assert.equal(result.match, false)
})

test('substituting the flipped image changes the answer for each task', () => {
  for (const base of refs.filter(r => r.variant === 'base')) {
    const flip = refs.find(r => r.group === base.group && r.variant === 'critical_flip')
    const result = auditPair(base, prompt(base), png(flip))
    assert.equal(result.match, false)
    assert.equal(result.derived, flip.answer)
  }
})

test('rejects corrupt data before segmentation', () => {
  const bytes = png(refs[0])
  bytes[Math.floor(bytes.length / 2)] ^= 1
  assert.throws(() => auditPair(refs[0],prompt(refs[0]),bytes), /CRC/)
})
