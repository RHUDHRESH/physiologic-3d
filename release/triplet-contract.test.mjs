import assert from 'node:assert/strict'
import test from 'node:test'
import {sceneDefaults,sceneSet} from './scene-engine.mjs'
import {checkBatch} from './camera-check.mjs'

const tie='SAME_WITHIN_25_MM'
const cases={
  height:[
    [{heightA:145,heightB:120},tie],
    [{heightA:105,heightB:210,markerShape:'cylinder'},'B'],
    [{objectCount:3,heightA:210,heightB:130,heightC:270,markerShape:'cube'},'C']
  ],
  wrist:[
    [{azimuth:90,depth:0},tie],
    [{azimuth:30,depth:-45},'B'],
    [{azimuth:155,depth:35},'A']
  ],
  hidden:[
    [{heightA:130,heightB:110,cover:'A'},tie],
    [{heightA:110,heightB:225,cover:'B'},'B'],
    [{heightA:205,heightB:120,cover:'A'},'A']
  ],
  width:[
    [{widthA:110,widthB:85},tie],
    [{widthA:75,widthB:125,shape:'box'},'B'],
    [{widthA:130,widthB:65},'A']
  ]
}

async function generate(task,overrides,views){
  const s={...sceneDefaults(task,views+1,overrides.objectCount),...overrides,views,
    seed:137*views,relight:20+views*15,ranges:{spacing:[320,360],light:[80,120]}}
  const rows=await sceneSet(s,views)
  return rows.map((row,i)=>({...row,id:task+'-'+views+'-'+i,group:task+'-'+views}))
}

for(const [task,fixtures] of Object.entries(cases))test(task+' generates a matched original, answer change and relighting',async()=>{
  const batch=[]
  for(const [index,[settings,expected]] of fixtures.entries()){
    const rows=await generate(task,settings,index+1)
    const [base,flip,keep]=rows
    assert.deepEqual(rows.map(r=>r.variant),['base','critical_flip','nuisance_keep'])
    assert.equal(base.answer,expected)
    assert.notEqual(flip.answer,base.answer)
    assert.equal(keep.answer,base.answer)
    for(const r of rows){
      assert.equal(r.verified,true)
      assert.equal(r.question,base.question)
      assert.deepEqual(r.choices,base.choices)
      assert.deepEqual(r.settings,base.settings)
    }
    // Check the actual physical change independently of the stored labels.
    const pillar=(row,id)=>row.spec.bodies.find(b=>b.id==='pillar'+id).size
    if(task==='height'||task==='width'){
      const axis=task==='height'?2:0
      const ids=settings.objectCount===3?['A','B','C']:['A','B']
      const values=row=>ids.map(id=>pillar(row,id)[axis])
      assert.notDeepEqual(values(flip),values(base))
      assert.equal(flip.answer,ids[values(flip).indexOf(Math.max(...values(flip)))])
    }else if(task==='wrist'){
      assert.deepEqual(flip.spec,base.spec)
      assert.notEqual(flip.wrist.azimuth,base.wrist.azimuth)
    }else{
      assert.equal(flip.answer,'CANNOT_DETERMINE')
      assert.equal(flip.proof.hidden,settings.cover)
      assert.ok(flip.spec.bodies.some(b=>b.id==='roof'))
      assert.equal(flip.proof.room[settings.cover],0)
    }
    assert.deepEqual(keep.spec,base.spec)
    assert.deepEqual(keep.frame.poses,base.frame.poses)
    for(const view of ['room','wrist','extra'].filter(k=>base.proof[k])){
      assert.equal(base[view].light,flip[view].light)
      assert.ok(keep[view].light<base[view].light)
      assert.deepEqual(keep[view],{...base[view],light:base[view].light*(base.settings.relight/100)})
      assert.deepEqual(keep.proof[view],base.proof[view])
    }
    batch.push(...rows)
  }
  assert.deepEqual(checkBatch(batch).errors,[])
})

const mutations={
  'unknown variant':a=>a[1].variant='flip',
  'duplicate variant with a fresh ID':a=>a.push({...a[0],id:'duplicate'}),
  'duplicate ID':a=>a[2].id=a[1].id,
  'missing group':a=>a.forEach(r=>delete r.group),
  'missing original':a=>a.shift(),
  'missing change':a=>a.splice(1,1),
  'missing relighting':a=>a.pop(),
  'missing proof':a=>delete a[2].proof,
  'wrong group':a=>a[2].group='other',
  'swapped variants':a=>[a[0].variant,a[2].variant]=[a[2].variant,a[0].variant],
  'unchanged answer':a=>a[1].answer=a[0].answer,
  'changed answer under relighting':a=>a[2].answer=a[1].answer,
  'internally consistent wrong answers':a=>[a[0].answer,a[1].answer,a[2].answer]=[a[1].answer,a[0].answer,a[1].answer],
  'changed settings':a=>a[1].settings={...a[1].settings,seed:99},
  'changed question':a=>a[1].question+=' Extra instruction',
  'changed choices':a=>a[1].choices.reverse(),
  'changed route':a=>a[2].route='other',
  'different camera pose':a=>a[2].room.elevation++,
  'altered marker mask':a=>a[2].proof.room.A++,
  'no actual relighting':a=>{
    for(const r of a)r.settings.relight=100
    for(const k of ['room','wrist','extra'])a[2][k].light=a[0][k].light
  }
}
for(const task of Object.keys(cases))test(task+' audit rejects malformed triplets',async()=>{
  const original=await generate(task,cases[task][1][0],2)
  assert.equal(checkBatch(original).ok,true)
  for(const [name,mutate] of Object.entries(mutations)){
    const rows=structuredClone(original)
    mutate(rows)
    assert.equal(checkBatch(rows).ok,false,name)
  }
})
