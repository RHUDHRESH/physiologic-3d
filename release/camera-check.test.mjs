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

async function trio(settings,group=1){
 const rows=await sceneSet({...sceneDefaults('height',3,3),...settings})
 return rows.map((row,i)=>({...row,id:group+'-'+i,group}))
}
test('highest two centers determine the margin, including ties and flips',async()=>{
 const tie='SAME_WITHIN_25_MM'
 for(const [views,heightA,heightB,heightC,base,flip,gap] of [
  [1,210,100,300,'C','B',90],
  [2,120,250,120,'B','C',130],
  [3,300,220,100,'A','C',80],
  [2,200,100,225,tie,'A',25],
  [3,150,150,150,tie,'A',0]
 ]){
  const scenes=await trio({views,heightA,heightB,heightC})
  const result=checkBatch(scenes)
  assert.deepEqual(result.errors,[])
  assert.deepEqual(result.checks.map(r=>r.answer),[base,flip,base])
  assert.deepEqual(result.checks.map(r=>r.signedMm),[gap,base===tie?150:gap,gap])
  assert.equal(result.counts.C,base==='C'?2:flip==='C'?1:0)
  assert.ok(faultTest(scenes).every(x=>x.detected))
  const bad=structuredClone(scenes)
  const view=['room','wrist','extra'][views-1]
  bad[1].proof[view].C=39
  assert.ok(checkBatch(bad).errors.some(e=>e.includes(view+' visibility of C')))
 }
})
test('duplicate fingerprints include the actual height and color of C',async()=>{
 const a=await trio({heightC:310},1)
 const b=await trio({heightC:280},2)
 const c=await trio({heightC:310,colorC:'green'},3)
 const d=await trio({heightC:310},4)
 const audit=checkBatch([...a,...b,...c,...d])
 assert.deepEqual(audit.errors,[])
 assert.equal(audit.duplicates,3)
 assert.deepEqual(audit.checks.filter(r=>r.duplicate).map(r=>r.id),d.map(r=>r.id))
})

test('marker solids are distinct from pillar geometry and must match the question',async()=>{
 const groups=[]
 for(const markerShape of ['sphere','cube','cylinder']){
  const rows=await trio({markerShape},groups.length+1)
  groups.push(rows)
 }
 const audit=checkBatch(groups.flat())
 assert.deepEqual(audit.errors,[])
 assert.equal(audit.duplicates,0)
 for(const row of groups[1])row.question=row.question.replaceAll('cube','sphere')
 assert.ok(checkBatch(groups[1]).errors.some(e=>e.includes('description disagrees')))
})

test('block fingerprints use geometry and ignore property order, every block needs visibility',async()=>{
 const blocks=[-225,-75,75,225].map((x,i)=>({x,y:300,w:100,d:90,h:60+i*20}))
 const generate=async(group,blocks)=>{
  const settings={...sceneDefaults('height'),markerShape:'cube',terrain:'blocks',blocks,colorA:'blue',colorB:'red'}
  return (await sceneSet(settings)).map((row,i)=>({...row,id:group+'-'+i,group}))
 }
 const a=await generate(1,blocks)
 const b=await generate(2,blocks.map((block,i)=>i===1?{...block,h:85}:block))
 const c=await generate(3,blocks.map(({h,w,d,y,x})=>({h,w,d,y,x})))
 const audit=checkBatch([...a,...b,...c])
 assert.deepEqual(audit.errors,[])
 assert.deepEqual(audit.checks.filter(r=>r.duplicate).map(r=>r.id),c.map(r=>r.id))
 assert.ok(faultTest(a).every(x=>x.detected))
 for(const view of ['room','wrist'])a[0].proof[view].terrainBlockPixels[1]=0
 assert.ok(checkBatch(a).errors.some(e=>e.includes('Visibility of block 2')))
})
