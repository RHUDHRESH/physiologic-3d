import test from 'node:test'
import assert from 'node:assert/strict'
import {makeBench,verifyBench,benchBounds,benchFamilies,benchDefaults} from './bench-engine.mjs'

function one(spec) {
  const [row]=makeBench({...spec,count:1}).rows
  assert.ok(verifyBench(JSON.parse(JSON.stringify(row))))
  return row
}

test('the first test uses the customer setup and leaves input untouched',()=>{
  const recipe={family:'pick',width:54,open:72,bx:80,by:10,x:0,room:'packing',count:16}
  const row=makeBench(recipe).rows[0]
  assert.deepEqual(row,one(recipe))
  assert.equal(row.answer,'YES')
  assert.deepEqual(row.meta.margins,{fit:9,collision:12,right:-80,higher:-17})
  assert.equal(row.meta.room,'packing')
  assert.equal(recipe.vary,undefined)
})

test('fit allows tangency to A, requires both fingers to straddle A',()=>{
  for (const sign of [-1,1]){
    const edge={family:'fit',width:56,open:72,x:8*sign}
    assert.equal(one(edge).answer,'YES')
    assert.equal(one({...edge,x:sign*8.1}).answer,'NO')
    assert.equal(one({...edge,x:sign*7.9}).answer,'YES')
    assert.equal(one({...edge,width:20,open:20,x:sign*40}).answer,'NO')
  }
})

test('contact with B counts on either side and at corners of the finger sweep',()=>{
  for (const sign of [-1,1]) {
    const scene={family:'collision',bx:sign*68,by:36,open:72,x:0,bh:20}
    assert.equal(one(scene).answer,'YES')
    assert.equal(one({...scene,bx:sign*68.1}).answer,'NO')
    assert.equal(one({...scene,by:36.1}).answer,'NO')
    assert.equal(one({...scene,by:-36}).answer,'YES')
    assert.equal(one({...scene,by:-36.1}).answer,'NO')
    assert.equal(one({...scene,family:'fit'}).answer,'YES')
    assert.equal(one({...scene,family:'pick'}).answer,'NO')
    assert.equal(one({...scene,family:'pick',by:40}).answer,'YES')
  }
})

test('wrist rotation reverses horizontal order but keeps top-face height and jaw geometry',()=>{
  const posed={bx:96,by:0,height:67,bh:63}
  const right=roll=>one({...posed,roll,family:'right'})
  assert.equal(right(0).answer,'B')
  assert.equal(right(90).answer,'TIE')
  assert.equal(right(180).answer,'A')
  assert.equal(one({family:'right',bx:1,by:75}).answer,'TIE')
  assert.equal(one({family:'right',bx:1.1,by:75}).answer,'B')
  for (const roll of [-180,-90,-22,0,45,90,150]){
    assert.equal(one({...posed,roll,family:'higher'}).answer,'A')
    assert.equal(one({...posed,roll,family:'higher',bh:68}).answer,'TIE')
    assert.equal(one({...posed,roll,family:'higher',bh:68.1}).answer,'B')
    assert.equal(right(roll).meta.margins.fit,9)
    assert.equal(right(roll).meta.margins.collision,28)
  }
})

test('reproducible checked batches preserve fixed fields and reject invalid geometry',()=>{
  const spec={count:500,family:'mixed',seed:88473,room:'lab',roll:39,vary:['height','bh','width','bx','by','x','open']}
  const run=makeBench(spec)
  assert.deepEqual(makeBench(JSON.parse(JSON.stringify(run.spec))),run)
  assert.deepEqual(makeBench({...spec,count:8}).rows,run.rows.slice(0,8))
  assert.notDeepEqual(makeBench({...spec,seed:8}).rows[1],run.rows[1])
  assert.equal(run.stats.attempted,run.stats.rejected+spec.count)
  assert.equal(run.stats.rejected,run.stats.reasons.duplicate+run.stats.reasons.overlap)
  assert.equal(new Set(run.rows.map(r=>r.id)).size,spec.count)
  for(const {meta:m,id} of run.rows) {
    assert.ok(Math.abs(m.bx)>=m.width/2+20||Math.abs(m.by)>=40)
    assert.equal(m.room,'lab')
    assert.equal(m.roll,39)
    assert.match(id,/^v[0-9a-f]{16}$/)
  }
  assert.ok(run.rows.every(verifyBench))
  assert.equal(new Set(run.rows.map(r=>r.meta.family)).size,5)
  for (const family of benchFamilies) {
    const rows=makeBench({count:500,family}).rows
    assert.ok(rows.every(verifyBench))
    const expected=['right','higher'].includes(family)?['A','B','TIE']:['YES','NO']
    assert.deepEqual(new Set(rows.map(r=>r.answer)),new Set(expected))
  }
  assert.equal(makeBench({family:'mixed',count:15,vary:['room']}).rows.length,15)
  assert.equal(makeBench({family:'mixed',count:5,vary:[]}).rows.length,5)
  assert.deepEqual(benchDefaults.vary,['width','open','x','bx','by','bh','height','roll'])
})

test('the independent audit rejects corrupt labels, evidence inputs, IDs and measurements',()=>{
  const row=one({})
  for (const bad of [null,{}, {...row,answer:'NO'}, {...row,id:'x'}, {...row,question:'?'}, {...row,meta:null},
    {...row,meta:{...row.meta,x:6}}, {...row,meta:{...row.meta,bx:0}}, {...row,meta:{...row.meta,room:'lab'}}]){
    assert.equal(verifyBench(bad),false)
  }
  for(const k of Object.keys(row.meta.margins)){
    const damaged=structuredClone(row)
    damaged.meta.margins[k]+=.5
    assert.equal(verifyBench(damaged),false)
  }
})

test('unsupported settings, overlaps, impossible counts and invalid bounds are rejected',()=>{
  for(const bad of [{family:'unknown'},{count:501},{seed:1.2},{seed:1e6},{open:NaN},{bx:12,by:38},
    {count:2,vary:[]},{count:4,vary:['room']},{room:'?'},{vary:['seed']},{vary:['x','x']},{foo:42}]){
    assert.throws(()=>makeBench(bad),RangeError)
  }
  for(const [key,[lo,hi]] of Object.entries(benchBounds)){
    assert.throws(()=>makeBench({[key]:lo-.1}),RangeError)
    assert.throws(()=>makeBench({[key]:hi+.1}),RangeError)
  }
})
