// The recorded monitor is independent of the generation form. Markers are
// projected from each camera calibration, in the native 512px image plane.
function benchIcon(key){
 const paths={target:'M9 4h-4a1 1 0 0 0-1 1v4m11-5h4a1 1 0 0 1 1 1v4M4 15v4a1 1 0 0 0 1 1h4m6 0h4a1 1 0 0 0 1-1v-4M8 12h8m-4-4v8',
  minus:'M5 12h14',shuffle:'M3 6h3c6 0 6 12 12 12h3m-3-3 3 3-3 3M3 18h3c2 0 3-1 4-3m4-6c1-2 2-3 4-3h3m-3-3 3 3-3 3'};
 return `<svg class="ic" viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`;
}
function bindCameraTools(example,key,ui){
 const frame=key.slice(0,11);
 for(const [i,edit] of ['base','critical_flip','nuisance_keep'].entries()){
  const cam=frame==='triplet-010'?'wrist':'exo';
  $('thumb'+i).src=ui.imageURL('angles/'+frame+'-'+edit+'/'+cam+'_rgb.webp');
 }
 const show=()=>{
  $('targets').setAttribute('aria-pressed',example.markers);
  for(const [i,pair] of markerCenters[key].entries()){
   $('overlay'+i).innerHTML=example.markers?pair.map(([x,y],k)=>
    `<span class="sight" aria-hidden="true" style="left:${x/5.12}%;top:${y/5.12}%"><b>${k?'B':'A'}</b></span>`).join(''):'';
  }
 };
 show();
 on('targets',()=>{example.markers=!example.markers;show()});
 on('benchZoom',()=>{
  const copy=$('frame0').closest('.frames').cloneNode(true);
  copy.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));
  modal('Set '+frame.slice(-3)+' · '+['Original','Physical change','Lighting change'][example.edit],copy.outerHTML,true);
 });
}
function enhanceSetup(panel){
 for(const [id,name] of [['coSets','scene sets'],['coHidden','hidden markers'],['coSeed','random seed']]){
  const input=$(id),label=input.parentElement;
  const shell=document.createElement('div'),wrap=document.createElement('div');
  wrap.className='stepInput';shell.className='field';label.replaceWith(shell);
  label.htmlFor=id;label.className='';shell.append(label,wrap);wrap.append(input);
  const action=(caption,svg,run)=>{
   const el=document.createElement('button');el.type='button';el.innerHTML=svg;
   el.title=caption;el.setAttribute('aria-label',caption);
   el.disabled=input.disabled;
   el.onclick=()=>{run();input.dispatchEvent(new Event('input',{bubbles:true}))};
   return el;
  };
  if(id==='coSeed'){
   wrap.classList.add('seedInput');
   wrap.append(action('Choose a new seed',benchIcon('shuffle'),()=>input.value=Math.floor(Math.random()*1000000)));
  }else{
   wrap.prepend(action('Fewer '+name,benchIcon('minus'),()=>input.stepDown()));
   wrap.append(action('More '+name,icon('plus'),()=>input.stepUp()));
  }
 }
 const openInvalid=()=>{
  const bad=panel.querySelector('.setup details input:invalid');
  if(bad)bad.closest('details').open=true;
 };
 panel.querySelector('.setup details').addEventListener('toggle',openInvalid);
}
function mountComparison(panel,ui){
 const models=[...judgeModels].sort((a,b)=>b.sets-a.sets);
 const groups=[...new Set(models[0].trials.map(t=>t.set).filter(Boolean))];
 const card=document.createElement('section');card.className='compareBench';
 const sets=(model,k)=>groups.map((group,i)=>{
  const n=model.trials.filter(t=>t.set===group&&t.hit).length;
  return `<button data-set="${i}" data-run-index="${k}" class="benchCell level${n}" aria-label="${esc(cameraFigures.name(model.id))} · ${group} · ${n} of 3 correct">${n}</button>`;
 }).join('');
 card.innerHTML=`<div class="row"><h2>Model comparison</h2>${btn('benchAudit','Judge report','doc')}</div>
 <p>Seed 42 · Correct answers per set of three · Select a cell to inspect the replies.</p>
 <div class="compareRows">${models.map((m,i)=>`<div class="compareLine"><strong>${esc(cameraFigures.name(m.id))}</strong><div>${sets(m,i)}</div><b>${m.sets}/12 <span>complete</span></b></div>`).join('')}</div>`;
 panel.append(card);on('benchAudit',()=>go('audit'));
 const label=x=>({A:'Orange',B:'Teal',SAME_WITHIN_25_MM:'Within 25 mm',CANNOT_DETERMINE:'Cannot tell'}[x]||'Invalid');
 for(const el of card.querySelectorAll('[data-set]'))el.onclick=()=>{
  const model=models[+el.dataset.runIndex],set=groups[+el.dataset.set];
  const trials=model.trials.filter(t=>t.set===set);
  modal(cameraFigures.name(model.id)+' · Set '+set.slice(-3),
   `<p>${trials[0].id.startsWith('triplet')?'Recorded camera pairs · First answer order':''}</p><div class="benchInspect">${trials.map(t=>`<div><h3>${({base:'Original',critical_flip:'Physical change',nuisance_keep:'Lighting change'})[t.variant]}</h3>
    <img src="${esc(ui.imageURL('pack40/'+t.id+'/camera.png'))}" alt="Room camera left, wrist camera right">
    ${info('Reference',label(t.ref))}<div class="${t.hit?'arHit':'arMiss'}">${info('Model',label(t.reply))}</div></div>`).join('')}</div>`,true);
 };
}
function rankModels(b){
 const board=document.createElement('section');
 board.className='rankBoard';
 const fields={accuracy:'Overall',sets:'Complete sets',revise:'Revise',preserve:'Preserve',abstain:'Abstain'};
 const hard=b===cameraBenchmarkHard;
 board.innerHTML=`<div class="row"><h2>Where models struggle</h2>${select('rankBy','Rank by',fields,'sets')}</div>
 <p class="diagIntro">${hard?'Gemini 3 Flash missed two height judgments. Sonnet 4.6 missed eight, yet correctly abstained on all 12 hidden scenes.':'Sonnet 4.6 and Opus 4.6 got all 45 wrist views right but missed 5 of 15 height judgments. Gemini 3 Flash passed all 70 scenes here and missed two on the separate <a href="#hard">hard test</a>.'}</p>
 <div id="rankRows" aria-live="polite"></div><p class="muted">A complete set requires the original, physical change and lighting change to be correct. Revise and preserve only include sets with a correct original. Missing replies count as misses.</p>`;
 $('gallery').before(board);
 const draw=()=>{
  const key=$('rankBy').value;
  const list=[...b.models].sort((a,c)=>c[key].hits/c[key].n-a[key].hits/a[key].n);
  const tasks={'wrist_horizontal_order':'Wrist order','world_height_order':'Height','occluded_world_height_order':'Hidden'};
  $('rankRows').innerHTML=`<div class="diagHead"><span>Model</span><span>${fields[key]}</span><span>Wrist order</span><span>Height</span><span>Hidden</span><span>All misses</span></div>`+list.map(m=>{
   const s=m[key], pct=s.n?Number((100*s.hits/s.n).toFixed(1)):null;
   const rank=list.findIndex(other=>other[key].hits*s.n===s.hits*other[key].n)+1;
   const cells=Object.entries(tasks).map(([route,label])=>{
    const t=m.byRoute.find(x=>x.route===route);
    if(!t?.n)return '<span>—</span>';
    return `<span class="diagCell ${t.hits===t.n?'clean':t.hits/t.n<.8?'weak':'mixed'}"><small>${label}</small>${t.hits}/${t.n}<em> right</em></span>`;
   }).join('');
   return `<div class="rankLine"><b><small>${rank}</small>${esc(cameraFigures.name(m.id))}</b><span class="diagMetric">${s.hits}/${s.n} <strong>${pct==null?'—':pct+'%'}</strong></span>${cells}<span class="diagMiss">${m.accuracy.n-m.accuracy.hits}/${m.accuracy.n} missed${m.invalid?'<small>'+m.invalid+' missing</small>':''}</span></div>`;
  }).join('');
 };
 $('rankBy').onchange=draw;draw();
}
function showLimits(){
 const {stress,repeat}=limitsData;
 const names={loom:'Cable 1',bus:'Cable 2',clamp:'Cable 3',clearance:'Clearance',holes:'Hole count'};
 const label=m=>esc(m.model.replace('gpt-','GPT‑').replace('-astra',' Astra').replace('-terra',' Terra'));
 const picture=q=>limitsImages[q.id]||'limits/'+q.id+'.png';
 const display=a=>a==='CANNOT_DETERMINE'?'Abstain':a;
 const variant={base:'Original',flip:'Answer changes',invariant:'Answer stays'};
 const root=$('gallery');
 root.innerHTML=`<section class="rankBoard">
 <div class="row"><h2>Cable tracing exposed the most errors</h2>${select('runOrder','Run',{first:'Original order',second:'Reverse order'},'first')}</div>
 <p class="diagIntro">GPT‑6.3 Astra missed two cable views on the first run and three different views on the repeat. It solved every clearance and counting case both times. GPT‑6.2 Astra solved all 15 twice.</p>
 <div id="limitsTable" aria-live="polite"></div>
 <p class="muted">Select a score to inspect the images and answers. All three agents passed the nine pilot images. The harder round used five sets of three related images, with one hidden connection. Each run used a fresh agent per model at medium effort. Order and run varied together.</p>
 <a class="btn" href="https://github.com/RHUDHRESH/physiologic-3d/tree/main/research/vision-limits" target="_blank" rel="noopener">Review raw answers and scoring</a></section>
 <section class="rankBoard" id="limitsInspector"></section>`;
 function inspect(model,task){
  const panel=$('limitsInspector');
  const cases=stress.cases.filter(c=>c.triplet===task);
  panel.innerHTML=`<h2>${names[task]} · ${label(model)}</h2><p>${esc(cases[0].prompt.split(' Reply with')[0])}</p>
  <div class="limitPictures">${cases.map(q=>`<div><h3>${variant[q.variant]}</h3><button aria-label="Enlarge ${variant[q.variant]}"><img src="${picture(q)}" alt="${names[task]}"></button>
  ${info('Reference',display(q.answer))}<div class="${q.answer===model.replies[q.id]?'arHit':'arMiss'}">${info('Reply',display(model.replies[q.id]))}</div></div>`).join('')}</div>`;
  panel.querySelectorAll('button').forEach((el,i)=>el.onclick=()=>modal(names[task]+' · '+variant[cases[i].variant],'<img style="display:block;margin:auto;width:min(100%,840px)" src="'+picture(cases[i])+'" alt="'+names[task]+'">',true));
 }
 function draw(){
  const models=$('runOrder').value==='first'?stress.models:repeat;
  $('limitsTable').innerHTML=`<div class="limitsHead"><span>Model</span>${Object.values(names).map(n=>'<span>'+n+'</span>').join('')}<span>Right</span><span>Full sets</span></div>`+
   models.map((m,i)=>`<div class="limitsRow"><b>${label(m)}</b>${Object.entries(names).map(([k,n])=>{
    const {hits,n:count}=m.tasks[k];
    return '<button class="'+(hits===count?'pass':'fail')+'" data-index="'+i+'" data-task="'+k+'" aria-label="'+label(m)+' '+n+' '+hits+' of '+count+' correct"><small>'+n+'</small>'+hits+'/'+count+'</button>'
   }).join('')}<strong>${m.hits}/${m.n}<small> right</small></strong><strong>${m.complete}/${m.sets}<small> sets</small></strong></div>`).join('');
  const buttons=$('limitsTable').querySelectorAll('button');
  for(const el of buttons)el.onclick=()=>{
   for(const other of buttons)other.setAttribute('aria-pressed',String(el===other));
   inspect(models[+el.dataset.index],el.dataset.task);
   if(el.matches(':focus'))$('limitsInspector').scrollIntoView({block:'nearest'});
  };
  ($('limitsTable').querySelector('.fail')||buttons[0]).click();
 }
 $('runOrder').onchange=draw;draw();
}
