// One fresh answer per public seed-42 scene. Resume by ID, no retries or model substitution.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const endpoint='https://physiologic-3d.vercel.app/api/eval-claude';
const model='gemini-3-flash-preview';
const {cases}=JSON.parse(fs.readFileSync(new URL('../site/evidence/workspace.json',import.meta.url)));
const output=new URL('judge-gemini-42.jsonl',import.meta.url);
const saved=fs.existsSync(output)?fs.readFileSync(output,'utf8').trim().split(/\r?\n/).filter(Boolean).map(JSON.parse):[];
const done=new Set(saved.map(r=>r.case_id));
assert.equal(saved.length,done.size);
assert.equal(cases.length,40);
assert.ok(saved.every(r=>r.model===model&&r.shift===0&&r.condition==='visual'&&cases.some(c=>c.case_id===r.case_id)));
const queue=cases.filter(c=>!done.has(c.case_id));
let stop=false;
async function worker(){
 while(queue.length&&!stop){
  const c=queue.shift();
  try{
   const params={case_id:c.case_id,condition:'visual',mode:'single',model,shift:0,fresh:true};
   const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(params),signal:AbortSignal.timeout(63000)});
   if(!res.ok)throw Error('HTTP '+res.status+' for '+c.case_id);
   const body=await res.json(), r=body.results?.[0];
   assert.equal(r?.case_id,c.case_id);
   assert.equal(r.model,model);
   assert.equal(r.condition,params.condition);
   assert.equal(r.shift,0);
   assert.equal(r.cached,false);
   assert.equal(r.answer_text,c.answer_text);
   assert.deepEqual(r.displayed.map(x=>x.text),['A','B','SAME_WITHIN_25_MM','CANNOT_DETERMINE']);
   assert.equal(typeof r.raw_response,'string');
   const row={...params,at:new Date().toISOString(),cached:r.cached,latency_ms:r.latency_ms,
     variant:c.variant,choices:r.displayed.map(x=>x.text),raw_response:r.raw_response};
   fs.appendFileSync(output,JSON.stringify(row)+'\n');
   done.add(c.case_id);
   console.log(done.size+'/40',c.case_id);
  }catch(e){stop=true;throw e}
 }
}
await workerStart();
async function workerStart(){
 if(!queue.length)return;
 const first=queue.splice(1);
 await worker();
 queue.push(...first);
 await Promise.all([worker(),worker(),worker()]);
}
