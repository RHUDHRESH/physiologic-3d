import test from 'node:test'
import assert from 'node:assert/strict'
import {rigidPreset,rigidXML,simulateRigid} from './rigid.mjs'
import {gradeTask,defaultTask,checkTask,cameraPreset,blindTask} from './task-rules.mjs'

test('the blind export keeps the setup and strips imported answer fields',()=>{
 const s=cameraPreset('height')
 s.answer=s.task.name=s.bodies[0].label=s.task.rules[0].result='LEAK'
 const clean=blindTask(s)
 assert.doesNotMatch(JSON.stringify(clean),/LEAK/)
 assert.equal(clean.task.rules[0].peer,'teal')
})

test('signed height and legal scene XML',async()=>{
 const s=cameraPreset('height')
 const r=await simulateRigid(s)
 assert.equal(gradeTask(s,r).passed,true)
 assert.match(rigidXML(s),/name="orange"/)
 s.target='teal';s.task.rules[0].peer='orange'
 const swapped=await simulateRigid(s)
 assert.equal(gradeTask(s,swapped).passed,false)
 assert.ok(gradeTask(s,swapped).rows[0].value<-.3)
})
test('all, any, boundaries and trajectory measurements',async()=>{
 const spec={...rigidPreset('push'),task:defaultTask()}
 const run=await simulateRigid(spec)
 assert.equal(gradeTask(spec,run).passed,true)
 spec.task.rules.push({metric:'travel',op:'>=',threshold:10})
 assert.equal(gradeTask(spec,run).passed,false)
 spec.task.mode='any'
 assert.equal(gradeTask(spec,run).passed,true)
 spec.task.rules=[{metric:'contacts',op:'<=',threshold:run.peakContacts},
  {metric:'drift',op:'>=',threshold:1},{metric:'peak',op:'>=',threshold:.12},
  {metric:'distance',op:'>=',threshold:0,peer:'railA'}]
 assert.ok(gradeTask(spec,run).rows.every(r=>r.passed))
 assert.throws(()=>gradeTask(spec,{...run,verified:false}))
 assert.throws(()=>gradeTask(spec,{...run,frames:run.frames.slice(0,-1)}))
})
test('invalid or missing measurements cannot silently pass',async()=>{
 const spec=cameraPreset('wrist')
 const run=await simulateRigid(spec)
 assert.equal(gradeTask(spec,run,()=>({horizontal:()=>-10})).passed,false)
 assert.throws(()=>gradeTask(spec,run,()=>({horizontal:()=>NaN})))
 for(const update of [{peer:'orange'},{peer:'missing'},{threshold:Infinity},{metric:'constructor'},{op:'!='}]){
  const s=structuredClone(spec);Object.assign(s.task.rules[0],update)
  assert.ok(checkTask(s))
 }
 spec.action={type:'remove',body:'teal'}
 assert.ok(checkTask(spec))
 assert.doesNotMatch(rigidXML(spec),/name="teal"/)
})
test('occluded target differs from unavailable observation',async()=>{
 const s=cameraPreset('hidden'),r=await simulateRigid(s)
 assert.equal(gradeTask(s,r,()=>({visible:()=>0})).passed,true)
 assert.equal(gradeTask(s,r,()=>({visible:()=>1})).passed,false)
 s.task.camera.zoom=5
 assert.ok(checkTask(s))
})
