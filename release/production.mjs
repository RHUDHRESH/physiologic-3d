// Reproduce the offline release lots, keeping evaluation inputs and private keys apart.
import {generate,preset} from './engine.mjs';
import {audit,plan,packageFiles} from './delivery.mjs';
import {zipStore} from './zip.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const sha=b=>createHash('sha256').update(b).digest('hex');
const families=['warehouse','assembly','inspection','sorting'];
const recipe={mode:'variation',family:'route',count:360};
const elapsedStart=performance.now(),rows=[], rejected=[], orders=[];
for(const name of families){
 const world=preset(name), config={...recipe,seed:'Delhi-'+name};
 const batch=generate(world,config);
 assert.equal(batch.rows.length,config.count);
 assert.deepEqual(generate(world,config),batch);
 orders.push({name,world,config});
 rows.push(...batch.rows);rejected.push(...batch.rejected.map(r=>({...r,name})));
}
const lot={rows,rejected,recipe:{orders},world:null};
const {answers,distribution}=audit(lot);
const elapsedMs=Math.round(performance.now()-elapsedStart);
const ids=new Set(rows.map(r=>sha(plan(r.world))));
assert.equal(ids.size,rows.length);
const baseline={};
for(const mode of ['standard','targeted','counterfactual']){
 const config={mode,seed:42,count:mode==='counterfactual'?1000:100,family:'route'};
 const experiment=generate(preset('warehouse'),config);
 const check=audit(experiment);
 if(mode==='counterfactual'){
   for(let i=0;i<experiment.rows.length;i+=2){
     const a=experiment.rows[i],b=experiment.rows[i+1];
     assert.equal(a.pairId,b.pairId);
     assert.notEqual(a.tasks[0].answer,b.tasks[0].answer);
     const x=new Set(a.world.walls.map(String)),y=new Set(b.world.walls.map(String));
     assert.equal([...x].filter(k=>!y.has(k)).length+[...y].filter(k=>!x.has(k)).length,1);
   }
 }
 baseline[mode]={config,accepted:experiment.accepted,rejected:experiment.rejected.length,counts:check.distribution.route};
}
const hashes={};
for(const kind of ['public','private']){
 const files=packageFiles(kind,lot);
 if(kind==='private')files.push({name:'REPRODUCE.txt',data:'For this four-order release lot use node production.mjs. The orders in recipe.json each supply world and config to generate().\n'});
 const data=zipStore(files);
 const name=kind==='public'?'Visual-Orders.zip':'PRIVATE-Answers.zip';
 hashes[name]=sha(data);
 if(process.argv.includes('--export'))fs.writeFileSync('../'+name,data);
}
const report={orders,images:ids.size,questions:answers.length,elapsedMs,distribution,baseline,rejections:rejected.length,hashes};
fs.writeFileSync('evidence/production.json',JSON.stringify(report,null,2)+'\n');
console.log({images:ids.size,questions:answers.length,elapsedMs,dist:distribution.route,baseline:JSON.stringify(baseline),hashes});
