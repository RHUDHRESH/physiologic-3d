import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {audit,judgeScore,parseTrial,verifyScene,auditSummary,screen} from './vision-audit.mjs';
import {report} from './vision-report.mjs';

const load=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const {cases}=JSON.parse(load('../site/evidence/workspace.json'));
const rows=load('judge-gemini-42.jsonl').trim().split('\n').map(JSON.parse);
const study=audit();
const [sonnet,haiku,gemini]=study.proof.common;

test('same 12 groups, shift 0, all three models and visibility controls',()=>{
  for(const model of study.proof.common){
    assert.equal(model.trials.length,40);
    assert.equal(model.complete.n,12);
    assert.equal(model.hidden.n,4);
    assert.equal(model.hidden.hits+model.guesses+model.hiddenInvalid,4);
    assert.equal(model.revise.n,model.base.hits);
    assert.equal(model.preserve.n,model.base.hits);
    assert.equal(model.gap,100*(model.preserve.hits-model.revise.hits)/model.base.hits);
  }
  assert.deepEqual(study.proof.common.map(m=>m.complete.hits),[5,3,12]);
  assert.equal(sonnet.revise.hits,6);
  assert.equal(haiku.strict.gap,null);
  assert.equal(haiku.strictInvalid,40);
  assert.equal(haiku.guesses,4);
  assert.equal(gemini.spatialCheck.hits,32);
  assert.equal(gemini.all.hits,40);
  assert.equal(gemini.wrongSpatial,1);
  assert.equal(gemini.missingSpatial,3);
});

test('stored model grades cannot change outcomes, raw guesses and parse failures can',()=>{
  const altered=rows.map(r=>({...r,correct:false,prediction:100,normalized:{correct:false}}));
  assert.equal(judgeScore(altered,cases).all.hits,40);
  const hidden=altered.filter(r=>r.case_id.startsWith('occluded'));
  hidden[0].raw_response=JSON.stringify({...JSON.parse(hidden[0].raw_response),final_answer:'A'});
  hidden[1].raw_response='not a reply';
  const score=judgeScore(altered,cases);
  assert.equal(score.hidden.hits,2);
  assert.equal(score.guesses,1);
  assert.equal(score.hiddenInvalid,1);
  assert.equal(score.all.hits,38);
});

test('duplicate, incomplete, foreign or mixed-order trial bundles are rejected',()=>{
  assert.throws(()=>judgeScore(rows.slice(1),cases));
  assert.throws(()=>judgeScore([rows[1],...rows.slice(1)],cases));
  for(const patch of [{shift:1},{condition:'blind'},{case_id:'unknown'},{model:'other'}])
    assert.throws(()=>judgeScore([{...rows[0],...patch},...rows.slice(1)],cases));
});

test('answer order is decoded before comparison, malformed responses get no credit',()=>{
  const raw=JSON.stringify({ego_quadrant_or_contact_check:null,final_answer:'A',confidence_0_to_100:90});
  assert.deepEqual([0,1,2,3].map(i=>parseTrial(raw,i).reply),['A','B','SAME_WITHIN_25_MM','CANNOT_DETERMINE']);
  for(const invalid of [raw.replace('90','true'),raw.replace('90','101'),raw.replace('{','{"final_answer":"B",'),raw+' extra'])
    assert.equal(parseTrial(invalid,0,true),null);
});

test('label and camera-axis corruption are caught',()=>{
  const c=cases[0],d=JSON.parse(load('../site/evidence/angles/index.json')).cases[c.case_id];
  assert.throws(()=>verifyScene({...c,answer_text:'wrong'},d));
  d.cameras.wrist.world_from_optical.forEach(row=>row[0]*=-1);
  assert.throws(()=>verifyScene(c,d));
});

test('a perfect aggregate can be limited by scarce hidden cases',()=>{
  const m=study.batches[0].models[0];
  assert.deepEqual(screen(m).uncertain,['abstain']);
  assert.equal(study.batches[1].models[0].status,'Miss');
  const saved=JSON.parse(load('camera-benchmark.js').split('const cameraBenchmark=')[1].split(';')[0]);
  saved.models[0].accuracy.hits--;
  assert.throws(()=>auditSummary(saved));
});

test('shortcut and strict multi-order tests reproduce from the source files',()=>{
  assert.equal(study.proof.colour.overall.hits,39);
  assert.equal(study.proof.models[0].strict.fullSets.hits,1);
  assert.equal(study.proof.models.reduce((n,m)=>n+m.requests,0),1128);
  assert.equal(study.legacy.reduce((n,m)=>n+m.all.n,0),2500);
  assert.equal(study.followups[0].sets.hits,0);
});

test('judge report contains all original replies as escaped text',()=>{
  const fixture=structuredClone(study);
  fixture.proof.common[0].trials[0].raw='<script>bad()</script>';
  const html=report(fixture);
  assert.equal(html.includes('<script>'),false);
  assert.equal(html.match(/<pre>/g).length,120);
});
