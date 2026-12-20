import { renderScene } from './rigid-view.mjs';
import { zipStore } from './zip.mjs';
// Detect the center of a coloured overlay by intensity. Regrade from rendered pixels alone.
export function measureImage(pixels,size){
 let n=0,px=0,py=0,x0=size,y0=size,x1=-1,y1=-1;
 for(let i=0;i<pixels.length;i+=4){
  const x=i/4%size,y=Math.floor(i/4/size);
  if(pixels[i]===224&&pixels[i+1]===0&&pixels[i+2]===96){px+=x;py+=y;n++}
  if(pixels[i]===0&&pixels[i+1]===104&&pixels[i+2]===78){
   x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)
  }
 }
 if(n<25||x1-x0<22||y1-y0<22||Math.abs(x1-x0-y1+y0)>2)return null;
 const radius=(x1-x0+y1-y0+2)/4-1.5;
 const offset=Math.hypot((x0+x1)/2-px/n,(y0+y1)/2-py/n);
 if(Math.abs(radius-offset)<6)return null;
 return {answer:offset<radius?'yes':'no',marginPixels:Math.abs(radius-offset)}
}
function handle(s){
 let hash=14695981039346656037n;
 for(const value of s)hash=BigInt.asUintN(64,(hash^BigInt(value.codePointAt(0)))*1099511628211n);
 return hash.toString(16).padStart(16,'0')
}
export async function visualOrder(results,privateMode,progress){
 const c=document.createElement('canvas'),W=c.width=c.height=640,ctx=c.getContext('2d',{willReadFrequently:true});
 const rows=[],rejections=[],seen=new Set(),ids=new Set();
 for(const [index,row] of results.entries()){
  const {spec,run}=row,frame=run.frames.at(-1);
  if(!run.verified)throw Error('Unverified physical outcome.');
  const buffer=renderScene(c,spec,frame,{azimuth:0,elevation:90,zoom:1});
  const [x,y]=buffer.project(frame.poses.find(p=>p.id===spec.target).position);
  const [u,v]=buffer.project([...spec.goal.center,0]),r=buffer.pixelsPerMetre*spec.goal.radius;
  const reject=reason=>rejections.push({index,reason});
  if(Math.min(x,y,W-x,W-y)<8||Math.min(u,v,W-u,W-v)<r+4||r<12){reject('Out of view or too small');continue}
  if(Math.abs(Math.hypot(x-u,y-v)-r)<10){reject('Within ten pixels of boundary');continue}
  ctx.beginPath();ctx.arc(u,v,r,0,2*Math.PI);ctx.strokeStyle='#00684e';ctx.lineWidth=3;ctx.stroke();
  ctx.beginPath();ctx.arc(x,y,6,0,2*Math.PI);ctx.fillStyle='#e00060';ctx.fill();ctx.strokeStyle='white';ctx.lineWidth=2;ctx.stroke();
  const data=ctx.getImageData(0,0,W,W).data;
  const measured=measureImage(data,W);
  const answer=run.status==='inside'?'yes':'no';
  if(!measured||measured.answer!==answer){reject('Pixel check disagrees or has insufficient evidence');continue}
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
  if(seen.has(digest)){reject('Duplicate pixels');continue}
  seen.add(digest);
  const id=handle(JSON.stringify(spec));
  if(ids.has(id))throw Error('Repeated task identifier.');
  ids.add(id);
  const image='images/'+id+'.png';
  const question='At the final frame, is the center of the pink dot inside the green circular outline? Answer yes or no.';
  const bytes=privateMode?null:Uint8Array.from(atob(c.toDataURL().split(',')[1]),x=>x.charCodeAt(0));
  rows.push({id,image,question,bytes,answer,measured,spec,digest,index});
  if(index%4===0){progress(index+1);await new Promise(resolve=>setTimeout(resolve,1))}
 }
 if(!rows.length)throw Error('No distinct, legible final views. Try a wider sweep or move the goal closer.');
 rows.sort((a,b)=>a.id.localeCompare(b.id));
 const lines=rs=>rs.map(r=>JSON.stringify(r)).join('\n')+'\n';
 const yes=rows.filter(r=>r.answer==='yes').length;
 const files=privateMode?[
  {name:'answers.jsonl',data:lines(rows.map(({id,answer})=>({id,answer,family:'endpoint',verified:true})))},
  {name:'evidence.jsonl',data:lines(rows.map(({id,index,digest,measured,spec})=>({id,index,digest,measured,spec})))},
  {name:'rejections.json',data:JSON.stringify(rejections)}
 ]:[{name:'questions.jsonl',data:lines(rows.map(({id,image,question})=>({id,image,question})))},
  {name:'README.txt',data:'Provide each PNG and its question. Return JSONL with id and prediction (yes or no).\n'},
  ...rows.map(({image,bytes})=>({name:image,data:bytes}))];
 return {bytes:zipStore(files),report:rows.length+' verified · '+yes+' yes · '+(rows.length-yes)+' no · '+rejections.length+' excluded.'+(!yes||yes===rows.length?' Single class. Adjust the sweep before benchmarking.':'')};
}
