// Build the annotated plate from the original model input and direct answer logs.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {inflateSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {score} from './score.mjs'

const model = 'gpt-6.3-astra'
const [first,second] = [false,true].map(repeat=>score('stress',repeat))
const runs = [first,second].map(s=>s.models.find(m=>m.model===model))
const fixture = first.cases.find(c=>c.triplet==='clamp' && c.variant==='base')
const png = readFileSync(new URL('stress/public/'+fixture.id+'.png',import.meta.url))
assert.equal(png.toString('ascii',37,41),'IDAT')
const raw = inflateSync(png.subarray(41,41+png.readUInt32BE(33)))
assert.equal(raw.length,2521*660)
for(let y=0;y<660;y++)assert.equal(raw[y*2521],0)
const pixel = (x,y)=>raw.readUIntBE(2521*y+3*x+1,3)
const X=i=>70+70*i, Y=j=>58+32*j
// Follow the visible switch pixels without loading the saved swap list.
const slots=Array.from({length:11},(_,i)=>i)
let pos=slots.find(i=>pixel(X(i),Y(0))===0xff2447)
const start=pos
const points=[]
for(let j=0;j<17;j++){
 const cross=i=>i>=0 && i<10 && pixel(X(i+.5),Y(j+.5))===0x788a9f
 assert.ok(!(cross(pos) && cross(pos-1)))
 const step=Number(cross(pos))-Number(cross(pos-1))
 for(let k=0;k<=16;k++){
  const t=k/16
  points.push(X(pos+step*(1-Math.cos(t*Math.PI))/2).toFixed(1)+','+Y(j+t))
 }
 pos+=step
}
assert.equal(pixel(X(pos)+21,Y(17)),0x04c6c3) // Teal A terminal
assert.equal(fixture.answer,'A')
assert.deepEqual(runs.map(m=>m.replies[fixture.id]),['B','A'])
assert.deepEqual(runs.map(m=>m.hits),[13,12])
assert.equal(new Set(runs.flatMap(m=>m.missed)).size,5)
const ink='#102E39',dim='#47616A',green='#007963',rust='#AD3F20',mist='#D3DEDE'
const rect=(x,y,w,h,fill,r=0)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" rx="${r}"/>`
const text=(x,y,s,size=24,color=ink,weight=400,anchor='start')=>`<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${color}">${s}</text>`
const blocks=[
 rect(0,0,1600,900,'#ffffff'),
 text(56,55,'PHYSIOLOGIC–3D    /    DIRECT VISION TESTS',20,green,700),
 text(1544,55,'GPT-6.3 ASTRA     •     20 DEC 2026',20,dim,700,'end'),
 text(54,123,'All five errors came from tracing cables',56,ink,700),
 `<g transform="translate(56 158)"><image width="840" height="660" xlink:href="data:image/png;base64,${png.toString('base64')}"/>`,
 ...[[15,'#ffffff'],[10,green]].map(([w,c])=>`<polyline points="${points.join(' ')}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round"/>`),
 `<circle cx="${X(start)}" cy="58" r="12" fill="#ff2447" stroke="#fff" stroke-width="3"/>
 <circle cx="${X(pos)}" cy="602" r="31" fill="none" stroke="#fff" stroke-width="9"/>
 <circle cx="${X(pos)}" cy="602" r="31" fill="none" stroke="${green}" stroke-width="5"/></g>`,
 text(944,187,'CABLE 3     /     ORIGINAL',19,green,700),
 text(944,236,'Where does the red lead end?',36,ink,700),
 text(944,276,'A pixel trace through 17 rows leads to A.',25,dim),
 ...['Verified','First reply','Repeat reply'].flatMap((s,i)=>[
  text(1038+i*202,329,s,21,dim,500,'middle'),
  text(1038+i*202,389,[fixture.answer,...runs.map(r=>r.replies[fixture.id])][i],54,i===1?rust:green,700,'middle')
 ]),
 rect(944,418,600,2,mist),
 text(944,465,'Correct answers by task',30,ink,700),
 text(1328,512,'First',21,dim,600,'middle'),
 text(1478,512,'Reverse',21,dim,600,'middle')
]
const groups=[['Cables',['loom','bus','clamp']],['Clearance',['clearance']],['Hole count',['holes']],['Overall',Object.keys(runs[0].tasks)]]
groups.forEach(([name,keys],j)=>{
 const y=552+53*j
 blocks.push(text(944,y,name,25,ink,j===3?700:500))
 runs.forEach((run,i)=>{
  const rows=keys.map(k=>run.tasks[k])
  const sum=key=>rows.reduce((n,r)=>n+r[key],0)
  const n=sum('n'), hits=sum('hits')
  const x=1328+i*150
  if(j===3)blocks.push(rect(944,y-38,600,1,mist))
  else blocks.push(rect(x-66,y-31,132,42,hits===n?'#E4F5EF':'#FFE9DE',6))
  blocks.push(text(x,y,hits+' / '+n,25,j===3?ink:hits===n?green:rust,700,'middle'))
 })
})
blocks.push(text(944,769,'The repeat used a fresh agent and reversed the',24,dim),text(944,801,'same 15 images. Different cable views failed.',24,dim),
 text(56,863,'Case '+fixture.id+'    /    Green trace added after scoring. The agent saw the unmarked image.',20,dim),
 text(1544,863,'Five related sets of three images',20,dim,500,'end'))
const out=new URL('../../site/findings/',import.meta.url)
mkdirSync(out,{recursive:true})
writeFileSync(new URL('astra.svg',out),`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1600" height="900" viewBox="0 0 1600 900" font-family="Arial, sans-serif" role="img">
<title>GPT-6.3 Astra cable tracing errors</title>
<desc>The annotated wire from the red socket leads to A. The first response was B. Two passes over the same 15 images produced five cable errors, with no misses on clearance or hole counting.</desc>
${blocks.join('\n')}
</svg>\n`)

