import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {serve} from './serve.mjs';
import {checkScene,assess,parsePredictions} from './scoring.mjs';
import {generate,preset} from './engine.mjs';
import {audit,packageFiles} from './delivery.mjs';
import {zipStore} from './zip.mjs';
const read=f=>fs.readFileSync(new URL(f,import.meta.url),'utf8');
test('order desk contains the current offline brief interpreter',()=>{
 const normalize=s=>s.replaceAll('\r\n','\n').trim();
 const interpreter=normalize(read('brief.mjs')).replace(/^export /gm,'');
 assert.ok(normalize(read('Factory.html')).includes(interpreter),'Rebuild the desk with node build-desk.mjs');
});
test('48 rotations and selections plus 12 wrong keys',()=>{
 const {scenes}=JSON.parse(read('evidence/audit.json'));
 let n=0;
 for(const [i,s] of scenes.entries())for(let r=0;r<4;r++){
  for(let p=0;p<4;p++){assert.equal(checkScene(s,r,p).correct,(r+p)%4===(i===1?1:0));n++}
  assert.equal(checkScene(s,r,0,true).valid,false);
 }
 assert.equal(n,48);
});
test('sample order regenerated from saved seeds matches the delivered public ZIP and scores missing predictions as errors',()=>{
 const data=JSON.parse(read('evidence/production.json'));
 const rows=data.orders.flatMap(({world,config})=>generate(world,config).rows);
 const files=packageFiles('public',{rows});
 assert.equal(createHash('sha256').update(zipStore(files)).digest('hex'),data.hashes['Visual-Orders.zip']);
 const {answers}=audit({rows});
 const predictions=parsePredictions(JSON.stringify({id:answers[0].id,prediction:answers[0].answer}),answers);
 const stats=assess(answers,predictions);
 assert.equal(stats.length,7);
 assert.equal(stats.reduce((s,g)=>s+g.total,0),10080);
 assert.equal(stats.reduce((s,g)=>s+g.correct,0),1);
});
test('blind input schema, ID matching and repeated export bytes',()=>{
 const world=preset(),recipe={mode:'targeted',family:'route',count:100,seed:'private-seed-234'};
 const run={...generate(world,recipe),world,recipe};
 const {answers,questions}=audit(run);
 const files=packageFiles('public',run);
 assert.equal(files.length,102);
 assert.deepEqual(questions.map(q=>q.id),questions.map(q=>q.id).sort());
 for(const q of questions)assert.deepEqual(Object.keys(q),['id','image','question']);
 for(const f of files)assert.doesNotMatch(f.data,/private-seed-234|"answer"|pairId|correct_answer|<script/);
 assert.deepEqual(zipStore(files),zipStore(packageFiles('public',run)));
 const predictions=answers.map(a=>JSON.stringify({id:a.id,prediction:a.answer})).join('\n');
 assert.equal(assess(answers,parsePredictions(predictions,answers))[0].correct,100);
 assert.equal(assess(answers)[0].correct,50);
 assert.throws(()=>parsePredictions(predictions+'\n'+predictions,answers));
 assert.throws(()=>parsePredictions('{"id":"absent","prediction":"yes"}',answers));
});
test('static server, offline assets and direct navigation links',async()=>{
 const server=serve(0);
 try{
  await once(server,'listening');const root='http://127.0.0.1:'+server.address().port+'/';
  for(const f of ['Factory.html','index.html','evaluation.html','evidence.html','perception.html','Stage.html','Drill.html','Studio.html','Lab.html','Production.html','Rules.html','Data.html','Motion.html','Compute.html','Atlas.html','Learn.html','Trials.html','Annotate.html','Push.html','Failure.html','Dynamics.html']){
   const res=await fetch(root+f);assert.equal(res.status,200);
   // Inspect literal HTML dependencies. JavaScript creates dynamic image URLs tested by sensors-qt.py.
   const s=(await res.text()).replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi,'$1</script>');
   for(const m of s.matchAll(/<(?:script|link|a|img)\b[^>]*?\s(?:src|href)="([^"]+)"/g)){
    if(/^(#|data:)/.test(m[1]))continue;
    const url=new URL(m[1],root);assert.equal(url.origin,new URL(root).origin);
    assert.equal((await fetch(url,{method:'HEAD'})).status,200,m[1]);
   }
  }
  for(const [file,match] of [['vendor/mujoco.wasm',/^application\/wasm/],['studio.mjs',/javascript/]]){
   const res=await fetch(root+file);assert.equal(res.status,200);assert.match(res.headers.get('content-type'),match);
  }
  for(const p of ['.env','.git/config','PRIVATE-Answers.zip','../api/eval-claude.js','%2e%2e%2f.env'])assert.equal((await fetch(root+p)).status,404);
  assert.equal((await fetch(root,{method:'POST'})).status,405);
 }finally{server.closeAllConnections();server.close()}
});
