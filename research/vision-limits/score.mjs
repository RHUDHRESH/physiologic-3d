// Validate identity, completeness and provenance before scoring the direct responses.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const hash = data => createHash('sha256').update(data).digest('hex')
export function score(tier,repeat=false) {
  assert(['pilot','stress'].includes(tier))
  const dir = new URL(tier === 'pilot' ? './' : 'stress/', import.meta.url)
  const bytes = file => readFileSync(new URL(file, dir))
  const manifest = bytes('public/manifest.json').toString().replaceAll('\r\n','\n')
  const data = JSON.parse(bytes(repeat?'repeat.json':'responses.json'))
  assert.equal(data.tier, tier)
  assert.equal(hash(manifest), data.manifestSha256)
  const questions = JSON.parse(manifest)
  const ids = questions.map(q => q.id)
  const key = JSON.parse(bytes('key.json'))
  assert.equal(ids.length, tier === 'stress' ? 15 : 9)
  assert.equal(new Set(ids).size, ids.length)
  assert.deepEqual(key.map(k => k.id).sort(), ids)
  const sets = Object.groupBy(key, k => k.triplet)
  for (const rows of Object.values(sets)) {
    assert.deepEqual(rows.map(r => r.variant), ['base','flip','invariant'])
    assert.equal(rows[0].answer, rows[2].answer)
    assert.notEqual(rows[0].answer, rows[1].answer)
  }
  const cases = key.map(({id,triplet,variant,answer,sha256}) => {
    const q = questions.find(q => q.id === id)
    assert.equal(q.image, id+'.png')
    assert.equal(hash(bytes('public/'+q.image)), sha256)
    assert.equal(id, sha256.slice(0,10))
    return {id, triplet, variant, answer, prompt:q.prompt}
  })
  const models = data.runs.map(({model,raw}) => {
    const replies = JSON.parse(raw)
    assert.deepEqual(Object.keys(replies), repeat ? [...ids].reverse() : ids)
    assert.deepEqual(Object.keys(replies).sort(), ids)
    assert.equal(JSON.stringify(replies), raw, 'noncanonical or duplicate response keys')
    const hit = r => replies[r.id] === r.answer
    const count = rows => ({hits:rows.filter(hit).length,n:rows.length})
    const original = Object.values(sets).filter(rows => hit(rows[0]))
    const tasks = Object.fromEntries(Object.entries(sets).map(([k,v])=>[k,count(v)]))
    return {model, replies, tasks, ...count(key),
      complete:Object.values(sets).filter(rows=>rows.every(hit)).length,
      sets:Object.keys(sets).length, flip:count(original.map(r=>r[1])),
      keep:count(original.map(r=>r[2])),hidden:count(key.filter(r=>r.answer==='CANNOT_DETERMINE')),
      missed:key.filter(r=>!hit(r)).map(r=>r.id)}
  })
  assert.equal(models.length, 3)
  assert.equal(new Set(models.map(m=>m.model)).size, 3)
  return {tier, order:repeat?'reverse':'forward', cases, models}
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify([score('pilot'),score('stress'),score('stress',true)],null,2))
}
