// Orthographic preview. XY and the slide travel use the task's millimetres.
// The verification model supplies no housing, pedestal or fixture heights.
function armSpatial(meta, azimuth=35) {
  const {machine:s,goal:q,fixture:f,target:t,partWidth,yaw}=meta
  const rad=Math.PI/180, az=azimuth*rad, elevation=32*rad
  const sin=Math.sin, cos=Math.cos, n=x=>+x.toFixed(2)
  const w=s.thickness, unit=Math.max(22,Math.min(58,w))
  const polar=(p,d,a)=>[p[0]+d*cos(a*rad),p[1]+d*sin(a*rad)]
  const base=[0,0], elbow=polar(base,s.link1,q.shoulder), tip=polar(elbow,s.link2,q.shoulder+q.elbow)
  const post=[f.x,f.y], part=[t.x,t.y], partR=partWidth/2
  const jaw=Math.max(6,unit*.24), depth=unit*.55
  const zero=s.stroke+unit, travel=Math.max(0,Math.min(s.stroke,t.z))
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
  include(elbow,unit*1.12,h1-unit*.52,h2+unit*1.28)
  include(tip,Math.max(unit,s.grip*.5+2*jaw),grasp-depth,h2+unit*1.42+s.stroke-travel)
  include(post,s.fixtureRadius+6,floor,postTop)
  include(part,partR+8,target-depth,target+depth*.64)
  const xs=bounds.map(p=>p[0]), ys=bounds.map(p=>p[1])
  const left=Math.min(...xs), right=Math.max(...xs), top=Math.min(...ys), bottom=Math.max(...ys)
  const scale=Math.min(816/(right-left),462/(bottom-top))
  const ox=480-(left+right)*scale/2, oy=298-(top+bottom)*scale/2
  const P=(p,z)=>{const [x,y]=project(p,z); return [n(ox+x*scale),n(oy+y*scale)]}
  const id='scara'+Math.round(((azimuth%360+360)%360)*100)+'x'+Math.round(ox*100)+'y'+Math.round(oy*100)+'k'+Math.round(scale*100000)
  const paint=name=>'url(#'+id+name+')'
  const gradient=(key,colors)=>`<linearGradient id="${id+key}">${colors.map((color,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="${color}"/>`).join('')}</linearGradient>`
  const grid=[10,25,50,100,200,500,1000].find(g=>scale*g>=34)||1000
  const pitch=n(scale*grid)
  const [gx,gy]=P(base,floor)
  const matrix=[sin(az),cos(az)*sin(elevation),cos(az),-sin(az)*sin(elevation),gx,gy].map(v=>+v.toFixed(6))
  let html=`<svg xmlns="http://www.w3.org/2000/svg" class="armSpatial" viewBox="0 0 960 600" role="img" aria-label="Orthographic goal pose. Silver arm, orange workpiece and yellow round fixture. Housing and fixture heights are illustrative." font-family="Arial, sans-serif">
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
  layer(post,(floor+postTop)/2,
    barrel(post,floor,postTop-3*band,postR,'yellow','#f3ad22')+
    barrel(post,postTop-3*band,postTop-2*band,postR,'steel','#253744')+
    barrel(post,postTop-2*band,postTop-band,postR,'yellow','#f4b321')+
    barrel(post,postTop-band,postTop,postR,'steel','#ffda63')+
    cap(post,postTop,postR*.7,'#f8bc30','#c58213')+bolts(post,postTop,postR*.8,6,postR*.077))
  layer(part,target,barrel(part,target-depth,target+depth*.65,partR,'orange','#ffae64')+
    cap(part,target+depth*.65,partR*.65,'#fa893c','#ffe1bf')+
    line(P(polar(part,-partR*.44,yaw),target+depth*.65),P(polar(part,partR*.44,yaw),target+depth*.65),'#76390f',1.6))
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
  const label=(x,y,str,color='#c1d7db',align='start')=>`<text x="${x}" y="${y}" text-anchor="${align}" font-size="17" font-weight="500" fill="${color}">${str}</text>`
  html+=label(25,33,'SCARA   /   Goal pose','#f3fafb')+label(935,33,'Grid '+grid+' mm    ·    View '+n(azimuth)+'°','#bfd3d9','end')
  html+=label(25,580,'Housing and post heights are illustrative.')+label(935,580,'Z travel '+n(travel)+' / '+n(s.stroke)+' mm    ·    Yaw '+n(yaw)+'°','#f3fafb','end')
  return html+'</svg>'
}

