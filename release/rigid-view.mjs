// Orthographic camera and a depth buffer shared by RGB, visible-instance masks and picking.
const tau=Math.PI*2;
function rotate([w,x,y,z],[a,b,c]){
 const p=2*(y*c-z*b),q=2*(z*a-x*c),r=2*(x*b-y*a);
 return [a+w*p+y*r-z*q,b+w*q+z*p-x*r,c+w*r+x*q-y*p];
}
function mesh(b){
 const [a,h,c]=b.size.map(x=>x/2);
 const faces=[];
 if(b.shape==='box'){
  for(let i=0;i<3;i++)for(const sign of [-1,1]){
   const points=[[1,1],[-1,1],[-1,-1],[1,-1]].map(([j,k])=>{
    const p=[0,0,0];p[i]=sign;p[(i+1)%3]=j;p[(i+2)%3]=k;
    return p.map((x,n)=>x*b.size[n]/2);
   });
   const norm=[0,0,0];norm[i]=sign;faces.push([points,norm]);
  }
 }else{
  const cyl=b.shape==='cylinder',rings=cyl?1:20,segments=40;
  const normal=(i,j)=>{const u=tau*i/segments,v=cyl?0:Math.PI*(j/rings-.5);return [Math.cos(u)*Math.cos(v),Math.sin(u)*Math.cos(v),Math.sin(v)]};
  const pt=(i,j)=>{const [x,y,z]=normal(i,j);return [a*x,h*y,c*(cyl?2*j-1:z)]};
  for(let j=0;j<rings;j++)for(let i=0;i<segments;i++)faces.push([[pt(i,j),pt(i+1,j),pt(i+1,j+1),pt(i,j+1)],normal(i+.5,j+.5)]);
  if(cyl)for(let j=0;j<2;j++)faces.push([Array.from({length:segments},(_,i)=>pt(i,j)),[0,0,j*2-1]]);
 }
 return faces;
}
export function renderScene(canvas,spec,frame,cam,mode='rgb'){
 const W=canvas.width,H=canvas.height,ctx=mode==='ids'?null:canvas.getContext('2d',{willReadFrequently:true});
 const a=cam.azimuth*Math.PI/180,t=cam.elevation*Math.PI/180,ca=Math.cos(a),sa=Math.sin(a),ct=Math.cos(t),st=Math.sin(t);
 const reach=Math.max(1.55,...spec.bodies.map(b=>Math.hypot(...b.position.slice(0,2))+Math.max(...b.size)*.45),Math.hypot(...spec.goal.center)+spec.goal.radius);
 const scale=(cam.bounds?Math.min(W/cam.bounds.width,H/cam.bounds.height):Math.min(W/(2.45*reach),H/(2*reach*st+Math.max(1,...spec.bodies.map(b=>b.position[2]+b.size[2]/2))*ct+.45)))*cam.zoom;
 const origin=cam.bounds?H/2+scale*cam.bounds.z*ct:H*(cam.elevation===90?.5:.56);
 const proj=([x,y,z])=>[W/2+scale*(x*ca+y*sa),origin-scale*((-x*sa+y*ca)*st+z*ct),(x*sa-y*ca)*ct+z*st];
 const path=(ps,stroke,fill,width=1)=>{
  ctx.beginPath();ps.forEach((p,i)=>{const [x,y]=proj(p);if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y)});
  if(fill){ctx.closePath();ctx.fillStyle=fill;ctx.fill()}
  if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke()}
 };
 const mask=mode==='mask',rgb=mode==='rgb',depth=mode==='depth';
 if(ctx){ctx.fillStyle=rgb?'#edf3f2':'black';ctx.fillRect(0,0,W,H)}
 if(rgb){
  const step=cam.grid||.25,limit=cam.grid?Math.ceil(2/step):40,end=limit*step;
  for(let i=-limit;i<=limit;i++){
   const c=i%(cam.grid?5:4)?'#d5e2e1':'#bfd3d0';
   path([[i*step,-end,0],[i*step,end,0]],c);path([[-end,i*step,0],[end,i*step,0]],c)
  }
 }
 if(rgb&&cam.showGoal!==false){
  const [gx,gy]=spec.goal.center;
  path(Array.from({length:81},(_,i)=>[gx+Math.cos(i*tau/80)*spec.goal.radius,gy+Math.sin(i*tau/80)*spec.goal.radius,.001]),'#07826d','#a6dfc39c',4);
  for(let i=0;i<2;i++)path([-1,1].map(s=>[gx+(i?0:s*.08),gy+(i?s*.08:0),0]),'#077458',null,3);
 }
 const faces=[],spheres=[];
 const intensity=cam.light??1;
 spec.bodies.forEach((b,index)=>{
  const pose=frame?.poses.find(p=>p.id===b.id);
  if(frame&&!pose)return;
  const yaw=(b.yaw||0)*Math.PI/360,Q=pose?.quat||[Math.cos(yaw),0,0,Math.sin(yaw)],position=pose?.position||b.position;
  const col=parseInt((b.color||'#5195ac').slice(1),16),base=[col>>16,(col>>8)&255,col&255];
  const label=cam.palette?.[index]||[index+1,0,0];
  const shade=[];
  // In the calibrated orthographic view a sphere projects to a disk. Intersect
  // rays directly for smooth shading and identical silhouette in all passes.
  if(cam.bounds&&b.shape==='sphere'){
   const r=b.size[0]/2,[x,y,z]=position;
   spheres.push([proj(position),r,base,label,index+1]);
   if(rgb&&!b.noShadow)for(let i=0;i<40;i++)shade.push([x+.16*z+r*Math.cos(i*tau/40),y+.18*z+r*Math.sin(i*tau/40),0]);
  }else for(const [pts,n] of mesh(b)){
   const [x,y,z]=rotate(Q,n);
   if((x*sa-y*ca)*ct+z*st<=0)continue;
   const light=.62+.46*Math.max(0,-.34*x-.46*y+.82*z)+.06*z;
   const ps=pts.map(p=>rotate(Q,p).map((x,i)=>x+position[i]));
   const color=mask?label:base.map(v=>Math.min(255,(v*light+Math.max(0,z)*12)*intensity));
   if(rgb&&!b.noShadow)for(const [u,v,w] of ps)shade.push([u+.16*w,v+.18*w,0]);
   faces.push([ps.map(proj),color,index+1]);
  }
  if(shade.length){
   const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
   const half=list=>{const pts=[];for(const p of list){while(pts.length>=2&&cross(pts.at(-2),pts.at(-1),p)<=0)pts.pop();pts.push(p)}pts.pop();return pts};
   shade.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const outline=half(shade).concat(half(shade.reverse()));
   ctx.shadowBlur=12;ctx.shadowColor='#23485955';path(outline,null,'#34526121');ctx.shadowBlur=0;
  }
 });
 const pixels=ctx?.getImageData(0,0,W,H),d=pixels?.data,zbuf=new Float32Array(W*H).fill(-Infinity),ids=new Uint8Array(W*H);
 for(const [ps,color,id] of faces)for(let j=2;j<ps.length;j++){
  const [ax,ay,az]=ps[0],[bx,by,bz]=ps[j-1],[cx,cy,cz]=ps[j];
  const bx0=bx-ax,by0=by-ay,cx0=cx-ax,cy0=cy-ay,D=bx0*cy0-by0*cx0;
  if(Math.abs(D)<1e-9)continue;
  const right=Math.min(W-1,Math.ceil(Math.max(ax,bx,cx))),bottom=Math.min(H-1,Math.ceil(Math.max(ay,by,cy)));
  for(let y=Math.max(0,Math.floor(Math.min(ay,by,cy)));y<=bottom;y++)for(let x=Math.max(0,Math.floor(Math.min(ax,bx,cx)));x<=right;x++){
   const u=((x+.5-ax)*cy0-(y+.5-ay)*cx0)/D,v=((y+.5-ay)*bx0-(x+.5-ax)*by0)/D;
   if(u< -1e-8||v< -1e-8||u+v>1.00000001)continue;
   const z=az+u*(bz-az)+v*(cz-az),i=y*W+x;
   if(z>zbuf[i]){
    zbuf[i]=z;ids[i]=id;
    if(d){d[4*i]=color[0];d[4*i+1]=color[1];d[4*i+2]=color[2]}
   }
  }
 }
 for(const [[cx,cy,cz],r,base,label,id] of spheres){
  const radius=r*scale;
  for(let y=Math.max(0,Math.floor(cy-radius));y<Math.min(H,cy+radius);y++)for(let x=Math.max(0,Math.floor(cx-radius));x<Math.min(W,cx+radius);x++){
   const u=(x+.5-cx)/radius,v=(cy-y-.5)/radius,q=1-u*u-v*v;
   if(q<0)continue;
   const w=Math.sqrt(q),z=cz+w*r,i=y*W+x;
   if(z<=zbuf[i])continue;
   zbuf[i]=z;ids[i]=id;
   if(!d||depth)continue;
   const diffuse=.45+.62*Math.max(0,-.44*u+.66*v+.6*w);
   const highlight=115*Math.pow(Math.max(0,-.25*u+.37*v+.894*w),40);
   for(let k=0;k<3;k++)d[4*i+k]=mask?label[k]:intensity*(base[k]*diffuse+highlight);
  }
 }
 if(depth)for(let i=0;i<ids.length;i++)if(ids[i])d[4*i]=d[4*i+1]=d[4*i+2]=128+zbuf[i]*210;
 if(ctx)ctx.putImageData(pixels,0,0);
 ids.project=proj;
 ids.pixelsPerMetre=scale;
 if(depth)ids.depth=zbuf;
 return ids;
}
