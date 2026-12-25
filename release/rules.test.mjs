import test from 'node:test';
import assert from 'node:assert/strict';
import {preset} from './engine.mjs';
import {ruleOrder,checkRules,ruleFiles,validateRule} from './rules.mjs';
const setup=()=>({world:preset(),rules:[{family:'distance',op:'<=',value:8},{family:'visibility',op:'yes'}],minimum:2,seed:'custom-order',count:15,variation:true});
test('Identical worlds under changed requirements and isolated blind files',()=>{
 const spec=setup(),base=ruleOrder(spec);
 assert.deepEqual(ruleFiles(base,'public'),ruleFiles(ruleOrder(spec),'public'));
 assert.doesNotMatch(new TextDecoder().decode(ruleFiles(base,'public')),/answers\.jsonl|custom-order|measures|"answer"|evidence\.jsonl/);
 spec.rules[0].value=2;
 const revised=ruleOrder(spec);
 assert.equal(base.rows[0].answer,'yes');assert.equal(revised.rows[0].answer,'no');
 assert.notEqual(base.rows[0].id,revised.rows[0].id);
 assert.deepEqual(base.rows.map(r=>r.world),revised.rows.map(r=>r.world));
 spec.minimum=1;
 assert.equal(ruleOrder(spec).rows[0].answer,'yes');
});
test('Unreachable routes cannot pass distance comparisons, including zero',()=>{
 const s=setup();s.world.walls.push([7,4]);
 s.rules=[{family:'distance',op:'>=',value:0},{family:'route',op:'no'},{family:'sizing',op:'=',value:0}];
 const o=ruleOrder(s);
 assert.deepEqual(o.rows[0].results,[false,true,true]);assert.equal(o.rows[0].answer,'yes');assert.ok(checkRules(o));
});
test('Incorrect measures, conditions, questions and decisions cannot be shipped',()=>{
 for(const change of [r=>r.measures.groups='-1',r=>r.results.pop(),r=>r.results[0]=false,r=>r.question+='?',r=>r.answer='no',r=>r.id='0000000000000000']){
  const o=ruleOrder(setup());change(o.rows[0]);assert.throws(()=>ruleFiles(o,'private'));
 }
 for(const r of [{family:'constructor',op:'yes'},{family:'route',op:'='},{family:'groups',op:'=',value:NaN}])assert.throws(()=>validateRule([r],1));
 const s=setup();assert.throws(()=>validateRule(s.rules,3));assert.throws(()=>validateRule([...s.rules,...s.rules],1));
});
