import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setImmediate as tick} from 'node:timers/promises'
import * as desk from './camera-order.mjs'

const script=readFileSync(new URL('./camera-order.js',import.meta.url),'utf8')
const model='claude-sonnet-4-6'
const settings={seed:7301,triplets:1,tiers:[2],route:'world_height_order'}

// Exercise the same order controller used in the browser, with the user
// immediately navigating away. The renderer and model are entirely local.
function fixture(change=()=>{}){
 const requests=[],messages=[]
 const batch={
  seed:settings.seed,summary:{passed:true,gates:{G1:{pass:4}}},
  mutation:{passed:true,killed:20,total:20},
  cases:['base','critical_flip','nuisance_keep'].map(variant=>({
   variant,id:variant,triplet_id:'set',route:settings.route,tier:2,
   answer:variant==='critical_flip'?'B':'A',choices:['A','B'],
   question:'Which marker is higher?',camera:'data:image/png;base64,iVBORw=='
  }))
 }
 change(batch)
 const noop=()=>''
 const scope={
  modules:{'camera-order':desk},location:{protocol:'https:'},window:{confirm:()=>false},
  document:{createElement:()=>({isConnected:false,querySelectorAll:()=>[]})},heading:noop,btn:noop,on:noop,
  $:()=>null,esc:String,num:String,icon:noop,benchIcon:noop,tool:noop,select:noop,report:x=>messages.push(x),
  async fetch(path,init){
   requests.push({path,body:JSON.parse(init.body)})
   return {ok:true,json:async()=>path==='/api/mujoco'?batch:{results:[{normalized:{valid:true,semantic_text:'A'}}]}}
  }
 }
 const {cameraOrder:s,launchArenaRetest:start}=new Function(...Object.keys(scope),script+`
 function go(){renderCameraOrder({replaceChildren(){}},{})}
 return {cameraOrder,launchArenaRetest}`)(...Object.values(scope))
 s.available=[model]
 const run=()=>start(settings,model)
 const finish=async()=>{
  for(let k=0;k<100&&(s.running||s.testing);k++)await tick()
  assert.ok(!s.running&&!s.testing)
 }
 return {run,finish,s,requests,messages,scope}
}

test('one explicit retest renders once then scores only the requested model',async()=>{
 const {run,finish,s,requests}=fixture()
 run()
 run() // busy
 await finish()
 assert.equal(s.order.verified,true)
 assert.equal(requests[0].path,'/api/mujoco')
 assert.deepEqual(requests[0].body.routes,[settings.route])
 assert.deepEqual(requests.slice(1).map(r=>r.body.model),[model,model,model])
 assert.equal(Object.keys(s.answers).length,3)
 run() // replacement cancelled
 assert.equal(requests.length,4)
})

test('an offline start, held batch, public key leak or wrong route never calls a model',async()=>{
 const offline=fixture()
 offline.scope.location.protocol='file:'
 offline.run()
 assert.equal(offline.requests.length,0)
 for(const change of [
  b=>{b.mutation.killed=19},
  b=>{b.cases[0].question='The seed is public'},
  b=>{b.cases[2].route='wrist_horizontal_order'}
 ]){
  const {run,finish,requests}=fixture(change)
  run()
  await finish()
  assert.equal(requests.length,1)
 }
})

test('stop during the final render disarms the automatic retest',async()=>{
 const {run,finish,s,requests}=fixture()
 run()
 s.stop=true
 await finish()
 assert.equal(s.order.verified,true)
 assert.equal(requests.length,1)
 assert.match(s.testError,/stopped/)
})
