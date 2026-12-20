import {trajectoryBatch} from './trajectory.mjs';
import {mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {Worker,isMainThread,workerData} from 'node:worker_threads';
const groups=['warehouse','assembly','inspection','sorting'];
async function run(out,i){
 const family=groups[i],start=performance.now();
 if(!family)throw Error('Select shard 0 through 3.');
 const file=join(out,family+'.json.gz');
 if(existsSync(file))throw Error(file+' already exists. Use an empty directory.');
 const batch=await trajectoryBatch({seed:'factory-comparison-v1-'+family,variation:true,family,count:100,holdout:100,speeds:[2,6,12]});
 const elapsedMs=performance.now()-start;
 const record={...batch,elapsedMs,job:process.env.SLURM_ARRAY_JOB_ID??null,task:process.env.SLURM_ARRAY_TASK_ID??null};
 writeFileSync(file,gzipSync(JSON.stringify(record),{level:3}),{flag:'wx'});
 console.log(family,batch.summary.verified,'checked in',Math.round(elapsedMs),'ms');
}
if(!isMainThread)await run(...workerData);
else {
 const [out,shard]=process.argv.slice(2);
 if(!out)throw Error('node comparisons.mjs OUT [array index]');
 mkdirSync(out,{recursive:true});
 if(shard!==undefined)await run(out,Number(shard));
 else await Promise.all(groups.map((_,i)=>new Promise((resolve,reject)=>{
  new Worker(new URL(import.meta.url),{workerData:[out,i]}).on('error',reject).on('exit',n=>n?reject(Error('Worker failed')):resolve());
 })));
}
