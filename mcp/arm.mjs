// A planar SCARA worksheet. Distances are mm. Positive rotation is counterclockwise.
// The vertical slide and wrist yaw do not change the planar link envelopes.
const armKinds=['reach','limits','grip','collision','pick']
const numeric=(minimum,maximum,value,description,type='number')=>({type,minimum,maximum,default:value,description})
const coords=(names,low,high,description)=>({
  type:'object',description,additionalProperties:false,required:names,
  properties:Object.fromEntries(names.map(key=>[key,{type:'number',minimum:low,maximum:high}]))
})
const interval=(low,high,description)=>coords(['min','max'],low,high,description)
const requestSchema={
  type:'object',additionalProperties:false,
  description:'Optional selection rules. Omit for the original sampling method. The generator rejects requests it cannot satisfy within a bounded search.',
  properties:{
    mode:{type:'string',default:'any',enum:['any','balanced','pass','fail','post','reach','grip','limits','close'],
      description:'Pass means the selected check is satisfied (NO for contact questions). Balanced splits pass and fail across the order. Pick failure causes can overlap. Close means absolute post clearance at most margin.'},
    margin:numeric(.01,500,10,'Post clearance band in mm for close mode'),
    ranges:{type:'object',additionalProperties:false,default:{},
      description:'Inclusive ranges override only the specified coordinates. Equal endpoints hold that coordinate constant.',
      properties:{
        x:interval(-2000,2000,'Target X in mm'),y:interval(-2000,2000,'Target Y in mm'),
        z:interval(-2000,2000,'Target downward travel in mm'),partWidth:interval(1,300,'Part width in mm'),
        yaw:interval(-180,180,'Tool orientation in degrees, +180 is equivalent to -180'),
        postX:interval(-2000,2000,'Post X in mm'),postY:interval(-2000,2000,'Post Y in mm')
      }}
  }
}
export const armSchema={
  $schema:'http://json-schema.org/draft-07/schema#',type:'object',additionalProperties:false,
  properties:{
    seed:numeric(0,999999,42,'Deterministic batch seed','integer'),
    count:numeric(1,500,12,'Number of distinct questions. With all scene inputs fixed, use 1 for a single family or up to 5 for mixed.','integer'),
    family:{type:'string',enum:['mixed',...armKinds],default:'mixed',description:'Choose a single check or cycle through the five question types. Pick combines all checks.'},
    link1:numeric(100,600,300,'Base to elbow length in mm'),
    link2:numeric(100,600,240,'Elbow to tool center length in mm'),
    shoulder:numeric(30,180,135,'Symmetric shoulder angle limit in degrees'),
    elbow:numeric(30,180,145,'Symmetric elbow angle limit in degrees'),
    wrist:numeric(30,180,165,'Symmetric wrist yaw joint limit in degrees'),
    stroke:numeric(20,400,160,'Maximum downward Z travel in mm from the zero plane'),
    grip:numeric(10,150,65,'Open jaw width in mm'),
    thickness:numeric(10,80,38,'Full width of both planar links in mm, including round ends'),
    fixtureRadius:numeric(10,100,45,'Radius in mm of a round post spanning the entire Z range'),
    samples:numeric(2,101,21,'Uniform joint interpolation samples including both endpoints','integer'),
    branch:{type:'string',enum:['positive','negative'],default:'positive',description:'Sign of the elbow angle for the target inverse kinematics'},
    target:{...coords(['x','y','z'],-2000,2000,'Fixed workpiece center in mm relative to the base. Positive Z points down from the zero plane.')},
    partWidth:{type:'number',minimum:1,maximum:300,description:'Fixed workpiece width between jaws in mm'},
    yaw:{type:'number',minimum:-180,maximum:180,description:'Fixed absolute tool yaw from world +X in degrees. The wrist uses the principal equivalent joint angle.'},
    fixture:coords(['x','y'],-2000,2000,'Fixed fixture center in world mm'),
    start:coords(['shoulder','elbow','wrist'],-180,180,'Fixed initial joint angles in degrees. The slide starts at zero.'),
    request:requestSchema
  }
}

function recipe(spec) {
  function check(schema,value,key) {
    const fail=()=>{throw RangeError('Invalid arm setting '+key)}
    if(schema.type==='object'){
      if(!value||typeof value!=='object'||Array.isArray(value)) fail()
      const result={}
      for(const k of Object.keys(value)) if(!Object.hasOwn(schema.properties,k)) throw RangeError('Unknown arm setting '+k)
      for(const [k,child] of Object.entries(schema.properties)) {
        if(Object.hasOwn(value,k)) result[k]=check(child,value[k],k)
        else if(Object.hasOwn(child,'default')) result[k]=child.type==='object'?{}:child.default
        else if(schema.required?.includes(k)) fail()
      }
      return result
    }
    if(schema.enum) { if(!schema.enum.includes(value)) fail() }
    else if(!Number.isFinite(value)||value<schema.minimum||value>schema.maximum||(schema.type==='integer'&&!Number.isInteger(value))) fail()
    return value
  }
  return check(armSchema,spec,'recipe')
}

const radians=Math.PI/180
const wrap=angle=>((angle+180)%360+360)%360-180
const round=value=>+value.toFixed(8)
const axes=['shoulder','elbow','wrist']
const origin={x:0,y:0}
const length=p=>Math.hypot(p.x,p.y)
const delta=(p,q)=>({x:p.x-q.x,y:p.y-q.y})
const along=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t})
const polar=(r,angle)=>({x:r*Math.cos(angle*radians),y:r*Math.sin(angle*radians)})

function pose(s,q) {
  const elbow=polar(s.link1,q.shoulder), next=polar(s.link2,q.shoulder+q.elbow)
  return [origin,elbow,{x:elbow.x+next.x,y:elbow.y+next.y}]
}

function inverse(s,target) {
  const r=length(target), inner=Math.abs(s.link1-s.link2), outer=s.link1+s.link2
  const cosine=(r*r-s.link1**2-s.link2**2)/(2*s.link1*s.link2)
  const bend=s.branch==='positive'?1:-1
  const theta=bend*(r>=outer?0:r<=inner?Math.PI:Math.acos(Math.min(1,Math.max(-1,cosine))))
  const offset=r<=inner?(s.link1<s.link2?bend*Math.PI:0):Math.atan2(s.link2*Math.sin(theta),s.link1+s.link2*Math.cos(theta))
  return {shoulder:wrap((Math.atan2(target.y,target.x)-offset)/radians),elbow:theta/radians}
}

function trajectory(s,start,goal) {
  return Array.from({length:s.samples},(_,i)=>{
    const t=i/(s.samples-1)
    return pose(s,Object.fromEntries(axes.map(k=>[k,start[k]+t*(goal[k]-start[k])])))
  })
}

function minimumDistance(path,fixture) {
  let best={distance:Infinity}
  path.forEach((points,i)=>{
    for(let j=0;j<2;j++){
      const a=points[j], b=points[j+1], v=delta(b,a), f=delta(fixture,a)
      const t=Math.max(0,Math.min(1,(v.x*f.x+v.y*f.y)/(v.x*v.x+v.y*v.y)))
      const point=along(a,b,t), distance=length(delta(fixture,point))
      if(distance<best.distance-1e-8) best={distance,sample:i+1,link:j+1,point}
    }
  })
  return best
}

function measurements(m,path) {
  const {machine:s,target,goal,start,fixture,partWidth}=m
  const closest=minimumDistance(path,fixture)
  const r=length(target), inner=Math.abs(s.link1-s.link2), outer=s.link1+s.link2
  const margins={
    radial:round(Math.min(r-inner,outer-r)),vertical:round(Math.min(target.z,s.stroke-target.z)),
    ...Object.fromEntries(axes.map(k=>[k,round(s[k]-Math.max(Math.abs(goal[k]),Math.abs(start[k])))])),
    grip:round(s.grip-partWidth),fixture:round(closest.distance-s.fixtureRadius-s.thickness/2)
  }
  return {radius:round(r),inner,outer,closest:{...closest,distance:round(closest.distance)},margins}
}

function decision(family,{margins:d}) {
  const reach=d.radial>=0&&d.vertical>=0, limits=axes.every(k=>d[k]>=0), grip=d.grip>=0, collision=d.fixture<=0
  return {reach,limits,grip,collision,pick:reach&&limits&&grip&&!collision}[family]?'YES':'NO'
}

function prompt(m) {
  const s=m.machine
  const request={
    reach:'Is the target radius within the annulus |L1 − L2| to L1 + L2, and its downward Z within the stroke from zero? Include both boundaries. Ignore joint limits, jaws and the fixture.',
    limits:'Are all three joint angles within their symmetric limits throughout the straight interpolation from start to goal? Include boundaries. Use the displayed joint angles without wrapping. Ignore reach, jaws and the fixture.',
    grip:'Can the open jaws span the workpiece width? An exact fit counts. Ignore the arm pose and fixture.',
    collision:'Does either link touch or overlap the round post at any sampled pose? Contact occurs when the minimum centerline distance is at most the post radius plus half the link width.',
    pick:'Does this modeled pick meet all four tests? Radius must be in [|L1 − L2|, L1 + L2] and downward Z in [0, stroke]. Both endpoint angles must stay within each symmetric limit without wrapping. Jaw opening must cover the workpiece width. Minimum sampled centerline distance must exceed the post radius plus half the link width.'
  }[m.family]
  return request+(['collision','pick'].includes(m.family)?' Check only the '+s.samples+' evenly spaced joint poses including endpoints. The post spans all heights. Ignore the tool and payload.':'')+' Reply YES or NO.'
}

function armId(m) {
  let x=0x811c9dc5, y=0x9747b28c
  const signature=JSON.stringify([m.seed,m.index,m.family,m.machine,m.start,m.goal,m.target,m.partWidth,m.fixture])
  for(let i=0;i<signature.length;i++){
    x=Math.imul(x^signature.charCodeAt(i),16777619)
    y=Math.imul(y^(x>>>11),0x85ebca6b)
  }
  return 'v'+[x,y].map(v=>(v>>>0).toString(16).padStart(8,'0')).join('')
}

function armScene(s,index,attempt=0) {
  // Give retries their own streams without changing other rows or their family.
  let state=s.seed^Math.imul(index+1+attempt*500,0x85ebca6b)
  function random(){
    state=state+0x6d2b79f5|0
    let x=Math.imul(state^(state>>>15),state|1)
    x^=x+Math.imul(x^(x>>>7),x|61)
    return ((x^(x>>>14))>>>0)/4294967296
  }
  const range=(a,b)=>a+(b-a)*random()
  const sign=()=>random()<.5?-1:1
  const family=s.family==='mixed'?armKinds[(index+s.seed)%5]:s.family
  const {count,seed,family:choice,start:fixedStart,target:fixedTarget,yaw:fixedYaw,fixture:fixedFixture,partWidth:fixedWidth,request,...machine}=s
  const ranges=request?.ranges
  const sample=(key,value)=>{
    const bounds=ranges?.[key]
    if(!bounds)return value
    return Math.min(bounds.max,Math.max(bounds.min,round(range(bounds.min,bounds.max))))
  }
  const failure=random()<.5?'':family==='pick'?armKinds[Math.floor(random()*4)]:family
  const start=fixedStart||Object.fromEntries(axes.map(k=>[k,Math.round(s[k]*range(-.83,.83))]))
  let goal={shoulder:Math.round(s.shoulder*range(-.8,.8)),elbow:(s.branch==='positive'?1:-1)*Math.round(s.elbow*range(.27,.88))}
  if(failure==='limits'&&!fixedTarget){
    const k=axes[Math.floor(random()*3)]
    goal[k]=(k==='elbow'?(s.branch==='positive'?1:-1):sign())*Math.ceil(s[k]+range(5,18))
    if(Math.abs(goal.elbow)>179) {goal.elbow=(s.branch==='positive'?1:-1)*85;goal.wrist=Math.ceil(s.wrist+10)}
  }
  let target=fixedTarget||{...pose(s,goal)[2],z:Math.round(s.stroke*range(.13,.95))}
  if(!fixedTarget&&failure==='reach'){
    if(random()<.5) target.z=Math.ceil(s.stroke+range(6,55))
    else {
      goal.elbow=0
      target={...polar(s.link1+s.link2+range(15,86),goal.shoulder),z:target.z}
    }
  }
  if(ranges)target={x:sample('x',target.x),y:sample('y',target.y),z:sample('z',target.z)}
  if(fixedTarget||ranges?.x||ranges?.y) goal=inverse(s,target)
  const yaw=sample('yaw',fixedYaw)
  goal.wrist=yaw!==undefined?wrap(yaw-goal.shoulder-goal.elbow):goal.wrist??Math.round(s.wrist*range(-.82,.82))
  const partWidth=sample('partWidth',fixedWidth??(failure==='grip'?Math.ceil(s.grip+range(5,30)):Math.floor(s.grip*range(.45,.94))))
  const path=trajectory(s,start,goal)
  const clearance=s.fixtureRadius+s.thickness/2
  let fixture=fixedFixture
  if(!fixture&&request?.mode==='close'&&!ranges.postX&&!ranges.postY){
    // A supporting line touches an extreme point of this sampled path. Moving
    // the post out along its normal proposes positions close to first contact.
    const normal=polar(1,range(-180,180))
    const dot=p=>p.x*normal.x+p.y*normal.y
    const anchor=path.flat().reduce((a,b)=>dot(a)>dot(b)?a:b)
    const distance=clearance+range(-Math.min(clearance,request.margin),request.margin)
    fixture={x:round(anchor.x+distance*normal.x),y:round(anchor.y+distance*normal.y)}
  }
  if(!fixture){
    const sample=path[Math.floor(random()*path.length)]
    const anchor=along(sample[1],sample[2],range(.22,.92))
    const direction=range(-180,180)
    for(let step=0;step<100;step++){
      const offset=polar(failure==='collision'?clearance*range(.32,.91):clearance+9+step*(s.link1+s.link2)/36,direction)
      fixture={x:Math.round(anchor.x+offset.x),y:Math.round(anchor.y+offset.y)}
      if(failure==='collision'||minimumDistance(path,fixture).distance>clearance+5) break
    }
  }
  if(ranges)fixture={x:sample('postX',fixture.x),y:sample('postY',fixture.y)}
  const m={seed,index,family,machine,start,goal,target,partWidth,fixture,yaw:wrap(goal.shoulder+goal.elbow+goal.wrist)}
  m.check=measurements(m,path)
  return {m,path}
}

function armDrawing(m,id,path) {
  const {machine:s,fixture:f,target:t,check:c,start,goal}=m
  const scale=269/Math.max(c.outer,length(t)+15,length(f)+s.fixtureRadius)
  const ink='#edf6f5',dim='#a7bec5',teal='#4ddbbd',orange='#ff9949',gold='#ffd15b'
  const n=x=>+x.toFixed(2), fmt=x=>String(+x.toFixed(3))
  const point=p=>[n(345+p.x*scale),n(345-p.y*scale)]
  const line=(a,b,color,width=1,extra='')=>`<path d="M${a.join(' ')}L${b.join(' ')}" fill="none" stroke="${color}" stroke-width="${width}" ${extra}/>`
  const disk=([x,y],radius,fill,stroke='none',width=1)=>`<circle cx="${x}" cy="${y}" r="${n(radius)}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`
  const text=(x,y,value,size=16,color=ink,anchor='start')=>`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="${anchor}">${value}</text>`
  const poly=(points,color,width=1,extra='')=>`<polyline points="${points.map(p=>point(p).join(',')).join(' ')}" stroke="${color}" fill="none" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`
  const cell=[25,50,100,200,500].find(x=>x*scale>=21)
  const pitch=n(cell*scale)
  let svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1140 704" role="img" aria-label="Planar arm geometry and joint measurements" font-family="Arial, sans-serif" font-weight="600">
    <defs>
      <pattern id="${id}grid" x="345" y="345" width="${pitch}" height="${pitch}" patternUnits="userSpaceOnUse"><path d="M0 ${pitch}V0H${pitch}" fill="none" stroke="#44727b" stroke-opacity=".5"/></pattern>
      <pattern id="${id}post" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="14" height="14" fill="#152834"/><rect width="7" height="14" fill="${gold}"/></pattern>
      <linearGradient id="${id}metal" x2=".7" y2="1"><stop stop-color="#f6feff"/><stop offset=".5" stop-color="#b0c8ce"/><stop offset="1" stop-color="#738e9a"/></linearGradient>
    </defs>
    <rect width="1140" height="704" fill="#091a22"/>
    <rect x="16" y="16" width="658" height="672" rx="15" fill="#102731" stroke="#37535e"/>
    <rect x="17" y="74" width="656" height="549" fill="url(#${id}grid)"/>
    <rect x="690" y="16" width="434" height="672" rx="15" fill="#102731" stroke="#37535e"/>`
  svg+=text(37,52,'SCARA  /  PLAN',20)+text(651,51,cell+' mm grid',16,dim,'end')
  svg+=disk(point(origin),c.outer*scale,'#31b99a10','#538985',1.4)
  svg+=disk(point(origin),c.inner*scale,'#09192380','#49727c')
  svg+=line([35,345],[649,345],'#60818d')+line([345,78],[345,612],'#60818d')
  svg+=text(647,335,'+X',14,dim,'end')+text(356,96,'+Y',14,dim)
  const w=s.thickness*scale
  // Draw each sampled tool center, but thin the ghost links on dense paths.
  path.forEach((p,i)=>{
    if(i%Math.ceil(path.length/14)===0) svg+=poly(p,'#74a7b7',1,'opacity=".46"')
  })
  svg+=poly(path.map(p=>p[2]),teal,1.5,'stroke-dasharray="4 5"')
  path.forEach(p=>{svg+=disk(point(p[2]),2,teal)})
  svg+=poly(path[0],teal,Math.max(2,w),'opacity=".28"')+poly(path[0],teal,2,'stroke-dasharray="7 5"')
  svg+=disk(point(path[0][1]),5,'#102731',teal,2)+disk(point(path[0][2]),6,'#102731',teal,2)
  const end=path.at(-1)
  svg+=poly(end,'#061a22',w+3)+poly(end,'url(#'+id+'metal)',w)
  for(const p of end) {
    const radius=Math.max(6,w*.5)
    svg+=disk(point(p),radius,'#203741',ink,1.3)+disk(point(p),radius*.54,'#728c97','#0b1c25',1.5)
  }
  const [x,y]=point(t)
  svg+=line(point(end[2]),[x,y],orange,2,'stroke-dasharray="3 3"')
  svg+=`<g transform="translate(${x} ${y}) rotate(${n(-m.yaw)})"><circle r="14" fill="none" stroke="${orange}" stroke-width="2"/><path d="M-19 0H24l-7 -5m7 5 -7 5M0 -19V19" stroke="${orange}" fill="none" stroke-width="2.6"/></g>`
  svg+=disk(point(f),s.fixtureRadius*scale,'url(#'+id+'post)',gold,1.5)
  svg+=line(point(f),point(c.closest.point),gold,1.9,'stroke-dasharray="4 3"')+disk(point(c.closest.point),3.5,'#102731',gold,1.5)
  svg+=line([33,630],[657,630],'#3b5962')
  for(const [pos,label,color] of [[42,'Start',teal],[166,'Goal links',ink],[335,'Target',orange],[472,'Post / distance',gold]]){
    svg+=disk([pos,657],5,color)+text(pos+14,663,label,16,color)
  }
  const heading=(y,label,unit)=>{
    svg+=text(712,y,label,18)+text(1102,y,unit,15,dim,'end')+line([712,y+12],[1102,y+12],'#42606b')
  }
  const measure=(y,label,value,color=ink)=>{
    svg+=text(712,y,label,16,dim)+text(1102,y,value,17,color,'end')
  }
  heading(51,'WORKSPACE','mm')
  measure(92,'Link lengths L1 / L2',fmt(s.link1)+' / '+fmt(s.link2))
  measure(123,'Target X / Y',fmt(t.x)+' / '+fmt(t.y),orange)
  measure(154,'Target radius',fmt(c.radius))
  measure(185,'Z down / stroke',fmt(t.z)+' / '+fmt(s.stroke))
  measure(216,'Part width / jaws',fmt(m.partWidth)+' / '+fmt(s.grip))
  heading(259,'JOINT TRAVEL','degrees')
  for(const [pos,label] of [[712,'Axis'],[901,'Start'],[999,'Goal'],[1102,'Limit']]) svg+=text(pos,300,label,15,dim,pos===712?'start':'end')
  axes.forEach((k,i)=>{
    const y=331+i*31
    svg+=text(712,y,['Shoulder','Elbow','Wrist'][i],16)+text(901,y,fmt(start[k]),16,teal,'end')+text(999,y,fmt(goal[k]),16,ink,'end')+text(1102,y,'±'+fmt(s[k]),16,ink,'end')
  })
  measure(424,'Tool yaw at goal',fmt(m.yaw)+'°',orange)
  heading(469,'SAMPLED PATH',s.samples+' poses')
  measure(511,'Full link width',fmt(s.thickness)+' mm')
  measure(542,'Post radius',fmt(s.fixtureRadius)+' mm')
  measure(573,'Post X / Y',fmt(f.x)+' / '+fmt(f.y)+' mm')
  measure(604,'Nearest pose / link',c.closest.sample+' / L'+c.closest.link)
  measure(635,'Min. centerline distance',fmt(c.closest.distance)+' mm',gold)
  svg+=text(712,665,'Uniform joint interpolation, endpoints included',14,dim)
  return svg+'</svg>'
}

function orderIsFixed(s) {
  const r=s.request?.ranges??{}
  const constant=(key,value)=>r[key]?r[key].min===r[key].max:value!==undefined
  return !!s.start&&constant('yaw',s.yaw)&&constant('partWidth',s.partWidth)&&
    constant('postX',s.fixture?.x)&&constant('postY',s.fixture?.y)&&
    ['x','y','z'].every(key=>constant(key,s.target?.[key]))
}

export function validateArmRecipe(spec={}) {
  const s=recipe(spec)
  if(s.request){
    const {mode,ranges}=s.request
    for(const [key,{min,max}] of Object.entries(ranges)) {
      if(min>max)throw RangeError('The minimum for '+key+' must be at most its maximum.')
    }
    if(['post','reach','limits','grip'].includes(mode)&&s.family!=='pick'){
      throw RangeError('Select the full pick question to focus on a specific failure cause.')
    }
    if(mode==='close'&&!['pick','collision'].includes(s.family)){
      throw RangeError('Select the full pick or contact question to test the gap to the post.')
    }
    if(mode==='grip'&&(ranges.partWidth?.max??s.partWidth)<=s.grip){
      throw RangeError('Every part fits the gripper. Vary the part width above '+s.grip+' mm or use a narrower gripper.')
    }
  }
  const capacity=s.family==='mixed'?armKinds.length:1
  if(orderIsFixed(s)&&s.count>capacity){
    throw RangeError('All scene inputs are fixed. Use '+capacity+' or fewer questions, or vary an input.')
  }
  return s
}

function passes(m) {
  return decision(m.family,m.check)===(m.family==='collision'?'NO':'YES')
}

// Allocate known outcomes before splitting the remaining slots. This matters
// for a mixed order in which every grip question has the same answer.
function balancedPlan(s) {
  const {ranges:r}=s.request
  const width=r.partWidth??(s.partWidth!=null?{min:s.partWidth,max:s.partWidth}:null)
  const grip=width?(width.max<=s.grip?true:width.min>s.grip?false:undefined):undefined
  const fixed=orderIsFixed(s)
  const plan=Array.from({length:s.count},(_,i)=>{
    const family=s.family==='mixed'?armKinds[(i+s.seed)%armKinds.length]:s.family
    if(fixed||family==='reach'&&s.target&&!r.x&&!r.y&&!r.z)return passes(armScene(s,i).m)
    if(family==='grip')return grip
    if(family==='pick'&&grip===false)return false
    return undefined
  })
  const known=plan.filter(v=>v===true).length, misses=plan.filter(v=>v===false).length
  const max=Math.ceil(s.count/2)
  if(Math.max(known,misses)>max)throw RangeError('The fixed settings prevent an even split. Vary more inputs or choose any outcome.')
  let yes=Math.max(known,Math.min(s.count-misses,Math.floor((s.count+s.seed%2)/2)))-known
  let free=s.count-known-misses
  return plan.map(v=>{
    if(v!==undefined)return v
    const pass=yes*2>free||(yes*2===free&&s.seed%2===0)
    if(pass)yes--
    free--
    return pass
  })
}

function matchesOrder(m,mode,margin,expected) {
  const d=m.check.margins
  switch(mode){
    case 'any':return true
    case 'balanced':return passes(m)===expected
    case 'pass':return passes(m)
    case 'fail':return !passes(m)
    case 'post':return d.fixture<=0
    case 'close':return Math.abs(d.fixture)<=margin
    case 'grip':return d.grip<0
    case 'limits':return axes.some(k=>d[k]<0)
    case 'reach':return d.radial<0||d.vertical<0
  }
}

function constrainedArm(s,count) {
  const {mode,margin}=s.request, plan=mode==='balanced'?balancedPlan(s):null
  const seen=new Set(), reasons={overlap:0,duplicate:0,outcome:0}
  const stats={attempted:0,rejected:0,reasons}
  const limit=orderIsFixed(s)?1:2048
  const budget=Math.max(4096,Math.floor(48000*Math.min(1,21/s.samples)))
  const rows=[]
  for(let index=0;index<count;index++){
    for(let attempt=0;attempt<limit&&stats.attempted<budget;attempt++){
      stats.attempted++
      const {m,path}=armScene(s,index,attempt)
      if(length(delta(m.target,m.fixture))<=s.fixtureRadius+m.partWidth/2)reasons.overlap++
      else if(!matchesOrder(m,mode,margin,plan?.[index]))reasons.outcome++
      else {
        const key=JSON.stringify([m.family,m.start,m.goal,m.target,m.partWidth,m.fixture])
        if(!seen.has(key)){
          seen.add(key)
          const id=armId(m)
          rows.push({id,svg:armDrawing(m,id,path),question:prompt(m),answer:decision(m.family,m.check),meta:m})
          break
        }
        reasons.duplicate++
      }
      stats.rejected++
    }
    if(rows.length<=index){
      const hint=reasons.overlap===stats.attempted?'Move the part away from the post.':
        reasons.duplicate>reasons.outcome?'Vary more inputs to avoid repeated scenes.':
        mode==='close'?'Widen the clearance band or vary the post position.':
        'Widen the ranges, vary more inputs or choose any outcome.'
      const error=RangeError('Found '+rows.length+' of '+s.count+' requested tests after '+stats.attempted+' attempts. '+hint)
      error.stats=stats
      throw error
    }
  }
  return {rows,spec:s,stats}
}

export function previewArm(spec={},count=3) {
  if(!Number.isInteger(count)||count<1||count>500)throw RangeError('Preview size must be an integer from 1 to 500.')
  const s=validateArmRecipe(spec), n=Math.min(count,s.count)
  if(s.request)return constrainedArm(s,n)
  return {rows:makeArm({...s,count:n}).rows,spec:s}
}

export function makeArm(spec={}) {
  const s=validateArmRecipe(spec)
  if(s.request)return constrainedArm(s,s.count)
  const fixedSetup=s.fixture&&s.start&&s.partWidth!==undefined&&s.yaw!==undefined
  const seen=new Set()
  const rows=Array.from({length:s.count},(_,index)=>{
    for(let attempt=0;attempt<128;attempt++){
      const {m,path}=armScene(s,index,attempt)
      // In a fixed cell, keep sampled circular workpieces outside the post.
      // An explicitly requested target is always evaluated as supplied.
      const varyingPick=fixedSetup&&!s.target&&s.family==='pick'
      if(varyingPick&&length(delta(m.target,m.fixture))<=s.fixtureRadius+m.partWidth/2) continue
      const key=JSON.stringify(varyingPick?[round(m.target.x),round(m.target.y)]
        :[m.family,m.start,m.goal,m.target,m.partWidth,m.fixture])
      if(seen.has(key)) continue
      seen.add(key)
      const id=armId(m)
      return {id,svg:armDrawing(m,id,path),question:prompt(m),answer:decision(m.family,m.check),meta:m}
    }
    throw RangeError('Unable to generate enough distinct scenes. Reduce count or vary another input.')
  })
  return {rows,spec:s}
}

// Reconstruct the second link with a rotation matrix and evaluate point-to-link
// distance using endpoint angles and triangle area, independently of the projector.
function auditArm(m) {
  const {machine:s,start,goal,fixture:f,target:t}=m
  const radius=Math.hypot(t.x,t.y), low=Math.abs(s.link1-s.link2), high=s.link1+s.link2
  let near=Infinity
  for(let i=0;i<s.samples;i++){
    const angle=k=>((s.samples-1-i)*start[k]+i*goal[k])*radians/(s.samples-1)
    const a=angle('shoulder'), b=angle('elbow'), x=Math.cos(a), y=Math.sin(a)
    const joint={x:s.link1*x,y:s.link1*y}
    const tool={x:joint.x+s.link2*(x*Math.cos(b)-y*Math.sin(b)),y:joint.y+s.link2*(x*Math.sin(b)+y*Math.cos(b))}
    if(i===s.samples-1){
      const closestRadius=Math.max(low,Math.min(high,radius))
      const expected=radius?{x:t.x*closestRadius/radius,y:t.y*closestRadius/radius}:{x:closestRadius,y:0}
      if(length(delta(expected,tool))>1e-5) return false
    }
    for(const [p,q] of [[origin,joint],[joint,tool]]){
      const u=delta(p,f),v=delta(q,f),w=delta(q,p)
      const dot=u.x*v.x+u.y*v.y
      const d=dot>=Math.min(u.x*u.x+u.y*u.y,v.x*v.x+v.y*v.y)
        ?Math.min(length(u),length(v)):Math.abs(u.x*v.y-u.y*v.x)/length(w)
      near=Math.min(near,d)
    }
  }
  if(Math.abs(near-m.check.closest.distance)>1e-6) return false
  const result={
    reach:round(radius-low)>=0&&round(high-radius)>=0&&round(t.z)>=0&&round(s.stroke-t.z)>=0,
    limits:[start,goal].every(q=>axes.every(k=>round(Math.abs(q[k])-s[k])<=0)),
    grip:round(m.partWidth-s.grip)<=0,
    collision:round(near-s.fixtureRadius-s.thickness/2)<=0
  }
  result.pick=result.reach&&result.limits&&result.grip&&!result.collision
  return result[m.family]?'YES':'NO'
}

export function verifyArm(row) {
  try{
    const m=row.meta
    if(!armKinds.includes(m.family)||!Number.isInteger(m.index)||m.index<0||m.index>499) return false
    const s=recipe({...m.machine,seed:m.seed,family:m.family})
    if(row.id!==armId(m)||row.question!==prompt(m)||m.yaw!==wrap(m.goal.shoulder+m.goal.elbow+m.goal.wrist)) return false
    const path=trajectory(s,m.start,m.goal)
    if(JSON.stringify(m.check)!==JSON.stringify(measurements(m,path))) return false
    if(row.svg!==armDrawing(m,row.id,path)) return false
    const answer=auditArm(m)
    return !!answer&&row.answer===answer
  }catch{return false}
}

