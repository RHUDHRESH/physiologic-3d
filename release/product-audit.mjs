// Independent release exercise. No model APIs or external services.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import * as engine from './engine.mjs'
import * as validation from './validation.mjs'
import {manufacture} from './desk-core.mjs'
import {fulfillment} from './fulfill.mjs'
import {roboticsFiles} from './robotics.mjs'
import {zipStore} from './zip.mjs'
const out=new URL('./product-evidence/',import.meta.url)
mkdirSync(out,{recursive:true})
const save=(name,bytes)=>writeFileSync(new URL(name,out),bytes)
const json=x=>JSON.stringify(x,null,2)+'\n'
const sha=b=>createHash('sha256').update(b).digest('hex')
const {validationRecord,validationPDF}=new Function('modules',readFileSync(new URL('./validation-pane.js',import.meta.url),'utf8')+'\nreturn {validationRecord,validationPDF}')({validation,engine})
const sample={preset:'warehouse',world:engine.preset('warehouse'),purpose:'evaluate',family:'route',mode:'counterfactual',brief:'Compare one-cell interventions',count:100,batch:25,seed:'42',maxMajority:70,minYield:100,target:85,cost:null,format:'jsonl'}
const result=await manufacture(sample)
const entry={...result,id:'route-pairs-seed42-v1',name:'Warehouse reachability pairs',spec:sample,created:Date.now()}
const report=validationRecord(entry)
assert.equal(report.ok,true)
const blind=fulfillment(entry.run,sample,report,'public')
const audit=fulfillment(entry.run,sample,report,'private')
const robotics=zipStore(roboticsFiles(entry.run))
save('Evaluation.zip',blind)
save('PRIVATE-audit.zip',audit)
save('PRIVATE-robotics.zip',robotics)
save('PRIVATE-validation.pdf',validationPDF(report))
save('PRIVATE-validation.json',json(report))
const replay=await manufacture(sample)
assert.equal(sha(fulfillment(replay.run,sample,report,'public')),sha(blind))
const faults={
 wrongLabel:(r,i)=>{r.rows[i].tasks[0].answer='invalid'},
 wrongPrompt:(r,i)=>{r.rows[i].tasks[0].question+=' altered'},
 sameId:(r,i)=>{r.rows[i].tasks[0].id=r.rows[i+1].tasks[0].id},
 missingChange:(r,i)=>{delete r.rows[i].cell},
 brokenPair:(r,i)=>{r.rows[i].pairId='1234567890abcdef'}
}
const faultsLog=[]
for(const [kind,inject] of Object.entries(faults)){
 for(let i=0;i<20;i++){
  const changed=structuredClone(result.run)
  inject(changed,i*2)
  const r=validation.validateRun(changed,sample)
  assert.equal(r.ok,false,kind+' '+i)
  faultsLog.push({kind,index:i*2,failedChecks:r.checks.filter(c=>!c.pass).map(c=>c.name)})
 }
}
const matrix=[]
for(const p of ['warehouse','assembly','inspection','sorting'])for(const mode of ['standard','variation','multi','targeted','counterfactual']){
 const s={...sample,preset:p,world:engine.preset(p),mode,count:100,batch:25}
 const {run}=await manufacture(s)
 const v=validation.validateRun(run,s)
 matrix.push({p,mode,worlds:v.worlds,questions:v.questions,matched:v.matched,plans:v.plans,eligible:v.ok,holds:v.checks.filter(c=>!c.pass).map(c=>c.name)})
}
const sum=key=>matrix.reduce((n,r)=>n+r[key],0)
const summary={scenarios:matrix.length,worlds:sum('worlds'),questions:sum('questions'),matched:sum('matched'),svgPlans:sum('plans'),passingOrders:matrix.filter(r=>r.eligible).length,rejectedCorruptions:faultsLog.length,publicReplaySHA256:sha(blind)}
save('study.json',json({summary,protocol:'Seed 42. 100 requested units, four batches of 25. One route question per world or all seven for multi and variation. 70% top-answer limit per family. Same layouts may recur across orders. Five corruption types in 20 pairs each on one separate control order. No model inference.',matrix,faultsLog}))
console.log(summary)
