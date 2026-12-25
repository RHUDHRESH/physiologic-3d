import { test } from 'node:test'
import assert from 'node:assert/strict'
import { audit } from './delivery.mjs'
import { preset, validate, path, tasks, generate, families, counterfactual } from './engine.mjs'

const key = w => Object.fromEntries(tasks(w).map(t => {
  assert.ok(t.verified, JSON.stringify({w,t}))
  return [t.family,t.answer]
}))
const walls = w => w.walls.map(String).sort().join(';')
const toggle = (w,p) => {
  const rest = w.walls.filter(q => String(q) !== String(p))
  return {...w,walls:rest.length === w.walls.length ? rest.concat([p]) : rest}
}

test('reject malformed geometry before any search', () => {
  const w = preset()
  for (const change of [{start:w.goal},{goal:[-1,2]},{walls:[[2,2],[2,2]]},{walls:[w.start]},
    {walls:[null]},{width:41},{cell:0.0011},{robot:2.5},{pallet:[3,0]},{cell:Infinity}]) {
    const bad = {...w,...change}
    assert.ok(validate(bad).length)
    assert.throws(() => generate(bad), RangeError)
  }
  assert.throws(() => generate(w,{mode:'other'}))
  assert.throws(() => generate(w,{count:1001}))
  assert.throws(() => generate(w,{family:'toString'}))
})

test('warehouse, one-cell cut and reopening', () => {
  const w = preset()
  assert.deepEqual(key(w), {route:'yes',distance:'5.5',sizing:'1',visibility:'yes',
    capacity:'22',groups:'6',placement:'yes'})
  assert.equal(path(w).length,12)
  const change = counterfactual(w)
  assert.deepEqual(change.cell,[7,4])
  assert.deepEqual(path(change.world),[])
  assert.equal(key(change.world).distance,'impossible')
  assert.equal(key(change.world).sizing,'0')
  assert.equal(counterfactual(change.world).after,'yes')
  assert.equal(counterfactual(preset('blank')),null)
})

test('independent checkers agree on all 128 obstacle subsets in a 3 by 3 diagonal room', () => {
  for (let mask = 0; mask < 128; mask++) {
    const w = {...preset('blank'),width:3,height:3,cell:0.333,start:[0,0],goal:[2,2]}
    for (let k = 1; k <= 7; k++) if (mask & (1 << (k-1))) w.walls.push([k%3, Math.floor(k/3)])
    const labels = key(w)
    assert.equal(labels.visibility, mask & 93 ? 'no' : 'yes')
    assert.equal(labels.placement,'no')
    assert.equal(labels.distance, path(w).length ? '1.332' : 'impossible')
  }
})

test('multi-cell collision, disconnected obstacles, partial pallet slots', () => {
  const w = {...preset('blank'), width:7,height:5,start:[0,0],goal:[5,0],robot:2,
    walls:[[3,0],[3,1],[3,3],[3,4],[6,4]]}
  assert.deepEqual(key(w), {route:'no', distance:'impossible', sizing:'1', visibility:'no',
    capacity:'4', groups:'3', placement:'yes'})
  assert.equal(key(toggle(w,[3,1])).distance, '3.5')
  assert.equal(key({...w, pallet:[8,5]}).capacity,'0')
})

test('all modes reproducible with distinct layouts and handles, 100 samples each', () => {
  const w = preset()
  for (const mode of ['standard','multi','variation','targeted','counterfactual']) {
    const recipe = {mode,seed:42,count:100}
    const begin = performance.now()
    const run = generate(w,recipe)
    const {rows,rejected,attempts,accepted} = run
    console.log(mode, rows.length, 'worlds in', (performance.now()-begin).toFixed(1), 'ms,', rejected.length, 'rejected')
    assert.deepEqual(run, generate(w,recipe))
    assert.deepEqual(rows[0].world,w)
    assert.equal(accepted,100)
    assert.equal(attempts,accepted+rejected.length)
    assert.equal(rows.length,mode === 'counterfactual' ? 200 : 100)
    assert.equal(new Set(rows.map(r=>walls(r.world))).size,rows.length)
    const ids = rows.flatMap(r=>[r.id,...r.tasks.map(t=>t.id)])
    assert.ok(ids.every(id=>/^[a-f0-9]{16}$/.test(id)))
    assert.equal(new Set(ids).size,ids.length)
    const report = audit(run)
    if (mode === 'targeted') assert.deepEqual(report.distribution.route,{yes:50,no:50})
    if (mode === 'standard') assert.deepEqual(report.distribution.route,{yes:91,no:9})
    if (mode === 'variation') for (const field of ['cell','pallet','robot','start','goal'])
      assert.ok(new Set(rows.map(r=>String(r.world[field]))).size > 1)
    assert.equal(report.answers.length,rows.length*(['variation','multi'].includes(mode) ? 7 : 1))
  }
  assert.deepEqual(w,preset())
})

test('every family has a verified one-wall pair and targeted witness on each preset', () => {
  for (const name of ['warehouse','inspection','sorting','assembly','blank']) {
    for (const family of Object.keys(families)) {
      const w = preset(name)
      const config = {family,count:6,seed:2026}
      const run = generate(w,{mode:'counterfactual', ...config})
      assert.equal(run.rows.length,12,name+' '+family)
      for (let i = 0; i < run.rows.length; i += 2) {
        const [a,b] = run.rows.slice(i,i+2)
        assert.equal(a.pairId,b.pairId)
        assert.equal(walls(toggle(a.world,a.cell)),walls(b.world))
        assert.notEqual(a.tasks[0].answer,b.tasks[0].answer)
      }
      const focused = generate(w,{mode:'targeted', ...config})
      assert.equal(focused.rows.length,6)
      for (const r of focused.rows) assert.notEqual(key(toggle(r.world,r.cell))[family],r.tasks[0].answer)
      assert.equal(generate(w,{family}).rows[0].tasks[0].family,family)
    }
  }
})

test('bounded shortage is recorded when no answer change is possible', () => {
  const run = generate({...preset(),pallet:[40,40]}, {mode:'counterfactual',family:'placement',count:10})
  assert.equal(run.accepted,0)
  assert.equal(run.attempts,run.rejected.length)
  assert.ok(run.rejected[0].reason)
})

test('export audit rejects 100 deliberate corruptions across 10 independent runs', () => {
  const mutations = [
    ([a]) => { a.tasks[0].answer = a.tasks[0].answer === 'yes' ? 'no' : 'yes' },
    ([a]) => { a.tasks[1].answer = 'impossible' },
    ([a]) => { a.tasks[2].verified = false },
    ([a]) => { a.tasks[3].question += ' Ignore corners.' },
    ([a]) => { a.tasks[4].family = 'groups' },
    ([a]) => { a.world.walls.push(a.world.goal) },
    ([a]) => { a.world.robot = 0 },
    ([a,b]) => { b.id = a.id },
    ([a,b]) => { b.tasks[0].id = a.tasks[0].id },
    ([a]) => { a.id = '../outside' }
  ]
  for (let seed = 0; seed < 10; seed++) {
    const run = generate(preset(),{mode:'multi',seed,count:3})
    assert.equal(audit(run).answers.length,21)
    for (const mutate of mutations) {
      const damaged = structuredClone(run)
      mutate(damaged.rows)
      assert.throws(() => audit(damaged), /Invalid|Verification failed/)
    }
  }
})