function questionFor(s){
 if(s.task!=='height')return objectives[s.task]
 const noun=markerName(s)
 return s.objectCount===3?'Which '+noun+' has the highest center above the table?':'Which '+noun+' center is higher in the world frame?'
}
function markerName(s){
 return s.markerShape==='cube'?'cube':s.markerShape==='cylinder'?'cylinder':'ball'
}
const benchModelIds=Object.keys(camera.models).filter(id=>!id.startsWith('gpt-'))
function modelButtons(selected=[]){
 return `<fieldset class="cc-models"><legend>Models to evaluate <small>Choose at least one</small></legend>${benchModelIds.map(id=>`<label><input type="checkbox" value="${id}" name="test-model" ${selected.includes(id)?'checked':''}>${safe(camera.models[id])}</label>`).join('')}</fieldset>`
}
const checkedModels=host=>Array.from(host.querySelectorAll('[name="test-model"]:checked'),el=>el.value)
function setupBrief(form,prompt,initial){
 const box=document.createElement('section')
 box.className='cc-brief'
 box.innerHTML=`<label class="cc-goal">What should the model prove?<input id="ccGoal" type="text" maxlength="220" placeholder="e.g. Identify the highest ball even when the lighting changes"></label>
 <div class="cc-detail"><label>Decision to score<select id="ccDecision"><option value="">Choose one decision</option>
 <option value="height">Identify the highest object</option><option value="wrist">Identify the rightmost ball in the wrist view</option><option value="hidden">Abstain when a ball is hidden</option><option value="width">Identify the wider pillar</option></select></label>
 <label>Batch size<input id="ccAmount" type="number" min="1" max="100" inputmode="numeric" placeholder="1–100"></label>
 <label>Unit<select id="ccUnit"><option value="1">Triplets</option><option value="3">Scenes</option></select></label></div>
 ${modelButtons(initial?.settings.testModels)}
 <div class="cc-estimate" role="status"></div>`
 form.append(box)
 const field=id=>box.querySelector('#cc'+id)
 const goal=field('Goal'),task=field('Decision'),amount=field('Amount'),unit=field('Unit'),summary=box.querySelector('.cc-estimate')
 let goalManual=false,taskManual=false,amountManual=false,autoCount=null
 const selected=()=>checkedModels(box)
 function reset(){
  goalManual=taskManual=amountManual=false
  unit.value='1';goal.value=task.value=amount.value=''
 }
 function parse(previous){
  const intent=cameraIntent(prompt.value)
  if(previous&&!prompt.value.trim()){
   goal.value=previous.goal
   task.value=previous.task
   amount.value=previous.count;unit.value='1';autoCount=previous.count
   goalManual=taskManual=amountManual=false
  }else{
   if(!taskManual)task.value=intent.task||cameraIntent(goalManual?goal.value:'').task||previous?.task||''
   if(!goalManual)goal.value=previous?.goal||(intent.task?prompt.value.trim().slice(0,220):'')
   if(!amountManual){
    autoCount=intent.count??previous?.count??null
    amount.value=Number.isInteger(autoCount)?autoCount*Number(unit.value):''
   }
  }
  const scale=Number(unit.value)
  amount.min=String(scale);amount.max=String(100*scale);amount.step=String(scale)
  amount.placeholder=scale===3?'3–300':'1–100'
  const count=amount.valueAsNumber/scale,models=selected(),objects=intent.objectCount??previous?.objectCount??2
  const other=cameraIntent(goal.value)
  const problem=intent.error||other.error||
    (task.value&&task.value!=='height'&&['cube','cylinder'].includes(intent.markerShape)?'Cubes and cylinders are supported for height tests. Other tests use balls.':'')||
    (task.value&&objects===3&&task.value!=='height'?'For three objects, select the height decision. Other tasks use two.':'')||
    (task.value&&[intent.task,other.task].some(x=>x&&x!==task.value)?'The goal and decision disagree. Choose a single comparison.':'')||
    (intent.count!=null&&amountManual&&intent.count!==count?'Match the batch size to the number in the prompt, or remove the number from the prompt.':'')||
    (goal.value.trim().length<6||!task.value?'Specify the goal and the decision to score.':'')||
    (!Number.isInteger(count)||count<1||count>100?'Enter 1–100 triplets or 3–300 scenes in multiples of three.':'')||
    (!models.length?'Select one or more models.':'')
  const views=intent.views??previous?.views
  const sizeValid=Number.isInteger(count)&&count>=1&&count<=100
  const size=sizeValid?count+' triplets · '+count*3+' scenes'+(views?' · '+count*3*views+' camera views':'')+' · '+count*3*models.length+' evaluation calls':''
  summary.textContent=(size?size+'  ':'')+(problem||'')
  summary.classList.toggle('cc-ready',!problem)
  return {problem,brief:{task:task.value,count,goal:goal.value.trim(),models},objectCount:objects}
 }
 function touched(el){
  if(el===goal)goalManual=true
  if(el===task)taskManual=true
  if(el===amount)amountManual=true
  if(el===unit){amountManual=true;amount.value=''}
 }
 return {box,parse,touched,reset}
}
