import { rigidPreset, validateRigid, simulateRigid } from './rigid.mjs';
import { renderScene } from './rigid-view.mjs';
import { zipStore } from './zip.mjs';
import { visualOrder } from './visual-orders.mjs';
const $=id=>document.getElementById(id);
const put=(id,msg)=>$(id).textContent=msg;
const el=(tag,text='')=>{const e=document.createElement(tag);e.textContent=text;return e};
const options=(x,items,selected)=>{for(const [k,name] of items)x.add(new Option(name,k));x.value=selected};
const json=x=>JSON.stringify(x,null,2);
function save(name,data,type='application/json'){
 const a=el('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
function tell(msg,error=false){put('notice',msg);$('notice').classList.toggle('error',error)}
let spec,initial,selected,run=null,ids,cam,results=[],pos=0,timer,busy=false;
function stop(){cancelAnimationFrame(timer);timer=0;put('play','Play')}
function paint(){
 const frame=run?.frames[pos];
 ids=renderScene($('camera'),spec,frame,cam);
 $('time').value=pos;put('clock',(frame?.t||0).toFixed(2)+' s');
 put('status',frame?frame.contacts+' contacts · '+spec.target:'Grid 0.25 m · '+selected);
}
function clearBatch(){
 results=[];$('bars').replaceChildren();put('summary','');
 $('csv').disabled=$('evidence').disabled=$('keys').disabled=$('blind').disabled=true;put('report','');
}
function show(result,final=false){
 stop();run=result;pos=run&&final?run.frames.length-1:0;
 $('time').max=run?run.frames.length-1:1;
 for(const id of ['play','time','trace'])$(id).disabled=!run;
 put('result',run?.status||'—');$('result').style.color=run?.status==='outside'?'#b2581b':'#087563';
 put('travel',run?run.displacement.toFixed(3)+' m':'—');put('contacts',run?run.peakContacts:'—');
 put('note',run?run.engine+' · '+run.steps+' integration steps · Endpoint and displacement verified from '+run.frames.length+' poses of '+spec.target+'.':'Run physics to calculate the final pose of '+spec.target+'.');
 paint();
}
function changed(rebuild=false){
 clearBatch();
 const errors=validateRigid(spec);
 $('simulate').disabled=$('sweep').disabled=$('images').disabled=$('project').disabled=$('saveScene').disabled=!!errors.length;
 if(rebuild)controls();
 show(null);tell(errors[0]||'Drag the camera to orbit. Select an object to edit its starting pose.',!!errors.length)
}
function field(host,label,obj,key,choices=null,changedFn=null,kind='number'){
 const l=el('label',label),i=el(choices?'select':'input');
 if(choices)options(i,choices,obj[key]);else{
  i.type=kind;if(kind==='checkbox'){l.className='check';i.checked=obj[key]}else{i.step='any';i.value=obj[key]}
 }
 i.onchange=()=>{
  let v=kind==='checkbox'?i.checked:!choices&&kind==='number'?i.valueAsNumber:i.value;
  if(typeof v==='number'&&!Number.isFinite(v)){i.value=obj[key];return}
  obj[key]=v;if(changedFn)changedFn(v);changed(true);
 };
 l.append(i);host.append(l);return i
}
function group(host){const row=el('div');row.className='row';host.append(row);return row}
function vector(host,v,names,cb=null){
 const row=group(host);names.forEach((n,i)=>field(row,n,v,i,null,cb));
}
function controls(){
 const menu=$('objects'),edit=$('edit'),s=$('settings');
 for(const node of [menu,edit,s])node.replaceChildren();
 const bodies=spec.bodies,body=bodies.find(b=>b.id===selected);
 $('remove').disabled=bodies.length===1;$('add').disabled=bodies.length>=12;
 for(const b of bodies){
  const button=el('button'),icon=el('i');icon.style.background=b.color;
  button.setAttribute('aria-pressed',String(selected===b.id));button.append(icon,el('span',b.id));button.title=b.shape+' · '+(b.fixed?'fixed':'movable');
  button.onclick=()=>{selected=b.id;controls();paint()};menu.append(button)
 }
 edit.append(el('h3',body.id+' · '+body.shape));
 vector(edit,body.position,['X (m)','Y (m)','Z (m)']);
 const height=body.size[2],resize=()=>{
  if(body.shape!=='box')body.size[1]=body.size[0];
  if(body.shape==='sphere')body.size[2]=body.size[0];
  if(Math.abs(body.position[2]-height/2)<1e-6)body.position[2]=body.size[2]/2;
 };
 if(body.shape==='box')vector(edit,body.size,['Width','Depth','Height'],resize);
 else{const r=group(edit);field(r,'Diameter (m)',body.size,0,null,resize);if(body.shape==='cylinder')field(r,'Height (m)',body.size,2,null,resize)}
 const r=group(edit);field(r,'Mass (kg)',body,'mass');field(r,'Friction',body,'friction');
 const r2=group(edit);field(r2,'Yaw (°)',body,'yaw');field(r2,'Color',body,'color',null,null,'color');
 field(edit,'Fixed in place',body,'fixed',null,null,'checkbox');
 const phys=group(s);field(phys,'Gravity (m/s²)',spec,'gravity');field(phys,'Duration (s)',spec,'duration');
 const a=spec.action,list=bodies.map(b=>[b.id,b.id]);
 s.append(el('h3','Action'));
 field(s,'Intervention',a,'type',[['push','Apply force'],['remove','Remove object'],['release','Release under gravity']],()=>{if(a.type!=='push'&&$('factor').value==='force')setFactor('mass')});
 if(a.type!=='release')field(s,'Act on',a,'body',list);
 if(a.type==='push'){
  vector(s,a.force,['X (N)','Y (N)','Z (N)']);
  field(s,'Apply for (s)',a,'seconds');
 }
 s.append(el('h3','Goal region'));field(s,'Track object',spec,'target',list);
 const goal=group(s);field(goal,'X (m)',spec.goal.center,0);field(goal,'Y (m)',spec.goal.center,1);field(goal,'Radius',spec.goal,'radius');
 $('factor').options[0].disabled=a.type!=='push';
}
function setFactor(k){
 $('factor').value=k;
 const [lo,hi]={force:[8,24],mass:[.4,2],friction:[.1,1.2],gravity:[1,18]}[k];
 $('low').value=lo;$('high').value=hi;clearBatch();
}
function install(data){
 const errors=validateRigid(data);if(errors.length)throw Error(errors[0]);
 spec=structuredClone(data);
 for(const b of spec.bodies){b.color??='#3986a0';b.yaw??=0;b.fixed??=false}
 if(spec.action.type==='release')spec.action={type:'release',body:spec.target};
 if(spec.action.type!=='push'){spec.action.seconds=Math.min(.25,spec.duration);spec.action.force=[10,0,0]}
 initial=structuredClone(spec);selected=spec.target;
 cam={azimuth:28,elevation:36,zoom:1};
 put('title',$('preset').selectedOptions[0].textContent);
 setFactor(spec.action.type==='push'?'force':'mass');
 changed(true);
}
function selectPreset(){
 const k=$('preset').value,base=rigidPreset(k==='single'?'push':k);
 if(k==='single')base.bodies=base.bodies.slice(0,1);
 install(base);
}
$('preset').onchange=selectPreset;$('reset').onclick=()=>install(initial);
$('saveScene').onclick=()=>save('scene.json',json(spec));
$('importScene').onclick=()=>$('upload').click();
$('upload').onchange=async()=>{
 const f=$('upload').files[0];if(!f)return;
 try{
  if(f.size>1500000)throw Error('Use a scene file up to 1.5 MB.');
  const data=JSON.parse(await f.text()),errors=validateRigid(data);if(errors.length)throw Error(errors[0]);
  $('preset').value='custom';install(data)
 }catch(e){tell(e.message,true)}finally{$('upload').value=''}
};
$('add').onclick=()=>{
 const shape=$('newShape').value.toLowerCase();let n=1;
 while(spec.bodies.some(b=>b.id===shape+n))n++;
 const b={id:shape+n,shape,position:[0,0,.15],size:[.3,.3,.3],mass:1,friction:.4,yaw:0,fixed:false,color:'#258a7e'};
 spec.bodies.push(b);
 search:for(const z of [.15,.55,1.1,1.8,2.8])for(const x of [0,.5,-.5,1,-1])for(const y of [0,.45,-.45,.9,-.9,1.4]){
  b.position=[x,y,z];if(!validateRigid(spec).length)break search;
 }
 selected=b.id;changed(true)
};
$('remove').onclick=()=>{
 spec.bodies=spec.bodies.filter(b=>b.id!==selected);
 const next=spec.bodies.find(b=>!b.fixed)||spec.bodies[0];
 if(spec.target===selected)spec.target=next.id;
 if(spec.action.body===selected)spec.action={type:'release',body:next.id,seconds:Math.min(.25,spec.duration),force:[10,0,0]};
 selected=next.id;if(spec.action.type!=='push')setFactor('mass');changed(true)
};
function lock(v){
 busy=v;for(const node of document.querySelectorAll('aside, #player, section, #simulate'))node.inert=v;
}
async function execute(){
 stop();lock(true);const s=structuredClone(spec);
 try{
  const r=await simulateRigid(s);
  if(!r.verified)throw Error('Endpoint check failed.');
  show(r);tell('Drag to orbit or click a body. Play the recorded trajectory below.');
 }catch(e){show(null);tell(e.message,true)}
 finally{lock(false)}
}
$('simulate').onclick=async()=>{await execute();if(run)$('play').click()};
$('play').onclick=()=>{
 if(timer){stop();return}
 if(pos===run.frames.length-1)pos=0;
 const start=performance.now()-run.frames[pos].t*1000;
 put('play','Pause');
 const tick=now=>{
  while(pos+1<run.frames.length&&run.frames[pos+1].t<=(now-start)/1000)pos++;
  paint();if(pos+1===run.frames.length)stop();else timer=requestAnimationFrame(tick);
 };
 timer=requestAnimationFrame(tick);
};
$('time').oninput=()=>{stop();pos=+$('time').value;paint()};
$('angle').onclick=()=>{cam={azimuth:28,elevation:36,zoom:1};paint()};
$('side').onclick=()=>{cam={azimuth:0,elevation:7,zoom:1};paint()};
$('overhead').onclick=()=>{cam={azimuth:0,elevation:90,zoom:1};paint()};
$('more').onclick=()=>{cam.zoom=Math.min(4,cam.zoom*1.2);paint()};
$('less').onclick=()=>{cam.zoom=Math.max(.15,cam.zoom/1.2);paint()};
const canvas=$('camera');let drag=null;
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,cam.azimuth,cam.elevation]};
canvas.onpointermove=e=>{if(!drag)return;cam.azimuth=drag[2]+(e.clientX-drag[0])*.4;cam.elevation=Math.min(90,Math.max(4,drag[3]+(e.clientY-drag[1])*.35));paint()};
canvas.onpointercancel=()=>drag=null;
canvas.onpointerup=e=>{
 if(drag&&!busy&&Math.hypot(e.clientX-drag[0],e.clientY-drag[1])<5){
  const index=ids[Math.floor(e.offsetY*canvas.height/canvas.clientHeight)*canvas.width+Math.floor(e.offsetX*canvas.width/canvas.clientWidth)];
  if(index){selected=spec.bodies[index-1].id;controls();paint()}
 }
 drag=null;
};
canvas.onkeydown=e=>{
 if(!e.key.startsWith('Arrow'))return;e.preventDefault();
 cam.azimuth+=e.key==='ArrowRight'?5:e.key==='ArrowLeft'?-5:0;
 cam.elevation=Math.max(4,Math.min(90,cam.elevation+(e.key==='ArrowUp'?5:e.key==='ArrowDown'?-5:0)));paint()
};
function png(c){return Uint8Array.from(atob(c.toDataURL('image/png').split(',')[1]),ch=>ch.charCodeAt(0))}
$('png').onclick=()=>save('view.png',png(canvas),'image/png');
$('trace').onclick=()=>save('PRIVATE-replay.json',json({spec,run}));
function visualPack(editable){
 stop();
 const c=el('canvas');c.width=canvas.width;c.height=canvas.height;
 const frame=run?.frames[pos]??null,files=[],views=[],project={version:1,classes:spec.bodies.map(b=>b.id),images:[]};
 const other={...cam,azimuth:cam.azimuth+90,elevation:cam.elevation===90?28:64,zoom:1};
 for(const [i,view] of [cam,other].entries()){
  const rgb='camera-'+i+'.png',mask='instances-'+i+'.png';
  const labels=renderScene(c,spec,frame,view);
  const src=c.toDataURL('image/png');
  files.push({name:rgb,data:png(c)});
  const maskIds=renderScene(c,spec,frame,view,'mask');
  const stats=spec.bodies.map((b,k)=>({id:b.id,index:k+1,pixels:0,minX:c.width,minY:c.height,maxX:0,maxY:0}));
  for(let k=0;k<labels.length;k++){
   if(labels[k]!==maskIds[k])throw Error('Mismatched masks');
   if(!labels[k])continue;
   const b=stats[labels[k]-1],x=k%c.width,y=Math.floor(k/c.width);
   b.pixels++;b.minX=Math.min(x,b.minX);b.minY=Math.min(y,b.minY);b.maxX=Math.max(x,b.maxX);b.maxY=Math.max(y,b.maxY);
  }
  views.push({rgb,mask,view,objects:stats.map(({id,index,pixels,minX,minY,maxX,maxY})=>({id,index,pixels,bbox:pixels?[minX,minY,maxX-minX+1,maxY-minY+1]:null}))});
  files.push({name:mask,data:png(c)});
  const objects=views.at(-1).objects.filter(o=>o.pixels).map(({index,bbox:[x,y,w,h]})=>({kind:'box',label:index-1,points:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]}));
  project.images.push({name:rgb,width:c.width,height:c.height,src,objects});
 }
 if(editable)return save('views.project.json',JSON.stringify(project));
 files.push({name:'annotations.json',data:json({width:c.width,height:c.height,encoding:'Mask red byte is object index, zero is background. Visible XYWH box in pixels from upper left.',spec,frame,views})});
 save('PRIVATE-views.zip',zipStore(files),'application/zip')
}
$('images').onclick=()=>visualPack(false);
$('project').onclick=()=>visualPack(true);
$('factor').onchange=()=>setFactor($('factor').value);
for(const id of ['low','high','count'])$(id).oninput=clearBatch;
$('sweep').onclick=async()=>{
 stop();lock(true);clearBatch();
 const k=$('factor').value,n=+$('count').value,lo=$('low').valueAsNumber,hi=$('high').valueAsNumber;
 try{
  if(!Number.isInteger(n)||n<2||n>100||!Number.isFinite(lo+hi)||lo===hi)throw Error('Choose 2–100 trials and two different finite bounds.');
  const parent=structuredClone(spec);
  for(let i=0;i<n;i++){
   const s=structuredClone(parent),v=lo+(hi-lo)*i/(n-1);
   if(k==='force')s.action.force[0]=v;
   else if(k==='gravity')s.gravity=v;
   else s.bodies.find(b=>b.id===s.target)[k]=v;
   const r=await simulateRigid(s);if(!r.verified)throw Error('Replay mismatch at trial '+(i+1));
   results.push({spec:s,run:r,value:v,factor:k});
   if(i%4===0){put('summary',(i+1)+' / '+n+' verified');await new Promise(resolve=>setTimeout(resolve,1))}
  }
  const max=Math.max(.001,...results.map(x=>x.run.displacement));
  const inside=results.filter(x=>x.run.status==='inside').length;
  const summary=inside+' / '+n+' inside · Height shows displacement. Choose a bar to replay.';
  put('summary',summary);
  for(const row of results){
   const b=el('button');b.className=row.run.status==='inside'?'in':'';
   b.style.height=(8+64*row.run.displacement/max)+'px';b.title=row.factor+' '+Number(row.value.toPrecision(5))+' · '+row.run.status;b.setAttribute('aria-label',b.title);
   b.onclick=()=>{
    spec=structuredClone(row.spec);controls();show(row.run,true);
    for(const bar of $('bars').children)bar.classList.toggle('chosen',bar===b);
    tell(b.title+' · Showing the last frame. Press Play to replay.');
   };
   $('bars').append(b);
  }
  $('csv').disabled=$('evidence').disabled=$('blind').disabled=$('keys').disabled=false;
 }catch(e){clearBatch();put('summary',e.message)}
 finally{lock(false)}
};
$('csv').onclick=()=>save('sweep.csv','factor,value,status,displacement_m,goal_distance_m,peak_contacts,verified\n'+results.map(x=>[x.factor,x.value,x.run.status,x.run.displacement,x.run.goalDistance,x.run.peakContacts,x.run.verified].join(',')).join('\n')+'\n','text/csv');
$('evidence').onclick=()=>save('PRIVATE-sweep.zip',zipStore(results.map((r,i)=>({name:'trial-'+i+'.json',data:JSON.stringify(r)}))),'application/zip');
for(const id of ['blind','keys'])$(id).onclick=async()=>{
 stop();lock(true);
 try{
  const bundle=await visualOrder(results,id==='keys',n=>put('report','Checking final images · '+n+' / '+results.length));
  put('report',bundle.report);
  save(id==='keys'?'PRIVATE-endpoints.zip':'Evaluation-endpoints.zip',bundle.bytes,'application/zip');
 }catch(e){put('report',e.message)}
 finally{lock(false)}
};
selectPreset();await execute();
