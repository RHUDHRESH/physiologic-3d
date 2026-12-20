import { readFileSync, writeFileSync } from 'node:fs'
import { deepStrictEqual } from 'node:assert'
import { summarize, csv, grid } from './push-study.mjs'

const file = name => new URL(name, import.meta.url)
const study = JSON.parse(readFileSync(file('push.json'), 'utf8'))
deepStrictEqual(study.grid,grid)
deepStrictEqual(study.summary,summarize(study.rows))
deepStrictEqual(csv(study.rows),readFileSync(file('push.csv'),'utf8').replace(/\r?\n/g,'\r\n'))

function explorer({ rows, grid, example, summary }) {
  const $ = id => document.getElementById(id)
  let mass = 1, force = 16, pair
  const label = { short:'Short', arrival:'Arrival', overshoot:'Overshoot' }
  const mark = { short:'−', arrival:'✓', overshoot:'+' }
  const dx = r => r.x_m - example.bodies[0].position[0]
  const kind = r => label[r.outcome]
  const cell = (m,f) => rows.find(r => r.mass_kg === m && r.friction === +$('friction').value && r.force_N === f)
  const exportFile = (name, text, type) => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([text],{type}))
    link.download = name
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  }
  $('download').onclick = () => exportFile('push.csv',csv(rows),'text/csv;charset=utf-8')
  for (const mu of grid.friction) $('friction').add(new Option(mu.toFixed(1),mu))
  $('friction').value = '0.4'
  $('friction').onchange = render
  $('scope').textContent = rows[0].engine+' · '+summary.verified+' of '+rows.length+' endpoints verified'
  $('result').textContent = 'Across '+summary.pairs+' paired increases of 2 N, '+summary.gained+' gained an arrival, '+summary.lost+' lost one and '+summary.unchanged+' kept the same success outcome.'
  $('reversals').textContent = summary.reversals+' of '+grid.mass.length*grid.friction.length+' mass and friction combinations went from short to inside to overshooting as force increased.'
  function render() {
    const active = document.activeElement?.dataset?.cell
    const lower = Math.min(force,grid.force.at(-2))
    pair = [cell(mass,lower),cell(mass,lower+2)]
    const [a,b] = pair
    let html = '<thead><tr><th>kg</th>'+grid.force.map(f=>'<th>'+f+'</th>').join('')+'</tr></thead><tbody>'
    const counts = { short:0, arrival:0, overshoot:0 }
    for(const m of [...grid.mass].reverse()){
      html+='<tr><th scope="row">'+m.toFixed(1)+'</th>'
      for(const f of grid.force){
        const r = cell(m,f)
        counts[r.outcome]++
        const tooltip = m+' kg, '+f+' N, '+kind(r)+', '+dx(r).toFixed(3)+' m forward'
        html+='<td><button class="'+r.outcome+'" data-cell="'+m+','+f+'" aria-pressed="'+pair.includes(r)+'" aria-label="'+tooltip+'" title="'+tooltip+'">'+mark[r.outcome]+'</button></td>'
      }
      html+='</tr>'
    }
    $('matrix').innerHTML = html+'</tbody>'
    $('legend').innerHTML = Object.keys(counts).map(k=>'<span><i class="'+k+'">'+mark[k]+'</i>'+label[k]+' '+counts[k]+'</span>').join('')
    for(const button of $('matrix').querySelectorAll('button')) {
      if(button.dataset.cell===active) button.focus({preventScroll:true})
      button.onclick = () => {
        const [m,f] = button.dataset.cell.split(',').map(Number)
        mass = m
        force = f
        render()
      }
    }
    $('condition').textContent = mass.toFixed(1)+' kg · friction '+a.friction.toFixed(1)
    $('change').textContent = kind(a)+' → '+kind(b)
    const delta = dx(b)-dx(a)
    $('delta').textContent = 'Increasing force from '+a.force_N+' to '+b.force_N+' N changed forward displacement by '+(delta>0?'+':'')+delta.toFixed(3)+' m.'
    const end = Math.max(2.4,dx(a)*1.12,dx(b)*1.12)
    const percent = x => (100*x/end)+'%'
    const goal = example.goal.center[0]-example.bodies[0].position[0]
    $('tracks').innerHTML=pair.map(r=>
      '<div class="row"><b>'+r.force_N+' N</b><span>'+dx(r).toFixed(3)+' m</span></div>'+
      '<div class="track"><div class="zone" style="left:'+percent(goal-example.goal.radius)+';width:'+percent(2*example.goal.radius)+'"></div>'+
      '<i class="dot '+r.outcome+'" style="left:'+percent(dx(r))+'"></i></div>').join('')
    $('limit').textContent=end.toFixed(2)+' m'
    pair.forEach((r,i)=>{
      const btn=$('save'+i)
      btn.textContent='Save '+r.force_N+' N scene'
      btn.onclick=()=>{
        const spec=structuredClone(example)
        Object.assign(spec.bodies[0],{mass:r.mass_kg,friction:r.friction})
        spec.action.force[0]=r.force_N
        exportFile('slider-'+r.mass_kg+'kg-'+r.friction+'mu-'+r.force_N+'N.json',JSON.stringify(spec,null,2),'application/json')
      }
    })
  }
  render()
}

const html = `<!doctype html>
<html lang="en" data-type="software"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="page-type" content="software"><meta name="site-kind" content="software">
<title>Push study · PhysioLogic-3D</title>
<style>
*{box-sizing:border-box}
:root{--ink:#102934;--muted:#49626b;--teal:#006f69;--line:#d8e2e2}
body{margin:0;color:var(--ink);background:#f4f7f7;font:14px/1.48 system-ui,sans-serif;font-variant-numeric:tabular-nums}
header,main{padding:0 max(3.5vw,(100vw - 1300px)/2)}
header,nav,.row,#legend,#legend span{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
header,.row{justify-content:space-between}
header{background:white;min-height:62px;padding-block:14px;border-bottom:1px solid var(--line)}
header b{font-size:17px;letter-spacing:-.5px}
header b:before{content:"";display:inline-block;width:14px;height:14px;background:var(--teal);box-shadow:5px -5px #d36e30;margin-right:13px}
nav{gap:20px}a,strong{color:var(--teal)}nav a{text-decoration:none;color:var(--muted)}a:hover{text-decoration:underline}
h1,h2,p{margin:0}h1{font-size:clamp(30px,3vw,43px);letter-spacing:-.045em;line-height:1.18}
h2{font-size:19px;letter-spacing:-.03em}p{color:var(--muted);margin-top:6px}
.intro{margin:28px 0 20px}button,select{font:600 14px system-ui;background:white;color:var(--ink);border-radius:6px;border:1px solid #bdcdcf;cursor:pointer;padding:9px 12px}
button{transition:transform .13s}button:hover{transform:translateY(-2px)}button:active{transform:translateY(1px)}
#download{background:var(--teal);color:white;border-color:var(--teal)}
label{font-weight:600}select{margin-left:8px}
.split{display:grid;grid-template-columns:1.75fr 1fr;gap:16px;margin:16px 0}
section,aside{background:white;border:1px solid var(--line);border-radius:10px;padding:22px;min-width:0}
table{width:100%;table-layout:fixed;border-spacing:4px;margin:10px 0}
th{font-size:13px;color:var(--muted);font-weight:600}td{padding:0}
td button{width:100%;display:block;border:none;border-radius:4px;font-size:16px;height:31px;padding:0}
td button[aria-pressed=true]{outline:2px solid #102934;outline-offset:1px;box-shadow:inset 0 0 0 2px white}
button:focus-visible{outline:3px solid #205fc3!important;outline-offset:2px}
.short{color:#214963;background:#c3daeb}.arrival{color:white;background:#06786b}.overshoot{color:#702d08;background:#f4bc8d}
#legend span{gap:6px;font-weight:550}i{display:inline-grid;place-items:center;width:21px;height:21px;border-radius:4px;font-style:normal;font-weight:bold}
#condition{color:var(--teal);font-weight:650}
#change{font-size:clamp(22px,2.2vw,30px);letter-spacing:-.045em;margin:10px 0 0}
#tracks{margin-top:25px}.track{height:28px;position:relative;margin:6px 5px 18px;background:#edf1f3;border-radius:4px}
.zone{height:100%;position:absolute;background:#b5e7d9;border-inline:1px solid #087563}
.dot{position:absolute;top:50%;transform:translate(-50%,-50%);border:2px solid var(--ink);border-radius:50%;height:17px;width:17px}
.axis{margin-top:-13px;font-size:12px;color:var(--muted)}
.save{margin-top:21px;padding-top:18px;border-top:1px solid var(--line);gap:8px}.save button{flex:1;font-size:13px;padding:9px 5px}
.findings{background:#102934;color:white;display:grid;grid-template-columns:1fr 1fr;gap:24px;font-size:16px}
.findings p{color:white;margin:0}#reversals{border-left:3px solid #51ceb3;padding-left:18px}
footer{margin:20px 0 40px;max-width:110ch;font-size:13px}
@media(max-width:920px){.split{grid-template-columns:1fr}section,aside{padding:16px}}
@media(max-width:570px){section,aside{padding:12px}table{border-spacing:3px}td button{height:28px;font-size:13px}th{font-size:10px;padding:0}#legend,nav{gap:9px;font-size:12px}.findings{grid-template-columns:1fr;font-size:14px;gap:10px}#legend span{gap:4px}i{width:17px;height:17px}.intro{margin:17px 0}}
@media(prefers-reduced-motion:reduce){button{transition:none}}
</style></head>
<body>
<header><b>PhysioLogic-3D</b><nav><a href="Factory.html">Factory</a><a href="Dynamics.html">3D experiments</a><strong>Push study</strong><a href="Trials.html">Trials</a></nav></header>
<main>
<div class="row intro"><div><h1>When does a stronger push help?</h1><p id="scope"></p></div><button id="download">Download all trials · CSV</button></div>
<section class="findings"><p id="result"></p><p id="reversals"></p></section>
<div class="split">
<section>
<div class="row"><h2>Mass (kg) × force (N)</h2><label>Friction<select id="friction"></select></label></div>
<p>Choose a cell to compare it with the next stronger push. The final column uses the previous push.</p>
<table id="matrix" aria-label="Push outcome by mass and force"></table>
<div id="legend"></div>
</section>
<aside>
<h2>Paired pushes</h2>
<div aria-live="polite"><p id="condition"></p><h3 id="change"></h3><p id="delta"></p></div>
<div id="tracks"></div><div class="row axis"><span>Start</span><span id="limit"></span></div>
<p>The green band marks the goal, 1.12–1.78 m forward. Dots show the slider centre at 2 seconds.</p>
<div class="row save"><button id="save0"></button><button id="save1"></button></div>
<p>Open either JSON file in <a href="Dynamics.html">3D experiments</a> to replay the push or change the scene.</p>
</aside>
</div>
<footer><strong>Experiment conditions</strong>
<p>A 0.42 × 0.42 × 0.24 m box starts at rest on a level plane. A horizontal force acts through its centre for 0.25 s. Gravity is 9.81 m/s². Each run lasts 1,000 steps of 2 ms. Only force changes within a pair.</p>
<p>An arrival requires the final centre to lie inside the 0.33 m goal radius, regardless of remaining speed. Replay checks the goal decision and 3D displacement from recorded poses. Adjacent comparisons reuse trials. Results describe this simulated grid.</p>
</footer></main>
<script>
${csv.toString()}
(${explorer.toString()})(${JSON.stringify(study).replaceAll('<','\\u003c')})
</script></body></html>`
writeFileSync(file('Push.html'),html)
console.log('Push.html',Buffer.byteLength(html),'bytes')
