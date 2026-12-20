import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { inflateSync } from 'node:zlib'

const read = p => readFileSync(new URL(p,import.meta.url))
const key = JSON.parse(read('key.json'))
const manifest = JSON.parse(read('public/manifest.json'))
const hash = b => createHash('sha256').update(b).digest('hex')
const labels = ['A','B']

test('frozen blind prompts and triplet structure',()=>{
  assert.equal(hash(read('public/manifest.json').toString().replaceAll('\r\n','\n')),
    '8caf7422b387eb6be3da49137a5bf1a40878480ef5fb2c8ae4b3b2b95feb88f1')
  for(const rows of [key,manifest]){
    assert.equal(rows.length,9)
    assert.equal(new Set(rows.map(r=>r.id)).size,9)
  }
  for(const name of ['grip','clearance','harness']){
    const rows=key.filter(r=>r.triplet===name)
    const {base,flip,invariant}=Object.fromEntries(rows.map(r=>[r.variant,r.answer]))
    assert.equal(rows.length,3)
    assert.ok(base && flip && invariant)
    assert.notEqual(base,flip)
    assert.equal(base,invariant)
    assert.equal(new Set(rows.map(r=>manifest.find(m=>m.id===r.id).prompt)).size,1)
  }
})

// This renderer emits one RGB IDAT with scanline filter 0.
function pixels(bytes){
  assert.equal(bytes.readUInt32BE(16),840)
  assert.equal(bytes.readUInt32BE(20),660)
  assert.equal(bytes.toString('ascii',37,41),'IDAT')
  const data=inflateSync(bytes.subarray(41,41+bytes.readUInt32BE(33)))
  assert.equal(data.length,(840*3+1)*660)
  return (x,y)=>data.readUIntBE(Math.floor(y)*2521+1+Math.floor(x)*3,3)
}

function grip(g,pixel){
  const t=g.angle*Math.PI/180, c=Math.cos(t),s=Math.sin(t)
  const [cx,cy]=g.frameCenter
  for(const sign of [-1,1])assert.equal(pixel(cx+sign*225*c,cy+sign*225*s),0x182c40)
  const gaps=labels.map(label=>{
    const x=g[label][0]-cx,y=g[label][1]-cy
    return Math.min(g.halfWidth-Math.abs(c*x+s*y),g.halfHeight-Math.abs(c*y-s*x))-g.radius
  })
  assert.deepEqual(gaps.map(Math.round).sort((a,b)=>a-b),[-5,5])
  return labels[gaps.findIndex(d=>d>0)]
}

function clearance(g,pixel){
  const [sx,sy]=g.start,dx=g.end[0]-sx,dy=g.end[1]-sy
  assert.equal(pixel(sx+dx/2,sy+dy/2),0x182c40)
  const gaps=labels.map(label=>{
    const [x,y]=g[label]
    const t=Math.max(0,Math.min(1,((x-sx)*dx+(y-sy)*dy)/(dx*dx+dy*dy)))
    return Math.hypot(x-sx-t*dx,y-sy-t*dy)-g.radius
  })
  assert.deepEqual(gaps.map(Math.round).sort((a,b)=>a-b),[49,57])
  return labels[gaps.indexOf(Math.min(...gaps))]
}

function harness(g,pixel){
  const x=i=>105+i*90
  assert.equal(pixel(x(g.start),78),0xfc345a)
  const [left,right]=g.coveredPair
  assert.equal(right,left+1)
  const endings=new Set()
  for(const crossed of [true,false]){
    let i=g.start
    g.swaps.forEach((pairs,row)=>{
      // Verify crossings visible in the PNG independently of the hidden routing.
      const y=78+56*row+28
      for(let j=0;j<7;j++){
        const color=pixel(x(j+.5),y)
        if(row===g.coverRow && j===left)assert.equal(color,0x526475)
        else assert.equal(color===0x758a9c,pairs.includes(j))
      }
      if(row===g.coverRow && (i===left || i===right)){
        if(crossed)i=left+right-i
      }else if(pairs.includes(i))i++
      else if(pairs.includes(i-1))i--
    })
    const terminal=labels.find(label=>g[label]===i)
    assert.ok(terminal)
    endings.add(terminal)
  }
  return endings.size===1?[...endings][0]:'CANNOT_DETERMINE'
}

for(const {id,triplet,geometry:g,sha256,answer} of key){
  test(id+' verifies bytes, rendered landmarks and geometry',()=>{
    const {image}=manifest.find(m=>m.id===id)
    const bytes=read('public/'+image)
    assert.equal(hash(bytes),sha256)
    assert.equal(image,sha256.slice(0,10)+'.png')
    const pixel=pixels(bytes)
    for(const label of labels){
      const [x,y]=triplet==='harness'?[105+90*g[label],582]:g[label]
      assert.equal(pixel(x+21,y),label==='A'?0x04c6c3:0xff9246)
    }
    assert.equal(({grip,clearance,harness})[triplet](g,pixel),answer)
  })
}
