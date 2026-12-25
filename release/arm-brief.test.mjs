import test from 'node:test'
import assert from 'node:assert/strict'
import {parseArmBrief} from './arm-brief.mjs'

function accepted(text) {
  const {matched,warnings,patch}=parseArmBrief(text)
  assert.deepEqual(warnings,[],text)
  assert.ok(matched.length,text)
  return patch
}

test('plain requests set only recognized fields',()=>{
  assert.deepEqual(accepted('Make 100 balanced pick tests, part width 30–80 mm'),{
    family:'pick',count:100,request:{mode:'balanced',ranges:{partWidth:{min:30,max:80}}}
  })
  assert.deepEqual(accepted('50 picks that hit the post, seed 42'),{
    family:'pick',count:50,seed:42,request:{mode:'post'}
  })
  assert.deepEqual(accepted('25 collision tests within 10 mm of the post'),{
    family:'collision',count:25,request:{mode:'close',margin:10}
  })
  assert.deepEqual(accepted('80 reach tests, x 100 to 400 mm, y -100 to 200 mm'),{
    family:'reach',count:80,request:{ranges:{x:{min:100,max:400},y:{min:-100,max:200}}}
  })
  assert.deepEqual(accepted('seed 0'),{seed:0})
  assert.deepEqual(accepted('500 tests'),{count:500})
})

test('supported questions, outcomes and unit conversions',()=>{
  assert.deepEqual(accepted('Create 25 gripper fit cases with parts between 3 and 9 cm wide'),{
    family:'grip',count:25,request:{ranges:{partWidth:{min:30,max:90}}}
  })
  assert.deepEqual(accepted('passing wrist tests, tool angle -180° to 180 degrees, seed 999999'),{
    family:'limits',seed:999999,request:{mode:'pass',ranges:{yaw:{min:-180,max:180}}}
  })
  assert.deepEqual(accepted('batch size 11, mixed, post x 1cm to 0.4 m, post y -20 mm, depth 4 to 10cm'),{
    family:'mixed',count:11,request:{ranges:{postX:{min:10,max:400},postY:{min:-20,max:-20},z:{min:40,max:100}}}
  })
  assert.deepEqual(accepted('50/50 picks'),{family:'pick',request:{mode:'balanced'}})
  for(const [text,mode] of [['unreachable','reach'],['where the part is too wide','grip'],['exceed joint limits','limits'],['failed','fail'],['any outcome','any']])
    assert.equal(accepted('10 picks '+text).request.mode,mode)
})

test('reject conflicting quantities, questions, outcome filters and ranges',()=>{
  for(const [text,key] of [
    ['50 picks and 50 fails','count'],['50 picks, 100 picks','count'],['0 tests','count'],
    ['501 tests','count'],['25.5 tests','count'],['30 reach and grip tests','family'],
    ['seed 23, seed 24','seed'],['seed 1000000','seed'],['grip within 5 mm of the post','mode'],
    ['reach tests that hit the post','mode'],['only failures and passes','mode'],
    ['x 10-5 mm','x'],['part width 0-300','partWidth'],['yaw 20 mm','yaw'],
    ['post y 201 cm','postY'],['post x -2001 to 300','postX'],['part x 10, x 15','x'],
    ['within 0 mm of the post','margin'],['within 51 cm of the post','margin']
  ]) {
    const {warnings,patch}=parseArmBrief(text)
    assert.ok(warnings.length,text)
    assert.equal(patch[key]??patch.request?.[key]??patch.request?.ranges?.[key],undefined,text)
  }
})

test('unsupported instructions always give a warning and never echo arbitrary HTML',()=>{
  for(const text of [null,'',' '.repeat(5),'x'.repeat(601),'20 kg','50 picks, measure mass',
    '1,000 examples','100 tests without failures','x < 5','50% pass','30 or 50','<img src=x onerror=alert(0)>']){
    const {warnings,matched}=parseArmBrief(text)
    assert.ok(warnings.length,String(text))
    assert.doesNotMatch(warnings.concat(matched).join(' '),/[<>]/)
  }
})
