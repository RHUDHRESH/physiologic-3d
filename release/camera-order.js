// Robot camera order desk: order scenes, certify the batch, test a model.
// State lives outside the render call so a run survives moving between pages.
const cameraOrder={form:{seed:42,triplets:10,hidden:4,route:'',level:'sweep',objects:'classic',audit:true,base:70,revise:80,preserve:90,abstain:90},
 plan:null,batches:[],order:null,running:false,stop:false,error:'',active:null,times:[],files:null,fingerprint:'',issued:'',
 answers:{},replies:{},runs:{},source:'',model:'claude-haiku-5-5',gen:0,salt:'',testing:null,testError:'',panel:null,editing:false,filter:'all'};

// Only an explicit Arena action can request an automatic test. Navigating back
// to the order, reloading a URL or resuming production never arms one.
function launchArenaRetest(settings,model){
 const s=cameraOrder;
 if(location.protocol==='file:')return report('Live retests need the hosted renderer. Use the recorded stress test offline.');
 if(s.running||s.testing)return report('An order is running. Open Create to see its progress or stop it first.');
 if(model!=='claude-sonnet-4-6'||(s.available&&!s.available.includes(model)))return report('Claude Sonnet 4.6 is unavailable for a live retest.');
 let plan;
 try{plan=modules['camera-order'].planOrder(settings)}catch(e){return report(e.message)}
 if(s.plan&&!window.confirm('Replace order '+s.plan.seed+' and its results with a live stress retest on '+plan.scenes+' scenes?'))return;
 go('generate');
 s.startArena(plan,model)
}

function renderCameraOrder(root,ui){
 const s=cameraOrder,{planOrder,checkChunk,mergeOrder,blindKit,answerKey,readPredictions,scoreOrder,verdict,reorder,certificate,orderLimits,tierGuide,analyze,marginBins,wilson}=modules['camera-order'];
 const offline=location.protocol==='file:';
 const panel=document.createElement('section');
 panel.className='corder';root.replaceChildren(panel);s.panel=panel;
 const refresh=()=>{if(s.panel?.isConnected)s.repaint()};
 const variantName={base:'Original',critical_flip:'Physical change',nuisance_keep:'Lighting change',unanswerable_occluded:'Hidden marker'};
 const routeName={wrist_horizontal_order:'Left or right in the wrist view',world_height_order:'Which marker is higher'};
 const said=x=>x==null?'Invalid reply':({A:'Marker A',B:'Marker B',SAME_WITHIN_25_MM:'Within 25 mm',CANNOT_DETERMINE:'Cannot determine'})[x]||x;
 const models={'claude-haiku-5-5':'Claude Haiku 5.5','gemini-3-flash-preview':'Gemini 3 Flash','gemini-3.1-pro-preview':'Gemini 3.1 Pro','claude-sonnet-5-5':'Claude Sonnet 5.5','claude-sonnet-4-6':'Claude Sonnet 4.6','claude-haiku-4-5-20251001':'Claude Haiku 4.5','claude-opus-4-6':'Claude Opus 4.6','qwen/qwen4-35b-a3b':'Qwen 4 35B · NVIDIA','nvidia/nemotron-3.5-super-vl-120b-a12b':'Nemotron 3.5 Super VL · NVIDIA','thinkingmachines/inkling-2-small':'Inkling 2 Small · NVIDIA'};
 // The picker offers only what the server reports as live; until it answers, the Claude and Gemini models.
 const offered=()=>Object.fromEntries(Object.entries(models).filter(([k])=>s.available?s.available.includes(k):!/\//.test(k)));
 if(!s.available&&!offline&&!s.asking){s.asking=true;Promise.resolve().then(()=>fetch('/api/eval-claude',{method:'GET'})).then(r=>r.json()).then(j=>{if(Array.isArray(j.models)){s.available=j.models;if(s.order)refresh()}}).catch(()=>{})}
 const palette=['#257de0','#f47230','#00b894','#f2a600'];
 const runList=()=>Object.keys(s.runs).filter(k=>Object.keys(s.runs[k].answers).length).slice(0,4);
 // Each model keeps its own answers, so two models can be compared on one order.
 // The server accepts a bare JSON reply only. Models also add a sentence, leave a code fence open or get cut off after the answer, so the last final_answer field is read.
 function readReply(r,choices){
  if(r.normalized?.valid&&choices.includes(r.normalized.semantic_text))return r.normalized.semantic_text;
  const all=[...String(r.raw_response??'').matchAll(/"final_answer"\s*:\s*"([^"]+)"/g)],m=all[all.length-1];
  return m&&choices.includes(m[1])?m[1]:null
 }
 function use(key){const r=s.runs[key]||(s.runs[key]={answers:{},replies:{}});s.source=key;s.answers=r.answers;s.replies=r.replies;return r}
 const pct=x=>x==null?'—':(Math.round(x*10)/10)+'%';
 const tile=(label,value,sub='',cls='')=>'<div class="'+cls+'"><small>'+label+'</small><strong>'+value+'</strong><small>'+sub+'</small></div>';
 const bytes=uri=>Uint8Array.from(atob(uri.split(',')[1]),c=>c.charCodeAt(0));
 const levels={sweep:'All five levels',...Object.fromEntries(Object.entries(tierGuide).map(([t,g])=>[t,'Tier '+t+' · '+g.gapMm+' mm gap · '+g.turnDeg+'° turn']))};
 function settings(f=s.form){
  return {seed:f.seed,triplets:f.triplets,hidden:f.hidden,route:f.route,objects:f.objects,audit:f.audit,tiers:f.level==='sweep'?[1,2,3,4,5]:f.level==='mixed'?[]:[+f.level]}
 }
 function draft(){try{return {plan:planOrder(settings())}}catch(e){return {error:e.message}}}
 function bars(){return {base:s.form.base,revise:s.form.revise,preserve:s.form.preserve,abstain:s.form.abstain}}

 async function request(chunk){
  for(let attempt=0;;attempt++){
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),100000),t0=performance.now();
   try{
    const res=await fetch('/api/mujoco',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(chunk.body),signal:controller.signal});
    if((res.status===429||res.status===503)&&attempt<3){await new Promise(r=>setTimeout(r,5000*(attempt+1)));continue}
    if(!res.ok)throw Error(res.status===429?'The renderer is busy or this network reached its request limit.':'The renderer is unavailable (HTTP '+res.status+').');
    const batch=await res.json().catch(()=>null),problem=checkChunk(chunk,batch);
    if(problem)throw Error(problem);
    if(chunk.body.routes&&batch.cases.some(c=>c.variant!=='unanswerable_occluded'&&!chunk.body.routes.includes(c.route)))throw Error('The renderer returned a different question. The batch was rejected.');
    s.times[chunk.index]=(performance.now()-t0)/1000;
    return batch
   }catch(e){throw Error(e.name==='AbortError'?'The renderer took longer than 100 seconds.':e.message)}
   finally{clearTimeout(timer)}
  }
 }
 async function sha(data){
  const buf=await crypto.subtle.digest('SHA-256',typeof data==='string'?new TextEncoder().encode(data):data);
  return Array.from(new Uint8Array(buf),b=>b.toString(16).padStart(2,'0')).join('')
 }
 async function seal(){
  s.issued=new Date().toISOString();s.files=null;s.fingerprint='';
  if(!globalThis.crypto?.subtle)return;
  const kit=blindKit(s.order),list=[];
  for(const f of kit.files)list.push({name:f.name,bytes:new TextEncoder().encode(f.data).length,sha256:await sha(f.data)});
  for(const im of kit.images){const b=bytes(im.camera);list.push({name:im.name,bytes:b.length,sha256:await sha(b)})}
  s.fingerprint=await sha(list.map(f=>f.sha256+'  '+f.name).join('\n')+'\n');
  s.files=list
 }
 async function produce(autoModel=''){
  const gen=s.gen;
  s.running=true;s.stop=false;s.error='';
  for(const chunk of s.plan.chunks){
   if(s.batches[chunk.index])continue;
   if(s.stop)break;
   s.active=chunk.index;refresh();
   try{
    const batch=await request(chunk);
    const next=s.batches.slice();next[chunk.index]=batch;
    s.order=mergeOrder(s.plan,next,s.salt);s.batches=next
   }catch(e){delete s.times[chunk.index];s.error=e.message;break}
  }
  s.active=null;
  if(s.order?.complete){try{await seal()}catch{s.files=null}}
  s.running=false;
  if(autoModel&&gen===s.gen&&s.order?.complete&&s.order.verified){
   if(s.stop)s.testError='Automatic retest stopped. Choose Test live to run it manually.';
   else if(cert().status!=='VERIFIED')s.testError='The certificate is on hold. Automatic testing was skipped.';
   else if(s.available&&!s.available.includes(autoModel))s.testError='Claude Sonnet 4.6 is unavailable. No model calls were made.';
   else return testLive([autoModel])
  }
  refresh()
 }
 function begin(plan,autoModel=''){
  s.gen++;s.salt=globalThis.crypto?.getRandomValues?Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join(''):'';
  Object.assign(s,{plan,batches:[],order:null,times:[],files:null,fingerprint:'',answers:{},replies:{},runs:{},source:'',testing:null,testError:'',editing:false,filter:'all'});
  s.arenaModel=autoModel;
  produce(autoModel)
 }
 function cert(){return certificate(s.order,s.files||[],s.issued)}
 function download(kind){
  const kit=blindKit(s.order),tag=(s.fingerprint||String(s.plan.seed)).slice(0,8);
  const manifest=s.files?[{name:'MANIFEST.sha256.txt',data:s.files.map(f=>f.sha256+'  '+f.name).join('\n')+'\n'}]:[];
  if(kind==='blind')return saveBlob('robot-camera-test-'+tag+'.zip',modules.zip.zipStore([...kit.files,...manifest,...kit.images.map(i=>({name:i.name,data:bytes(i.camera)}))]),'application/zip');
  const c=cert(),files=[{name:'answers.jsonl',data:answerKey(s.order)},{name:'certificate.json',data:JSON.stringify(c,null,2)},{name:'certificate.html',data:certificatePage(c)},
   {name:'verification.json',data:JSON.stringify(s.plan.chunks.map((ch,i)=>({request:ch.body,summary:s.batches[i].summary,mutation:s.batches[i].mutation,generation:s.batches[i].generation})),null,2)}];
  if(Object.keys(s.answers).length)files.push({name:'scorecard.json',data:JSON.stringify(scorecard(),null,2)});
  saveBlob('PRIVATE-robot-camera-'+tag+'.zip',modules.zip.zipStore(files),'application/zip')
 }
 function scorecard(){
  const score=scoreOrder(s.order,s.answers),answered=Object.keys(s.answers).length,judged=verdict(score,bars());
  if(answered<s.order.scenes.length){judged.state='incomplete';judged.note=answered+' of '+s.order.scenes.length+' scenes answered, so this is not a verdict.'}
  return {model:s.source,analysis:analyze(s.order,s.answers),order_seed:s.plan.seed,kit_fingerprint:s.fingerprint||null,acceptance_bars:bars(),verdict:judged,score,
   parsing:'A reply counts when its last final_answer field names one of the listed choices, whatever text or code fence surrounds it. A reply with no such field, including an empty one, is an invalid reply and a miss.',
   replies:s.order.scenes.filter(x=>x.key in s.answers).map(x=>({id:x.id,scene:x.key,variant:x.variant,tier:x.tier,reference:x.answer,reply:s.answers[x.key],raw:s.replies[x.key]}))}
 }

 // The service allows 60 calls per 10 minutes per network. A refused call pauses every worker and
 // the same scene is retried once the window frees: probes at least 20 s apart, 12 minutes at most.
 const duel=['claude-haiku-5-5','gemini-3-flash-preview'],windowMs=600000,patience=720000;
 function progress(j){
  const sec=j.wait?Math.max(0,Math.ceil((Math.max(j.wait.eta,j.wait.until)-Date.now())/1000)):0;
  return (models[j.model]||j.model)+' · '+Object.keys(j.run.answers).length+' of '+s.order.scenes.length+(j.next?' · '+(models[j.next]||j.next)+' next':'')+
   (j.wait?' · Model limit reached · '+(sec?'resuming in '+Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0'):'checking again…'):'')
 }
 // Tests each model in turn on the scenes it has not answered. The shown run changes only
 // once the next model has answers, so a finished model stays on screen meanwhile.
 async function testLive(keys){
  const gen=s.gen,live=()=>gen===s.gen,calls=s.calls??=[],sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const left=k=>s.order.scenes.filter(x=>!(x.key in (s.runs[k]?.answers||{})));
  s.testError='';
  for(const [i,key] of keys.entries()){
   if(!live())return;
   const todo=left(key);if(!todo.length)continue;
   const run=s.runs[key]??={answers:{},replies:{}};
   if(!Object.keys(s.answers).length)use(key);
   const job=s.testing={model:key,run,next:keys.slice(i+1).find(k=>left(k).length),wait:null};refresh();
   let halted=false;
   const say=()=>{const el=$('coTestStatus');if(el&&live()){el.textContent=progress(job);el.className=job.wait?'coWarn':'muted'}const head=$('coAsked');if(head&&live()&&s.source===key)head.textContent=(models[key]||key)+' · '+Object.keys(run.answers).length+' of '+s.order.scenes.length+' scenes answered'};
   const pause=()=>{
    const now=Date.now(),since=job.wait?.since??now,recent=calls.filter(t=>now-t<windowMs);
    if(now-since>=patience){halted=true;s.testError='The model limit did not clear within 12 minutes, so the test stopped. The answers so far are kept · press Continue to pick up where it stopped.';return}
    // A slot frees when the oldest call in the window ages out. If our own calls fill it, that
    // time is exact; otherwise other traffic shares the window, so probe every 20 s up to it.
    const full=recent.length>=60,eta=Math.min(since+patience,(full?recent.at(-60):recent[0]??now)+windowMs);
    job.wait={since,eta,probe:false,until:Math.max(now+20000,full?eta:0)}
   };
   await Promise.all(Array.from({length:3},async()=>{
    while(todo.length&&!halted&&!job.stop&&live()){
     if(job.wait){
      if(job.wait.probe||Date.now()<job.wait.until){await sleep(job.wait.probe?250:Math.min(1000,job.wait.until-Date.now()));say();continue}
      job.wait.probe=true
     }
     const x=todo.shift();
     try{
      const res=await fetch('/api/eval-claude',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:key,condition:'visual',mode:'single',
       live_task:{case_id:x.id,question:x.question,choices:x.choices,answer:x.answer,image_data_url:x.camera}})});
      const body=await res.json().catch(()=>null),r=body?.results?.[0];
      if(!live())return;
      if(res.status===429){todo.unshift(x);pause();say();continue}
      if(!res.ok||!r)throw Error(body?.error||'The model service is unavailable (HTTP '+res.status+').');
      calls.push(Date.now());if(calls.length>120)calls.splice(0,calls.length-120);
      job.wait=null;
      run.answers[x.key]=readReply(r,x.choices);
      run.replies[x.key]=String(r.raw_response??'').slice(0,600);
      say();
     }catch(e){halted=true;if(live())s.testError=e.message}
    }
   }));
   if(!live())return;
   if(Object.keys(run.answers).length)use(key);
   if(halted||job.stop){if(job.stop&&!s.testError)s.testError='Test stopped. The answers so far are kept · press Continue to pick up where it stopped.';break}
  }
  if(live()){s.testing=null;refresh()}
 }
 function sceneDialog(x){
  const got=x.key in s.answers?s.answers[x.key]:undefined,g=tierGuide[x.tier];
  const set=x.group?['base','critical_flip','nuisance_keep'].map(v=>s.order.scenes.find(y=>y.group===x.group&&y.variant===v)).filter(Boolean):[];
  const view=set.length>1&&set[0].variant==='base'?'<div class="coCompare">'+cameraCompare.html({start:Math.max(1,set.indexOf(x)),scenes:set.map(y=>({label:variantName[y.variant],image:y.camera,change:edit(set[0],y),reference:said(y.answer),reply:y.key in s.answers?said(s.answers[y.key]):undefined,wrong:y.key in s.answers&&s.answers[y.key]!==y.answer}))})+'</div>':'<img class="coBig" src="'+x.camera+'" alt="Room camera on the left, wrist camera on the right">';
  modal(variantName[x.variant]+' · '+x.id,view+'<p><b>'+esc(x.question)+'</b></p><p class="muted">Choices · '+esc(x.choices.join(' · '))+'</p>'+
   '<div class="summary">'+info('Reference answer',said(x.answer))+(got===undefined?'':info('Model reply',said(got)))+info('Measured margin',x.marginMm==null?'Hidden by design':Math.abs(x.marginMm).toFixed(2)+' mm')+
   info('Difficulty',x.tier?'Tier '+x.tier+(g?' · '+g.gapMm+' mm gap · '+g.turnDeg+'° turn':''):'—')+info('Scene seed',x.sceneSeed??'—')+'</div>'+
   (s.replies[x.key]?'<details><summary>Raw model reply</summary><pre>'+esc(s.replies[x.key])+'</pre></details>':'')+
   (x.blueprint?'<details><summary>Blueprint of the same scene</summary><img class="coBig" src="'+x.blueprint+'" alt="Plan and elevation drawing"></details>':''),true);
  const host=document.querySelector('dialog[open] .coCompare');
  if(host){const stop=cameraCompare.bind(host);host.closest('dialog').addEventListener('close',stop,{once:true})}
 }

 function orderCard(){
  const f=s.form,d=draft(),locked=s.running;
  if(s.plan&&!s.editing){const p=s.plan;return '<section class="box coCard"><div class="row"><div><h2>1 · Test settings</h2><p class="muted">Seed '+p.seed+' · '+p.triplets+' sets of three · '+p.hidden+' hidden · '+esc(p.tiers.length===5?'all five tiers':p.tiers.length?'tier '+p.tiers.join(', '):'mixed tiers')+' · '+esc(p.route?routeName[p.route].toLowerCase():'both questions')+' · bars '+f.base+' / '+f.revise+' / '+f.preserve+' / '+f.abstain+'%</p></div>'+(s.running||s.testing?'':btn('coEdit','New order','plus'))+'</div></section>'}
  const numberField=(id,label,value,min,max)=>'<label class="field">'+label+'<input id="'+id+'" type="number" min="'+min+'" max="'+max+'" value="'+esc(value)+'"'+(locked?' disabled':'')+'></label>';
  const sel=(id,label,options,value)=>select(id,label,options,String(value)).replace('<select','<select'+(locked?' disabled':''));
  const size=d.plan?num(d.plan.scenes)+' scenes · '+d.plan.chunks.length+' renderer request'+(d.plan.chunks.length>1?'s':''):'';
  return '<div class="studioGrid"><section class="box sample"><div class="scope"><div class="scopeTop"><div class="scopeId">Recorded set <b id="exampleId"></b></div><div class="switch" id="channels">'+
   ['RGB','Depth','Mask'].map((x,i)=>'<button id="channel'+i+'">'+x+'</button>').join('')+'</div><div class="scopeTools">'+
   '<button id="targets" title="Toggle marker centers" aria-label="Toggle marker centers">'+benchIcon('target')+'</button>'+tool('benchZoom','Enlarge camera pair','expand')+'</div></div>'+
   '<div class="frames">'+['Room camera','Wrist camera'].map((x,i)=>'<figure><img id="frame'+i+'" alt="'+x+'"><div class="crosses" id="overlay'+i+'"></div><figcaption>'+icon('camera')+x+'</figcaption></figure>').join('')+'</div>'+
   '<div id="edits" class="switch">'+['Original','Physical change','Lighting change'].map((x,i)=>'<button id="edit'+i+'"><img id="thumb'+i+'" alt=""><span>'+x+'</span></button>').join('')+'</div></div>'+
   '<div class="prompt"><div><h2 id="question"></h2><p id="change"></p></div><div class="choices">'+
   '<button id="orange"><i></i>Orange</button><button id="teal"><i></i>Teal</button><span id="answer" role="status"></span></div></div></section>'+
   '<section class="box coCard setup"><div class="row"><h2>Test setup</h2><span id="size">'+size+'</span></div>'+
   sel('coRoute','Question',{'':'Height and wrist position',...routeName},f.route)+
   sel('coLevel','Difficulty',levels,f.level)+
   '<div class="twins">'+numberField('coSets','Scene sets',f.triplets,1,orderLimits.triplets[1])+numberField('coHidden','Hidden markers',f.hidden,0,orderLimits.hidden[1])+'</div>'+
   '<p class="hint" id="batchMath"></p>'+
   '<div class="twins">'+numberField('coSeed','Random seed',f.seed,0,999999)+sel('coObjects','Appearance',{classic:'Original',varied:'Vary per set'},f.objects)+'</div>'+
   '<details><summary>Verification and pass rates</summary><label class="coCheck"><input id="coAudit" type="checkbox"'+(f.audit?' checked':'')+(locked?' disabled':'')+'> Test the verifier with 20 deliberate errors</label>'+
   '<div class="twins">'+numberField('coBase','Original ≥ %',f.base,0,100)+numberField('coRevise','Revise ≥ %',f.revise,0,100)+numberField('coPreserve','Preserve ≥ %',f.preserve,0,100)+numberField('coAbstain','Abstain ≥ %',f.abstain,0,100)+'</div></details>'+
   '<p role="status" id="formWarning" class="coWarn"></p>'+
   (s.plan?btn('coCancel','Keep this order','','ghost'):'')+btn('coStart',offline?'Save test plan':'Generate tests',offline?'download':'play','primary')+
   (offline?'<p class="hint offlineNote">Offline mode saves settings. Rendering requires the hosted factory.</p>':'')+'</section></div>'
 }
 function bindExample(){
  const example=s.example??={channel:0,edit:0,markers:true};
  function draw(){
   const wrist=$('coRoute').value==='wrist_horizontal_order',v=example.edit;
   const key='triplet-'+(wrist?'010':'003')+'-'+['base','critical_flip','nuisance_keep'][v];
   for(const [prefix,active] of [['edit',v],['channel',example.channel]])
    for(let i=0;i<3;i++)$(prefix+i).setAttribute('aria-pressed',i===active);
   for(const [i,cam] of ['exo','wrist'].entries())$('frame'+i).src=ui.imageURL('angles/'+key+'/'+cam+'_'+['rgb','depth','seg'][example.channel]+'.webp');
   bindCameraTools(example,key,ui);
   $('question').textContent=wrist?'Which marker is farther right in the wrist view?':'Which marker is higher above the table?';
   $('exampleId').textContent=wrist?'010':'003';
   $('change').textContent=['Pick a marker to check your answer.',wrist?'The wrist camera turned. Compare the new view.':'The orange marker moved vertically.','Only the lighting changed.'][v];
   $('answer').textContent='';
   for(const [i,id] of ['orange','teal'].entries()){
    $(id).setAttribute('aria-pressed',false);
    on(id,()=>{
     $('orange').setAttribute('aria-pressed',i===0);$('teal').setAttribute('aria-pressed',i===1);
     const correct=exampleAnswers[key]===['A','B'][i];
     $('answer').classList.toggle('incorrect',!correct);
     $('answer').textContent=(correct?'Correct. ':'Look again. ')+(exampleAnswers[key]==='B'?'Teal':'Orange')+(wrist?' is farther right.':' is higher.');
    })
   }
  }
  for(let i=0;i<3;i++){
   on('edit'+i,()=>{example.edit=i;draw()});
   on('channel'+i,()=>{example.channel=i;draw()})
  }
  $('coRoute').addEventListener('change',draw);
  draw()
 }
 function productionCard(){
  if(!s.plan)return '';
  const o=s.order,t=o?.totals,done=s.batches.filter(Boolean).length,total=s.plan.chunks.length;
  const wall=s.times.reduce((a,b)=>a+(b||0),0),rate=wall?(t.scenes/wall*60):0,left=s.plan.scenes-(t?.scenes||0);
  const status=s.running?(s.stop?'Stopping after this request…':'Rendering request '+(s.active+1)+' of '+total+(rate?' · about '+Math.max(1,Math.round(left/rate*60))+' s left':'')):
   s.error?s.error:o?.complete?'Order complete':'Stopped at a request boundary. This order is incomplete and cannot be delivered.';
  return '<section class="box coCard"><div class="row"><h2>Production line</h2><span class="pill '+(o?.complete?(o.verified?'':'hold'):'grey')+'">'+(o?.complete?(o.verified?icon('check')+'Every check passed':'Held · a check failed'):done+' / '+total+' requests')+'</span></div>'+
   '<div class="coProgress" role="progressbar" aria-valuemin="0" aria-valuemax="'+total+'" aria-valuenow="'+done+'"><i style="width:'+(100*done/total)+'%"></i></div>'+
   '<div class="coTiles">'+tile('Scenes accepted',num(t?.scenes||0)+' / '+num(s.plan.scenes))+tile('Checks passed',num(t?.passed||0),t?.failed?num(t.failed)+' failed':'0 failed',t?.failed?'bad':'')+
   tile('Rejected attempts',num(t?.rejected||0),t?num(+t.accepted||0)+' of '+num(+t.attempts||0)+' layouts kept':'')+tile('Throughput',rate?rate.toFixed(0)+' / min':'—',wall?wall.toFixed(1)+' s measured':'Measured after the first request')+'</div>'+
   '<p role="status" class="'+(s.error?'coWarn':'muted')+'">'+esc(status)+'</p>'+
   '<details'+(s.running||s.error?' open':'')+'><summary>Renderer requests</summary><div class="coScroll"><table><thead><tr><th>Request</th><th>Seed</th><th>Difficulty</th><th>Scenes</th><th>Checks</th><th>Time</th><th>Status</th></tr></thead><tbody>'+
   s.plan.chunks.map(c=>{const b=s.batches[c.index],g=b&&Object.values(b.summary.gates).reduce((n,x)=>n+(x.pass||0),0);
    return '<tr><td>'+(c.index+1)+'</td><td>'+c.seed+'</td><td>'+(c.tier?'Tier '+c.tier:'Mixed')+'</td><td>'+c.scenes+'</td><td>'+(b?num(g)+' passed':'—')+'</td><td>'+(s.times[c.index]?s.times[c.index].toFixed(1)+' s':'—')+'</td><td>'+
     (b?(b.summary.passed?'Verified':'Held')+(b.mutation?' · '+num(+b.mutation.killed||0)+'/'+num(+b.mutation.total||0)+' planted mistakes caught':''):s.active===c.index?'Rendering…':'Waiting')+'</td></tr>'}).join('')+'</tbody></table></div></details>'+
   (s.arenaModel&&!s.running&&!o?.complete?'<p class="muted">Resume to finish rendering. Choose Test live after verification to start the model separately.</p>':'')+
   '<div class="line">'+(s.running?btn('coStop','Stop after this request'):!o?.complete?btn('coResume','Resume order','play','primary'):'')+'</div></section>'
 }
 const leaves=x=>x==null?0:typeof x==='object'?Object.values(x).reduce((n,y)=>n+leaves(y),0):1;
 function deliveryCard(){
  const o=s.order;if(!o?.complete||s.running)return '';
  const c=cert(),v=c.verification,ok=c.status==='VERIFIED';
  return '<section class="box coCard"><div class="row"><h2>2 · Certificate and delivery</h2><span class="pill '+(ok?'':'hold')+'">'+(ok?icon('check'):'')+c.status+'</span></div>'+
   '<div class="coTiles">'+tile('Answer checks',num(v.checks_passed)+' passed',num(v.checks_failed)+' failed · two independent methods',v.checks_failed?'bad':'')+
   tile('Checker self-test',v.planted_mistakes?num(+v.planted_mistakes.caught||0)+' / '+num(+v.planted_mistakes.planted||0):'Not run',v.planted_mistakes?'planted mistakes caught':s.plan.audit?'Requested but missing':'Tick the box to include it')+
   tile('Closest call',v.closest_call_mm==null?'—':v.closest_call_mm.toFixed(1)+' mm','against a 25 mm rejection floor')+
   tile('Guessing baseline',c.fairness.per_question_constant_ceiling_percent+'%','best fixed reply per question · '+c.fairness.constant_answer_ceiling_percent+'% with one reply overall')+'</div>'+
   '<p class="coGives"><b>In this delivery</b> '+num(o.scenes.length)+' scenes · '+num(2*o.scenes.length)+' camera views · '+num(o.scenes.filter(x=>x.blueprint).length)+' blueprints · '+num(o.scenes.reduce((n,x)=>n+leaves(x.parameters)+leaves(x.visiblePixels)+(x.marginMm==null?0:1),0))+' recorded scene values (positions, heights, camera angle, light, visible pixels, margin) · '+num(v.checks_passed)+' answer checks'+(s.files?' · '+s.files.length+' hashed files':'')+'</p>'+
   '<p class="muted">'+(s.fingerprint?'Kit fingerprint <code>'+s.fingerprint.slice(0,16)+'</code> · SHA-256 over '+s.files.length+' files. ':'')+(c.fairness.public_kit_leak_check.passed?'The blind kit was scanned: no answers, set names or edit names.':esc(c.fairness.public_kit_leak_check.findings.join(' ')))+'</p>'+
   (ok?'<div class="line">'+btn('coBlind','Blind kit for the model team','download','primary')+btn('coPrivate','Private key and certificate','lock')+btn('coCert','View certificate','doc')+'</div>':
    '<p class="coWarn">'+esc((c.held_reasons||[]).join(' ')||'Delivery is held because a check failed.')+' Start a new order with another seed.</p>')+'</section>'
 }
 function modelCard(){
  const o=s.order;if(!o?.verified||s.running)return '';
  const asked=Object.keys(s.answers).length,busy=!!s.testing,runs=runList(),total=o.scenes.length,name=k=>models[k]||k;
  const left=k=>o.scenes.filter(x=>!(x.key in (s.runs[k]?.answers||{}))).length,one=left(s.model),need=duel.reduce((n,k)=>n+left(k),0);
  const wordOf=(v,part)=>part?'TEST NOT FINISHED':v.state==='accept'&&v.thin.length?'PROVISIONAL ACCEPT':{accept:'ACCEPT',hold:'HOLD',incomplete:'MORE EVIDENCE NEEDED'}[v.state];
  const idle=(need?'Head-to-head asks each model every scene once · '+need+' live call'+(need>1?'s':'')+(need>60?'. The service allows 60 calls per 10 minutes from one network, so the run pauses and resumes by itself':'')+'.':'A live test sends each camera image and its question to the model once.')+' Or give the blind kit to any model team and import their file.';
  let out='<section class="box coCard"><div class="row"><h2>3 · Model verdict</h2><span class="muted" id="coAsked">'+(asked?esc(name(s.source))+' · '+asked+' of '+total+' scenes answered':'No model tested yet')+'</span></div>';
  if(s.arenaModel&&s.source===s.arenaModel&&asked===total){
   const misses=variant=>{
    const rows=o.scenes.filter(x=>x.variant===variant);
    return rows.length?rows.filter(x=>s.answers[x.key]!==x.answer).length+' / '+rows.length:'—'
   };
   out+='<div class="coTiles" role="status">'+['critical_flip','base','nuisance_keep','unanswerable_occluded'].map(v=>
    tile(variantName[v],misses(v),'misses / scenes',v==='critical_flip'&&o.scenes.some(x=>x.variant===v&&s.answers[x.key]!==x.answer)?'bad':'')).join('')+'</div>'
  }
  out+=
   '<div class="coTest">'+btn('coDuel',icon('play')+(!need?'Head-to-head complete':need<2*total?'Continue head-to-head · '+need+' calls left':'Run head-to-head · Haiku 5.5 vs Gemini 3 Flash'),'','primary')+
   select('coModel','Or test one model',offered(),s.model).replace('<select','<select'+(busy?' disabled':''))+
   btn('coLive',!one?'Tested on every scene':one<total?'Continue · '+one+' scenes':'Test live · '+total+' scenes')+btn('coImport','Import predictions.jsonl','upload')+(busy?btn('coHalt','Stop test','','ghost'):asked?btn('coClear','Clear results','','ghost'):'')+'</div>'+
   '<p id="coTestStatus" role="status" class="'+((busy?s.testing.wait:s.testError)?'coWarn':'muted')+'">'+esc(busy?progress(s.testing):s.testError||idle)+'</p><input id="coUpload" type="file" accept=".jsonl,.ndjson,.txt" hidden>';
  const scores=Object.fromEntries(runs.map(k=>[k,scoreOrder(o,s.runs[k].answers)]));
  if(runs.length>1){
   // One row per model, in line-chart colour order; the sentence compares the head-to-head pair.
   const barName={base:'Original',revise:'Revise',preserve:'Preserve',abstain:'Abstain'};
   const pair=duel.every(k=>runs.includes(k))?duel:runs.slice(0,2),[A,B]=pair.map(k=>s.runs[k].answers);
   const both=o.scenes.filter(x=>x.key in A&&x.key in B),diff=both.filter(x=>A[x.key]!==B[x.key]).length,wrong=both.filter(x=>A[x.key]!==x.answer&&B[x.key]!==x.answer).length;
   out+='<div class="coRows">'+runs.map((k,i)=>{
    const sc=scores[k],v=verdict(sc,bars()),n=Object.keys(s.runs[k].answers).length,part=n<total;
    return '<button type="button" class="coVerdict coRow '+(part?'incomplete':v.state)+'" data-run="'+i+'" aria-pressed="'+(k===s.source)+'"><span class="coWho"><i style="background:'+palette[i]+'"></i>'+esc(name(k))+'</span><strong>'+wordOf(v,part)+'</strong>'+
     '<span>'+(part?n+' of '+total+' answered':sc.all.hits+' of '+total+' right')+(sc.invalid?' · '+sc.invalid+' invalid':'')+'</span>'+
     '<span class="coMini">'+v.checks.map(c=>'<span'+(part||c.state==='none'?'':' class="'+c.state+'"')+'>'+(!part&&c.state==='pass'?icon('check'):'')+barName[c.key]+' '+(c.n?c.hits+'/'+c.n:'—')+'</span>').join('')+'</span></button>'}).join('')+'</div>'+
    '<p class="muted coDiff">'+esc(name(pair[0])+' and '+name(pair[1]))+(both.length?' gave different answers on '+diff+' of the '+both.length+' scene'+(both.length>1?'s':'')+(both.length<total?' both have answered':'')+'; both were wrong on '+wrong+'.':' have not answered the same scene yet.')+'</p>';
  }
  if(asked){
   const score=scores[s.source]||scoreOrder(o,s.answers),v=verdict(score,bars());
   const part=asked<total;if(part)v.state='incomplete';
   const missedBars=v.checks.filter(c=>c.state==='hold').map(c=>c.label.toLowerCase());
   out+=(runs.length>1?'<p class="muted">Bar by bar for <b>'+esc(name(s.source))+'</b> · select a row to switch.'+(v.thin.length?' Small sample, so read the 95% ranges.':'')+'</p>':
    '<div class="coVerdict '+v.state+'"><strong>'+wordOf(v,part)+'</strong><span>'+esc(v.state==='accept'?'Every bar met.':part?asked+' of '+total+' scenes answered, so there is no verdict yet.':v.state==='hold'?'Bar missed: '+missedBars.join('; ')+'.':'One bar has no scenes behind it yet.')+' '+score.all.hits+' of '+score.all.n+' scenes right'+(score.invalid?', '+score.invalid+' invalid replies':'')+'.'+(v.thin.length?' Small sample, so read the 95% ranges.':'')+'</span></div>')+
    '<div class="coChecks">'+v.checks.map(c=>'<div class="coCheckRow '+c.state+'"><div><b>'+c.label+'</b><small>'+c.meaning+'</small></div><div class="coMeter"><i style="width:'+(c.rate??0)+'%"></i><u style="left:'+c.bar+'%"></u></div>'+
     '<div class="coNum"><b>'+(c.n?c.hits+' / '+c.n:'No scenes')+'</b><small>'+(c.n?pct(c.rate)+' · bar '+c.bar+'%'+(c.interval?' · 95% range '+c.interval.map(x=>Math.round(x)).join('–')+'%':''):'bar '+c.bar+'%')+'</small></div></div>').join('')+'</div>'+
    (score.unsafe.hits?'<p class="coWarn">'+(runs.length>1?esc(name(s.source)):'It')+' named a marker on '+score.unsafe.hits+' of '+score.unsafe.n+' hidden scenes, where no camera shows the evidence.</p>':'')+
    figures(o,score,v,runs,scores)+
    '<div class="line">'+(score.misses.length?btn('coReorder','Order more scenes like the misses','layers','primary')+btn('coMissed','See the '+score.misses.length+' missed scenes','list'):'')+btn('coScore','Save scorecard','download')+'</div>';
  }
  return out+'</section>'
 }
 // One plain paragraph on where the selected model's misses sit, counted from its answers.
 function why(o){
  const asked=o.scenes.filter(x=>x.key in s.answers),missed=asked.filter(x=>s.answers[x.key]!=null&&s.answers[x.key]!==x.answer);
  if(!missed.length)return asked.length===o.scenes.length&&asked.every(x=>s.answers[x.key]!=null)?'<p class="coWhy"><b>Why</b> No misses on this order, in any edit, question or tier. This order does not find this model\'s limit; order harder scenes to look for it.</p>':'';
  const top=key=>Object.entries(missed.reduce((m,x)=>{const k=key(x);m[k]=(m[k]||0)+1;return m},{})).sort((p,q)=>q[1]-p[1])[0];
  const parts=[],[route,rn]=top(x=>x.route),[pair,pn]=top(x=>said(x.answer)+'|'+said(s.answers[x.key]));
  const total=r=>asked.filter(x=>x.route===r).length;
  parts.push(rn+' of '+missed.length+' wrong answers are on "'+(routeName[route]||route).toLowerCase()+'" ('+rn+' of '+total(route)+' scenes of that question).');
  const sets=[...new Set(asked.filter(x=>x.group).map(x=>x.group))].map(g=>asked.filter(x=>x.group===g)).filter(g=>g.length===3&&g.every(x=>s.answers[x.key]!=null));
  const same=sets.filter(g=>g.every(x=>s.answers[x.key]===s.answers[g[0].key])).length;
  if(sets.length&&same)parts.push('In '+same+' of '+sets.length+' sets it gave the same reply to all three scenes, so the physical change did not move its answer.');
  const [ref,got]=pair.split('|');
  parts.push('Most common error: said '+got+' where the measured answer was '+ref+' ('+pn+' times).');
  return '<p class="coWhy"><b>Why</b> '+parts.map(esc).join(' ')+'</p>'
 }
 function figures(o,score,v,runs,byRun){
  const tiers=[...new Set(o.scenes.filter(x=>x.group&&x.tier).map(x=>x.tier))].sort((p,q)=>p-q).map(n=>({tier:n,...tierGuide[n]})),whole=r=>o.scenes.every(x=>x.key in r.answers),bad=Object.values(s.answers).filter(x=>x==null).length;
  const a=analyze(o,s.answers),name=k=>models[k]||k,short=x=>x==null?'Invalid':({A:'A',B:'B',SAME_WITHIN_25_MM:'Tie',CANNOT_DETERMINE:'Cannot tell'})[x]||x;
  const fig=(title,sub,body)=>'<figure class="coFig"><figcaption><b>'+title+'</b><small>'+sub+'</small></figcaption>'+body+'</figure>';
  const scores=runs.map(k=>k===s.source?score:byRun[k]),cellOf=b=>b?.n?b.hits+' / '+b.n:'—';
  // With several runs the three single-model figures name the selected model.
  const it=runs.length>1?esc(name(s.source)):'it';
  const series=runs.map((k,i)=>({name:name(k)+(whole(s.runs[k])?'':' · not finished'),color:palette[i],points:tiers.map(t=>{const b=scores[i].byTier[t.tier];if(!b?.n)return null;const w=wilson(b.hits,b.n);return {rate:100*b.hits/b.n,hits:b.hits,n:b.n,lo:w[0],hi:w[1]}})}));
  const top=Math.max(1,...a.confusion.counts.flat());
  return why(o)+(bad?'<p class="coWarn">'+bad+' repl'+(bad===1?'y':'ies')+' from '+esc(name(s.source))+' had no readable answer. They count as misses in every chart and sit in the Invalid column, so they are a format failure and not a wrong reading of the scene.</p>':'')+'<div class="coFigs">'+
   (tiers.length?fig('Accuracy as the scene gets harder',runs.length>1?'every model tested on this order':'whiskers show the 95% range',cameraCharts.line({xs:tiers.map(t=>({label:'Tier '+t.tier,sub:t.gapMm?t.gapMm+' mm · '+t.turnDeg+'°':''})),series})):'')+
   fig('Where '+it+' misses','misses out of scenes, by edit and difficulty · select a cell to see them',cameraCharts.heat({title:'Misses by edit type and difficulty tier',max:1,cols:a.slices.tiers.map(t=>t?'T'+t:'Mixed'),
    rows:a.slices.rows.map(r=>({label:variantName[r.variant],cells:r.cells.map(c=>({value:c.n?c.misses/c.n:0,text:c.n?c.misses+' / '+c.n:'—',tip:variantName[r.variant]+(c.tier?' · tier '+c.tier:'')+' · '+c.misses+' of '+c.n+' missed',action:c.misses?'missed':''}))}))}))+
   fig('What '+it+' said against the reference','rows are the measured answer, columns are the model reply',cameraCharts.heat({title:'Reference answer against model reply',max:top,cols:a.confusion.replies.map(short),
    rows:a.confusion.references.map((ref,i)=>({label:short(ref),cells:a.confusion.counts[i].map((n,j)=>({value:n,text:String(n),tip:'Reference '+said(ref)+' · model said '+said(a.confusion.replies[j])+' · '+n+' scenes'}))}))}))+
   fig('Does a small margin predict a miss'+(runs.length>1?' for '+it:'')+'?',a.roc?'AUC '+a.roc.auc.toFixed(2)+' · '+a.roc.positives+' misses against '+a.roc.negatives+' right answers · 0.5 means the margin tells nothing':'ROC of the measured margin as a predictor of a miss',cameraCharts.roc(a.roc))+'</div>'+
   '<details><summary>Numbers behind the charts</summary><div class="coScroll"><table><thead><tr><th>Model</th><th>All scenes</th><th>Revise</th><th>Preserve</th><th>Abstain</th>'+tiers.map(t=>'<th>Tier '+t.tier+'</th>').join('')+'</tr></thead><tbody>'+
   runs.map((k,i)=>'<tr><td>'+esc(name(k))+'</td>'+[scores[i].all,scores[i].revise,scores[i].preserve,scores[i].abstain,...tiers.map(t=>scores[i].byTier[t.tier])].map(b=>'<td>'+cellOf(b)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div></details>'
 }
 function edit(base,x){
  const p=x.parameters,b=base?.parameters,sg=n=>(n>0?'+':'')+n+'°';
  if(!p)return '';
  if(x.variant==='nuisance_keep')return 'Light moved · geometry identical';
  if(x.variant==='unanswerable_occluded')return 'A box hides marker A from both cameras';
  if(x.route==='wrist_horizontal_order')return x.variant==='base'||!b?'Wrist camera at '+sg(p.wrist_azimuth_deg):'Wrist camera turned '+sg(b.wrist_azimuth_deg)+' → '+sg(p.wrist_azimuth_deg);
  if(x.variant==='base'||!b)return 'Height gap '+Math.round(1000*p.height_gap_m)+' mm';
  const moved=['A','B'].map(k=>[k,Math.round(1000*(p.pedestal_height_m[k]-b.pedestal_height_m[k]))]).filter(([,d])=>d);
  return moved.map(([k,d])=>'Marker '+k+(d>0?' raised ':' lowered ')+Math.abs(d)+' mm').join(' · ')||'Geometry edited'
 }
 function setsCard(){
  const o=s.order;if(!o?.scenes.length)return '';
  const scored=Object.keys(s.answers).length>0,wrong=x=>x.key in s.answers&&s.answers[x.key]!==x.answer;
  const cell=(x,base)=>'<button data-scene="'+o.scenes.indexOf(x)+'" class="'+(wrong(x)?'miss':'')+'"><img src="'+x.camera+'" alt="'+variantName[x.variant]+': room camera left, wrist camera right" loading="lazy"><b>'+variantName[x.variant]+'</b><small>'+esc(edit(base,x))+'</small>'+
   '<span class="coAns"><span>Reference · '+esc(said(x.answer))+'</span>'+(x.key in s.answers?'<span class="pill '+(wrong(x)?'hold':'')+'">'+(wrong(x)?'':icon('check'))+esc(said(s.answers[x.key]))+'</span>':'')+'</span></button>';
  const groups=[...new Set(o.scenes.filter(x=>x.group).map(x=>x.group))].map(g=>o.scenes.filter(x=>x.group===g));
  const hidden=o.scenes.filter(x=>!x.group),only=s.filter==='missed'&&scored&&o.scenes.some(wrong);
  const rows=groups.map((g,i)=>({g,i})).filter(({g})=>!only||g.some(wrong)).map(({g,i})=>{
   const base=g.find(x=>x.variant==='base'),order=['base','critical_flip','nuisance_keep'].map(v=>g.find(x=>x.variant===v)).filter(Boolean),bad=g.filter(wrong).length;
   return '<div class="coSet"><div class="row"><b>Set '+(i+1)+' · '+routeName[base.route]+'</b><span class="muted">'+(base.tier?'Tier '+base.tier+' · ':'')+'one question, three scenes'+(scored&&g.every(x=>x.key in s.answers)?' · '+(bad?bad+' missed':'all right'):'')+'</span></div><div class="coTrio">'+order.map(x=>cell(x,base)).join('')+'</div></div>'}).join('');
  const hid=hidden.filter(x=>!only||wrong(x));
  const tally=(list,key)=>{const t={};for(const x of list)t[key(x)]=(t[key(x)]||0)+1;const e=Object.entries(t).sort();return e.length>1&&e.every(([,n])=>n===e[0][1])?e.map(([k])=>k).join(', ')+' · '+e[0][1]+' each':e.map(([k,n])=>k+' × '+n).join(' · ')};
  const bases=o.scenes.filter(x=>x.variant==='base'),m=o.scenes.filter(x=>x.marginMm!=null).map(x=>Math.abs(x.marginMm));
  return '<section class="box coCard" id="coSets"><div class="row"><h2>What is in this order</h2>'+(scored&&o.scenes.some(wrong)?'<div class="seg">'+btn('coAll','All sets')+btn('coOnlyMissed','Missed')+'</div>':'')+'</div>'+
   '<div class="coVaries">'+tile('Difficulty',esc(tally(bases,x=>x.tier?'T'+x.tier:'Mixed')),'sets per tier')+tile('Question',esc(tally(bases,x=>x.route==='wrist_horizontal_order'?'Left/right':'Height')),'sets per question')+
   tile('Reference answers',esc(tally(o.scenes,x=>({A:'A',B:'B',SAME_WITHIN_25_MM:'Tie',CANNOT_DETERMINE:'Cannot tell'})[x.answer]||x.answer)),'scenes per answer')+'</div>'+
   (m.length?'<figure class="coFig"><figcaption><b>Margin from a tie</b><small>scenes by how far the measured answer sits from a tie · '+Math.min(...m).toFixed(0)+' to '+Math.max(...m).toFixed(0)+' mm · scenes under 25 mm are rejected</small></figcaption>'+cameraCharts.histogram({bins:marginBins(o,25),floor:25,unit:'mm'})+'</figure>':'')+
   (rows||hid.length?rows:'<p class="muted">No missed sets.</p>')+(hid.length?'<div class="coSet"><div class="row"><b>Hidden-marker scenes</b><span class="muted">the only right answer is Cannot determine</span></div><div class="coTrio">'+hid.map(x=>cell(x)).join('')+'</div></div>':'')+'</section>'
 }

 function readForm(){
  const f=s.form,n=(id,old)=>{const v=$(id)?.valueAsNumber;return Number.isFinite(v)?v:old};
  Object.assign(f,{seed:n('coSeed',f.seed),triplets:n('coSets',f.triplets),hidden:n('coHidden',f.hidden),base:n('coBase',f.base),revise:n('coRevise',f.revise),preserve:n('coPreserve',f.preserve),abstain:n('coAbstain',f.abstain),
   level:$('coLevel').value,route:$('coRoute').value,objects:$('coObjects').value,audit:$('coAudit').checked})
 }
 function paint(){
  const step=s.editing||!s.plan?1:s.order?.complete?3:2;
  const arena=s.arenaModel&&!s.editing;
  panel.innerHTML=(arena?
   heading('Arena stress retest',models[s.arenaModel]+' · '+s.plan.scenes+' fresh scenes · '+(s.plan.route?routeName[s.plan.route]:'Both questions'),btn('coStress','Back to stress test','back')) :
   heading('Camera test bench','',btn('coStudy','Browse tests','camera')))+
   '<ol class="coSteps">'+['Configure','Verify scenes','Evaluate a model'].map((x,i)=>'<li class="'+(i+1<step?'done':i+1===step?'now':'')+'"><b>'+(i+1)+'</b>'+x+'</li>').join('')+'</ol>'+
   orderCard()+(s.editing?'':(arena?modelCard()+productionCard()+deliveryCard():productionCard()+deliveryCard()+modelCard())+setsCard());
  if(arena)on('coStress',()=>go('stress'));
  else on('coStudy',()=>ui.study());
  if($('coEdit'))on('coEdit',()=>{s.editing=true;paint()});
  if($('coStart')){
   bindExample();
   enhanceSetup(panel);
   mountComparison(panel,ui);
   function update(){
    readForm();
    const {plan,error}=draft(),invalid=panel.querySelector('.setup input[type=number]:invalid');
    $('size').textContent=plan&&!invalid?num(plan.scenes)+' scenes':'';
    $('batchMath').textContent=plan&&!invalid?plan.triplets+' sets × 3 scenes + '+plan.hidden+' hidden = '+plan.scenes+' scenes':'';
    $('formWarning').textContent=invalid?'Check the value for '+invalid.labels[0].firstChild.textContent+'.':error||'';
    $('coStart').disabled=s.running||!!s.testing||!!error||!!invalid;
    return plan
   }
   panel.querySelectorAll('.setup input,.setup select').forEach(el=>{el.required=el.type==='number';el.oninput=el.onchange=update});
   update();
   on('coStart',()=>{
    const plan=update();if(!plan||$('coStart').disabled)return;
    if(offline)return saveBlob('camera-plan-'+plan.seed+'.json',JSON.stringify({settings:settings(),thresholds:bars(),requests:plan.chunks.map(c=>c.body)},null,2),'application/json');
    begin(plan)
   });
   if($('coCancel'))on('coCancel',()=>{s.editing=false;paint()})
  }
  if($('coStop'))on('coStop',()=>{if(!s.arenaModel&&Date.now()-(s.guard||0)<700)return;s.stop=true;paint()});
  if($('coResume'))on('coResume',()=>{s.guard=Date.now();produce()});
  if($('coBlind')){on('coBlind',()=>download('blind'));on('coPrivate',()=>download('private'));on('coCert',()=>{modal('Batch certificate','<style>'+certificateCSS+'</style><div class="coCertView">'+certificateBody(certificate(s.order,s.files||[],s.issued,'public'))+'</div>'+btn('coCertSave','Download certificate','download'),true);on('coCertSave',()=>saveBlob('certificate-'+(s.fingerprint||'order').slice(0,8)+'.html',certificatePage(certificate(s.order,s.files||[],s.issued,'public')),'text/html'))})}
  if($('coModel')){
   $('coModel').onchange=()=>{s.model=$('coModel').value;if(Object.keys(s.runs[s.model]?.answers||{}).length)use(s.model);paint()};
   const done=k=>s.order.scenes.every(x=>x.key in (s.runs[k]?.answers||{}));
   $('coDuel').disabled=$('coLive').disabled=$('coImport').disabled=!!s.testing||offline;
   if(done(s.model))$('coLive').disabled=true;
   if(duel.every(done))$('coDuel').disabled=true;
   if($('coHalt'))on('coHalt',()=>{s.testing.stop=true;$('coHalt').disabled=true;$('coHalt').textContent='Stopping…'});
   on('coLive',()=>testLive([s.model]));
   on('coDuel',()=>testLive(duel));
   const shown=runList();// rows stay clickable during a test, when a run can gain its first answers after this paint
   for(const el of panel.querySelectorAll('[data-run]'))el.onclick=()=>{use(shown[+el.dataset.run]);paint()};
   for(const el of panel.querySelectorAll('[data-cc="missed"]'))el.onclick=()=>{s.filter='missed';paint();$('coSets').scrollIntoView({behavior:'smooth'})};
   on('coImport',()=>{if(Date.now()-(s.guard||0)>700)$('coUpload').click()});
   $('coUpload').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';if(!file)return;
    try{
     if(file.size>4000000)throw Error('Choose a predictions file under 4 MB.');
     const read=readPredictions(s.order,await file.text());
     const key='Imported · '+file.name;s.runs[key]={answers:read.answers,replies:{}};use(key);s.testError='';
     paint();report('Scored '+read.supplied+' rows.'+(read.missing?' '+read.missing+' missing rows count as misses.':''))
    }catch(err){report(err.message)}
   };
   if($('coClear'))on('coClear',()=>{s.guard=Date.now();delete s.runs[s.source];const rest=runList();if(rest.length)use(rest[rest.length-1]);else{s.answers={};s.replies={};s.source=''}s.testError='';paint()});
   if($('coScore'))on('coScore',()=>saveBlob('PRIVATE-scorecard-'+(s.fingerprint||String(s.plan.seed)).slice(0,8)+'.json',JSON.stringify(scorecard(),null,2),'application/json'));
   if($('coReorder'))on('coReorder',()=>{
    const next=reorder(s.order,scoreOrder(s.order,s.answers));
    Object.assign(s.form,{seed:next.seed,triplets:next.triplets,hidden:next.hidden,route:next.route,level:next.tiers.length===1?String(next.tiers[0]):next.tiers.length?String(next.tiers[next.tiers.length-1]):s.form.level});
    s.editing=true;paint();window.scrollTo(0,0);report('Settings now target the '+next.missed+' missed scenes with a new seed. Review them, then start production.')
   });
   if($('coMissed'))on('coMissed',()=>{s.filter='missed';paint();$('coSets').scrollIntoView({behavior:'smooth'})})
  }
  if($('coAll')){$('coAll').setAttribute('aria-pressed',s.filter!=='missed');$('coOnlyMissed').setAttribute('aria-pressed',s.filter==='missed');on('coAll',()=>{s.filter='all';paint()});on('coOnlyMissed',()=>{s.filter='missed';paint()})}
  for(const el of panel.querySelectorAll('[data-scene]'))el.onclick=()=>sceneDialog(s.order.scenes[+el.dataset.scene])
 }
 s.repaint=paint;
 s.startArena=(plan,model)=>{
  const {seed,triplets,hidden,route,objects,audit,tiers}=plan;
  Object.assign(s.form,{seed,triplets,hidden,route,objects,audit,level:tiers.length===1?String(tiers[0]):tiers.length===5?'sweep':'mixed'});
  s.model=model;
  begin(plan,model)
 };
 paint()
}

const certificateCSS='.cert{font:14px/1.5 "Segoe UI",system-ui,sans-serif;color:#17272f;max-width:820px;margin:0 auto}.cert h1{font-size:22px;margin:0 0 2px}.cert h2{font-size:14px;margin:22px 0 6px;text-transform:uppercase;letter-spacing:.06em;color:#4c5a60}.cert .stamp{display:inline-block;padding:3px 10px;border-radius:6px;font-weight:700;background:#e4f5ed;color:#046e55}.cert .stamp.held{background:#fff0dc;color:#95460b}.cert table{border-collapse:collapse;width:100%}.cert th{width:34%}.cert td,.cert th{text-align:left;padding:5px 10px 5px 0;border-bottom:1px solid #e1e5e7;vertical-align:top}.cert code,.cert pre{font:12px Consolas,monospace;overflow-wrap:anywhere;white-space:pre-wrap}.cert small{color:#607078}';
function certificateBody(c){
 const e=x=>String(x??'—').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 const rows=list=>'<table>'+list.map(([k,v])=>'<tr><th>'+e(k)+'</th><td>'+v+'</td></tr>').join('')+'</table>';
 const v=c.verification,p=c.production;
 return '<div class="cert"><h1>Batch certificate</h1><p><span class="stamp'+(c.status==='VERIFIED'?'':' held')+'">'+e(c.status)+'</span> &nbsp; PhysioLogic-3D robot camera tests · issued '+e(c.issued)+'</p>'+((c.held_reasons||[]).length?'<p>'+c.held_reasons.map(e).join('<br>')+'</p>':'')+
  '<h2>Order</h2>'+rows([['Order fingerprint','<code>'+e(c.order.fingerprint)+'</code>'],...(c.order.seed==null?[]:[['Seed',e(c.order.seed)]]),['Scenes',e(c.order.scenes)+' · '+e(c.order.sets_of_three)+' sets of three and '+e(c.order.hidden_scenes)+' hidden-marker scenes'],['Difficulty tiers',c.order.tiers.length?e(c.order.tiers.join(', ')):'Mixed'],['Question',e(c.order.question)],['Objects',e(c.order.objects)]])+
  '<h2>Production</h2>'+rows([['Renderer requests',e(p.requests.length)],['Layouts tried',e(p.attempts)+' · '+e(p.accepted)+' kept · '+e(p.rejected_attempts)+' rejected attempts'],['Rejection reasons',e(Object.entries(p.rejection_reasons).map(([k,n])=>k+' × '+n).join(', ')||'None')],['Renderer time',e(p.renderer_seconds)+' s']])+
  '<h2>Verification of the answers</h2>'+rows([['Checks',e(v.checks_passed)+' passed · '+e(v.checks_failed)+' failed · '+e(v.not_applicable)+' not applicable'],
   ...Object.entries(v.by_gate).sort().map(([g,n])=>[g+' · '+({G1:'physics replay at two time steps',G2:'re-measured from depth and masks',G3:'markers visible',G4:'margin from a tie',G5:'answer balance, reported only',G6:'set integrity',G7:'checker self-test, counted below'}[g]||'check'),e(n.passed)+' passed · '+e(n.failed)+' failed'+(n.notApplicable?' · '+e(n.notApplicable)+' not applicable':'')]),
   ['Checker self-test',v.planted_mistakes?e(v.planted_mistakes.caught)+' of '+e(v.planted_mistakes.planted)+' planted mistakes caught, on request seed '+e(v.planted_mistakes.on_request_seed):'Not run for this order'],
   ['Closest call',v.closest_call_mm==null?'—':e(v.closest_call_mm.toFixed(2))+' mm · median '+e(v.median_margin_mm.toFixed(2))+' mm · scenes under '+e(v.rejection_floor_mm)+' mm are rejected']])+
  '<h2>Fairness of the test</h2>'+rows([['Answer counts',e(Object.entries(c.fairness.answer_counts).map(([k,n])=>k+' × '+n).join(', '))],['Guessing baseline · one fixed reply',e(c.fairness.constant_answer_ceiling_percent)+'%'],['Guessing baseline · one fixed reply per question',e(c.fairness.per_question_constant_ceiling_percent)+'% · '+e(c.fairness.note)],
   ['Blind kit scan',c.fairness.public_kit_leak_check.passed?'Passed · '+e(c.fairness.public_kit_leak_check.rows)+' rows carry only an ID, an image, a question and choices':e(c.fairness.public_kit_leak_check.findings.join(' '))]])+
  '<h2>Files · SHA-256</h2>'+(c.files.length?'<table>'+c.files.map(f=>'<tr><td><code>'+e(f.name)+'</code></td><td><code>'+e(f.sha256)+'</code></td><td>'+e(f.bytes)+' B</td></tr>').join('')+'</table>':'<p>Hashes were unavailable in this browser.</p>')+
  '<h2>Rebuild this order</h2>'+(c.reproduce.length?'<pre>'+c.reproduce.map(e).join('\n')+'</pre>':'<p>Kept in the private certificate.</p>')+'<h2>Scope</h2><p>'+e(c.scope)+'</p></div>'
}
function certificatePage(c){
 return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Batch certificate · order '+(c.order.fingerprint||'')+'</title><style>body{margin:32px}'+certificateCSS+'</style>'+certificateBody(c)+'</html>'
}
