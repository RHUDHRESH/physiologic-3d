import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {preset,path} from './engine.mjs';
import {simulate} from './motion.mjs';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const data=name=>JSON.parse(fs.readFileSync('evidence/'+name+'.json'));
const a=data('audit'), b=data('production'), c=data('perception');
const image=(file)=>'<img class="views" alt="Two calibrated views of orange and teal spheres" src="data:image/png;base64,'+fs.readFileSync('evidence/'+file).toString('base64')+'">';
const bar=(name,n,d,color='')=>`<div class="bar"><span>${name}</span><div><i style="width:${100*n/d}%;background:${color}"></i></div><b>${n} / ${d}</b></div>`;
const slide=(eyebrow,title,content)=>`<section hidden><small>${eyebrow}</small><h1>${title}</h1>${content}</section>`;
const slides=[];
for(const [i,s] of a.scenes.entries()){
 const title=['Which sphere is higher?','What changed?','What if we move only the light?'][i];
 const eyebrow='0'+(i+1)+'  /  '+['Original scene','Physical intervention','Original geometry · new lighting'][i];
 const answer=s.truth==='A'?'Orange':'Teal';
 slides.push(slide(eyebrow,title,image(s.file)+'<div class="result">'+answer+' by '+Math.abs(s.mm)+' mm <span>Sonnet 4.6 · '+s.score.join('/')+' correct</span></div>'));
}
const v=a.variants,q=a.qwen,m=a.motion;
slides.push(slide('Original submission  /  Visual Task Factory','A test for what should change.',`<p>Generate three versions of one question. Recalculate the reference answer from the camera data. Grade the model against that independent measurement.</p><div class="flow"><div><b>01</b>Simulate</div><div><b>02</b>Measure</div><div><b>03</b>Verify</div><div><b>04</b>Evaluate</div></div><p>${a.checks.toLocaleString('en-US')} checks passed across 40 cases. The verifier caught ${a.mutations.join('/')} planted mistakes.</p><a class="jump" href="evidence.html" target="_blank">Open the interactive grader ↗</a>`));
slides.push(slide('Original submission  /  Claude Sonnet 4.6','The physical edit cost 15 correct answers.',
 bar('Original',...v.base)+bar('Physical edit',...v.critical_flip,'#d36e30')+bar('Lighting only',...v.nuisance_keep)+bar('Hidden marker',...v.unanswerable_occluded)+
 '<p>All 40 scenes × 4 option orders. Camera 124/160, blueprint 116/160, text only 72/160. Repeated orders are correlated. The opening example was chosen to illustrate this failure.</p>'));
slides.push(slide('Separate 500-scene study  /  Qwen2.5-VL-3B','87 of 90 gains came from stacking.',
 bar('Before tuning',...q.overall.C0)+bar('After tuning',...q.overall.C1)+
 '<p>The archived semantic audit reports the majority label on all 125 stack cases. On the other 375, it improved from 109 to 112 correct.</p><strong>The aggregate score rose 18 percentage points. Broader physical understanding remains unproven.</strong>'));
const counts=b.baseline;
slides.push(slide('Offline extension  /  Order quality','What if the model always says yes?',
 bar('Standard',counts.standard.counts.yes,counts.standard.accepted,'#d36e30')+bar('Targeted',counts.targeted.counts.yes,counts.targeted.accepted)+
 '<p>Same warehouse, seed 42. We deliberately alternate reachable and blocked examples near a one-cell change. The test became harder for a constant guess.</p><strong>'+counts.counterfactual.accepted.toLocaleString('en-US')+' matched pairs independently checked.</strong> <a class="jump" href="evaluation.html" target="_blank">Try a model file ↗</a>'));
slides.push(slide('Offline extension  /  Active perception','Which camera should we ask for?',
 c.summary.map((r,i)=>bar(['Initial view','Fixed extra view','Random choice','Geometry rule'][i],r.correct,r.cases,i===3?'#087563':'#617882')).join('')+
 '<p>192 layouts × 3 possible tag states. One extra view on ambiguous cases. A geometric selector with perfect visible-tag detection resolved more cases. It still abstained on 202.</p><a class="jump" target="_blank" href="perception.html">Request a viewpoint ↗</a>'));
const w=preset('assembly'), route=path(w);
const runs=[];
for(const [policy,speed] of [['planned',2],['planned',12],['turn-aware',12]]){
 const r=await simulate(w,{policy,speed});
 if(!r.replayAgrees)throw Error('Unverified motion');
 runs.push({policy,speed,seconds:r.seconds,status:r.status,trace:r.trace.filter((_,i)=>i%4===0||i===r.trace.length-1)});
}
const map=`<svg viewBox="0 0 ${w.width} ${w.height}" aria-label="Assembly floor recorded trajectory"><rect width="100%" height="100%" fill="#e2eae5"/>${w.walls.map(([x,y])=>`<rect width=".96" height=".96" x="${x+.02}" y="${y+.02}" fill="#263f48"/>`).join('')}<polyline points="${route.map(([x,y])=>[x+.5,y+.5].join(',')).join(' ')}" fill="none" stroke="#087563" stroke-width=".08" stroke-dasharray=".18 .12"/><circle cx="${w.goal[0]+.5}" cy="${w.goal[1]+.5}" r=".34" fill="#087563"/><rect id="cart" rx=".1" width=".9" height=".9" x="1.05" y="1.05" fill="#d36e30"/></svg>`;
slides.push(slide('Offline extension  /  Recorded MuJoCo replay','A valid route can still end in a collision.',
 '<div class="split">'+map+'<div>'+runs.map((r,i)=>'<button class="run" data-run="'+i+'">'+r.policy+' · '+r.speed+' cells/s</button>').join('')+'<p id="verdict">Select a controller to replay its measured trajectory.</p><a class="jump" href="index.html" target="_blank">Edit the live world ↗</a></div></div>'));
slides.push(slide('Offline extension  /  96 reachable variants','Brake before the turn.',
 [m.slow,m.fast,m.turn].map((r,i)=>bar(['Planned · 2','Planned · 12','Turn-aware · 12'][i],r.success,r.runs,i===1?'#d36e30':'#087563')).join('')+
 `<p>Both successful policies finished 96/96. Mean simulated time fell from ${m.slow.meanSuccessSeconds} to ${m.turn.meanSuccessSeconds} seconds, a ${m.reduction.toFixed(1)}% reduction.</p><strong>${m.agreements}/${m.runs} trajectory checks agreed. Four related layout families, simplified planar dynamics.</strong>`));
slides.push(slide('Customer delivery  /  Offline extension','One order, two separate deliveries.',
 `<p>${b.images.toLocaleString('en-US')} verified plans × 7 question families = ${b.questions.toLocaleString('en-US')} questions.</p><div class="flow"><div><b>Customer</b>Images<br>Questions<br>Opaque IDs</div><div><b>Private audit</b>Answers<br>Worlds and seeds<br>Verification</div></div><p>Innodata could turn a customer’s failure condition into a repeatable evaluation order, then manufacture the next test around observed errors.</p>`));
slides.push(slide('PhysioLogic-3D  /  VoltVisionaries','Move the sphere. Move the light.',image('base.png')+'<p>One edit should change the answer. The other should preserve it. We manufacture the evidence that tells them apart.</p>'));
const html=fs.readFileSync('stage-template.txt','utf8').replace('<!--pages-->',slides.join('\n')).replace('/*replays*/',JSON.stringify(runs));
fs.writeFileSync('Stage.html',html);
console.log(slides.length,'slides',html.length,'characters');
