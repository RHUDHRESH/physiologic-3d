const $=id=>document.getElementById(id),main=$('main'),dialog=$('dialog');
const paths={expand:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',chart:'M3 3v18h18M8 16v-5m5 5V5m5 11V8',camera:'M3 6h4l2-3h6l2 3h4v14H3z M16 13a4 4 0 1 0-8 0 4 4 0 0 0 8 0',sliders:'M3 7h5m4 0h9M3 17h10m4 0h4M8 4v6h4V4zM13 14v6h4v-6z',layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',db:'M3 6a9 3.5 0 1 0 18 0 9 3.5 0 1 0-18 0v12c0 5 18 5 18 0V6M3 12c0 5 18 5 18 0',device:'M2 4h20v13H2zM8 21h8m-4 0v-4',plus:'M12 4v16M4 12h16',more:'M5 12a1 1 0 1 0 0 .01M12 12a1 1 0 1 0 0 .01M19 12a1 1 0 1 0 0 .01',right:'m9 6 6 6-6 6',next:'M4 12h16m-7-7 7 7-7 7',edit:'M4 16 16 4q2-2 4 0t0 4L8 20l-5 1zm10-10 4 4',close:'M5 5l14 14M5 19 19 5',cube:'m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10',grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',rotate:'M20 10a8 8 0 1 0-2 8M20 4v6h-6',doc:'M5 3h10l4 4v14H5zM9 11h6m-6 5h6',download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',upload:'M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5',play:'m6 4 14 8-14 8z',back:'M20 12H4m7-7-7 7 7 7',check:'m4 12 5 5 11-11',lock:'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3',list:'M4 5h16M4 12h16M4 19h16'};
function icon(id){return '<svg class="ic" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[id]+'"/></svg>'}
document.querySelectorAll('[data-icon]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)));
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const btn=(id,label,ic='',cls='')=>'<button id="'+id+'" class="'+cls+'">'+(ic?icon(ic):'')+label+'</button>';
const tool=(id,label,ic)=>'<button id="'+id+'" title="'+label+'" aria-label="'+label+'">'+icon(ic)+'</button>';
const on=(id,fn)=>$(id).onclick=fn;
const field=(label,input)=>'<label class="field">'+label+input+'</label>';
const select=(id,label,options,value)=>field(label,'<select id="'+id+'">'+Object.entries(options).map(([key,text])=>'<option value="'+esc(key)+'"'+(key===value?' selected':'')+'>'+esc(text)+'</option>').join('')+'</select>');
const input=(id,label,value,min,max,step=1)=>field(label,'<input id="'+id+'" value="'+esc(value)+'" '+(min==null?'maxlength="'+max+'"':'type="number" min="'+min+'" max="'+max+'" step="'+step+'"')+'>');
const pair=(a,b)=>'<div class="pair">'+a+b+'</div>';
const info=(label,val)=>'<div class="row"><span>'+label+'</span><strong>'+esc(val)+'</strong></div>';
const num=x=>x.toLocaleString('en-US');
let toastTimer;
function report(text){
 if(dialog.open){$('notice').textContent=text;return}
 clearTimeout(toastTimer);$('toast').textContent=text;$('toast').hidden=false;
 toastTimer=setTimeout(()=>$('toast').hidden=true,6500)
}
function modal(title,body,wide=false,lock=false){
 dialog.className=wide?'wide':'';
 dialog.innerHTML='<div class="dialogtop row"><h2 id="dialogTitle">'+esc(title)+'</h2>'+(lock?'':tool('close','Close','close'))+'</div><div class="pad stack">'+body+'<div role="alert" id="notice"></div></div>';
 dialog.oncancel=e=>{if(lock)e.preventDefault()};
 if(!lock)on('close',()=>dialog.close());
 if(!dialog.open)dialog.showModal()
}
function heading(title,sub,actions,extra=''){
 return '<div class="title"><div><div class="line"><h1>'+esc(title)+'</h1>'+extra+'</div>'+(sub?'<p class="sub">'+esc(sub)+'</p>':'')+'</div><div class="actions">'+actions+'</div></div>'
}
function rangeRow(id,label,min,max,value,unit=''){
 return '<label class="dial"><span>'+label+'</span><output id="'+id+'Value">'+esc(value)+unit+'</output><input aria-label="'+label+'" id="'+id+'" type="range" min="'+min+'" max="'+max+'" step="1" value="'+value+'"></label>'
}
function saveBlob(name,data,type='application/octet-stream'){
 const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');
 a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)
}
const lab=sensorLab();
const routes={generate:'order',settings:'sensors',results:'results',data:'study',hard:'hard',limits:'limits',loop:'follow-up',arena:'arena',editor:'editor',stress:'stress',audit:'audit'};
const titles=['Model accuracy against simple rules','Accuracy by model and confidence interval','Misses by task and difficulty','How accuracy changes with difficulty','Confidence calibration by model','Can confidence flag a wrong answer?','Response time vs. accuracy','Agreement between model predictions'];
function gallery(dest){
 const hard=dest==='hard',loop=dest==='loop',b=hard?cameraBenchmarkHard:cameraBenchmark;
 const tabs=[['results','Benchmark'],['hard','Hard cases'],['limits','GPT vision tests'],['loop','Failure follow-up'],['data','40-scene study']];
 const summary=dest==='limits'?'Three direct agents tested on synthetic inspection tasks. These runs are separate from the camera studies.':loop?'See how a missed question became a new set of tests.':
  'Recorded results from '+b.models.length+' models on '+b.scenes+' scenes'+(hard?' at the hardest difficulty with closely matched colours.':' across '+b.tiers.length+' difficulty levels.');
 const packet=location.protocol==='file:'?'<a class="btn" href="../showcase/PhysioLogic-3D-study-packet.pdf" target="_blank" rel="noopener">'+icon('doc')+'Study packet</a>':'<a class="btn" href="report.html">'+icon('doc')+'Findings &amp; figures</a>';
 main.innerHTML=heading('Benchmark results',summary,packet+(loop||dest==='limits'?'':btn('methods','Study details','list'))+btn('openAudit','Judge report','doc','primary'))+
  '<div class="resultTabs">'+tabs.map(([k,v])=>'<button id="tab-'+k+'" aria-pressed="'+(k===dest)+'">'+v+'</button>').join('')+'</div><div id="gallery"></div>';
 for(const [k] of tabs)on('tab-'+k,()=>go(k));
 on('openAudit',()=>go('audit'));
 if(dest==='limits'){showLimits();return}
 if(loop){$('gallery').innerHTML='<style>'+cameraLoopView.css+'</style>'+cameraLoopView.html(cameraLoop);return}
 rankModels(b);
 const extra=(b.repeat||[]).map(r=>'<p>'+esc(cameraFigures.name(r.id))+' gave the same reply on '+r.same+' of '+r.n+' scenes on a second run.</p>').join('');
 on('methods',()=>modal('Study details',cameraFigures.header(b)+extra+'<p>Figures use saved model replies. Results for a batch you create stay with that batch.</p>',true));
 const figs=[cameraFigures.credibility,cameraFigures.leaderboard,cameraFigures.heatmap,cameraFigures.difficulty,cameraFigures.calibration,cameraFigures.roc,cameraFigures.speed,cameraFigures.agreement];
 const cards=[2,3,0,5,4,1,7,6].map(index=>{
  const fn=figs[index];
  const el=document.createElement('div');
  el.innerHTML=fn(b).replaceAll('cfHatch','cfHatch'+index);
  const title=titles[index];
  return {title,plot:el.querySelector('svg')?.outerHTML||'',finding:el.querySelector('figcaption b+b')?.textContent||'',html:el.innerHTML.replaceAll('cfHatch','fullHatch')};
 });
 $('gallery').className='chartGrid';
 $('gallery').innerHTML=cards.map(({title,plot,finding},i)=>'<article class="chartCard"><button id="figure'+i+'" aria-label="Expand '+esc(title)+'"><span>'+esc(title)+icon('expand')+'</span><div class="plot">'+plot+'</div></button><p>'+esc(finding)+'</p></article>').join('');
 function show(i){
  const card=cards[i];
  modal(card.title,'<div class="galleryFull">'+card.html+'</div><div class="row">'+btn('previous','Previous')+'<span>'+(i+1)+' / '+cards.length+'</span>'+btn('saveFigure','Save SVG','download')+btn('next','Next')+'</div>',true);
  dialog.scrollTop=0;
  on('saveFigure',()=>{
   const svg=dialog.querySelector('.cfFig svg').cloneNode(true);
   const {width,height}=svg.viewBox.baseVal;
   svg.setAttribute('width',width);
   svg.setAttribute('height',height);
   svg.style.fontFamily='Arial, sans-serif';
   svg.style.backgroundColor='white';
   saveBlob((hard?'hard-':'benchmark-')+card.title.toLowerCase().replace(/[^a-z]+/g,'-')+'.svg',new XMLSerializer().serializeToString(svg),'image/svg+xml')
  });
  on('previous',()=>show((i+cards.length-1)%cards.length));on('next',()=>show((i+1)%cards.length));
  dialog.onkeydown=e=>{if(e.key==='ArrowLeft')$('previous').click();if(e.key==='ArrowRight')$('next').click()};
  dialog.onclose=()=>{dialog.onkeydown=null};
  $('close').focus({preventScroll:true})
 }
 cards.forEach((_,i)=>on('figure'+i,()=>show(i)))
}
function go(dest,push=true){
 if(dialog.open)dialog.close();
 const inArena=['arena','editor','stress'].includes(dest);
 const active=inArena?'arena':['generate','settings'].includes(dest)?dest:'results';
 for(const item of document.querySelectorAll('nav button')){
  item.classList.toggle('active',item.id===active);
  if(item.id===active)item.setAttribute('aria-current','page');else item.removeAttribute('aria-current')
 }
 if(push&&location.hash!=='#'+routes[dest])history.pushState(null,'','#'+routes[dest]);
 const page=inArena?'Arena':$(active).textContent;
 document.title=page+' · PhysioLogic 3D';
 $('coArena').setAttribute('aria-pressed',String(inArena));
 $('crumb').innerHTML=(dest==='data'?btn('backGallery','All results'):'')+
  (inArena?btn('leaveArena','Exit arena'):active!=='generate'&&cameraOrder.order?btn('currentBatch','View current batch','layers'):'');
 if(inArena)on('leaveArena',()=>go('generate'));
 if($('backGallery'))on('backGallery',()=>go('results'));
 if($('currentBatch'))on('currentBatch',()=>{
  cameraOrder.editing=false;go('generate');$(active==='settings'?'coSets':'coModel')?.scrollIntoView({block:'center'})
 });
 if(dest==='audit'){
  main.innerHTML='<div class="row" style="margin-bottom:16px">'+btn('auditBack','All results','back')+btn('auditSave','Save report','download')+'</div>'+
    judgeReport.slice(judgeReport.indexOf('<article'),judgeReport.lastIndexOf('</article>')+10);
  on('auditBack',()=>go('results'));
  on('auditSave',()=>saveBlob('Vision-Audit.html',judgeReport,'text/html;charset=utf-8'));
 }
 else if(['results','hard','loop','limits'].includes(dest))gallery(dest);
 else lab.render(dest);
 window.scrollTo(0,0)
}
function openRoute(){
 const start=document.body.dataset.start==='arena'?'arena':'generate';
 go(Object.keys(routes).find(k=>location.hash==='#'+routes[k])||start,false)
}
$('benchMode').textContent=location.protocol==='file:'?'Offline':'MuJoCo';
on('coArena',()=>go('arena'));
for(const id of ['generate','settings','results'])on(id,()=>go(id));
on('present',()=>{
 const active=document.body.classList.toggle('presenting');
 $('present').setAttribute('aria-pressed',active);
 $('present').innerHTML=icon('expand')+(active?'Exit presentation':'Present')
});
addEventListener('keydown',e=>{if(e.key==='Escape'&&!dialog.open&&document.body.classList.contains('presenting'))$('present').click()});
addEventListener('hashchange',openRoute);
openRoute();
