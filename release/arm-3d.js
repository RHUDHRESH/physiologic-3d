// Orthographic preview. XY and the slide travel use the task's millimetres.
// The verification model supplies no housing, pedestal or fixture heights.
function armSpatial(meta, azimuth=35, playback={}) {
  const {machine:s,start,goal,fixture:f,target:t,partWidth}=meta
  const rad=Math.PI/180, az=azimuth*rad, elevation=32*rad
  const sin=Math.sin, cos=Math.cos, n=x=>+x.toFixed(2)
  const w=s.thickness, unit=Math.max(22,Math.min(58,w))
  const polar=(p,d,a)=>[p[0]+d*cos(a*rad),p[1]+d*sin(a*rad)]
  const base=[0,0], last=s.samples-1, index=playback.index??last
  const post=[f.x,f.y], part=[t.x,t.y], partR=partWidth/2
  const jaw=Math.max(6,unit*.24), depth=unit*.55
  // Follow the same unwrapped joint interpolation and sample indices as makeArm.
  // The slide is illustrated moving linearly to its achievable target height.
  const zero=s.stroke+unit
  function pose(i) {
    const progress=i/last, joint=k=>start[k]+progress*(goal[k]-start[k])
    const q={shoulder:joint('shoulder'),elbow:joint('elbow'),wrist:joint('wrist')}
    const elbow=polar(base,s.link1,q.shoulder), tip=polar(elbow,s.link2,q.shoulder+q.elbow)
    const travel=progress*Math.max(0,Math.min(s.stroke,t.z))
    return {q,elbow,tip,travel}
  }
  const path=playback.index==null?[pose(last)]:Array.from({length:s.samples},(_,i)=>pose(i))
  const {q,elbow,tip,travel}=path[index]??path[0]
  const yaw=((q.shoulder+q.elbow+q.wrist+900)%360)-180
  const grasp=zero-travel, target=zero-t.z
  const h1=zero+unit*1.7, h2=h1+unit*1.45
  const floor=Math.min(0,target-depth), postTop=h2+unit*.65
  const forward=([x,y])=>cos(az)*x-sin(az)*y
  const project=([x,y],z)=>[sin(az)*x+cos(az)*y,forward([x,y])*sin(elevation)-z*cos(elevation)]
  const bounds=[]
  function include(p,r,bottom,top){
    const [x,y]=project(p,bottom), [,up]=project(p,top)
    bounds.push([x-r,y+r*sin(elevation)],[x+r,up-r*sin(elevation)])
  }
  include(base,unit*1.8,floor,h1+unit*1.1)
  for(const step of path) {
    include(step.elbow,unit*1.12,h1-unit*.52,h2+unit*1.55)
    include(step.tip,Math.max(unit,s.grip*.5+2*jaw),zero-step.travel-depth,h2+unit*1.5+s.stroke-step.travel)
  }
  include(post,s.fixtureRadius+6,floor,postTop)
  include(part,partR+8,target-depth,target+depth*.64)
  const xs=bounds.map(p=>p[0]), ys=bounds.map(p=>p[1])
  const left=Math.min(...xs), right=Math.max(...xs), top=Math.min(...ys), bottom=Math.max(...ys)
  const scale=playback.camera?.scale??Math.min(792/(right-left),462/(bottom-top))
  const ox=playback.camera?.ox??480-(left+right)*scale/2, oy=playback.camera?.oy??298-(top+bottom)*scale/2
  const P=(p,z)=>{const [x,y]=project(p,z); return [n(ox+x*scale),n(oy+y*scale)]}
  const id='scara'+Math.round(((azimuth%360+360)%360)*100)+'x'+Math.round(ox*100)+'y'+Math.round(oy*100)+'k'+Math.round(scale*100000)
  const paint=name=>'url(#'+id+name+')'
  const gradient=(key,colors)=>`<linearGradient id="${id+key}">${colors.map((color,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="${color}"/>`).join('')}</linearGradient>`
  const grid=[10,25,50,100,200,500,1000].find(g=>scale*g>=34)||1000
  const pitch=n(scale*grid)
  const [gx,gy]=P(base,floor)
  const matrix=[sin(az),cos(az)*sin(elevation),cos(az),-sin(az)*sin(elevation),gx,gy].map(v=>+v.toFixed(6))
  let html=`<svg xmlns="http://www.w3.org/2000/svg" class="armSpatial" viewBox="0 0 960 600" data-scale="${scale}" data-ox="${ox}" data-oy="${oy}" role="group" aria-label="Robot arm with orange part and yellow post. Drag each object or use arrow keys on its label. Heights are illustrative." font-family="Arial, sans-serif">
    <defs>
      <radialGradient id="${id}bg"><stop stop-color="#1b3944"/><stop offset="1" stop-color="#091c26"/></radialGradient>
      ${gradient('metal',['#486071','#a5b7bd','#eff7fa','#c6d4dd','#859aa7','#667d8a','#334755'])}
      ${gradient('steel',['#1b303c','#526974','#9db2ba','#3e5664','#1f3440','#091821'])}
      ${gradient('teal',['#00594f','#0aa98d','#4be4bf','#0da990','#007b6a','#03473d'])}
      ${gradient('yellow',['#9d640e','#f2aa18','#ffdd65','#ffcb38','#eda416','#a06108'])}
      ${gradient('orange',['#a74411','#ee7326','#ffa34b','#fa7c2a','#cb4c0f'])}
      <pattern id="${id}grid" width="${pitch}" height="${pitch}" patternUnits="userSpaceOnUse" patternTransform="matrix(${matrix.join(' ')})">
        <path d="M0 ${pitch}V0H${pitch}" fill="none" stroke="#72a8b0" stroke-width="1.2" stroke-opacity=".35"/>
      </pattern>
      <filter id="${id}soft" x="-70%" y="-70%" width="240%" height="240%"><feGaussianBlur stdDeviation="6"/></filter>
    </defs>
    <rect width="960" height="600" fill="${paint('bg')}"/>
    <rect y="51" width="960" height="498" fill="${paint('grid')}"/>`
  const edge='#112d38'
  const line=(a,b,col,width=1,extra='')=>`<path d="M${a.join(' ')}L${b.join(' ')}" stroke="${col}" stroke-width="${width}" ${extra}/>`
  const poly=(pts,fill,stroke=edge,width=.75)=>`<polygon points="${pts.map(p=>p.join(',')).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round"/>`
  const ellipse=([x,y],r,fill,stroke='none',width=.8)=>`<ellipse cx="${x}" cy="${y}" rx="${n(r*scale)}" ry="${n(r*scale*sin(elevation))}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`
  const cap=(p,z,r,fill,stroke,width)=>ellipse(P(p,z),r,fill,stroke,width)
  // Cylinders are exact projected semicircular side walls plus a top ellipse.
  function barrel(p,z0,z1,r,side,topColor){
    const [x,y]=P(p,z1), [,b]=P(p,z0)
    const rx=n(r*scale), ry=n(r*scale*sin(elevation))
    return `<path d="M${n(x-rx)} ${y}V${b}a${rx} ${ry} 0 0 0 ${n(2*rx)} 0V${y}Z" fill="${paint(side)}" stroke="${edge}" stroke-width=".7"/>`+
      cap(p,z1,r,topColor,side==='metal'?'#f0fbff':edge,.9)
  }
  function bolts(p,z,r,count,size){
    let out=''
    for(let j=0;j<count;j++){
      const center=polar(p,r,360*j/count)
      out+=cap(center,z,size,'#38515e','#e9f5f6',.6)+cap(center,z+.4,size*.46,'#0a1b24')
    }
    return out
  }
  function housing(p,z,r){
    return barrel(p,z,z+unit*.16,r,'steel','#415664')+
      barrel(p,z+unit*.16,z+unit*.27,r*.99,'teal','#269e8e')+
      barrel(p,z+unit*.27,z+unit*.91,r,'metal','#d1dee3')+
      cap(p,z+unit*.91,r*.82,'#a8bbc6','#effbfc')+bolts(p,z+unit*.92,r*.7,8,r*.076)+
      barrel(p,z+unit*.91,z+unit*1.05,r*.53,'steel','#38515c')+
      cap(p,z+unit*1.05,r*.36,'#203643','#78949f')
  }
  function box(center,a,len,breadth,z0,z1,topColor,lit,shade,stroke=edge){
    const at=(u,v)=>polar(polar(center,len*u/2,a),breadth*v/2,a+90)
    const corners=[at(-1,-1),at(1,-1),at(1,1),at(-1,1)]
    let out=''
    for(let i=0;i<4;i++){
      const p=corners[i],q=corners[(i+1)%4]
      if(forward(p)+forward(q)>2*forward(center)){
        out+=poly([P(p,z0),P(q,z0),P(q,z1),P(p,z1)],P(p,z1)[0]>P(q,z1)[0]?lit:shade,stroke)
      }
    }
    return out+poly(corners.map(p=>P(p,z1)),topColor,stroke)
  }
  function beam(p,a,len,z){
    const middle=polar(p,len/2,a)
    // Terminate the housing inside each bearing instead of drawing through its hub.
    len-=Math.min(len*.65,unit*.96)
    const metal=box(middle,a,len,w,z-unit*.39,z+unit*.39,'#e4eff3','#a8bbc7','#768f9e')
    const rim=box(middle,a,len,w*.99,z-unit*.47,z-unit*.39,'#66828f','#405968','#273f4c')
    const seam=box(middle,a,len,w*.98,z+unit*.39,z+unit*.44,'#f3fafb','#cbd9df','#97b0b8','#cadce3')
    const inset=box(middle,a,len*.51,w*.36,z+unit*.44,z+unit*.47,'#526f7c','#304c58','#2e4149','#8299a1')
    const strip=box(middle,a,len*.45,w*.2,z+unit*.47,z+unit*.49,'#00a589','#007766','#006758','#007761')
    return rim+metal+seam+inset+strip
  }
  const layers=[]
  const layer=(p,z,body)=>layers.push({d:forward(p)*cos(elevation)+z*sin(elevation),body})
  // Projected footsteps help compare a raised tool with the actual XY target.
  html+='<g opacity=".44" filter="'+paint('soft')+'">'+cap(base,floor,unit*2.2,'#000')+cap(post,floor,s.fixtureRadius*1.2,'#000')+cap(part,floor,partR*1.3,'#000')+'</g>'
  html+=line(P(base,floor),P(elbow,floor),'#66ccb3',1.6,'stroke-dasharray="6 6" opacity=".52"')+line(P(elbow,floor),P(tip,floor),'#66ccb3',1.6,'stroke-dasharray="6 6" opacity=".52"')
  html+=line(P(part,floor),P(part,target),'#ffab60',1.4,'stroke-dasharray="4 4"')
  if(path.length>1){
    html+=`<polyline points="${path.map(p=>P(p.tip,zero-p.travel).join(',')).join(' ')}" fill="none" stroke="#5adbc2" stroke-width="2" stroke-dasharray="5 5" opacity=".82"/>`
  }
  const lower=barrel(base,floor,floor+unit*.28,unit*1.7,'steel','#859da7')+
    bolts(base,floor+unit*.28,unit*1.42,10,unit*.096)+
    barrel(base,floor+unit*.28,floor+unit*.72,unit*1.2,'metal','#839ba4')+
    barrel(base,floor+unit*.72,h1-unit*.68,unit,'metal','#cadae0')+
    barrel(base,h1-unit*.68,h1-unit*.44,unit*1.05,'steel','#354a54')+
    barrel(base,h1-unit*.44,h1+unit*.44,unit*1.05,'metal','#dbe8ee')+
    housing(base,h1+unit*.44,unit*.92)
  layer(base,h1,lower)
  const hinge=barrel(elbow,h1-unit*.5,h1+unit*.44,unit*.85,'metal','#ccdae0')+
    barrel(elbow,h1+unit*.44,h2-unit*.46,unit*.72,'steel','#41545f')+
    barrel(elbow,h2-unit*.46,h2+unit*.44,unit*.86,'metal','#dbe6ed')+
    housing(elbow,h2+unit*.44,unit*.8)
  layer(elbow,(h1+h2)/2,hinge)
  layer(polar(base,s.link1/2,q.shoulder),h1,beam(base,q.shoulder,s.link1,h1))
  layer(polar(elbow,s.link2/2,q.shoulder+q.elbow),h2,beam(elbow,q.shoulder+q.elbow,s.link2,h2))
  const postR=s.fixtureRadius, band=Math.min((postTop-floor)*.1,postR*.42)
  layer(post,(floor+postTop)/2,'<g data-move="fixture">'+
    barrel(post,floor,postTop-3*band,postR,'yellow','#f3ad22')+
    barrel(post,postTop-3*band,postTop-2*band,postR,'steel','#253744')+
    barrel(post,postTop-2*band,postTop-band,postR,'yellow','#f4b321')+
    barrel(post,postTop-band,postTop,postR,'steel','#ffda63')+
    cap(post,postTop,postR*.7,'#f8bc30','#c58213')+bolts(post,postTop,postR*.8,6,postR*.077)+'</g>')
  layer(part,target,'<g data-move="target">'+barrel(part,target-depth,target+depth*.65,partR,'orange','#ffae64')+
    cap(part,target+depth*.65,partR*.65,'#fa893c','#ffe1bf')+
    line(P(polar(part,-partR*.44,meta.yaw),target+depth*.65),P(polar(part,partR*.44,meta.yaw),target+depth*.65),'#76390f',1.6)+'</g>')
  const shaftTop=h2+unit*1.38+s.stroke-travel
  layer(tip,h2,barrel(tip,grasp+depth+unit*.6,h2-unit*.55,unit*.24,'metal','#788f9a')+
    barrel(tip,h2-unit*.55,h2+unit*.43,unit*.73,'metal','#d4e5e8')+
    barrel(tip,h2+unit*.43,h2+unit*.62,unit*.62,'teal','#0b7567')+
    barrel(tip,h2+unit*.62,h2+unit*.89,unit*.56,'steel','#66808b')+
    barrel(tip,h2+unit*.89,shaftTop,unit*.235,'metal','#dfedf0')+
    barrel(tip,shaftTop,shaftTop+unit*.1,unit*.27,'steel','#455c67'))
  for(const side of [-1,1]){
    const finger=polar(tip,side*(s.grip+jaw)/2,yaw)
    layer(finger,grasp,box(finger,yaw,jaw,unit*.59,grasp-depth,grasp+depth,'#a6c2c9','#93acb8','#566b7a')+
      box(finger,yaw,jaw,unit*.59,grasp-depth,grasp-depth*.52,'#16877a','#17a18b','#0c7169'))
  }
  layer(tip,grasp+depth,box(tip,yaw,s.grip+2.5*jaw,unit*.77,grasp+depth,grasp+depth+unit*.53,'#9ab4c0','#5a7180','#354a56')+
    barrel(tip,grasp+depth+unit*.53,grasp+depth+unit*.72,unit*.38,'steel','#3c5463'))
  layers.sort((a,b)=>a.d-b.d)
  html+=layers.map(item=>item.body).join('')
  if(playback.thumbnail)return html+'</svg>'
  const label=(x,y,str,color='#c1d7db',align='start')=>`<text x="${x}" y="${y}" text-anchor="${align}" font-size="17" font-weight="500" fill="${color}">${str}</text>`
  const title=index===last?'End position':index===0?'Start position':'Moving to part'
  html+=label(25,33,title,'#f3fafb')+label(935,33,'Grid '+grid+' mm    ·    View '+n(azimuth)+'°','#bfd3d9','end')
  html+=label(25,580,'Housing and post heights are illustrative.')+label(935,580,'Drop '+n(travel)+' / '+n(s.stroke)+' mm    ·    Wrist '+n(q.wrist)+'°','#f3fafb','end')
  // Keep the move handles above any occluding links and away from each other.
  const handles=[]
  function handle(key,name,point,color) {
    const [x,y]=point
    const px=x>480?884:76
    let py=Math.min(515,Math.max(84,y))
    if(handles.some(h=>h.px===px && Math.abs(h.py-py)<72)) py=py>300?py-76:py+76
    handles.push({px,py})
    const at=meta[key]
    return `<g class="armHandle" data-move="${key}" tabindex="0" role="group" aria-label="Move ${name.toLowerCase()} with arrow keys. X ${n(at.x)}, Y ${n(at.y)} millimeters.">
      <title>Drag the ${name.toLowerCase()} or use the arrow keys. Hold Shift for smaller steps.</title>
      ${line(point,[px,py],color,1.7)}
      <circle cx="${x}" cy="${y}" r="34" fill="transparent"/>
      <circle cx="${x}" cy="${y}" r="5.5" fill="${color}" stroke="#152a33" stroke-width="2"/>
      <g transform="translate(${px} ${py})">
        <rect class="armTouchArea" x="-72" y="-36" width="144" height="72" fill="transparent"/>
        <rect x="-60" y="-23" width="120" height="46" rx="12" fill="#102831" stroke="${color}" stroke-width="1.7"/>
        <path d="M-45 0h22m-11 -11v22m-4 -18 4 -4 4 4m-8 14 4 4 4 -4m-11 -11 -4 4 4 4m14 -8 4 4 -4 4" stroke="${color}" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
        <text x="-11" y="8" font-size="23" font-weight="600" fill="#f9fbfd">${name}</text>
      </g>
    </g>`
  }
  if(!playback.readonly){
    html+=handle('target','Part',P(part,target),'#ffaa68')
    html+=handle('fixture','Post',P(post,postTop),'#ffd363')
  }
  if(path.length>1) {
    // Test the two planar capsules against the post at this exact sample.
    const clearance=(a,b)=>{
      const dx=b[0]-a[0], dy=b[1]-a[1]
      const u=Math.min(1,Math.max(0,((post[0]-a[0])*dx+(post[1]-a[1])*dy)/(dx*dx+dy*dy)))
      return +(Math.hypot(post[0]-a[0]-u*dx,post[1]-a[1]-u*dy)-postR-w/2).toFixed(8)
    }
    const gaps=[clearance(base,elbow),clearance(elbow,tip)]
    const min=Math.min(...gaps), link=gaps.indexOf(min)
    if(min<=0) {
      const z=link?h2:h1
      html+='<g pointer-events="none">'+line(P(link?elbow:base,z),P(link?tip:elbow,z),'#ff6a52',8,'stroke-linecap="round" opacity=".88"')+
        cap(post,z,postR,'#fc674932','#ff6a52',4)+'</g>'
    }
    const gap=min>0?(min<.1?'<0.1':min.toFixed(1))+' mm gap':'Post contact'
    html+=label(480,33,gap.replace('<','&lt;'),min>0?'#81e9cd':'#ff9987','middle')
  }
  return html+'</svg>'
}

// The flat test image stays untouched. The designer calls this after each draw,
// so keep listeners on the persistent viewport, never on individual SVG nodes.
function armMotion(scene,meta,angle,preview) {
  if(!scene.armControls && !meta)return
  if(!scene.armControls)scene.armControls=armMotionControls(scene,preview)
  scene.armControls(meta,angle)
}

function armMotionControls(scene,preview) {
  const bar=document.createElement('div')
  bar.className='armMotion'
  bar.innerHTML=`<button id="arm_play" type="button">Play</button>
    <input id="arm_frame" type="range" min="1" step="1" aria-label="Movement position">
    <output for="arm_frame"></output>
    <button id="arm_near" type="button">Closest to post</button>`
  scene.after(bar)
  const play=bar.querySelector('#arm_play'), scrub=bar.querySelector('#arm_frame')
  const near=bar.querySelector('#arm_near'), step=bar.querySelector('output')
  const field=id=>document.getElementById('arm_'+id)
  let current, angle, timer, drag
  function stop() {
    clearInterval(timer)
    timer=null
    play.innerHTML='<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M3 1 15 8 3 15Z"/></svg> Play'
  }
  function position(i) {
    scrub.value=i
    step.textContent=i+' / '+scrub.max
    scrub.setAttribute('aria-valuetext','Position '+i+' of '+scrub.max)
  }
  function frame(i) {
    position(i)
    scene.innerHTML=armSpatial(current,angle,{index:i-1,readonly:!preview})
  }
  scene.armSeek=i=>{
    stop()
    if(current)frame(Math.min(+scrub.max,Math.max(1,Math.round(i))))
  }
  near.onclick=()=>scene.armSeek(current.check.closest.sample)
  scrub.oninput=()=>scene.armSeek(+scrub.value)
  play.onclick=()=>{
    if(timer)return stop()
    if(+scrub.value>=+scrub.max)frame(1)
    play.innerHTML='<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M2 1h4v14H2zm8 0h4v14h-4z"/></svg> Pause'
    timer=setInterval(()=>{
      if(!scene.isConnected||!current||scene.closest('dialog:not([open])'))return stop()
      frame(+scrub.value+1)
      if(+scrub.value>=+scrub.max)stop()
    },Math.min(550,Math.max(40,2500/(+scrub.max-1))))
  }

  // Invert the XY projection on the drag plane. Keep the same scale, origin
  // and height throughout a gesture, even as the arm bends to follow the part.
  function movement(key) {
    const svg=scene.querySelector('.armSpatial')
    const {ox,oy,scale}=svg.dataset
    return {key,start:current[key],camera:{ox:+ox,oy:+oy,scale:+scale},matrix:svg.getScreenCTM().inverse()}
  }
  function move(action,dx,dy) {
    const {key,start,camera}=action
    const a=angle*Math.PI/180
    const u=dx/camera.scale, v=dy/(camera.scale*Math.sin(32*Math.PI/180))
    const bounded=x=>Math.min(2000,Math.max(-2000,Math.round(x)))
    const x=bounded(start.x+u*Math.sin(a)+v*Math.cos(a))
    const y=bounded(start.y+u*Math.cos(a)-v*Math.sin(a))
    if(current[key].x===x && current[key].y===y)return
    if(!action.changed){
      scene.dispatchEvent(new Event('beforemove'))
      action.changed=true
      field('fix_'+key).checked=true
      if(key==='target')field('target_z').value=start.z
      if(['fixture','target','partWidth','start','yaw'].every(k=>field('fix_'+k).checked)){
        field('count').value=Math.min(+field('count').value,field('family').value==='mixed'?5:1)
      }
    }
    field(key+'_x').value=x
    field(key+'_y').value=y
    preview()
  }
  scene.addEventListener('pointerdown',e=>{
    const key=e.target.closest('[data-move]')?.dataset.move
    if(!preview||!key||!current||drag||e.button!==0)return
    e.preventDefault()
    stop()
    drag={...movement(key),id:e.pointerId,x:e.clientX,y:e.clientY}
    scene.setPointerCapture(e.pointerId)
    scene.classList.add('armDragging')
  })
  scene.addEventListener('pointermove',e=>{
    if(!drag || e.pointerId!==drag.id)return
    const {matrix:m}=drag, dx=e.clientX-drag.x,dy=e.clientY-drag.y
    if(!drag.changed&&Math.hypot(dx,dy)<3)return
    move(drag,m.a*dx+m.c*dy,m.b*dx+m.d*dy)
  })
  function finish(e) {
    if(!drag||e.pointerId!==drag.id)return
    const changed=drag.changed
    drag=null
    scene.classList.remove('armDragging')
    if(changed&&current)scene.innerHTML=armSpatial(current,angle)
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture'])scene.addEventListener(event,finish)
  scene.addEventListener('keydown',e=>{
    const key=e.target.closest('[data-move]')?.dataset.move
    const axis={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]
    if(!current||!key||!axis||drag)return
    e.preventDefault()
    stop()
    const action=movement(key)
    const distance=(e.shiftKey?1:10)*action.camera.scale
    move(action,axis[0]*distance,axis[1]*distance)
    scene.querySelector('.armHandle[data-move="'+key+'"]')?.focus({preventScroll:true})
  })
  return (meta,azimuth)=>{
    stop()
    bar.hidden=!meta
    angle=azimuth
    const same=meta===current
    current=meta
    if(!meta)return
    scrub.max=meta.machine.samples
    if(drag)scene.innerHTML=armSpatial(meta,angle,{camera:drag.camera})
    if(same && +scrub.value<+scrub.max)frame(+scrub.value)
    else position(+scrub.max)
    near.textContent=meta.check.margins.fixture<=0?'Show contact':'Closest to post'
  }
}

