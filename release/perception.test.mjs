import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { preset } from './engine.mjs'
import { answer, benchmark, observe, renderView, requestCamera, sceneFor } from './perception.mjs'

const file = new URL('./evidence/perception.json', import.meta.url)
const report = benchmark()
if (process.argv.includes('--rebuild')) await writeFile(file,JSON.stringify(report)+'\n')

test('hidden labels cannot change the initial image or camera request', () => {
  const scene = sceneFor(preset(),67)
  const a = observe(scene,1,'A'), b = observe(scene,1,'B')
  assert.deepEqual(a,b)
  assert.deepEqual(renderView(scene,a),renderView(scene,b))
  assert.equal(answer([a]),'abstain')
  const request = requestCamera(scene,b,'informed',42)
  assert.deepEqual(request,{camera:3,gains:[1,2,0],tied:false})
  const second = observe(scene,3,'B')
  assert.notDeepEqual(renderView(scene,b),renderView(scene,second))
  assert.equal(answer([b,second]),'B')
  assert.equal(answer([b,observe(scene,3,'neither')]),'neither')
  assert.equal(requestCamera(scene,second,'informed',42),null)
})

test('all camera observations match independent separating-axis geometry', () => {
  for (const {scene} of report.layouts) for (let c=1;c<=4;c++) {
    const [x,y] = scene.cameras[c-1]
    const view = observe(scene,c,'neither')
    scene.bays.forEach(([u,v],i) => {
      const blocked = scene.walls.some(([a,b]) =>
        a >= Math.min(x,u) && a <= Math.max(x,u) &&
        b >= Math.min(y,v) && b <= Math.max(y,v) &&
        2*Math.abs((a-x)*(v-y)-(b-y)*(u-x)) <= Math.abs(v-y)+Math.abs(u-x))
      assert.equal(view.bays[i] === 'hidden',blocked)
    })
  }
})

test('saved trials reproduce, with equal request budgets, ties and abstentions',async () => {
  assert.deepEqual(report,JSON.parse(await readFile(file)))
  assert.equal(report.cases,576)
  const [first,fixed,random,informed] = report.summary
  for (const row of [fixed,random,informed]) {
    assert.equal(row.requests,first.abstained)
    assert.equal(row.abstentionAgreements,row.cases)
    assert.equal(row.wrong,0)
  }
  assert.ok(informed.tied && informed.abstained)
  assert.ok(informed.correct > random.correct)
})
