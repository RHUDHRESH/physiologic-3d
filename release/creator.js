// Template art is decorative. Every preview and label below comes from engine geometry.
const catalog=[
 ['Warehouse navigation','warehouse','route','targeted','Route feasibility'],
 ['Visual inspection','inspection','visibility','counterfactual','Paired sight lines'],
 ['Assembly floor','assembly','distance','variation','Seven task families'],
 ['Sorting lanes','sorting','groups','standard','Count obstacle groups'],
 ['Aisle clearance','custom','route','standard','Find the width limit'],
 ['Pallet placement','sorting','placement','counterfactual','Check the footprint']
];
function aisleWorld(side=2,gap=3){
 const w={...preset('blank'),width:16,height:12,robot:side,start:[1,4],goal:[11,4],walls:[]};
 for(let y=0;y<w.height;y++)if(y<4||y>=4+gap)w.walls.push([7,y]);
 return w
}
function templateDraft(i){
 if(i===6)return {...fresh(),name:'Untitled floor',spec:{...fresh().spec,world:preset('blank'),preset:'blank',mode:'standard'}};
 const [name,p,f,m]=catalog[i];
 return {...fresh(),name,cover:i,spec:{...fresh().spec,preset:p,family:f,mode:m,world:i===4?aisleWorld():preset(p)}}
}
function artwork(i){
 return '<span aria-hidden="true" class="cover" style="background-position:'+((i%3)*50)+'% '+(i<3?0:100)+'%"></span>'
}
function templateButton(i,prefix){
 const [name,,,,subtitle]=catalog[i];
 return '<button id="'+prefix+i+'" class="tile">'+artwork(i)+'<span><b>'+name+'</b><small>'+subtitle+'</small></span></button>'
}
function rangeRow(id,label,min,max,value,unit=''){
 return '<label class="dial"><span>'+label+'</span><output id="'+id+'Value">'+esc(value)+unit+'</output><input aria-label="'+label+'" id="'+id+'" type="range" min="'+min+'" max="'+max+'" step="1" value="'+value+'"></label>'
}
function bindSliders(root,d,paint){
 const s=d.spec,w=s.world,corridor=d.cover===4;
 let gap=corridor?w.height-w.walls.length:0;
 let sideMax=w.robot;
 for(let side=w.robot+1;side<=Math.min(w.width,w.height);side++){
  if(validate({...w,robot:side}).length)break;sideMax=side
 }
 const sides=corridor?4:sideMax;
 const useScale=Number.isInteger(w.cell*1000)&&w.cell>=.001&&w.cell<=2;
 const addScale=useScale?rangeRow('scaleDial','Cell size',1,2000,Math.round(w.cell*1000)):'';
 root.innerHTML=rangeRow('widthDial','Robot width',1,sides,w.robot)+
 (corridor?rangeRow('gapDial','Aisle width',1,7,gap):'')+addScale+
 (['placement','capacity'].includes(s.family)?rangeRow('palletDial','Pallet width',1,Math.max(w.pallet[0],w.width),w.pallet[0]):'')+
 '<div class="dialHint" id="dialInfo"></div>';
 const find=id=>root.querySelector('#'+id);
 const meters=x=>Number((x*w.cell).toFixed(3))+' m';
 function refreshDials(){
  for(const el of root.querySelectorAll('input')){
   const v=+el.value;
   el.style.setProperty('--fill',(v-el.min)/Math.max(1,el.max-el.min)*100+'%');
   const value=meters(el.id.endsWith('scaleDial')?1:v);
   root.querySelector('#'+el.id+'Value').textContent=value;el.setAttribute('aria-valuetext',value);
   el.disabled=el.min===el.max
  }
  find('dialInfo').textContent=corridor?(gap>=w.robot?'Spare width · '+meters(gap-w.robot):'Too wide by '+meters(w.robot-gap)):w.robot+' × '+w.robot+' cells · '+(sideMax===1?'Move markers or obstacles to grow':'Max. at current endpoints '+meters(sideMax))
 }
 root.querySelectorAll('input').forEach(el=>el.oninput=()=>{
  const v=+el.value;
  if(el.id.endsWith('widthDial'))w.robot=v;
  if(el.id.endsWith('gapDial')){gap=v;w.walls=aisleWorld(w.robot,gap).walls}
  if(el.id.endsWith('scaleDial'))w.cell=v/1000;
  if(el.id.endsWith('palletDial'))w.pallet[0]=v;
  refreshDials();paint()
 });
 refreshDials()
}
function showFlip(){
 const s=draft.spec,w=s.world,f=s.family,change=modules.engine.counterfactual(w,f);
 if(!change)return report('No single obstacle change flipped this answer. Try a different task or layout.');
 const panel=(world,title,val)=>'<section class="wizPlate"><div class="art">'+scene(world,0,['route','distance'].includes(f)?path(world):[])+'</div><div class="row"><b>'+title+'</b><span class="pill">'+esc(val)+'</span></div></section>';
 modal('One change · '+families[f],'<div class="pair compare">'+panel(w,'Current',change.before)+panel(change.world,'Changed',change.after)+'</div><p class="note">Toggle one obstacle at column '+(change.cell[0]+1)+', row '+(change.cell[1]+1)+'. Both answers were checked independently.</p><div class="actions">'+btn('useFlip','Use changed layout')+btn('pairRun','Generate pairs','layers','primary')+'</div>',true);
 on('useFlip',()=>{s.world=change.world;s.preset='custom';draft.cover=undefined;dialog.close();remember();settings()});
 on('pairRun',()=>{s.mode='counterfactual';dialog.close();remember();go('generate')})
}

function settings(){
 const s=draft.spec,w=s.world;
 const currentCover=Number.isInteger(draft.cover)?draft.cover:catalog.findIndex(([,p,f],k)=>p===s.preset&&f===s.family&&k!==4);
 const presets=Object.fromEntries(Object.entries(layouts).filter(([k])=>s.preset==='custom'||k!=='custom'));
 const chooser=catalog.map((_,i)=>templateButton(i,'ex')).join('');
 main.innerHTML=heading(draft.name,draft.parent?'New version · Earlier results stay in Data.':'',btn('brief','Describe task','doc')+btn('continue','Preview batch '+icon('next'),'','primary'),tool('rename','Rename draft','edit'))+
 '<div class="designer"><section class="box canvas"><div class="plate"><div class="tools"><div class="seg">'+btn('iso','3D view','cube')+btn('flat','Model input','grid')+'</div><div class="line">'+tool('rotate','Rotate view','rotate')+btn('edit','Edit layout','edit')+'</div></div>'+
 '<div id="preview" class="art"></div><div id="canvasTools" class="paintBar">'+['View','Wall','Erase','Start','Goal','Undo'].map((k,i)=>btn('paint'+i,k)).join('')+'</div>'+
 '<div class="legend"><span><i style="background:#e5752d"></i>Robot</span><span><i></i>Goal</span><span><i style="background:#506b80"></i>Obstacle</span><span id="gridLabel"></span></div></div>'+
 '<div class="sample"><div class="row"><span class="muted">Sample question</span>'+btn('answer','Show answer','','ghost green')+'</div><h3 id="taskPrompt"></h3><p id="taskDetail"></p><div id="key" class="note" hidden></div></div></section>'+
 '<section class="box controls stack"><div class="row"><h2>Design</h2>'+btn('dimensions','Dimensions','sliders','ghost green')+'</div>'+
 select('purpose','Objective',objectives,s.purpose)+pair(select('preset','Environment',presets,s.preset),select('family',multi(s)?'Preview task':'Task',families,s.family))+
 '<div class="stack dials rule" id="liveSliders"></div><div class="row outcome"><span id="routeState"></span>'+btn('flip','Find one change','layers')+'</div></section></div>'+
 '<div class="row mini"><h2>Scene templates</h2><div class="line">'+btn('empty','Blank floor','plus','ghost')+btn('import','Import recipe','upload','ghost')+'</div></div><div class="themeTiles">'+chooser+'</div>';
 if(currentCover>=0)$('ex'+currentCover)?.setAttribute('aria-pressed','true');
 let flat=false,turn=0,brush=0,stroke=false,undo=[],last='',message='';
 const art=$('preview');
 function paint(){
  const t=tasks(w).find(x=>x.family===s.family),trail=path(w);
  $('iso').setAttribute('aria-pressed',!flat);$('flat').setAttribute('aria-pressed',flat);$('rotate').hidden=flat;$('canvasTools').hidden=flat;
  art.innerHTML=flat?plan(w):scene(w,turn,['route','distance'].includes(s.family)?trail:[]);
  $('gridLabel').textContent=w.width+' × '+w.height+' · '+w.cell+' m/cell';
  $('taskPrompt').textContent=t.question.split('?')[0]+(t.question.includes('?')?'?':'');
  $('taskDetail').textContent=t.question.split('?').slice(1).join('?');
  $('key').textContent=t.answer+(t.verified?' · Independently verified':' · Check failed');
  $('routeState').innerHTML='<span class="pill '+(trail.length?'':'hold')+'">'+(trail.length?icon('check')+'Route · '+Number(((trail.length-1)*w.cell).toFixed(3))+' m':'No route')+'</span>';
  $('paint5').disabled=!undo.length;
  if(message)$('gridLabel').textContent=message
 }
 const knobs=()=>bindSliders($('liveSliders'),draft,()=>{undo=[];paint();remember()});
 function setTool(i){
  brush=i;art.classList.toggle('drawing',i>0);
  for(let k=0;k<5;k++)$('paint'+k).setAttribute('aria-pressed',i===k);
  message=i?['','Drag to paint obstacles','Drag across cells to erase','Click a floor cell for start','Click a floor cell for goal'][i]:'';
  paint()
 }
 for(let k=0;k<5;k++)on('paint'+k,()=>setTool(k));
 function editAt(e){
  const svg=art.firstElementChild,pt=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  const H=turn%2?w.width:w.height,dx=(pt.x-17)/25-H,dy=(pt.y-56)/13;
  const i=Math.floor((dx+dy)/2),j=Math.floor((dy-dx)/2);
  const xy=[[i,j],[j,w.height-1-i],[w.width-1-i,w.height-1-j],[w.width-1-j,i]][turn];
  if(last===String(xy)||xy[0]<0||xy[1]<0||xy[0]>=w.width||xy[1]>=w.height)return;
  last=String(xy);
  const cand=copy(w),idx=w.walls.findIndex(p=>String(p)===last);
  if(brush===1&&idx<0)cand.walls.push(xy);
  else if(brush===2&&idx>=0)cand.walls.splice(idx,1);
  else if(brush===3||brush===4)cand[brush===3?'start':'goal']=xy;
  else return;
  const errors=validate(cand);if(errors.length){$('gridLabel').textContent=errors[0];return}
  if(stroke===true){undo.push({world:copy(w),cover:draft.cover,preset:s.preset});if(undo.length>60)undo.shift();stroke='changed'}
  Object.assign(w,cand);s.preset='custom';draft.cover=undefined;
  if(!$('preset').querySelector('option[value=custom]'))$('preset').add(new Option('Custom layout','custom'));
  $('preset').value='custom';document.querySelectorAll('.themeTiles .tile').forEach(b=>b.removeAttribute('aria-pressed'));
  paint()
 }
 art.onpointerdown=e=>{if(!brush||flat||e.button!==0)return;stroke=true;last='';art.setPointerCapture(e.pointerId);editAt(e)};
 art.onpointermove=e=>{if(stroke)editAt(e)};
 art.onlostpointercapture=()=>{if(stroke==='changed'){knobs();remember()}stroke=false};
 on('paint5',()=>{const old=undo.pop();if(!old)return;Object.assign(w,old.world);draft.cover=old.cover;s.preset=old.preset;$('preset').value=old.preset;knobs();paint();remember()});
 setTool(0);knobs();on('iso',()=>{flat=false;paint()});on('flat',()=>{flat=true;setTool(0)});on('rotate',()=>{turn=(turn+1)%4;paint()});
 on('answer',()=>{$('key').hidden=!$('key').hidden;$('answer').textContent=$('key').hidden?'Show answer':'Hide answer'});
 on('rename',nameDialog);on('continue',()=>go('generate'));on('brief',()=>briefDialog(false));on('edit',layoutEditor);on('dimensions',layoutEditor);
 on('import',()=>$('upload').click());on('flip',showFlip);
 for(const id of ['purpose','preset','family'])$(id).onchange=()=>{
  s[id]=$(id).value;
  if(id==='preset'&&s.preset!=='custom'){s.world=preset(s.preset);draft.cover=undefined}
  if(id==='purpose')[s.mode,s.format]=defaults[s.purpose];
  if(id!=='purpose')syncName();
  remember();settings()
 };
 catalog.forEach((_,i)=>on('ex'+i,()=>start(templateDraft(i))));
 on('empty',()=>start(templateDraft(6)))
}
