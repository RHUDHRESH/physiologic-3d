// Follow-ups are separate datasets. The caption is their only link to an earlier run.
const cbStudies={benchmark:'Original camera study',haiku:'Haiku 5.5 · Harder',sonnet:'Sonnet 4.6 · Harder',gemini:'Gemini 3 Flash · Harder'}
const cbSessions=new Map()
function keepBatch(data){
 if(!data)return
 if(!data.name)data.name=(data.retest?'Retest':taskNames[data.scenes[0].task])+' · '+(cbSessions.size+1)
 if(!data.session)data.session=crypto.randomUUID()
 cbSessions.set(data.session,data)
}
function openBatch(data){
 keepBatch(batch);keepBatch(data)
 batch=data;cb('Batch').textContent='Batch ('+batch.scenes.length+')'
 go('batch')
}
function batchPicker(host){
 if(cbSessions.size<2)return
 const picker=document.createElement('select')
 picker.setAttribute('aria-label','Switch batch or report')
 for(const [key,b] of cbSessions)picker.add(new Option(b.name+' · '+b.runs.length+' runs',key,false,b===batch))
 picker.onchange=()=>{
  batch=cbSessions.get(picker.value)
  cb('Batch').textContent='Batch ('+batch.scenes.length+')'
  go(batch.runs.length?'results':'batch')
 }
 host.prepend(picker)
}
async function readExtension(slug){
 const base='extensions/'+slug+'/'
 const files=await Promise.all(['references.json','responses.jsonl'].map(k=>fetch(base+k)))
 if(files.some(r=>!r.ok))throw Error('The separate study files could not be loaded.')
 const scenes=await files[0].json(),rows=(await files[1].text()).trim().split(/\r?\n/).map(x=>JSON.parse(x))
 const report=modules['camera-check'].checkBatch(scenes)
 if(!report.ok)throw Error(report.errors[0])
 for(const s of scenes)s.camera=base+'public/'+s.id+'.png'
 return {name:cbStudies[slug],slug,extension:true,scenes,rows,runs:camera.replay(scenes,rows)}
}
function chooseExtension(data){
 const options=data.runs.map(r=>modules['camera-harder'].harderPlans(data.scenes,r))
 box(`<div class="cb-chip">Extend evaluation</div><h2>Where did the model succeed?</h2>
 <p>A set qualifies only if the original, physical change and relighting were all correct. New sets move comparisons closer to the 25 mm boundary or reduce the light. These changes test a hypothesis about difficulty.</p>
 <label>Base run <select id="cbSource">${data.runs.map((r,i)=>`<option value="${i}">${safe(r.label)} · ${options[i].length} complete</option>`).join('')}</select></label>
 <div id="cbChallenge"></div>`)
 const select=cb('Source')
 select.onchange=()=>{
  const run=data.runs[+select.value],plans=options[+select.value],initial=data.name||cbStudies.benchmark
  if(!plans.length){cb('Challenge').innerHTML='<p class="cb-panel">No complete sets yet. Finish unanswered scenes or inspect the misses.</p>';return}
  const summary=plans.map(p=>p.task)
  cb('Challenge').innerHTML=`<div class="cb-panel"><label>New benchmark name<input style="display:block;width:100%;margin:6px 0 12px" maxlength="100" id="cbStudyName" value="${safe((initial+' / '+run.label+' · Harder').slice(0,100))}"></label>
   <div class="cb-row"><b>${plans.length} sets · ${plans.length*3} new scenes</b><span>${[...new Set(summary)].map(t=>taskNames[t]+' × '+summary.filter(v=>v===t).length).join(' / ')}</span></div>
   <div class="cb-preview" id="cbChallengePics"></div>
   <details><summary>Inspect changes to all sets</summary>${plans.map(p=>`<p>${taskNames[p.task]} · Tier ${p.sourceTier} to ${p.settings.tier} · ${safe(p.description)}</p>`).join('')}</details>
   </div><p>New reference answers, scene IDs and report. The original stays separate. You choose which models to call after generation.</p>
   <button class="cb-go" id="cbExtendNow">Generate harder batch</button>`
  for(const p of plans.slice(0,3)){
   const frame=engine.scenePreview(p.settings)[0]
   const fig=document.createElement('figure'),canvas=document.createElement('canvas')
   canvas.width=512;canvas.height=384;fig.append(canvas,taskNames[p.task]+' · '+frame.marginMm.toFixed(1)+' mm')
   cb('ChallengePics').append(fig)
   engine.drawScene(canvas,frame,p.task==='wrist'?'wrist':'room')
  }
  cb('ExtendNow').onclick=async()=>{
   const name=cb('StudyName').value.trim()
   if(!name||Array.from(cbSessions.values()).some(b=>b.name===name)||name===initial){cb('StudyName').focus();cb('StudyName').setCustomValidity('Give this study a distinct name.');cb('StudyName').reportValidity();return}
   const scenes=[]
   start('Verifying the harder sets',plans.length)
   try{
    for(const [i,p] of plans.entries()){
     if(stop)break
     await new Promise(r=>setTimeout(r,10))
     for(const item of await engine.sceneSet(p.settings))scenes.push({...camera.capture(engine,item,i+1),description:p.description})
     cb('Progress').value=i+1;cb('Done').textContent=(i+1)+' / '+plans.length+' sets verified'
    }
    if(!stop){
     const report=modules['camera-check'].checkBatch(scenes)
     if(!report.ok)throw Error(report.errors[0])
    }
    finish()
    if(!stop)openBatch({scenes,runs:[],rows:[],name,extension:true,model:run.id})
   }catch(e){finish();toast('The new set failed verification. '+e.message)}
  }
  cb('StudyName').oninput=e=>e.target.setCustomValidity('')
 }
 select.value=String(Math.max(0,options.findIndex(a=>a.length)))
 select.onchange()
}
function benchmarkTools(data,isRecord){
 const actions=cb('Review').parentElement
 if(isRecord){
  const picker=document.createElement('select')
  picker.setAttribute('aria-label','Recorded benchmark')
  picker.id='cbStudyPicker'
  for(const [key,title] of Object.entries(cbStudies))picker.add(new Option(title,key,false,key===(data.slug||'benchmark')))
  picker.onchange=()=>go(picker.value)
  actions.prepend(picker)
  if(data.slug){
   const folder='extensions/'+data.slug
   const links=actions.querySelectorAll('a')
   links[0].href='/'+folder+'/answers.csv'
   links[1].href='https://github.com/RHUDHRESH/physiologic-3d/tree/main/site/'+folder
  }
 }else batchPicker(actions)
 const harder=document.createElement('button')
 harder.id='cbExtend';harder.className='cb-go';harder.textContent='Extend successes'
 harder.onclick=()=>chooseExtension(data)
 actions.append(harder)
}
