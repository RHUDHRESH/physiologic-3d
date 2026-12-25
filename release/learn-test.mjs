import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {sample, observe, experiment, evaluate, predict, selectGroups} from './learn.mjs'
import {path} from './engine.mjs'

const run = experiment(), {recipe,predictions} = run
const read = filename => readFileSync(new URL(filename,import.meta.url),'utf8')
test('offline page embeds the same implementation',()=>{
  const source = read('Learn.html').split('<script>')[1].split('</script>')[0]
  const embedded = new Function(source.split('/* UI */')[0]+'return experiment()')()
  assert.deepEqual(embedded,run)
})
test('sampling and selection use distinct wall groups with two tasks and no answers',()=>{
  const {initial,pool,holdout} = sample(42)
  const all = [...initial,...pool,...holdout]
  assert.equal(new Set(all.map(g=>JSON.stringify(g.rows[0].world.walls))).size,all.length)
  for (const {layout,rows} of all) {
    assert.deepEqual(rows.map(r=>r.world.robot),[1,2])
    assert.deepEqual(rows[0].world.walls,rows[1].world.walls)
    for (const r of rows) {
      assert.equal(r.layout,layout)
      assert.equal(r.y,undefined)
      assert.deepEqual(observe({...r.world,answer:'no',truth:'yes',path:[[0,2]]}),r.x)
    }
  }
  const {layouts,models,stats,budget} = recipe
  assert.deepEqual(layouts.initial,initial.map(g=>g.layout))
  assert.deepEqual(layouts.holdout,holdout.map(g=>g.layout))
  assert.deepEqual(layouts.random,pool.slice(0,budget).map(g=>g.layout))
  assert.deepEqual(layouts.targeted,selectGroups(pool,models.before,stats,budget).map(g=>g.layout))
  assert.notDeepEqual(layouts.targeted,layouts.random)
  assert.equal(stats.reduce((n,b)=>n+b.n,0),64)
  assert.equal(stats.reduce((n,b)=>n+b.targeted,0),budget)
  assert.equal(stats.reduce((n,b)=>n+b.random,0),budget)
})
test('labels, weights and Data lab ROC AUC reproduce all five reported models',()=>{
  const math = read('Data.html').split('<script id="math">')[1].split('</script>')[0]
  const {parseData,rankCurve} = new Function(math+';return {parseData,rankCurve}')()
  const records = parseData('predictions.jsonl',predictions.map(r=>JSON.stringify(r)).join('\n'))
  assert.equal(records.length,240)
  for (const row of records) assert.equal(row.label,path(row.world).length?'yes':'no')
  for (const [key,m] of Object.entries(recipe.models)) {
    for (const row of records) assert.equal(row[key],predict(m,observe(row.world)))
    const curve = rankCurve(records,'label',key,'yes')
    assert.ok(Math.abs(curve.auc-recipe.metrics[key].auc)<1e-12)
    const correct = records.map(r=>(r[key]>=.5)===(r.label==='yes'))
    assert.equal(correct.filter(Boolean).length/240,recipe.metrics[key].accuracy)
    assert.equal(correct.filter((ok,i)=>i%2===1 && ok && correct[i-1]).length/120,recipe.metrics[key].pairAccuracy)
  }
  assert.notDeepEqual(recipe.models.before.weights,recipe.models.score.weights)
  assert.deepEqual(recipe.models.robotOnly.indices,[0])
  assert.deepEqual(recipe.models.densityOnly.indices,[1])
})
test('changing budget keeps holdout and first fit fixed, changing seed redraws layouts',()=>{
  const next = experiment(42,48)
  assert.deepEqual(next.recipe.layouts.holdout,recipe.layouts.holdout)
  assert.deepEqual(next.recipe.models.before,recipe.models.before)
  assert.deepEqual(next.predictions.map(r=>r.world),predictions.map(r=>r.world))
  assert.notDeepEqual(experiment(43).predictions[0].world,predictions[0].world)
  assert.throws(()=>experiment(1.5))
  assert.throws(()=>experiment(5,0))
})
test('tie credit and one-class guard',()=>{
  assert.equal(evaluate([0,1],[.4,.4]).auc,.5)
  assert.equal(evaluate([1,1],[.5,.7]).auc,null)
  assert.equal(evaluate([1,1],[.5,.7]).pairAccuracy,1)
})
