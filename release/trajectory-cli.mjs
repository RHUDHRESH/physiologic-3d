import fs from 'node:fs';
import {join,resolve} from 'node:path';
import {trajectoryBatch,trajectoryZip} from './trajectory.mjs';

const [target,request]=process.argv.slice(2);
if(!target||target==='--help'){
  console.log('node trajectory-cli.mjs NEW_DIRECTORY [order.json]\nWithout an order, generate 24 assembly layouts × three controllers × three speeds.');
  if(!target)process.exitCode=1;
}else{
  const directory=resolve(target);
  if(fs.existsSync(directory))throw Error('Choose a new directory. Existing deliveries are never overwritten.');
  const spec=request?JSON.parse(fs.readFileSync(request,'utf8').replace(/^\uFEFF/,'')):
    {family:'assembly',seed:'motion-01',count:24,speeds:[2,6,12]};
  const start=performance.now();
  const batch=await trajectoryBatch(spec,({done,total})=>{
    if(done===total||done%30===0)console.error(done+'/'+total+' rollouts verified');
  });
  const outputs={public:'Motion-Evaluation.zip',private:'PRIVATE-Motion-Audit.zip'};
  if(batch.summary.trainEpisodes)outputs.training='Motion-Training.zip';
  const packages=Object.entries(outputs).map(([kind,name])=>({name,data:trajectoryZip(batch,kind)}));
  fs.mkdirSync(resolve(directory,'..'),{recursive:true});
  fs.mkdirSync(directory);
  for(const {name,data} of packages)fs.writeFileSync(join(directory,name),data,{flag:'wx'});
  const report={engine:batch.episodes[0].engine,spec:batch.spec,...batch.summary,
    elapsedMs:Math.round(performance.now()-start),files:packages.map(({name,data})=>({name,bytes:data.byteLength}))};
  const result=JSON.stringify(report,null,2);
  fs.writeFileSync(join(directory,'PRIVATE-report.json'),result+'\n',{flag:'wx'});
  console.log(result);
}
