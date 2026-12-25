import {rotated,labels,checkScene} from './scoring.mjs';
const $=id=>document.getElementById(id);
const [a,p,stats,scale]=await Promise.all(['audit','production','statistics','scale'].map(f=>fetch('./evidence/'+f+'.json').then(r=>r.json())));
let scene, corrupt=false;
function refresh(){
 const order=Number($('order').value);
 const test=checkScene(scene,order,0,corrupt);
 $('grade').textContent=test.valid?'Choose one answer.':'Scoring paused. Both camera measurements disagree with the altered key.';
 $('change').textContent=corrupt?'Restore answer key':'Corrupt answer key';
 $('change').setAttribute('aria-pressed',String(corrupt));
 $('check').textContent=test.valid?'Key verified':'Key rejected';
 $('choices').replaceChildren(...rotated(order).map((v,i)=>{
  const b=document.createElement('button');
  b.textContent='ABCD'[i]+' · '+labels[v];b.disabled=!test.valid;
  b.onclick=()=>{const r=checkScene(scene,order,i,corrupt);$('grade').textContent=(r.correct?'Correct. ':'Incorrect. ')+labels[r.key]+' is higher by '+Math.abs(scene.mm)+' mm.'};
  return b;
 }));
}
function select(i){
 scene=a.scenes[i];corrupt=false;
 $('views').src='./evidence/'+scene.file;
 $('height').hidden=true;$('reveal').textContent='Reveal measurements';
 $('height').textContent=labels[scene.truth]+' is higher by '+Math.abs(scene.mm)+' mm. Camera reconstructions (orange minus teal) '+scene.optical.join(' mm and ')+' mm. Recorded Sonnet 4.6 score '+scene.score.join('/')+'.';
 [...$('scenes').children].forEach((b,j)=>b.setAttribute('aria-pressed',i===j));refresh();
}
for(const [i,title] of ['Original','Lower orange','Relight original'].entries()){
 const b=document.createElement('button');b.textContent=title;b.onclick=()=>select(i);$('scenes').append(b);
}
$('reveal').onclick=()=>{$('height').hidden=!$('height').hidden;$('reveal').textContent=$('height').hidden?'Reveal measurements':'Hide measurements'};
$('change').onclick=()=>{corrupt=!corrupt;refresh()};$('order').onchange=refresh;select(0);
function bar(id,label,[n,total],warn=false){
 const row=document.createElement('div');row.className='bar'+(warn?' warn':'');
 row.innerHTML='<span></span><span class="railbar"><i></i></span><b></b>';
 row.firstChild.textContent=label;row.lastChild.textContent=n+' / '+total;
 row.querySelector('i').style.width=n*100/total+'%';$(id).append(row);
}
for(const [k,title] of Object.entries({base:'Original',critical_flip:'Physical edit',nuisance_keep:'Lighting only',unanswerable_occluded:'Occluded'}))bar('variants',title,a.variants[k],k==='critical_flip');
for(const [k,title] of Object.entries({visual:'Camera',blueprint:'Blueprint',blind:'Text only'}))bar('conditions',title,a.conditions[k],k==='blind');
const pct=([n,d])=>n*100/d;
$('gain').textContent='Camera accuracy was '+pct(a.conditions.visual)+'% versus '+pct(a.conditions.blind)+'% with text alone. Each input has 160 responses across 40 correlated scenes.';
for(const [k,t] of [['overall','All'],['stack','Stack'],['other','Other']])for(const v of ['C0','C1'])bar('qwen',t+(v==='C0'?' · base':' · tuned'),a.qwen[k][v],v==='C0');
$('shortcut').textContent=a.qwen.share.toFixed(1)+'% of the net gain comes from stacking. The archived semantic audit reports the majority label on all 125 stack cases. On the other 375 tasks it gained just three correct answers.';
for(const k of ['standard','targeted']){const r=p.baseline[k];bar('bias',k==='standard'?'Standard':'Targeted',[r.counts.yes||0,r.accepted],k==='standard')}
$('lot').textContent='Always answering yes on reachability. The targeted sampler alternates sides of a one-cell change by design. This changes the test distribution. It does not train the model.';
for(const [name,label] of Object.entries({originalMinusPhysical:'Original − physical',originalMinusLighting:'Original − lighting',cameraMinusBlind:'Camera − blind'})){
 const c=stats.comparisons[name],row=document.createElement('div');row.className='row';
 row.innerHTML='<span></span><b class="score"></b>';row.firstChild.textContent=label;
 row.lastChild.textContent=c.differencePp.toFixed(2)+' pp ['+c.interval95pp.map(v=>v.toFixed(2)).join(', ')+']';$('intervals').append(row);
}
const notice=document.createElement('p');notice.className='callout';notice.textContent='95% cluster bootstrap intervals, in percentage points. Both edit intervals include zero. Treat the observed physical drop as a result for these scenes.';$('intervals').append(notice);
const {measurement:t,result:g}=scale;
$('throughput').textContent=g.acceptedPlans.toLocaleString('en-US')+' unique plans and '+g.verifiedQuestions.toLocaleString('en-US')+' verified questions in '+(t.elapsedMs/1000).toFixed(3)+' s on '+t.host.cpu+'. Includes SVG generation and deduplication. Excludes motion, model calls and ZIP creation.';
$('rate').oninput=()=>{const rate=$('rate').valueAsNumber;$('cost').textContent=Number.isFinite(rate)&&rate>=0?'Assumed cost per 1,000 accepted questions = '+(rate*t.elapsedMs/3600000*1000/g.verifiedQuestions).toPrecision(4)+' in your currency.':'Enter a nonnegative hourly rate.'};
const m=a.motion;
for(const [r,title] of [[m.slow,'Planned · 2'],[m.fast,'Planned · 12'],[m.turn,'Turn-aware · 12']])bar('motion',title,[r.success,r.runs],r===m.fast);
$('runtime').textContent='Commanded speeds in cells/s. Mean simulated completion time fell from '+m.slow.meanSuccessSeconds+' s to '+m.turn.meanSuccessSeconds+' s ('+m.reduction.toFixed(1)+'%) comparing planned at 2 with turn-aware at 12. Both finished every selected route.';
$('agreement').textContent=m.agreements+' of '+m.runs+' MuJoCo verdicts agreed with swept geometry on the same trajectories. This checks the recorded path, not a second physics engine.';
for(const f of ['audit.json','sonnet.jsonl','sonnet-key.json','qwen.jsonl','qwen-stack.json','production.json','motion.json','perception.json','statistics.json','scale.json']){
 const l=document.createElement('a');l.href='./evidence/'+f;l.download=f;l.textContent=f;$('files').append(l);
}
