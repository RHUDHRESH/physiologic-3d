function guideSteps(current){
 return '<div class="guideSteps" role="list" aria-label="Create tests">'+['Equipment','Question','Customize','Create'].map((label,i)=>
  '<span role="listitem" '+(current===i+1?'aria-current="step"':current>i+1?'class="complete"':'')+'><b>'+(current>i+1?icon('check'):i+1)+'</b>'+label+'</span>'
 ).join('')+'</div>'
}

// Every Create entry point asks the same two questions before opening the editor.
function guideCreate(actions,initial){
 const sections={
  arm:['Robotic arm','See where the arm can pick up a part and what gets in its way.',[
   ['pick','Can it pick up the part?','Check reach, grip, joint limits and obstacles together.'],
   ['reach','Can it reach the part?','See how far the arm can stretch and lower.'],
   ['collision','Will the arm hit the post?','Check for contact at points along the move.'],
   ['grip','Will the part fit?','Compare the opening between the fingers with the width of the part.'],
   ['limits','Can it turn far enough?','Check how far the shoulder, elbow and wrist need to turn.'],
   ['mixed','Ask a mix of questions','Rotate through all five questions across the set.']
  ]],
  floor:['Mobile robot','Find a path around obstacles and see how much space it needs.',[
   ['route','Can it get to the destination?','Draw walls, move the start and goal, and set the robot width.'],
   ['sizing','How wide can the robot be?','Find the widest square robot that fits along a route.'],
   ['distance','How far does it need to travel?','Measure the shortest path in metres.'],
   ['visibility','Can it see the destination?','Check whether walls block the view.'],
   ['placement','Does a pallet fit at the drop point?','Set pallet dimensions and move the goal.'],
   ['capacity','How many pallets fit?','Count open slots on a fixed pallet grid.'],
   ['groups','How many groups of obstacles are there?','Count connected obstacles.'],
   ['rules','Combine my own requirements','For example, require a path under 6 m and an open drop point.']
  ]],
  parts:['Parts on a workbench','Compare size, position and distance in measured drawings.',[
   ['right','Which part is on the right?','Rotate the view and choose when to call it a tie.'],
   ['higher','Which part is taller?','Vary part heights and set the allowed difference.'],
   ['nearest','Which part is nearer the target?','Compare the distance from each center to a crosshair.'],
   ['count','Can it count the parts?','Place two to eight parts and count those on the right.'],
   ['clearance','Will the jaws fit around part A?','Set the opening and generate parts on both sides of that limit.'],
   ['occlusion','Is there a clear view between parts?','Test whether a post blocks the line between two centers.'],
   ['mixed','Mix all six skills','Create a set with different kinds of visual questions.']
  ]],
  camera:['Robot camera','See what changes when you move the camera or block its view.',[
   ['wrist_horizontal_order','Which object is on the right?','Turn the wrist camera while the two objects stay put.'],
   ['world_height_order','Which object is higher?','Move one object vertically, then change only the light.'],
   ['hidden','When should the AI say it cannot tell?','Include blocked views alongside visible cases.']
  ]]
 };
 // Keep the arm and route tied to the real presets. The machined parts and
 // camera below are illustrations for choosing equipment, never test inputs.
 const sample=modules.arm.makeArm({family:'pick',count:1,target:{x:380,y:100,z:82},partWidth:48,yaw:15,fixture:{x:275,y:310}}).rows[0];
 function armPreview(angle){return armSpatial(sample.meta,angle,{thumbnail:true})}
 function art(key){
  if(key==='arm')return armPreview(34);
  if(key==='floor'){
   const w=preset('warehouse');
   return scene(w,0,path(w))
  }
  if(key==='camera'&&typeof sweepData!=='undefined'&&sweepData[5]?.image){
   return '<img alt="" src="'+sweepData[5].image+'"><span class="guideViewfinder"><i></i></span>'
  }
  return illustratedParts(key)
 }
 function illustratedParts(key){
  const colors={
   steel:['#455f72','#a0b1c0','#e4ecf2','#94aebb','#527185','#2f4554','#d7e2e8'],
   teal:['#005d56','#00b796','#66eec7','#1eb79e','#008575','#004236','#53e3c1'],
   orange:['#9b4108','#ff8729','#ffc077','#ff933f','#d55c0a','#9c3c04','#ffb959']
  };
  function barrel(r,h,color){
   const ry=r*.48;
   return '<path d="M-'+r+' 0v'+h+'a'+r+' '+ry+' 0 0 0 '+r*2+' 0V0" fill="url(#guide'+color+')"/>'+
    '<ellipse rx="'+r+'" ry="'+ry+'" fill="'+colors[color][6]+'" stroke="#f6ffff" stroke-opacity=".55"/>'
  }
  function part(x,y,r,h,color){
   const holes=Array.from({length:8},(_,i)=>'<ellipse cx="'+Math.cos(i*Math.PI/4)*r*.78+'" cy="'+Math.sin(i*Math.PI/4)*r*.37+'" rx="'+r*.069+'" ry="'+r*.037+'" fill="#233441" stroke="#fff" stroke-width=".7"/>').join('');
   return '<g transform="translate('+x+' '+y+')"><ellipse rx="'+r*1.14+'" ry="'+r*.53+'" fill="#020e15" opacity=".56"/>'+
    '<g transform="translate(0 -15)">'+barrel(r,15,'steel')+holes+
    '<g transform="translate(0 -'+h+')">'+barrel(r*.58,h,color)+
    '<ellipse rx="'+r*.34+'" ry="'+r*.16+'" fill="#233b48" stroke="#effcfb"/>'+
    '<ellipse cy="2" rx="'+r*.27+'" ry="'+r*.11+'" fill="#0c2231"/>'+
    '</g></g></g>'
  }
  const gradients=Object.entries(colors).map(([key,stops])=>'<linearGradient id="guide'+key+'">'+stops.slice(0,6).map((c,i)=>'<stop offset="'+i/5+'" stop-color="'+c+'"/>').join('')+'</linearGradient>').join('');
  return '<svg viewBox="0 0 440 220"><defs>'+gradients+'</defs>'+
   part(212,88,50,25,'steel')+part(114,146,66,53,'orange')+part(315,141,71,83,'teal')+part(222,184,52,32,'steel')+
   '<g class="guideMeasure" fill="none" stroke="#82ecd9" stroke-width="1.6"><path d="M270 44h-35m0 82h20m-14-82v82m-4-76 4-6 4 6m-8 70 4 6 4-6"/><path stroke-dasharray="4 4" d="M248 44h30M44 78h143"/></g></svg>'
 }
 // The diagrams isolate the one thing each question changes.
 function armDiagram(id){
  if(id==='pick')return armPreview(34);
  const target='<circle r="15" fill="#ef7a26" stroke="#ffbc72" stroke-width="2"/><circle r="7" fill="#96460f"/>';
  const pivot='<circle r="14" fill="#a1b6c3" stroke="#f3fcff" stroke-width="2"/><circle r="8" fill="#325464"/>';
  const joint='<g transform="translate(51 105)">'+pivot+'</g>';
  const link='<path d="M51 105 136 53 217 106" stroke="#cedde6" stroke-width="20" stroke-linejoin="round" stroke-linecap="round"/>'+
   '<path d="M72 92 117 64M155 66 197 93" stroke="#039981" stroke-width="5"/><g transform="translate(136 53)">'+pivot+'</g>';
  const arrows='<path stroke="#75efd8" stroke-width="2" d="M112 128h76m-70-4-6 4 6 4m64-8 6 4-6 4"/>';
  const jaws='<path d="M138 0h24v28h-24z" fill="#597584"/><rect x="86" y="26" width="128" height="25" rx="5" fill="#c8dbe3"/>'+
   [0,1].map(i=>'<g transform="translate('+(i?182:103)+' 48)"><g class="guideJaw'+i+'"><rect width="15" height="60" rx="2" fill="#8ca6b5"/><path d="M0 44h15v16H0z" fill="#1ebfa1"/></g></g>').join('');
  const frames={
   reach:'<path d="M116 8A117 117 0 0 1 165 129L219 141A171 171 0 0 0 189 4" fill="#2cceac22"/><path stroke="#76efda" stroke-dasharray="5 5" d="M189 4A171 171 0 0 1 218 140"/><g transform="translate(248 105)">'+target+'</g><g class="guideSwing">'+link+'</g>'+joint,
   collision:'<g transform="translate(201 96)"><circle r="32" class="guideAlert" fill="#fb7826" opacity=".26"/><circle r="22" stroke="#ffc35b" stroke-width="2" fill="#efa31b"/><circle r="15" stroke="#ffeabc"/></g><g class="guideBump">'+link+'</g>'+joint,
   grip:'<rect x="123" y="62" width="54" height="52" rx="5" fill="#f48832" stroke="#ffd098" stroke-width="2"/>'+jaws+arrows,
   limits:'<g transform="translate(150 81)"><path d="M-80 37A88 68 0 1 1 80 37" stroke="#57e0c4" stroke-width="2" stroke-dasharray="5 4"/><path d="m69 35 11 2 4-11" stroke="#57e0c4" stroke-width="2"/><g class="guideTurn"><rect x="-57" y="-11" width="114" height="22" rx="6" fill="#b5c9d4"/><path d="M-47 -11v22M47 -11v22" stroke="#0dac8e" stroke-width="7"/>'+pivot+'</g></g>',
   mixed:['#f9a14b','#1cb599','#bfdeec'].map((c,i)=>'<g transform="translate('+(91+i*33)+' '+(51+i*12)+') rotate('+(i*12-12)+')"><g class="guideSheet'+i+'"><rect x="-27" y="-30" width="87" height="86" rx="7" fill="#142e3b" stroke="'+c+'" stroke-width="2"/><path d="M-15 42h57M-15 31h35M-10 13 15 -13 42 12" stroke="'+c+'" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/><circle cx="15" cy="-13" r="6" fill="'+c+'"/></g></g>').join('')
  };
  return '<svg viewBox="0 0 300 144" fill="none">'+frames[id]+'</svg>'
 }
 function card(id,key,title,sub,illustration,recommended=false){
  return '<button type="button" id="'+id+'"><span aria-hidden="true" class="guidePicture '+key+'">'+illustration+'</span>'+
   '<span class="guideDescription"><span><b>'+title+'</b><small>'+sub+'</small></span>'+icon('next')+'</span>'+
   (recommended?'<span class="guideRecommended">Recommended</span>':'')+'</button>'
 }
 function bindPreview(id){
  const card=$(id);
  if(!card||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const preview=card.querySelector('.guidePicture');
  let timer=0;
  function animate(){
   clearInterval(timer);
   let frame=0;
   timer=setInterval(()=>{
    if(!card.isConnected||++frame>=24)clearInterval(timer);
    if(card.isConnected)preview.innerHTML=armPreview(34-20*Math.sin(frame*Math.PI/24)**2)
   },40)
  }
  card.onpointerenter=event=>{if(event.pointerType==='mouse')animate()};
  card.onfocus=()=>{if(card.matches(':focus-visible'))animate()}
 }
 function display(key){
  const group=sections[key];
  const top=heading(group?'What do you want to check?':'What are you working with?',
   group?'Pick one question. You can adjust the example to match your setup.':'Choose the closest example. We’ll help you turn it into visual tests.',guideSteps(group?2:1));
  function edit(kind,id,title){
   actions[kind](id);
   if(kind==='arm')return;
   const el=document.createElement('div');
   el.className='guideTrail';
   el.innerHTML=btn('guideChange',sections[kind][0],'back','ghost green')+icon('right')+'<span>'+title+'</span><b>3 · Customize</b>';
   main.prepend(el);
   on('guideChange',()=>actions.back(kind))
  }
  let content;
  if(!group){
   content='<div class="guideGrid">'+Object.entries(sections).map(([id,[title,sub]])=>card('choose'+id,id,title,sub,art(id))).join('')+'</div>'+
    '<div class="guideExample">'+btn('guideDemo','Try the robotic arm example','play','ghost green')+btn('guideOrder','Request a custom arm batch','layers')+'</div>'
  }else{
   const back='<div class="row guideBack">'+btn('guideBack','Change equipment','back','ghost green')+'<span>'+group[0]+'</span></div>';
   if(key==='arm'){
    content=back+'<div class="guideGrid guideTasks">'+group[2].map(([id,title,sub])=>card('task_'+id,id,title,sub,armDiagram(id),id==='pick')).join('')+'</div>'
   }else{
    content=back+'<div class="guideSplit"><div class="guidePicture '+key+'" aria-hidden="true">'+art(key)+'</div><div class="guideOptions">'+
     group[2].map(([id,title,sub])=>'<button id="task_'+id+'"><span><b>'+title+'</b><small>'+sub+'</small></span>'+icon('right')+'</button>').join('')+'</div></div>'
   }
  }
  main.innerHTML='<div class="guide">'+top+content+'</div>';
  window.scrollTo(0,0);
  if(!group){
   for(const k of Object.keys(sections))on('choose'+k,()=>display(k));
   on('guideDemo',()=>edit('arm','pick'));
   on('guideOrder',()=>actions.order());
   bindPreview('choosearm');
   return
  }
  on('guideBack',()=>display());
  if(key==='arm')bindPreview('task_pick');
  for(const [id,title] of group[2])on('task_'+id,()=>edit(key,id,title))
 }
 display(initial)
}
