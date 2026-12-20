// Synthetic, overhead, orthographic inspection fixtures. Run with Node 22+.
import { deflateSync, crc32 } from 'node:zlib'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const W=840, H=660, S=2, stride=W*S*3+1
const ink=0x182c40, white=0xffffff, teal=0x04c6c3, amber=0xff9246
let buf
function u32(n) {const b=Buffer.alloc(4); b.writeUInt32BE(n); return b}
function chunk(tag,data){
  const block=Buffer.concat([Buffer.from(tag),data])
  return Buffer.concat([u32(data.length),block,u32(crc32(block))])
}
function png(){
  const raw=Buffer.alloc((W*3+1)*H)
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)for(let k=0;k<3;k++){
    const i=y*2*stride+x*6+1+k
    raw[y*(W*3+1)+x*3+1+k]=Math.round((buf[i]+buf[i+3]+buf[i+stride]+buf[i+stride+3])/4)
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([u32(W),u32(H),Buffer.from([8,2,0,0,0])])),
    chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])
}
function line([a,b],[c,d],width,color){
  const r=width/2, dx=c-a, dy=d-b, n=dx*dx+dy*dy||1
  for(let y=Math.max(0,Math.floor((Math.min(b,d)-r)*S));y<Math.min(H*S,(Math.max(b,d)+r)*S);y++){
    for(let x=Math.max(0,Math.floor((Math.min(a,c)-r)*S));x<Math.min(W*S,(Math.max(a,c)+r)*S);x++){
      const u=(x+.5)/S-a,v=(y+.5)/S-b,t=Math.min(1,Math.max(0,(u*dx+v*dy)/n))
      if((u-t*dx)**2+(v-t*dy)**2>r*r)continue
      const i=y*stride+x*3+1
      buf[i]=color>>16;buf[i+1]=color>>8;buf[i+2]=color
    }
  }
}
const disk=(p,r,color)=>line(p,p,r*2,color)
function background(alt){
  buf=Buffer.alloc(stride*H*S,alt?231:243)
  const grid=alt?0xd2d8dc:0xe2e6eb
  for(let x=20;x<W;x+=40)line([x,0],[x,H],1,grid)
  for(let y=10;y<H;y+=40)line([0,y],[W,y],1,grid)
  for(const x of [30,W-30])for(const y of [30,H-30])bolt([x,y])
}
function bolt(p){disk(p,9,0xadbbc7);disk(p,5,0x637788)}
function tag([x,y],letter){
  disk([x,y],28,letter==='A'?teal:amber)
  const rows=letter==='A'?['01110','10001','10001','11111','10001','10001','10001']:
    ['11110','10001','10001','11110','10001','10001','11110']
  rows.forEach((row,j)=>[...row].forEach((v,i)=>{
    if(v==='1')disk([x+(i-2)*4,y+(j-3)*4],2.6,ink)
  }))
}
function rot(deg){
  const a=deg*Math.PI/180, c=Math.cos(a),s=Math.sin(a)
  return (x,y)=>[420+c*x-s*y,330+s*x+c*y]
}
function grip(flip){
  const p=rot(32), shift=flip?5:-5
  for(const s of [-1,1]){
    line(p(-230+shift,119*s),p(230+shift,119*s),18,0x8095a8)
    line(p(shift+225*s,-117),p(shift+225*s,117),18,ink)
    for(const y of [-118,118])bolt(p(shift+225*s,y))
  }
  tag(p(-188,55),'A'); tag(p(188,-55),'B')
  return {angle:32,halfWidth:216,halfHeight:110,frameCenter:p(shift,0),radius:28,
    A:p(-188,55),B:p(188,-55),answer:flip?'B':'A'}
}
function clearance(flip){
  const p=rot(-34),shift=flip?4:-4, start=p(-326,shift),end=p(326,shift)
  line(start,end,5,ink)
  for(const q of [start,end]){disk(q,19,ink);disk(q,11,white)}
  tag(p(-138,81),'A');tag(p(146,-81),'B')
  return {start,end,A:p(-138,81),B:p(146,-81),radius:28,answer:flip?'A':'B'}
}
const swaps=[[0,2,5],[1,3,6],[0,3,5],[2,4,6],[1,3,5],[0,2,4,6],[1,3,5],[0,2,4,6],[1,3,5]]
function harness(flip,alt){
  const x=i=>105+i*90, y=i=>78+i*56
  for(let row=0;row<swaps.length;row++){
    const pairs=swaps[row]
    for(let i=0;i<8;i++){
      const step=pairs.includes(i)?1:pairs.includes(i-1)?-1:0
      const points=Array.from({length:25},(_,k)=>[x(i+step*(1-Math.cos(k*Math.PI/24))/2),y(row+k/24)])
      for(const [w,c] of [[22,white],[14,ink],[6,0x758a9c]])
        for(let k=1;k<points.length;k++)line(points[k-1],points[k],w,c)
    }
  }
  for(let i=0;i<8;i++)for(let j=1;j<9;j++){
    line([x(i),y(j)-5],[x(i),y(j)+5],14,ink)
    line([x(i),y(j)-5],[x(i),y(j)+5],6,0x758a9c)
  }
  for(let i=0;i<8;i++){
    disk([x(i),78],18,ink); disk([x(i),582],18,ink)
    disk([x(i),78],11,i===2?0xfc345a:white);disk([x(i),582],11,white)
  }
  tag([x(2),582],'B');tag([x(4),582],'A')
  const cover=flip?0:alt?6:4
  line([x(cover)-6,358+28],[x(cover+1)+6,358+28],79,0x526475)
  for(const i of [cover,cover+1])bolt([x(i),386])
  return {swaps,start:2,coverRow:5,coveredPair:[cover,cover+1],A:4,B:2,answer:flip?'CANNOT_DETERMINE':'B'}
}
const tasks=[
  ['grip',grip,'Which colored circular part lies completely within the rotated gripper opening? Use the inner edges of the four rails. Any overlap with a rail disqualifies that part.'],
  ['clearance',clearance,'A robot moves along the thin dark line between the two white hubs. Which colored circular obstacle has less minimum clearance to the robot path? Use the distance from its edge to the centerline.'],
  ['harness',harness,'Follow the cable from the red top socket to its bottom terminal. Crossings are bridges without junctions. Under the opaque gray clamp the two wires can either cross or continue straight. Which terminal is connected to red?']
]
export function generate(dir){
  mkdirSync(join(dir,'public'),{recursive:true})
  const manifest=[],key=[]
  for(const [triplet,draw,q] of tasks)for(const variant of ['base','flip','invariant']){
    const alt=variant==='invariant'
    background(alt)
    const {answer,...geometry}=draw(variant==='flip',alt)
    const bytes=png(),sha256=createHash('sha256').update(bytes).digest('hex')
    const id=sha256.slice(0,10),image=id+'.png'
    const prompt=q+' Reply with exactly A, B or CANNOT_DETERMINE. Use CANNOT_DETERMINE only if the visible evidence does not uniquely determine the answer.'
    manifest.push({id,image,prompt})
    key.push({id,triplet,variant,answer,geometry,sha256})
    writeFileSync(join(dir,'public',image),bytes)
  }
  manifest.sort((a,b)=>a.id<b.id?-1:1)
  for(const [name,rows] of [['public/manifest.json',manifest],['key.json',key]])
    writeFileSync(join(dir,name),JSON.stringify(rows,null,2)+'\n')
}
if(process.argv[1]===fileURLToPath(import.meta.url))generate(fileURLToPath(new URL('.',import.meta.url)))
