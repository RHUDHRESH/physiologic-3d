// Isometric engineering view for the order desk. The flat plan remains the model input.
export function scene(w,turn=0,trail=[]){
 const {width,height,robot}=w;
 const W=turn%2?height:width,H=turn%2?width:height;
 const transform=(x,y,a=1,b=1)=>[[x,y],[height-y-b,x],[width-x-a,height-y-b],[y,width-x-a]][turn];
 const P=(x,y,z=0)=>[(x-y+H)*25+17,(x+y)*13-z*27+56];
 const points=pts=>pts.map(p=>P(...p).map(n=>+n.toFixed(2)).join(',')).join(' ');
 const [gx,gy]=transform(...w.goal,robot,robot),[sx,sy]=transform(...w.start,robot,robot);
 const objects=w.walls.map(([x,y])=>[...transform(x,y),'wall']);
 objects.push([sx,sy,'robot']);
 objects.sort(([a,b],[x,y])=>a+b-x-y);
 const span=(W+H)*25+34,scale=Math.max(.8,span/640);
 const pins=[[sx,sy,'Start','#be4b08'],[gx,gy,'Goal','#007560']].map(([x,y,name,color],i)=>{
  const [u,v]=P(x+robot/2,y+robot/2,i?.1:.94);
  return {u,v,name,color,x:Math.max(28*scale,Math.min(span-28*scale,u)),y:v-26*scale};
 });
 // Separate close labels while keeping both leaders anchored at the footprint centers.
 const [a,b]=pins;
 if(Math.abs(a.x-b.x)<56*scale && Math.abs(a.y-b.y)<27*scale){
  const mid=Math.max(56*scale,Math.min(span-56*scale,(a.x+b.x)/2));
  a.x=mid+(a.u<=b.u?-28:28)*scale;b.x=2*mid-a.x;
 }
 const top=Math.floor(Math.min(53,(objects[0][0]+objects[0][1])*13+28,a.y-16*scale,b.y-16*scale));
 const gradient=(id,light,dark)=>`<linearGradient id="${id}" x2=".55" y2="1"><stop stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></linearGradient>`;
 let svg=`<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Isometric floor, teal goal and orange square cart" stroke-linejoin="round" viewBox="0 ${top} ${span} ${(W+H)*13+86-top}">
 <defs>
 <filter id="isoShade" x="-25%" y="-50%" width="150%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>
 <filter id="isoContact" x="-25%" y="-50%" width="150%" height="200%"><feGaussianBlur stdDeviation="2.3"/></filter>
 ${gradient('isoDeck','#ffffff','#e4eef0')}${gradient('isoRim','#d4e2e6','#95aebe')}
 ${gradient('isoLid','#aec6d9','#7593ab')}${gradient('isoLight','#607f99','#39546e')}${gradient('isoDark','#405e78','#23394e')}
 ${gradient('isoOrange','#ffbd55','#ff7815')}${gradient('isoTeal','#21c2a1','#008774')}`;
 const poly=(pts,c,s='none',sw=.6,extra='')=>svg+='<polygon fill="'+c+'" stroke="'+s+'" stroke-width="'+sw+'" points="'+points(pts)+'" '+extra+'/>';
 const line=(pts,c,sw=1,extra='')=>svg+='<polyline stroke="'+c+'" fill="none" stroke-linejoin="round" stroke-linecap="round" stroke-width="'+sw+'" points="'+points(pts)+'" '+extra+'/>';
 const plane=(x,y,z,a,b)=>[[x,y,z],[x+a,y,z],[x+a,y+b,z],[x,y+b,z]];
 function box(x,y,z,a,b,h,colors,s='none'){
  const [top,left,right]=colors;
  poly([[x,y+b,z],[x+a,y+b,z],[x+a,y+b,z+h],[x,y+b,z+h]],left,s);
  poly([[x+a,y,z],[x+a,y+b,z],[x+a,y+b,z+h],[x+a,y,z+h]],right,s);
  poly(plane(x,y,z+h,a,b),top,s)
 }
 // One shared crate keeps large, densely occupied worlds compact.
 svg+='<g id="isoCrate">';
 box(.05,.05,0,.9,.9,.84,['url(#isoLid)','url(#isoLight)','url(#isoDark)'],'#2f475b');
 poly(plane(.14,.14,.84,.72,.72),'#6b8ca54d','#d6e5ef',.7);
 line([[.14,.86,.84],[.14,.14,.84],[.86,.14,.84]],'#66859c',.8);
 line([[.05,.95,.84],[.95,.95,.84],[.95,.05,.84]],'#e0effa',.95);
 for(const z of [.09,.7])line([[.05,.95,z],[.95,.95,z],[.95,.05,z]],'#253b50',1.1);
 line([[.05,.95,.66],[.95,.95,.66],[.95,.05,.66]],'#829eb4',.75);
 line([[.95,.95,.13],[.95,.95,.82]],'#a1baca',.85);
 poly([[.19,.95,.29],[.79,.95,.29],[.79,.95,.53],[.19,.95,.53]],'#385269','#7895ac',.7);
 line([[.26,.95,.44],[.48,.95,.44]],'#ccdeea',1.4);
 for(const t of [.25,.48,.71])line([[.95,t,.23],[.95,t,.55]],'#203549',1.7);
 svg+='</g><clipPath id="isoFloor">';
 poly(plane(0,0,0,W,H),'white');
 svg+='</clipPath></defs>';
 poly(plane(.03,.03,-.48,W-.06,H-.06),'#19374b52','none',0,'filter="url(#isoShade)"');
 box(0,0,-.35,W,H,.35,['url(#isoDeck)','url(#isoRim)','#89a4b3'],'#7894a4');
 line([[0,H,-.28],[W,H,-.28],[W,0,-.28]],'#607f92',1);
 for(let x=1;x<W;x++)line([[x,0],[x,H]],'#b6cbd3',.85);
 for(let y=1;y<H;y++)line([[0,y],[W,y]],'#b6cbd3',.85);
 for(let x=1;x<W;x++)line([[x,H,-.05],[x,H,-.26]],'#87a1b0',.8);
 for(let y=1;y<H;y++)line([[W,y,-.05],[W,y,-.26]],'#637f94',.8);
 line([[0,H],[W,H],[W,0]],'white',1.25);
 svg+='<g clip-path="url(#isoFloor)"><g filter="url(#isoContact)">';
 for(const [x,y,k] of objects){
  const s=k==='wall'?1:robot;
  poly(plane(x+.14,y-.04,0,s+.05,s+.09),'#18354c66');
 }
 svg+='</g></g>';
 poly(plane(gx,gy,0,robot,robot),'#8ce7d2','#007661',1.6);
 poly(plane(gx+.1,gy+.1,0,robot-.2,robot-.2),'url(#isoTeal)','#fff',1.2);
 if(trail.length){
  const r=trail.map(([x,y])=>transform(x,y,robot,robot).map(n=>n+robot/2));
  line(r,'#fff',6.2);
  line(r,'#00835a',3.2,'stroke-dasharray="7 7"');
 }
 const [cx,cy]=P(gx+robot/2,gy+robot/2);
 svg+=`<ellipse cx="${cx}" cy="${cy}" rx="9" ry="4.7" fill="#047864" stroke="white" stroke-width="2"/>`;
 for(const [x,y,k] of objects){
  if(k==='wall'){
   svg+=`<use href="#isoCrate" x="${(x-y)*25}" y="${(x+y)*13}"/>`;
  }else{
   const s=robot;
   box(x+.06,y+.06,.07,s-.12,s-.12,.23,['#354451','#263847','#192b38']);
   box(x+.025,y+.025,.3,s-.05,s-.05,.36,['url(#isoOrange)','#ee6312','#c64407'],'#aa4108');
   line([[x+.03,y+s-.03,.66],[x+s-.03,y+s-.03,.66],[x+s-.03,y+.03,.66]],'#ffe2a5',1.3);
   for(const t of [.22,s-.22]){
    const [u,v]=P(x+t,y+s,.16);
    svg+=`<g transform="translate(${u} ${v}) skewY(27)"><circle r="4.2" fill="#142633"/><circle r="2.2" fill="#8b9eaa"/><circle r="1" fill="#243948"/></g>`;
    line([[x+s-.025,y+t-.055,.46],[x+s-.025,y+t+.055,.46]],'#fff3bc',2);
   }
   box(x+s*.23,y+s*.23,.66,s*.54,s*.54,.08,['#fff4d5','#ffcb85','#f3902f']);
   box(x+s*.36,y+s*.36,.74,s*.28,s*.28,.15,['#516776','#213b4b','#122735']);
   line([[x+s*.64,y+s*.44,.81],[x+s*.64,y+s*.56,.81]],'#6df4e3',1.8);
  }
 }
 for(const {u,v,x,y,name,color} of pins){
  svg+=`<path d="M${x} ${y}L${u} ${v}" stroke="white" stroke-width="3.5"/>
  <path d="M${x} ${y}L${u} ${v}" stroke="${color}" stroke-width="1.7"/>
  <g transform="translate(${x} ${y}) scale(${scale})">
   <rect x="-25" y="-10" width="50" height="23" rx="7" fill="#152f4633"/>
   <rect x="-25" y="-12" width="50" height="23" rx="7" fill="${color}" stroke="white" stroke-width="1.8"/>
   <text y="4" text-anchor="middle" fill="white" font-size="13" font-weight="700" font-family="Segoe UI,Arial,sans-serif">${name}</text>
  </g>`;
 }
 return svg+'</svg>'
}
