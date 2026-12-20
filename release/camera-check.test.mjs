import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {sceneSet,sceneDefaults} from './scene-engine.mjs'
import {checkBatch,faultTest} from './camera-check.mjs'
const refs=JSON.parse(readFileSync(new URL('../site/study-v2/references.json',import.meta.url)))
test('frozen scenes and negative controls',()=>{
 const a=checkBatch(refs)
 assert.deepEqual(a.errors,[])
 assert.equal(a.counts.CANNOT_DETERMINE,2)
 assert.equal(a.counts.SAME_WITHIN_25_MM,2)
 assert.equal(a.duplicates,0)
 assert.ok(faultTest(refs).every(x=>x.detected))
 assert.equal(checkBatch([...refs,...refs]).duplicates,18)
})
test('analytic labels across 4 tasks and 1-3 views',async()=>{
 for(const task of ['height','wrist','width','hidden'])for(const views of [1,2,3]){
  const s={...sceneDefaults(task),views}
  if(views===3)Object.assign(s,{heightA:120,azimuth:task==='wrist'?88:48,widthA:80})
  const scenes=(await sceneSet(s)).map((x,i)=>({...x,id:'s'+i,group:1}))
  assert.deepEqual(checkBatch(scenes).errors,[])
  assert.ok(faultTest(scenes).every(x=>x.detected))
 }
})
