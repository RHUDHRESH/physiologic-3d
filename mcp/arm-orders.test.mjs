import test from 'node:test'
import assert from 'node:assert/strict'
import {makeArm,previewArm,validateArmRecipe,verifyArm} from './arm.mjs'

const cell={seed:695,count:30,family:'pick',fixture:{x:265,y:250},partWidth:48,yaw:15,
  start:{shoulder:-40,elbow:60,wrist:-20}}
const interval=(min,max=min)=>({min,max})
function check(spec) {
  const run=makeArm(spec)
  assert.deepEqual(previewArm(spec).rows,run.rows.slice(0,3))
  assert.deepEqual(previewArm(spec).spec,run.spec)
  assert.deepEqual(makeArm(JSON.parse(JSON.stringify(run.spec))),run)
  const {rows,stats}=run
  assert.equal(rows.length,spec.count)
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length)
  assert.equal(stats.attempted,stats.rejected+rows.length)
  assert.equal(stats.rejected,Object.values(stats.reasons).reduce((a,b)=>a+b,0))
  for(const row of rows){
    assert.ok(verifyArm(row))
    const {meta:m}=row
    assert.ok(!('request' in m.machine))
    assert.ok(Math.hypot(m.target.x-m.fixture.x,m.target.y-m.fixture.y)>m.machine.fixtureRadius+m.partWidth/2)
  }
  return run
}

test('legacy recipes preserve the same preview, scene and run shape',()=>{
  const run=makeArm(cell)
  assert.deepEqual(previewArm(cell),{spec:run.spec,rows:run.rows.slice(0,3)})
  assert.ok(!('stats' in run))
  assert.ok(!('request' in run.spec))
})

test('failure causes reflect measured geometry and can overlap',()=>{
  const causes={
    post:d=>d.fixture<=0,
    limits:d=>Math.min(d.shoulder,d.elbow,d.wrist)<0,
    reach:d=>Math.min(d.radial,d.vertical)<0,
    grip:d=>d.grip<0
  }
  for(const [mode,accept] of Object.entries(causes)){
    const ranges=mode==='grip'?{partWidth:interval(50,100)}:{}
    const {rows}=check({...cell,request:{mode,ranges}})
    assert.ok(rows.every(r=>r.answer==='NO'&&accept(r.meta.check.margins)))
  }
})

test('balanced orders count clear paths as successful on collision questions',()=>{
  for(const family of ['mixed','pick','collision','limits','reach','grip']){
    const {rows}=check({...cell,family,count:31,request:{mode:'balanced',
      ranges:family==='grip'?{partWidth:interval(20,100)}:{}}})
    const passed=rows.filter(r=>r.answer===(r.meta.family==='collision'?'NO':'YES')).length
    assert.ok(Math.abs(2*passed-rows.length)<=1)
  }
  for(const mode of ['pass','fail']){
    const {rows}=check({...cell,family:'collision',request:{mode}})
    assert.ok(rows.every(r=>r.answer===(mode==='pass'?'NO':'YES')))
  }
})

test('range overrides preserve all other fixed axes and can vary any available axis',()=>{
  const ranges={y:interval(-220,-80),partWidth:interval(22,97),postX:interval(-110,130),yaw:interval(-75,-5)}
  const spec={...cell,target:{x:355,y:130,z:47},request:{ranges}}
  const {rows}=check(spec)
  assert.equal(new Set(rows.map(r=>r.meta.target.y)).size,spec.count)
  for(const {meta:m} of rows){
    assert.equal(m.target.x,355)
    assert.equal(m.target.z,47)
    assert.equal(m.fixture.y,250)
    assert.ok(m.target.y>=-220&&m.target.y<=-80)
    assert.ok(m.partWidth>=22&&m.partWidth<=97)
    assert.ok(m.fixture.x>=-110&&m.fixture.x<=130)
    assert.ok(m.yaw>=-75&&m.yaw<=-5)
  }
  const auto=check({...cell,request:{ranges:{x:interval(123),z:interval(5,30),postY:interval(500)}}})
  assert.ok(auto.rows.every(({meta:m})=>m.target.x===123&&m.target.z>=5&&m.target.z<=30&&m.fixture.y===500))
  assert.ok(new Set(auto.rows.map(r=>r.meta.target.y)).size>1)
})

test('close mode uses sampled clearance, including nearly grazing paths',()=>{
  for(const spec of [cell,{family:'collision',seed:57,count:25}]){
    const margin=spec.fixture?10:.01
    const {rows}=check({...spec,request:{mode:'close',margin}})
    assert.ok(rows.every(r=>Math.abs(r.meta.check.margins.fixture)<=margin))
  }
})

test('invalid and unsatisfiable requests never produce an unverified fallback',()=>{
  for(const request of [{mode:'invented'},{margin:0},{mode:'grip'},{ranges:{q:interval(1)}},
    {ranges:{x:interval(12,7)}},{ranges:{yaw:interval(-240,0)}},{ranges:{z:{min:-4}}},
    {ranges:{partWidth:interval(0,300)}},{ranges:{postX:interval(NaN)}}]){
    assert.throws(()=>validateArmRecipe({...cell,request}),RangeError)
  }
  assert.throws(()=>validateArmRecipe({...cell,family:'reach',request:{mode:'post'}}),/full pick/)
  assert.throws(()=>makeArm({...cell,request:{ranges:{x:interval(1),y:interval(4),z:interval(80)}}}),/fixed/)
  assert.throws(()=>makeArm({...cell,family:'grip',request:{mode:'balanced'}}),/even split/)
  const fixed={...cell,count:1,target:{...cell.fixture,z:50},request:{}}
  assert.throws(()=>makeArm(fixed),e=>e.stats.reasons.overlap===1&&/away from the post/.test(e.message))
  assert.throws(()=>makeArm({...cell,request:{mode:'pass',ranges:{z:interval(175,220)}}}),
    e=>e.stats.attempted===e.stats.rejected&&e.stats.reasons.outcome>0)
})
