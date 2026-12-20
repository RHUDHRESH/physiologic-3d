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

test('height markers use distinct rendered and simulated solids on the same supports',async()=>{
  for(const count of [2,3]){
    const settings={...sceneDefaults('height',3,count),views:3}
    const ids=['A','B','C'].slice(0,count)
    const original=await sceneSet(settings)
    const sphere=await sceneSet({...settings,markerShape:'sphere'})
    const silhouettes=[]
    for(const [i,row] of sphere.entries()){
      const {markerShape,...defaults}=row.settings
      assert.deepEqual({...row,settings:defaults},original[i])
    }
    for(const markerShape of ['sphere','cube','cylinder']){
      const rows=markerShape==='sphere'?sphere:await sceneSet({...settings,markerShape})
      assert.deepEqual(rows.map(row=>row.answer),['A','B','A'])
      for(const [i,row] of rows.entries()){
        assert.equal(row.question,original[i].question.replaceAll('sphere',markerShape))
        assert.equal(row.settings.markerShape,markerShape)
        assert.match(row.proof.engine,/^MuJoCo /)
        assert.ok(row.verified&&row.proof.contacts>=count)
        assert.equal(row.marginMm,original[i].marginMm)
        for(const id of ids){
          const marker=body(row,id)
          assert.deepEqual(marker,{...body(original[i],id),shape:markerShape==='cube'?'box':markerShape})
          assert.deepEqual(body(row,'pillar'+id),body(original[i],'pillar'+id))
          assert.ok(row.proof.support[id].maxGapMm<1)
          for(const view of ['room','wrist','extra'])assert.ok(row.proof[view][id]>=40)
        }
      }
      silhouettes.push(rows[0].proof.room.A)
    }
    assert.equal(new Set(silhouettes).size,3)
  }
})

test('flat contacts preserve the inclusive 25 mm threshold across marker and support shapes',async()=>{
  for(const markerShape of ['cube','cylinder'])for(const shape of ['box','cylinder']){
    for(const count of [2,3]){
      const s={...sceneDefaults('height',3,count),markerShape,shape,width:65,radius:55,heightB:110}
      if(count===3)s.heightC=85
      for(const gap of [25,26]){
        const [base,change,relit]=await sceneSet({...s,heightA:110+gap})
        assert.equal(base.answer,gap===25?'SAME_WITHIN_25_MM':'A')
        assert.equal(relit.answer,base.answer)
        assert.notEqual(change.answer,base.answer)
        assert.equal(base.marginMm,gap)
        assert.equal(base.proof.projectedMm,gap)
      }
    }
  }
})

test('only visible height trials support cube and cylinder markers',()=>{
  for(const task of ['hidden','wrist','width']){
    assert.equal(body(scenePreview({task,markerShape:'sphere'})[0],'A').shape,'sphere')
    for(const markerShape of ['cube','cylinder'])assert.throws(()=>sceneSample({task,markerShape}),RangeError)
  }
  for(const markerShape of ['box','cone',null,1,['sphere']])assert.throws(()=>sceneSample({markerShape}),RangeError)
})

test('three-ball presets verify all supports, cameras and progressively smaller height gaps',async()=>{
  const ids=['A','B','C']
  for(let tier=1;tier<=5;tier++) {
    const s={...sceneDefaults('height',tier,3),views:3,depth:65}
    const rows=await sceneSet(s)
    const [base,flip,keep]=rows
    assert.deepEqual(rows.map(row=>row.answer),['A','B','A'])
    assert.deepEqual(base.choices,[...ids,'SAME_WITHIN_25_MM','CANNOT_DETERMINE'])
    assert.match(base.question,/marker C is the magenta sphere.*highest.*two highest centers are within 25 mm/)
    assert.deepEqual(base.spec,keep.spec)
    assert.deepEqual(base.frame,keep.frame)
    assert.equal(body(flip,'pillarB').size[2],body(base,'pillarA').size[2])
    for(const row of rows) {
      assert.deepEqual(validateRigid(row.spec),[])
      assert.ok(row.verified && row.proof.contacts>=3)
      assert.equal(row.marginMm,[150,105,70,44,29][tier-1])
      assert.equal(row.proof.signedMm,row.marginMm)
      assert.ok(Math.abs(row.proof.projectedMm-row.marginMm)<.001)
      for(const [index,id] of ids.entries()) {
        const marker=body(row,id), pillar=body(row,'pillar'+id)
        assert.equal(marker.fixed,false)
        assert.equal(pillar.fixed,true)
        assert.deepEqual(marker.position.slice(0,2),[(index-1)*s.spacing/1000,(index-1)*s.depth/1000])
        assert.deepEqual(marker.position.slice(0,2),pillar.position.slice(0,2))
        assert.ok(row.proof.support[id].maxGapMm<1 && row.proof.support[id].maxOffsetMm<1)
        for(const view of ['room','wrist','extra']) assert.ok(row.proof[view][id]>=40)
      }
    }
    assert.equal(base.proof.room.C,pixels(base).filter(id=>id===6).length)
  }
})

test('three-ball comparisons use the two highest centers and swap the extremes unless tied',async()=>{
  const s={...sceneDefaults('height',3,3),shape:'box',spacing:260,width:130,depth:-120}
  for(const [heightA,heightB,heightC,answer,changed,gap,terrain] of [
    [50,200,226,'C',[226,200,50],26,'steps'],
    [220,300,120,'B',[220,120,300],80,'ridge'],
    [50,295,320,'SAME_WITHIN_25_MM',[300,150,100],25,'flat'],
    [150,150,150,'SAME_WITHIN_25_MM',[300,150,100],0,'flat']
  ]) {
    const rows=await sceneSet({...s,heightA,heightB,heightC,terrain})
    const [base,flip,keep]=rows
    assert.equal(base.answer,answer)
    assert.equal(keep.answer,answer)
    assert.equal(base.proof.signedMm,gap)
    assert.equal(flip.answer,answer==='B'?'C':'A')
    assert.deepEqual(['A','B','C'].map(id=>body(flip,'pillar'+id).size[2]*1000),changed)
    if(terrain!=='flat') assert.ok(base.proof.room.terrainPixels>=40)
  }
})

test('third marker ranges, color, independent support and visibility are enforced',async()=>{
  const s={...sceneDefaults('height',3,3),ranges:{heightC:[315,320]}}
  assert.equal(sceneSample(s).heightC,150)
  assert.equal(sceneSample({objectCount:3,colorA:'magenta'}).colorC,'orange')
  const sample=sceneSample(s,1)
  assert.ok(sample.heightC>=315 && sample.heightC<=320)
  assert.deepEqual(sceneSample(s,1),sample)
  for(const patch of [{objectCount:4},{task:'wrist'},{colorC:'teal'},{colorC:'pink'},{heightC:321},{ranges:{heightC:[49,55]}}]) {
    assert.throws(()=>sceneSample({...s,...patch}),RangeError)
  }
  const {spec}=scenePreview(s)[0]
  const run=await simulateRigid(spec)
  run.frames[1].poses.find(p=>p.id==='C').position[0]+=.002
  assert.throws(()=>verifySceneSupport(spec,run),/Marker C moved/)
  run.frames.at(-1).contacts=2
  assert.throws(()=>verifySceneSupport(spec,run),/contact check/)
  await assert.rejects(sceneSet({...s,views:3,extraAzimuth:-90,extraElevation:30,
    heightC:50,heightB:200,heightA:130,spacing:260}),/Marker C is obscured in the extra view/)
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

test('custom terrain validates footprints, integer dimensions, and the 10 mm clearance',()=>{
  const b={x:0,y:300,w:100,d:90,h:60}
  const sample=blocks=>sceneSample({terrain:'blocks',blocks})
  for(const blocks of [undefined,[],Array(13).fill(b),[null],[b,b],[b,{...b,x:109}],[b,{...b,y:399}]])
    assert.throws(()=>sample(blocks),RangeError)
  for(const patch of [{w:39},{w:201},{d:39},{d:201},{h:39},{h:181},{x:-551},{y:274},{y:-456},{x:1.5},{z:2}])
    assert.throws(()=>sample([{...b,...patch}]),RangeError)
  assert.throws(()=>sceneSample({terrain:'flat',blocks:[b]}),RangeError)
  const blocks=[b,{...b,x:110},{...b,y:400},{x:-550,y:-455,w:100,d:90,h:180}]
  const row=sample(blocks)
  assert.deepEqual(row.blocks,blocks)
  assert.notEqual(row.blocks[0],b)
})

test('twelve fixed terrain boxes survive simulation, visibility checks and relighting',async()=>{
  const blocks=Array.from({length:12},(_,i)=>({x:(i%6-2.5)*150,y:i<6?300:-300,w:100,d:90,h:60+i%5*20}))
  for(const task of tasks){
    const s={...sceneDefaults(task,3,task==='height'?3:2),views:3}
    const rows=await sceneSet({...s,terrain:'blocks',blocks})
    assert.deepEqual(rows.map(r=>r.answer),scenePreview(s).map(r=>r.answer))
    for(const row of rows){
      assert.deepEqual(validateRigid(row.spec),[])
      assert.ok(row.verified)
      const ids=pixels(row,'extra')
      const counts=row.proof.extra.terrainBlockPixels
      assert.equal(counts.reduce((a,b)=>a+b),row.proof.extra.terrainPixels)
      for(const [i,{x,y,w,d,h}] of blocks.entries()){
        const block=body(row,'terrainBlock'+i)
        assert.ok(block.fixed && !block.noShadow && block.shape==='box')
        assert.deepEqual(block.position,[x/1000,y/1000,h/2000])
        assert.deepEqual(block.size,[w/1000,d/1000,h/1000])
        const label=row.spec.bodies.indexOf(block)+1
        assert.ok(counts[i]>=40)
        assert.equal(counts[i],ids.filter(id=>id===label).length)
      }
    }
    assert.deepEqual(rows[0].spec,rows[2].spec)
    const spec=structuredClone(rows[1].spec)
    spec.bodies.at(-1).fixed=false
    assert.ok(validateRigid(spec).length)
    spec.bodies.at(-1).fixed=true
    delete spec.terrainBlockCount
    assert.ok(validateRigid(spec).length)
  }
})

test('a visible block cannot mask another block failing its visibility check',async()=>{
  const s={...sceneDefaults(),views:1,roomAzimuth:0,roomElevation:15,terrain:'blocks',
    blocks:[{x:300,y:300,w:80,d:60,h:60},{x:-160,y:300,w:40,d:40,h:40}]}
  await assert.rejects(sceneSet(s),/Terrain block 2 is obscured/)
  assert.ok((await sceneSet({...s,views:3}))[0].proof.extra.terrainBlockPixels[1]>=40)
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
