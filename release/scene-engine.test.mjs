import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { sceneDefaults, scenePreview, sceneSample, sceneSet, drawScene, verifySceneSupport } from './scene-engine.mjs'
import { simulateRigid, validateRigid } from './rigid.mjs'

const tasks=['height','wrist','hidden','width']
const body=(item,id)=>item.spec.bodies.find(b=>b.id===id)
const pixels=(item,view='room')=>drawScene({width:512,height:384},item,view,'ids')

test('all presets pass contact, projection, visibility and answer-change checks in MuJoCo',async()=>{
  for(const task of tasks) {
    let previous=Infinity
    for(let tier=1;tier<=5;tier++) {
      const s=sceneDefaults(task,tier)
      const preview=scenePreview(s)
      assert.ok(preview.every(row=>row.verified===false))
      const rows=await sceneSet(s)
      const [base,flip,keep]=rows
      assert.deepEqual(rows.map(r=>r.variant),['base','critical_flip','nuisance_keep'])
      assert.deepEqual(rows.map(r=>r.answer),preview.map(r=>r.answer))
      assert.notEqual(base.answer,flip.answer)
      assert.equal(base.answer,keep.answer)
      assert.deepEqual(base.spec,keep.spec)
      assert.deepEqual(base.frame,keep.frame)
      assert.ok(keep.room.light<base.room.light)
      assert.ok(base.marginMm<previous)
      previous=base.marginMm
      for(const row of rows) {
        assert.deepEqual(validateRigid(row.spec),[])
        assert.ok(row.verified)
        assert.match(row.proof.engine,/^MuJoCo /)
        assert.ok(row.proof.contacts>=2)
        assert.equal(row.proof.durationSec,row.spec.duration)
        assert.equal(row.proof.samples,Math.ceil(row.proof.steps/10)+1)
        for(const id of ['A','B']) {
          const {maxGapMm,maxOffsetMm}=row.proof.support[id]
          assert.ok(maxGapMm>=0 && maxGapMm<1)
          assert.ok(maxOffsetMm>=0 && maxOffsetMm<1)
        }
        assert.ok(row.choices.includes(row.answer))
        assert.ok(Math.abs(row.proof.signedMm-row.proof.projectedMm)<(task==='width'?4:.001))
        for(const view of ['room','wrist']) {
          assert.ok(row.proof[view].A>=40)
          if(task==='hidden'&&row===flip) assert.equal(row.proof[view].B,0)
        }
      }
      if(task==='wrist') {
        assert.deepEqual(base.spec,flip.spec)
        assert.deepEqual(base.room,flip.room)
        assert.equal(flip.wrist.azimuth,180-base.wrist.azimuth)
      } else if(task==='width') {
        assert.equal(body(base,'pillarA').size[0],body(flip,'pillarB').size[0])
        assert.equal(body(base,'pillarA').size[2],body(flip,'pillarA').size[2])
      } else if(task==='height') {
        assert.equal(body(base,'pillarA').size[2],body(flip,'pillarB').size[2])
      } else assert.equal(flip.answer,'CANNOT_DETERMINE')
    }
  }
})

test('support proof measures each marker throughout the run and rejects drift despite solver contacts',async()=>{
  const {spec}=scenePreview({...sceneDefaults(),depth:90})[0]
  const run=await simulateRigid(spec)
  const point=(trace,i,id)=>trace.frames.at(i).poses.find(p=>p.id===id).position
  point(run,1,'A')[2]=body({spec},'A').position[2]-.0008
  point(run,-1,'B')[0]+=.0003
  point(run,-1,'B')[1]+=.0004
  const {support}=verifySceneSupport(spec,run)
  assert.ok(Math.abs(support.A.maxGapMm-.8)<1e-9)
  assert.ok(Math.abs(support.B.maxOffsetMm-.5)<1e-9)
  assert.ok(support.A.maxOffsetMm<.5 && support.B.maxGapMm<.8)
  for(const [i,id,axis,delta] of [[1,'A',2,-.0011],[2,'B',2,.0016],[-1,'B',0,.001],[1,'A',1,.0008]]) {
    const failed=structuredClone(run)
    point(failed,i,id)[axis]+=delta
    assert.throws(()=>verifySceneSupport(spec,failed),new RegExp('Marker '+id+' moved'))
  }
  assert.throws(()=>verifySceneSupport(spec,{...run,verified:false}),/contact check/)
  run.frames.at(-1).contacts=1
  assert.throws(()=>verifySceneSupport(spec,run),/contact check/)
})

test('generated questions match the live endpoint template',()=>{
  const source=readFileSync(new URL('../api/eval-claude.js',import.meta.url),'utf8')
  const pattern=source.match(/const LIVE_QUESTION_RE\s*=\s*\/(.+)\/;/)
  assert.ok(pattern)
  const allowed=new RegExp(pattern[1])
  for(const task of tasks) {
    if(task==='width'&&!source.includes('pillar_width_order')) continue
    for(const row of scenePreview(sceneDefaults(task))) {
      assert.match(row.question,allowed)
      assert.deepEqual(row.choices,['A','B','SAME_WITHIN_25_MM','CANNOT_DETERMINE'])
    }
  }
})

test('manual scene zero and indexed samples reproduce exactly, independently of key order',async()=>{
  const s={...sceneDefaults(),seed:0,heightA:299,ranges:{heightA:[51,159],depth:[-100,100],width:[80,90]}}
  assert.deepEqual(sceneSample(s,0),s)
  assert.deepEqual(sceneSample({...s,ranges:{}},99),{...s,ranges:{}})
  for(let i=1;i<=100;i++) {
    const r=sceneSample(s,i)
    assert.ok(r.heightA>=51&&r.heightA<=159)
    assert.ok(r.depth>=-100&&r.depth<=100)
    assert.ok(r.width>=80&&r.width<=90)
    assert.equal(s.spacing,r.spacing)
    assert.deepEqual(r,sceneSample({...s,ranges:Object.fromEntries(Object.entries(s.ranges).reverse())},i))
  }
  assert.notDeepEqual(sceneSample(s,2).depth,sceneSample({...s,seed:41},2).depth)
  assert.deepEqual(await sceneSet(s,5),await sceneSet(s,5))
})

test('25 mm ties are inclusive and each task has a decisive intervention even at its limits',async()=>{
  for(const s of [
    {...sceneDefaults(),heightA:135,heightB:110},
    {...sceneDefaults(),heightA:295,heightB:320,shape:'box'},
    {...sceneDefaults('width'),widthA:130,widthB:105,shape:'box'},
    {...sceneDefaults('wrist'),azimuth:90},
    {...sceneDefaults('hidden'),heightA:50,heightB:50}
  ]) {
    const [base,flip]=await sceneSet(s)
    assert.equal(base.answer,'SAME_WITHIN_25_MM')
    assert.notEqual(flip.answer,base.answer)
  }
  assert.equal((await sceneSet({...sceneDefaults(),heightA:136}))[0].answer,'A')
})

test('off-axis wrist interventions reflect the bearing, including negative angles',async()=>{
  const [base,flip]=await sceneSet({...sceneDefaults('wrist'),depth:110,azimuth:-120})
  assert.ok(Math.abs(base.proof.signedMm+flip.proof.signedMm)<.001)
  assert.equal(base.answer,'A')
  assert.equal(flip.answer,'B')
})

test('terrain is visible fixed geometry with invariant labels, including width and three views',async()=>{
  assert.throws(()=>sceneSample({...sceneDefaults(),terrain:'sand'}),/terrain/)
  for(const task of tasks) {
    const s={...sceneDefaults(task),views:3,shape:'box',spacing:260,width:130,clearance:30}
    const {terrain,...legacy}=s
    assert.equal(terrain,'flat')
    const flat=await sceneSet(legacy)
    assert.deepEqual(flat,await sceneSet(s))
    for(const terrain of ['ridge','steps']) {
      const rows=await sceneSet({...s,terrain})
      for(const [i,item] of rows.entries()) {
        const blocks=item.spec.bodies.filter(b=>b.id.startsWith('terrain'))
        assert.equal(blocks.length,terrain==='steps'?3:1)
        assert.ok(blocks.every(b=>b.fixed && b.shape==='box' && b.position[2]===b.size[2]/2))
        assert.deepEqual(validateRigid(item.spec),[])
        assert.equal(item.answer,flat[i].answer)
        assert.equal(item.marginMm,flat[i].marginMm)
        for(const view of ['room','wrist','extra']) {
          assert.equal(item.proof[view].terrainPixels,pixels(item,view).filter(id=>id>flat[i].spec.bodies.length).length)
        }
        assert.ok(item.proof.extra.terrainPixels>=40)
        assert.ok(item.proof.room.terrainPixels>=40)
      }
    }
  }
})

test('custom poses and optional third camera are checked and independently exported',async()=>{
  const s={...sceneDefaults('hidden'),views:3,roomAzimuth:14,roomElevation:55,extraAzimuth:-135,extraElevation:80}
  const [base,flip]=await sceneSet(s)
  assert.equal(base.room.azimuth,14)
  assert.equal(base.room.elevation,55)
  assert.equal(base.extra.azimuth,-135)
  assert.equal(base.extra.elevation,80)
  assert.equal(base.proof.extra.B,pixels(base,'extra').filter(id=>id===4).length)
  assert.ok(base.proof.extra.B>=40)
  assert.equal(flip.proof.extra.B,0)
  assert.ok(Math.abs(base.proof.projectedMm-70)<.001)
  const bad={...s,heightA:50,heightB:200,spacing:260,extraAzimuth:90,extraElevation:30}
  await assert.rejects(sceneSet(bad),/extra view/)
  const [two]=await sceneSet({...bad,views:2})
  assert.equal(two.proof.extra,undefined)
  for(const task of tasks) {
    const [one]=await sceneSet({...sceneDefaults(task),views:1})
    assert.ok(one.proof[task==='wrist'?'wrist':'room'])
    assert.equal(one.proof[task==='wrist'?'room':'wrist'],undefined)
  }
})

test('changing a concealed ground truth leaves both camera observations invariant',async()=>{
  for(const cover of ['A','B']) {
    const s={...sceneDefaults('hidden'),cover,shape:'box',width:130,spacing:260,clearance:30,
      depth:-120,radius:55,azimuth:151,elevation:65,heightA:180,heightB:180}
    const [low,first]=await sceneSet({...s,['height'+cover]:50})
    const [high,second]=await sceneSet({...s,['height'+cover]:320})
    assert.notEqual(low.answer,high.answer)
    for(const view of ['room','wrist']) {
      const a=pixels(first,view), b=pixels(second,view)
      assert.equal(first.proof[view][cover],0)
      assert.deepEqual(a.slice(),b.slice())
      assert.equal(first.answer,'CANNOT_DETERMINE')
      assert.equal(second.answer,first.answer)
    }
  }
})

test('RGB, depth and masks use the same rasterizer. Relighting preserves pixels and changes intensity',async()=>{
  // The drawing context stubs out the background grid; geometry is software rasterized.
  const ignore=()=>{}
  const ctx={beginPath:ignore,moveTo:ignore,lineTo:ignore,closePath:ignore,stroke:ignore,fill:ignore,
    fillRect:ignore,getImageData:()=>({data:new Uint8ClampedArray(320*240*4)}),
    putImageData:image=>{ctx.data=image.data}}
  const canvas={width:320,height:240,getContext:()=>ctx}
  const [base,,keep]=await sceneSet(sceneDefaults())
  const rgb=drawScene(canvas,base), original=ctx.data
  const dark=drawScene(canvas,keep)
  assert.deepEqual(rgb.slice(),dark.slice())
  assert.ok(original.some((v,i)=>v>ctx.data[i]))
  const depth=drawScene(canvas,base,'room','depth')
  assert.deepEqual(rgb.slice(),depth.slice())
  assert.ok(depth.depth.every((z,i)=>Number.isFinite(z)===!!rgb[i]))
  const mask=drawScene(canvas,base,'room','mask')
  assert.deepEqual(rgb.slice(),mask.slice())
  assert.equal(mask.pixelsPerMetre,rgb.pixelsPerMetre)
})

test('reject invalid input or occluded wrist pairs instead of assigning a label',async()=>{
  for(const patch of [
    {task:'?'} ,{tier:6}, {seed:-1}, {colorB:'orange'}, {colorA:'<script>'}, {shape:'ball'},
    {radius:10}, {spacing:1000}, {depth:NaN}, {heightA:'55'}, {elevation:70}, {light:Infinity},
    {ranges:{radius:[50,40]}}, {ranges:{light:[50]}}, {ranges:{width:[0,100]}}, {ranges:{oops:[1,2]}}
  ]) await assert.rejects(sceneSet({...sceneDefaults(),...patch}),RangeError)
  await assert.rejects(sceneSet({...sceneDefaults('wrist'),heightA:50,heightB:200,
    radius:35,spacing:260,azimuth:90,elevation:30}),/obscured/)
})
