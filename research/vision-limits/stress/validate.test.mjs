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
    '6ca80e2e6e6516f7ad6fb2f7c2ef8831f3f49a3cfa4d5901524d7a4b73ae445c')
  for(const rows of [key,manifest]){
    assert.equal(rows.length,15)
    assert.equal(new Set(rows.map(r=>r.id)).size,15)
  }
  for(const name of ['loom','bus','clamp','clearance','holes']){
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

test('balanced visible outcomes and one ambiguous scene',()=>{
  for(const label of labels)assert.equal(key.filter(r=>r.answer===label).length,7)
  assert.equal(key.filter(r=>r.answer==='CANNOT_DETERMINE').length,1)
})

function clearance(g,pixel){
  const [sx,sy]=g.start,dx=g.end[0]-sx,dy=g.end[1]-sy
  for(const t of [.12,.5,.88])assert.equal(pixel(sx+dx*t,sy+dy*t),0x182c40)
  const gaps=labels.map(label=>{
    const [x,y]=g[label],r=g['r'+label]
    assert.equal(pixel(x+r-2,y),label==='A'?0x04c6c3:0xff9246)
    assert.notEqual(pixel(x+r+2,y),label==='A'?0x04c6c3:0xff9246)
    const t=Math.max(0,Math.min(1,((x-sx)*dx+(y-sy)*dy)/(dx*dx+dy*dy)))
    return Math.hypot(x-sx-t*dx,y-sy-t*dy)-r
  })
  assert.deepEqual(gaps.map(Math.round).sort((a,b)=>a-b),[82,84])
  return labels[gaps.indexOf(Math.min(...gaps))]
}

function holes(g,pixel){
  // Independently count connected dark regions below the plate labels.
  const found=[0,0],ink=0x182c40,seen=new Set()
  for(let y=120;y<550;y++)for(let x=0;x<840;x++){
    const pos=y*840+x
    if(pixel(x,y)!==ink||seen.has(pos))continue
    const queue=[pos]
    seen.add(pos)
    for(const i of queue){
      for(const j of [i-840,i+840,i-1,i+1]){
        if(!seen.has(j)&&pixel(j%840,Math.floor(j/840))===ink){
          seen.add(j)
          queue.push(j)
        }
      }
    }
    assert.ok(queue.length>100)
    found[Number(x>420)]++
  }
  for(const [i,label] of labels.entries()){
    const {open,plugged}=g[label]
    assert.equal(open.length,found[i])
    assert.equal(open.length+plugged.length,126)
    for(const p of open)assert.equal(pixel(...p),ink)
    for(const p of plugged)assert.notEqual(pixel(...p),ink)
  }
  assert.equal(Math.abs(found[0]-found[1]),1)
  return found[0]>found[1]?'A':'B'
}

function harness(g,pixel){
  const x=i=>70+70*i
  assert.equal(pixel(x(g.start),58),0xff2447)
  assert.equal(pixel(x(g.A)+21,602),0x04c6c3)
  assert.equal(pixel(x(g.B)+21,602),0xff9246)
  // Reconstruct the switch network from visible raster crossings. At
  // the covered pair, branch into the two permitted wiring permutations.
  let states=[Array.from({length:11},(_,i)=>i)]
  for(let row=0;row<17;row++){
    for(let j=0;j<10;j++){
      const color=pixel(x(j+.5),58+32*row+16)
      const covered=color===0x45596d
      const crossed=color===0x788a9f
      assert.equal(covered,g.cover?.[0]===row && g.cover?.[1]===j)
      if(!covered)assert.equal(crossed,g.swaps[row].includes(j),'row '+row+' crossing '+j)
      if(!covered&&!crossed)continue
      const changed=states.map(wires=>{
        const next=[...wires]
        next[j]=wires[j+1]
        next[j+1]=wires[j]
        return next
      })
      states=covered?states.concat(changed):changed
    }
  }
  const endings=new Set(states.map(wires=>wires.indexOf(g.start)))
  for(const i of endings)assert.ok([g.A,g.B].includes(i))
  return endings.size>1?'CANNOT_DETERMINE':endings.has(g.A)?'A':'B'
}

for(const {id,triplet,geometry:g,sha256,answer} of key){
  test(id+' verifies bytes, rendered landmarks and geometry',()=>{
    const {image}=manifest.find(m=>m.id===id)
    const bytes=read('public/'+image)
    assert.equal(hash(bytes),sha256)
    assert.equal(image,sha256.slice(0,10)+'.png')
    const solve=({holes,clearance})[triplet]??harness
    assert.equal(solve(g,pixels(bytes)),answer)
  })
}

