// Rebuild with node stats.mjs from release/. No inference calls or downloads.
import assert from 'node:assert/strict'
import {readFileSync, writeFileSync} from 'node:fs'

const file = name => new URL('./evidence/' + name, import.meta.url)
const rows = readFileSync(file('sonnet.jsonl'), 'utf8').trim().split(/\r?\n/).map(JSON.parse)
const keys = JSON.parse(readFileSync(file('sonnet-key.json'), 'utf8'))
const options = ['A', 'B', 'SAME_WITHIN_25_MM', 'CANNOT_DETERMINE']
const conditions = ['visual', 'blueprint', 'blind']
const variants = ['base', 'critical_flip', 'nuisance_keep']
const samples = new Map()
const clusters = new Map()

// Decode each raw reply, undo the displayed option rotation and compare with
// the independent case key before using any recorded correctness flag.
assert.equal(rows.length, 480)
assert.equal(Object.keys(keys).length, 40)
for (const r of rows) {
  assert.equal(r.served_model, 'claude-sonnet-4-6')
  assert.ok(conditions.includes(r.condition))
  assert.ok([0,1,2,3].includes(r.shift))
  const key = keys[r.case_id]
  assert.ok(key)
  assert.deepEqual(key.choices.slice().sort(), options.slice().sort())
  assert.equal(r.answer_index, key.answer_index)
  const reply = JSON.parse(r.raw_response).final_answer
  assert.ok(/^[ABCD]$/.test(reply) || reply === 'CANNOT_DETERMINE')
  const decoded = reply === 'CANNOT_DETERMINE' ? reply : options[('ABCD'.indexOf(reply) + r.shift) % 4]
  assert.equal(key.choices[r.prediction], decoded)
  const hit = decoded === key.choices[key.answer_index]
  assert.equal(r.correct, hit)
  const token = [r.case_id,r.condition,r.shift].join('/')
  assert.ok(!samples.has(token))
  samples.set(token, Number(hit))
  const hidden = r.triplet_id === null
  if (hidden) {
    assert.match(r.case_id, /^occluded-\d{3}$/)
    assert.equal(r.variant, 'unanswerable_occluded')
  } else {
    assert.match(r.triplet_id, /^triplet-\d{3}$/)
    assert.equal(r.case_id, r.triplet_id + '-' + r.variant)
    assert.ok(variants.includes(r.variant))
  }
  const id = hidden ? r.case_id : r.triplet_id
  if (!clusters.has(id)) clusters.set(id, {id, seed:r.seed, hidden})
  assert.equal(clusters.get(id).seed, r.seed)
}
assert.equal(clusters.size, 16)
assert.equal(new Set(Array.from(clusters.values(), g => g.seed)).size, 16)
const sum = a => a.reduce((x,y) => x+y, 0)
const counts = (name, condition) => sum([0,1,2,3].map(i => {
  const k = [name,condition,i].join('/')
  assert.ok(samples.has(k), 'Missing response ' + k)
  return samples.get(k)
}))
const blocks = [...clusters.values()].sort((a,b) => a.seed - b.seed).map(g => {
  const cases = g.hidden ? [g.id] : variants.map(v => g.id + '-' + v)
  const scores = Object.fromEntries(conditions.map(c => [c,cases.map(id => counts(id,c))]))
  return {...g, cases, ...scores}
})
const triplets = blocks.filter(g => !g.hidden)
assert.equal(triplets.length, 12)
assert.deepEqual(variants.map((_,i) => sum(triplets.map(g => g.visual[i]))), [40,25,43])
assert.deepEqual(conditions.map(c => sum(blocks.flatMap(g => g[c]))), [124,116,72])

// Exact distribution for iid draws of n whole clusters with replacement.
// Collapse ordered draws that produce the same (paired gain, sample size).
function exactInterval(pairs) {
  let states = new Map([[0, new Map([[0,1n]])]])
  for (let i = 0; i < pairs.length; i++) {
    const next = new Map()
    for (const [size, gains] of states) for (const {gain,n} of pairs) {
      if (!next.has(size+n)) next.set(size+n,new Map())
      const dst = next.get(size+n)
      for (const [k,multiplicity] of gains)
        dst.set(k+gain, (dst.get(k+gain) ?? 0n) + multiplicity)
    }
    states = next
  }
  const support = []
  for (const [n, gains] of states) for (const [gain,count] of gains)
    support.push({gain,n,count})
  support.sort((a,b) => a.gain*b.n - b.gain*a.n)
  const total = BigInt(pairs.length) ** BigInt(pairs.length)
  assert.equal(support.reduce((s,r) => s+r.count, 0n),total)
  function quantile(fortieths) {
    let accumulated = 0n
    for (const r of support) {
      accumulated += r.count
      if (40n * accumulated >= fortieths * total) return 100*r.gain/r.n
    }
    throw Error('Incomplete bootstrap distribution')
  }
  return {orderedDraws: String(total), interval95pp:[quantile(1n),quantile(39n)]}
}

// Repeat by Monte Carlo to check the exact calculation. Reset the stream per
// comparison so the two triplet contrasts use exactly the same resamples.
const seed = 20261219
const repetitions = 100000
function simulation(pairs) {
  let state = seed
  const limit = 2**32 - (2**32 % pairs.length)
  function index() {
    let x
    do {
      state = (state + 0x6D2B79F5) | 0
      let z = Math.imul(state ^ state >>> 15, 1 | state)
      z ^= z + Math.imul(z ^ z >>> 7, 61 | z)
      x = (z ^ z >>> 14) >>> 0
    } while (x >= limit)
    return x % pairs.length
  }
  const draws = new Float64Array(repetitions)
  for (let i = 0; i < repetitions; i++) {
    let left = 0, right = 0, n = 0
    for (let j = 0; j < pairs.length; j++) {
      const p = pairs[index()]
      left += p.left
      right += p.right
      n += p.n
    }
    draws[i] = 100 * (left - right) / n
  }
  draws.sort()
  return [draws[repetitions/40 - 1], draws[39*repetitions/40 - 1]]
}
function compare(groups,left,right) {
  const pairs = groups.map(g => {
    const a = left(g), b = right(g)
    assert.equal(a.length,b.length)
    return {left:sum(a), right:sum(b), gain:sum(a)-sum(b), n:4*a.length}
  })
  const correctLeft = sum(pairs.map(p => p.left))
  const correctRight = sum(pairs.map(p => p.right))
  const responsesPerSide = sum(pairs.map(p => p.n))
  return {
    clusters:groups.length, correctLeft, correctRight, responsesPerSide,
    differencePp:100*(correctLeft-correctRight)/responsesPerSide,
    ...exactInterval(pairs), monteCarlo95pp:simulation(pairs)
  }
}
const comparisons = {
  originalMinusPhysical:compare(triplets, g=>[g.visual[0]], g=>[g.visual[1]]),
  originalMinusLighting:compare(triplets, g=>[g.visual[0]], g=>[g.visual[2]]),
  cameraMinusBlind:compare(blocks, g=>g.visual, g=>g.blind)
}
const report = {
  model:'claude-sonnet-4-6', inputs:['sonnet.jsonl','sonnet-key.json'], verifiedResponses:samples.size,
  statistic:'Pooled response accuracy difference, left minus right in percentage points',
  bootstrap:'Paired cluster percentile interval. Sample n of n clusters with replacement. Preserve all rotations and both sides. Recompute the pooled denominator each time.',
  exact:'Enumerate ordered resamples by integer multiplicity. Use the smallest value reaching each cumulative probability, 0.025 and 0.975.',
  simulationCheck:{generator:'Mulberry32, cluster index by rejection sampling',seed,repetitions},
  limitations:'One recorded batch. Clusters share a generator, model and task designs. Intervals assume exchangeable independent clusters. Results are exploratory with no multiplicity adjustment.',
  comparisons,
  blocks
}
writeFileSync(file('statistics.json'), JSON.stringify(report,null,2)+'\n')
console.log(comparisons)
