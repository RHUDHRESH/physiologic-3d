// Browser-only scene editor. The engine owns all geometry, sampling and verification.
function mountWorkcell(host,api){
 const $=sel=>host.querySelector(sel), all=sel=>Array.from(host.querySelectorAll(sel));
 const clamp=(x,min,max)=>Math.max(min,Math.min(x,max));
 const icons={
  reset:'M3 5v6h6 M3 11a9 9 0 1 1 2 7',
  chevron:'m6 9 6 6 6-6',
  close:'m6 6 12 12M6 18 18 6',
  next:'M4 12h16m-6-6 6 6-6 6',
  shuffle:'M3 6h2c5 0 8 12 13 12h3m-3-3 3 3-3 3M3 18h2c2 0 4-2 5-4m4-5c1-2 3-3 4-3h4m-4-3 3 3-3 3',
  plus:'M5 12h14M12 5v14',minus:'M5 12h14',
  layout:'M5 5h14v14H5z M9 3v4m6-4v4M3 9h4m-4 6h4m10-6h4m-4 6h4M9 17v4m6-4v4',
  objects:'M4 21V10h6v11m4 0v-7h6v7M2 21h20 M10 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0M20 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  camera:'M3 6h12v12H3zM15 10l6-3v10l-6-3',
  light:'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  hidden:'M2 12q10-15 20 0-10 15-20 0 M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M3 21 21 3',
  check:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M8 12l3 3 5-6',
  scene:'m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10',
  expand:'M4 10V4h6M14 4h6v6M20 14v6h-6M10 20H4v-6'
 };
 const icon=k=>`<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[k]}"/></svg>`;
 const action=(key,label,k)=>`<button type="button" data-action="${key}" title="${label}" aria-label="${label}">${icon(k)}</button>`;
 const segments=(prop,items,label)=>`<div class="wc-segment" role="group" aria-label="${label}">${Object.entries(items).map(([key,title])=>`<button type="button" data-${prop}="${key}">${title}</button>`).join('')}</div>`;
 const tasks={
   height:['Relative height','Which ball is higher?','objects'],
   wrist:['Wrist perspective','Which ball is farther right?','camera'],
   hidden:['Occlusion','Is there enough evidence?','hidden'],
   width:['Pillar width','Experimental · Which is wider?','layout']
 };
 const fields={
  heightA:['Height A',50,320,'mm'],heightB:['Height B',50,320,'mm'],
  widthA:['Width A',65,130,'mm'],widthB:['Width B',65,130,'mm'],
  roomAzimuth:['Room angle',-180,180,'°'],roomElevation:['Room tilt',15,65,'°'],
  extraAzimuth:['Extra angle',-180,180,'°'],extraElevation:['Extra tilt',15,90,'°'],
  radius:['Ball radius',20,55,'mm'],width:['Pillar width',65,130,'mm'],
  spacing:['Separation',260,560,'mm'],depth:['Depth offset',-120,120,'mm'],
  azimuth:['Azimuth',-180,180,'°'],elevation:['Elevation',15,65,'°'],
  light:['Intensity',50,140,'%'],relight:['Relit level',25,85,'%'],clearance:['Clearance',5,30,'mm']
 };
 let s=structuredClone(api.settings||engine.sceneDefaults()),count=api.count||3,index=0,variant=0,mode='rgb',view='orbit';
 let trio,ids,drag,verified=false,revision=0,checkTimer,frame,custom=false,problem='',section;
 const home=()=>({azimuth:24,elevation:23,zoom:1});
 let cam=home();
 const current=()=>trio?.[variant];
 const chooseSection=()=>s.task==='hidden'?'hidden':s.task==='wrist'?'camera':'objects';
 const cameras=()=>s.views===1?[s.task==='wrist'?'wrist':'room']:s.views===3?['room','wrist','extra']:['room','wrist'];
 const active=k=>{
  if(k==='clearance')return s.task==='hidden';
  if(k==='widthA'||k==='widthB')return s.task==='width';
  if(k==='width')return s.task!=='width';
  if(k.startsWith('extra'))return s.views===3;
  if(k.startsWith('room'))return cameras().includes('room');
  if(k==='azimuth'||k==='elevation')return cameras().includes('wrist');
  return true;
 };
 const colorOptions=Object.keys(engine.sceneColors);
 const select=(key,label,options)=>`<label class="wc-select"><span>${label}</span><select data-choice="${key}" aria-label="${label}">${options.map(v=>`<option value="${v}">${v[0].toUpperCase()+v.slice(1)}</option>`).join('')}</select></label>`;
 function control(k){
  const [label,min,max,unit]=fields[k];
  return `<div class="wc-control">
    <div class="wc-flex"><label for="wc-${k}">${label}</label>
     <button type="button" data-vary="${k}" title="Sample ${label.toLowerCase()} across a range for this batch">Vary</button>
     <input type="number" id="wc-${k}" title="${min} to ${max} ${unit}" value="${Number(s[k])}" data-fixed="${k}" min="${min}" max="${max}" required><span>${unit}</span>
    </div>
    <input type="range" data-slide="${k}" aria-label="${label} in ${unit}" min="${min}" max="${max}">
   </div>`;
 }
 function objectPanel(){
  const groups=[
   ['objects','Balls & pillars',`<div class="wc-colors">${['A','B'].map(key=>select('color'+key,`<i data-dot="${key}"></i>Ball ${key}`,colorOptions)).join('')}</div>
   ${control('heightA')}${control('heightB')}${control('radius')}${s.task==='width'?control('widthA')+control('widthB'):control('width')}${select('shape','Pillar shape',['cylinder','box'])}`],
   ['layout','Placement & terrain',control('spacing')+control('depth')+select('terrain','Terrain',['flat','steps','ridge'])+'<p>Depth moves B relative to A. Terrain changes the surface around the pillars.</p>'],
   ['camera','Camera positions',cameras().map(id=>`<div class="wc-flex"><strong>${id[0].toUpperCase()+id.slice(1)} camera</strong><button type="button" data-align="${id}" title="Use the last orbit angle and nearest allowed tilt for the original ${id} camera">Use orbit</button></div>`+(id==='wrist'?control('azimuth')+control('elevation'):control(id+'Azimuth')+control(id+'Elevation'))).join('')+'<p>Drag the grid in Orbit, then use that angle for a camera. Tilt stays within its limits.</p>'],
   ['light','Lighting',control('light')+control('relight')+'<p>Relit level is a percentage of the original intensity.</p>']
  ];
  if(s.task==='hidden') groups.splice(1,0,['hidden','Occluder',select('cover','Covered ball',['A','B'])+control('clearance')+'<p>Clearance sets the space between the ball and the opaque cover.</p>']);
  $('.wc-sections').innerHTML=groups.map(([key,label,body])=>`<section>
   <button type="button" data-section="${key}" aria-controls="wc-panel-${key}">${icon(key)}${label}${icon('chevron')}</button>
   <div id="wc-panel-${key}" class="wc-pane">${body}</div></section>`).join('');
  openSection(section||chooseSection());
 }
 function openSection(key){
  section=key;
  for(const b of all('[data-section]')){
    const on=b.dataset.section===key;
    b.setAttribute('aria-expanded',on);
    b.nextElementSibling.hidden=!on;
  }
 }
 function ranges(){
  const keys=Object.keys(s.ranges);
  $('.wc-ranges').innerHTML=keys.map(k=>{
   const [label,min,max,unit]=fields[k];
   return `<div class="wc-flex"><span>${label} <small>${unit}</small></span>
   ${['minimum','maximum'].map((side,i)=>`<input aria-label="${label} ${side}" type="number" required data-bound="${k}" data-side="${i}" min="${min}" max="${max}" value="${s.ranges[k][i]}">`).join('<span>–</span>')}
   ${action('remove-'+k,'Fix '+label.toLowerCase()+' at this sample','close')}</div>`;
  }).join('')||'<p>All parameters are fixed. Vary one for multiple sets.</p>';
  const options=Object.keys(fields).filter(k=>!keys.includes(k)&&active(k));
  $('#wc-add').innerHTML='<option value="">Add a parameter…</option>'+options.map(k=>`<option value="${k}">${fields[k][0]}</option>`).join('');
  $('#wc-add').hidden=!options.length;
 }
 host.innerHTML=`<div class="workcell">
  <div class="wc-tasks" role="group" aria-label="Choose a vision task">
   ${Object.entries(tasks).map(([key,[name,q,id]])=>`<button type="button" data-task="${key}">${icon(id)}<span><strong>${name}</strong><small>${q}</small></span></button>`).join('')}
  </div>
  <div class="wc-grid">
   <div class="wc-tools">
    <div class="wc-head"><strong>Scene controls</strong>${action('defaults','Restore preset values','reset')}</div>
    <div class="wc-sections"></div>
   </div>
   <div class="wc-stage">
    <div class="wc-head">
     <div class="wc-angles"></div>
     <div class="wc-flex wc-pages">${action('prev','Previous set','next')}<strong></strong>${action('next','Next set','next')}</div>
    </div>
    <div class="wc-cover" hidden>${segments('cover',{both:'Show both',A:'Cover A',B:'Cover B'},'Occlusion preview')}</div>
    <div class="wc-viewer">
     <canvas tabindex="0" aria-label="Scene preview. Press A or B to select, arrows to move, Escape to clear. Use arrows without a selection to orbit."></canvas>
     <span class="wc-outline" hidden></span>
     <span class="wc-tag" data-ball="A" hidden>A</span><span class="wc-tag" data-ball="B" hidden>B</span>
     <div class="wc-zoom">${action('in','Zoom in','plus')}${action('out','Zoom out','minus')}${action('home','Reset view','expand')}</div>
     <div class="wc-tip"><span role="status"></span><button type="button" data-action="place" hidden>Position</button><button type="button" data-action="clear" hidden>Clear</button></div><span class="wc-angle"></span>
    </div>
    <div class="wc-answer" role="status"><strong class="wc-objective"></strong><span></span></div>
    <div class="wc-variants" role="group" aria-label="Compare scenes in this set">
     ${[0,1,2].map(i=>`<button type="button" data-variant="${i}"><strong></strong><span></span></button>`).join('')}
    </div>
    <div class="wc-head wc-camera-title"><strong>Camera output</strong>
     ${segments('mode',{rgb:'RGB',depth:'Depth',mask:'Mask'},'Camera representation')}
    </div>
    <div class="wc-feeds"></div>
   </div>
   <div class="wc-batch">
    <div class="wc-head"><strong>Batch settings</strong></div>
    <div class="wc-block">
     <div class="wc-flex wc-count"><label for="wc-count">Number of sets</label><div class="wc-flex">
      ${action('less','Remove one set','minus')}<input type="number" id="wc-count" required min="1" max="100" value="${count}">${action('more','Add one set','plus')}
     </div></div>
     <label class="wc-flex wc-views" for="wc-views">Cameras<select id="wc-views">
       <option value="1">One view</option><option value="2">Room + wrist</option><option value="3">Room + wrist + extra</option>
     </select></label>
     <div class="wc-total"></div>
     <div class="wc-flex wc-seed"><label for="wc-seed">Random seed</label><input id="wc-seed" type="number" required min="0" max="2147483647" value="${s.seed}">${action('shuffle','Choose a new seed','shuffle')}</div>
    </div>
    <div class="wc-block">
     <div class="wc-flex wc-difficulty"><strong>Difficulty preset</strong><span></span></div>
     ${segments('tier',{1:'1',2:'2',3:'3',4:'4',5:'5'},'Load difficulty preset')}
     <p class="wc-explain"></p>
    </div>
    <div class="wc-block wc-sampling">
     <div class="wc-flex"><strong>Vary across sets</strong><small>Min / Max</small></div>
     <p>Set 1 uses your values. Later sets sample these ranges.</p>
     <div class="wc-ranges"></div>
     <select id="wc-add" aria-label="Add a variable parameter"></select>
    </div>
    <div class="wc-bottom">
     <div role="status" class="wc-status"></div>
     <button type="button" class="wc-generate" data-action="generate">Generate batch ${icon('next')}</button>
    </div>
   </div>
  </div>
 </div>`;
 const root=$('.workcell'),canvas=$('.wc-viewer canvas'),countInput=$('#wc-count'),seedInput=$('#wc-seed');
 const initial=()=>engine.sceneDefaults(s.task,s.tier);
 function setupCameras(){
  s.views??=2;
  s.terrain??='flat';
  $('#wc-views').options[0].textContent=s.task==='wrist'?'Wrist only':'Room only';
  $('#wc-views').value=s.views;
  const ids=cameras();
  $('.wc-angles').innerHTML=segments('view',Object.fromEntries(['orbit','top',...ids].map(id=>[id,id[0].toUpperCase()+id.slice(1)])),'Preview angle');
  $('.wc-feeds').style.gridTemplateColumns=`repeat(${s.views},minmax(0,1fr))`;
  $('.wc-feeds').innerHTML=ids.map(id=>`<button type="button" data-feed="${id}" title="Open the ${id} camera and drag the preview background to aim it" aria-label="Inspect ${id} camera"><canvas width="400" height="300"></canvas><span>${icon('camera')}${id}</span></button>`).join('');
  if(!ids.includes(view)&&view!=='top')view='orbit';
 }
 function sync(sample=s){
  function pressed(prop,value){
   for(const node of all('[data-'+prop+']'))node.setAttribute('aria-pressed',node.dataset[prop]===String(value));
  }
  pressed('task',s.task);pressed('view',view);pressed('mode',mode);pressed('tier',s.tier);pressed('variant',variant);
  $('.wc-cover').hidden=s.task!=='hidden';
  pressed('cover',variant===1?s.cover:'both');
  $('.wc-difficulty span').textContent=custom?'Custom · T'+s.tier:['Easy','Light','Medium','Hard','Extreme'][s.tier-1];
  $('.wc-explain').textContent=({width:'Smaller differences in pillar width are harder to judge.',height:'Smaller height differences make the comparison harder.',wrist:'The closer the balls appear horizontally, the harder the call.',hidden:'Compare both balls, then hide one to test abstention.'})[s.task];
  $('.wc-pages strong').textContent=`${index+1} / ${count}`;
  for(const [key,state] of Object.entries({next:index===count-1,prev:index===0,less:count<=1,more:count>=100})){
    $('[data-action="'+key+'"]').disabled=state;
  }
  $('.wc-total').textContent=`${count} × 3 scenes · ${count*3} questions · ${count*3*s.views} RGB images`;
  for(const node of all('[data-choice]'))node.value=s[node.dataset.choice];
  for(const node of all('[data-dot]'))node.style.background=engine.sceneColors[s['color'+node.dataset.dot]];
  for(const node of all('[data-slide]')){
    const k=node.dataset.slide,number=$('#wc-'+k),vary=$('[data-vary="'+k+'"]');
    node.value=sample[k];
    node.style.setProperty('--pos',100*(node.value-node.min)/(node.max-node.min)+'%');
    if(document.activeElement!==number)number.value=sample[k];
    vary.setAttribute('aria-pressed',!!s.ranges[k]);
    vary.title=s.ranges[k]?'Fix at '+sample[k]+fields[k][3]:'Sample across a range instead of one value';
  }
  const labels=['Original',{height:'Change height',width:'Change width',wrist:'Turn wrist',hidden:'Cover '+s.cover}[s.task],'Relight'];
  for(const [i,button] of all('[data-variant]').entries()){
   button.querySelector('strong').textContent=labels[i];
   button.querySelector('span').textContent=shortAnswer(trio?.[i]);
  }
 }
 function shortAnswer(item){
  if(!item)return '—';
  const v=item.answer;
  if(v==='CANNOT_DETERMINE')return 'Abstain';
  if(v==='SAME_WITHIN_25_MM')return 'Within 25 mm';
  if(s.task==='width')return 'Pillar '+v+' wider';
  return 'Ball '+v+(s.task==='wrist'?' right':' higher');
 }
 function status(){
  const node=$('.wc-status');
  node.classList.toggle('wc-error',!!problem);
  node.textContent=problem||(verified?'Preview verified · Set '+(index+1)+' of '+count:'Checking preview…');
  if(verified&&!problem)node.insertAdjacentHTML('afterbegin',icon('check'));
  $('.wc-generate').disabled=!!problem||!verified||!!api.busy;
 }
 function preview(){
  frame=null;
  if(!root.isConnected)return;
  const n=revision;
  try{
   const invalid=all('input[type=number]').find(el=>!el.validity.valid);
   if(invalid){
    const name=invalid.getAttribute('aria-label')||invalid.labels?.[0]?.textContent||'Value';
    problem=name+' needs a whole number from '+invalid.min+' to '+invalid.max+'.';
    status();return;
   }
   const seen=new Set();
   for(let i=0;i<count;i++){
    const row=engine.sceneSample(s,i),id=Object.keys(fields).filter(active).map(k=>row[k]).join('/');
    if(seen.has(id))throw Error('Two sets are identical. Widen a range, add a parameter or reduce the set count.');
    seen.add(id);
   }
   trio=engine.scenePreview(s,index);
   sync(trio[0].settings);
   drawAll();
   checkTimer=setTimeout(async()=>{
    try{
     const result=await engine.sceneSet(structuredClone(s),index);
     if(n!==revision||!root.isConnected)return;
     verified=result.every(item=>item.verified);
     if(!verified)problem='Preview failed verification. Adjust the scene or reset the preset.';
     status();
    }catch(e){if(n===revision){problem=e.message;status()}}
   },110);
  }catch(e){
   problem=e.message;
   // Keep the object editor responsive while the batch itself has duplicates.
   try{trio=engine.scenePreview(s,index);sync(trio[0].settings);drawAll()}catch{trio=null;sync();ids=null;$('.wc-answer span').textContent=problem}
   status();
  }
 }
 function changed(){
  revision++;
  verified=false;problem='';
  clearTimeout(checkTimer);
  index=clamp(index,0,count-1);
  if(!frame)frame=requestAnimationFrame(preview);
  status();
  api.onChange(structuredClone(s),count);
 }
 let picked=null;
 function selection(item,w,h){
  const box=$('.wc-outline'),tip=$('.wc-tip span');
  box.hidden=true;
  if(picked){
   // Bound only visible pixels. The overlay stays out of the exported camera images.
   const body=item.spec.bodies.findIndex(b=>b.id===picked)+1;
   let x0=canvas.width,x1=-1,y0=canvas.height,y1=-1;
   if(body)for(let i=ids.indexOf(body);i>=0;i=ids.indexOf(body,i+1)){
    const x=i%canvas.width,y=Math.floor(i/canvas.width);
    x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=y;
   }
   if(x1>=0){
    box.hidden=false;
    Object.assign(box.style,{left:x0*w/canvas.width-4+'px',top:y0*h/canvas.height-4+'px',
     width:(x1+1-x0)*w/canvas.width+8+'px',height:(y1+1-y0)*h/canvas.height+8+'px'});
   }else picked=null;
  }
  const canMove=!variant&&(view==='top'||view==='orbit');
  $('[data-action=place]').hidden=!picked||(view==='top'&&!variant);
  $('[data-action=clear]').hidden=!picked;
  if(picked){
   const ball=picked.length===1;
   const label=(ball?'Ball ':'Pillar ')+picked.at(-1);
   const hint=!canMove?'Position in original':ball&&view==='orbit'?'Drag to set height':'Drag to move pair';
   tip.textContent=label+' selected · '+hint;
  }else if(cameras().includes(view)){
   tip.textContent=view==='wrist'&&variant===1&&s.task==='wrist'?'Drag the background to aim the original wrist camera':'Drag the background to aim the '+view+' camera';
  }else tip.textContent=!canMove?'Select an object to reposition it':view==='top'?'Drag either ball to move the pair':'Select a ball for height · Drag a pillar to move the pair';
  canvas.title=tip.textContent;
 }
 function clearSelection(){
  picked=null;drag=null;draw();
 }
 function draw(){
  const item=current();
  if(!item||!root.isConnected)return;
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  const scale=Math.min(2,window.devicePixelRatio||1,1400/w);
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  const lens=view==='orbit'?cam:view==='top'?{azimuth:0,elevation:90,zoom:1}:view;
  ids=engine.drawScene(canvas,item,lens,mode);
  selection(item,w,h);
  const angle=typeof lens==='string'?item[lens]:lens;
  $('.wc-angle').textContent=(view==='orbit'?'Orbit':view[0].toUpperCase()+view.slice(1))+' · '+Math.round(wrap(angle.azimuth))+'° / '+Math.round(angle.elevation)+'°';
  for(const tag of all('[data-ball]')){
   const body=item.spec.bodies.find(b=>b.id===tag.dataset.ball);
   tag.hidden=!body||!['orbit','top'].includes(view)||(s.task==='hidden'&&variant===1);
   if(tag.hidden)continue;
   const [x,y]=ids.project(body.position);
   const anchor=y/canvas.height*h-body.size[2]*.5*ids.pixelsPerMetre*h/canvas.height;
   tag.style.left=x/canvas.width*100+'%';tag.style.top=anchor+'px';
   tag.hidden=anchor<29||x<0||x>=canvas.width;
  }
 }
 function drawAll(){
  draw();
  const item=current();
  if(!item)return;
  for(const button of all('[data-feed]')){
   engine.drawScene(button.querySelector('canvas'),item,button.dataset.feed,mode);
   button.setAttribute('aria-pressed',button.dataset.feed===view);
  }
  const margin=item.marginMm;
  const gap=Number.isFinite(margin)&&item.answer!=='CANNOT_DETERMINE'?' · '+Math.abs(margin).toFixed(1)+' mm '+(s.task==='width'?'width gap':s.task==='wrist'?'horizontal gap':'height gap'):'';
  $('.wc-objective').textContent={
    height:'Which ball centre is higher above the table?',
    wrist:'Which ball is farther right in the wrist camera?',
    hidden:'Which ball is higher? Abstain if either ball is hidden.',
    width:'Which pillar is wider beneath its ball?'
  }[s.task];
  $('.wc-answer span').textContent='Reference · '+shortAnswer(item)+gap;
 }
 function setRange(k,enable){
  const [,lo,hi]=fields[k];
  if(enable){
   const delta=Math.max(1,Math.round((hi-lo)*.12));
   s.ranges[k]=[Math.max(lo,s[k]-delta),Math.min(hi,s[k]+delta)];
  }else{
   s[k]=trio?.[0]?.settings[k]??s[k];
   delete s.ranges[k];
  }
  ranges();custom=true;changed();
 }
 function fix(k,x){
  const [,lo,hi]=fields[k];
  if(s.ranges[k]){delete s.ranges[k];ranges()}
  s[k]=clamp(Math.round(x),lo,hi);
  custom=true;
 }
 function wrap(degrees){return ((degrees+180)%360+360)%360-180}
 function focusTask(){
  variant=s.task==='hidden'?1:0;
  view=s.task==='wrist'?'wrist':'orbit';
 }
 function preset(task,tier){
  section=null;
  const defaults=engine.sceneDefaults(task,tier);
  if(task===s.task)for(const key of ['metric','threshold'])if(s[key]!==undefined)defaults[key]=s[key];
  s={...defaults,seed:s.seed,views:s.views};
  index=0;trio=null;ids=null;picked=null;cam=home();focusTask();custom=false;
  setupCameras();objectPanel();ranges();changed();
 }
 function zoom(factor){
  view='orbit';cam.zoom=clamp(cam.zoom*factor,.65,2.4);
  sync(trio?.[0].settings);drawAll();
 }
 root.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(!button||button.disabled)return;
  const d=button.dataset,k=d.action;
  if(d.cover&&s.task==='hidden'){
   picked=null;
   variant=d.cover==='both'?0:1;
   if(variant&&d.cover!==s.cover){s.cover=d.cover;custom=true;changed()}
   else{sync(trio?.[0].settings);drawAll()}
   return;
  }
  if(k==='clear'){clearSelection();canvas.focus({preventScroll:true});return}
  if(k==='place'){
   view='top';variant=0;openSection('layout');sync(trio?.[0].settings);drawAll();
   canvas.focus({preventScroll:true});return;
  }
  if(d.task){if(d.task!==s.task)preset(d.task,s.tier);return}
  if(d.tier||k==='defaults'){preset(s.task,Number(d.tier||s.tier));return}
  if(d.section){openSection(d.section===section?null:d.section);return}
  if(d.align){
   const wrist=d.align==='wrist';
   fix(wrist?'azimuth':d.align+'Azimuth',wrap(cam.azimuth));
   fix(wrist?'elevation':d.align+'Elevation',cam.elevation);
   index=variant=0;view=d.align;changed();return;
  }
  if(d.vary){setRange(d.vary,!s.ranges[d.vary]);return}
  if(k?.startsWith('remove-')){setRange(k.slice(7),false);return}
  if(k==='generate'){
   if(verified&&!problem&&!api.busy)api.generate(structuredClone(s),count);
   return;
  }
  if(k==='shuffle'){s.seed=crypto.getRandomValues(new Uint32Array(1))[0]%1000000;seedInput.value=s.seed;changed();return}
  if(k==='more'||k==='less'){count=clamp(count+(k==='more'?1:-1),1,100);countInput.value=count;changed();return}
  if(k==='next'||k==='prev'){index+=k==='next'?1:-1;changed();return}
  if(k==='in'||k==='out'){zoom(k==='in'?1.16:1/1.16);return}
  if(k==='home'){view='orbit';cam=home()}
  if(d.view||d.feed)view=d.view||d.feed;
  if((d.feed||d.view)&&cameras().includes(view)){picked=null;openSection('camera')}
  if(d.mode)mode=d.mode;
  if(d.variant!==undefined)variant=Number(d.variant);
  sync(trio?.[0].settings);drawAll();
 });
 root.addEventListener('input',event=>{
  const node=event.target,d=node.dataset,x=node.valueAsNumber;
  if(node.id==='wc-add'){if(node.value)setRange(node.value,true);return}
  if(!node.validity.valid){changed();return}
  if(node.id==='wc-views'){
   s.views=Number(node.value);
   for(const k of Object.keys(s.ranges))if(!active(k))delete s.ranges[k];
   section='camera';
   setupCameras();objectPanel();ranges();changed();return;
  }
  if(node===countInput)count=x;
  else if(node===seedInput)s.seed=x;
  else if(d.slide||d.fixed)fix(d.slide||d.fixed,x);
  else if(d.choice){
   if(d.choice.startsWith('color')){
    const other=d.choice==='colorA'?'colorB':'colorA';
    if(node.value===s[other])s[other]=s[d.choice];
   }
   s[d.choice]=node.value;custom=true;
  }else if(d.bound){s.ranges[d.bound][Number(d.side)]=x;custom=true}
  changed();
 });
 root.addEventListener('keydown',e=>{if(e.key==='Escape'&&picked)clearSelection()});
 function aim(camera,origin,turn,tilt){
  const wrist=camera==='wrist';
  if(wrist&&s.task==='wrist'&&variant===1){
   variant=0;
   sync(trio[0].settings);drawAll();
  }
  openSection('camera');
  if(turn!=null)fix(wrist?'azimuth':camera+'Azimuth',wrap(origin.azimuth+turn));
  if(tilt!=null)fix(wrist?'elevation':camera+'Elevation',origin.elevation+tilt);
  changed();
 }
 canvas.addEventListener('keydown',e=>{
  if(/^[ab]$/i.test(e.key)&&current()){
   picked=e.key.toUpperCase();variant=0;view='top';openSection('layout');sync(trio[0].settings);drawAll();return;
  }
  if(e.key==='+'||e.key==='-'){e.preventDefault();zoom(e.key==='+'?1.1:1/1.1);return}
  if(!e.key.startsWith('Arrow'))return;
  e.preventDefault();
  if(picked&&current()){
   const horizontal=e.key==='ArrowLeft'||e.key==='ArrowRight';
   const field=horizontal?'spacing':'depth';
   const sign=(picked.endsWith('A')?-2:2)*(e.key==='ArrowLeft'||e.key==='ArrowDown'?-1:1);
   variant=0;view='top';openSection('layout');
   fix(field,(s.ranges[field]?current().settings:s)[field]+sign*(e.shiftKey?10:1));changed();return;
  }
  if(cameras().includes(view)&&trio){
   aim(view,trio[0][view],e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:null,e.key==='ArrowUp'?1:e.key==='ArrowDown'?-1:null);
   return;
  }
  cam.azimuth+=(e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0)*6;
  cam.elevation=clamp(cam.elevation+(e.key==='ArrowUp'?1:e.key==='ArrowDown'?-1:0)*4,7,80);
  zoom(1);
 });
 canvas.addEventListener('pointerdown',e=>{
  if(!ids||e.button!==0||!current())return;
  const scale=canvas.width/canvas.clientWidth;
  const id=ids[Math.floor(e.offsetY*canvas.height/canvas.clientHeight)*canvas.width+Math.floor(e.offsetX*scale)];
  const key=current().spec.bodies[id-1]?.id;
  picked=['A','B','pillarA','pillarB'].includes(key)?key:null;
  canvas.focus({preventScroll:true});
  selection(current(),canvas.clientWidth,canvas.clientHeight);
  if(cameras().includes(view)&&!id){
   drag={camera:view,origin:trio[0][view],x:e.clientX,y:e.clientY,pointer:e.pointerId};
   canvas.setPointerCapture(e.pointerId);
   return;
  }
  if(!['orbit','top'].includes(view))return;
  const moveBall=variant===0&&view==='orbit'&&(key==='A'||key==='B');
  const movePair=variant===0&&(key==='pillarA'||key==='pillarB'||(view==='top'&&(key==='A'||key==='B')));
  if(view==='top'&&!movePair)return;
  drag={x:e.clientX,y:e.clientY,pointer:e.pointerId,cam:{...cam},mm:1000*scale/ids.pixelsPerMetre,
    direction:movePair?(key.endsWith('A')?-2:2):0,settings:current().settings,
    key:moveBall?'height'+key:null,start:current().settings['height'+key]};
  if(moveBall)openSection('objects');
  if(movePair)openSection('layout');
  canvas.setPointerCapture(e.pointerId);
 });
 canvas.addEventListener('pointermove',e=>{
  if(!drag||drag.pointer!==e.pointerId)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(drag.camera){
   if(!drag.moved&&Math.hypot(dx,dy)<2)return;
   drag.moved=true;
   drag.turn||=Math.abs(dx)>=2;drag.tilt||=Math.abs(dy)>=2;
   aim(drag.camera,drag.origin,drag.turn?-dx*.45:null,drag.tilt?dy*.36:null);
   return;
  }
  if(drag.direction){
   if(Math.hypot(dx,dy)<1)return;
   const angle=view==='top'?0:cam.azimuth*Math.PI/180,tilt=view==='top'?1:Math.sin(cam.elevation*Math.PI/180);
   const u=dx*drag.mm*drag.direction,v=-dy*drag.mm*drag.direction/tilt;
   fix('spacing',drag.settings.spacing+u*Math.cos(angle)-v*Math.sin(angle));
   fix('depth',drag.settings.depth+u*Math.sin(angle)+v*Math.cos(angle));
   changed();
  }else if(drag.key){
   if(Math.abs(dy)<1)return;
   fix(drag.key,drag.start-dy*drag.mm/Math.cos(cam.elevation*Math.PI/180));
   changed();
  }else{
   cam.azimuth=drag.cam.azimuth-dx*.45;
   cam.elevation=clamp(drag.cam.elevation+dy*.36,7,80);
   draw();
  }
 });
 canvas.addEventListener('lostpointercapture',()=>{drag=null});
 const resize=new ResizeObserver(()=>{if(!root.isConnected){resize.disconnect();return}draw()});
 resize.observe(canvas);
 custom=Object.keys(initial()).some(k=>k!=='seed'&&JSON.stringify(initial()[k])!==JSON.stringify(s[k]));
 focusTask();setupCameras();objectPanel();ranges();sync();changed();
}
