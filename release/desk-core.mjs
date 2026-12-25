import { families, generate, validate } from './engine.mjs';
import { inspectQuality } from './quality.mjs';

export function validateOrder(spec){
 const valid=['standard','multi','targeted','counterfactual','variation'].includes(spec?.mode)&&Object.hasOwn(families,spec.family)
 &&['evaluate','train','review','stress'].includes(spec.purpose)&&['jsonl','png','json','csv','hf'].includes(spec.format)
 &&['warehouse','assembly','sorting','inspection','blank','custom'].includes(spec.preset)
 &&typeof spec.brief==='string'&&spec.brief.length<=600&&typeof spec.seed==='string'&&spec.seed.trim().length&&spec.seed.length<=60
 &&[spec.batch,spec.count].every(x=>Number.isInteger(x)&&x>=1&&x<=1000)
 &&[spec.maxMajority,spec.minYield,spec.target].every(x=>Number.isInteger(x)&&x>=0&&x<=100)&&spec.minYield>=1&&spec.maxMajority>=1
 &&(spec.cost===null||Number.isFinite(spec.cost)&&spec.cost>=0);
 if(!valid)throw Error('Check the order fields, format and limits. Enter 1 to 1,000 units.');
 if(spec.editBudget!==undefined&&(!Number.isInteger(spec.editBudget)||spec.editBudget<1||spec.editBudget>100))throw Error('Use an edit budget of 1 to 100 cells.');
 const issues=validate(spec.world);
 if(issues.length)throw Error(issues.join(' '));
}
export const signature=w=>[w.width,w.height,...w.walls.map(([x,y])=>x+y*w.width).sort((a,b)=>a-b)].join(',');
export async function manufacture(spec,progress=()=>{},stopped=()=>false){
 validateOrder(spec);
 const start=performance.now(),rows=[],rejected=[],batches=[],seen=new Set();
 const {count,mode,family,seed,batch,world}=spec;
 const paired=mode==='counterfactual',step=paired?2:1;
 const n=Math.ceil(count/batch);
 for(let i=0;i<n;i++){
  if(stopped())throw Error('Stopped at the batch boundary. No partial delivery was released.');
  const target=Math.min(batch,count-i*batch),before=rows.length,rev=rejected.length,t=performance.now();
  let attempt=0;
  const sources=[];
  while((rows.length-before)/step<target && attempt<4){
   const remaining=target-(rows.length-before)/step;
   const recipe={mode,family,count:Math.min(1000,remaining+(i||attempt?Math.min(40,Math.ceil(remaining*.12)+1):0)),seed:i||attempt?seed+'-b'+(i+1)+'-'+attempt:seed};
   if(spec.editBudget!==undefined)recipe.editBudget=spec.editBudget;
   const made=generate(world,recipe),keep=[];
   rejected.push(...made.rejected.map(r=>({...r,batch:i+1,seed:recipe.seed})));
   for(let j=0;j<made.rows.length&&(rows.length-before)/step<target;j+=step){
    const unit=made.rows.slice(j,j+step),marks=unit.map(r=>signature(r.world));
    if(marks.some(k=>seen.has(k))){rejected.push({batch:i+1,seed:recipe.seed,reason:'Repeated layout across batches'});continue}
    marks.forEach(k=>seen.add(k));rows.push(...unit);
    for(let k=0;k<unit.length;k++)keep.push(j+k);
   }
   sources.push({recipe,keep});
   if(!made.rows.length)break;
   attempt++;
  }
  const b={index:i+1,accepted:(rows.length-before)/step,requested:target,rejected:rejected.length-rev,ms:performance.now()-t,sources};
  batches.push(b);
  const last=rows.at(-1);
  progress({index:i+1,batches:n,elapsed:performance.now()-start,rows:rows.length,rejected:rejected.length,last});
  await new Promise(r=>setTimeout(r,0));
  if(!b.accepted)break;
 }
 if(stopped())throw Error('Stopped. No partial delivery was released.');
 const run={rows,rejected,world,sourceName:spec.preset,recipe:{mode,family,count,seed,batch,batches},mode,family,seed,requested:count,accepted:rows.length/step};
 if(spec.editBudget!==undefined)run.recipe.editBudget=spec.editBudget;
 const quality=inspectQuality(run,spec);
 run.elapsedMs=performance.now()-start;
 return {run,quality}
}
