import test from 'node:test'
import assert from 'node:assert/strict'
import {armSchema,makeArm,verifyArm} from './arm.mjs'

const fixed={
  seed:42,count:1,family:'pick',partWidth:65,yaw:0,fixture:{x:150,y:65},
  target:{x:540,y:0,z:160},start:{shoulder:0,elbow:0,wrist:0}
}
function example(overrides={}) {
  const row=makeArm({...fixed,...overrides}).rows[0]
  assert.ok(verifyArm(JSON.parse(JSON.stringify(row))))
  return row
}

test('nominal pick on inclusive reach, stroke and width boundaries',()=>{
  const row=example()
  assert.equal(row.answer,'YES')
  assert.deepEqual(row.meta.check.margins,{radial:0,vertical:0,grip:0,fixture:1,shoulder:135,elbow:145,wrist:165})
  assert.equal(row.meta.check.closest.link,1)
  for(const override of [
    {target:{x:541,y:0,z:160}}, {target:{x:540,y:0,z:161}}, {target:{x:540,y:0,z:-1}},
    {partWidth:66}, {yaw:166}, {start:{...fixed.start,elbow:146}}, {fixture:{x:150,y:64}}
  ]) assert.equal(example(override).answer,'NO')
})

test('inverse kinematics checks inner radius, asymmetric links, yaw and both elbow branches',()=>{
  for(const branch of ['positive','negative']){
    const m=example({branch,target:{x:300,y:240,z:2},yaw:30}).meta
    assert.ok(Math.abs(m.goal.elbow-(branch==='positive'?90:-90))<1e-7)
    assert.ok(Math.abs(m.yaw-30)<1e-7)
  }
  for(const link1 of [240,360]){
    const query=x=>example({family:'reach',link1,link2:300,target:{x,y:0,z:0}})
    assert.equal(query(60).answer,'YES')
    assert.equal(query(59).answer,'NO')
    assert.equal(query(0).answer,'NO')
  }
  assert.equal(example({family:'reach',link1:240,target:{x:0,y:0,z:0}}).answer,'YES')
  assert.equal(example({family:'limits',yaw:165}).answer,'YES')
  assert.equal(example({family:'limits',yaw:166}).answer,'NO')
})

test('post contact includes thickness, link end caps and the initial pose',()=>{
  const contact=(x,y,options)=>example({family:'collision',fixture:{x,y},...options})
  assert.equal(contact(450,64).answer,'YES')
  assert.equal(contact(450,65).answer,'NO')
  assert.equal(contact(450,65,{thickness:40}).answer,'YES')
  assert.equal(contact(604,0).answer,'YES')
  assert.equal(contact(605,0).answer,'NO')
  const startHit=contact(0,400,{start:{...fixed.start,shoulder:90},samples:2})
  assert.equal(startHit.answer,'YES')
  assert.equal(startHit.meta.check.closest.sample,1)
  const endHit=contact(400,0,{start:{...fixed.start,shoulder:90},samples:2})
  assert.equal(endHit.meta.check.closest.sample,2)
})

test('an intermediate sample catches contact missed by an endpoint-only check',()=>{
  const options={family:'collision',target:{x:0,y:540,z:0},fixture:{x:300,y:300}}
  assert.equal(example({...options,samples:2}).answer,'NO')
  const hit=example({...options,samples:3})
  assert.equal(hit.answer,'YES')
  assert.equal(hit.meta.check.closest.sample,2)
  assert.equal(hit.meta.check.closest.link,2)
  assert.match(hit.question,/3 evenly spaced/)
})

test('schema and runtime reject malformed inputs, including nested overrides',()=>{
  assert.equal(armSchema.additionalProperties,false)
  assert.equal(armSchema.properties.samples.minimum,2)
  for(const invalid of [{count:501},{samples:1},{samples:2.5},{partWidth:0},{yaw:181},{seed:-1},
    {link1:NaN},{fixture:{x:1}},{target:{x:1,y:2,z:0,extra:true}},{start:null},{bad:0},{branch:'other'}]){
    assert.throws(()=>makeArm(invalid),RangeError)
  }
})

test('deterministic mixed tasks survive round trips and all checks exercise both outcomes',()=>{
  const run=makeArm({count:100,samples:101})
  assert.deepEqual(makeArm({...run.spec,count:2}).rows,run.rows.slice(0,2))
  assert.equal(new Set(run.rows.map(r=>r.id)).size,100)
  for(const family of ['reach','limits','grip','collision','pick']){
    const rows=run.rows.filter(r=>r.meta.family===family)
    assert.deepEqual(new Set(rows.map(r=>r.answer)),new Set(['YES','NO']))
  }
  for(const row of run.rows){
    assert.match(row.id,/^v[0-9a-f]{16}$/)
    assert.ok(verifyArm(JSON.parse(JSON.stringify(row))))
    assert.doesNotMatch(row.svg,/YES|NO|answer|script|href/)
  }
})

test('verification rejects corrupted graphics, response, question and measured geometry',()=>{
  const row=example()
  for(const bad of [null,{},{...row,answer:'NO'},{...row,question:'Is this a test?'},
    {...row,svg:row.svg.replace('65 / 65','100 / 65')},{...row,id:'v0000000000000000'},
    {...row,meta:{...row.meta,partWidth:5}}]) assert.equal(verifyArm(bad),false)
  row.meta.check.margins.fixture=0
  assert.equal(verifyArm(row),false)
})

test('one fixed cell generates 100 distinct complete picks with only the target varying',()=>{
  const cell={seed:695,count:100,family:'pick',fixture:{x:265,y:250},partWidth:48,yaw:15,
    start:{shoulder:-40,elbow:60,wrist:-20},branch:'positive'}
  const {rows}=makeArm(cell)
  assert.equal(rows.length,100)
  assert.equal(rows.filter(row=>row.answer==='YES').length,50)
  assert.equal(new Set(rows.map(({meta:{target:t}})=>[t.x,t.y].join(','))).size,100)
  const failures={}
  for(const row of rows){
    const m=row.meta
    assert.ok(verifyArm(row))
    assert.equal(m.family,'pick')
    assert.deepEqual(m.machine,rows[0].meta.machine)
    for(const k of ['start','fixture','partWidth','yaw']) assert.deepEqual(m[k],cell[k])
    assert.equal(m.check.margins.grip,17)
    assert.ok(Math.hypot(m.target.x-265,m.target.y-250)>69)
    for(const [axis,margin] of Object.entries(m.check.margins)){
      if(margin<0||(axis==='fixture'&&margin===0)) failures[axis]=(failures[axis]??0)+1
    }
  }
  assert.deepEqual(failures,{fixture:32,radial:7,vertical:6,shoulder:4,elbow:5,wrist:7})
  assert.deepEqual(makeArm({...cell,count:1}).rows[0],rows[0])
  const repeat=makeArm({...cell,seed:42}).rows
  assert.ok(repeat.every(({meta:{target:t}})=>Math.hypot(t.x-265,t.y-250)>69))
  assert.deepEqual(makeArm({...cell,seed:42,count:20}).rows,repeat.slice(0,20))
})

test('fully fixed inputs cannot duplicate a question by changing only the row ID',()=>{
  assert.throws(()=>makeArm({...fixed,count:2}),/All scene inputs are fixed/)
  assert.throws(()=>makeArm({...fixed,family:'mixed',count:6}),/All scene inputs are fixed/)
  const rows=makeArm({...fixed,family:'mixed',count:5}).rows
  assert.equal(new Set(rows.map(r=>r.question)).size,5)
  assert.ok(rows.every(verifyArm))
  const target={x:fixed.fixture.x,y:fixed.fixture.y,z:15}
  assert.deepEqual(example({target}).meta.target,target)
})
