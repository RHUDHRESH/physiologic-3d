import { rigidPreset } from './rigid.mjs';

// Each rule measures the tracked body. Relative values are target minus reference.
export const measures = {
  goal: ['Distance to goal edge · XY', 'm'],
  travel: ['Displacement from start', 'm'],
  height: ['Center height', 'm'],
  x: ['World X', 'm'],
  y: ['World Y', 'm'],
  above: ['Height above reference', 'm', 'peer'],
  distance: ['Center distance to reference', 'm', 'peer'],
  right: ['Right of reference in camera', 'px', 'peer', 'camera'],
  visible: ['Target pixels in camera', 'px', null, 'camera'],
  peak: ['Highest sampled center', 'm'],
  drift: ['Largest sampled XY drift', 'm'],
  contacts: ['Peak contacts in scene', 'contacts']
}
export function defaultTask(name='Untitled task'){
  return {name, mode:'all', rules:[{metric:'goal', op:'<=', threshold:0}],
    camera:{azimuth:28,elevation:36,zoom:1}}
}
export function cameraPreset(type){
  const spec=rigidPreset('push')
  const sphere=(id,x,z,color)=>({id,shape:'sphere',position:[x,0,z],size:[.28,.28,.28],
    color,fixed:false,mass:1,yaw:0,friction:.5})
  const box=(id,x,y,h,size,color)=>({id,shape:'box',position:[x,y,h/2],size:[...size,h],
    color,fixed:true,mass:1,yaw:0,friction:.5})
  spec.bodies=[sphere('orange',.50,.84,'#ef7438'),sphere('teal',-.5,.52,'#008f80'),
    box('standA',.5,0,.70,[.4,.4],'#728598'),box('standB',-.5,0,.38,[.4,.4],'#728598')]
  spec.target='orange'
  spec.duration=.6
  spec.action={type:'release',body:'orange'}
  const preset={
    height:['Is orange higher by at least 25 mm?', 'above',.025,20,16],
    wrist:['Is orange on the right in the wrist view?', 'right',1,145,64],
    hidden:['Is the orange marker fully hidden?', 'visible',0,0,7]
  }[type]
  if(!preset)throw Error('Unknown camera test')
  if(type==='hidden')spec.bodies.push(box('screen',.5,-.5,1.3,[.72,.06],'#395467'))
  const [name,metric,threshold,azimuth,elevation]=preset
  spec.task={name,mode:'all',camera:{azimuth,elevation,zoom:1},rules:[
    {metric,op:type==='hidden'?'<=':'>=',threshold,...(type==='hidden'?{}:{peer:'teal'})}]}
  return spec
}
export function checkTask(spec){
  const {task:t}=spec
  if(!t || typeof t.name!=='string'||!t.name.trim()||t.name.length>100)return 'Give the task a name of up to 100 characters.'
  if(!['all','any'].includes(t.mode)||!Array.isArray(t.rules)||!t.rules.length||t.rules.length>8)return 'Choose one to eight checks and a valid scoring mode.'
  const cam=t.camera
  if(!cam || ![cam.azimuth,cam.elevation,cam.zoom].every(Number.isFinite)||Math.abs(cam.azimuth)>3600||
    cam.elevation<4||cam.elevation>90||cam.zoom<.15||cam.zoom>4)return 'Invalid task camera.'
  for(const r of t.rules){
    if(!r || typeof r.metric!=='string'||!Object.hasOwn(measures,r.metric)||!['<=','>='].includes(r.op)||
       !Number.isFinite(r.threshold)||Math.abs(r.threshold)>1e6)return 'Choose a measurement and a finite threshold.'
    if(measures[r.metric][2]&&(!spec.bodies.some(b=>b.id===r.peer)||r.peer===spec.target||
      (spec.action.type==='remove'&&r.peer===spec.action.body)))return 'Choose a different reference object that remains in the scene.'
  }
  return ''
}
// Never forward extra keys on an imported scene (e.g. a previous solution).
export function blindTask(spec){
  const {gravity,duration,target,bodies,goal,action,task}=spec
  const {azimuth,elevation,zoom}=task.camera
  return {gravity,duration,target,
    bodies:bodies.map(({id,shape,size,position,color,fixed,mass,friction,yaw})=>
      ({id,shape,size,position,color,fixed,mass,friction,yaw})),
    goal:{center:goal.center,radius:goal.radius},
    action:{type:action.type,body:action.body,...(action.type==='push'?{force:action.force,seconds:action.seconds}:{})},
    task:{name:'Prediction task',mode:task.mode,camera:{azimuth,elevation,zoom},
      rules:task.rules.map(({metric,op,threshold,peer})=>({metric,op,threshold,...(measures[metric][2]?{peer}:{})}))}}
}
export function gradeTask(spec,run,observe){
  const issue=checkTask(spec)
  if(issue)throw Error(issue)
  if(!run?.verified)throw Error('Run and verify physics first.')
  const {task,goal,target}=spec
  const pose=(frame,id)=>frame.poses.find(b=>b.id===id).position
  const final=run.frames.at(-1)
  const positions=run.frames.map(frame=>pose(frame,target))
  const [x,y,z]=positions.at(-1),[x0,y0,z0]=positions[0]
  if(Math.abs(final.t-spec.duration)>1e-8)throw Error('Incomplete trajectory.')
  const view=task.rules.some(r=>measures[r.metric][3])?observe(spec,final,task.camera):null
  const rows=task.rules.map(rule=>{
    const {metric,threshold,op,peer}=rule
    const [label,unit,relative]=measures[metric]
    const b=relative?pose(final,peer):null
    const value={
      goal:()=>Math.hypot(x-goal.center[0],y-goal.center[1])-goal.radius,
      travel:()=>Math.hypot(x-x0,y-y0,z-z0),height:()=>z,x:()=>x,y:()=>y,
      above:()=>z-b[2],distance:()=>Math.hypot(x-b[0],y-b[1],z-b[2]),
      right:()=>view.horizontal(target,peer),visible:()=>view.visible(target),
      peak:()=>Math.max(...positions.map(p=>p[2])),
      drift:()=>Math.max(...positions.map(p=>Math.hypot(p[0]-x0,p[1]-y0))),
      contacts:()=>run.peakContacts
    }[metric]()
    if(!Number.isFinite(value))throw Error('No usable measurement for '+label)
    const passed=op==='<='?value<=threshold:value>=threshold
    return {label,unit,value,passed,rule}
  })
  return {passed:task.mode==='all'?rows.every(r=>r.passed):rows.some(r=>r.passed), rows}
}
