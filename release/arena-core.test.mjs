import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {arenaRecords, arenaAnalysis, arenaPlan, heightVerdict, arenaRounds} from './arena-core.mjs';
import {planOrder} from './camera-order.mjs';

const data=JSON.parse(fs.readFileSync(new URL('../site/evidence/workspace.json',import.meta.url)));
const rows=arenaRecords(data);
const a=arenaAnalysis(rows);

test('editor respects the 25 mm tie and occlusion before comparing heights',()=>{
 assert.equal(heightVerdict(100,75,false),'SAME_WITHIN_25_MM');
 assert.equal(heightVerdict(100,74,false),'A');
 assert.equal(heightVerdict(74,100,false),'B');
 assert.equal(heightVerdict(74,100,true),'CANNOT_DETERMINE');
 for(const {scene} of rows.filter(r=>r.scene.triplet_id==='triplet-005')){
  const {A,B}=scene.parameters.height;
  assert.equal(heightVerdict(Math.round(A*1000),Math.round(B*1000),false),scene.answer_text);
 }
});

test('all three duel rounds use first-order trials in the discovery set',()=>{
 const rounds=arenaRounds.map(id=>a.sample.find(r=>r.scene.case_id===id));
 assert.deepEqual(rounds.map(r=>r.scene.answer_text),['A','B','CANNOT_DETERMINE']);
 assert.deepEqual(rounds.map(r=>r.hit),[false,false,true]);
 assert.equal(rounds[0].scene.telemetry.margin_mm,105);
 assert.ok(rounds[0].replies.every(x=>x==='SAME_WITHIN_25_MM'));
 assert.deepEqual(rounds[2].scene.telemetry.visible_pixels.exo.A,0);
 assert.deepEqual(rounds[2].scene.telemetry.visible_pixels.wrist.A,0);
});

test('retrospective replay keeps complete sets separate and excludes reserved outcomes from ranking',()=>{
 const seen=new Set(a.sample.map(r=>r.scene.cluster_id));
 assert.equal(seen.size,8);
 assert.ok([...a.matched,...a.controls].every(r=>!seen.has(r.scene.cluster_id)));
 assert.equal(a.target.route,'world_height_order');
 assert.equal(a.target.variant,'critical_flip');
 assert.equal(a.target.misses,2);
 assert.equal(a.matched.length,3);
 assert.equal(a.matched.filter(r=>!r.hit).length,2);
 assert.equal(a.controls.filter(r=>r.hit).length,6);
 const inverted=arenaAnalysis(rows.map(r=>seen.has(r.scene.cluster_id)?r:{...r,hit:!r.hit}));
 assert.deepEqual(inverted.target,a.target);
 const plan=planOrder(arenaPlan(a,7301));
 assert.equal(plan.scenes,7);
 assert.deepEqual(plan.tiers,[4]);
 assert.deepEqual(plan.chunks[0].body.routes,[a.target.route]);
 assert.equal(plan.chunks[0].body.audit,true);
});

test('a duplicate display order cannot silently replace a missing recording',()=>{
 const copy=structuredClone(data);
 const trials=copy.pilots[0].traces.filter(t=>t.case_id===arenaRounds[0]&&t.condition==='visual');
 trials[1].shift=trials[0].shift;
 assert.throws(()=>arenaRecords(copy),/Incomplete/);
});
