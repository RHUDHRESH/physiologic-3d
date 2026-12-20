const cb=id=>document.getElementById('cb'+id),topbar=cb('Top'),content=cb('Content'),modal=cb('Modal'),inner=cb('Inner')
const safe=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const taskNames={height:'Relative height',wrist:'Wrist order',hidden:'Occlusion',width:'Pillar width · experimental'}
const objectives={height:'Which ball center is higher in the world frame?',wrist:'Which ball center is farther right in the wrist image?',hidden:'Can the model decline a hidden height comparison and answer a visible one?',width:'Which ball rests on a wider pillar?'}
const goals={accuracy:'All scenes correct (%)',revise:'Correct revision (%)',preserve:'Correct under relighting (%)',abstain:'Correct abstention (%)',complete:'Complete triplets (%)'}
const explanations={accuracy:'Score every scene against its verified answer.',revise:'Of the correct originals, how many changed to the correct new answer?',preserve:'Of the correct originals, how many stayed correct after relighting?',abstain:'Of the covered scenes, how many received “Cannot determine”?',complete:'How many sets have all three answers correct?'}
function objective(s,results=[]){
 const metric=s.metric??'accuracy'
 return `<div class="cb-panel"><div class="cb-chip">Test objective</div><b>${safe(s.goal)}</b><h2>${questionFor(s)}</h2><p>${explanations[metric]} ${s.threshold!=null?'Target ≥ '+s.threshold+'%.':''}</p>
 ${results.map(m=>{
  const d=measures(m),[hits,n]=metric==='accuracy'?[m.hits,m.n]:d[metric]
  const verdict=m.missing?'Incomplete':!n?'No eligible cases':s.threshold==null?'':hits*100>=s.threshold*n?'Target met':'Below target'
  return `<div class="cb-line"><b>${safe(m.label)}</b> · ${hits}/${n} ${n?'('+ +(100*hits/n).toFixed(1)+'%)':''} ${verdict}</div>`
 }).join('')}</div>`
}
const variantNames={base:'Original',critical_flip:'Physical change',nuisance_keep:'Lighting change'}
const ui=body=>'<div class="cb-ui">'+body+'</div>'
let settings=engine.sceneDefaults(),explicit=false,count=null,model='claude-haiku-5-5',batch,recorded,token=0,working=false,stop=false,feedback
const route=()=>location.hash.slice(1)||'design'
function go(page){if(page===route())render();else location.hash=page}
function closeBox(){modal.close();inner.replaceChildren()}
cb('Close').onclick=closeBox
modal.oncancel=e=>{if(working)e.preventDefault()}
function box(markup){inner.innerHTML=ui(markup);if(!modal.open)modal.showModal();modal.scrollTop=0}
function toast(s){cb('Status').textContent=s;cb('Status').hidden=false;clearTimeout(feedback);feedback=setTimeout(()=>cb('Status').hidden=true,7000)}
function chat(edit=false){
 box('')
 mountCameraChat(inner,{initial:edit&&explicit&&settings.goal&&settings.testModels?.length?{settings,count,model}:null,close(){closeBox();go('design')},onPosition(s,n,m){
  explicit=true;settings=s;count=n;model=m;closeBox();go('design')
 },onAccept(s,n,m){
  explicit=true;settings=s;count=n;model=m;go('design');review(s,n)
 }})
}
cb('New').onclick=()=>chat()
function addCameraTest(source){
 const first=source.scenes[0].settings
 const options=Object.keys(taskNames).map(key=>'<button data-decision="'+key+'">'+safe(taskNames[key])+'</button>').join('')
 box('<div class="cb-chip">Add test</div><h2>What should the model decide?</h2><p>Reuse the first scene, camera angles, lighting and terrain. Your current results stay in this tab. Each test has its own score and charts.</p><div class="cb-inline">'+options+'</div>'+
   (first.objectCount===3||first.markerShape&&first.markerShape!=='sphere'?'<p>Only height supports cubes, cylinders and three markers. Other decisions use two balls on the same terrain.</p>':''))
 inner.querySelectorAll('[data-decision]').forEach(el=>el.onclick=()=>{
  const task=el.dataset.decision
  const copy=structuredClone(first)
  const s=task===copy.task?copy:engine.sceneDefaults(task,copy.tier)
  if(s!==copy){
   for(const key of ['seed','terrain','blocks','views','roomAzimuth','roomElevation','extraAzimuth','extraElevation','azimuth','elevation','light','relight','colorA','colorB','radius','shape','heightA','heightB','spacing','depth']){
    if(Object.hasOwn(copy,key))s[key]=copy[key]
   }
   s.ranges=Object.fromEntries(Object.entries(copy.ranges||{}).filter(([k])=>Object.hasOwn(s,k)&&!['clearance','width','widthA','widthB'].includes(k)))
  }
  s.goal=''
  s.testModels=(source.models||copy.testModels||[]).filter(id=>benchModelIds.includes(id))
  delete s.threshold
  delete s.metric
  explicit=true
  review(s,Math.min(100,Math.max(1,Math.ceil(source.scenes.length/3))))
 })
}
function design(){
 topbar.innerHTML=ui(`<div class="cb-bar"><button class="cb-go" id="cbPrompt">Describe a test</button><button id="cbEdit">Edit with a prompt</button><small>One decision per batch · 2–3 objects · Up to 3 cameras · 1–100 triplets</small><button id="cbTarget">Target a model weakness</button></div>`)
 cb('Prompt').onclick=()=>chat()
 cb('Edit').onclick=()=>chat(true)
 cb('Target').onclick=target
 mountWorkcell(content,{settings,count,explicit,busy:false,onChange(s,n,ready){
  if(settings.task===s.task&&settings.goal&&!s.goal){s.goal=settings.goal;s.testModels=settings.testModels}
  settings=s;count=n;explicit=ready
 },generate:review})
}
function target(){
 box(`<div class="cb-chip">Recorded studies</div><h2>What should we challenge next?</h2><select aria-label="Model profile" id="cbProfile">${profiles.map(([name],i)=>`<option value="${i}">${safe(name)}</option>`).join('')}</select><div id="cbPlan"></div>`)
 const select=cb('Profile')
 select.onchange=()=>{
  const i=Number(select.value),[,protocol,strength,weakness,proposal,measure]=profiles[i]
  const task=['height','height','hidden','height','height','wrist','wrist'][i]
  cb('Plan').innerHTML=`<div class="cb-panel"><b>${safe(protocol)} study · Observed strength</b><p>${safe(strength)}</p><b>Limit of this run</b><p>${safe(weakness)}</p><b>Proposed intervention</b><p>${safe(proposal)}</p><b>Measure next</b><p>${safe(measure)}</p></div><div class="cb-row"><a href="/report#models">Study details</a>${task?`<button class="cb-go" id="cbApply">Set up ${taskNames[task].toLowerCase()} test</button>`:'<small>Separate protocol · outside camera presets</small>'}</div>`
  if(task)cb('Apply').onclick=()=>{
   explicit=false;count=null;settings=engine.sceneDefaults(task,5);settings.relight=30
   if(!i){settings.heightA=159;settings.ranges.heightA=[130,165]}
   model=['gemini-3-flash-preview','gemini-3.1-pro-preview','claude-sonnet-5-5','claude-sonnet-4-6','claude-opus-4-6','claude-haiku-4-5-20251001','claude-haiku-5-5'][i]
   closeBox();go('design')
  }
 }
 select.onchange()
}
function review(input,n){
 const s=structuredClone(input),cams=s.views===1?[s.task==='wrist'?'wrist':'room']:s.views===3?['room','wrist','extra']:['room','wrist']
 const field=(k,label,min,max)=>`<label>${label}<input required type="number" id="cbF${k}" min="${min}" max="${max}" value="${k==='count'?n:s[k]}" data-cb-field="${k}"></label>`
 box(`<div class="cb-chip">Review batch · ${taskNames[s.task]}</div><h2>Where should each camera look?</h2><p>Set the horizontal angle and elevation in degrees. The first set uses these values. Ranges apply to later sets.</p>
 <form id="cbOrder">
 <b>${questionFor(s)}</b>
 <label class="cc-review-goal">Goal for this batch<input id="cbGoal" required maxlength="220" minlength="6" value="${safe(s.goal)}" placeholder="What capability should this batch measure?"></label>
 ${modelButtons(s.testModels)}
 <div class="cb-fields"><label>Measure<select id="cbMeasure">${Object.keys(goals).filter(k=>k!=='abstain'||s.task==='hidden').map(k=>`<option value="${k}" ${k===s.metric?'selected':''}>${goals[k]}</option>`).join('')}</select></label>
 <label>Minimum % (optional)<input id="cbMinimum" type="number" min="0" max="100" step="any" placeholder="None" value="${s.threshold??''}"></label></div>
 <p id="cbMeaning"></p>
 <div class="cb-preview">${cams.map(k=>{
 const a=k==='wrist'?'azimuth':k+'Azimuth',e=k==='wrist'?'elevation':k+'Elevation'
 return `<figure><canvas width="512" height="384" id="cbCam${k}"></canvas><figcaption>${k==='extra'?'Third':k==='room'?'Room':'Wrist'} camera</figcaption><div class="cb-fields">${field(a,'Angle °',-180,180)}${field(e,'Elevation °',15,k==='extra'?90:65)}</div></figure>`
 }).join('')}</div><div class="cb-fields">${field('count','Triplets',1,100)}${field('seed','Seed',0,4294967295)}<label>Variations<select id="cbVariation"><option value="preset">Use my ranges</option><option value="light">Vary light only (60–135%)</option><option value="space">Vary spacing only (280–500 mm)</option><option value="fixed">Repeat exact settings</option></select></label></div>
 <p id="cbRanges"></p><p id="cbTotals"></p><div id="cbWarning" class="cb-error" role="alert"></div><div class="cb-row"><div class="cb-inline"><button type="button" id="cbBack">All settings</button><button type="button" id="cbReword">Edit prompt</button></div><button class="cb-go" id="cbConfirm">Confirm &amp; generate</button></div></form>`)
 const ranges=structuredClone(s.ranges),form=cb('Order')
 let version=0
 for(const camera of cams)engine.drawScene(cb('Cam'+camera),engine.scenePreview(s)[0],camera,'rgb')
 async function update(ev){
  const v=++version
  cb('Confirm').disabled=true;cb('Warning').textContent=''
  cb('Totals').textContent=''
  s.goal=cb('Goal').value.trim()
  s.testModels=checkedModels(form)
  const purpose=cameraIntent(s.goal)
  if(s.goal.length<6||purpose.error||purpose.task&&purpose.task!==s.task){
   cb('Warning').textContent='Describe one goal that matches the selected decision.'
   return
  }
  if(!s.testModels.length){cb('Warning').textContent='Select at least one model.';return}
  if(!form.checkValidity()){cb('Warning').textContent='Check the triplet count and camera settings.';return}
  s.metric=cb('Measure').value
  if(cb('Minimum').value==='')delete s.threshold
  else s.threshold=Number(cb('Minimum').value)
  cb('Meaning').textContent=explanations[s.metric]
  for(const el of form.querySelectorAll('[data-cb-field]')){
   const k=el.dataset.cbField
   if(k==='count')n=+el.value
   else{s[k]=+el.value;if(ev?.target===el)delete ranges[k]}
  }
  s.ranges=({preset:ranges,light:{light:[60,135]},space:{spacing:[280,500]},fixed:{}})[cb('Variation').value]
  cb('Ranges').textContent='Vary across triplets · '+(Object.entries(s.ranges).map(([k,r])=>k+' '+r.join('–')).join(' / ')||'Fixed scene, repeated trials')
  cb('Totals').textContent=n+' triplets × 3 scenes × '+cams.length+' views = '+n*3*cams.length+' camera views. '+n*3+' scenes × '+s.testModels.length+' models = '+(n*3*s.testModels.length)+' evaluation calls. Generation is local. No calls until you click Run.'
  try{
   const item=engine.scenePreview(s)[0]
   for(const k of cams)engine.drawScene(cb('Cam'+k),item,k)
   await engine.sceneSet(structuredClone(s))
   if(v===version&&form.isConnected)cb('Confirm').disabled=false
  }catch(e){if(v===version&&form.isConnected)cb('Warning').textContent=e.message}
 }
 form.oninput=update;update()
 const remember=()=>{explicit=true;settings=structuredClone(s);count=n;model=s.testModels[0]||model}
 cb('Back').onclick=()=>{if(form.reportValidity())remember();closeBox();go('design')}
 cb('Reword').onclick=()=>{if(form.reportValidity())remember();chat(true)}
 form.onsubmit=e=>{e.preventDefault();if(!cb('Confirm').disabled&&form.checkValidity()){remember();generate(s,n)}}
}
function start(title,total){
 working=true;stop=false;cb('Close').hidden=true
 box(`<section class="cb-working"><div class="cb-chip">${title.startsWith('Testing')?'Model inference':'MuJoCo · Local simulation'}</div><h2>${title}</h2><progress max="${total}" value="0" id="cbProgress"></progress><div class="cb-row"><p id="cbDone" role="status">Starting…</p><button id="cbStop">Stop</button></div></section>`)
 cb('Stop').onclick=()=>{stop=true;cb('Stop').disabled=true;cb('Done').textContent='Finishing the current request…'}
}
function finish(){working=false;cb('Close').hidden=false;closeBox()}
async function generate(s,n){
 if(working||!explicit||!s.goal?.trim()||!s.testModels?.length||!Number.isInteger(n)||n<1||n>100)return
 start('Generating and verifying',n)
 const scenes=[]
 try{
  for(let i=0;i<n&&!stop;i++){
   await new Promise(r=>setTimeout(r,8))
   for(const item of await engine.sceneSet(s,i))scenes.push(camera.capture(engine,item,i+1))
   cb('Progress').value=i+1;cb('Done').textContent=(i+1)+' / '+n+' triplets verified'
  }
  if(!stop){
   const report=modules['camera-check'].checkBatch(scenes)
   if(!report.ok)throw Error(report.errors[0])
  }
  finish()
  if(stop)return
  openBatch({scenes,runs:[],rows:[],model,models:s.testModels.slice(),goal:s.goal})
 }catch(e){finish();review(s,n);cb('Warning').textContent='Set '+(Math.floor(scenes.length/3)+1)+' failed. '+e.message}
}
async function render(){
 const page=route(),seq=++token
 document.querySelectorAll('.cb-head nav a').forEach(el=>el.hash==='#'+(Object.hasOwn(cbStudies,page)?'benchmark':page)?el.setAttribute('aria-current','page'):el.removeAttribute('aria-current'))
 topbar.replaceChildren();content.replaceChildren();window.scrollTo(0,0)
 try{
  if(Object.hasOwn(cbStudies,page)){
   content.textContent='Loading recorded scenes and raw replies…'
   const study=page==='benchmark'?(recorded??=await getRecorded()):await readExtension(page)
   if(seq===token)analysis(study,true)
  }else if(page==='batch'||page==='results'){
   if(!batch||(!batch.runs.length&&page==='results')){
    content.innerHTML=ui(`<div class="cb-panel"><h2>${batch?'Choose models to score your batch':'Start with a camera test'}</h2><p>Generate a batch and test a model to see the heatmaps, confidence curves and answer audit.</p><div class="cb-inline"><button class="cb-go" id="cbStart">${batch?'Test batch':'New batch'}</button><a href="#benchmark">Explore recorded benchmark</a></div></div>`)
    cb('Start').onclick=()=>batch?go('batch'):chat()
   }else if(page==='batch')showBatch()
   else analysis(batch,false)
  }else design()
 }catch(e){content.textContent=e.message;console.error(e)}
 if(page==='new')chat()
}
window.addEventListener('hashchange',render)
render()
