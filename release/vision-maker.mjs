// Orthographic millimetre geometry. The camera's horizontal unit vector is
// (cos azimuth, sin azimuth) in the world XY plane. Z is independent of XY.
const visionFamilies = ['right', 'higher', 'count', 'clearance', 'occlusion', 'nearest']
const visionDefaults = {seed:42, count:12, family:'mixed', angle:0, spread:30, objects:5, tolerance:10, grip:65, lighting:true}

function visionValidate(s) {
  for (const [key, low, high] of [['seed',0,999999],['count',1,500],['angle',-90,90],['spread',0,90],['objects',2,8],['tolerance',0,50],['grip',10,100]]) {
    const n = s[key]
    if (!Number.isFinite(n) || n < low || n > high || (['seed','count','objects'].includes(key) && !Number.isInteger(n))) {
      throw new RangeError('Invalid vision setting ' + key)
    }
  }
  if (typeof s.lighting !== 'boolean' || ![...visionFamilies,'mixed'].includes(s.family)) throw new RangeError('Invalid vision recipe')
}

function visionId(m) {
  // Scope all paint server IDs to this scene so multiple SVGs can sit inline.
  const signature = JSON.stringify([m.seed,m.index,m.family,m.angle,m.tolerance,m.grip,m.lighting,m.light,
    m.parts.map(p => [p.x,p.y,p.height,p.diameter])])
  let a = 0x811c9dc5, b = 0x85ebca6b
  for (let i=0; i<signature.length; i++) {
    a = Math.imul(a ^ signature.charCodeAt(i), 16777619)
    b = Math.imul(b ^ (a >>> 13), 0xc2b2ae35)
  }
  return 'v' + [a,b].map(x => (x >>> 0).toString(16).padStart(8,'0')).join('')
}

function visionPrompt(m) {
  const compare = ' Reply A or B. Reply TIE if the difference is at most '+m.tolerance+' mm.'
  return {
    right: 'Which part center lies farther right in the wrist view?'+compare,
    higher: 'Which part has the higher top face above the table?'+compare,
    count: 'How many parts have their center to the right of the dashed vertical divider? Count colored and gray parts. Reply with an integer.',
    clearance: 'Can jaws opened to '+m.grip+' mm span the full diameter of A? An exact fit counts. Ignore other parts. Reply YES or NO.',
    occlusion: 'Does the yellow striped post block the straight line between the centers of A and B in plan view? Ignore gray parts. Reply BLOCKED or CLEAR.',
    nearest: 'Which part center is closer to the center of the yellow crosshair in plan view? Reply A or B.'
  }[m.family]
}

function visionProject(m) {
  const rad = m.angle*Math.PI/180, cos = Math.cos(rad), sin = Math.sin(rad)
  return m.parts.map(p => ({...p,u:p.x*cos+p.y*sin,v:p.y*cos-p.x*sin}))
}

function visionAnswer(m) {
  const parts=visionProject(m), [a,b]=parts
  switch(m.family) {
    case 'count': return String(parts.filter(p => p.u>0).length)
    case 'nearest': return Math.hypot(a.u,a.v)<Math.hypot(b.u,b.v)?'A':'B'
    case 'clearance': return a.diameter<=m.grip?'YES':'NO'
    case 'occlusion': {
      const du=b.u-a.u, dv=b.v-a.v
      const t=Math.max(0,Math.min(1,-(a.u*du+a.v*dv)/(du*du+dv*dv)))
      return Math.hypot(a.u+t*du,a.v+t*dv)<=46?'BLOCKED':'CLEAR'
    }
    default: {
      const diff=m.family==='right'?a.u-b.u:a.height-b.height
      return Math.abs(diff)<=m.tolerance+1e-7?'TIE':diff>0?'A':'B'
    }
  }
}

function visionScene(s,index) {
  // Each row has a separate stream. A larger requested count preserves the prefix.
  let state=(s.seed ^ Math.imul(index+1,0x85ebca6b))>>>0
  function random() {
    state=(state+0x6d2b79f5)>>>0
    let x=state
    x=Math.imul(x^(x>>>15),x|1)
    x^=x+Math.imul(x^(x>>>7),x|61)
    return ((x^(x>>>14))>>>0)/4294967296
  }
  const int=(low,high)=>low+Math.floor(random()*(high-low+1))
  const family=s.family==='mixed'?visionFamilies[(s.seed+index)%6]:s.family
  const angle=Math.min(90,Math.max(-90,s.angle+(random()*2-1)*s.spread))
  const light=int(-78,78)
  const parts=[]
  const m={seed:s.seed,index,family,angle,tolerance:s.tolerance,grip:s.grip,lighting:s.lighting,light:s.lighting?light:0,parts}
  const tied=random()<0.23, blocked=random()<0.5, fit=random()<0.5
  const rad=angle*Math.PI/180, cos=Math.cos(rad), sin=Math.sin(rad)
  const right=p=>p.x*cos+p.y*sin
  for (let i=0;i<s.objects;i++) {
    let diameter=i<2?int(29,42)*2:int(22,32)*2
    if (!i && family==='clearance') {
      const delta=Math.min(int(6,19),s.grip*.4)
      diameter=fit?Math.floor(s.grip-delta):Math.ceil(s.grip+delta)
    }
    const radius=Math.max(30,diameter/2)
    let height=int(42,184)
    if (i===1 && family==='higher') {
      if (tied) height=parts[0].height+int(0,Math.floor(s.tolerance*.6))
      else while(Math.abs(parts[0].height-height)<s.tolerance+15) height=int(36,195)
    }
    for(let attempt=0; ; attempt++) {
      if(attempt>5000) throw Error('Unable to place non-overlapping parts.')
      let x=int(-205,205), y=int(-205,205)
      if(i===1 && family==='right' && tied) {
        const u=right(parts[0])+int(0,Math.floor(s.tolerance*.55))*(right(parts[0])<0?1:-1)
        const v=int(-195,195)
        x=cos*u-sin*v
        y=sin*u+cos*v
      }
      const norm=Math.hypot(x,y)
      if(norm>246-radius || norm<radius+(family==='occlusion'?58:29)) continue
      const p={x,y,height,diameter}
      if(parts.some(q=>Math.hypot(q.x-x,q.y-y)<radius+Math.max(30,q.diameter/2)+14)) continue
      if(family==='count' && Math.abs(right(p))<radius+5) continue
      if(family==='right') {
        if(!i && tied && Math.abs(right(p))>117) continue
        if(i===1 && !tied && Math.abs(right(p)-right(parts[0]))<s.tolerance+24) continue
      }
      if(i===1 && family==='nearest' && Math.abs(Math.hypot(parts[0].x,parts[0].y)-norm)<48) continue
      if(i===1 && family==='occlusion') {
        const a=parts[0], dx=x-a.x, dy=y-a.y
        const distance=Math.abs(a.x*y-a.y*x)/Math.hypot(dx,dy)
        if(blocked ? distance>29 || a.x*x+a.y*y>=0 : distance<68) continue
      }
      parts.push(p)
      break
    }
  }
  return m
}

function visionDrawing(m,id) {
  const parts=visionProject(m), [a,b]=parts
  const n=x=>+x.toFixed(3)
  const ink='#e8f3f3', dim='#a5bec3', amber='#ffcc56'
  const ref=name=>'url(#'+id+name+')'
  const line=(x1,y1,x2,y2,color,width=1,extra='')=>`<path d="M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}" stroke="${color}" stroke-width="${width}" ${extra}/>`
  const text=(x,y,str,size=16,color=ink,anchor='middle')=>`<text x="${x}" y="${y}" font-size="${size}" text-anchor="${anchor}" fill="${color}">${str}</text>`
  const circle=(x,y,r,fill,stroke='none',w=1)=>`<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`
  const colors=[['#ffce97','#ff8a38','#c0440c'],['#96ffdf','#21ceb1','#007666'],['#d6e0e6','#849ea9','#46616d']]
  const material=i=>ref('part'+Math.min(i,2))
  const ruler=(x,y,w)=>line(x-w/2,y,x+w/2,y,ink,1.5)+[-1,1].map(side=>line(x+side*w/2,y-5,x+side*w/2,y+5,ink,2)).join('')
  let svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 610" font-family="Arial, sans-serif" font-weight="600" role="img" aria-label="Calibrated wrist plan and part profiles">
  <defs>
    <radialGradient id="${id}bed" cx="${50+m.light*.35}%" cy="30%" r="82%"><stop stop-color="#254952"/><stop offset="1" stop-color="#0f2730"/></radialGradient>
    <pattern id="${id}grid" width="25" height="25" patternUnits="userSpaceOnUse"><path d="M0 25V0H25" fill="none" stroke="#71acb4" stroke-opacity=".45"/></pattern>
    <pattern id="${id}stripe" width="18" height="18" patternUnits="userSpaceOnUse" patternTransform="rotate(40)"><rect width="18" height="18" fill="#172028"/><rect width="9" height="18" fill="${amber}"/></pattern>
    ${colors.map(([shine,mid,dark],i)=>`<linearGradient id="${id}part${i}" x2=".75" y2=".95" gradientTransform="rotate(${m.light} .5 .5)"><stop stop-color="${shine}"/><stop offset=".35" stop-color="${mid}"/><stop offset="1" stop-color="${dark}"/></linearGradient>`).join('')}
  </defs>
  <rect width="900" height="610" fill="#091a22"/>
  <rect x="16" y="16" width="578" height="578" rx="15" fill="#102631" stroke="#36505d"/>
  <g transform="translate(305 305)">
    ${circle(0,0,278,'#0b1c25','#36535d',2)}
    ${circle(0,0,253,ref('bed'),'#71939a',1.5)}
    ${circle(0,0,252,ref('grid'))}
    <circle r="265" fill="none" stroke="#638692" stroke-width="8" stroke-dasharray="1.5 11.508"/>
    ${line(-252,0,252,0,'#7899a3')}${line(0,-252,0,252,m.family==='count'?amber:'#7899a3',m.family==='count'?3:1,'stroke-dasharray="8 7"')}
    <g transform="rotate(${n(m.angle)})"><path d="M-7 -258L0 -274L7 -258Z" fill="${amber}"/></g>`
  if(m.family==='nearest') {
    svg+=circle(0,0,17,'#152630',amber,2)+line(-23,0,23,0,amber,2)+line(0,-23,0,23,amber,2)
  }
  function bearing(p,i) {
    const r=p.diameter/2, label=i===0?'A':'B'
    let part=`<g transform="translate(${n(p.u)} ${n(-p.v)})">`
    part+=circle(-m.light*.044,4,r+1,'#071923')+circle(0,0,r,material(i),'#d6eeef',.8)
    if(r>=20){
      part+=circle(0,0,r-4,'none','#1e343e',1.4)+circle(0,0,r-5.5,'none','#e1f4ef',.7)
      for(let j=0;j<6;j++){
        const t=(j+.5)*Math.PI/3
        part+=circle(Math.cos(t)*(r-9),Math.sin(t)*(r-9),2.35,'#122532','#c6d5d5',.7)
      }
    }
    if(i>1) part+=circle(0,0,r*.41,'#0b202a','#d6ebed',1.5)+circle(0,0,r*.25,'#27434e')
    else if(r>=20) part+=circle(0,0,r*.54,'#102831','#ffffff',1)+text(0,7,label,20)
    else part+=circle(0,0,26,'none','#fead6c',1.25)+text(0,-31,label,17,'#ffbd82')
    return part+'</g>'
  }
  parts.forEach((p,i)=>{ if(i>1) svg+=bearing(p,i) })
  if(m.family==='occlusion'){
    svg+=line(a.u,-a.v,b.u,-b.v,ink,3,'stroke-dasharray="9 5"')+circle(0,0,46,ref('stripe'),amber,2)
  }
  svg+=bearing(a,0)+bearing(b,1)+'</g>'
  svg+=`<rect x="610" y="16" width="274" height="578" rx="15" fill="#102631" stroke="#36505d"/>`
  svg+=text(631,49,'WRIST PLAN',16,ink,'start')+text(863,49,n(m.angle)+'°',18,amber,'end')
  svg+=ruler(682,80,100)+text(863,86,'25 mm grid',15,dim,'end')
  for(let i=-1;i<=1;i++) svg+=line(682+25*i,76,682+25*i,84,ink,1.5)
  svg+=line(630,110,864,110,'#425961')+text(631,140,'SIDE PROFILES',16,ink,'start')+text(863,140,'mm',16,dim,'end')
  for(let z=0;z<=200;z+=50) svg+=line(622,397-z,872,397-z,'#39515b',1,'stroke-dasharray="5 4"')
  svg+=line(622,397,872,397,'#93b2b7',2)
  for(let i=0;i<2;i++){
    const p=parts[i], x=i?811:686, w=p.diameter, z=397-p.height
    svg+=`<rect x="${x-w/2}" y="${z}" width="${w}" height="${p.height}" fill="${material(i)}" stroke="#c6e5e5" stroke-width=".8"/>`
    svg+=line(x-w/2,z+6,x+w/2,z+6,'#14262f')+line(x-w/2,390,x+w/2,390,'#14262f')
    svg+=text(x,z-9,'H '+p.height,17)+ruler(x,417,w)+text(x,445,'Ø '+w,17)
    svg+=text(x,480,i?'B':'A',23,colors[i][1])
  }
  svg+=line(630,504,864,504,'#425961')+text(631,537,'World +Y',15,dim,'start')+'<path d="M733 537l7 -13 7 13Z" fill="'+amber+'"/>'
  svg+=text(631,569,'Wrist +X',15,dim,'start')+'<path d="M730 564h123m-8 -6 8 6 -8 6" fill="none" stroke="#d4edec" stroke-width="2"/>'
  return svg+'</svg>'
}

export function makeVision(spec={}) {
  const s={...visionDefaults,...spec}
  visionValidate(s)
  const rows=Array.from({length:s.count},(_,i)=>{
    const meta=visionScene(s,i), id=visionId(meta)
    return {id,svg:visionDrawing(meta,id),question:visionPrompt(meta),answer:visionAnswer(meta),meta}
  })
  return {rows,spec:s}
}

// Independent check in world coordinates. For the post, use the area of triangle
// OAB and verify the altitude falls inside AB before comparing its length.
export function verifyVision(row) {
  try {
    const m=row.meta, [a,b]=m.parts
    visionValidate({...m,count:m.index+1,objects:m.parts.length,spread:0})
    if (!visionFamilies.includes(m.family) || !Number.isInteger(m.light) || Math.abs(m.light)>78 || (!m.lighting&&m.light!==0)) return false
    for(const [i,p] of m.parts.entries()) {
      if (![p.x,p.y,p.height,p.diameter].every(Number.isFinite) || p.height<36 || p.height>214 || p.diameter<6 || p.diameter>119) return false
      const radius=Math.max(30,p.diameter/2)
      if(Math.hypot(p.x,p.y)+radius>246 || Math.hypot(p.x,p.y)<radius+(m.family==='occlusion'?58:29)) return false
      if(m.parts.slice(0,i).some(q=>Math.hypot(p.x-q.x,p.y-q.y)<radius+Math.max(30,q.diameter/2)+14)) return false
    }
    if(row.id!==visionId(m) || row.question!==visionPrompt(m) || row.svg!==visionDrawing(m,row.id)) return false
    const right=p=>Math.hypot(p.x,p.y)*Math.cos(Math.atan2(p.y,p.x)-m.angle*Math.PI/180)
    const sq=p=>p.x*p.x+p.y*p.y
    let answer
    switch(m.family) {
      case 'clearance': answer=m.grip<a.diameter?'NO':'YES'; break
      case 'count': answer=String(m.parts.reduce((sum,p)=>sum+Number(right(p)>0),0)); break
      case 'nearest': answer=sq(a)<sq(b)?'A':'B'; break
      case 'occlusion': {
        const dot=a.x*b.x+a.y*b.y, cross=a.x*b.y-a.y*b.x
        const blocked=dot<Math.min(sq(a),sq(b)) && cross*cross<=46*46*(sq(a)+sq(b)-2*dot)
        answer=blocked?'BLOCKED':'CLEAR'
        break
      }
      default: {
        const [x,y]=m.family==='right'?[right(a),right(b)]:[a.height,b.height]
        answer=x>y+m.tolerance+1e-7?'A':y>x+m.tolerance+1e-7?'B':'TIE'
      }
    }
    return answer===row.answer
  } catch { return false }
}

