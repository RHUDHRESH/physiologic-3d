import test from 'node:test'
import assert from 'node:assert/strict'
import {makeVision,verifyVision} from './vision-maker.mjs'

test('reproducible mixed batches, opaque identifiers and standalone drawings',()=>{
  const recipe={seed:379,count:31,family:'mixed',objects:6,angle:-45,spread:55}
  const run=makeVision(recipe)
  assert.deepEqual(makeVision(run.spec),run)
  assert.deepEqual(makeVision({...recipe,count:2}).rows,run.rows.slice(0,2))
  assert.notEqual(makeVision({...recipe,seed:380}).rows[0].svg,run.rows[0].svg)
  assert.equal(new Set(run.rows.map(row=>row.meta.family)).size,6)
  assert.equal(new Set(run.rows.map(row=>row.id)).size,31)
  for(const row of run.rows){
    assert.match(row.id,/^v[0-9a-f]{16}$/)
    assert.match(row.svg,/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/)
    assert.doesNotMatch(row.svg,/answer|correct|href|script|<image|<metadata/i)
    assert.equal(row.meta.parts.length,6)
    assert.ok(row.meta.angle>=-90&&row.meta.angle<=10)
    assert.ok(verifyVision(JSON.parse(JSON.stringify(row))))
  }
})

test('orthographic rotation changes wrist coordinates while preserving the physical scene',()=>{
  const views=[-90,0,90].map(angle=>makeVision({family:'higher',spread:0,angle}).rows[0])
  assert.deepEqual(views[0].meta.parts,views[2].meta.parts)
  assert.equal(views[0].answer,views[2].answer)
  const {x,y}=views[0].meta.parts[0]
  const locations=[[-y,-x],[x,-y],[y,x]]
  views.forEach(({svg},i)=>assert.ok(svg.includes('translate('+locations[i].join(' ')+')')))
  const unlit=makeVision({family:'higher',angle:0,spread:0,lighting:false}).rows[0]
  assert.deepEqual(unlit.meta.parts,views[1].meta.parts)
  assert.notEqual(unlit.svg,views[1].svg)
})

test('all families accept extreme settings and include both outcomes or ties as applicable',()=>{
  for(const [family,expected] of Object.entries({
    right:['A','B','TIE'],higher:['A','B','TIE'],clearance:['YES','NO'],
    nearest:['A','B'],occlusion:['BLOCKED','CLEAR'],count:[]
  })){
    for(const max of [true,false]){
      const {rows}=makeVision({family,seed:max?999999:0,count:80,objects:max?8:2,
        tolerance:max?50:0,grip:max?100:10,angle:max?90:-90,spread:max?90:0,lighting:max})
      assert.ok(rows.every(verifyVision))
      const outcomes=new Set(rows.map(r=>r.answer))
      if(family==='count') {
        assert.ok(outcomes.size>=3)
        for(const row of rows) assert.ok(Number(row.answer)>=0&&Number(row.answer)<=row.meta.parts.length)
      } else assert.deepEqual(outcomes,new Set(expected))
    }
  }
  const full=makeVision({count:500,objects:8})
  assert.equal(full.rows.length,500)
  assert.ok(full.rows.every(verifyVision))
})

test('verifier fails closed on corrupt SVG, answers, IDs, prompts and geometry',()=>{
  const {rows:[row,other]}=makeVision({family:'occlusion',count:2})
  for(const bad of [null,{}, {...row,id:other.id}, {...row,question:row.question+' '},
    {...row,answer:row.answer==='CLEAR'?'BLOCKED':'CLEAR'}, {...row,svg:other.svg},
    {...row,svg:row.svg.replace('r="46"','r="16"')}, {...row,meta:{...row.meta,angle:999}},
    {...row,meta:{...row.meta,parts:[row.meta.parts[0],row.meta.parts[0]]}}]){
    assert.equal(verifyVision(bad),false)
  }
})

test('invalid settings are rejected before any generation',()=>{
  for(const bad of [{count:501},{count:0},{seed:1000000},{angle:-91},{spread:-1},{grip:101},
    {family:'unknown'},{objects:2.1},{tolerance:NaN},{lighting:0}]){
    assert.throws(()=>makeVision(bad),RangeError)
  }
})
