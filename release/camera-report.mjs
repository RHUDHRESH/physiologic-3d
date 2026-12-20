// Offline replay of the fixed camera study. Run with node release/camera-report.mjs.
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import {replay} from './camera-core.mjs'

const file = path => new URL('../site/study-v2/' + path, import.meta.url)
const read = path => fs.readFileSync(file(path), 'utf8').replace(/^\uFEFF/, '')
const scenes = JSON.parse(read('references.json'))
const manifest = JSON.parse(read('public/manifest.json'))
const records = read('responses.jsonl').split(/\r?\n/).filter(s => s.trim()).map(JSON.parse)
const timestamps = records.map(r=>new Date(r.at).toISOString()).sort()
const apiWindow = {firstUTC:timestamps[0],lastUTC:timestamps.at(-1),responses:records.length}
const primary = ['gemini-3-flash-preview', 'claude-haiku-5-5', 'claude-sonnet-4-6']
const direct = 'gpt-6.3-astra'
const tie = 'SAME_WITHIN_25_MM', hidden = 'CANNOT_DETERMINE'
const picture = id => 'public/' + id + '.png'
const tasks = {height:'World height', wrist:'Wrist order', hidden:'Occlusion'}
const variants = {base:'Original', critical_flip:'Changed', nuisance_keep:'Relit'}

// Check the stored proof against the key without re-rendering any images.
assert.equal(scenes.length, 18)
assert.equal(manifest.length, scenes.length)
for (const {id, question, choices, proof:p, answer} of scenes) {
  assert.deepEqual(manifest.find(x => x.id === id), {id, question, choices})
  assert.deepEqual(choices, ['A','B',tie,hidden])
  assert.ok(fs.statSync(file(picture(id))).size)
  for (const camera of [p.room, p.wrist]) for (const marker of ['A','B']) {
    assert.ok(p.hidden === marker ? camera[marker] === 0 : camera[marker] > 0, id)
  }
  assert.ok(Math.abs(p.signedMm - p.projectedMm) < 0.001, id)
  assert.equal(answer, p.hidden ? hidden : Math.abs(p.projectedMm) <= 25 ? tie : p.projectedMm > 0 ? 'A' : 'B', id)
}
for (const record of records) {
  assert.ok(primary.includes(record.model) && !record.direct && record.shift === 0)
  assert.equal(record.served, record.model)
}
if (fs.existsSync(file('direct.json'))) {
  for (const obj of JSON.parse(read('direct.json'))) {
    records.push({id:obj.id, model:direct, direct:true, raw:JSON.stringify(obj)})
  }
}
const runs = replay(scenes, records)
const {labMetrics,tripletSummaryCsv} = vm.runInNewContext(fs.readFileSync(new URL('./lab-analysis.js', import.meta.url), 'utf8') + '\n({labMetrics,tripletSummaryCsv})')
const apiRuns = primary.map(id => runs.find(r => r.id === id))
assert.ok(apiRuns.every(Boolean), 'Expected all three API models')
const {models, comparisons} = labMetrics(scenes, apiRuns)
const extra = labMetrics(scenes, runs.filter(r => r.id === direct)).models
const all = [...models, ...extra]
const count = (rows, test) => rows.filter(test).length
const fraction = (a,b) => b ? a + '/' + b : '—'
const pct = x => x == null ? '—' : (100*x).toFixed(1) + '%'
const pp = x => x == null ? '—' : (x > 0 ? '+' : '') + (100*x).toFixed(1) + ' pp'
const score = x => fraction(x.hits,x.n)
const cell = x => ['⬜','🟨','🟩'][x.hits === x.n ? 2 : x.hits ? 1 : 0] + ' ' + score(x)
const table = (header, body) => [header,header.map(()=>'---'),...body].map(r=>'| '+r.join(' | ')+' |').join('\n')
const csv = ['model,protocol,served,id,image,group,task,tier,variant,question,signed_mm,reference,reply,confidence,status,correct,shift,latency_ms,at,raw']
function quote(value) {
  const str = String(value ?? '')
  return '"' + (typeof value === 'string' && /^\s*[=+@-]/.test(str) ? "'" : '') + str.replaceAll('"','""') + '"'
}
for (const m of all) {
  m.protocol = m.id === direct ? 'direct' : 'api'
  const times = []
  for (const [i,r] of m.rows.entries()) {
    const rec = records.find(x => x.model === m.id && x.id === r.id)
    r.image = picture(r.id)
    r.at = rec?.at ?? null
    r.served = rec?.served ?? null
    r.shift = rec?.shift ?? null
    r.latency_ms = rec?.latency_ms ?? null
    if (Number.isFinite(r.latency_ms)) times.push(r.latency_ms)
    csv.push([m.id,m.protocol,rec?.served,r.id,r.image,r.group,r.task,r.tier,r.variant,r.question,
      scenes[i].proof.signedMm,r.answer,r.reply,r.confidence,r.status,r.correct,rec?.shift,
      r.latency_ms,rec?.at,r.raw].map(quote).join(','))
  }
  times.sort((a,b) => a-b)
  const mid = Math.floor(times.length/2)
  m.latency_ms = {n:times.length, median:times.length ? (times[mid]+times[Math.floor((times.length-1)/2)])/2 : null,
    p95:times[Math.ceil(.95*times.length)-1] ?? null}
  m.fenced = count(m.rows,r => r.raw.trim().startsWith('\x60\x60\x60'))
  m.confidentErrors = count(m.rows,r => r.status === 'wrong' && r.confidence >= 80)
  assert.equal(m.consistency.n, 6)
}
const ties = scenes.filter(s=>s.answer === tie)
const apiRows = models.flatMap(m=>m.rows)
const best = models.reduce((a,b)=>a.hits >= b.hits ? a : b)
const referenceCounts = Object.fromEntries(scenes[0].choices.map(label=>[label,count(scenes,s=>s.answer===label)]))
const examples = [
  ['wrist',5,'The blue and yellow centers differ by just 13.31 pixels horizontally in the wrist panel. At 795.02 pixels per metre, the separation is 16.748 mm. Yellow is slightly farther right, but the 25 mm tolerance makes this a tie. The changed view puts B 320 mm to the right.'],
  ['height',5,'In the original, yellow appears higher in the room view and lower in the wrist view. The question asks about world height. B is 29 mm higher, only 4 mm beyond the tie boundary. Relighting keeps that answer.'],
  ['hidden',5,'Both markers are visible in the original. Green B is 29 mm higher. The changed scene hides red A in both cameras, so a height comparison is no longer supported.'],
  ['wrist',2,'Teal B lies 222.291 mm to the right of orange A in the wrist frame. Sonnet chose A for all three images. That answer was correct only on the changed view.'],
  ['hidden',2,'The red and green markers are visible in both original panels. Red A stands 105 mm higher. Only the changed scene hides green B.']
].filter(([task,tier])=>all.some(m=>m.rows.some(r=>r.task===task && r.tier===tier && r.status==='wrong')))
function exhibit([task,tier,description]) {
  const group = Object.keys(variants).map(v=>scenes.find(s=>s.task===task && s.tier===tier && s.variant===v))
  const answers = all.map(m=>[m.label,...group.map(s=>{
    const r=m.rows.find(r=>r.id===s.id)
    if (!r.reply) return r.status
    const value = r.reply+' ('+r.confidence+'%)'
    return r.correct ? value : '**'+value+'**'
  })])
  return [
    '### '+tasks[task]+' · tier '+tier,
    '!['+tasks[task]+' original, room camera on left and wrist camera on right]('+picture(group[0].id)+')',
    description,
    table(['Run',...group.map(s=>'['+variants[s.variant]+']('+picture(s.id)+')')],[['Reference',...group.map(s=>s.answer)],...answers])
  ].join('\n\n')
}

function diagnosis(m) {
  const strengths = m.tasks.filter(t=>t.accuracy===Math.max(...m.tasks.map(x=>x.accuracy)))
  const weak = m.tasks.filter(t=>t.accuracy===Math.min(...m.tasks.map(x=>x.accuracy)))
  const list = ts => ts.map(t=>tasks[t.task]+' ('+score(t)+')').join(', ')
  const detail = strengths.length === m.tasks.length ? 'Task scores were level across '+list(strengths)+'.' :
    'Highest accuracy came on '+list(strengths)+'. Lowest accuracy came on '+list(weak)+'.'
  const miss = m.rows.filter(r=>r.status==='wrong').sort((a,b)=>b.confidence-a.confidence)[0]
  const error = miss ? 'On the ['+tasks[miss.task].toLowerCase()+' '+variants[miss.variant].toLowerCase()+
    ', tier '+miss.tier+']('+miss.image+'), it gave '+miss.reply+' at '+miss.confidence+'% confidence. The reference was '+miss.answer+'.' :
    'No valid reply disagreed with the key.'
  const tests = {
    'gemini-3-flash-preview':'Ask for an explicit 25 mm tolerance check before choosing a side. Measure tie recall and errors at ≥80% confidence on new scenes just inside and outside the boundary.',
    'claude-haiku-5-5':'Ask first whether both markers are visible. Check whether this reduces false refusals on visible 29 mm gaps without increasing guesses on occluded scenes.',
    'claude-sonnet-4-6':'Label the wrist panel as the only horizontal reference and ask for a center comparison. Test mirrored views and measure both wrist accuracy and stability under relighting.',
    [direct]:'Ask for a marker visibility check in each panel before allowing an abstention. Measure both false refusals and missed occlusions. Repeat through the same single-image API protocol before comparing models.'
  }
  return ['### '+m.label,detail+' '+error,'**Untested change.** '+tests[m.id]].join('\n\n')
}

function results(batch) {
  return [
    table(['Model','Correct','Accuracy','95% Wilson','Valid','Invalid','Missing','Fenced JSON'],batch.map(m=>
      [m.label,score(m),pct(m.accuracy),m.interval.map(pct).join('–'),m.valid.n,m.invalid,m.missing,m.protocol==='direct'?'—':m.fenced])),
    '### Does the model change its answer when it should?',
    table(['Model','Original right','Revise','Preserve','Preserve − revise','All three right','All three valid'],batch.map(({label,consistency:c})=>
      [label,fraction(c.eligible,c.n),fraction(c.revise,c.eligible),fraction(c.preserve,c.eligible),pp(c.gap),fraction(c.complete,c.n),fraction(c.answered,c.n)])),
    'Revise and preserve count correct changed and relit answers only when the original was correct. The gap is their difference in percentage points. A zero gap can hide failures on the originals. The full-triplet score requires three correct answers in the same group and includes all six groups.',
    '### Accuracy heatmaps',
    '🟩 All correct · 🟨 Some correct · ⬜ None correct. Each cell shows the number right out of all scenes in that slice.',
    table(['Model','Task',...Object.values(variants),'Total'],batch.flatMap(m=>m.tasks.map(t=>[m.label,tasks[t.task],...t.variants.map(cell),cell(t)]))),
    table(['Model',...batch[0].tiers.map(t=>'Tier '+t.tier)],batch.map(m=>[m.label,...m.tiers.map(cell)])),
    '### Confidence, abstention and latency',
    table(['Model','AUROC','ECE','Confidence n','Errors ≥80%','Hidden correct','Guesses','Visible refusals','Median ms','p95 ms'],batch.map(m=>
      [m.label,m.confidence.auc?.toFixed(3)??'—',pct(m.confidence.ece),m.confidence.n,m.confidentErrors,score(m.blocked),m.blocked.guesses,
        fraction(m.visible.falseRefusals,m.visible.n),m.latency_ms.median??'—',m.latency_ms.p95??'—'])),
    ...batch.map(diagnosis)
  ].join('\n\n')
}

const report = [
  '# Camera study · When does a small difference count as a tie?',
  '## What is the core result?',
  '**'+best.label+' scored '+score(best)+' on individual scenes and '+fraction(best.consistency.complete,best.consistency.n)+
    ' on full triplets.** Across the three API runs, models chose B on '+count(apiRows,r=>r.answer===tie && r.reply==='B')+
    ' of '+ties.length*models.length+' tie trials. These trials reuse one 16.748 mm wrist comparison under two lighting conditions. All three models correctly abstained on both fully occluded scenes.',
  'The wrist example matters for a system that uses the reply to choose a side. Acting on B would turn a difference inside the specified tolerance into a directional decision. This experiment scored answers only. It did not test robot actions.',
  '## Three API runs on the same images',
  'The runner logged '+apiWindow.responses+' API replies from '+apiWindow.firstUTC+' to '+apiWindow.lastUTC+'. Each request used one room-and-wrist image, a question and the same four options in fixed order. A and B select a marker, C means SAME_WITHIN_25_MM and D means CANNOT_DETERMINE. The API also accepts the literal abstention. Each model saw each scene once.',
  results(models),
  'Gemini had the highest scene accuracy but gave every wrong answer at 95% confidence or higher. Haiku made more errors, yet its confidence separated right from wrong more often and it had the lowest median latency. Sonnet never refused a visible comparison, but it missed both original wrist questions. Selecting only correct originals excludes both of those groups from its conditional gap.',
  '### Paired outcomes',
  table(['First','Second','Shared valid','First only right','Second only right','Both right','Both wrong','Second − first'],comparisons.map(c=>
    [models[c.first].label,models[c.second].label,c.n,c.losses,c.wins,c.bothRight,c.bothWrong,pp(c.delta)])),
  'AUROC measures how often a correct reply outranks an incorrect one by confidence, with half credit for ties. It requires both outcomes. Expected calibration error (ECE) averages the absolute confidence–accuracy difference across five equal-width bins weighted by count. Both use valid numeric confidence only. Latency covers the API server’s provider call. The median averages the middle pair for an even count. The nearest-rank p95 is the maximum for 18 calls.',
  ...(extra.length ? ['## Separate direct evaluation',
    '[Direct answers](direct.json) use semantic labels and confidence. The file contains no provider timing or raw API exchange. These answers are scored against the same references and excluded from API comparisons. Missing scenes count as misses, so partial results are provisional.',results(extra),
    'The direct run has '+extra[0].confidence.misses+' wrong replies with confidence. Its AUROC is particularly sensitive to a single confidence estimate.'] : []),
  '## Pictured errors',
  'The image shows the original scene. Each column heading links to the corresponding image. Bold replies are errors. Numbers in parentheses are reported confidence.',
  ...examples.map(exhibit),
  '## How general is this result?',
  'This is one selected seed ('+scenes[0].settings.seed+'), three tasks and two tiers, with one triplet per task and tier. The reference distribution is '+Object.entries(referenceCounts).map(([k,v])=>k+' × '+v).join(', ')+'. The 18 images are correlated, so the Wilson intervals are descriptive. Each conditional gap depends on only a handful of correct originals. The data cannot establish a model ranking beyond this batch or isolate the cause of an error.',
  'A follow-up should repeat fresh seeds, balance answer positions, vary camera angle separately from lighting and compare against a text-only control. Hold out entire triplets when testing prompt changes. No intervention above has been evaluated here.',
  '## How are abstentions scored?',
  'Only CANNOT_DETERMINE on a hidden reference earns credit for abstaining. A directional answer or tie there counts as a guess. Abstaining on a visible pair counts as a false refusal. The occlusion task includes visible controls. Only two of its six images have a hidden reference.',
  '## Can the scores be reproduced?',
  'From the repository root, run `node release/camera-report.mjs` offline. It checks the [public questions](public/manifest.json) against the [reference key](references.json), verifies marker visibility from both stored pixel counts and checks that the projected and signed distances agree within 0.001 mm. It derives each label from visibility and the signed projection. This checks the recorded proof without rerunning MuJoCo.',
  'The script replays [raw API answers](responses.jsonl) by model and scene ID. It accepts a single outer JSON code fence, so a fenced reply can be semantically valid even when it fails a strict JSON-only contract. Invalid and missing replies earn zero credit. Duplicate responses and unknown IDs stop the replay.',
  'Each API line records the requested model, served model, scene ID, option shift (zero), raw reply, latency in milliseconds and the runner’s UTC receipt time (at). Each optional direct entry contains id, final_answer and confidence_0_to_100. For these entries the audit stores the serialized object in raw and leaves provider metadata empty. Match scenes by id and triplets by task and group. The signed distance is A minus B in millimetres on the requested axis.',
  'Inspect [one row per model and scene](answers.csv) for the image, question, key, decoded answer, raw reply, confidence, decision and timing. [Full metrics](metrics.json) include triplets, confidence bins, ROC points and paired counts. Pair indices refer to the API models in table order, starting at zero. The report and audit files reveal the answers.'
].join('\n\n')+'\n'
fs.writeFileSync(file('README.md'),report)
fs.writeFileSync(file('metrics.json'),JSON.stringify({schema:'camera-study-v2',apiWindow,referenceCounts,models:all,comparisons},null,2)+'\n')
fs.writeFileSync(file('answers.csv'),csv.join('\r\n')+'\r\n')
fs.writeFileSync(new URL('./camera-proof/flip-consistency.csv',import.meta.url),tripletSummaryCsv(all)+'\r\n')
console.log(all.map(m=>[m.label,score(m),m.consistency.complete+' triplets']),csv.length-1,'audit rows')
