import { generate, path, preset, validate } from './engine.mjs';
import { simulate, replay } from './motion.mjs';
import { plan } from './delivery.mjs';
import { zipStore } from './zip.mjs';

const policies=['direct','planned','turn-aware'];
const DT=.01;
const json=x=>JSON.stringify(x);
const insist=(ok,message)=>{if(!ok)throw Error(message)};
const equal=(a,b)=>json(a)===json(b);
const fresh=()=>({episodes:0,success:0,collision:0,timeout:0});

function config({world,family='assembly',seed=42,count=8,speeds=[2,12],holdout=Math.ceil(count/4),variation=false}={}){
  insist(typeof variation==='boolean','Use true or false for variation');
  insist(Number.isInteger(count)&&count>=1&&count<=100,'Choose 1–100 layouts');
  insist(Number.isInteger(holdout)&&holdout>=1&&holdout<=count,'Invalid evaluation layout count');
  insist(Number.isFinite(seed)||typeof seed==='string','Invalid seed');
  insist(Array.isArray(speeds)&&speeds.length>=1&&speeds.length<=3&&new Set(speeds).size===speeds.length&&
    speeds.every(s=>Number.isFinite(s)&&s>=.5&&s<=12),'Choose 1–3 distinct speeds between 0.5 and 12 cells/s');
  const base=world===undefined?preset(family):structuredClone(world);
  const errors=validate(base);
  insist(!errors.length,errors.join(' '));
  return {family:world===undefined?family:'custom',count,holdout,seed,speeds:[...speeds],...(variation?{variation}:{}),...(world===undefined?{}:{world:base})};
}

function select(spec){
  const {family,count,holdout,seed}=spec;
  const base=spec.world??preset(family);
  const rows=generate(base,{mode:spec.variation?'variation':'standard',family:'route',seed,count:Math.min(1000,count*7+16)}).rows;
  // Skip the unedited preset. Choose the cohort before any dynamics run.
  const selected=[];
  for(const row of rows.slice(1)){
    if(!path(row.world).length)continue;
    selected.push({id:row.id,world:row.world,split:selected.length<count-holdout?'training':'evaluation'});
    if(selected.length===count)break;
  }
  insist(selected.length===count,'Found only '+selected.length+' reachable edited layouts. Try another seed or a less obstructed floor.');
  return selected;
}

// Reconstruct the command schedule separately from motion.mjs. The simulator
// exposes positions only. Velocity and applied force below are finite differences
// of the unconstrained steps up to (but never through) first contact.
function inspect(w,episode,write){
  const {id,status,policy,speed,stepSeconds,trace,route,seconds,contactCount}=episode;
  const ok=(condition,reason)=>insist(condition,'Episode '+id+' failed '+reason);
  ok(stepSeconds===DT&&episode.engine?.startsWith('MuJoCo ')&&trace.length>=2&&trace.length<=30001,'physics record check');
  ok(trace.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)),'position check');
  ok(seconds===(trace.length-1)/100,'clock check');
  const check=replay(w,trace);
  ok(episode.replayAgrees===true&&equal(check,episode.replay)&&check.status===status,'swept replay');
  ok(Number.isInteger(contactCount)&&(status==='collision'?check.index===trace.length-1&&contactCount>0:contactCount===0),'contact check');
  ok(status==='success'||status==='collision'||(status==='timeout'&&trace.length===30001),'stop rule');
  const expected=policy==='direct'?[w.start,w.goal]:path(w).filter(([x,y],i,p)=>
    !i||i===p.length-1||(p[i-1][0]!==p[i+1][0]&&p[i-1][1]!==p[i+1][1]));
  ok(equal(route,expected),'waypoint check');
  let waypoint=1,vx=0,vy=0,peak=0,maxForce=0,maxResidual=0,distanceM=0;
  const scale=w.cell/DT;
  for(let i=0;i<trace.length;i++){
    const [x,y]=trace[i],terminal=i===trace.length-1;
    const [gx,gy]=route[waypoint],dx=gx-x,dy=gy-y,d=Math.hypot(dx,dy);
    const v=Math.hypot(vx,vy)/w.cell;
    peak=Math.max(peak,v);
    if(terminal){
      write?.([i,(i*DT).toFixed(2),x,y,vx,vy,'','','','',1]);
      break;
    }
    ok(!(waypoint===route.length-1&&d<=.02&&v<=.1),'first arrival check');
    const [u,z]=trace[i+1],nextX=(u-x)*scale,nextY=(z-y)*scale;
    const fx=(nextX-vx)*1000,fy=(nextY-vy)*1000;
    const desired=Math.min(speed*w.cell,5*d*w.cell,policy==='turn-aware'?Math.sqrt(4.8*d*w.cell):Infinity);
    const rx=250*((d?dx/d*desired:0)-vx),ry=250*((d?dy/d*desired:0)-vy);
    const clamp=Math.max(1,Math.hypot(rx,ry)/40);
    const residual=Math.hypot(fx-rx/clamp,fy-ry/clamp);
    maxForce=Math.max(maxForce,Math.hypot(fx,fy));
    maxResidual=Math.max(maxResidual,residual);
    distanceM+=Math.hypot(nextX,nextY)*DT;
    ok(maxForce<=40.000001&&maxResidual<.000001,'force consistency at step '+i);
    write?.([i,(i*DT).toFixed(2),x,y,vx,vy,fx,fy,gx,gy,0]);
    const [a,b]=route[waypoint-1];
    if(waypoint<route.length-1&&(d<=.02||dx*(gx-a)+dy*(gy-b)<=0))waypoint++;
    vx=nextX;vy=nextY;
  }
  ok(Math.abs(peak-episode.peakSpeed)<1e-7,'peak speed check');
  return {distanceM,maxForceN:maxForce,maxResidualN:maxResidual};
}

function summarize(layouts,episodes,speeds){
  const byController=policies.flatMap(policy=>speeds.map(speed=>({policy,speed,...fresh()})));
  const summary={layouts:layouts.length,...fresh(),samples:0,verified:0,trainEpisodes:0,evalEpisodes:0,byController};
  for(const e of episodes){
    summary.episodes++;
    summary[e.status]++;
    summary.samples+=e.trace.length;
    summary.verified++;
    summary[e.split==='training'?'trainEpisodes':'evalEpisodes']++;
    const group=byController.find(row=>row.policy===e.policy&&row.speed===e.speed);
    group.episodes++;group[e.status]++;
  }
  return summary;
}

function idFor(layout,policy,speed){
  const s=json([layout,policy,speed]);
  let a=2166136261,b=5381;
  for(let i=0;i<s.length;i++){
    a=Math.imul(a^s.charCodeAt(i),16777619);
    b=Math.imul(b,33)^s.charCodeAt(s.length-1-i);
  }
  return [a,b].map(n=>(n>>>0).toString(16).padStart(8,'0')).join('');
}

export async function trajectoryBatch(options={},onProgress=()=>{}){
  const spec=config(options),layouts=select(spec),episodes=[];
  const total=layouts.length*policies.length*spec.speeds.length;
  const ids=new Set();
  for(const {id:layout,world,split} of layouts)for(const policy of policies)for(const speed of spec.speeds){
    const id=idFor(layout,policy,speed);
    insist(!ids.has(id),'Duplicate episode ID');
    ids.add(id);
    const episode={id,layout,split,...await simulate(world,{policy,speed})};
    episode.physics=inspect(world,episode);
    episodes.push(episode);
    await onProgress({done:episodes.length,total,episode});
  }
  return {spec,layouts,episodes,summary:summarize(layouts,episodes,spec.speeds)};
}

const file=(name,data)=>({name,data});
const jsonFile=(name,obj)=>file(name+'.json',JSON.stringify(obj,null,2)+'\n');
const lines=(name,rows)=>file(name+'.jsonl',rows.map(json).join('\n')+'\n');
const order=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
const physics=[
  'Top-left cart anchors use cells. Positive x points right and positive y points down. The initial cart is at rest.',
  'The 10 kg square translates without rotation, with 0.05 cell clearance per side. Integration uses 10 ms semi-implicit Euler steps. There is no gravity or friction.',
  'Direct aims at G. Planned and turn-aware follow the supplied waypoints. Speed in m/s is capped at the requested cells/s times the cell size, and five times the target distance in metres. Turn-aware also caps it at sqrt(4.8 times that distance).',
  'The velocity servo points toward the target, with a 40 ms time constant and a 40 N vector force limit. Advance the waypoint after issuing a command within 0.02 cells of it or after crossing its end plane.',
  'Stop at first contact, at the final target within 0.02 cells and 0.1 cells/s, or at 300 simulated seconds.'
].join('\n');

export function trajectoryZip(batch,kind){
  insist(['training','public','private'].includes(kind),'Unknown trajectory delivery');
  const {spec,layouts,episodes,summary}=batch;
  const training=kind==='training',blind=kind==='public';
  const expected=select(config(spec));
  insist(equal(expected,layouts),'Layout cohort or split changed');
  insist(episodes.length===layouts.length*policies.length*spec.speeds.length,'Incomplete controller matrix');
  const files=[],rows=[],images=[],scenes=[];
  let index=0;
  for(const {id:layout,world,split} of layouts){
    const selected=training===(split==='training');
    const image='images/'+layout+'.svg';
    if(selected){
      scenes.push({id:layout,world});
      if(blind||training)images.push(file(image,plan(world)));
    }
    for(const policy of policies)for(const speed of spec.speeds){
      const e=episodes[index++];
      const id=idFor(layout,policy,speed);
      insist(e.layout===layout&&e.id===id&&e.split===split&&e.policy===policy&&e.speed===speed,'Mismatched episode');
      const samples=['step,t_s,x_cells,y_cells,vx_m_s,vy_m_s,fx_N,fy_N,target_x_cells,target_y_cells,done'];
      const log=selected&&training?row=>samples.push(row.map(x=>typeof x==='number'?Number(x.toFixed(10)):x).join(',')):undefined;
      insist(equal(inspect(world,e,log),e.physics),'Physics metrics changed');
      if(!selected)continue;
      if(blind){
        rows.push({id,image,policy,speedCellsPerSecond:speed,waypoints:e.route,
          question:'Which event ends this rollout? Answer success, collision or timeout.'});
      }else if(training){
        const csv='traces/'+id+'.csv';
        const {trace,...meta}=e;
        files.push(file(csv,samples.join('\n')+'\n'));
        rows.push({...meta,image,csv,samples:trace.length});
      }else rows.push(e);
    }
  }
  insist(rows.length,'No training layouts in this order');
  insist(equal(summary,summarize(layouts,episodes,spec.speeds)),'Summary changed');
  rows.sort(order);
  if(blind){
    files.push(file('README.txt','Motion prediction\nRead questions.jsonl one item at a time. Show the grid, controller, requested speed, waypoints and the rules below. Fill each empty prediction in predictions-template.jsonl. Return predictions.jsonl with the original IDs and one event per record.\n\n'+physics+'\n'),
      lines('questions',rows),lines('predictions-template',rows.map(({id})=>({id,prediction:''}))));
  }else if(training){
    files.push(file('README.txt','Labeled training rollouts\nJoin layout in episodes.jsonl to id in layouts.jsonl. Use status success for demonstrations and keep failure examples for diagnostics. CSV rows are pre-action observations with outgoing force in newtons and active target in cells. The final row has done=1 and no action or target. Velocities and forces are reconstructed from positions, then checked against the control law. Read distanceM in metres and peakSpeed in cells/s.\n\n'+physics+'\n'),
      lines('episodes',rows),lines('layouts',scenes));
  }else{
    files.push(file('README.txt','PRIVATE evaluation records\nJoin answers.jsonl to questions.jsonl by id. Recorded anchors in rollouts.jsonl use time index times stepSeconds. Reproduce with trajectoryBatch using the recipe. Summary totals cover training and evaluation. Never distribute this archive with model inputs.\n\n'+physics+'\n'),
      lines('answers',rows.map(e=>({id:e.id,world:e.layout,family:e.policy,answer:e.status,verified:true}))),
      lines('rollouts',rows),lines('layouts',scenes),jsonFile('recipe',spec),jsonFile('verification',summary));
  }
  return zipStore([...files,...images]);
}
