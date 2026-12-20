// Run with Node 24. Uses local artifacts only, never credentials or model endpoints.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {inflateSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {wilson} from './camera-bench.mjs';
import {defaultThresholds} from './camera-order.mjs';

const root = new URL('../',import.meta.url);
const read = path=>fs.readFileSync(new URL(path,root));
const json = path=>JSON.parse(read(path));
const lines = path=>read(path).toString().trim().split(/\r?\n/).map(JSON.parse);
const abstain='CANNOT_DETERMINE', tie='SAME_WITHIN_25_MM';
const sum = xs=>xs.reduce((a,b)=>a+b,0);
const fraction = (hits,n)=>({hits,n});
const count = (rows,hit=r=>r.hit)=>fraction(rows.filter(hit).length,rows.length);
const by = (rows,key)=>Object.values(Object.groupBy(rows,key));
const wrist='wrist_horizontal_order', height='world_height_order';
const runs=['frontier_claude_sonnet46_40case','frontier_claude_haiku45_40case','proof_qwen_pilot','proof_smolvlm_pilot'];

// Minimal decoder for this fixed RGB8, non-interlaced camera archive.
function pixels(png){
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16),1024);
  assert.equal(png.readUInt32BE(20),512);
  assert.deepEqual([...png.subarray(24,29)],[8,2,0,0,0]);
  const chunks=[];
  for(let i=8;i+12<=png.length;){
    const size=png.readUInt32BE(i);
    if(png.toString('ascii',i+4,i+8)==='IDAT')chunks.push(png.subarray(i+8,i+8+size));
    i+=size+12;
  }
  const width=3072, raw=inflateSync(Buffer.concat(chunks),{maxOutputLength:(width+1)*512});
  assert.equal(raw.length,(width+1)*512);
  const out=Buffer.alloc(width*512);
  for(let y=0;y<512;y++){
    const filter=raw[y*(width+1)];
    assert.ok(filter<=4);
    for(let i=0;i<width;i++){
      const p=y*width+i, a=i<3?0:out[p-3], b=y?out[p-width]:0, c=y&&i>=3?out[p-width-3]:0;
      const da=Math.abs(b-c), db=Math.abs(a-c), dc=Math.abs(a+b-2*c);
      const paeth=da<=db&&da<=dc?a:db<=dc?b:c;
      const pred=filter===0?0:filter===1?a:filter===2?b:filter===3?(a+b)>>1:paeth;
      out[p]=raw[p+y+1]+pred;
    }
  }
  return out;
}

// No geometry, case ID, ground truth, group or edit type reaches this control.
export function colourControl(png,question){
  const rgb=pixels(png), horizontal=question.includes('farther right');
  const start=horizontal?512:0, n=[0,0], pos=[0,0];
  for(let y=0;y<512;y++)for(let x=start;x<start+512;x++){
    const i=3*(1024*y+x), r=rgb[i], g=rgb[i+1], b=rgb[i+2];
    const k=r>80&&r>1.6*g&&r>1.4*b?0:g>65&&g>1.4*r&&b>1.3*r&&g>=b?1:-1;
    if(k>=0){n[k]++;pos[k]+=horizontal?x:-y}
  }
  return Math.min(...n)<30?abstain:pos[0]/n[0]>pos[1]/n[1]?'A':'B';
}

export function verifyScene(c,d){
  const {A,B}=d.scene.physics_centres_m;
  const hidden=['A','B'].some(k=>['exo','wrist'].every(v=>c.telemetry.visible_pixels[v][k]===0));
  const axis=c.route===wrist?d.cameras.wrist.world_from_optical.slice(0,3).map(row=>row[0]):[0,0,1];
  const gap=1000*sum(axis.map((x,i)=>x*(A[i]-B[i])));
  const ref=hidden?abstain:Math.abs(gap)<=25?tie:gap>0?'A':'B';
  const other=c.route===wrist?2:0;
  if(!hidden)assert.equal(c.process_state,A[other]>B[other]?'A':'B');
  assert.ok(Math.abs(Math.abs(gap)-c.telemetry.margin_mm)<0.02,c.case_id+' margin');
  assert.equal(c.answer_text,ref,c.case_id+' reference');
  assert.equal(c.choices[c.answer_index],ref);
  assert.equal(d.scene.answer,ref);
  return ref;
}

export function parseTrial(raw,shift,strip=false){
  assert.ok(Number.isInteger(shift)&&shift>=0&&shift<4);
  const text=strip?raw.trim().replace(/^`{3}(?:json)?\s*([\s\S]*?)\s*`{3}$/i,'$1'):raw;
  let obj;
  try{obj=JSON.parse(text)}catch{return null}
  const fields=['confidence_0_to_100','ego_quadrant_or_contact_check','final_answer'];
  if(!obj||Object.keys(obj).sort().join()!==fields.join()||(text.match(/"\s*:/g)||[]).length!==3)return null;
  const {final_answer:f,confidence_0_to_100:confidence}=obj;
  if(!Number.isFinite(confidence)||confidence<0||confidence>100)return null;
  if(f!==abstain&&(typeof f!=='string'||!/^([A-D])$/.test(f)))return null;
  return {reply:f===abstain?f:['A','B',tie,abstain][('ABCD'.indexOf(f)+shift)%4],confidence,process:obj.ego_quadrant_or_contact_check};
}

// Pair each visual trial with the blind trial on the same scene and choice
// order. Draw whole scene families, never treat the four orders as replicates.
function pairedEffect(rows){
  const clusters=by(rows,r=>r.cluster).map(g=>[sum(g.map(x=>+x.hit-Number(x.blind))),g.length]);
  let seed=42;
  const draws=Array.from({length:10000},()=>{
    let s=0,n=0;
    for(let i=0;i<clusters.length;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const [v,k]=clusters[Math.floor((seed/4294967296)*clusters.length)];
      s+=v;n+=k;
    }
    return 100*s/n;
  }).sort((a,b)=>a-b);
  return {clusters:clusters.length,delta:100*sum(clusters.map(x=>x[0]))/rows.length,lo:draws[249],hi:draws[9749]};
}

function scores(records){
  const visual=records.filter(t=>t.condition==='visual');
  const scenes=by(visual,t=>t.id);
  const sets=by(visual.filter(t=>t.variant!=='unanswerable_occluded'),t=>t.cluster);
  for(const s of sets)assert.equal(s.length,12);
  const correctAll=g=>g.every(t=>t.hit);
  const changes=sets.flatMap(g=>by(g,t=>t.shift)).filter(g=>g.find(x=>x.variant==='base').hit);
  const high=visual.filter(t=>t.confidence>=90);
  const hidden=visual.filter(t=>t.ref===abstain);
  return {
    visual:count(visual),valid:count(visual,t=>!!t.reply),blind:count(visual,t=>t.blind),
    blueprint:count(visual,t=>t.blueprint),paired:pairedEffect(visual),
    wrist:count(visual.filter(t=>t.route===wrist)),height:count(visual.filter(t=>t.route===height)),
    hidden:count(hidden),hiddenGuesses:count(hidden,t=>!!t.reply&&!t.hit),
    falseAbstentions:count(visual.filter(t=>t.ref!==abstain),t=>t.reply===abstain),
    orderRobust:count(scenes,correctAll),orderUnstable:count(scenes,g=>new Set(g.map(x=>x.reply)).size>1),
    revise:count(changes,g=>g.find(t=>t.variant==='critical_flip').hit),
    preserve:count(changes,g=>g.find(t=>t.variant==='nuisance_keep').hit),
    fullSets:count(sets,correctAll),highConfidenceErrors:count(high,r=>!r.hit),
    colourMisses:count(visual.filter(t=>t.control!==t.ref)),
    byOrder:[0,1,2,3].map(i=>count(visual.filter(t=>t.shift===i))),
    failures:scenes.filter(g=>!correctAll(g)).map(g=>({id:g[0].id,ref:g[0].ref,replies:g.map(t=>t.reply)}))
  };
}

export function scoreRun(rows,cases,expected){
  const index=new Map();
  for(const r of rows){
    const c=cases.get(r.case_id);
    assert.ok(c&&r.model===expected.model&&r.answer_index===c.answer_index&&r.variant===c.variant&&r.seed===c.seed);
    const key=[r.case_id,r.condition,r.shift].join('/');
    assert.ok(!index.has(key),'Duplicate trial '+key);
    const strict=parseTrial(r.raw_response,r.shift), clean=parseTrial(r.raw_response,r.shift,true);
    assert.equal(!!strict,r.valid_json,key+' validity');
    assert.equal(strict?.reply===c.answer_text,r.correct,key+' score');
    index.set(key,{strict,clean});
  }
  const ids=[...new Set(rows.map(r=>r.case_id))];
  assert.equal(ids.length,expected.case_count);
  assert.equal(index.size,ids.length*12);
  const out={model:expected.model,cases:ids.length,requests:index.size};
  for(const mode of ['strict','clean']){
    const trials=[];
    for(const id of ids)for(let shift=0;shift<4;shift++){
      const c=cases.get(id);
      const trial=condition=>{
        const key=[id,condition,shift].join('/');
        assert.ok(index.has(key),'Missing trial '+key);
        return index.get(key)[mode];
      };
      const v=trial('visual'), ref=c.answer_text;
      trials.push({id,shift,condition:'visual',ref,cluster:c.cluster_id,route:c.route,variant:c.variant,control:c.control,
        reply:v?.reply??null,confidence:v?.confidence??null,hit:v?.reply===ref,
        blind:trial('blind')?.reply===ref,blueprint:trial('blueprint')?.reply===ref});
    }
    out[mode]=scores(trials);
  }
  return out;
}

export function proofAudit(){
  const pack=json('site/evidence/workspace.json'), angles=json('site/evidence/angles/index.json');
  const cases=new Map();
  for(const c of pack.cases){
    const ref=verifyScene(c,angles.cases[c.case_id]);
    const path='results/proof_seed42_release/'+c.case_id+'/';
    const source=json(path+'task.json');
    assert.deepEqual(source.choices,c.choices);
    assert.equal(source.question,c.question);
    assert.equal(source.choices[source.answer_index],ref);
    assert.deepEqual([...c.choices].sort(),['A','B',abstain,tie].sort());
    const png=read(path+'view_3d_multiview.png');
    assert.ok(png.equals(read('site/evidence/'+c.images.camera)),c.case_id+' camera bytes');
    const control=colourControl(png,c.question);
    cases.set(c.case_id,{...c,control,hit:control===ref});
  }
  assert.equal(cases.size,40);
  const scenes=[...cases.values()], sets=by(scenes.filter(c=>c.triplet_id),c=>c.triplet_id);
  for(const group of sets){
    const [base,flip,light]=['base','critical_flip','nuisance_keep'].map(k=>group.find(c=>c.variant===k));
    assert.equal(group.length,3);
    assert.equal(base.question,flip.question);assert.equal(base.question,light.question);
    assert.notEqual(base.answer_text,flip.answer_text);assert.equal(base.answer_text,light.answer_text);
  }
  const judges=runs.slice(0,2).map(run=>lines('results/'+run+'/predictions.jsonl').filter(r=>r.shift===0&&r.condition==='visual'));
  const gemini=lines('release/judge-gemini-42.jsonl');
  assert.ok(gemini.every(r=>r.model==='gemini-3-flash-preview'&&r.cached===false&&r.fresh===true));
  for(const r of gemini)assert.deepEqual(r.choices,['A','B',tie,abstain]);
  const common=[...judges,gemini].map(rows=>judgeScore(rows,scenes));
  assert.equal(new Set(common.map(m=>m.id)).size,3);
  return {verified:cases.size,sets:sets.length,common,colour:{overall:count(scenes),sets:count(sets,g=>g.every(c=>c.hit)),
    byRoute:Object.fromEntries([wrist,height,'occluded_world_height_order'].map(k=>[k,count(scenes.filter(c=>c.route===k))])),
    misses:scenes.filter(c=>!c.hit).map(c=>c.case_id)},
    models:runs.map(run=>scoreRun(lines('results/'+run+'/predictions.jsonl'),cases,json('results/'+run+'/run_manifest.json')))};
}

// Never read a stored prediction or correctness bit for the common comparison.
export function judgeScore(rows,scenes){
  const lookup=new Map(rows.map(r=>[r.case_id,r]));
  assert.equal(rows.length,40);
  assert.equal(lookup.size,40,'Duplicate scene');
  const trials=scenes.map(c=>{
    const r=lookup.get(c.case_id);
    assert.ok(r&&r.model===rows[0].model&&r.variant===c.variant&&r.shift===0&&r.condition==='visual',c.case_id);
    const strict=parseTrial(r.raw_response,0),clean=parseTrial(r.raw_response,0,true);
    const ref=c.answer_text;
    return {id:c.case_id,set:c.triplet_id,variant:c.variant,route:c.route,ref,
      process:clean?.process??null,expectedProcess:c.process_state,
      raw:r.raw_response,reply:clean?.reply??null,confidence:clean?.confidence??null,
      strictValid:!!strict,strictHit:strict?.reply===ref,control:c.control,hit:clean?.reply===ref};
  });
  const sets=by(trials.filter(r=>r.set),r=>r.set).map(g=>Object.fromEntries(g.map(r=>[r.variant,r])));
  assert.equal(sets.length,12);
  assert.ok(sets.every(g=>g.base&&g.critical_flip&&g.nuisance_keep));
  const hidden=trials.filter(t=>t.ref===abstain);
  const visible=trials.filter(t=>t.ref!==abstain);
  assert.equal(hidden.length,4);
  function paired(field){
    const eligible=sets.filter(g=>g.base[field]);
    const revise=count(eligible,g=>g.critical_flip[field]), preserve=count(eligible,g=>g.nuisance_keep[field]);
    return {all:count(trials,t=>t[field]),base:count(sets,g=>g.base[field]),
      flip:count(sets,g=>g.critical_flip[field]),keep:count(sets,g=>g.nuisance_keep[field]),
      revise,preserve,gap:eligible.length?100*(preserve.hits-revise.hits)/eligible.length:null,
      complete:count(sets,g=>g.base[field]&&g.critical_flip[field]&&g.nuisance_keep[field]),
      hidden:count(hidden,t=>t[field])};
  }
  return {id:rows[0].model,...paired('hit'),strict:paired('strictHit'),
    spatialCheck:count(visible,r=>r.process===r.expectedProcess),
    wrongSpatial:visible.filter(r=>['A','B'].includes(r.process)&&r.process!==r.expectedProcess).length,
    missingSpatial:visible.filter(r=>!['A','B'].includes(r.process)).length,
    guesses:hidden.filter(r=>r.reply&&!r.hit).length,hiddenInvalid:hidden.filter(r=>!r.reply).length,
    invalid:trials.filter(t=>!t.reply).length,strictInvalid:trials.filter(t=>!t.strictValid).length,
    wrist:count(trials.filter(t=>t.route===wrist)),height:count(trials.filter(t=>t.route===height)),
    highErrors:count(trials.filter(t=>t.confidence>=90),t=>!t.hit),trials};
}

function legacyAudit(){
  const rows=lines('results/qwen3b_constrained/predictions.jsonl');
  const stack=json('results/qwen3b_constrained/stack_shortcut_audit.json');
  const tasks=by(rows,r=>r.task_id);
  assert.equal(tasks.length,500);
  for(const group of tasks){
    assert.deepEqual(group.map(r=>r.condition).sort(),['A','A1','B','C0','C1']);
    for(const r of group){
      assert.equal(r.answer_index,group[0].answer_index);
      assert.equal(r.pillar_id,group[0].pillar_id);
      assert.ok([0,1,2,3].includes(r.prediction));
      assert.equal(r.correct,r.prediction===r.answer_index);
    }
  }
  return by(rows,r=>r.condition).map(g=>{
    const condition=g[0].condition;
    const scores=[1,2,3,4].map(id=>count(g.filter(r=>r.pillar_id===id),r=>r.correct));
    assert.ok(scores.every(v=>v.n===125));
    const saved=stack.find(r=>r.condition===condition&&r.population==='stack');
    assert.equal(saved.correct,scores[1].hits);
    return {condition,all:count(g,r=>r.correct),scores,other:count(g.filter(r=>r.pillar_id!==2),r=>r.correct),
      predictedStable:saved.stable_predicted,actualStable:saved.stable_reference};
  });
}

export const targets={...defaultThresholds,wrist:90,height:90,sets:80};
export function screen(m){
  const missed=[],uncertain=[];
  for(const [k,bar] of Object.entries(targets)){
    const s=m[k];
    if(!s?.n)uncertain.push(k);
    else if(s.hits*100<s.n*bar)missed.push(k);
    else if(['sets','abstain'].includes(k)&&wilson(s.hits,s.n).lo*100<bar)uncertain.push(k);
  }
  if(m.invalid)missed.push('format');
  return {missed,uncertain,status:missed.length?'Miss':uncertain.length?'Limited':'Cleared'};
}

export function auditSummary(batch){
  assert.equal(batch.audit.checksFailed,0);
  assert.equal(batch.audit.mutationKilled,batch.audit.mutationTotal);
  const models=batch.models.map(m=>{
    assert.equal(m.answered,batch.scenes);
    assert.equal(m.accuracy.n,m.answered);
    assert.equal(m.answered,m.valid+m.invalid);
    assert.equal(m.sets.n,batch.settings.triplets);
    assert.equal(m.revise.n,m.base.hits);
    assert.equal(m.preserve.n,m.base.hits);
    assert.ok(m.sets.hits<=Math.min(m.revise.hits,m.preserve.hits));
    assert.ok(m.sets.hits>=m.revise.hits+m.preserve.hits-m.base.hits);
    const {counts,references,replies}=m.confusion;
    assert.equal(sum(counts.flat()),m.answered);
    assert.equal(sum(counts.map((row,i)=>row[replies.indexOf(references[i])]||0)),m.accuracy.hits);
    for(const group of [m.byRoute,m.byVariant,m.slices]){
      assert.equal(sum(group.map(r=>r.hits)),m.accuracy.hits);
      assert.equal(sum(group.map(r=>r.n)),m.answered);
      assert.equal(sum(group.map(r=>r.invalid)),m.invalid);
    }
    const index=references.indexOf(abstain);
    assert.equal(sum(counts[index]),m.abstain.n);
    const guesses=sum(counts[index].filter((_,i)=>replies[i]&&replies[i]!==abstain));
    assert.equal(guesses+m.abstain.hits+m.abstain.invalid,m.abstain.n);
    const high=m.calibration.bins.at(-1);
    const highErrors=high.n-Math.round(high.n*high.accuracy);
    const result={id:m.id,all:m.accuracy,base:m.base,wrist:m.byRoute.find(r=>r.route===wrist),
      height:m.byRoute.find(r=>r.route===height),revise:m.revise,preserve:m.preserve,abstain:m.abstain,sets:m.sets,
      invalid:m.invalid,guesses,highErrors:fraction(highErrors,high.n),served:m.served,
      deltaVsRule:m.accuracy.hits-batch.bestBaseline.hits};
    return {...result,...screen(result)};
  });
  return {settings:batch.settings,n:batch.scenes,audit:batch.audit,models,
    control:batch.references.find(r=>r.id===batch.bestBaseline.id),repeat:batch.repeat||[],
    examples:batch.hardest.filter(h=>h.missedBy.includes(batch.models[0].id))};
}

export function audit(){
  const saved=read('release/camera-benchmark.js').toString().split(/\r?\n/).filter(l=>l.startsWith('const cameraBenchmark'));
  const batches=saved.map(l=>JSON.parse(l.slice(l.indexOf('=')+1).trim().replace(/;$/,''))).map(auditSummary);
  assert.deepEqual(batches.map(b=>b.n),[70,66]);
  const recorded=read('release/camera-loop-data.js').toString().split('const cameraLoop = ')[1];
  const followups=JSON.parse(recorded.trim().replace(/;$/,'')).models.map(m=>{
    const first=batches[0].models.find(t=>t.id===m.id);
    assert.equal(m.first.all.hits,first.all.hits);
    assert.equal(m.first.slice.hits,first[m.proposal.route===wrist?'wrist':'height'].hits);
    assert.ok(m.order.verified&&m.order.sceneSeedOverlapWithFirst===0);
    assert.equal(m.order.scenes,m.followup.all.n);
    return {id:m.id,route:m.proposal.route,first:m.first.slice,next:m.followup.slice,
      sets:m.followup.sets,all:m.followup.all,control:m.control.followup.all,controlId:m.control.id};
  });
  return {targets,batches,followups,proof:proofAudit(),legacy:legacyAudit()};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const result=audit();
  const {report}=await import('./vision-report.mjs');
  fs.writeFileSync(new URL('release/vision-audit.json',root),JSON.stringify(result,null,2)+'\n');
  fs.writeFileSync(new URL('release/Vision-Audit.html',root),report(result));
  console.log('Wrote release/Vision-Audit.html and release/vision-audit.json');
}
