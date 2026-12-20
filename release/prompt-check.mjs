// Run with node release/prompt-check.mjs after deploying the camera planner.
// Eight initial plans, two follow-up edits and three incomplete briefs. Scene checks run locally.
import assert from 'node:assert/strict'
import {sceneDefaults,sceneSet,sceneColors} from './scene-engine.mjs'
import {checkBatch} from './camera-check.mjs'

const endpoint='https://physiologic-3d.vercel.app/api/camera-plan'
const goals={
  height:'Identify the highest ball',
  wrist:'Identify the ball farther right in the wrist camera',
  hidden:'Test whether the model abstains when a ball is hidden',
  width:'Identify the wider pillar'
}
const brief=task=>({goal:goals[task],task,count:2,models:['claude-haiku-5-5']})
const typo='i want 3 balls on 3 pillars with 2 cameras and variying eights'
const cases=[
  ['varying heights',typo,'height',2,{objectCount:3}],
  ['fixed heights','Use 3 balls on 3 pillars with 2 cameras. Fix pillar A at 180 mm high, B at 105 mm and C at 265 mm.','height',2,
    {objectCount:3,heightA:180,heightB:105,heightC:265}],
  ['wrist angles','Use 2 cameras. Set the wrist camera to 32 degrees azimuth and 28 degrees elevation.','wrist',2,
    {azimuth:32,elevation:28}],
  ['hidden B','Hide ball B in the occlusion test and use 2 cameras.','hidden',2,{cover:'B'}],
  ['pillar widths','Set pillar A to 120 mm wide and pillar B to 75 mm wide. Use 1 camera.','width',1,
    {widthA:120,widthB:75}],
  ['terrain','Use 3 cameras with a ridge between the two pillars and box-shaped pillars.','height',3,
    {terrain:'ridge',shape:'box'}],
  ['cube markers','3 cubes on 3 cylindrical pillars with two cameras. Which cube is highest?','height',2,
    {objectCount:3,markerShape:'cube',shape:'cylinder'}],
  ['staircase','build a staircase of four blocks behind two blue and red cubes. Use 2 cameras. Which cube is higher?','height',2,
    {terrain:'blocks',markerShape:'cube'}]
]

async function request(text,brief,previous){
  const response=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{'content-type':'application/json'},body:JSON.stringify({text,brief,previous})})
  if(![200,422].includes(response.status))throw Error('HTTP '+response.status)
  return {status:response.status,...await response.json()}
}

function effective(plan){
  const {task,views}=plan
  // Apply fixed overrides and sampled ranges in the same order as the camera preview.
  const defaults=sceneDefaults(task,plan.tier,plan.settings.objectCount)
  const ranges={...defaults.ranges}
  for(const key of Object.keys(plan.settings))delete ranges[key]
  const settings={...defaults,...plan.settings,views,ranges:{...ranges,...plan.settings.ranges}}
  if(settings.objectCount===3&&!plan.settings.colorC)
    settings.colorC=['magenta','yellow','teal'].find(c=>![settings.colorA,settings.colorB].includes(c))
  return {markerShape:'sphere',...settings}
}

async function verify(text,task,views,expected,previous){
  const b=brief(task)
  if(expected.markerShape==='cube')b.goal='Identify the highest cube'
  const {status,plan,unsupported,error,trace}=await request(text,b,previous)
  assert.equal(status,200,'Planner rejected request '+(error||unsupported||''))
  if(trace)console.log(trace.planner,trace.input,'in',trace.output,'out')
  assert.equal(plan.task,task)
  assert.equal(plan.views,views)
  assert.equal(plan.count,b.count)
  assert.equal(plan.model,b.models[0])
  assert.equal(plan.settings.objectCount??2,expected.objectCount??2)
  const settings=effective(plan)
  if(expected.terrain==='blocks'){
    assert.equal(settings.blocks?.length,4,'Expected four staircase blocks')
    assert.deepEqual([settings.colorA,settings.colorB].sort(),['blue','red'])
    assert.equal(new Set(settings.blocks.map(block=>block.h)).size,4,'Expected four step heights')
  }
  if(previous){
    const prior=effective(previous)
    if(!expected.shape){
      assert.ok(settings.heightB<=prior.heightB-30,'Expected B at least 30 mm lower than '+prior.heightB+' mm, got '+settings.heightB)
      expected={heightB:settings.heightB}
    }
    assert.deepEqual(settings,{...prior,...expected},'Unrelated scene settings changed')
    for(const field of ['metric','threshold'])assert.equal(plan[field],previous[field])
  }
  const heights=['heightA','heightB','heightC']
  if(text===typo)for(const key of heights){
    const [lo,hi]=plan.settings.ranges?.[key]??[]
    assert.ok(lo<hi,'Missing variation for '+key)
  }
  const scenes=[]
  for(let group=0;group<b.count;group++){
    const rows=await sceneSet(settings,group)
    assert.equal(rows.length,3)
    for(const row of rows){
      assert.equal(row.verified,true)
      assert.equal(['room','wrist','extra'].filter(k=>row.proof[k]).length,views)
      for(const [key,value] of Object.entries(expected))assert.equal(row.settings[key],value,key+' in set '+(group+1))
      const body=id=>row.spec.bodies.find(item=>item.id===id)
      for(const id of settings.objectCount===3?['A','B','C']:['A','B']){
        if(expected.shape)assert.equal(body('pillar'+id).shape,expected.shape)
        if(expected.markerShape==='cube')assert.equal(body(id).shape,'box')
        if(previous||expected.terrain==='blocks')assert.equal(body(id).color,sceneColors[settings['color'+id]])
      }
      if(expected.terrain==='blocks')assert.equal(row.spec.bodies.filter(b=>b.id.startsWith('terrain')).length,4)
      if(previous&&row.variant!=='critical_flip')assert.ok(Math.abs(body('pillarB').size[2]*1000-settings.heightB)<.001)
      scenes.push({...row,group,id:group+'-'+row.variant})
    }
    if(task==='hidden')assert.equal(rows[1].proof.hidden,'B')
  }
  if(text===typo)assert.ok(heights.some(k=>scenes[0].settings[k]!==scenes[3].settings[k]),'Heights never changed')
  const report=checkBatch(scenes)
  assert.deepEqual(report.errors,[])
  return {plan,summary:scenes.length+' verified scenes, '+views+' views, '+JSON.stringify(text===typo?plan.settings.ranges:expected)}
}

let passed=0,failed=0
async function check(name,run){
  try{console.log('PASS',name,await run());passed++}
  catch(error){console.error('FAIL',name,error.message);failed++}
}
for(const [key,field] of [['goal','objective'],['count','count'],['models','models']]){
  await check('missing '+key,async()=>{
    const b=brief('height')
    delete b[key]
    const result=await request(typo,b)
    assert.equal(result.status,422)
    assert.equal(result.unsupported,field)
    assert.equal(result.plan,undefined)
    return 'HTTP 422 '+field
  })
}
for(const [name,...args] of cases)await check(name,async()=>(await verify(...args)).summary)
let previous={task:'height',count:2,views:2,tier:3,model:brief('height').models[0],
  settings:{heightA:180,heightB:110,colorA:'orange',colorB:'teal',shape:'cylinder'}}
await check('lower teal B',async()=>{
  const result=await verify('make the green ball pillar height very less','height',2,{},previous)
  previous=result.plan
  return result.summary
})
await check('edit shape and color',async()=>{
  const result=await verify('make both pillars boxes and color ball A blue','height',2,{shape:'box',colorA:'blue'},previous)
  return result.summary
})
console.log(passed+' passed, '+failed+' failed')
if(failed)process.exitCode=1
