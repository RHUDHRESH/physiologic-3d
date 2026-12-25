import {experiment} from './learn.mjs'

const $ = id => document.getElementById(id)
const names = {before:'Initial model',random:'Random',score:'Targeted',robotOnly:'Size alone',densityOnly:'Density alone'}
const guess = s => s>=.5 ? 'yes' : 'no'
const misses = r => guess(r.score)!==r.label
const filters = {
  miss:misses,
  fixed:r=>!misses(r) && guess(r.before)!==r.label,
  lost:r=>misses(r) && guess(r.before)===r.label,
  split:r=>guess(r.random)!==guess(r.score),
  all:()=>true
}
let result, cases, index

function chart() {
  const {metrics} = result.recipe
  const key = $('metric').value, auc = key==='auc'
  const value = k => metrics[k][key]
  const fmt = v => v==null ? '—' : auc ? v.toFixed(4) : (100*v).toFixed(1)+'%'
  const diff = d => (d>0?'+':'')+(auc ? d.toFixed(4) : (100*d).toFixed(1)+' pp')
  $('chart').innerHTML = Object.entries(names).map(([id,name])=>
    '<div class="bar '+id+'">'+name+'<div><span style="width:'+100*value(id)+'%"></span></div><b>'+fmt(value(id))+'</b></div>').join('')
  $('delta').textContent = value('score')==null ? 'ROC AUC requires both classes.' :
    'Targeted vs initial  '+diff(value('score')-value('before'))+'  ·  vs random  '+diff(value('score')-value('random'))
  $('explain').textContent = ({
    auc:'ROC AUC ranks reachable tasks above blocked ones. Ties count half. Chance is 0.5. Bars span 0 to 1.',
    accuracy:'Scores of 0.5 or more predict yes. Differences are in percentage points (pp).',
    pairAccuracy:'A layout counts only if both robot sizes are classified correctly at 0.5. Differences are in percentage points (pp).'
  })[key]
}

function grid({width,height,walls,start,goal,robot}) {
  const cell = ([x,y],s,fill) => '<rect x="'+x+'" y="'+y+'" width="'+s+'" height="'+s+'" fill="'+fill+'"/>'
  return '<svg viewBox="0 0 '+width+' '+height+'" role="img" aria-label="Start at '+start+', goal at '+goal+', '+walls.length+' walls">'+
    '<defs><pattern id="mesh" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M0 1V0H1" stroke="white" stroke-width=".08" fill="none"/></pattern></defs>'+
    '<rect width="100%" height="100%" fill="#e6efef"/>'+walls.map(p=>cell(p,1,'#102934')).join('')+
    cell(start,robot,'#006f69')+cell(goal,robot,'#c85d21')+'<rect width="100%" height="100%" fill="url(#mesh)"/></svg>'
}

function show() {
  const r = cases[index]
  $('prev').disabled = $('next').disabled = cases.length<2
  $('position').textContent = r ? (index+1)+' / '+cases.length+'  ·  '+r.id : 'No matching cases'
  if (!r) {
    $('example').textContent = 'Choose another filter to inspect a route.'
    return
  }
  $('example').innerHTML = '<div class="case">'+grid(r.world)+'<dl><dt>Verified</dt><dd>'+r.label+'</dd>'+
    Object.entries(names).map(([id,name])=>'<dt>'+name+'</dt><dd class="'+(guess(r[id])===r.label?'':'miss')+
      '">'+guess(r[id])+' '+r[id].toFixed(2)+'</dd>').join('')+'</dl></div>'+
    '<p>'+r.robot+' × '+r.robot+' robot · '+r.walls+' walls · Scores predict yes. Orange marks errors.</p>'
}
function filter() {
  cases = result.predictions.filter(filters[$('filter').value])
  index = 0
  show()
}
function render() {
  const {recipe:{seed,budget,config,stats},predictions} = result
  $('message').textContent = 'Seed '+seed+'  ·  '+config.initial+' initial layouts + '+budget+' per model  ·  Two sizes per layout  ·  One synthetic split. Results vary by seed.'
  $('context').textContent = config.holdout+' held-out layouts  ·  '+predictions.length+' tasks  ·  '+
    predictions.filter(r=>r.label==='yes').length+' reachable  ·  '+predictions.filter(misses).length+' targeted errors'
  $('diagnostics').innerHTML = stats.map((b,i)=>'<tr><td>'+['0–20','21–41','42+'][i]+'</td><td>'+b.errors+' / '+b.n+'</td><td>'+b.targeted+'</td><td>'+b.random+'</td></tr>').join('')
  $('counts').textContent = 'The last two columns count added layouts. Each model gets '+(2*budget)+' new labels. Neither selection uses holdout labels.'
  chart()
  filter()
  $('results').hidden = false
}
function run(event) {
  event?.preventDefault()
  $('run').disabled = true
  $('message').textContent = 'Generating grids and fitting models…'
  $('results').hidden = true
  const seed = $('seed').valueAsNumber, budget = Number($('budget').value)
  setTimeout(()=>{
    try { result = experiment(seed,budget); render() }
    catch (e) { $('message').textContent = e.message; console.error(e) }
    finally { $('run').disabled = false }
  },20)
}
function save(name,source,type) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([source],{type}))
  a.download = 'route-'+result.recipe.seed+'-'+result.recipe.budget+'-'+name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
$('controls').onsubmit = run
$('metric').onchange = chart
$('filter').onchange = filter
$('prev').onclick = ()=>{index=(index+cases.length-1)%cases.length;show()}
$('next').onclick = ()=>{index=(index+1)%cases.length;show()}
$('download').onclick = ()=>save('predictions.jsonl',result.predictions.map(r=>JSON.stringify(r)).join('\n')+'\n','application/x-ndjson')
$('recipe').onclick = ()=>save('recipe.json',JSON.stringify(result.recipe,null,2),'application/json')
run()
