// Run with Node 24, no dependencies or external requests.
import assert from 'node:assert/strict'
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs'
const root = new URL('../../', import.meta.url)
const read = path => readFileSync(new URL(path, root))
const json = path => JSON.parse(read(path))
const rows = path => read(path).toString().trim().split(/\r?\n/).map(JSON.parse)
const sources = {
  smol: 'results/proof_smolvlm_pilot/predictions.jsonl',
  qwen: 'results/proof_qwen_pilot/predictions.jsonl',
  displayProtocol: 'evaluator/proof_eval.py',
  separateTrainingStudy: 'results/qwen3b_constrained/predictions.jsonl',
  semanticAudit: 'results/qwen3b_constrained/stack_shortcut_audit.json'
}
const visual = path => rows(path).filter(r=>r.condition==='visual')
const smol=visual(sources.smol), qwen=visual(sources.qwen)
const ids=[...new Set(smol.map(r=>r.case_id))].sort().sort((a,b)=>Number(a.startsWith('occ'))-Number(b.startsWith('occ')))
assert.equal(ids.length,7)
for(const run of [smol,qwen])assert.equal(run.length,28)
const abstain='CANNOT_DETERMINE'
function parse(raw){
  try{
    const o=JSON.parse(raw)
    if(Object.keys(o).sort().join()!=='confidence_0_to_100,ego_quadrant_or_contact_check,final_answer')return null
    if(!Number.isFinite(o.confidence_0_to_100)||o.confidence_0_to_100<0||o.confidence_0_to_100>100)return null
    return /^(A|B|C|D|CANNOT_DETERMINE)$/.test(o.final_answer)?o.final_answer:null
  }catch{return null}
}
const letters='ABCD'
const cases=ids.map(id=>{
  const source='results/proof_seed42_release/'+id+'/task.json', task=json(source)
  const reference=task.choices[task.answer_index]
  const original=task.choices.filter(s=>s!==abstain).sort().concat(abstain)
  assert.deepEqual(original,['A','B','SAME_WITHIN_25_MM',abstain])
  const trials=[0,1,2,3].map(shift=>{
    const options=original.slice(shift).concat(original.slice(0,shift))
    const prediction=run=>run.find(r=>r.case_id===id&&r.shift===shift).raw_response
    const s=prediction(smol),q=prediction(qwen)
    const cleaned=parse(q.trim().replace(/^`{3}(?:json)?\s*([\s\S]*?)\s*`{3}$/i,'$1'))
    return {shift,options,correctLetter:letters[options.indexOf(reference)],
      smol:{raw:s,strictValid:!!parse(s),letterRight:options[letters.indexOf(s.trim())]===reference},
      qwen:{raw:q,strictValid:!!parse(q),cleaned,cleanedRight:(cleaned===abstain?abstain:options[letters.indexOf(cleaned)])===reference}}
  })
  const image='site/evidence/pack40/'+id+'/camera.png'
  assert(read(image).equals(read('results/proof_seed42_release/'+id+'/view_3d_multiview.png')))
  return {id,source,image,question:task.question,reference,trials}
})
const all=cases.flatMap(c=>c.trials), count=fn=>all.filter(fn).length
const summary={
  scenes:cases.length,visualTrials:all.length,smolOnlyA:count(r=>r.smol.raw.trim()==='A'),
  smolStrictValid:count(r=>r.smol.strictValid),smolLetterRight:count(r=>r.smol.letterRight),
  qwenStrictValid:count(r=>r.qwen.strictValid),qwenFenceParsed:count(r=>r.qwen.cleaned),
  qwenFenceRight:count(r=>r.qwen.cleanedRight)
}
assert.deepEqual(Object.values(summary),[7,28,28,0,7,0,28,12])
// Different tasks and protocol. Recompute the gain from logged answer indices.
const training=rows(sources.separateTrainingStudy)
const studies=['C0','C1'].map(condition=>{
  const batch=training.filter(r=>r.condition===condition),stack=batch.filter(r=>r.pillar_id===2)
  const hits=rs=>rs.filter(r=>r.prediction===r.answer_index).length
  const audit=json(sources.semanticAudit).find(r=>r.condition===condition&&r.population==='stack')
  assert.equal(new Set(batch.map(r=>r.task_id)).size,500)
  assert.equal(batch.length,500)
  assert.equal(stack.length,125)
  assert.equal(hits(stack),audit.correct)
  return {condition,n:batch.length,hits:hits(batch),stackN:stack.length,stackHits:hits(stack),
    otherHits:hits(batch)-hits(stack),stablePredictionsFromAudit:audit.stable_predicted,
    stableReferencesFromAudit:audit.stable_reference}
})
const gain=studies[1].hits-studies[0].hits,stackGain=studies[1].stackHits-studies[0].stackHits
assert.deepEqual([gain,stackGain,studies[1].stablePredictionsFromAudit],[90,87,125])
const data={sources,summary,cases,separateTrainingStudy:{studies,gain,stackGain,
  stackShareOfNetGain:stackGain/gain,stableAnswer:'No more than 20 mm',
  caveat:'Semantic counts come from the saved stack audit. The training study is separate from the seven-scene visual pilot.'}}
const out=new URL('site/findings/',root)
mkdirSync(out,{recursive:true})
writeFileSync(new URL('pilot.json',out),JSON.stringify(data,null,2)+'\n')
const ink='#132d36',muted='#506570',green='#006f59',line='#dbe4e5'
let svg='<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1600" height="900" viewBox="0 0 1600 900" font-family="Arial, sans-serif"><title>SmolVLM2 returned A on all 28 visual trials</title><desc>Seven recorded camera pairs, four cyclic permutations of the options. Green marks seven correct letters. No reply was valid JSON.</desc>'
function rect(x,y,w,h,fill,r=0){svg+='<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+fill+'"/>'}
function text(x,y,msg,size,weight=400,fill=ink,align='start'){
  svg+='<text x="'+x+'" y="'+y+'" font-size="'+size+'" font-weight="'+weight+'" fill="'+fill+'" text-anchor="'+align+'">'+msg+'</text>'
}
rect(0,0,1600,900,'#ffffff')
text(54,49,'PHYSIOLOGIC-3D    /    VISUAL PILOT    /    SEED 42',18,700,green)
text(54,112,'Seven scenes. Four answer orders. Always A.',54,700)
text(54,152,'SmolVLM2-2.2B returned the same letter even when the correct option moved.',25,400,muted)
text(54,208,'Room + wrist',19,700,muted)
text(239,208,'Visual task',19,700,muted)
for(let i=0;i<4;i++)text(618+i*124,208,'Order '+(i+1),19,700,muted,'middle')
cases.forEach((c,j)=>{
  const y=222+j*84
  rect(54,y,1000,1,line)
  const label=c.id.includes('000-')?'Wrist order':'World height'
  const variant=c.id.startsWith('occ')?'Hidden marker':c.id.endsWith('base')?'Original':c.id.endsWith('flip')?'Physical change':'Lighting change'
  svg+='<image x="54" y="'+(y+6)+'" width="144" height="72" xlink:href="data:image/png;base64,'+read(c.image).toString('base64')+'"/>'
  text(239,y+36,label,23,700)
  text(239,y+62,variant,20,400,muted)
  c.trials.forEach((t,i)=>{
    const x=618+i*124,hit=t.smol.letterRight
    rect(x-54,y+10,108,64,hit?green:'#edf2f3',7)
    text(x,y+54,t.smol.raw.trim(),33,700,hit?'white':ink,'middle')
  })
})
rect(54,810,1000,1,line)
rect(1095,190,450,622,'#eef5f4',17)
text(1130,245,'How scoring changes',28,700)
for(const [i,n,caption] of [[0,summary.smolOnlyA,'Replies containing only A'],[1,summary.smolLetterRight,'Correct if scored as letters'],[2,summary.smolStrictValid,'Valid JSON replies']]){
  const y=324+i*132
  text(1130,y,n+' / 28',50,700,i===1?green:ink)
  text(1130,y+36,caption,22,400,muted)
  rect(1130,y+66,378,1,'#c1d4d2')
}
text(1130,702,'Qwen2.5-VL-3B',22,700)
text(1130,739,'Removing one Markdown fence',21,400,muted)
text(1130,768,'made 28 replies readable. 12 were right.',20,400,muted)
rect(54,848,19,19,green,3)
text(86,864,'Correct as a letter',19,700,green)
text(298,864,'One correct position per row. Repeated views of seven scenes do not give 28 independent tests.',19,400,muted)
writeFileSync(new URL('pilot.svg',out),svg+'</svg>\n')
console.log(summary,data.separateTrainingStudy)
