import { preset, validate } from './engine.mjs';
import { simulate } from './motion.mjs';
import { trajectoryBatch, trajectoryZip } from './trajectory.mjs';
import { saveBlob } from './delivery.mjs';

const $=id=>document.getElementById(id);
const text=(id,value)=>$(id).textContent=value;
const names={direct:'Direct',planned:'Planned','turn-aware':'Turn-aware'};
const tools=['wall','start','goal'];
const nice=n=>n.toLocaleString('en-US');
const nextTick=()=>new Promise(resolve=>setTimeout(resolve,0));
const say=(message,error=false)=>{
 text('notice',message);
 $('notice').classList.toggle('error',error);
 if(error)text('tip',message);
};
let base=preset('assembly'),tool='wall',stack=[],focus=[0,0];
let batch=null,episodes=[],active=null,grid=base,frame=0,playback=0,locked=false,abort=false,velocity=[];
const center=(point,w)=>point.map(n=>n+w.robot/2);
const points=(list,w)=>list.map(p=>center(p,w).join(',')).join(' ');
const badge=()=>batch?'Dataset':'Preview';

function settings(){
 const speeds=$('speeds').value.split(',').map(s=>Number(s.trim()));
 if(!speeds.length||speeds.length>3||new Set(speeds).size!==speeds.length||speeds.some(s=>!Number.isFinite(s)||s<.5||s>12))throw Error('Use 1–3 distinct speeds from 0.5 to 12, separated by commas.');
 return speeds;
}
function estimate(){
 try{
  const count=+$('count').value,held=+$('holdout').value,mult=3*settings().length;
  if(!Number.isInteger(count)||!Number.isInteger(held)||count<1||count>100||held<1||held>count)throw Error('Use 1–100 layouts and hold out at least one, up to the layout count.');
  text('estimate',nice(count*mult)+' episodes · '+nice((count-held)*mult)+' training · '+nice(held*mult)+' evaluation');
  return true;
 }catch(e){text('estimate',e.message);return false}
}

function floor(w){
 grid=w;
 const {width,height,start,goal,robot,cell}=w;
 const box=([x,y],size,fill,id='')=>'<rect id="'+id+'" x="'+(x+.04)+'" y="'+(y+.04)+'" width="'+(size-.08)+'" height="'+(size-.08)+'" rx=".07" fill="'+fill+'"/>';
 const label=(p,s,color)=>'<text x="'+(p[0]+.5)+'" y="'+(p[1]+.67)+'" fill="'+color+'" text-anchor="middle" font-size=".5" font-weight="700">'+s+'</text>';
 let out='<svg viewBox="-.55 -.55 '+(width+.7)+' '+(height+.7)+'" xmlns="http://www.w3.org/2000/svg"><defs><pattern id="tile" width="1" height="1" patternUnits="userSpaceOnUse"><rect width="1" height="1" fill="white" stroke="#b6c9c5" stroke-width=".035"/></pattern></defs><rect width="'+width+'" height="'+height+'" fill="url(#tile)" stroke="#849d97" stroke-width=".04"/>';
 const tick=Math.max(1,Math.ceil(Math.max(width,height)/20));
 for(let x=0;x<width;x+=tick)out+='<text x="'+(x+.5)+'" y="-.16" font-size=".32" text-anchor="middle" fill="#506669">'+x+'</text>';
 for(let y=0;y<height;y+=tick)out+='<text x="-.29" y="'+(y+.61)+'" font-size=".32" text-anchor="middle" fill="#506669">'+y+'</text>';
 for(const wall of w.walls)out+=box(wall,1,'#29454e');
 out+=box(start,robot,'#b9e8d8')+box(goal,robot,'#f6c39d');
 if(active?.route.length)out+='<polyline points="'+points(active.route,w)+'" fill="none" stroke="#6e858b" stroke-width=".085" stroke-dasharray=".18 .12"/>';
 out+='<polyline id="trail" fill="none" stroke="#087563" stroke-width=".14" stroke-linejoin="round" stroke-linecap="round"/>';
 out+=label(start,'S','#075d50')+label(goal,'G','#873600');
 out+='<g id="cart"><rect x=".05" y=".05" width="'+(robot-.1)+'" height="'+(robot-.1)+'" rx=".15" fill="#087563" stroke="#063f37" stroke-width=".04"/><path d="M.22 .29H.78M.22 .71H.78" stroke="white" stroke-width=".08" stroke-linecap="round"/><circle cx=".5" cy=".5" r=".08" fill="#f1d398"/></g>';
 out+='<rect id="focusTile" x="'+focus[0]+'" y="'+focus[1]+'" width="1" height="1" fill="none" stroke="#be5a1d" stroke-width=".1"/></svg>';
 $('board').innerHTML=out;
 $('cart').style.display=active?.trace.length?'':'none';
 $('board').classList.toggle('editable',!batch);
 $('tools').hidden=!!batch;$('edit').hidden=!batch;
 $('undo').disabled=!stack.length||locked;
 text('title',batch?'Layout '+(batch.layouts.findIndex(l=>l.id===active.layout)+1)+' · '+active.split:'Base layout');
 text('dimensions',width+' × '+height+' cells · '+cell+' m/cell · '+robot+' × '+robot+' cart');
 text('runtime',active?.engine||'');
 text('tip',batch?'Select another episode to compare the same floor.':'Choose Wall, Start or Goal and click a tile. Wall toggles an obstacle.');
}

function pause(){
 cancelAnimationFrame(playback);playback=0;text('play','Play');
}
function clearRun(){
 pause();batch=null;episodes=[];active=null;
 $('out').disabled=true;$('player').hidden=true;$('episode').disabled=true;
 for(const key of ['mode','totals','detail','matrix','episode','saved'])text(key,'');
 text('help','Simulate the floor to compare controllers.');
 text('delivery','Generate an order for labeled training data and blind evaluation. The base floor stays out of the dataset.');
 floor(base);
}
function loadWorld(next,remember=true){
 const invalid=validate(next);
 if(invalid.length)throw Error(invalid.join(' '));
 if(remember)stack.push(base);else stack=[];
 base=structuredClone(next);
 focus=focus.map((n,i)=>Math.min(n,(i?base.height:base.width)-1));
 $('cell').value=base.cell;$('robot').value=base.robot;
 clearRun();say('Floor ready. Simulate to refresh the preview.');
}
function changeTile(x,y){
 if(locked||batch||x<0||y<0||x>=base.width||y>=base.height)return;
 const next=structuredClone(base);
 if(tool==='wall'){
  const idx=next.walls.findIndex(p=>p[0]===x&&p[1]===y);
  if(idx<0)next.walls.push([x,y]);else next.walls.splice(idx,1);
 }else next[tool]=[x,y];
 try{loadWorld(next)}catch(e){text('tip',e.message)}
}
for(const id of tools)$(id).onclick=()=>{
 tool=id;
 for(const other of tools)$(other).setAttribute('aria-pressed',id===other);
 text('tip',id==='wall'?'Click a tile to add or remove an obstacle.':'Click a free tile to place the top-left corner of the '+id+' footprint.');
};
$('board').onclick=e=>{
 const svg=$('board').querySelector('svg');
 const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
 changeTile(Math.floor(p.x),Math.floor(p.y));
};
$('board').onkeydown=e=>{
 if(batch||locked)return;
 if(e.key==='Enter'||e.key===' '){e.preventDefault();changeTile(...focus);return}
 const move={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowDown:[0,1],ArrowUp:[0,-1]}[e.key];
 if(!move)return;
 e.preventDefault();
 focus=move.map((n,i)=>Math.max(0,Math.min((i?base.height:base.width)-1,focus[i]+n)));
 $('focusTile').setAttribute('x',focus[0]);$('focusTile').setAttribute('y',focus[1]);
};
$('undo').onclick=()=>{
 if(!stack.length)return;
 const prev=stack.pop(),history=stack;
 loadWorld(prev,false);stack=history;$('undo').disabled=!stack.length;
};
$('edit').onclick=()=>{clearRun();say('Base floor restored. Generate again to export a new order.')};
$('family').onchange=()=>loadWorld(preset($('family').value),false);
$('load').onclick=()=>$('upload').click();
$('upload').onchange=async()=>{
 const file=$('upload').files[0];if(!file)return;
 try{
  const obj=JSON.parse(await file.text());
  const {width,height,cell,robot,start,goal,pallet,walls}=obj.world??obj;
  loadWorld({width,height,cell,robot,start,goal,pallet,walls});
  say('Imported grid. Preview it or generate edits.');
 }catch(e){say('Grid import failed. '+e.message,true)}
 $('upload').value='';
};
for(const id of ['robot','cell'])$(id).onchange=()=>{
 try{loadWorld({...base,[id]:$(id).valueAsNumber})}
 catch(e){$(id).value=base[id];say(e.message,true)}
};
for(const id of ['variation','seed','count','holdout','speeds'])$(id).oninput=()=>{
 if(batch||id==='speeds')clearRun();
 estimate();say('Settings changed. Run again to apply.');
};

function seek(n){
 if(!active?.trace.length)return;
 frame=Math.max(0,Math.min(Math.round(n),active.trace.length-1));
 const [x,y]=active.trace[frame];
 $('cursor').value=frame;
 $('cart').setAttribute('transform','translate('+x+' '+y+')');
 $('trail').setAttribute('points',points(active.trace.slice(0,frame+1).filter((_,i)=>!(i%4)||i===frame),grid));
 const px=600*frame/(active.trace.length-1);
 $('hair').setAttribute('x1',px);$('hair').setAttribute('x2',px);
 text('clock',(frame*.01).toFixed(2)+' / '+active.seconds.toFixed(2)+' s');
 text('current','x '+x.toFixed(2)+' · y '+y.toFixed(2)+' · '+velocity[frame].toFixed(2)+' cells/s');
}
function chart(){
 const {trace,peakSpeed,seconds}=active;
 velocity=trace.map(([x,y],i)=>i?Math.hypot(x-trace[i-1][0],y-trace[i-1][1])*100:0);
 const max=Math.max(.01,peakSpeed);
 const line=velocity.map((v,i)=>(600*i/(trace.length-1)).toFixed(2)+','+(92-v/max*83).toFixed(2)).join(' ');
 $('plot').innerHTML='<svg viewBox="0 0 600 100" preserveAspectRatio="none" role="img" aria-label="Speed over simulated time"><path d="M0 9H600M0 50H600M0 92H600" stroke="#d4e2db" stroke-dasharray="4 4"/><polygon points="0,92 '+line+' 600,92" fill="#dff3ed"/><polyline points="'+line+'" fill="none" stroke="#087563" stroke-width="2" vector-effect="non-scaling-stroke"/><line id="hair" y1="1" y2="99" stroke="#d36e30" stroke-width="2"/></svg>';
 $('cursor').max=trace.length-1;
 text('metrics','Peak '+peakSpeed.toFixed(2)+' · '+nice(trace.length)+' samples');
 seek(Math.floor((trace.length-1)*.55));
}
$('cursor').oninput=()=>{pause();seek(+$('cursor').value)};
$('plot').onclick=e=>{
 pause();
 const box=$('plot').getBoundingClientRect();
 seek((e.clientX-box.left)/box.width*(active.trace.length-1));
};
$('play').onclick=()=>{
 if(playback){pause();return}
 if(frame===active.trace.length-1)seek(0);
 let t=performance.now(),i=frame;
 text('play','Pause');
 const tick=now=>{
  i+=(now-t)*.1*Number($('rate').value);t=now;seek(i);
  if(frame===active.trace.length-1)pause();else playback=requestAnimationFrame(tick);
 };
 playback=requestAnimationFrame(tick);
};
$('trace').onclick=()=>{
 const rows=active.trace.map(([x,y],i)=>[i,i/100,x,y,velocity[i]].join(','));
 saveBlob('Motion-Trace.csv','step,t_s,x_cells,y_cells,speed_cells_s\r\n'+rows.join('\r\n')+'\r\n','text/csv');
};
function present(index){
 pause();
 active=episodes[index];$('episode').value=index;
 const {policy,speed,status,trace,seconds,replay}=active;
 floor(batch?batch.layouts.find(l=>l.id===active.layout).world:base);
 for(const b of $('matrix').querySelectorAll('button'))b.classList.toggle('selected',b.dataset.policy===policy&&+b.dataset.speed===speed);
 $('player').hidden=!trace.length;
 text('policy',names[policy]+' · '+speed+' cells/s');
 text('verdict',status);$('verdict').classList.toggle('ok',status==='success');
 const event=status==='collision'?'Contact at '+(Array.isArray(replay.obstacle)?'tile ('+replay.obstacle.join(', ')+')':'boundary'):
  status==='success'?'Stopped at the goal':status==='timeout'?'Reached the time limit':'No route. Physics skipped';
 text('detail',event+(trace.length?' after '+seconds.toFixed(2)+' s':'')+'. '+(active.replayAgrees?'Geometric replay agrees.':'Replay disagrees. Inspect this floor.'));
 if(trace.length)chart();
}
function results(){
 const speeds=settings();
 const totals=[['Episodes',episodes.length],['Arrivals',episodes.filter(e=>e.status==='success').length],['Collisions',episodes.filter(e=>e.status==='collision').length]];
 $('totals').innerHTML=totals.map(([label,value])=>'<span><b>'+nice(value)+'</b>'+label+'</span>').join('');
 text('mode',badge());
 text('help',batch?'Arrival rate across all layouts. Pick a cell to switch controllers on this layout.':'Outcomes on this floor. Pick a cell to replay a run.');
 let table='<table><thead><tr><th>Cells/s</th>'+speeds.map(s=>'<th>'+s+'</th>').join('')+'</tr></thead><tbody>';
 for(const [policy,name] of Object.entries(names)){
  table+='<tr><th>'+name+'</th>';
  for(const speed of speeds){
   const subset=episodes.filter(e=>e.policy===policy&&e.speed===speed);
   const n=subset.filter(e=>e.status==='success').length;
   const rate=n/subset.length;
   const status=subset[0].status;
   const color=batch?(rate>.65?'success':rate>.3?'timeout':'collision'):status;
   const label=batch?Math.round(rate*100)+'%':({success:'Goal',timeout:'Limit',collision:'Hit','no-route':'None'})[status];
   table+='<td><button data-policy="'+policy+'" data-speed="'+speed+'" class="'+color+'" title="'+name+' · '+n+' of '+subset.length+' arrivals">'+label+'</button></td>';
  }
  table+='</tr>';
 }
 $('matrix').innerHTML=table+'</tbody></table>';
 for(const b of $('matrix').querySelectorAll('button'))b.onclick=()=>present(episodes.findIndex(e=>e.layout===active.layout&&e.policy===b.dataset.policy&&e.speed===+b.dataset.speed));
 $('episode').innerHTML=episodes.map((e,i)=>{
  const prefix=batch?'L'+(1+Math.floor(i/(3*speeds.length)))+' · ':'';
  return '<option value="'+i+'">'+prefix+names[e.policy]+' · '+e.speed+' · '+e.status+'</option>';
 }).join('');
 $('episode').disabled=false;
 present(episodes.length-1);
 if(batch){
  const s=batch.summary;
  text('delivery',nice(s.trainEpisodes)+' training · '+nice(s.evalEpisodes)+' held out. '+nice(s.samples)+' samples at 100 Hz. All '+nice(s.verified)+' episodes passed replay and force checks.');
  $('out').disabled=false;$('training').disabled=!s.trainEpisodes;
 }
}
$('episode').onchange=()=>present(+$('episode').value);
function lock(flag){
 locked=flag;
 $('setup').disabled=flag;
 for(const id of tools)$(id).disabled=flag;
 $('undo').disabled=flag||!stack.length;
 $('stop').hidden=!flag;$('progress').hidden=!flag;
}
$('stop').onclick=()=>{abort=true};
async function run(generate){
 if(locked)return;
 try{
  const speeds=settings();
  if(generate&&(!estimate()||!$('seed').value.trim()))throw Error('Check the layout count, holdout and seed.');
  clearRun();abort=false;lock(true);$('progress').value=0;
  say(generate?'Selecting reachable layouts…':'Simulating this floor…');
  await nextTick();
  async function update({done,total}){
   $('progress').value=done/total;
   say((generate?'Verified ':'Simulated ')+done+' / '+total+' episodes');
   if(done%3===0)await nextTick();
   if(abort)throw Error('Canceled. No incomplete dataset exported.');
  }
  if(generate){
   batch=await trajectoryBatch({world:base,seed:$('seed').value,count:+$('count').value,holdout:+$('holdout').value,variation:$('variation').value==='varied',speeds},update);
   episodes=batch.episodes;
  }else{
   for(const policy of Object.keys(names))for(const speed of speeds){
    const episode=await simulate(base,{policy,speed});
    episodes.push(episode);
    await update({done:episodes.length,total:speeds.length*3});
   }
  }
  results();
  say(generate?'Dataset ready. Keep labeled results private.':'Preview complete. The order uses reachable edits of this floor.');
 }catch(e){clearRun();say(e.message,true)}
 finally{lock(false)}
}
$('preview').onclick=()=>run(false);
$('generate').onclick=()=>run(true);

for(const kind of ['public','private','training'])$(kind).onclick=()=>{
 try{
  const bytes=trajectoryZip(batch,kind);
  const name={public:'Motion-Evaluation.zip',private:'PRIVATE-Motion-Audit.zip',training:'Motion-Training.zip'}[kind];
  saveBlob(name,bytes,'application/zip');text('saved','Prepared '+name);
 }catch(e){text('saved',e.message)}
};
$('csv').onclick=()=>{
 const table=['id,layout,split,policy,speed,status,seconds,peak_speed,distance_m,contacts,label,score'];
 for(const e of episodes){
  const refs=episodes.filter(t=>t.split==='training'&&t.layout!==e.layout&&t.policy===e.policy&&t.speed===e.speed);
  const score=refs.length?refs.filter(t=>t.status==='success').length/refs.length:'';
  table.push([e.id,e.layout,e.split,e.policy,e.speed,e.status,e.seconds,e.peakSpeed,e.physics.distanceM,e.contactCount,Number(e.status==='success'),score].join(','));
 }
 saveBlob('PRIVATE-Motion-Data.csv',table.join('\r\n')+'\r\n','text/csv');
 text('saved','Prepared labeled rows. Import the CSV in Data. Use only the evaluation split to test the training baseline.');
};
loadWorld(base,false);estimate();
await run(false);
