import {generate,preset,validate,path} from './engine.mjs';
import {simulate,replay} from './motion.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,existsSync,renameSync,openSync,closeSync,writeSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {Worker,isMainThread,workerData} from 'node:worker_threads';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const names=['warehouse','assembly','inspection','sorting'],policies=['direct','planned','turn-aware'],speeds=[2,6,12];
const version='robot-comparison-100x-v1';
const digest=data=>createHash('sha256').update(data).digest('hex');
const id=x=>digest(x).slice(0,16);
const engine=digest(['engine.mjs','motion.mjs','vendor/mujoco.mjs','vendor/mujoco.wasm','scale100.mjs'].map(x=>digest(readFileSync(new URL(x,import.meta.url)))).join(''));
const part=i=>String(i).padStart(3,'0');
const read=file=>JSON.parse(readFileSync(file));
const atomic=(file,bytes)=>{const tmp=file+'.'+randomUUID()+'.part';writeFileSync(tmp,bytes,{flag:'wx'});renameSync(tmp,file)};
const key=w=>w.width+'x'+w.height+'|'+w.walls.map(([x,y])=>x+w.width*y).sort((a,b)=>a-b).join(',');
const planName=(out,i)=>join(out,'plans',part(i)+'.json');
const traceName=(out,i)=>join(out,'shards',part(i)+'.json.gz');
function makePlan(out){
 for(const dir of ['plans','shards','receipts'])mkdirSync(join(out,dir),{recursive:true});
 if(existsSync(join(out,'plan.json')))return validatePlan(out);
 const seen=new Set(),ids=new Set(),hashes=[],rejected={duplicate:0,unreachable:0};
 for(let i=0;i<400;i++){
  const family=names[i%4],layouts=[];
  for(let seq=0;layouts.length<100;seq++){
   assert.ok(seq<30,'insufficient valid layouts');
   const seed=[version,family,i,seq].join('-');
   const batch=generate(preset(family),{seed,mode:'variation',count:240,family:'route'});
   for(const row of batch.rows.slice(1)){
    const world=row.world,k=key(world);
    if(seen.has(k)){rejected.duplicate++;continue}
    if(!path(world).length){rejected.unreachable++;continue}
    const layout=id(k);assert(!ids.has(layout));ids.add(layout);seen.add(k);
    layouts.push({id:layout,world,split:'evaluation'});
    if(layouts.length===100)break;
   }
  }
  const data=JSON.stringify({spec:{family,variation:true,seed:version,index:i,count:100,holdout:100,speeds},layouts});
  const file=planName(out,i);
  if(existsSync(file))assert.equal(readFileSync(file,'utf8'),data);else atomic(file,data);
  hashes.push(digest(data));
  if(i%40===39)console.log('planned',seen.size);
 }
 assert.equal(seen.size,40000);
 const plan={version,engine,layouts:seen.size,episodes:seen.size*9,parts:hashes.length,hashes,rejected};
 atomic(join(out,'plan.json'),JSON.stringify(plan,null,2));return plan
}
function validatePlan(out){
 const plan=read(join(out,'plan.json'));assert.equal(plan.version,version);assert.equal(plan.engine,engine);
 assert.equal(plan.parts,400);assert.equal(plan.hashes.length,400);return plan;
}
function cohort(out,i,plan){
 assert(Number.isInteger(i)&&i>=0&&i<400);
 const b=readFileSync(planName(out,i));assert.equal(digest(b),plan.hashes[i]);return JSON.parse(b)
}
async function shard(out,i,plan){
 const {spec,layouts}=cohort(out,i,plan),file=traceName(out,i),receipt=join(out,'receipts',part(i)+'.json');
 if(existsSync(receipt)){
  const old=read(receipt);
  assert.equal(old.plan,plan.hashes[i]);assert.equal(old.engine,engine);
  assert.equal(digest(readFileSync(file)),old.sha256);return
 }
 const episodes=[],summary={episodes:0,samples:0,success:0,collision:0,timeout:0,verified:0,held:0};
 const started=performance.now();
 for(const {id:layout,world,split} of layouts)for(const policy of policies)for(const speed of speeds){
  const result=await simulate(world,{policy,speed});
  assert.ok(result.engine&&result.trace.length>1,'missing simulation on '+layout);
  episodes.push({id:id([layout,policy,speed].join('/')),layout,split,...result});
  summary.episodes++;summary[result.replayAgrees?'verified':'held']++;summary.samples+=result.trace.length;summary[result.status]++;
 }
 const data=gzipSync(JSON.stringify({spec,layouts,episodes,summary}),{level:1});
 if(existsSync(file))assert.equal(digest(readFileSync(file)),digest(data),'unrecognized existing file');else atomic(file,data);
 const report={index:i,summary,engine,plan:plan.hashes[i],sha256:digest(data),bytes:data.length,ms:performance.now()-started,job:process.env.SLURM_ARRAY_JOB_ID??null,task:process.env.SLURM_ARRAY_TASK_ID??null};
 atomic(receipt,JSON.stringify(report));if(i%10===0)console.log('completed shard',i);
}
async function local(out,workers){
 assert(Number.isInteger(workers)&&workers>=1&&workers<=12);
 makePlan(out);
 await Promise.all(Array.from({length:workers},(_,index)=>new Promise((ok,no)=>{
  new Worker(new URL(import.meta.url),{workerData:{out,index,workers}}).on('error',no).on('exit',n=>n?no(Error('worker '+index+' failed')):ok());
 })));
}
export function merge(out){
 const plan=validatePlan(out),worlds=new Set(),trialIds=new Set(),counts=new Map(),hashes=[],jobs=new Set(),held=[];
 const csv=join(out,'comparisons.csv'),temp=csv+'.'+randomUUID()+'.part',fd=openSync(temp,'wx');
 let samples=0,bytes=0,workerMs=0;
 try{
  writeSync(fd,'family,id,layout,policy,speed,status,seconds,peak_speed,robot,cell_m,swept_status,accepted\n');
  for(let i=0;i<400;i++){
   const receipt=read(join(out,'receipts',part(i)+'.json')),data=readFileSync(traceName(out,i));
   assert.equal(receipt.plan,plan.hashes[i]);assert.equal(receipt.index,i);assert.equal(receipt.engine,engine);
   assert.equal(receipt.sha256,digest(data));hashes.push(receipt.sha256);bytes+=data.length;workerMs+=receipt.ms;jobs.add(receipt.job);
   const {spec,layouts,episodes}=JSON.parse(gunzipSync(data));
   assert.deepEqual({spec,layouts},cohort(out,i,plan));assert.equal(spec.family,names[i%4]);
   assert.equal(layouts.length,100);assert.equal(episodes.length,900);
   let n=0,rows='';
   for(const {id:layout,world:w} of layouts){
    const k=key(w);assert.deepEqual(validate(w),[]);assert(!worlds.has(k));worlds.add(k);assert.equal(layout,id(k));
    for(const policy of policies)for(const speed of speeds){
     const e=episodes[n++];assert.equal(e.id,id([layout,policy,speed].join('/')));assert(!trialIds.has(e.id));trialIds.add(e.id);
     assert.equal(e.layout,layout);assert.equal(e.policy,policy);assert.equal(e.speed,speed);
     assert.equal(e.engine,'MuJoCo 4.1.0');assert.deepEqual(e.replay,replay(w,e.trace));
     const agreed=e.status===e.replay.status&&(e.status!=='collision'||e.replay.index===e.trace.length-1);
     assert.equal(e.replayAgrees,agreed);
     if(!agreed)held.push({id:e.id,layout,shard:i,policy,speed,status:e.status,seconds:e.seconds,replay:e.replay});
     assert.equal(e.seconds,(e.trace.length-1)/100);assert.equal(e.status==='collision',e.contactCount>0);
     const group=[spec.family,policy,speed].join('-');
     if(!counts.has(group))counts.set(group,{family:spec.family,policy,speed,success:0,collision:0,timeout:0});
     assert(['success','collision','timeout'].includes(e.status));counts.get(group)[e.status]++;samples+=e.trace.length;
     rows+=[spec.family,e.id,layout,policy,speed,e.status,e.seconds,e.peakSpeed,w.robot,w.cell,e.replay.status,agreed].join(',')+'\n'
    }
   }
   writeSync(fd,rows);
   if(i%40===39)console.log('merged',trialIds.size);
  }
 }finally{closeSync(fd)}
 const matrix=Array.from(counts.values());assert.equal(matrix.length,36);
 assert(matrix.every(r=>r.success+r.collision+r.timeout===10000));
 assert.equal(worlds.size,40000);assert.equal(trialIds.size,360000);
 renameSync(temp,csv);
 const report={version,engine,trials:trialIds.size,verified:trialIds.size-held.length,held,layouts:worlds.size,samples,bytes,workerMs,jobs:[...jobs],matrix,hashes,csvSha256:digest(readFileSync(csv))};
 atomic(join(out,'summary.json'),JSON.stringify(report,null,2));console.log('verified',report.verified,'held',held.length,samples);
 return report
}
if(!isMainThread&&workerData?.out){
 const {out,index,workers}=workerData,plan=validatePlan(out);
 for(let i=index;i<400;i+=workers)await shard(out,i,plan);
}else if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [op,folder,n]=process.argv.slice(2);assert(folder,'Choose an output directory');
 const out=resolve(folder);
 if(op==='plan')makePlan(out);
 else if(op==='shard')await shard(out,Number(n),validatePlan(out));
 else if(op==='local')await local(out,Number(n||4));
 else if(op==='merge')merge(out);
 else throw Error('Use plan, shard, local or merge');
}
