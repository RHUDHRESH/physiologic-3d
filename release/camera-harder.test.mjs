import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { harderPlans } from './camera-harder.mjs'
import { replay } from './camera-core.mjs'
import { sceneDefaults, sceneSet } from './scene-engine.mjs'

const read = name => readFileSync(new URL('../site/study-v2/'+name, import.meta.url),'utf8')
const scenes = JSON.parse(read('references.json'))
const perfect = rows => ({answers:Object.fromEntries(rows.map(row=>[row.id,{reply:row.answer}]))})

test('recorded runs generate verified follow-ups for complete successes only', async () => {
  const runs = replay(scenes, read('responses.jsonl').trim().split(/\r?\n/).map(JSON.parse))
  assert.ok(runs.length)
  for (const run of runs) {
    const plans = harderPlans(scenes, run)
    const expected = scenes.filter(row=>row.variant==='base' && scenes
      .filter(other=>other.group===row.group).every(other=>run.answers[other.id]?.reply===other.answer))
    assert.deepEqual(plans.map(p=>[p.task,p.sourceTier]),expected.map(s=>[s.task,s.tier]))
    assert.deepEqual(plans,harderPlans(scenes,run))
    for (const [i, plan] of plans.entries()) {
      assert.deepEqual(Object.keys(plan).sort(),['description','settings','sourceTier','task'])
      const rows = await sceneSet(plan.settings)
      assert.ok(rows.every(row=>row.verified))
      assert.ok(Math.abs(rows[0].marginMm-25)<Math.abs(expected[i].marginMm-25))
      assert.ok(plan.settings.relight < expected[i].settings.relight)
    }
  }
})

test('all tasks at maximum tier keep camera count and terrain with fresh lighting',async()=>{
  for (const task of ['height','wrist','width','hidden']) {
    const settings = {...sceneDefaults(task,5),views:3,terrain:'steps'}
    const rows = (await sceneSet(settings)).map((row,i)=>({...row,id:'sample'+i,group:0}))
    const [plan] = harderPlans(rows,perfect(rows))
    assert.equal(plan.settings.views,3)
    assert.equal(plan.settings.terrain,'steps')
    assert.equal(plan.settings.tier,5)
    assert.ok(plan.settings.light < settings.light)
    assert.ok(plan.settings.relight < settings.relight)
    const [base] = await sceneSet(plan.settings)
    assert.ok(Math.abs(base.marginMm-25) <= Math.abs(rows[0].marginMm-25))
    assert.equal(settings.light,100)
  }
})

test('reject missing, duplicate, incorrect and invalid results',()=>{
  const rows = scenes.slice(0,3), run = perfect(rows)
  assert.deepEqual(harderPlans(rows.slice(0,2),run),[])
  assert.deepEqual(harderPlans([...rows,rows[0]],run),[])
  for (const result of [undefined,{reply:'B'},{reply:'A',invalid:true},{reply:'A',error:'timeout'}]) {
    run.answers[rows[0].id] = result
    assert.deepEqual(harderPlans(rows,run),[])
  }
})
