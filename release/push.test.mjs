import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { csv, grid, setup, summarize, trial } from './push-study.mjs'

const read = name => readFileSync(new URL(name,import.meta.url),'utf8')
const { rows, summary } = JSON.parse(read('push.json'))

test('all endpoints agree with a fresh simulation and the final horizontal goal rule',async () => {
  assert.equal(rows.length,840)
  const seen = new Set()
  for (const r of rows) {
    const { mass_kg:m,friction:mu,force_N:f,x_m:x,y_m:y,z_m:z } = r
    assert.deepEqual(await trial(m,mu,f),r)
    assert.equal(r.verified,true)
    assert.equal(r.outcome, Math.hypot(x-0.55,y)<=0.33?'arrival':x<0.22?'short':'overshoot')
    assert.ok(Math.abs(Math.hypot(x+0.9,y,z-0.12)-r.displacement_m)<1e-10)
    seen.add([m,mu,f].join('/'))
  }
  assert.equal(seen.size,840)
})

test('distinct series, paired flips, endpoint counts and CSV agree',()=>{
  assert.deepEqual(summary,summarize(rows))
  assert.deepEqual(summary,{ trials:840, verified:840, short:327, arrival:112, overshoot:401,
    pairs:770, gained:65, lost:60, unchanged:645, reversals:57 })
  const changes = { gained:0, lost:0, reversals:0 }
  for (const m of grid.mass) for (const mu of grid.friction) {
    const outcomes=rows.filter(r=>r.mass_kg===m&&r.friction===mu).map(r=>r.outcome).join('/')
    if (outcomes.includes('short/arrival')) changes.gained++
    if (outcomes.includes('arrival/overshoot')) changes.lost++
    if (/short\/arrival.*\/overshoot/.test(outcomes)) changes.reversals++
  }
  for(const [k,v] of Object.entries(changes)) assert.equal(v,summary[k])
  assert.equal(csv(rows),read('push.csv').replace(/\r?\n/g,'\r\n'))
})

test('embedded page switches friction, selects pairs and exports the actual CSV and scenes',async()=>{
  const elements = {}, downloads = []
  const get = id => elements[id] ??= {
    add(){},
    querySelectorAll(){
      this.buttons = [...this.innerHTML.matchAll(/data-cell="([^"]+)"/g)].map(m=>({dataset:{cell:m[1]}}))
      return this.buttons
    }
  }
  const document = {getElementById:get,createElement(){return{click(){}}}}
  const url = {createObjectURL(blob){downloads.push(blob)}}
  const script = read('Push.html').split('<script>')[1].split('</script>')[0]
  new Function('document','URL','Option','setTimeout',script)(document,url,function(){},()=>{})
  assert.equal(get('change').textContent,'Arrival → Overshoot')
  get('download').onclick()
  assert.equal(await downloads.pop().text(),csv(rows))
  for(const mu of grid.friction){
    get('friction').value=String(mu)
    get('friction').onchange()
    assert.equal(get('matrix').buttons.length,120)
    for(const {dataset,onclick} of get('matrix').buttons){
      onclick()
      const [m,f]=dataset.cell.split(',').map(Number)
      const lower = Math.min(f,28)
      for(const i of [0,1]){
        get('save'+i).onclick()
        assert.deepEqual(JSON.parse(await downloads.pop().text()),setup(m,mu,lower+2*i))
      }
    }
  }
})
