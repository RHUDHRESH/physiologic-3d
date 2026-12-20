async function getRecorded(){
 const get=async name=>{
  const r=await fetch('study-v2/'+name)
  if(!r.ok)throw Error('Study unavailable. Please retry.')
  return name.endsWith('jsonl')?(await r.text()).trim().split(/\r?\n/).map(x=>JSON.parse(x)):r.json()
 }
 const [scenes,rows,direct,pixels]=await Promise.all(['references.json','responses.jsonl','direct.json','pixel-audit.json'].map(get))
 const report=modules['camera-check'].checkBatch(scenes)
 if(!report.ok)throw Error(report.errors[0])
 for(const s of scenes)s.camera='study-v2/public/'+s.id+'.png'
 for(const r of direct)rows.push({id:r.id,model:'gpt-6.3-astra',direct:true,raw:JSON.stringify(r)})
 return {scenes,rows,pixels,runs:camera.replay(scenes,rows)}
}
function dataAudit(data){
 const {scenes,pixels}=data
 const {checkBatch,faultTest}=modules['camera-check']
 const report=checkBatch(scenes),faults=faultTest(scenes)
 const checks={...report,faults,pixels,records:scenes.map(({id,group,settings,proof})=>({id,group,settings,proof}))}
 const first=scenes[0].proof
 box(`<div class="cb-chip">Camera data audit · ${safe(first.engine)}</div><h2>${report.checks.filter(x=>!x.errors.length).length}/${scenes.length} scene checks passed</h2>
 <p>The answer key comes from the configured geometry. A separate calculation reconstructs the expected answer and compares it with the simulation, camera projection and visibility masks. Model replies play no part in setting the key.</p>
 <div class="cb-panel"><b>Physics · ${first.steps} integration steps per simulation</b><p>${first.support?'Each marker must stay within 1 mm of the top center of its own pillar across '+first.samples+' sampled frames over '+first.durationSec+' seconds.':'The recorded run stored the final contact count. Use Replay for a fresh per-marker support check.'} Lighting changes reuse the original poses.</p>
 <b>Visibility</b><p>At least 40 mask pixels for each visible marker in each selected view. A covered ball must contribute zero pixels in all views.</p>
 ${pixels?`<b>Separate PNG audit · ${pixels.matched}/${pixels.total} answers recovered</b><p>Color centroids from the saved images agreed with the reference labels. This check shares the camera calibration. <a href="/study-v2/pixel-audit.json">Pixel measurements</a></p>`:'<p>The mask and projection checks use renderer data. The separate PNG study covers only the recorded benchmark.</p>'}</div>
 <b>Answer balance</b><p>A · ${report.counts.A} &nbsp; B · ${report.counts.B} &nbsp; ${scenes.some(s=>s.settings.objectCount===3)?'C · '+report.counts.C+' &nbsp;':''} Tie · ${report.counts.SAME_WITHIN_25_MM} &nbsp; Cannot determine · ${report.counts.CANNOT_DETERMINE}</p>
 <p>${report.near} comparisons within 5 mm of the tie boundary. ${report.duplicates} repeated configurations. Repeats are useful for consistency checks, but add no new visual conditions.</p>
 <details><summary>${faults.filter(f=>f.detected).length}/${faults.length} planted faults detected in a copy of the first set</summary>${faults.map(f=>`<p>${safe(f.name)} · ${f.detected?'caught':'missed'}</p>`).join('')}</details>
 <div class="cb-inline"><button id="cbReplay" class="cb-go">Replay in MuJoCo</button><button id="cbDownload">Download audit</button></div><p id="cbTrace" role="status"></p>
 <details><summary>Inspect by scene</summary><div class="cb-inline">${report.checks.map((r,i)=>`<button data-audit="${i}">${i+1} · ${r.answer}${r.near?' · near tie':''}${r.duplicate?' · repeat':''}</button>`).join('')}</div></details>`)
 inner.querySelectorAll('[data-audit]').forEach(b=>b.onclick=()=>inspect(data,scenes[+b.dataset.audit].id))
 cb('Download').onclick=()=>{
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(checks,null,2)],{type:'application/json'}))
  a.download='camera-audit.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
 }
 const trace=cb('Trace'),button=cb('Replay')
 button.onclick=async()=>{
  button.disabled=true
  const replay=[]
  try{
   for(let i=0;i<scenes.length&&trace.isConnected;i+=3){
    trace.textContent='Replaying set '+(1+i/3)+' of '+scenes.length/3
    await new Promise(r=>setTimeout(r,10))
    const fresh=await engine.sceneSet(scenes[i].settings,0)
    for(let j=0;j<3;j++){
     const old=scenes[i+j],item=fresh[j]
     const again=camera.capture(engine,item,old.group,old.id)
     const exact=old.camera.startsWith('data:')?old.camera===again.camera:null
     replay.push({id:old.id,labelMatch:item.answer===old.answer,marginMatch:Math.abs(item.marginMm-old.marginMm)<=.001,identicalPNG:exact,support:item.proof.support})
    }
   }
   checks.replay=replay
   trace.textContent=replay.filter(x=>x.labelMatch&&x.marginMatch).length+'/'+scenes.length+' labels and margins reproduced. '+(pixels?'Recorded images have a separate pixel audit.':replay.filter(x=>x.identicalPNG).length+' byte-identical PNGs.')+' Download the audit for each measurement.'
  }catch(e){trace.textContent=e.message}
  finally{button.disabled=false}
 }
}
function inspect(data,id,focus){
 const s=data.scenes.find(a=>a.id===id)
 const replies=data.runs.slice().sort((a,b)=>Number(b.id===focus)-Number(a.id===focus))
 box(`<div class="cb-chip">Set ${s.group} · ${variantNames[s.variant]}</div><h2>${taskNames[s.task]}</h2>
 <img src="${s.camera}" alt="Camera images for the selected trial"><p>${safe(s.question)}</p>
 <div class="cb-panel"><b>Verified answer · ${s.answer}</b><p>${s.proof.hidden?'Marker '+s.proof.hidden+' is hidden. A guess counts as a miss.':'Measured difference '+s.marginMm.toFixed(3)+' mm. Differences up to and including 25 mm count as a tie.'}</p>
 <p>${['room','wrist','extra'].filter(k=>s.proof[k]).map(k=>`${k} · A ${s.proof[k].A} px / B ${s.proof[k].B} px${s.settings.objectCount===3?` / C ${s.proof[k].C} px`:``}`).join(' &nbsp; ')}</p>
 <details><summary>Geometry and visibility checks</summary><pre>${safe(JSON.stringify({settings:s.settings,room:s.room,wrist:s.wrist,extra:s.extra,proof:s.proof,pixelAudit:data.pixels?.scenes.find(x=>x.id===id)},null,2))}</pre></details></div>
 ${replies.map(r=>{const a=r.answers[id];return `<div class="cb-line"><b>${safe(r.label)}</b> · ${safe(a?.reply||(a?'Invalid':'Missing'))} · ${a?.reply===s.answer?'Correct':'Miss'} ${a?.confidence!=null?' · '+a.confidence+'% confidence':''}
 ${a?`<details ${r.id===focus?'open':''}><summary>Raw reply ${a.latency_ms?' · '+a.latency_ms+' ms':''}</summary><pre>${safe(a.raw)}</pre></details>`:''}</div>`}).join('')}
 <div class="cb-row"><a download="${s.id}.png" href="${s.camera}">Save image</a><button id="cbFork" class="cb-go">Edit this setup</button></div>`)
 cb('Fork').onclick=()=>{explicit=true;settings={...engine.sceneDefaults(s.task,s.tier),...structuredClone(s.settings)};count=1;closeBox();go('design')}
}
function saveBatch(privateData){
 const scenes=batch.scenes.slice().sort((a,b)=>a.id.localeCompare(b.id))
 const files=scenes.map(s=>({name:s.id+'.png',data:Uint8Array.from(atob(s.camera.split(',')[1]),c=>c.charCodeAt(0))}))
 files.push({name:'manifest.json',data:JSON.stringify(scenes.map(({id,question,choices})=>({id,question,choices})),null,2)})
 if(privateData){
  files.push({name:'references.json',data:JSON.stringify(batch.scenes.map(({camera,...s})=>s),null,2)},{name:'responses.jsonl',data:batch.rows.map(r=>JSON.stringify(r)).join('\n')})
 }
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([modules.zip.zipStore(files)],{type:'application/zip'}))
 link.download=(privateData?'verified':'blind')+'-'+(batch.name||'camera').replace(/[^A-Za-z0-9_-]+/g,'-')+'.zip';link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),8000)
}
function addTestButton(){
 const button=document.createElement('button')
 button.id='cbAddTest'
 button.type='button'
 button.textContent='Add test'
 button.title='Start a separate test using this scene setup'
 button.onclick=()=>addCameraTest(batch)
 cb('Audit').before(button)
}
function showBatch(){
 const {scenes,runs}=batch,n=scenes.length
 content.innerHTML=ui(`<div class="cb-row"><div><div class="cb-chip">Verified in MuJoCo · ${scenes[0].settings.views} camera views</div><h1>${safe(batch.name)} · ${n} scenes</h1></div>
 <div class="cb-inline"><button id="cbAudit">Check data</button><button id="cbBlind">Blind ZIP</button><button id="cbProof">Evidence ZIP</button>${runs.length?'<a class="cb-link" href="#results">Analysis</a>':''}<button id="cbEval" class="cb-go">Evaluate</button></div></div>
 <p>Each row is a matched triplet. Select an image to check the question, answer and geometry. Your batches stay in this tab. Export before leaving.</p>
 ${batch.extension?'<p>Harder versions of fully correct sets. This batch has its own answers and report.</p>':batch.retest?'<p>Selected for earlier errors. Test repeatability using the same images.</p>':objective(scenes[0].settings)}${batch.models?.length?'<p>Selected models · '+batch.models.map(id=>safe(camera.models[id])).join(' · ')+'</p>':''}<div id="cbSets"></div><div class="cb-row"><button id="cbPrev">Previous</button><b id="cbPage"></b><button id="cbNext">Next</button></div>`)
 batchPicker(cb('Eval').parentElement)
 addTestButton()
 cb('Blind').onclick=()=>saveBatch(false);cb('Proof').onclick=()=>saveBatch(true)
 cb('Eval').onclick=chooseModels
 cb('Audit').onclick=()=>dataAudit(batch)
 let first=0
 function draw(){
  cb('Sets').innerHTML=scenes.slice(first,first+12).map((s,i)=>`${i%3?'':`<div class="cb-grid">`}<button data-scene="${s.id}"><img alt="${variantNames[s.variant]}" src="${s.camera}">${s.group} · ${variantNames[s.variant]}<br><small>Tier ${s.tier} · ${Math.round(s.room.light*100)}% light</small></button>${i%3===2?'</div>':''}`).join('')
  cb('Page').textContent='Sets '+(first/3+1)+'–'+Math.min(n,first+12)/3+' of '+n/3
  cb('Prev').disabled=!first;cb('Next').disabled=first+12>=n
 }
 cb('Prev').onclick=()=>{first-=12;draw()};cb('Next').onclick=()=>{first+=12;draw()}
 cb('Sets').onclick=e=>{const id=e.target.closest('button')?.dataset.scene;if(id)inspect(batch,id)}
 draw()
}
async function chooseModels(){
 box('<h2>Choose models</h2><p id="cbChecking">Checking provider availability…</p>')
 const node=cb('Checking')
 try{
  const status=await (await fetch('/api/eval-claude')).json()
  const available=status.models.filter(m=>Object.hasOwn(camera.models,m)&&(m.startsWith('claude')?status.live_claude_ready:status.live_gemini_ready))
  if(!node.isConnected)return
  if(!available.length)throw Error()
  box(`<div class="cb-chip">Camera inference · single answer order</div><h2>Choose models</h2><p>Each selected model receives the same images, question and choices. Verified answers stay out of the model prompt. Completed calls are reused for this batch.</p>
  <div class="cb-panel">${available.map(m=>`<label style="display:block;padding:7px"><input type="checkbox" name="cbModel" value="${m}" ${(batch.models||[batch.model]).includes(m)?'checked':''}> ${camera.models[m]} · ${batch.rows.filter(r=>r.model===m).length}/${batch.scenes.length} returned</label>`).join('')}</div>
  <p id="cbCost"></p><p>Provider charges and service limits apply. Jobs run in groups of up to 60 calls. Resume any remaining calls from Evaluate.</p><button class="cb-go" id="cbRun">Run selected models</button>`)
  const boxes=Array.from(inner.querySelectorAll('[name="cbModel"]'))
  let jobs
  function update(){
   const chosen=boxes.filter(b=>b.checked).map(b=>b.value)
   jobs=batch.scenes.flatMap(s=>chosen.filter(m=>!batch.rows.some(r=>r.model===m&&s.id===r.id)).map(m=>({s,m})))
   cb('Cost').textContent=chosen.length+' models × '+batch.scenes.length+' scenes · '+jobs.length+' new calls · '+Math.min(jobs.length,60)+' in this run'
   cb('Run').disabled=!jobs.length
  }
  boxes.forEach(b=>b.onchange=update);update()
  cb('Run').onclick=()=>{batch.models=boxes.filter(b=>b.checked).map(b=>b.value);runBatch(jobs.slice(0,60))}
 }catch{if(node.isConnected)node.textContent='Live evaluation unavailable. Download a blind ZIP or try again later.'}
}
async function runBatch(jobs){
 const total=jobs.length
 start('Testing camera images',total)
 let error='',done=0
 async function worker(){
  while(!stop&&jobs.length&&!error){
   const {s,m}=jobs.shift()
   try{batch.rows.push(await camera.evaluate(s,m));cb('Progress').value=++done;cb('Done').textContent=done+' / '+total+' replies · '+camera.models[m]}
   catch(e){error=e.message}
  }
 }
 await Promise.all([worker(),worker()])
 finish();batch.runs=camera.replay(batch.scenes,batch.rows)
 if(batch.runs.length)go('results')
 if(error||stop)toast((error||'Stopped')+' · Returned replies saved. Resume from Evaluate.')
}
function measures(m){
 const c=m.consistency,d={correct:m.hits,total:m.n,revise:[c.revise,c.eligible],preserve:[c.preserve,c.eligible],complete:[c.complete,c.n],abstain:[m.blocked.hits,m.blocked.n],guesses:m.blocked.guesses,invalid:m.invalid,missing:m.missing,auc:m.confidence.auc}
 for(const t of Object.keys(taskNames)){const a=m.tasks.find(x=>x.task===t);d[t]=[a?.hits||0,a?.n||0]}
 return d
}
async function requestInsight(button,m){
 const output=button.nextElementSibling
 button.disabled=true
 output.textContent='Haiku is reviewing the aggregate scores…'
 try{
  const response=await fetch('/api/camera-insight',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify(measures(m)),signal:AbortSignal.timeout(25000)})
  const body=await response.json()
  if(!response.ok)throw Error(body.error||'Feedback is unavailable.')
  const fields=[['strength','Strength'],['weakness','Weakness or limitation'],['next','Next experiment']]
  if(!fields.every(([key])=>typeof body[key]==='string'&&body[key].trim()))throw Error('Incomplete feedback.')
  output.innerHTML=fields.map(([key,label])=>'<p><b>'+label+'</b> · '+safe(body[key])+'</p>').join('')
  button.textContent='Haiku 5.5 feedback received'
 }catch(e){
  button.disabled=false
  output.textContent=e.name==='TimeoutError'?'The review timed out. Please retry.':e instanceof SyntaxError?'Feedback is unavailable. Please retry.':e.message
 }
}
function analysis(data,isRecord){
 const results=labMetrics(data.scenes,data.runs).models
 topbar.innerHTML=ui(`<div class="cb-row"><div><div class="cb-chip">${data.extension?'Separate follow-up':isRecord?'Recorded · original three tasks':data.retest?'Retest · selected for prior errors':'Current batch'}</div><h1>${safe(data.name||'Camera benchmark')}</h1></div>
 <div class="cb-inline">${isRecord?'<a href="/study-v2/answers.csv">Answers CSV</a><a href="https://github.com/RHUDHRESH/physiologic-3d/tree/main/site/study-v2">Study report</a>':'<a class="cb-link" href="#batch">Evaluate more models</a>'}<button id="cbAudit">Check data</button><button id="cbReview">AI review</button></div></div>
 <p>${data.extension?'Only fully correct sets qualified for a harder version. Results apply to this selected batch. Each follow-up has a different mix of scenes.':isRecord?'Six matched triplets · Three API models received one image per request. Astra received all 18 images in a separate direct session with explicit tie instructions. Compare protocols separately.':'Scores include missing answers as misses. Reopen Evaluate to finish partial runs.'}</p>
 ${isRecord||data.retest||data.extension?'':objective(data.scenes[0].settings,results)}
 <details class="cb-panel"><summary>Strengths, misses and what to test next</summary>
 <p>Each Haiku 5.5 review uses one provider call. Only aggregate scores are shared.</p>${results.map((m,i)=>{
 const slices=m.tasks.flatMap(t=>t.variants.filter(v=>v.n).map(v=>({...v,name:taskNames[t.task]+' / '+variantNames[v.variant]}))).sort((a,b)=>a.accuracy-b.accuracy)
 const weak=slices[0],best=slices.at(-1),miss=m.rows.find(r=>r.status==='wrong')
 const tip=m.blocked.guesses?'Check visibility before selecting a marker.':m.visible.falseRefusals?'Require a visibility check in each view before abstaining.':miss?.task==='wrist'?'Estimate the horizontal gap in millimeters before applying the tie rule.':'Measure both pillars separately using grid squares, then apply the tie rule.'
 return `<div class="cb-line"><b>${safe(m.label)}</b><p>Best slice · ${best.name} ${best.hits}/${best.n}. Lowest slice · ${weak.name} ${weak.hits}/${weak.n}.</p><p>Proposed next test · ${m.missing?'Finish the missing trials before drawing conclusions.':!miss?'Increase difficulty and repeat on unseen seeds.':tip}</p>
 <button type="button" data-insight="${i}" aria-label="Ask Haiku 5.5 about ${safe(m.label)}">Ask Haiku 5.5</button><div role="status"></div>
 ${miss?`<button data-miss="${i}">Open a missed scene</button>`:''}</div>`
 }).join('')}</details>`)
 topbar.querySelectorAll('[data-miss]').forEach(b=>b.onclick=()=>{const m=results[+b.dataset.miss];inspect(data,m.rows.find(r=>r.status==='wrong').id,m.id)})
 topbar.querySelectorAll('[data-insight]').forEach(b=>b.onclick=()=>requestInsight(b,results[+b.dataset.insight]))
 cb('Audit').onclick=()=>dataAudit(data)
 if(!isRecord)addTestButton()
 for(const b of topbar.querySelectorAll('[data-miss]')){
  const m=results[+b.dataset.miss]
  const missed=new Set(m.rows.filter(r=>r.status==='wrong').map(r=>r.group))
  const retry=document.createElement('button')
  retry.textContent='Retest '+missed.size+' missed sets'
  retry.onclick=()=>{
   const subset=data.scenes.filter(s=>missed.has(s.group))
   box(`<h2>Retest the missed sets</h2><p>${missed.size} complete triplets · ${subset.length} scenes. Repeat the same images to check consistency. These examples were selected for previous errors. Treat them separately from a fresh benchmark.</p><p>${batch?'Export your current batch first if you want to keep it. This replaces it.':''} Choose the model under Evaluate. Direct Astra runs require a separate session.</p><button class="cb-go" id="cbRetry">Prepare retest</button>`)
   const action=cb('Retry')
   action.onclick=async()=>{
    action.disabled=true
    try{
     const scenes=[]
     for(const s of subset){
      let url=s.camera
      if(!url.startsWith('data:')){
       const res=await fetch(url)
       if(!res.ok)throw Error('Unable to load one of the recorded images')
       const blob=await res.blob()
       url=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob)})
      }
      if(!action.isConnected)return
      scenes.push({...s,settings:{...engine.sceneDefaults(s.task,s.tier),...s.settings},id:crypto.randomUUID(),camera:url})
     }
     closeBox();openBatch({scenes,runs:[],rows:[],model:m.id,retest:true})
    }catch(e){action.textContent=e.message}
   }
  }
  b.after(' ',retry)
 }
 cb('Review').onclick=()=>{
  box(`<div class="cb-chip">Experimental · Haiku 5.5</div><h2>Review a model’s results</h2><p>Nine independent reviewers receive only aggregate scores. Their suggestions are hypotheses. This uses nine additional provider calls.</p><div class="cb-inline"><select id="cbSubject" aria-label="Model">${results.map((m,i)=>`<option value="${i}">${safe(m.label)}</option>`).join('')}</select><button class="cb-go" id="cbAsk">Request 9 reviews</button></div><div id="cbAdvice"></div>`)
  const reply=cb('Advice'),ask=cb('Ask')
  ask.onclick=async()=>{
   ask.disabled=true;cb('Subject').disabled=true;reply.textContent='Reviewing results…'
   try{
    const r=await fetch('/api/camera-review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(measures(results[+cb('Subject').value]))})
    const body=await r.json()
    if(!r.ok)throw Error(body.error)
    reply.innerHTML=body.reviews.map(t=>`<div class="cb-line"><b>${safe(t.role)}</b> · ${safe(t.finding)}<p>${safe(t.text||t.error)}</p></div>`).join('')
   }catch(e){reply.textContent=e.message}
  }
 }
 benchmarkTools(data,isRecord)
 mountAnalysis(content,data.scenes,data.runs,(id,run)=>inspect(data,id,run),data.name||'Original camera benchmark')
}
