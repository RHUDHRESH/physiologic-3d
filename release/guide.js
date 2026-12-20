// Every Create entry point asks the same two questions before opening the editor.
function guideCreate(actions,initial){
 const sections={
  arm:['Pick-and-place arm','Check a move before trying it on a machine.',[
   ['pick','Can the arm pick up the part?','Check reach, joint angles, jaw width and obstacles together.'],
   ['reach','Is the part within reach?','Set both link lengths, the target and how far the tool can lower.'],
   ['limits','Can the wrist turn far enough?','Set the starting pose and limits for all three rotating joints.'],
   ['grip','Does the gripper open wide enough?','Compare the jaw opening with your part width.'],
   ['collision','Could the arm hit a post?','Place a post and choose how many positions to check along the move.'],
   ['mixed','Test all five skills separately','Mix individual checks and complete pick decisions.']
  ]],
  floor:['Mobile robot','Check routes and fit in a floor layout.',[
   ['route','Can it get to the destination?','Draw walls, move the start and goal, and set the robot width.'],
   ['sizing','How wide can the robot be?','Find the widest square robot that fits along a route.'],
   ['distance','How far does it need to travel?','Measure the shortest path in metres.'],
   ['visibility','Can it see the destination?','Check whether walls block the view.'],
   ['placement','Does a pallet fit at the drop point?','Set pallet dimensions and move the goal.'],
   ['capacity','How many pallets fit?','Count open slots on a fixed pallet grid.'],
   ['groups','How many groups of obstacles are there?','Count connected obstacles.'],
   ['rules','Combine my own requirements','For example, require a path under 6 m and an open drop point.']
  ]],
  parts:['Parts on a workbench','Make questions from measured part drawings.',[
   ['right','Can the robot tell left from right?','Rotate the view and adjust how close two parts can be before they count as tied.'],
   ['higher','Which part is taller?','Vary part heights and set the allowed difference.'],
   ['nearest','Which part is nearer the target?','Compare the distance from each center to a crosshair.'],
   ['count','Can it count the parts?','Place two to eight parts and count those on the right.'],
   ['clearance','Will the jaws fit around part A?','Set the opening and generate parts on both sides of that limit.'],
   ['occlusion','Is there a clear view between parts?','Test whether a post blocks the line between two centers.'],
   ['mixed','Mix all six skills','Create a set with different kinds of visual questions.']
  ]],
  camera:['Robot camera','Try lighting, viewpoint and hidden objects.',[
   ['wrist_horizontal_order','Which object is on the right?','Turn the wrist camera while the two objects stay put.'],
   ['world_height_order','Which object is higher?','Move one object vertically, then change only the light.'],
   ['hidden','When should the AI say it cannot tell?','Include blocked views alongside visible cases.']
  ]]
 };
 const sample=modules.arm.makeArm({family:'pick',count:1,target:{x:400,y:120,z:75},partWidth:48,yaw:15,fixture:{x:265,y:250}}).rows[0];
 function art(key){
  if(key==='arm')return armSpatial(sample.meta,35);
  if(key==='parts')return modules['vision-maker'].makeVision({family:'right',count:1,objects:5}).rows[0].svg;
  if(key==='floor')return scene(preset('warehouse'));
  return '<img alt="Two markers seen from a wrist camera" src="'+sweepData[5].image+'">'
 }
 function steps(selected){
  return '<div class="guideSteps">'+['Equipment','Test','Tailor'].map((x,i)=>'<span '+(i===selected?'aria-current="step"':'')+'><b>'+(i+1)+'</b>'+x+'</span>').join('')+'</div>'
 }
 function display(key){
  const group=sections[key],stage=group?1:0;
  const top=heading(group?'What do you need to check?':'What do you have?',group?group[0]+' · Choose a test to set its measurements.':'Choose the equipment or scene you want the AI to reason about.',steps(stage));
  main.innerHTML='<div class="guide">'+top+(group?'<div class="guideSplit"><section><div class="guidePicture '+key+'">'+art(key)+'</div><div class="row guideBack"><b>'+group[0]+'</b>'+btn('guideBack','Change equipment','back','green ghost')+'</div></section><div class="guideOptions">'+group[2].map(([id,title,sub],i)=>'<button id="task_'+id+'"><span><b>'+title+'</b><small>'+sub+'</small></span>'+icon('right')+'</button>').join('')+'</div></div>':
   '<div class="guideGrid">'+Object.entries(sections).map(([id,[title,sub]])=>'<button id="choose'+id+'"><span class="guidePicture '+id+'">'+art(id)+'</span><span class="guideDescription"><span><b>'+title+'</b><small>'+sub+'</small></span>'+icon('right')+'</span></button>').join('')+'</div>')+'</div>';
  window.scrollTo(0,0);
  if(!group){for(const k of Object.keys(sections))on('choose'+k,()=>display(k));return}
  on('guideBack',()=>display());
  for(const [id,title] of group[2])on('task_'+id,()=>{
   actions[key](id);
   const el=document.createElement('div');el.className='guideTrail';el.innerHTML=btn('guideChange',group[0],'back','ghost green')+icon('right')+'<span>'+title+'</span><b>3 · Tailor</b>';
   main.prepend(el);
   on('guideChange',()=>actions.back(key))
  })
 }
 display(initial)
}
