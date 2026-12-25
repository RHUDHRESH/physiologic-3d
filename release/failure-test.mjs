import {readFileSync,existsSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {generate,path,preset} from './engine.mjs'
import {simulate,replay} from './motion.mjs'

const file = name=>new URL(name,import.meta.url)
const read = name=>readFileSync(file(name),'utf8')
const report=JSON.parse(read('failure-study.json'))
const {source,sweep,groups,summary}=report
const key=w=>[w.width,w.height,...w.walls.map(([x,y])=>x+w.width*y).sort((a,b)=>a-b)].join(',')
test('standalone replay embeds the full study',()=>{
  const page=read('Failure.html')
  assert.deepEqual(JSON.parse(page.split('id="data">')[1].split('</script>')[0]),report)
  assert.ok(page.includes(read('failure-ui.mjs').trim().replaceAll('\r\n','\n')))
})
test('unique new layouts exclude the original comparison, including anchor changes',()=>{
  const seen=new Set()
  const base=['reproduction/comparisons/','../orders-local/comparisons/'].find(p=>existsSync(file(p+'warehouse.json.gz')))
  for(const family of ['warehouse','assembly','inspection','sorting']){
    const rows=base ? JSON.parse(gunzipSync(readFileSync(file(base+family+'.json.gz')))).layouts :
      generate(preset(family),{seed:'factory-comparison-v1-'+family,mode:'variation',count:716}).rows
        .slice(1).filter(r=>path(r.world).length).slice(0,100)
    assert.equal(rows.length,100)
    for(const {world} of rows) seen.add(key(world))
  }
  assert.ok(seen.has(key(source.world)))
  const walls=new Set(source.world.walls.map(String))
  for (const [group,rows] of Object.entries(groups)) {
    assert.equal(rows.length,138)
    for (const {world} of rows){
      assert.ok(!seen.has(key(world)))
      seen.add(key(world))
      assert.ok(path(world).length)
      if (group==='random')continue
      const delta=world.walls.length+walls.size-2*world.walls.filter(p=>walls.has(String(p))).length
      assert.equal(delta===1,group==='targeted')
      assert.deepEqual({...world,walls:[]},{...source.world,walls:[]})
    }
  }
})
test('all eleven source traces match replay and fresh integration',async()=>{
  assert.equal(source.episode,'ca3543c1e8d564d5')
  assert.equal(sweep.length,11)
  for (const r of sweep){
    assert.equal(r.speed>=9?'collision':'success',r.status)
    assert.equal(replay(source.world,r.trace).status,r.status)
    const check=await simulate(source.world,{speed:r.speed,policy:'turn-aware'})
    assert.equal(check.trace.length,r.trace.length)
    assert.ok(check.trace.every(([x,y],i)=>Math.hypot(x-r.trace[i][0],y-r.trace[i][1])<1e-10))
  }
})
test('rerun every paired intervention and count recoveries',async()=>{
  for(const [name,rows] of Object.entries(groups)){
    let collisions=0,recoveries=0,regressions=0,sameRoute=0
    for(const {world,before,after} of rows){
      assert.deepEqual([before.speed,after.speed],[12,6])
      for(const arm of [before,after]){
        const r=await simulate(world,{speed:arm.speed,policy:'turn-aware'})
        assert.ok(r.replayAgrees)
        assert.equal(arm.status,r.status)
        assert.equal(arm.seconds,r.seconds)
        if(arm.speed===12 && JSON.stringify(r.route)===JSON.stringify(sweep[0].route))sameRoute++
      }
      if(before.status==='collision'){
        collisions++
        if(after.status==='success')recoveries++
      }else if(after.status==='collision')regressions++
    }
    assert.equal(collisions,{targeted:133,matched:97,random:0}[name])
    assert.deepEqual({layouts:138,collisions,recoveries,regressions,sameRoute,cappedCollisions:collisions-recoveries+regressions},summary[name])
  }
})
