import {readFileSync as read,writeFileSync as write} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {zipStore} from '../../release/zip.mjs'
import {score} from './score.mjs'
import {profiles,profileMarkup} from './profiles.mjs'
import assert from 'node:assert/strict'
process.chdir(fileURLToPath(new URL('../../',import.meta.url)))
const out='site/findings/'
const {cameraBenchmark:standard,cameraBenchmarkHard:hard,cameraFigures:f}=new Function(read('release/camera-benchmark.js','utf8')+'\n'+read('release/camera-figures.js','utf8')+'\nreturn {cameraBenchmark,cameraBenchmarkHard,cameraFigures}')()
const audit=JSON.parse(read('release/vision-audit.json')).proof.common
const evidence=JSON.parse(read(out+'evidence.json'))
for(const b of [standard,hard]){
 const flash=b.models.find(m=>m.id==='gemini-3-flash-preview')
 const expected=b===standard?evidence.gemini.standard:evidence.gemini.hard
 assert.equal(flash.accuracy.hits,expected.flash.hits)
 assert.equal(flash.accuracy.n,expected.flash.n)
}
const source=['pilot.svg','pilot.json','astra.svg','evidence.json','sonnet-base.png','sonnet-critical_flip.png','inference.csv','inference.svg','camera-skills.svg','gpt-skills.svg']
const save=(name,value)=>{write(out+name,value);source.push(name)}
const csv=(name,rows)=>save(name+'.csv',rows.map(row=>row.join(',')).join('\n')+'\n')
const ratio=v=>[v.hits,v.n]
const html=read('site/report.html','utf8').replace(/<!--profiles:start-->[\s\S]*?<!--profiles:end-->/,()=> '<!--profiles:start-->\n'+profileMarkup()+'\n<!--profiles:end-->')
assert.equal(html.match(/<details class="model">/g).length,12)
write('site/report.html',html)
csv('profiles',[['model','study','observed_strength','observed_limit','proposed_inference_test','validation_metric'],...profiles.map(row=>row.map(s=>'"'+s.replaceAll('"','""')+'"'))])
csv('review',[['seed','model','min_confidence_pct','scenes','accepted','accepted_correct','accepted_wrong','deferred_including_invalid','coverage_pct','accepted_accuracy_pct','p90_roundtrip_ms','ece'],
 ...[standard,hard].flatMap(b=>b.models.map(m=>{
  const bin=m.calibration.bins.at(-1)
  assert.equal(bin.lo,0.9)
  const correct=Math.round(bin.n*bin.accuracy)
  return [b.settings.seed,m.id,90,b.scenes,bin.n,correct,bin.n-correct,b.scenes-bin.n,(100*bin.n/b.scenes).toFixed(1),bin.n?(100*correct/bin.n).toFixed(1):'undefined',m.latency.p90Ms,m.calibration.ece]
 }))])
csv('camera',[['seed','model','correct','n','complete','sets','wrist_right','wrist_n','height_right','height_n','hidden_right','hidden_n','invalid','confidence_auroc','median_ms'],
 ...[standard,hard].flatMap(b=>b.models.map(m=>[b.settings.seed,m.id,...ratio(m.accuracy),...ratio(m.sets),...['wrist_horizontal_order','world_height_order','occluded_world_height_order'].flatMap(k=>ratio(m.byRoute.find(r=>r.route===k))),m.invalid,m.auroc?.value??'undefined',m.latency.medianMs]))])
csv('matched',[['model','correct','n','original_right','original_n','revise_right','revise_n','preserve_right','preserve_n','gap_pp','complete','sets','hidden_right','hidden_n','hidden_guesses','hidden_invalid'],...audit.map(m=>[m.id,...ratio(m.all),...ratio(m.base),...ratio(m.revise),...ratio(m.preserve),m.gap.toFixed(2),...ratio(m.complete),...ratio(m.hidden),m.guesses,m.hiddenInvalid])])
const batches=[score('pilot'),score('stress'),score('stress',true)]
csv('direct',[['tier','order','model','id','task','variant','reference','reply','correct'],...batches.flatMap(b=>b.models.flatMap(m=>b.cases.map(q=>[b.tier,b.order,m.model,q.id,q.triplet,q.variant,q.answer,m.replies[q.id],Number(q.answer===m.replies[q.id])])) )])
for(const [file,key] of Object.entries({'task-misses':'heatmap','intervals':'leaderboard','latency':'speed','confidence':'roc','calibration':'calibration'})){
 const svg=f[key](standard).match(/<svg[\s\S]*?<\/svg>/)[0]
 const [,w,h]=svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/)
 save(file+'.svg',svg.replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" ').replace('width="100%"',`width="${w*2}" height="${h*2}"`).replace('font-family:inherit','font-family:Arial,sans-serif'))
}
const files=source.map(name=>({name:'findings/'+name,data:read(out+name)}))
for(const name of ['site/report.html','release/vision-audit.json','release/judge-gemini-42.jsonl','release/camera-benchmark.js','release/camera-loop-data.js']){
 files.push({name:name.split('/').pop(),data:read(name)})
}
for(const prefix of ['','stress/']){
 const root='research/vision-limits/'+prefix
 const images=JSON.parse(read(root+'public/manifest.json')).map(q=>'public/'+q.image)
 for(const name of ['responses.json','key.json','public/manifest.json',...images,...(prefix?['repeat.json']:['README.md','score.mjs'])]){
  files.push({name:'direct/'+prefix+name,data:read(root+name)})
 }
}
write('site/PhysioLogic-Evidence.zip',zipStore(files))
console.log(files.length,'public evidence files')
