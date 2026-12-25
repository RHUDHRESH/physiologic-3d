// Run from the recovered repository. The offline release ships the generated records.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const src='../results/', dst='evidence/';
const read=p=>fs.readFileSync(src+p,'utf8');
const lines=p=>read(p).trim().split(/\r?\n/).map(JSON.parse);
const write=(name,v)=>fs.writeFileSync(dst+name,JSON.stringify(v,null,2)+'\n');
const pack='proof_seed42_release/';
const sonnet='frontier_claude_sonnet46_40case/predictions.jsonl';
const qwen='qwen3b_constrained/predictions.jsonl';
const rows=lines(sonnet), q=lines(qwen);
const ts=Object.fromEntries([...new Set(rows.map(x=>x.case_id))].map(k=>[k,JSON.parse(read(pack+k+'/task.json'))]));
assert.equal(Object.keys(ts).length,40);
assert.equal(rows.length,480);
assert.equal(new Set(rows.map(r=>[r.case_id,r.condition,r.shift].join('/'))).size,480);
const options=['A','B','SAME_WITHIN_25_MM','CANNOT_DETERMINE'];
for(const r of rows){
 const t=ts[r.case_id], letter=JSON.parse(r.raw_response).final_answer;
 const value=letter==='CANNOT_DETERMINE'?letter:options[('ABCD'.indexOf(letter)+r.shift)%4];
 assert.ok(letter==='CANNOT_DETERMINE'||/^[A-D]$/.test(letter));
 assert.equal(r.answer_index,t.answer_index);
 assert.equal(t.choices[r.prediction],value);
 assert.equal(value===t.choices[t.answer_index],r.correct);
}
const sum=a=>[a.filter(r=>r.correct).length,a.length];
const tally=(items,key)=>Object.fromEntries(Object.entries(Object.groupBy(items,r=>r[key])).map(([k,v])=>[k,sum(v)]));
const visual=rows.filter(r=>r.condition==='visual');
const scenes=['base','critical_flip','nuisance_keep'].map(v=>{
 const id='triplet-003-'+v, t=ts[id], p=t.proof;
 const file=v+'.png';
 fs.copyFileSync(src+pack+id+'/view_3d_multiview.png',dst+file);
 const signed=Object.values(p.centers_by_dt_m).map(c=>Math.round((c.A[2]-c.B[2])*1000));
 const optical=Object.values(p.optical_centers).map(c=>Math.round((c.A.world_m[2]-c.B.world_m[2])*1000));
 const truth=t.choices[t.answer_index];
 for(const d of [...signed,...optical]) assert.equal(d>25?'A':d< -25?'B':'SAME_WITHIN_25_MM',truth);
 return {id,file,question:t.question,truth,mm:signed[0],signed,optical,parameters:p.parameters,score:sum(visual.filter(r=>r.case_id===id))};
});
assert.equal(new Set(scenes.map(t=>t.question)).size,1);
assert.equal(scenes[0].mm-scenes[1].mm,126);
assert.deepEqual(scenes.map(t=>t.score[0]),[4,0,4]);
for(const r of q)assert.equal(r.correct,r.prediction===r.answer_index);
const marked=q.filter(r=>['C0','C1'].includes(r.condition));
const byGroup=[true,false].map(stack=>tally(marked.filter(r=>(r.pillar_id===2)===stack),'condition'));
const delta=g=>g.C1[0]-g.C0[0], overall=tally(marked,'condition');
const motion=JSON.parse(fs.readFileSync(dst+'motion.json'));
const at=(policy,speed)=>motion.summary.find(r=>r.family==='all'&&r.policy===policy&&r.speed===speed);
const slow=at('planned',2), fast=at('planned',12), turn=at('turn-aware',12);
for(const s of [slow,fast,turn]){
 const a=motion.layouts.flatMap(l=>l.results.filter(r=>r.policy===s.policy&&r.speed===s.speed));
 const ok=a.filter(r=>r.status==='success');assert.equal(ok.length,s.success);assert.equal(a.length,s.runs);
 if(ok.length)assert.ok(Math.abs(ok.reduce((v,r)=>v+r.seconds,0)/ok.length-s.meanSuccessSeconds)<0.00051);
}
assert.equal(motion.runs,motion.layouts.flatMap(l=>l.results).length);
assert.equal(motion.agreements,motion.layouts.flatMap(l=>l.results).filter(r=>r.replayAgrees).length);
const gates=JSON.parse(read('proof_gate_report.json')).checks, mutation=JSON.parse(read('proof_mutation_report.json'));
const hashes=Object.fromEntries([sonnet,qwen,'proof_gate_report.json','proof_mutation_report.json'].map(k=>[k,createHash('sha256').update(read(k)).digest('hex')]));
const output={commit:'e93849d7e31581c313ff52a828644d6ff4162dac',hashes,scenes,conditions:tally(rows,'condition'),variants:tally(visual,'variant'),checks:gates.filter(c=>c.status==='pass').length,failed:gates.filter(c=>c.status==='fail').length,mutations:[mutation.killed,mutation.total],qwen:{overall,stack:byGroup[0],other:byGroup[1],share:100*delta(byGroup[0])/delta(overall)},motion:{slow,fast,turn,worlds:motion.worlds,runs:motion.runs,agreements:motion.agreements,reduction:100*(1-turn.meanSuccessSeconds/slow.meanSuccessSeconds)}};
write('audit.json',output);
write('sonnet-key.json',Object.fromEntries(Object.entries(ts).map(([id,t])=>[id,{choices:t.choices,answer_index:t.answer_index}])));
fs.copyFileSync(src+sonnet,dst+'sonnet.jsonl');
fs.copyFileSync(src+qwen,dst+'qwen.jsonl');
fs.copyFileSync(src+'qwen3b_constrained/stack_shortcut_audit.json',dst+'qwen-stack.json');
console.log(output.conditions,output.variants,output.checks,output.mutations,output.qwen,output.motion.reduction);
