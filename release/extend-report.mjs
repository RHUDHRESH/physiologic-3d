// Offline only. Validate the frozen images and replay the model's own log.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import {studies,loadStudy} from './extend-study.mjs'

const labMetrics = vm.runInNewContext(fs.readFileSync(new URL('./lab-analysis.js', import.meta.url), 'utf8')+'\nlabMetrics')
const original = JSON.parse(fs.readFileSync(new URL('../site/study-v2/references.json',import.meta.url)))
const tasks = {height:'World height',wrist:'Wrist order',hidden:'Occlusion'}
const variants = {base:'Original',critical_flip:'Changed',nuisance_keep:'Relit'}
const pct = n => (100*n).toFixed(1)+'%'
const ratio = (n,d) => d ? n+'/'+d : 'No eligible cases'
const table = (header,rows) => [header,header.map(()=> '---'),...rows].map(row=>'| '+row.join(' | ')+' |').join('\n')
const quote = value => {
  const escape = typeof value==='string' && /^\s*[=+@-]/.test(value)
  return '"'+(escape ? "'" : '')+String(value??'').replaceAll('"','""')+'"'
}

function exhibit(triplet,model,scenes) {
  const rows = model.rows.filter(r=>r.group===triplet.group)
  const base = scenes.find(s=>s.group===triplet.group && s.variant==='base')
  const source = original.find(s=>s.task===base.task && s.tier===base.sourceTier && s.variant==='base')
  const example = rows.find(r=>!r.correct) ?? rows.find(r=>r.variant==='base')
  const task = tasks[base.task]
  const text = base.task==='hidden' ? 'The changed image covers one marker in both views.' :
    base.task==='height' ? 'The changed image swaps the two heights.' :
    'The changed view reverses the left-to-right order in the wrist camera.'
  return [
    '### '+task+' · tier '+base.tier,
    'The gap narrowed from '+source.marginMm+' mm to '+base.marginMm+
      ' mm, leaving '+Number((base.marginMm-25).toFixed(3))+' mm beyond the tie boundary. '+text+
      ' Relighting reduces the original light level to '+base.settings.relight+'%.',
    base.question,
    '!['+task+' · '+variants[example.variant]+' · room and wrist cameras]('+example.image+')',
    'Pictured above is the '+variants[example.variant].toLowerCase()+' image. Each row links to its own camera pair.',
    table(['Image','Reference','Model answer','Confidence','Result'],rows.map(r=>[
      '['+variants[r.variant]+']('+r.image+')',r.answer,r.reply??'—',r.confidence==null?'—':r.confidence+'%',
      r.correct?'Correct':'**'+r.status+'**'
    ]))
  ].join('\n\n')
}

function report(study) {
  const {name,file,model} = study
  const {scenes,records,run,referenceCounts} = loadStudy(study)
  assert.equal(records.length,scenes.length,'Incomplete responses for '+model)
  const {models:[m]} = labMetrics(scenes,[run])
  assert.equal(m.excludedGroups,0)
  const times = records.map(r=>new Date(r.at).toISOString()).sort()
  const apiWindow = {firstUTC:times[0],lastUTC:times.at(-1),responses:times.length}
  const csv = ['model,protocol,served,id,image,group,task,source_tier,tier,variant,question,signed_mm,reference,reply,confidence,status,correct,shift,latency_ms,at,raw,sha256']
  for (const [i,r] of m.rows.entries()) {
    const {at,served,shift} = records.find(rec=>rec.id===r.id)
    const {proof,sha256,sourceTier} = scenes[i]
    Object.assign(r,{at,served,shift,sourceTier,sha256,image:'public/'+r.id+'.png'})
    csv.push([model,'api',served,r.id,r.image,r.group,r.task,sourceTier,r.tier,r.variant,r.question,
      proof.signedMm,r.answer,r.reply,r.confidence,r.status,r.correct,shift,r.latency_ms,at,r.raw,sha256].map(quote).join(','))
  }
  const c = m.consistency
  const miss = m.rows.filter(r=>r.status==='wrong').sort((a,b)=>b.confidence-a.confidence)[0]
  const diagnosis = miss ? 'On the ['+tasks[miss.task].toLowerCase()+' '+variants[miss.variant].toLowerCase()+
    ' image]('+miss.image+'), '+m.label+' answered '+miss.reply+' with '+miss.confidence+
    '% confidence. The reference was '+miss.answer+'.' : 'Every valid answer agreed with the reference.'
  const readme = [
    '# '+name,
    '**'+m.label+' got '+ratio(m.hits,m.n)+' images right ('+pct(m.accuracy)+') and solved '+
      ratio(c.complete,c.n)+' full triplets.** '+diagnosis,
    '## Which successes carried over?',
    'In the [original camera study](../../study-v2/README.md), this model answered all three questions correctly on '+c.n+
      ' of 6 triplets. Only those triplets qualified. Each follow-up narrows the gap between the markers and reduces the lighting. A full success requires three correct answers on the new images.',
    table(['Task','Original','Changed','Relit','All images','Full triplets'],m.tasks.map(t=>[
      tasks[t.task],...t.variants.map(v=>ratio(v.hits,v.n)),ratio(t.hits,t.n),ratio(t.consistency.complete,t.consistency.n)
    ])),
    'Among triplets with a correct original, the model correctly revised its answer on '+ratio(c.revise,c.eligible)+
      ' changed images and preserved it on '+ratio(c.preserve,c.eligible)+' relit images. It abstained on '+
      ratio(m.visible.falseRefusals,m.visible.n)+' visible comparisons and correctly abstained on '+
      ratio(m.blocked.hits,m.blocked.n)+' hidden comparisons.',
    '## How to interpret this result',
    'Selecting prior successes deliberately biases this sample. The three follow-ups cover different task mixes and reuse the same images where selections overlap. Across all three, 27 requests used 12 distinct camera composites. The images within each triplet are related. These scores describe this sample only and cannot establish a model ranking or separate the effects of lighting and distance.',
    'The rule treats a difference of at most 25 mm as a tie. No tie qualified for this follow-up, so tie detection remains untested.',
    '## Image review',
    ...m.triplets.map(t=>exhibit(t,m,scenes)),
    '## Audit and replay',
    'The runner requested `'+model+'` once per image, from '+apiWindow.firstUTC+' to '+apiWindow.lastUTC+
      '. Each call used one room-and-wrist composite and a question with fixed option order. A and B identify markers, C means SAME_WITHIN_25_MM and D means CANNOT_DETERMINE. Invalid replies score zero. This run had '+m.invalid+' invalid replies.',
    'Run `node release/extend-report.mjs` from the repository root to reproduce the scores offline. It checks the [questions](public/manifest.json) against the [reference key](references.json), verifies PNG hashes and checks every label against geometry and calibrated color masks. The image check uses the recorded camera calibration.',
    '[Raw replies](responses.jsonl) · [Answer audit](answers.csv) · [Detailed metrics](metrics.json)'
  ].join('\n\n')+'\n'
  const metrics = {schema:'camera-follow-up-v1',name,apiWindow,referenceCounts,models:[m],comparisons:[]}
  fs.writeFileSync(file('answers.csv'),csv.join('\r\n')+'\r\n')
  fs.writeFileSync(file('metrics.json'),JSON.stringify(metrics,null,2)+'\n')
  fs.writeFileSync(file('README.md'),readme)
  console.log(name,ratio(m.hits,m.n),'images,',ratio(c.complete,c.n),'triplets')
}

for (const study of studies()) report(study)
