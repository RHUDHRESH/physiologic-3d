'use strict'
const $=id=>document.getElementById(id)
const report=JSON.parse($('data').textContent)
const {sweep,source,summary,groups}=report
const {world:w}=source
const first=sweep[0], contact=first.trace.length-1
const copper='#b64716',teal='#087563'
const time=i=>(i*first.stepSeconds).toFixed(2)
const gap=([,y])=>(y+.05)*w.cell*1000
const closest=r=>Math.min(...r.trace.map(gap))
const coords=([x,y])=>(x+.5)+','+(y+.5)
const resultName=r=>r.status==='success'?'Arrived':'Collision'
let chosen,frame,animation=0,last,start,reset=true
function board(id,r,color) {
  const cell=([x,y],fill)=>'<rect x="'+(x+.03)+'" y="'+(y+.03)+'" width=".94" height=".94" fill="'+fill+'" rx=".065"/>'
  const label=([x,y],s)=>'<text x="'+(x+.5)+'" y="'+(y+.69)+'" font-size=".53" font-weight="bold" fill="#102934" text-anchor="middle">'+s+'</text>'
  $('board'+id).innerHTML='<svg viewBox="-.25 -.3 14.5 10.55" role="img" aria-label="Warehouse trajectory at '+r.speed+' cells per second">'+
    '<defs><pattern id="tiles'+id+'" patternUnits="userSpaceOnUse" width="1" height="1"><rect width="1" height="1" fill="#f8faf8" stroke="#c6d0cb" stroke-width=".03"/></pattern></defs>'+
    '<rect width="14" height="10" fill="url(#tiles'+id+')" stroke="#849d97" stroke-width=".055"/>'+
    w.walls.map(p=>cell(p,'#29454e')).join('')+cell(w.start,'#b9e8d8')+cell(w.goal,'#f6c39d')+
    '<polyline points="'+r.route.map(coords).join(' ')+'" stroke="#718a91" stroke-width=".08" fill="none" stroke-dasharray=".18 .15"/>'+
    '<polyline id="trail'+id+'" stroke="'+color+'" stroke-width=".115" fill="none" stroke-linejoin="round"/>'+
    label(w.start,'S')+label(w.goal,'G')+
    '<g id="cart'+id+'"><rect x=".05" y=".05" width=".9" height=".9" rx=".09" fill="'+color+'" stroke="#102934" stroke-width=".03"/>'+
    '<path d="M.21 .3H.79M.21 .69H.79" stroke="white" stroke-width=".08"/><circle cx=".5" cy=".5" r=".085" fill="#fff2d1"/></g>'+
    '<path id="mark'+id+'" stroke="#ba3312" stroke-width=".14" d="M8.45 0h1.16"/></svg>'
  const out=$('out'+id)
  out.textContent=resultName(r)+' · '+r.seconds.toFixed(2)+' s'
  out.className=r.status
}
const xplot=i=>48+(i-140)*3.36
const yplot=v=>122-v*2.4
function plot(){
  const line=(r,color,width,dash='')=>'<polyline stroke="'+color+'" stroke-width="'+width+'" stroke-dasharray="'+dash+'" fill="none" points="'+
    r.trace.slice(140,261).map((p,i)=>xplot(i+140)+','+yplot(gap(p))).join(' ')+'"/>'
  const tick=v=>'<path d="M48 '+yplot(v)+'H452" stroke="'+(v?'#dae2df':'#b64716')+'" /><text x="40" y="'+(yplot(v)+4)+'" text-anchor="end">'+v+'</text>'
  const sec=i=>'<text x="'+xplot(i)+'" y="142" text-anchor="middle">'+time(i)+' s</text>'
  $('detail').innerHTML='<svg viewBox="0 0 480 148" role="img" aria-label="Clearance to top boundary in millimetres over time" font-size="12" fill="#51656b">'+
   '<text x="10" y="13">Top clearance (mm)</text><text x="281" y="13" fill="'+copper+'">12 cells/s</text><text x="370" y="13" fill="'+teal+'">'+chosen.speed+' cells/s</text>'+
   [0,10,20,30,40].map(tick).join('')+[140,170,200,230,260].map(sec).join('')+
   '<defs><clipPath id="window"><rect x="48" y="20" width="406" height="108"/></clipPath></defs><g clip-path="url(#window)">'+
   line(first,copper,4)+line(chosen,teal,2,'5 2')+'<path id="needle" d="M0 22 V126" stroke="#102934" stroke-dasharray="2 2"/>'+
   '<circle cx="'+xplot(contact)+'" cy="'+yplot(closest(first))+'" r="3.8" fill="'+copper+'"/></g></svg>'
}
function seek(i){
  frame=Math.min(last,Math.max(0,i))
  $('cursor').value=frame
  $('clock').textContent=time(frame)+' / '+time(last)+' s'
  $('needle').setAttribute('transform','translate('+xplot(frame)+' 0)')
  ;[first,chosen].forEach((r,id)=>{
    const j=Math.min(frame,r.trace.length-1),p=r.trace[j]
    $('cart'+id).setAttribute('transform','translate('+p.join(' ')+')')
    $('trail'+id).setAttribute('points',r.trace.slice(0,j+1).map(coords).join(' '))
    $('mark'+id).style.display=gap(p)<0?'':'none'
    $('time'+id).textContent=time(j)+' s · '+(j===r.trace.length-1?'stopped':'in motion')
    $('gap'+id).textContent='Top gap '+gap(p).toFixed(3)+' mm'
  })
}
function pause(){
  cancelAnimationFrame(animation)
  animation=0
  $('play').textContent='Play'
}
function tick(now){
  seek(Math.floor((now-start)*Number($('rate').value)/10))
  if(frame===last) pause()
  else animation=requestAnimationFrame(tick)
}
function play(){
  if(animation){pause();return}
  if(reset || frame===last) seek(0)
  reset=false
  start=performance.now()-frame*10/Number($('rate').value)
  $('play').textContent='Pause'
  animation=requestAnimationFrame(tick)
}
function choose(r){
  pause()
  chosen=r
  $('capTitle').textContent='Cap · '+r.speed+' cells/s'
  for(const button of $('speeds').children)button.setAttribute('aria-pressed',Number(button.dataset.speed)===r.speed)
  last=Math.max(contact,r.trace.length-1)
  $('cursor').max=last
  board(1,r,teal)
  plot()
  seek(contact)
  reset=true
  $('finding').textContent='Minimum top gap at '+r.speed+' cells/s was '+closest(r).toFixed(3)+' mm. Negative values indicate overlap.'
  $('result').textContent=r.speed+' cells/s · '+resultName(r)+' at '+r.seconds.toFixed(2)+' s · Peak '+r.peakSpeed.toFixed(2)+' cells/s'
}
$('speeds').innerHTML=sweep.slice(1).reverse().map(r=>'<button data-speed="'+r.speed+'" class="'+r.status+'">'+r.speed+'<small>'+resultName(r)+'</small></button>').join('')
$('speeds').onclick=e=>{
  const btn=e.target.closest('button')
  if(btn)choose(sweep.find(r=>r.speed===Number(btn.dataset.speed)))
}
$('cursor').oninput=()=>{pause();reset=false;seek(Number($('cursor').value))}
$('hit').onclick=()=>{pause();seek(contact);reset=frame===last}
$('play').onclick=play
$('rate').onchange=()=>{if(animation)start=performance.now()-frame*10/Number($('rate').value)}
$('depth').textContent=(-closest(first)).toFixed(3)+' mm'
$('peak').textContent=first.peakSpeed.toFixed(2)
const names={targeted:'Single edit',matched:'Matched edits',random:'Warehouse variation'}
$('bars').innerHTML=Object.entries(names).map(([key,name])=>{
  const {layouts,collisions,recoveries}=summary[key]
  return '<div class="bar"><b>'+name+'</b><span><i style="width:'+100*collisions/layouts+'%"></i></span><b>'+collisions+' / '+layouts+' collisions</b><b>'+recoveries+' resolved</b></div>'
}).join('')+'<p>The cap introduced '+Object.values(summary).reduce((n,s)=>n+s.regressions,0)+' new collisions across the three groups.</p>'
$('source').textContent=first.engine+' · Warehouse layout '+source.id+' · Episode '+source.episode+
  ' · Original evaluation seed '+source.seed+' · Diagnostic seeds '+report.seed+' and '+report.seed+'-matched. Each cell measures '+w.cell+' m. The cart is inset by 0.05 cells on each side.'
function save(name,type,raw){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([raw],{type}))
  a.download=name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
$('json').onclick=()=>save('failure-study.json','application/json',$('data').textContent)
$('csv').onclick=()=>{
  const lines=['group,id,edit,x,y,robot,cell_m,same_route,status_12,seconds_12,status_6,seconds_6,recovered']
  for(const [group,rows] of Object.entries(groups)) for(const {id,edit,world,sameRoute,before,after} of rows)
    lines.push([group,id,edit?.action,edit?.x,edit?.y,world.robot,world.cell,sameRoute,before.status,before.seconds,after.status,after.seconds,before.status==='collision' && after.status==='success'].join(','))
  save('failure-cases.csv','text/csv',lines.join('\r\n')+'\r\n')
}
board(0,first,copper)
choose(sweep.find(r=>r.speed===6))
