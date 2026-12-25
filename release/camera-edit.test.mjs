import test from 'node:test'
import assert from 'node:assert/strict'
import handler from '../api/camera-plan.js'
import {sceneSample} from './scene-engine.mjs'

const brief={task:'height',goal:'Identify the highest marker',models:['gemini-3-flash-preview','claude-haiku-5-5'],count:4}
const base={task:'height',tier:3,count:4,views:2,model:brief.models[0],settings:{}}
const block={x:0,y:300,w:100,d:90,h:60}
const terrain=blocks=>({terrain:'blocks',blocks})
const edit='make the green ball pillar height very less'

function setup(t){
  const saved=process.env.ANTHROPIC_API_KEY
  process.env.ANTHROPIC_API_KEY='MOCK-KEY'
  t.after(()=>{
    if(saved===undefined)delete process.env.ANTHROPIC_API_KEY
    else process.env.ANTHROPIC_API_KEY=saved
  })
  const requests=[]
  let output
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://api.anthropic.com/v1/messages')
    assert.equal(options.headers['x-api-key'],'MOCK-KEY')
    const request=JSON.parse(options.body)
    assert.equal(request.model,'claude-haiku-5-5')
    requests.push(JSON.parse(request.messages[0].content))
    return {ok:true,json:async()=>({model:'mock-haiku',usage:{input_tokens:212,output_tokens:68},
      content:[{type:'text',text:JSON.stringify(output)}]})}
  })
  async function call(input,reply={unsupported:'objective'}){
    output=reply
    const res={setHeader(){},status(code){this.code=code;return this},json(data){return {code:this.code,data}}}
    const result=await handler({method:'POST',body:{brief,...input},headers:{'x-forwarded-for':t.name}},res)
    assert.doesNotMatch(JSON.stringify(result),/MOCK-KEY/)
    return result
  }
  return {call,requests}
}

test('green ball edit retains the experiment and records planner usage separately',async t=>{
  const {call,requests}=setup(t)
  const settings={objectCount:3,colorB:'teal',colorC:'green',heightB:170,heightC:215,
    ranges:{heightB:[120,190],heightC:[180,230]},...terrain([block])}
  const previous={...base,settings,views:3,threshold:90,metric:'preserve'}
  const suggestion='Try a weaker light.'
  const {code,data}=await call({previous,text:edit},{...base,suggestion})
  assert.equal(code,200)
  assert.deepEqual(requests,[{brief,previous,text:edit}])
  assert.deepEqual(data.trace,{planner:'mock-haiku',input:212,output:68})
  assert.equal(data.suggestion,suggestion)
  assert.match(data.note,/C .*green.*215.*125/)
  assert.deepEqual(data.plan,{...previous,settings:{...settings,heightC:125,ranges:{heightB:[120,190]}}})
  const fallback=await call({previous:base,text:edit})
  assert.equal(fallback.code,200)
  assert.equal(fallback.data.plan.settings.heightB,50)
  assert.match(fallback.data.note,/B .*teal/)
})

test('height, shape, lighting and terrain edits respect the current scene',async t=>{
  const {call,requests}=setup(t)
  const previous={...base,settings:{...terrain([block]),colorB:'green',heightB:120}}
  for(const [text,key,value] of [
    ['set pillar B to 5 cm','heightB',50],['set pillar B to 320 mm','heightB',320],
    ['raise B by 20 mm','heightB',140],['make markers cubes','markerShape','cube'],
    ['make objects cylinders','markerShape','cylinder'],['make pillars boxes','shape','box'],
    ['set light to 140%','light',140],['set relight to 25%','relight',25]
  ]){
    const {code,data}=await call({previous,text})
    assert.equal(code,200,text)
    assert.deepEqual(data.plan.settings,{...previous.settings,[key]:value})
  }
  const flat=await call({previous,text:'set terrain to flat'})
  assert.deepEqual(flat.data.plan.settings,{terrain:'flat',colorB:'green',heightB:120})
  const before=requests.length
  for(const text of ['set pillar B to 49 mm','set pillar B to 321 mm','lower B by 8 cm',
    'make the red ball pillar height very less','set light to 141%','set relight to 24%'])
    assert.equal((await call({previous,text})).code,422,text)
  assert.equal(requests.length,before)
})

test('the planner keeps block, object, camera and triplet counts independent',async t=>{
  const {call,requests}=setup(t)
  const blocks=Array.from({length:12},(_,i)=>({x:-550+i*100,y:340,w:90,d:100,h:40+10*i}))
  const text='Find the highest of 3 cubes on box pillars with 12 blocks and 2 cameras in 4 triplets'
  const {code,data}=await call({text},{...base,count:1,views:1,settings:terrain(blocks)})
  assert.equal(code,200)
  assert.deepEqual(data.plan,{...base,settings:{...terrain(blocks),objectCount:3,markerShape:'cube',shape:'box'}})
  assert.deepEqual(sceneSample(data.plan.settings).blocks,blocks)
  assert.equal((await call({text},{...base,settings:terrain(blocks.slice(1))})).code,422)
  for(const text of ['add 0 blocks','add 13 blocks','use 2 blocks and 3 blocks'])
    assert.equal((await call({text})).code,422)
  assert.equal(requests.length,2)
})

test('block limits apply to both model proposals and saved plans',async t=>{
  const {call,requests}=setup(t)
  const text='Add terrain behind the markers'
  const edges=[{x:-500,y:330,w:200,d:200,h:180},{x:580,y:-480,w:40,d:40,h:40},
    block,{...block,x:110},{...block,y:400}]
  assert.equal((await call({text},{...base,settings:terrain(edges)})).code,200)
  for(const blocks of [[],Array(13).fill(block),[null],[block,block],[block,{...block,x:109}],
    [block,{...block,y:399}],...[{w:39},{w:201},{d:39},{d:201},{h:39},{h:181},{x:551},
       {y:274},{y:-456},{h:40.5},{x:'0'},{z:2}].map(patch=>[{...block,...patch}])]){
    const previous={...base,settings:terrain(blocks)}
    assert.equal((await call({text},previous)).code,422,JSON.stringify(blocks))
    const before=requests.length
    assert.equal((await call({text,previous})).code,400)
    assert.equal(requests.length,before)
  }
})
