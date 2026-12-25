import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import handler from '../api/camera-insight.js'

const scores={correct:4,total:6,height:[4,6],width:[0,0],hidden:[0,0],wrist:[0,0],revise:[1,2],
  preserve:[1,2],complete:[1,2],abstain:[0,0],invalid:0,missing:0,guesses:0,auc:0.75}
const feedback={strength:'Some comparisons succeeded.',weakness:'Physical revisions were inconsistent.',
  next:'Vary the height gap while keeping the light fixed.'}
const call=(body,ip='test',method='POST')=>handler({method,headers:{'x-forwarded-for':ip},body},{
  setHeader(){},status(code){this.code=code;return this},json(data){return {code:this.code,data}}
})
test('only bounded aggregate scores reach Haiku, with measured evidence added by the server',async t=>{
  const saved=process.env.ANTHROPIC_API_KEY
  t.after(()=>{if(saved===undefined)delete process.env.ANTHROPIC_API_KEY
    else process.env.ANTHROPIC_API_KEY=saved})
  delete process.env.ANTHROPIC_API_KEY
  assert.equal((await call(scores)).code,503)
  process.env.ANTHROPIC_API_KEY='PRIVATE'
  let output=feedback
  const send=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://api.anthropic.com/v1/messages')
    assert.equal(options.headers['x-api-key'],'PRIVATE')
    assert.doesNotMatch(options.body,/PRIVATE/)
    const body=JSON.parse(options.body)
    assert.equal(body.model,'claude-haiku-5-5')
    assert.deepEqual(body.thinking,{type:'disabled'})
    assert.match(body.system,/controlled retest/)
    if(!output)throw Error('PRIVATE')
    return Response.json({content:[{type:'text',text:JSON.stringify(output)}]})
  })
  assert.equal((await call(scores,'test','GET')).code,405)
  for(const body of ['{',null,{},...[
    {prompt:'extra'},{correct:'4'},{total:301},{total:0},{auc:1.1},{height:[5,6]},{width:[0,-1]},
    {preserve:[3,2]},{missing:3},{guesses:1},{revise:[1,1]},{complete:[2,2]},{abstain:[0,1]}
  ].map(d=>({...scores,...d}))])assert.equal((await call(body)).code,400)
  assert.equal(send.mock.callCount(),0)
  const {code,data}=await call(JSON.stringify(scores))
  assert.equal(code,200)
  assert.equal(send.mock.callCount(),1)
  assert.match(data.strength,/4\/6 correct/)
  assert.match(data.weakness,/1\/2 correct/)
  assert.match(data.weakness,/Revision after a change/)
  assert.match(data.weakness,/Accuracy after relighting/)
  assert.match(data.next,/Hypothesis to test/)
  assert.ok(data.next.endsWith(feedback.next))
  const perfect={...scores,correct:6,height:[6,6],revise:[2,2],preserve:[2,2],complete:[2,2],auc:null}
  assert.match((await call(perfect)).data.weakness,/No errors/)
  for(const bad of [null,{}, {...feedback,next:'PRIVATE'},{...feedback,strength:'99% correct'},
    {...feedback,next:'This will improve accuracy.'}]){
    output=bad
    const result=await call(scores)
    assert.equal(result.code,502)
    assert.doesNotMatch(JSON.stringify(result),/PRIVATE/)
  }
  output=feedback
  for(let i=0;i<12;i++)assert.equal((await call(scores,'quota')).code,200)
  assert.equal((await call(scores,'quota')).code,429)
})

test('the camera editor and results do not start planner or reviewer sessions',()=>{
  const page=readFileSync(new URL('../site/camera.html',import.meta.url),'utf8')
  assert.doesNotMatch(page,/\/api\/camera-(?:plan|review|insight)|mountCameraChat|requestInsight|id="cbNew"|id="cbGoal"|id="cbReview"|cb\('Review'\)/)
  assert.match(page,/type="radio" required name="test-goal"/)
  assert.match(page,/type="checkbox"[^>]+name="test-model"/)
  assert.match(page,/Triplet summary CSV/)
})
