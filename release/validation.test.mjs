import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as validation from './validation.mjs'
import * as engine from './engine.mjs'
import { inspectQuality, patchOrder } from './quality.mjs'
import { plan } from './delivery.mjs'
import { manufacture } from './desk-core.mjs'

const {validateRun,planMatches}=validation
const spec={world:engine.preset(),mode:'counterfactual',family:'route',seed:'42',count:12,batch:4,brief:'',
  preset:'warehouse',format:'jsonl',purpose:'evaluate',target:100,minYield:100,maxMajority:100,cost:null}
const check=(result,name)=>result.checks.find(c=>c.name===name)
function rejected(run,name,order=spec) {
  const result=validateRun(run,order)
  assert.equal(result.ok,false)
  if(name) {
    const c=check(result,name)
    assert.equal(c?.pass,false,JSON.stringify(result.checks))
    assert.ok(c.fix)
  }
}

test('orders pass across modes and parameter variation, including a patched recipe',async()=>{
  for(const mode of ['counterfactual','multi','variation','standard','targeted']) {
    const s={...spec,mode}
    const {run}=await manufacture(s)
    const before=structuredClone(run)
    const report=validateRun(run,s)
    assert.equal(report.ok,true,JSON.stringify(report))
    assert.equal(report.matched,run.rows.flatMap(r=>r.tasks).length)
    assert.equal(report.plans,run.rows.length)
    assert.deepEqual(run,before)
  }
  const s={...spec,mode:'standard',count:100,batch:100,maxMajority:70}
  const {run}=await manufacture(s)
  rejected(run,'Answer concentration',s)
  const {run:fixed}=patchOrder(run,s)
  assert.equal(validateRun(fixed,{...s,mode:'targeted'}).ok,true)
})

test('independent solver detects a wrong answer for every family, including corner contact and impossible paths',async()=>{
  const world={...engine.preset('blank'),width:5,height:5,start:[0,0],goal:[4,4],walls:[[0,1],[1,0]],cell:0.001}
  const s={...spec,world,preset:'custom',mode:'multi',count:1}
  const {run}=await manufacture(s)
  const original=validateRun(run,s)
  assert.equal(original.ok,true)
  assert.equal(original.matched,7)
  for(const task of run.rows[0].tasks) {
    const answer=task.answer
    task.answer='corrupt'
    const report=validateRun(run,s)
    assert.equal(report.byFamily[task.family].matched,0)
    assert.equal(check(report,'Geometry recheck').pass,false)
    assert.equal(report.matched,6)
    task.answer=answer
  }
})

test('grid, pair and edit checks catch silent corruptions even with accepted answers',async()=>{
  const {run}=await manufacture(spec)
  for(const edit of [
    a=>{a.cell=[0,0]},
    a=>{a.world.cell=1},
    a=>{a.world.walls.push([0,0])},
    (a,b)=>{delete a.cell;delete b.cell}
  ]) {
    const altered=structuredClone(run)
    edit(...altered.rows)
    assert.equal(inspectQuality(altered,spec).eligible,true)
    rejected(altered,'Counterfactual pairs')
  }
  const s={...spec,mode:'targeted'}
  const target=await manufacture(s)
  target.run.rows[0].cell=target.run.rows[0].world.start
  rejected(target.run,'Targeted edits',s)
})

test('IDs, batch records, prompt integrity and malformed runs fail closed',async()=>{
  const {run}=await manufacture(spec)
  for(const [edit,name] of [
    [r=>{r.rows[0].tasks[0].id=r.rows[0].pairId},'Unique IDs'],
    [r=>{r.rows[0].tasks[0].question+=' changed'},'Independent verification'],
    [r=>{r.rows[0].tasks[0].verified=false},'Independent verification'],
    [r=>{r.recipe.batches[0].sources[0].keep[1]=0},'Order and batch records'],
    [r=>{r.recipe.batches[0].sources[0].recipe.seed='fake'},'Order and batch records'],
    [r=>{r.recipe.batches[0].sources[0].recipe.count++},'Order and batch records'],
    [r=>{r.recipe.batches[0].accepted++},'Order and batch records'],
    [r=>{r.rows[0].world.walls.push(r.rows[0].world.goal)},'Readable run'],
    [r=>{r.rows[0].tasks=null},'Readable run']
  ]) {
    const copy=structuredClone(run)
    edit(copy)
    rejected(copy,name)
  }
  for(const x of [null,{}, {...run, rows:[]}]) rejected(x,'Readable run')
})

test('edit budgets agree across settings and batch sources, and constrain direct wall edits',async()=>{
  const order={...spec,mode:'standard',editBudget:8}
  const {run}=await manufacture(order)
  assert.equal(validateRun(run,order).ok,true)
  rejected(run,'Order and batch records',{...order,editBudget:7})
  const bad=structuredClone(run)
  delete bad.recipe.batches[0].sources[0].recipe.editBudget
  rejected(bad,'Order and batch records',order)
  for(const budget of [1,101]) {
    run.recipe.editBudget=budget
    for(const batch of run.recipe.batches) for(const s of batch.sources) s.recipe.editBudget=budget
    rejected(run,budget===1?'Wall edit budget':'Order and batch records',{...order,editBudget:budget})
  }
})

test('rendered SVG dimensions, wall coordinates, legend and markers must match the source',()=>{
  const world=engine.preset('inspection'),svg=plan(world)
  assert.equal(planMatches(world,svg),true)
  for(const corruption of [
    svg.replace('0.25 m','0.5 m'),svg.replace('>S<','>G<'),svg.replace('M0 0L','M0 1L'),
    svg.replace(/<rect x="\d+"/,'<rect x="0"'),svg.replace(/<circle cx="[^"]+"/,'<circle cx="0"')
  ]) assert.equal(planMatches(world,corruption),false)
})

test('PDF and JSON downloads recompute current results and point to the same private run',async()=>{
  const order={...spec,editBudget:8}
  const {run}=await manufacture(order)
  const entry={name:'Run (a) \\ Ω',id:'abc',spec:order,run,created:0}
  const downloads=[]
  const modules={engine,validation,delivery:{saveBlob:(name,data,type)=>downloads.push({name,data,type})}}
  const pane=readFileSync(new URL('./validation-pane.js',import.meta.url),'utf8')
  const download=new Function('modules',pane+'\nreturn downloadReport')(modules)
  download(entry)
  download(entry,'json')
  const [{data,type},json]=downloads
  assert.equal(type,'application/pdf')
  const text=new TextDecoder().decode(data)
  assert.match(text,/^%PDF-1.4/)
  assert.match(text,/PASSED/)
  assert.match(text,/Counterfactual pairs/)
  assert.match(text,/Initial edit budget/)
  assert.match(text,/%%EOF\s*$/)
  const start=Number(text.match(/startxref\n(\d+)/)[1])
  const table=text.slice(start).split('\n')
  assert.equal(table[0],'xref')
  for(let i=1;i<Number(table[1].split(' ')[1]);i++) {
    assert.ok(text.slice(Number(table[i+2].slice(0,10))).startsWith(i+' 0 obj'))
  }
  const result=JSON.parse(json.data)
  assert.equal(result.source['Run ID'],entry.id)
  assert.equal(result.source.Dataset,entry.name)
  assert.equal(result.source['Initial edit budget'],'8 cells')
  assert.equal(result.ok,true)
  run.rows[0].cell=null
  download(entry)
  assert.match(new TextDecoder().decode(downloads.at(-1).data),/ON HOLD/)
})
