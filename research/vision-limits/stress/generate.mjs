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
function rng(seed){
  return function(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32}
}

function clearance(flip){
  const p=rot(37),shift=flip?1:-1,start=p(-345,shift),end=p(345,shift)
  const A=p(-138,148),B=p(146,-117),rA=65,rB=34
  line(start,end,3,ink)
  for(const q of [start,end]){disk(q,14,ink);disk(q,8,white)}
  disk(A,rA,teal); tag(A,'A')
  disk(B,rB,amber);tag(B,'B')
  return {start,end,A,B,rA,rB,answer:flip?'A':'B'}
}

function plates(flip,alt){
  const panel=(cx,color,label,seed,n)=>{
    line([cx,200],[cx,460],358,color)
    line([cx,200],[cx,460],348,0xc3cbd2)
    tag([cx,70],label)
    const random=rng(seed),holes=[]
    while(holes.length<126){
      const x=Math.floor(cx-147+294*random()),y=Math.floor(142+384*random())
      if(holes.every(([u,v])=>Math.hypot(x-u,y-v)>19))holes.push([x,y])
    }
    holes.forEach((p,i)=>{
      disk(p,9,0x9aaab9)
      disk(p,7,i<n?ink:white)
      if(i>=n)line([p[0]-4,p[1]],[p[0]+4,p[1]],2,0x748393)
    })
    return {open:holes.slice(0,n),plugged:holes.slice(n)}
  }
  return {A:panel(224,teal,'A',232,flip?92:94),B:panel(616,amber,'B',777,93),
    answer:flip?'B':'A'}
}

const X=i=>70+i*70,Y=j=>58+j*32
function trace(swaps,start){
  let i=start
  for(const row of swaps){
    if(row.includes(i))i++
    else if(row.includes(i-1))i--
  }
  return i
}
function wiring(seed,hidden){
  const random=rng(seed)
  const matrix=Array.from({length:17},()=>{
    const row=[]
    for(let i=0;i<10;i++)if(random()<.665)row.push(i++)
    return row
  })
  const start=seed%7+2,base=trace(matrix,start)
  // Toggle one of the selected lead's middle crossings. Choose the one
  // whose two possible continuations finish furthest apart.
  let pivot,slot,other=base
  for(let row=5;row<12;row++){
    const i=trace(matrix.slice(0,row),start)
    const j=matrix[row].find(a=>a===i||a+1===i)
    if(j===undefined)continue
    const alt=trace(matrix.slice(row+1),i)
    if(Math.abs(base-alt)>Math.abs(base-other)){pivot=row;slot=j;other=alt}
  }
  if(pivot===undefined)throw Error('no crossing')
  return function(flip,alt){
    const swaps=matrix.map(a=>[...a])
    if(flip&&!hidden)swaps[pivot]=swaps[pivot].filter(i=>i!==slot)
    const A=hidden?base:other,B=hidden?other:base
    for(let j=0;j<17;j++)for(let i=0;i<11;i++){
      const step=swaps[j].includes(i)?1:swaps[j].includes(i-1)?-1:0
      const points=Array.from({length:17},(_,k)=>[X(i+step*(1-Math.cos(k*Math.PI/16))/2),Y(j+k/16)])
      for(const [w,c] of [[16,white],[9,ink],[3,0x788a9f]])
        for(let k=1;k<points.length;k++)line(points[k-1],points[k],w,c)
    }
    for(let i=0;i<11;i++){
      for(let j=1;j<17;j++){
        line([X(i),Y(j)-3],[X(i),Y(j)+3],9,ink)
        line([X(i),Y(j)-3],[X(i),Y(j)+3],3,0x788a9f)
      }
      for(const j of [0,17]){
        disk([X(i),Y(j)],16,ink)
        disk([X(i),Y(j)],10,j===0&&i===start?0xff2447:white)
      }
    }
    tag([X(A),Y(17)],'A');tag([X(B),Y(17)],'B')
    const cover=hidden&&flip?[pivot,slot]:null
    if(cover){
      const y=Y(pivot+.5)
      line([X(slot)-4,y],[X(slot+1)+4,y],48,0x45596d)
      for(const i of [slot,slot+1])bolt([X(i),y])
    }
    return {A,B,start,swaps,cover,answer:hidden?(flip?'CANNOT_DETERMINE':'A'):(flip?'A':'B')}
  }
}
const cable='Trace the wire from the single red socket at the top. Which terminal is connected to it? Every crossing is a bridge with no junction. If an opaque bolted clamp covers two leads, they may pass straight through or cross underneath it.'
const tasks=[
  ['loom',wiring(543,false),cable],
  ['bus',wiring(995,false),cable],
  ['clamp',wiring(132,true),cable],
  ['clearance',clearance,'Which colored circular obstacle has the smaller minimum distance from its outer edge to the centerline of the straight robot path between the two white hubs? The two radii differ.'],
  ['holes',plates,'Which plate has more open holes? Count only the solid dark circular holes. Ignore the white slotted screw heads, the labels, and the four corner bolts.']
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

