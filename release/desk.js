const {families,preset,tasks,validate}=modules.engine,{plan,saveBlob,audit}=modules.delivery;
const {inspectQuality,patchOrder}=modules.quality,{validateOrder,manufacture}=modules['desk-core'];
const {parsePredictions,assess}=modules.scoring;
const $=id=>document.getElementById(id),all=s=>[...document.querySelectorAll(s)],set=(id,value)=>$(id).textContent=value;
const el=(tag,text,cls='')=>{const item=document.createElement(tag);item.className=cls;item.textContent=text;return item};
const num=x=>x.toLocaleString('en-US'),duration=ms=>ms>=1000?(ms/1000).toFixed(2)+' s':Math.max(.1,ms).toFixed(1)+' ms';
const zip=(name,bytes)=>saveBlob(name+'.zip',bytes,'application/zip');
const encoded=(name,value)=>saveBlob(name+'.json',JSON.stringify(value,null,2),'application/json');
const modes={standard:'Standard',multi:'Multi-task',counterfactual:'Counterfactual',targeted:'Targeted',variation:'Variation'};
const formats={jsonl:'JSONL + SVG',csv:'CSV + SVG',json:'JSON + SVG',hf:'ImageFolder + PNG',png:'JSONL + PNG'};
const use={
 evaluate:'Render each plan, show the question without its key, then collect one prediction per ID. Use Model test to compare scores against the acceptance target.',
 stress:'Test the same model on your ordinary set and these probes. Report both. For pairs require both answers to be correct and keep each pair together.',
 train:'Join the private answers to the customer records by ID inside your training environment. Split by source layout and keep related variants together. Reserve fresh layouts for evaluation.',
 review:'Show the blind assets to reviewers independently. Collect answers before opening the private key. Investigate disagreements before accepting them as training labels.'
};
const items=['family','purpose','brief','preset','mode','count','batch','seed','minYield','maxMajority','format','target','cost'];
const numeric=['count','batch','minYield','maxMajority','target','cost'];
const templates=[
 ['warehouse','route','standard','evaluate','Can a delivery cart reach the loading bay after an aisle changes? Catch blocked routes before deployment.',70],
 ['inspection','visibility','counterfactual','stress','Find a single obstruction that changes whether a camera sees the target.',60],
 ['assembly','route','variation','train','Build a varied training set for planning, sizing, packing and inspection. Keep related layouts together.',85]
];
let source=preset(),active=null,history=[],position=0,phase=0,tab='sample',busy=false,cancelled=false,worker=null,shown=[],scoreContext=null,latestPreview=null;
for(const [k,v] of Object.entries(families))$('family').add(new Option(v,k));
$('format').add(new Option(formats.png,'png'));
const multi=mode=>['variation','multi'].includes(mode);
const unit=m=>m==='counterfactual'?'pairs':'plans';
const qty=s=>s.count*(multi(s.mode)?7:s.mode==='counterfactual'?2:1);
let turn=0,overlay=true;
function renderScene(){
 const w=latestPreview||source;
 const route=overlay?modules.engine.path(w):[];
 $('machine').innerHTML=modules.scene.scene(w,turn,route);
 set('routeText',!overlay?'Route':route.length?'Route':'No route');
 $('routeView').setAttribute('aria-pressed',String(overlay));
 $('routeView').title=overlay?'Hide planned route':'Show planned route';
}
function projection(flat){
 $('machine').hidden=flat;$('plan').hidden=!flat;
 $('flatView').classList.toggle('selected',flat);$('isoView').classList.toggle('selected',!flat);
 $('routeView').hidden=$('rotate').hidden=flat;
 $('flatView').setAttribute('aria-pressed',String(flat));$('isoView').setAttribute('aria-pressed',String(!flat));
 document.querySelector('.scene').classList.toggle('flat',flat)
}
$('rotate').onclick=()=>{turn=(turn+1)%4;renderScene()};
$('routeView').onclick=()=>{overlay=!overlay;renderScene()};
$('isoView').onclick=()=>projection(false);$('flatView').onclick=()=>projection(true);
$('handoff').onclick=()=>{
 const data=shown.map(({w,t,pair})=>JSON.stringify({id:t.id,question:t.question,answer:t.answer,family:t.family,verified:t.verified,robot:w.robot,cell:w.cell,obstacles:w.walls.length,width:w.width,height:w.height,pair:pair||'',world:JSON.stringify(w)})).join('\n');
 saveBlob('PRIVATE-annotation.jsonl',data+'\n','application/x-ndjson')
};
const pause=()=>new Promise(r=>setTimeout(r,16));
function read(){
 const s={};for(const k of items)s[k]=numeric.includes(k)?$(k).valueAsNumber:$(k).value;
 if(!$('cost').value)s.cost=null;
 s.seed=s.seed.trim();s.world={...source,robot:$('robot').valueAsNumber};
 if(multi(s.mode))s.family='route';
 if(s.preset==='custom'&&!source.customReady)throw Error('Upload a saved world from Studio.');
 delete s.world.customReady;
 validateOrder(s);return s
}
function fill(s){
 validateOrder(s);
 source={...s.world,customReady:s.preset==='custom'};for(const k of items)$(k).value=s[k]??'';
 $('robot').value=s.world.robot;$('worldFile').hidden=true;$('worldFile').value='';
 previewBrief()
}
function previewBrief(){
 const parsed=modules.brief.interpretBrief($('brief').value);
 const holder=$('parsed');holder.replaceChildren();
 if(parsed.matched.length)holder.append(el('div',parsed.matched.join(' / ')));
 parsed.warnings.forEach(w=>holder.append(el('p',w)));
 $('applyBrief').disabled=!parsed.matched.length;
 return parsed
}
$('brief').oninput=previewBrief;
$('exampleBrief').onclick=()=>{
 $('brief').value='50 paired inspection visibility problems for model evaluation, seed 42, batch size 25, PNG';
 previewBrief();dirty()
};
$('applyBrief').onclick=()=>{
 const {patch,robot}=previewBrief();
 try{
  const s=read(),order={...s,...patch};
  if(patch.preset&&patch.preset!==s.preset)order.world=preset(patch.preset);
  overlay=['route','distance'].includes(order.family);
  if(robot!==undefined)order.world={...order.world,robot};
  if(multi(order.mode)&&patch.family&&!patch.mode)order.mode='standard';
  fill(order);dirty();
  $('parsed').append(el('strong','Settings applied. '+num(qty(order))+' questions requested.'));
 }catch(e){$('parsed').append(el('p','Settings unchanged. '+e.message))}
};
const directory=document.querySelector('.directory');
document.addEventListener('click',e=>{if(!directory.contains(e.target))directory.open=false;if(!e.target.closest('.downloads summary'))document.querySelector('.downloads').open=false});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){directory.open=false;document.querySelector('.downloads').open=false;setExpanded(false)}});
function status(value,cls=''){$('badge').className=cls;set('badge',value)}
function inform(text){set('notice',text);$('notice').hidden=!text}
function err(e){inform(e.message||String(e))}
function busyUI(value,canStop=false){
 busy=value;document.body.classList.toggle('busy',value);$('editGrid').disabled=value;
 $('fields').disabled=value;$('start').disabled=$('quickRun').disabled=value;$('quickStop').hidden=$('stop').hidden=!value||!canStop;
 for(const id of ['reset','versions','load','save'])$(id).disabled=value;
 all('[data-quick],#panel button').forEach(b=>b.disabled=value)
}
function choose(i){
 const [presetName,family,mode,purpose,brief,maxMajority]=templates[i];
 turn=0;overlay=i===0;projection(false);
 for(const d of all('#fields details'))d.open=false;
 fill({world:preset(presetName),preset:presetName,family,mode,purpose,brief,maxMajority,count:100,batch:100,seed:'42',minYield:100,format:'jsonl',target:85,cost:null});
 dirty();const b=all('[data-quick]')[i];b.classList.add('selected');b.setAttribute('aria-pressed','true')
}
function formInfo(){
 const mode=$('mode').value,count=+$('count').value,batch=+$('batch').value;
 $('family').disabled=multi(mode);$('familyLabel').hidden=multi(mode);$('multiHelp').hidden=!multi(mode);
 document.body.classList.toggle('results',!!active);set('unit',mode==='counterfactual'?'Pairs':'Plans');
 set('estimate',num(qty({mode,count}))+(qty({mode,count})===1?' question':' questions'));set('formatLabel',formats[$('format').value]);
 set('dimensions',source.width+' × '+source.height+' · '+source.cell+' m / cell');
 set('scope',(batch>0?num(Math.ceil(count/batch))+(count<=batch?' batch. ':' batches. '):'')+(multi(mode)?'All seven families. ':'')+(mode==='variation'?'Resample footprint, anchors, pallet and scale.':mode==='counterfactual'?'Each pair differs by one wall.':mode==='targeted'?'Look for cases near a one-wall answer change.':'Vary walls while preserving the footprint and anchors.'));
 $('replaceWorld').hidden=$('preset').value!=='custom'||!source.customReady;
 $('versions').hidden=history.length===0;$('jump').hidden=$('handoff').hidden=!active;
}
function dirty(){
 if(busy)return;
 active=null;scoreContext=null;position=0;phase=0;shown=[];latestPreview=null;
 all('[data-quick]').forEach(b=>{b.classList.remove('selected');b.setAttribute('aria-pressed','false')});
 $('versions').value='';inform('');status('Draft');formInfo();switchTab('sample');
 $('fill').style.width='0';set('batchStatus','Awaiting order');set('start','Generate dataset →');set('quickRun','Generate dataset');
 set('title',($('preset').value==='custom'?'Custom layout':$('preset').selectedOptions[0].textContent)+' · '+(multi($('mode').value)?'Seven families':families[$('family').value]));
 set('category',$('purpose').selectedOptions[0].textContent);
 updateMetrics();$('answer').hidden=true;
 try{
  const s=read();latestPreview=s.world;
  const sampleTasks=tasks(s.world).filter(t=>multi(s.mode)||t.family===s.family);
  shown=sampleTasks.map(t=>({t,w:s.world}));showSample();station(0);
 }catch(e){$('plan').replaceChildren();set('instruction','');set('prompt','Check order settings.');set('kind','Preview unavailable');set('assetinfo','');set('position','—');$('machine').innerHTML=modules.scene.scene(source);err(e)}
 for(const id of ['back','next','reveal','download','saveWorld'])$(id).disabled=!shown.length||(['back','next'].includes(id)&&shown.length<2);
}
function updateMetrics(n=0,rejected=0,ms=0,verified=0){
 const rate=ms>0?Math.round(n*1000/ms):0;
 const fields=[['Questions',num(n),active?num(active.quality.uniqueLayouts)+' distinct plans':'Current run'],['Verified',num(verified),active?'Recomputed labels':'After final check'],['Rejected',num(rejected),'Candidate attempts'],['Throughput',ms?num(rate)+'/s':'—',ms?duration(ms)+' elapsed':'Questions per second']];
 const preview=[['Order volume',num(qty({mode:$('mode').value,count:+$('count').value})),'Questions requested'],['Batch size',$('batch').value,unit($('mode').value)+' per batch'],['Minimum yield',$('minYield').value+'%','Order fulfillment'],['Top answer limit',$('maxMajority').value+'%','Per question family']];
 $('stats').replaceChildren(...(!active&&!ms?preview:fields).map(([a,b,c])=>{const d=el('div','');d.append(el('small',a),el('b',b),el('small',c));return d}))
}
function station(i){
 phase=i;const pass=active?.quality.eligible;
 renderScene();
 all('[data-phase]').forEach((b,j)=>{b.classList.toggle('active',i===j);b.classList.toggle('done',!!active&&(j<2||pass&&j===2||j===3&&active.shipped))});
 const m=$('mode').value;
 set('lineInfo',[
 'The 3D preview shows your layout. Choose Model input to inspect the flat evaluation plan without a route.',
 'Generate · '+modes[m]+' sampling uses the seed to vary layouts. Repeated layouts are discarded across batches.',
 active?pass?'Verified · The order passed every acceptance check. Review the assets and choose Export.':'Quality hold · '+active.quality.checks.filter(c=>!c.pass).map(c=>c.detail).join(' '):
 'Verify · Recompute each answer from raw obstacles. Check coverage, uniqueness, yield and answer balance.',
 active?.shipped?'Package · Customer ZIP prepared. Keep the private audit separate.':pass?'Package · Ready to export '+formats[active.spec.format]+'. The audit remains separate.':'Package · Delivery unlocks when the order passes its checks. Private audit files remain separate.'
 ][i]);
}
function switchTab(name){
 tab=name;
 all('[data-tab]').forEach(b=>{b.classList.toggle('selected',b.dataset.tab===name);b.setAttribute('aria-pressed',String(b.dataset.tab===name));$(b.dataset.tab).hidden=b.dataset.tab!==name;b.disabled=!active&&b.dataset.tab!=='sample'});
}
$('jump').onclick=()=>{if(active){switchTab(active.quality.eligible?'delivery':'quality');document.querySelector('.tabs').scrollIntoView?.({block:'start'})}};
$('defect').onclick=()=>{
 const copy=structuredClone(active.run);
 copy.rows[0].tasks[0].answer='deliberately-wrong';
 const result=inspectQuality(copy,active.spec);
 set('caught',result.verified===result.total-1&&!result.eligible?'Rejected the changed key. '+result.verified+' of '+result.total+' answers still agree. The original run is unchanged.':'Unexpected result. Review the verifier before delivery.');
};
function showSample(){
 const v=shown[position];if(!v)return;
 $('plan').innerHTML=plan(v.w);
 document.querySelector('.step').hidden=shown.length<=1;
 set('position',(position+1)+' / '+num(shown.length));
 set('dimensions',v.w.width+' × '+v.w.height+' grid · '+v.w.cell+' m/cell');
 set('kind',multi($('mode').value)?families[v.t.family]:'Sample question');
 const boundary=v.t.question.indexOf('?')+1;
 set('prompt',boundary?v.t.question.slice(0,boundary):v.t.question);
 set('instruction',boundary?v.t.question.slice(boundary).trim():'');
 set('assetinfo',active?'Task '+v.t.id+(v.pair?' · Member of a matched pair':''):'');
 $('answer').hidden=true;set('reveal','Show answer');$('reveal').setAttribute('aria-expanded','false');set('answer','Reference · '+v.t.answer+'   /   '+(v.t.verified?'Checks agree':'Check failed'));
 $('back').disabled=$('next').disabled=shown.length<=1;
}
function progress(p){
 const n=p.rows*(multi($('mode').value)?7:1);
 $('fill').style.width=p.index/p.batches*100+'%';set('batchStatus','Batch '+p.index+' / '+p.batches);
 updateMetrics(n,p.rejected,p.elapsed);if(p.last){latestPreview=p.last.world;shown=p.last.tasks.map(t=>({t,w:p.last.world}));position=0;showSample()}
 station(1)
}
async function execute(d){
 if(d.op==='make'&&cancelled)throw Error('Stopped. No incomplete batch was released.');
 if(typeof Worker==='undefined'){
  if(d.op==='make')return manufacture(d.spec,progress,()=>cancelled);
  if(d.op==='patch')return patchOrder(d.run,d.spec);
  return modules.fulfill.fulfillment(d.run,d.spec,d.report,d.op)
 }
 const url=URL.createObjectURL(new Blob([workerCode],{type:'text/javascript'}));
 try{
  return await new Promise((ok,fail)=>{
   worker=new Worker(url);
   worker.onerror=e=>fail(Error(e.message||'Worker unavailable. Open START-FACTORY.cmd.'));
   worker.onmessage=({data})=>{if(data.progress)progress(data.progress);else if(data.error)fail(Error(data.error));else ok(data.result)};
   worker.postMessage(d)
  })
 }finally{worker?.terminate();worker=null;URL.revokeObjectURL(url)}
}
function keep(spec,run,quality,note='',parent=null){
 const v={spec,run,quality,note,parent,number:(history.at(-1)?.number||0)+1,scores:[],shipped:false};
 history.push(v);
 if(history.length>10)history.shift();
 $('versions').replaceChildren(new Option('New draft',''),...history.map(x=>new Option('Run '+x.number+' · '+(x.quality.eligible?'Passed':'On hold'),String(x.number))));
 showVersion(v);
}
function showVersion(v){
 active=v;scoreContext=null;
 const {spec:s,run:r,quality:q}=v;
 fill(s);formInfo();$('versions').value=String(v.number);
 all('[data-quick]').forEach(b=>{b.classList.remove('selected');b.setAttribute('aria-pressed','false')});
 set('title',s.preset.charAt(0).toUpperCase()+s.preset.slice(1)+' · '+(multi(s.mode)?'Seven families':families[s.family]));
 set('category','Run '+v.number+' / '+modes[s.mode]+' / Seed '+s.seed);
 set('start','Generate again →');set('quickRun','Generate again');set('batchStatus',num(q.accepted)+' / '+num(q.requested)+' '+unit(s.mode));
 $('fill').style.width=Math.min(q.yieldPercent,100)+'%';
 status(q.eligible?'Passed':'Quality hold',q.eligible?'ok':'hold');
 inform(v.note);updateMetrics(q.total,r.rejected.length,r.elapsedMs,q.verified);
 shown=r.rows.flatMap(row=>row.tasks.map(t=>({w:row.world,t,pair:row.pairId})));position=0;
 latestPreview=shown[0]?.w||r.world;station(q.eligible?3:2);
 if(shown.length)showSample();else{$('plan').replaceChildren();set('prompt','No accepted examples.');set('instruction','');document.querySelector('.step').hidden=true;set('assetinfo','');set('kind','Empty run');set('position','0 / 0');$('answer').hidden=true}
 for(const id of ['download','saveWorld','reveal','template','import','baseline','private'])$(id).disabled=!shown.length;
 $('back').disabled=$('next').disabled=shown.length<2;
 $('handoff').disabled=!shown.length;
 $('checks').replaceChildren(...q.checks.map(c=>{const d=el('div','','check');d.append(el('b',(c.pass?'✓  ':'!  ')+c.name,c.pass?'pass':'fail'),el('small',c.detail));return d}));
 $('hist').replaceChildren(...q.families.map(f=>{
  const d=el('div',''),top=el('div','','row'),meter=el('div','','meter'),bar=el('div','',f.percent>s.maxMajority?'fail':'');
  top.append(el('span',families[f.family]),el('b',f.guess+' · '+f.percent.toFixed(1)+'%'));
  bar.style.width=f.percent+'%';meter.append(bar);d.append(top,meter);return d
 }));
 const worst=[...q.families].sort((a,b)=>b.percent-a.percent)[0];
 const fix=!q.eligible&&!!worst&&worst.percent>s.maxMajority;
 set('jump',q.eligible?'Open export':'Review checks');
 $('defect').disabled=!q.total;set('caught','');
 const methods={route:'Breadth-first search and reverse A* use different clearance calculations',distance:'Independent shortest-path searches with cell scale applied',sizing:'Binary search against components joined in descending order of clearance',visibility:'Segment clipping against separating-axis tests',capacity:'Fixed-slot enumeration against a count of unavailable slots',groups:'Separate counts of edge-connected wall components',placement:'Summed-area lookup against direct cell inspection'};
 set('mechanism',multi(s.mode)?'Each family has a separate geometric check. All units undergo another audit before packaging.':methods[s.family]+'. Every accepted answer is checked again before packaging.');
 set('diagnosis',q.eligible?'All quality checks passed. Export your dataset or use Model test to score predictions.':fix?
 'A single answer covers '+worst.percent.toFixed(1)+'% of '+families[worst.family]+' questions. Rebalance creates a new run of '+s.count+' layouts for this question type. You can return to the original run.':'Review the rejected attempts, relax an appropriate constraint or increase the space of valid layouts.');
 $('repair').disabled=$('repair').hidden=!fix;
 $('openExport').hidden=!q.eligible;
 $('compare').disabled=$('compare').hidden=!v.parent;set('delta','');
 set('how',use[s.purpose]);set('contract',formats[s.format]+' · '+num(q.total)+' tasks · '+num(r.rows.length)+' plans. '+(s.format==='hf'?'Use the metadata file with a local ImageFolder loader.':'Each task ID links its image, question and private answer.'));
 set('publicInfo',q.eligible?'Includes visual tasks, a prediction template and usage instructions. Customer notes and keys are excluded.':'Held by the acceptance policy. Review the quality checks before release.');
 $('public').disabled=!q.eligible;set('fileStatus','');set('result','');$('failures').hidden=true;
 set('timeInfo','Production and verification took '+duration(r.elapsedMs)+'. Export and model time are excluded.'+(s.cost!==null&&q.total?' Estimated machine cost per 1,000 generated questions at the supplied hourly rate is '+(s.cost*r.elapsedMs/3600000*1000/q.total).toPrecision(4)+'.':''));
 const entries=(r.recipe.batches||[]).map(b=>'Batch '+b.index+' · '+b.accepted+'/'+b.requested+' accepted · '+b.rejected+' rejected attempts · '+duration(b.ms));
 const reasons={};for(const x of r.rejected)reasons[x.reason]=(reasons[x.reason]||0)+1;
 entries.push(...Object.entries(reasons).map(([k,n])=>n+' × '+k));
 if(v.note)entries.push(v.note);
 $('events').replaceChildren(...entries.map(x=>el('div',x,'event')));
 switchTab(q.eligible?'delivery':'quality')
}
async function start(spec,note='',parent=null){
 if(busy)return;
 validateOrder(spec);cancelled=false;fill(spec);dirty();busyUI(true,true);inform('');status('Running');station(0);
 try{
  await pause();station(1);
  const result=await execute({op:'make',spec});
  if(cancelled)throw Error('Stopped. No incomplete batch was released.');
  station(2);await pause();if(cancelled)throw Error('Stopped. No incomplete batch was released.');busyUI(false);keep(spec,result.run,result.quality,note,parent)
 }catch(e){busyUI(false);dirty();err(e)}
}
const setupTabs=all('.setup-tabs [role="tab"]');
function selectSetupTab(tab){
 for(const button of setupTabs){
  const selected=button===tab;
  button.setAttribute('aria-selected',String(selected));
  button.tabIndex=selected?0:-1;
  $(button.getAttribute('aria-controls')).hidden=!selected;
 }
}
setupTabs.forEach((button,i)=>{
 button.onclick=()=>selectSetupTab(button);
 button.onkeydown=e=>{
  const n=setupTabs.length;
  const next={ArrowLeft:(i+n-1)%n,ArrowRight:(i+1)%n,Home:0,End:n-1}[e.key];
  if(next===undefined)return;
  e.preventDefault();
  selectSetupTab(setupTabs[next]);
  setupTabs[next].focus();
 };
});
function expandOrder(open){
 document.querySelector('aside').classList.toggle('editing',open);
 $('toggle').setAttribute('aria-expanded',String(open));set('toggle',open?'Close':'Setup');
}
$('toggle').onclick=()=>expandOrder($('toggle').getAttribute('aria-expanded')==='false');
$('order').addEventListener('invalid',e=>{
 // Keep the first invalid field visible when several panels have errors.
 if(e.target!==$('fields').querySelector('input:invalid,select:invalid,textarea:invalid')){
  e.preventDefault();return
 }
 expandOrder(true);
 selectSetupTab($(e.target.closest('[role="tabpanel"]').getAttribute('aria-labelledby')));
 const detail=e.target.closest('details');if(detail)detail.open=true
},true);
$('order').onsubmit=e=>{e.preventDefault();try{const s=read();setExpanded(false);expandOrder(false);start(s).catch(err)}catch(e){err(e)}};
$('stop').onclick=()=>{cancelled=true;worker?.postMessage({stop:true});status('Stopping')};
$('openExport').onclick=()=>{switchTab('delivery');document.querySelector('.tabs').scrollIntoView?.({block:'start'})};
$('quickStop').onclick=()=>$('stop').click();
$('repair').onclick=async()=>{
 const old=active;busyUI(true);status('Repairing');
 try{
  const result=await execute({op:'patch',run:old.run,spec:old.spec});
  busyUI(false);showVersion(old);
  if(result.run.recipe.mode!=='targeted'||!inspectQuality(result.run,old.spec).eligible){inform(result.reason);return}
  const s={...old.spec,mode:'targeted',family:result.run.recipe.family,batch:old.spec.count};
  const previous=new Set(old.run.rows.map(r=>modules['desk-core'].signature(r.world)));
  const overlap=result.run.rows.filter(r=>previous.has(modules['desk-core'].signature(r.world))).length;
  keep(s,result.run,inspectQuality(result.run,s),result.reason+' '+overlap+' layouts recur. Use fresh holdouts for generalization claims.',old.number);
  switchTab('quality');$('compare').click()
 }catch(e){busyUI(false);showVersion(old);err(e)}
};
$('compare').onclick=()=>{
 const prior=history.find(v=>v.number===active.parent);if(!prior)return set('delta','Earlier version is outside the last ten runs.');
 const prev=prior.quality.families.find(x=>x.family===active.spec.family);
 set('delta','Run '+prior.number+' → '+active.number+' · '+families[active.spec.family]+' majority share '+(prev?prev.percent.toFixed(1)+'%':'—')+' → '+active.quality.families[0].percent.toFixed(1)+'% · '+prior.quality.total+' → '+active.quality.total+' questions')
};
for(const kind of ['public','private'])$(kind).onclick=async()=>{
 if(!active||busy||kind==='public'&&!active.quality.eligible)return;
 const v=active;busyUI(true);set('fileStatus','Rechecking the order and assembling files…');
 try{
  const report={...v.quality,revision:v.number,parent:v.parent,note:v.note,modelScores:v.scores};
  const bytes=await execute({op:kind,run:v.run,spec:v.spec,report});
  const name=(kind==='private'?'PRIVATE-audit':'Customer')+'-run-'+v.number;
  zip(name,bytes);if(kind==='public')v.shipped=true;
  busyUI(false);showVersion(v);switchTab('delivery');set('fileStatus',name+'.zip prepared · '+num(bytes.length)+' bytes')
 }catch(e){busyUI(false);showVersion(v);switchTab('delivery');set('fileStatus',e.message)}
};
$('versions').onchange=()=>{const v=history.find(x=>x.number===+$('versions').value);if(v)showVersion(v);else dirty()};
$('save').onclick=()=>{try{encoded('order-recipe',read())}catch(e){err(e)}};
$('load').onclick=()=>$('specFile').click();
$('specFile').onchange=async e=>{
 try{const file=e.target.files[0];if(!file)return;if(file.size>100000)throw Error('Order file too large.');const s=JSON.parse(await file.text());fill(s);dirty()}catch(e){err(e)}finally{e.target.value=''}
};
$('replaceWorld').onclick=()=>$('worldFile').click();
$('worldFile').onchange=async e=>{
 try{const file=e.target.files[0];if(!file)return;if(file.size>50000)throw Error('World file too large.');const w=JSON.parse(await file.text());const issues=validate(w);if(issues.length)throw Error(issues.join(' '));source={...w,customReady:true};$('robot').value=w.robot;$('worldFile').hidden=true;dirty()}catch(e){err(e)}
};
$('fields').oninput=e=>{
 if(e.target.id==='worldFile')return;
 if(e.target.id==='family')overlay=['route','distance'].includes(e.target.value);
 if(e.target.id==='preset'){
  const val=$('preset').value;$('worldFile').hidden=val!=='custom';
  source=preset(val==='custom'?'warehouse':val);$('worldFile').value='';$('robot').value=source.robot
 }
 if(e.target.id==='purpose'){
  const p=e.target.value;$('mode').value=({stress:'counterfactual',train:'variation',review:'multi',evaluate:'standard'})[p];
  $('format').value=({stress:'png',train:'hf',review:'csv',evaluate:'jsonl'})[p]
 }
 dirty()
};
$('fields').onchange=e=>{if(e.target.tagName==='SELECT')dirty()};
all('[data-quick]').forEach(b=>b.onclick=()=>choose(+b.dataset.quick));
$('reset').onclick=()=>{selectSetupTab($('settingsTab'));choose(0)};
all('[data-tab]').forEach(b=>b.onclick=()=>switchTab(b.dataset.tab));
all('[data-phase]').forEach(b=>b.onclick=()=>{const i=+b.dataset.phase;station(i);if(active)switchTab(['sample','logs','quality','delivery'][i])});
for(const [k,d] of [['back',-1],['next',1]])$(k).onclick=()=>{position=(position+d+shown.length)%shown.length;showSample();latestPreview=shown[position].w;station(phase)};
$('reveal').onclick=()=>{$('answer').hidden=!$('answer').hidden;set('reveal',$('answer').hidden?'Show answer':'Hide answer');$('reveal').setAttribute('aria-expanded',String(!$('answer').hidden))};
$('download').onclick=()=>saveBlob('plan.svg',plan(shown[position].w),'image/svg+xml');
$('saveWorld').onclick=()=>encoded('world',shown[position].w);
$('template').onclick=()=>saveBlob('predictions-template.jsonl',audit(active.run).questions.map(q=>JSON.stringify({id:q.id,prediction:''})).join('\n')+'\n','application/x-ndjson');
function score(predictions,name){
 const keys=audit(active.run).answers;
 const stats=assess(keys,predictions),n=keys.length,correct=stats.reduce((sum,g)=>sum+g.correct,0);
 const percent=100*correct/n,bad=stats.find(g=>g.wrong.length);
 const score={name,correct,total:n,percent,provided:predictions?predictions.size:n,baseline:!predictions,byFamily:stats.map(({wrong,...g})=>g)};
 active.scores.push(score);
 $('result').replaceChildren(...active.scores.map(x=>el('p',x.name+' · '+x.correct+'/'+x.total+' ('+x.percent.toFixed(1)+'%) · '+(x.baseline?'Uses the labels to measure imbalance':(x.total-x.provided)+' missing · '+(x.percent>=active.spec.target?'Met ':'Below ')+active.spec.target+'% target'))));
 for(const g of stats)$('result').append(el('div',families[g.family]+' · '+g.correct+'/'+g.total+' · constant answer “'+g.guess+'” scores '+g.majority+'/'+g.total,'event'));
 $('failures').hidden=!bad;
 if(bad){
  const fail=bad.wrong[0],w=active.run.rows.find(r=>r.id===fail.world).world;
  scoreContext={family:bad.family,world:w};
  $('result').append(el('p','First error in '+families[bad.family]+' · '+fail.id+' · expected '+fail.answer+' · received '+(predictions?predictions.get(fail.id)??'missing':bad.guess)))
 }
}
$('baseline').onclick=()=>score(null,'Constant answer per family');
$('import').onclick=()=>$('preds').click();
$('preds').onchange=async e=>{try{
 const file=e.target.files[0];if(!file)return;if(file.size>8000000)throw Error('Prediction file exceeds 8 MB.');
 const v=active,text=await file.text();if(active!==v)throw Error('Order changed. Select the prediction file again.');
 score(parsePredictions(text,audit(active.run).answers),file.name)
}catch(e){err(e)}finally{e.target.value=''}};
$('failures').onclick=()=>{
 if(!scoreContext||busy)return;
 const {number,spec}=active;const s={...spec,...scoreContext,mode:'targeted',purpose:'stress',preset:'custom',seed:spec.seed.slice(0,52)+'-focus',count:40,batch:40};
 start(s,'Diagnostic follow-up from run '+number+'. Repeated layouts are possible. Evaluate the model again on this order.',number).catch(err)
};
// Keep layout changes separate from the order until the user applies them.
function setExpanded(value){
 document.body.classList.toggle('expanded',value);
 $('enlarge').setAttribute('aria-pressed',String(value));
 $('enlarge').title=value?'Exit expanded view':'Expand preview';
 $('enlarge').setAttribute('aria-label',$('enlarge').title);
}
$('enlarge').onclick=()=>setExpanded(!document.body.classList.contains('expanded'));
let edits=[],brush='wall';
const board=$('editBoard'),editor=$('layoutEditor');
function editHint(){
 set('editMessage',brush==='wall'?'Select a cell to add or remove an obstacle.':'Choose the top-left cell of the '+(brush==='start'?'robot':'goal')+' footprint.');
}
function tool(name){
 brush=name;
 for(const b of all('[data-brush]')){
  b.classList.toggle('selected',name===b.dataset.brush);
  b.setAttribute('aria-pressed',String(name===b.dataset.brush))
 }
 editHint()
}
for(const b of all('[data-brush]'))b.onclick=()=>tool(b.dataset.brush);
function drawGrid(){
 const w=edits.at(-1),{width,height,robot}=w;
 const walls=new Set(w.walls.map(([x,y])=>x+y*width));
 board.style.gridTemplateColumns='repeat('+width+',1fr)';
 board.style.width='min(100%, '+width*46+'px, '+(width/height)*48+'dvh)';
 board.style.minWidth=width*18+'px';
 if(board.childElementCount!==width*height){
  board.replaceChildren();
  for(let i=0;i<width*height;i++){
   const b=el('button','');b.dataset.cell=i;board.append(b)
  }
 }
 Array.from(board.children).forEach((b,i)=>{
  const x=i%width,y=Math.floor(i/width);
  const covers=([a,c])=>x>=a&&x<a+robot&&y>=c&&y<c+robot;
  const k=covers(w.start)?'start':covers(w.goal)?'goal':walls.has(i)?'wall':'empty';
  b.className=k;
  b.textContent=(k==='goal'||k==='start')&&x===w[k][0]&&y===w[k][1]?k[0].toUpperCase():'';
  b.setAttribute('aria-label',k+' column '+(x+1)+' row '+(y+1))
 });
 $('undoEdit').disabled=edits.length===1;
 editHint()
}
board.onclick=e=>{
 const i=Number(e.target.dataset.cell);if(!Number.isInteger(i))return;
 const w=structuredClone(edits.at(-1)),x=i%w.width,y=Math.floor(i/w.width);
 if(brush==='wall'){
  const j=w.walls.findIndex(([a,b])=>a===x&&b===y);
  if(j<0)w.walls.push([x,y]);else w.walls.splice(j,1)
 }else w[brush]=[x,y];
 const issues=validate(w);
 if(issues.length){set('editMessage',issues[0]);return}
 edits.push(w);drawGrid()
};
$('editGrid').onclick=()=>{
 const w=structuredClone(active&&shown[position]?shown[position].w:source);
 if(!active&&Number.isInteger($('robot').valueAsNumber))w.robot=$('robot').valueAsNumber;
 if(validate(w).length)w.robot=source.robot;
 edits=[w];tool('wall');drawGrid();editor.showModal()
};
$('cancelEdit').onclick=()=>editor.close();
$('undoEdit').onclick=()=>{if(edits.length>1)edits.pop();drawGrid()};
$('commitEdit').onclick=()=>{
 editor.close();
 if(edits.length===1)return;
 source={...edits.at(-1),customReady:true};
 $('robot').value=source.robot;$('preset').value='custom';$('worldFile').hidden=true;
 dirty()
};

choose(0);
