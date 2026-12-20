import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import handler from '../api/eval-claude.js'
import {parseReply,replay} from './camera-core.mjs'
import {sceneDefaults,scenePreview} from './scene-engine.mjs'

const labMetrics=Function(readFileSync(new URL('./lab-analysis.js',import.meta.url),'utf8')+'\nreturn labMetrics')()
const raw=final_answer=>JSON.stringify({ego_quadrant_or_contact_check:null,final_answer,confidence_0_to_100:90})
const model='claude-haiku-5-5'
const triple=scenePreview({...sceneDefaults('height',3,3),heightC:310})
const {choices,question,route,answer}=triple[0]
const [pair]=scenePreview(sceneDefaults('height'))

test('replay maps raw option letters using each scene, ignoring stored scores and reply choices',()=>{
  const scenes=[...triple,{...pair,answer:'SAME_WITHIN_25_MM'}].map(({task,answer,variant,choices},i)=>
    ({id:String(i),task,answer,variant,choices,group:i<3?1:2}))
  const rows=scenes.map(({id,answer,choices},i)=>({
    id,model,raw:raw('ABCDE'[choices.indexOf(answer)]),choices:i<3?pair.choices:triple[0].choices,reply:'A',correct:false
  }))
  const [run]=replay(scenes,rows)
  assert.equal(run.answers[0].reply,'C')
  assert.equal(run.answers[3].reply,'SAME_WITHIN_25_MM')
  const [metrics]=labMetrics(scenes,[run]).models
  assert.equal(metrics.hits,4)
  assert.equal(metrics.consistency.complete,1)
  run.answers[3].reply='C'
  assert.equal(labMetrics(scenes,[run]).models[0].invalid,1)
  assert.throws(()=>labMetrics([{...pair,answer:'C',id:'bad'}],[run]))
  assert.throws(()=>labMetrics([{...scenes[0],choices:choices.toReversed()}],[run]))
})

test('option bounds, direct answers and abstentions respect marker count',()=>{
  for(const [i,letter] of [...'ABCDE'].entries()) {
    assert.equal(parseReply(raw(letter),0,false,choices).reply,choices[i])
  }
  for(const letter of ['E','F','CANNOT_DETERMINE']) {
    const expected=letter==='F'?null:'CANNOT_DETERMINE'
    assert.equal(parseReply(raw(letter),0,false,choices).reply,expected)
  }
  assert.equal(parseReply(raw('C'),0,true,choices).reply,'C')
  assert.equal(parseReply(raw('C'),0,true).invalid,true)
  assert.equal(parseReply(raw('E')).invalid,true)
  assert.equal(parseReply(raw('A'),4).invalid,true)
  assert.equal(parseReply(raw('A'),5,false,choices).invalid,true)
  assert.equal(parseReply(raw('A'),0,false,choices.toReversed()).invalid,true)
})

test('live endpoint accepts only the exact three-marker height task and agrees with replay across rotations',async t=>{
  const saved=process.env.ANTHROPIC_API_KEY
  t.after(()=>{
    if(saved===undefined)delete process.env.ANTHROPIC_API_KEY
    else process.env.ANTHROPIC_API_KEY=saved
  })
  process.env.ANTHROPIC_API_KEY='mock'
  let expectedQuestion=question
  const send=t.mock.method(globalThis,'fetch',async (_,options)=>{
    const prompt=JSON.parse(options.body).messages[0].content.at(-1).text
    assert.ok(prompt.startsWith(expectedQuestion+'\n\n'))
    const three=expectedQuestion.includes('marker C')
    assert.ok(prompt.includes(three?'A through E':'A through D'))
    const letter=three?prompt.match(/^([A-E])\. C$/m)[1]:'A'
    return {ok:true,json:async()=>({content:[{type:'text',text:raw(letter)}]})}
  })
  const call=(changes={},mode='single')=>handler({method:'POST',headers:{},body:{
    model,condition:'visual',mode,shift:4,live_task:{question,choices,route,answer,image_data_url:'data:image/png;base64,AAAA',...changes}
  }},{setHeader(){},status(code){this.code=code;return this},json(data){return {code:this.code,...data}}})
  for(const changes of [
    {question:question+' Extra text'}, {question:question.replace('magenta','orange')},
    {question:question.replace('magenta','cyan')}, {question:pair.question}, {route:'wrist_horizontal_order'},
    {question:question.replace('sphere','cube')},
    {question:question.replaceAll('sphere','cylinder').replace('cylinder','cube')},
    {question:pair.question.replaceAll('sphere','cube'),choices:pair.choices,answer:'A',route:'occluded_world_height_order'},
    {question:scenePreview(sceneDefaults('width'))[0].question.replaceAll('sphere','cube'),choices:pair.choices,answer:'A'},
    {choices:pair.choices}, {choices:choices.toReversed()}, {answer:'E'}, {image_data_url:null}
  ])assert.equal((await call(changes)).code,400)
  assert.equal(send.mock.callCount(),0)
  assert.equal((await call()).results[0].shift,4)
  const {code,summary,results}=await call({},'rotations')
  assert.equal(code,200)
  assert.equal(summary.all_5_correct,true)
  assert.equal(results.length,5)
  assert.deepEqual(results.map(r=>r.normalized.displayed_letter),['C','B','A','E','D'])
  for(const r of results){
    assert.equal(r.strict.correct,true)
    assert.equal(r.normalized.semantic_text,parseReply(r.raw_response,r.shift,false,choices).reply)
  }
  for(const markerShape of ['cube','cylinder'])for(const count of [2,3]){
    const [scene]=scenePreview({...sceneDefaults('height',3,count),markerShape,...(count===3?{heightC:310}:{})})
    expectedQuestion=scene.question
    assert.ok(expectedQuestion.includes(' '+markerShape))
    const {code,results}=await call({question:scene.question,choices:scene.choices,answer:scene.answer})
    assert.equal(code,200)
    assert.equal(results[0].strict.correct,true)
    const {raw_response:response,shift}=results[0]
    assert.equal(parseReply(response,shift,false,scene.choices).reply,scene.answer)
  }
})
