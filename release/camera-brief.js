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
function goalButtons(s){
 const available=Object.keys(goals).filter(key=>key!=='abstain'||s.task==='hidden')
 return `<fieldset class="cc-models"><legend>Scoring goal <small>Choose one</small></legend>${available.map(key=>`<label><input type="radio" required name="test-goal" value="${key}" ${s.metric===key?'checked':''}>${goals[key]}</label>`).join('')}</fieldset>`
}
