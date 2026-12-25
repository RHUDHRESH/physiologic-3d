const $=id=>document.getElementById(id),main=$('main'),dialog=$('dialog');
const {preset,families,tasks,path,validate}=modules.engine,{saveBlob,plan}=modules.delivery,core=modules['desk-core'];
const layouts={warehouse:'Warehouse',inspection:'Inspection',sorting:'Sorting floor',assembly:'Assembly line',blank:'Empty floor',custom:'Custom layout'};
const modes={targeted:'Targeted',standard:'Standard',counterfactual:'Counterfactual pairs',multi:'Multi-task',variation:'Parameter variation'};
const formats={jsonl:'JSONL + SVG',png:'JSONL + PNG',csv:'CSV + SVG',json:'JSON + SVG',hf:'Hugging Face ImageFolder'};
const objectives={evaluate:'Evaluate a model',train:'Train a model',review:'Human review',stress:'Stress test'};
const defaults={evaluate:['targeted','jsonl'],train:['variation','hf'],review:['multi','csv'],stress:['counterfactual','png']};
const paths={sliders:'M3 7h5m4 0h9M3 17h10m4 0h4M8 4v6h4V4zM13 14v6h4v-6z',layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',db:'M3 6a9 3.5 0 1 0 18 0 9 3.5 0 1 0-18 0v12c0 5 18 5 18 0V6M3 12c0 5 18 5 18 0',device:'M2 4h20v13H2zM8 21h8m-4 0v-4',plus:'M12 4v16M4 12h16',more:'M5 12a1 1 0 1 0 0 .01M12 12a1 1 0 1 0 0 .01M19 12a1 1 0 1 0 0 .01',right:'m9 6 6 6-6 6',next:'M4 12h16m-7-7 7 7-7 7',edit:'M4 16 16 4q2-2 4 0t0 4L8 20l-5 1zm10-10 4 4',close:'M5 5l14 14M5 19 19 5',cube:'m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10',grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',rotate:'M20 10a8 8 0 1 0-2 8M20 4v6h-6',doc:'M5 3h10l4 4v14H5zM9 11h6m-6 5h6',download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',upload:'M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5',play:'m6 4 14 8-14 8z',back:'M20 12H4m7-7-7 7 7 7',check:'m4 12 5 5 11-11',lock:'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3',list:'M4 5h16M4 12h16M4 19h16'};
function icon(id){return '<svg class="ic" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[id]+'"/></svg>'}
document.querySelectorAll('[data-icon]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)));
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const btn=(id,label,ic='',cls='')=>'<button id="'+id+'" class="'+cls+'">'+(ic?icon(ic):'')+label+'</button>';
const tool=(id,label,ic)=>'<button id="'+id+'" title="'+label+'" aria-label="'+label+'">'+icon(ic)+'</button>';
const on=(id,fn)=>$(id).onclick=fn;
const field=(label,input)=>'<label class="field">'+label+input+'</label>';
const select=(id,label,options,value)=>field(label,'<select id="'+id+'">'+Object.entries(options).map(([key,text])=>'<option value="'+esc(key)+'"'+(key===value?' selected':'')+'>'+esc(text)+'</option>').join('')+'</select>');
const input=(id,label,value,min,max,step=1)=>field(label,'<input id="'+id+'" value="'+esc(value)+'" '+(min==null?'maxlength="'+max+'"':'type="number" min="'+min+'" max="'+max+'" step="'+step+'"')+'>');
const pair=(a,b)=>'<div class="pair">'+a+b+'</div>';
const info=(label,val)=>'<div class="row"><span>'+label+'</span><strong>'+esc(val)+'</strong></div>';
const num=x=>x.toLocaleString('en-US');
const multi=s=>['multi','variation'].includes(s.mode);
const qty=s=>s.count*(multi(s)?7:s.mode==='counterfactual'?2:1);
const copy=x=>JSON.parse(JSON.stringify(x));
let serial=0;
function scene(w,turn=0,trail=[]){
 const prefix='w'+(++serial)+'_';
 return modules.scene.scene(w,turn,trail).replace(/(id="|href="#|url\(#)([\w-]+)/g,(_,lead,key)=>lead+prefix+key)
}
let toastTimer;
function report(text){
 if(dialog.open){$('notice').textContent=text;return}
 clearTimeout(toastTimer);$('toast').textContent=text;$('toast').hidden=false;
 toastTimer=setTimeout(()=>$('toast').hidden=true,6500)
}
function modal(title,body,wide=false,lock=false){
 dialog.className=wide?'wide':'';
 dialog.innerHTML='<div class="dialogtop row"><h2 id="dialogTitle">'+esc(title)+'</h2>'+(lock?'':tool('close','Close','close'))+'</div><div class="pad stack">'+body+'<div role="alert" id="notice"></div></div>';
 dialog.oncancel=e=>{if(lock)e.preventDefault()};
 if(!lock)on('close',()=>dialog.close());
 if(!dialog.open)dialog.showModal()
}
const db=createWorkspaceDB(msg=>{$('storage').textContent='Session only';report(msg)});
const starters=[['Warehouse navigation','warehouse','route','targeted'],['Visual inspection','inspection','visibility','counterfactual'],['Assembly tasks','assembly','distance','variation']];
function fresh(i=0){
 const [name,p, family,mode]=starters[i];
 return {name,autoName:true,parent:null,spec:{family,mode,preset:p,world:preset(p),brief:'',purpose:'evaluate',count:100,batch:100,seed:'42',maxMajority:70,minYield:100,target:85,cost:null,format:'jsonl'}}
}
function syncName(){
 if(!draft.autoName)return;
 const s=draft.spec;
 draft.name=starters.find(([,p,f])=>s.preset===p&&s.family===f)?.[0]||layouts[s.preset]+' · '+families[s.family];
}
let draft=fresh(),current=null,entries=[],screen='settings',busy=false;
function remember(){return db.saveDraft(copy(draft))}
async function refresh(){entries=await db.list();$('count').textContent=entries.length||''}
function heading(title,sub,actions,extra=''){
 return '<div class="title"><div><div class="line"><h1>'+esc(title)+'</h1>'+extra+'</div>'+(sub?'<p class="sub">'+esc(sub)+'</p>':'')+'</div><div class="actions">'+actions+'</div></div>'
}
let sensorMode=['#sensors','#order'].includes(location.hash), authorMode=!sensorMode&&location.hash!=='#floor';
const vision=visionStudio();
const labApp=sensorLab();
function setStudio(useSensors,author=false){
 if(busy)return;
 authorMode=author;sensorMode=useSensors;
 history.replaceState(null,'',authorMode?'#create':sensorMode?'#sensors':'#floor');
}
function go(dest){
 if(busy)return;
 $('toast').hidden=true;
 screen=dest;
 for(const el of document.querySelectorAll('nav button'))el.setAttribute('aria-current',el.id===dest?'page':'false');
 $('crumb').innerHTML='<div class="seg labSwitch">'+btn('modeVision','Test builder')+btn('modeSensors','Cameras')+btn('modeGrid','Floors')+'</div>';
 $('count').hidden=sensorMode||authorMode;
 $('modeVision').setAttribute('aria-pressed',authorMode);
 on('modeVision',()=>{setStudio(false,true);go('settings')});
 $('modeSensors').setAttribute('aria-pressed',sensorMode);
 $('modeGrid').setAttribute('aria-pressed',!sensorMode&&!authorMode);
 on('modeSensors',()=>{setStudio(true);go('settings')});
 on('modeGrid',()=>{setStudio(false);go('settings')});
 on('new',()=>vision.create());
 window.scrollTo(0,0);
 if(authorMode)return vision.render(dest);
 main.innerHTML='';
 if(sensorMode)return labApp.render(dest);
 if(dest==='settings')settings();else if(dest==='generate')generation();else library()
}
for(const id of ['settings','generate','data'])on(id,()=>{
 if(id==='settings'&&authorMode)return vision.create();
 go(id)
});
function start(next,dest='settings'){if(sensorMode||authorMode)setStudio(false);draft=next;remember();go(dest)}
function nameDialog(){
 modal('Rename draft',input('name','Dataset name',draft.name,null,80)+btn('confirmName','Save name','','primary'));
 $('name').placeholder='e.g. Forklift clearance';$('name').select();
 $('name').onkeydown=e=>{if(e.key==='Enter')$('confirmName').click()};
 on('confirmName',()=>{draft.autoName=!$('name').value.trim();draft.name=$('name').value.trim()||draft.name;syncName();dialog.close();start(draft)})
}

function briefDialog(create){
 const setup=create?input('name','Dataset name (optional)','',null,80)+select('starter','Template',Object.fromEntries(starters.map(([name],i)=>[i,name])),'0'):'';
 modal(create?'New dataset':'Describe your task',setup+'<p class="muted">Use keywords for the scene, task, volume, seed and format. Review the matched settings before applying them.</p>'+field('Customer request'+(create?' (optional)':''),'<textarea id="request" rows="3" maxlength="600" placeholder="50 paired inspection visibility problems, seed 42, PNG">'+esc(create?'':draft.spec.brief)+'</textarea>')+btn('example','Try an inspection request')+'<div id="match" class="note"></div>'+btn('apply',create?'Create draft':'Apply settings','check','primary'));
 const read=()=>{const empty=create&&!$('request').value.trim(),r=modules.brief.interpretBrief($('request').value);$('match').textContent=empty?'This replaces your current draft. Completed runs stay in Data.':[...r.matched,...r.warnings].join(' · ')||'No matches yet';$('apply').disabled=!empty&&!r.matched.length;return r};
 $('request').oninput=read;read();on('example',()=>{$('request').value='50 paired inspection visibility problems for model evaluation, seed 42, batch size 25, PNG';read()});
 on('apply',()=>{try{
  const {patch,robot}=read(),next=create?fresh(+$('starter').value):draft,s=copy(next.spec);
  if(patch.purpose&&patch.purpose!==s.purpose)[s.mode,s.format]=defaults[patch.purpose];
  if(patch.preset&&patch.preset!==s.preset)s.world=preset(patch.preset);
  Object.assign(s,patch);s.brief=$('request').value;
  if(robot!==undefined)s.world.robot=robot;
  if(multi(s)&&patch.family&&!patch.mode)s.mode='standard';
  core.validateOrder(s);
  if(create&&$('name').value.trim()){next.name=$('name').value.trim();next.autoName=false}
  draft=next;draft.spec=s;draft.cover=undefined;syncName();dialog.close();start(draft);report('Applied settings for '+num(qty(s))+' questions')
 }catch(e){report(e.message)}})
}
function layoutEditor(){
 let w=copy(draft.spec.world),history=[],tool='walls';
 modal('Edit layout','<div class="split"><div class="stack"><div class="row"><div class="seg">'+btn('walls','Obstacles')+btn('start','Start')+btn('goal','Goal')+'</div>'+btn('undo','Undo')+'</div><div id="map" class="gridmap"></div><small>Click a cell to toggle a wall or move the selected marker.</small></div><div class="stack">'+
 pair(input('width','Columns',w.width,2,40),input('height','Rows',w.height,2,40))+pair(input('robot','Robot side',w.robot,1,40),input('cell','Meters / cell',w.cell,.001,100,.001))+pair(input('pw','Pallet width',w.pallet[0],1,40),input('ph','Pallet length',w.pallet[1],1,40))+'<small>Dimensions are in cells. Shrinking the grid trims walls and moves markers inside.</small>'+btn('clear','Clear obstacles')+btn('done','Apply layout','check','primary')+'</div></div>',true);
 const value=id=>$(id).valueAsNumber;
 function paint(){
  const area=$('map');area.style.width='min(100%,'+(w.width*32)+'px)';area.style.gridTemplateColumns='repeat('+w.width+',1fr)';
  for(const k of ['walls','start','goal'])$(k).setAttribute('aria-pressed',k===tool);
  const walls=new Set(w.walls.map(String)),cells=[];
  for(let y=0;y<w.height;y++)for(let x=0;x<w.width;x++){
   const inFoot=([a,b])=>x>=a&&x<a+w.robot&&y>=b&&y<b+w.robot;
   const kind=inFoot(w.start)?'start':inFoot(w.goal)?'goal':walls.has(x+','+y)?'wall':'';
   cells.push('<button data-x="'+x+'" data-y="'+y+'" aria-label="'+(kind||'Floor')+' '+x+','+y+'" class="'+kind+'">'+(w.width>22?'':kind==='start'?'S':kind==='goal'?'G':'')+'</button>')
  }
  area.innerHTML=cells.join('');$('undo').disabled=!history.length;$('notice').textContent=validate(w).join(' ')
 }
 function resize(){
  if(!['width','height','robot','cell','pw','ph'].every(id=>Number.isFinite(value(id))&&$(id).checkValidity())){report('Enter valid dimensions and scale.');return false}
  const width=value('width'),height=value('height'),robot=value('robot');
  if(robot>Math.min(width,height)){report('Robot exceeds the grid.');return false}
  const constrain=([x,y])=>[Math.min(x,width-robot),Math.min(y,height-robot)];
  w={width,height,robot,start:constrain(w.start),goal:constrain(w.goal),cell:value('cell'),pallet:[value('pw'),value('ph')],walls:w.walls.filter(([x,y])=>x<width&&y<height)};
  paint();return true
 }
 for(const el of dialog.querySelectorAll('input'))el.onchange=()=>{history=[];resize()};
 for(const k of ['walls','start','goal'])on(k,()=>{tool=k;paint()});
 on('map',e=>{const b=e.target.dataset;if(!b.x)return;history.push(copy(w));const xy=[+b.x,+b.y];
 if(tool!=='walls')w[tool]=xy;
 else {const i=w.walls.findIndex(p=>String(p)===String(xy));if(i===-1)w.walls.push(xy);else w.walls.splice(i,1)}
 paint()});
 on('clear',()=>{history.push(copy(w));w.walls=[];paint()});on('undo',()=>{if(history.length)w=history.pop();paint()});
 on('done',()=>{if(!resize()||validate(w).length)return;draft.spec.world=w;draft.spec.preset='custom';draft.cover=undefined;dialog.close();remember();settings()});paint()
}
const modeHelp={targeted:'Find single-cell changes that alter the answer and sample both outcomes.',standard:'Keep the robot and endpoints fixed while varying obstacles.',counterfactual:'Create two layouts per pair. One obstacle changes the answer.',multi:'Ask all seven questions about each new obstacle layout.',variation:'Vary scale, endpoints and dimensions across all seven task types.'};
function generation(){
 const s=draft.spec;
 main.innerHTML=heading(draft.name,'Configure your run',btn('back','Settings','back')+btn('recipe','Save recipe','download'))+
 '<div class="split"><section class="stack">'+
 '<div id="orderFields" class="box pad stack"><h2>Generation settings</h2>'+select('mode','Generation strategy',modes,s.mode)+'<p class="note" id="hint"></p>'+
 pair(input('units','<span id="unitLabel">Environments</span>',s.count,1,1000),input('batch','Batch size',s.batch,1,1000))+
 pair(input('seed','Random seed',s.seed,null,60),select('format','Output format',formats,s.format))+'<div id="qtyRange" class="stack">'+rangeRow('volumeDial','Quantity',1,1000,s.count)+rangeRow('budgetDial','Obstacle edit budget',1,100,s.editBudget??Math.min(100,Math.max(3,Math.ceil((s.world.width*s.world.height-2*s.world.robot**2)/12))),' cells')+'<small>Maximum random wall changes per candidate before targeted or paired edits.</small></div></div><div id="strip"></div>'+ 
 '<details class="box pad"><summary>Quality thresholds &amp; cost</summary><div class="stack">'+
 pair(input('minYield','Minimum delivery (%)',s.minYield,1,100),input('maxMajority','Max. answer share (%)',s.maxMajority,1,100))+
 pair(input('target','Model accuracy goal (%)',s.target,0,100),input('cost','Machine rate (USD/hour, optional)',s.cost,0,1e9,'any'))+
 '<small>Each task family must meet the answer share limit. The model goal applies when scoring predictions.</small></div></details></section>'+
 '<section class="box pad stack"><div class="row"><h2>Run summary</h2><span class="pill grey">Local</span></div><div class="art" id="runArt">'+scene(s.world)+'</div><div id="summary" class="summary"></div><div class="rule row"><span>Planned questions</span><b class="large" id="total"></b></div>'+btn('run','Generate dataset','play','primary')+'</section></div>';
 on('back',()=>go('settings'));on('recipe',()=>downloadRecipe(s));
 function update(){
  const fields=Array.from(main.querySelectorAll('input:not([type=range])'));
  const valid=fields.every(el=>el.checkValidity()&&(el.id==='cost'||el.value.trim()));
  $('run').disabled=$('recipe').disabled=!valid;
  $('unitLabel').textContent=$('mode').value==='counterfactual'?'Pairs':'Environments';
  $('hint').textContent=modeHelp[$('mode').value];
  if(!valid){$('strip').replaceWith(Object.assign(document.createElement('div'),{id:'strip'}));$('total').textContent='—';$('summary').textContent='Check your inputs. Quantity and batch size must be between 1 and 1,000.';return}
  for(const el of main.querySelectorAll('input:not([type=range]),select'))s[el.id==='units'?'count':el.id]=el.type==='number'?(el.value===''?null:el.valueAsNumber):el.value;
  $('total').textContent=num(qty(s));$('summary').innerHTML=info('Environment',layouts[s.preset])+info('Objective',objectives[s.purpose])+info('Tasks',multi(s)?'All seven families':families[s.family])+info('Batches',Math.ceil(s.count/s.batch))+info('Max. answer share',s.maxMajority+'%');
  $('volumeDial').value=s.count;
  for(const el of main.querySelectorAll('input[type=range]'))el.style.setProperty('--fill',(el.value-el.min)/(el.max-el.min)*100+'%');
  mountStrip($('strip'),s,{scene,plan,report});remember()
 }
 for(const el of main.querySelectorAll('input:not([type=range]),select'))el.oninput=update;
 $('volumeDial').oninput=()=>{$('units').value=$('volumeDial').value;update()};
 $('budgetDial').oninput=()=>{s.editBudget=+$('budgetDial').value;$('budgetDialValue').textContent=s.editBudget+' cells';update()};
 update();on('run',()=>produce())
}
async function execute(data){
 let worker,url,cancel=false;
 const make=data.op==='make';
 modal(make?'Generating dataset':data.op==='patch'?'Testing a revised batch':'Packaging files','<p id="status" aria-live="polite">Preparing '+num(qty(data.spec))+' questions…</p><div id="jobThumb" class="art"></div><progress id="progress"></progress>'+(make?btn('stop','Stop generation'):''),false,true);
 busy=true;
 function progress(p){if(p.last&&p.index%Math.max(1,Math.ceil(p.batches/20))===0)$('jobThumb').innerHTML=scene(p.last.world);$('progress').value=p.index/p.batches;$('status').textContent='Batch '+p.index+' of '+p.batches+' · '+num(p.rows)+' layouts · '+num(p.rejected)+' rejected · '+(p.elapsed/1000).toFixed(2)+' s'}
 if(make)on('stop',()=>{cancel=true;worker?.postMessage({stop:true});$('stop').disabled=true;$('stop').textContent='Stopping after this batch…'});
 try{
  url=URL.createObjectURL(new Blob([workerCode],{type:'text/javascript'}));
  try{worker=new Worker(url)}catch{}
  if(!worker){
   if(data.op==='robotics')return modules.zip.zipStore(modules.robotics.roboticsFiles(data.run));
   if(make)return await core.manufacture(data.spec,progress,()=>cancel);
   return data.op==='patch'?modules.quality.patchOrder(data.run,data.spec):modules.fulfill.fulfillment(data.run,data.spec,data.report,data.op)
  }
  return await new Promise((resolve,reject)=>{
   worker.onerror=e=>reject(Error(e.message||'Worker failed to start. Try START-FACTORY.cmd.'));
   worker.onmessage=({data:d})=>{if(d.progress)progress(d.progress);else if(d.error)reject(Error(d.error));else if(cancel)reject(Error('Generation stopped.'));else resolve(d.result)};
   worker.postMessage(data)
  })
 }finally{worker?.terminate();if(url)URL.revokeObjectURL(url);dialog.close();busy=false}
}
function gate(run,spec){
 const q=modules.quality.inspectQuality(run,spec);
 const audit=modules.validation.validateRun(run,spec);
 q.checks=audit.checks;q.eligible=q.eligible&&audit.ok;
 return q
}
async function produce(old=null){
 if(busy)return;
 try{
  const spec=copy(old?old.spec:draft.spec),name=old?old.name:draft.name,parent=old?old.id:draft.parent;
  core.validateOrder(spec);
  const result=await execute(old?{op:'patch',run:old.run,spec}:{op:'make',spec});
  const {run}=result;
  if(old){if(run.recipe.mode!=='targeted'||!modules.quality.inspectQuality(run,spec).eligible){report(result.reason);return}
   Object.assign(spec,{mode:'targeted',family:run.recipe.family,batch:spec.count})}
  const quality=gate(run,spec);
  const entry={spec,run,quality,name,parent,created:Date.now(),id:crypto.getRandomValues(new Uint32Array(4)).join('-'),scores:[],note:result.reason||''};
  await db.save(entry);await refresh();await show(entry.id,old||!quality.eligible?'checks':'questions')
 }catch(e){report(e.message)}
}
const badge=ok=>'<span class="pill '+(ok?'':'hold')+'">'+(ok?icon('check')+'Passed':'On hold')+'</span>';
const date=ts=>new Date(ts).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'});
function library(){
 current=null;
 main.innerHTML=heading('Datasets',entries.length?num(entries.length)+' saved runs in this browser':'Review and export generated questions.',btn('return','Continue draft','next','primary'));
 on('return',()=>go('generate'));
 if(!entries.length){
  main.insertAdjacentHTML('beforeend','<section class="box empty">'+scene(draft.spec.world)+'<h2>Your first dataset starts here</h2><p class="muted">Generate your draft to inspect answers, score predictions and export files.</p>'+btn('first','Generate '+num(qty(draft.spec))+' questions','play','primary')+'</section>');
  on('first',()=>produce());return
 }
 main.insertAdjacentHTML('beforeend','<div class="stack"><input id="search" aria-label="Search datasets" placeholder="Search by name, task or environment"><section class="box library" id="results"></section></div>');
 function draw(){
  const list=entries.filter(({name,spec:s})=>[name,layouts[s.preset],multi(s)?'All seven families':families[s.family],modes[s.mode]].join(' ').toLowerCase().includes($('search').value.toLowerCase()));
  $('results').innerHTML=list.map((e,i)=>'<button id="item'+i+'"><span><b>'+esc(e.name)+'</b><small>'+date(e.created)+(e.parent?' · Revision':'')+'</small></span><span>'+num(e.total)+' questions<small>'+esc(modes[e.spec.mode])+'</small></span><small>'+esc(layouts[e.spec.preset])+'</small>'+badge(e.eligible)+icon('right')+'</button>').join('')||'<p class="pad">No matching datasets</p>';
  list.forEach((e,i)=>on('item'+i,()=>show(e.id,e.eligible?'questions':'checks')))
 }
 $('search').oninput=draw;draw()
}
function revise(entry,world,family){
 const spec=copy(entry.spec);
 if(world)Object.assign(spec,{preset:'custom',world:copy(world),mode:'targeted',purpose:'stress',seed:spec.seed.slice(0,53)+'-focus',family});
 start({name:entry.name,parent:entry.id,spec});report(world?'Draft based on the missed question. Review the scene before generating.':'Created a draft from this run.')
}
async function show(id,tab){
 const entry=await db.get(id);
 if(!entry){go('data');report('Dataset unavailable in this browser.');return}
 const previous=entry.parent?await db.get(entry.parent):null;
 go('data');current=entry;entry.quality=gate(entry.run,entry.spec);
 const {quality:q,run,spec:s}=entry;
 const metrics=[['Questions',num(q.total)],['Verified',num(q.verified)],['Rejected attempts',num(run.rejected.length)],['Questions / sec',run.elapsedMs>0?num(Math.round(q.total*1000/run.elapsedMs)):'—']];
 main.innerHTML=heading(entry.name,date(entry.created)+' · '+layouts[s.preset]+' · '+modes[s.mode],btn('history','All runs','list')+btn('revise','New version','plus')+btn('deliver','Export','download','primary'),badge(q.eligible))+
 (previous?'<div class="note row"><span>Based on '+esc(previous.name)+' · '+date(previous.created)+'</span>'+btn('parent','View previous','back','ghost green')+'</div>':'')+
 '<div class="box metrics">'+metrics.map(([k,v])=>'<div><small>'+k+'</small><b>'+v+'</b></div>').join('')+'</div>'+
 '<div class="tabs">'+Object.entries({questions:'Questions',checks:'Quality',analytics:'Analytics',evaluate:'Model test',export:'Export'}).map(([k,v])=>btn(k,v)).join('')+'</div><div id="pane"></div>';
 on('history',()=>go('data'));on('revise',()=>revise(entry));on('deliver',()=>open('export'));
 if(previous)on('parent',()=>show(previous.id,'checks'));
 const ui={report,scene,plan,refresh:()=>open('evaluate'),previous,repair:()=>produce(entry),exportData:()=>open('export'),save:()=>db.save(entry),target:(w,f)=>revise(entry,w,f),inspect:i=>inspect(entry,i)};
 function open(section){
  for(const b of main.querySelectorAll('.tabs button'))b.setAttribute('aria-current',b.id===section?'page':'false');
  const pane=$('pane');pane.replaceChildren();
  if(section==='questions')renderExplorer(pane,entry,ui);
  if(section==='checks'){
   pane.innerHTML='<div id="checkPane"></div><div id="validation"></div>';renderChecks($('checkPane'),entry,ui);renderValidation($('validation'),entry,ui);
   const reasons=new Map();
   for(const r of run.rejected)reasons.set(r.reason,(reasons.get(r.reason)||0)+1);
   pane.insertAdjacentHTML('beforeend','<details class="box pad mini"><summary>Production log · '+num(run.recipe.batches.length)+' batches · '+num(run.rejected.length)+' rejected attempts</summary><div class="summary">'+
    [...reasons].map(([key,value])=>info(esc(key),value)).join('')+
    run.recipe.batches.map(b=>info('Batch '+b.index,b.accepted+'/'+b.requested+' accepted · '+b.rejected+' rejected · '+b.ms.toFixed(1)+' ms')).join('')+'</div></details>')
  }
  if(section==='analytics')renderInsights(pane,entry,ui);
  if(section==='evaluate'){pane.innerHTML='<div id="models"></div><div id="scoreTest"></div>';renderModelLab($('models'),entry,ui);renderEvaluation($('scoreTest'),entry,ui)}
  if(section==='export')delivery(pane,entry)
 }
 for(const b of main.querySelectorAll('.tabs button'))b.onclick=()=>open(b.id);
 open(tab)
}
function inspect(entry,i){
 const all=entry.run.rows.flatMap(row=>row.tasks.map(t=>({w:row.world,t})));
 const {w,t}=all[i];
 modal('Question '+(i+1)+' of '+num(all.length),'<div class="seg">'+btn('plan','Model input')+btn('visual','3D view')+'</div><div id="picture" class="art"></div><p>'+esc(t.question)+'</p><details><summary>Reference answer</summary><div class="note">'+esc(t.answer)+'</div></details><div class="row">'+btn('prev','Previous','back')+btn('svg','Save SVG','download')+btn('next','Next '+icon('next'))+'</div>',true);
 function paint(flat){$('plan').setAttribute('aria-pressed',flat);$('visual').setAttribute('aria-pressed',!flat);$('picture').innerHTML=flat?plan(w):scene(w)}
 paint(true);on('plan',()=>paint(true));on('visual',()=>paint(false));on('prev',()=>inspect(entry,i-1));on('next',()=>inspect(entry,i+1));$('prev').disabled=i===0;$('next').disabled=i===all.length-1;
 on('svg',()=>saveBlob(t.id+'.svg',plan(w),'image/svg+xml'))
}
function downloadRecipe(s){saveBlob('order-recipe.json',JSON.stringify(s,null,2),'application/json')}
function delivery(root,e){
 const {run,quality:q,spec:s}=e;
 root.innerHTML='<div class="stack">'+pair('<section class="box pad stack"><div class="row"><h2>Evaluation dataset</h2>'+badge(q.eligible)+'</div><p class="muted">Share the images, questions and blank prediction template. Answer keys are excluded.</p>'+select('exportFormat','File format',formats,s.format)+(q.eligible?btn('public','Download evaluation ZIP','download','primary'):'<p class="note">Resolve the quality hold before sharing this dataset.</p>'+btn('resolve','Review failed checks','next'))+'</section>',
 '<section class="box pad stack"><h2 class="line">'+icon('lock')+'Private audit</h2><p class="muted">Keep answers, source worlds, checks, settings and model scores with your evaluation team.</p>'+btn('private','Download private ZIP','download')+btn('pdf','Validation PDF','doc')+btn('recipe','Save recipe','doc')+'</section>')+
 '<section class="box pad stack"><h2>Robotics assets · Private</h2><p class="muted">Occupancy maps (PGM + YAML), pixel annotations (COCO), PNG plans and metric robot paths (JSONL). Geometric reference paths include answers. Validate on hardware before use.</p>'+btn('robotics','Download robotics ZIP','download')+'</section><section class="box pad stack"><h2>Run details</h2><div class="summary">'+info('Goal',objectives[s.purpose])+info('Task',multi(s)?'All seven families':families[s.family])+info('Seed',s.seed)+info('Batch size',s.batch)+info('Generated layouts',run.rows.length)+info('Generation time',(run.elapsedMs/1000).toFixed(3)+' s')+(s.cost!==null&&q.total?info('Estimated machine cost per 1,000 generated questions','$'+(s.cost*run.elapsedMs/3600/q.total).toPrecision(3)):'')+'</div><p class="muted">To score predictions, fill predictions-template.jsonl in the evaluation ZIP and import it under Model test.</p></section></div>';
 on('recipe',()=>downloadRecipe(s));
 on('pdf',()=>downloadReport(e));$('robotics').disabled=!q.eligible;on('robotics',()=>pack('robotics'));
 async function pack(kind){
  const spec={...s,format:$('exportFormat').value};
  if(kind!=='private'&&!gate(run,spec).eligible)return report('Quality checks failed.');
  try{
   const bytes=await execute({op:kind,run,spec,report:{...q,revision:e.id,parent:e.parent,note:e.note,modelScores:e.scores,modelRuns:e.modelRuns,validation:validationRecord(e)}});
   saveBlob((kind==='public'?'Evaluation-':kind==='robotics'?'PRIVATE-robotics-':'PRIVATE-')+e.id.slice(0,8)+'.zip',bytes,'application/zip')
  }catch(err){report(err.message)}
 }
 if(q.eligible)on('public',()=>pack('public'));else on('resolve',()=>$('checks').click());
 on('private',()=>pack('private'))
}
on('menu',()=>{
 modal('Workspace tools','<div class="stack listmenu">'+btn('save','Save draft recipe','download')+btn('load','Import recipe or layout','upload')+$('toolLinks').innerHTML+'</div><p class="muted">Runs and reviews are stored in this browser. Download the audit ZIP and reviews CSV to keep a copy outside this workspace.</p>');
 on('save',()=>{dialog.close();downloadRecipe(draft.spec)});on('load',()=>{dialog.close();$('upload').click()})
});
$('upload').onchange=async()=>{
 const file=$('upload').files[0];$('upload').value='';if(!file)return;
 try{
  if(file.size>2000000)throw Error('Choose a recipe or layout under 2 MB.');
  const obj=JSON.parse(await file.text()),s=obj.world?obj:{...draft.spec,preset:'custom',world:obj};
  core.validateOrder(s);
  if(typeof s.family!=='string'||!Object.hasOwn(layouts,s.preset))throw Error('Invalid recipe.');
  start({name:file.name.replace(/\.json$/i,'').slice(0,80)||'Imported dataset',spec:s,parent:null})
 }catch(e){report('Could not import. '+e.message)}
};
async function boot(){
 const saved=await db.readDraft();
 if(saved){try{core.validateOrder(saved.spec);draft=saved}catch{report('Saved draft was invalid. Opening a template.')}}
 await refresh();go(location.hash==='#order'?'generate':'settings')
}
boot();
