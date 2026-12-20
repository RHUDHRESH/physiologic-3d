// Paper-style evaluation figures for the recorded robot camera benchmark. Pure functions: the object returned by
// camera-bench.mjs summarize() in, HTML/SVG text out. Every number drawn comes from that summary; nothing is simulated.
// Colours follow the model, by its position in one fixed list, so a model keeps its colour in every figure.
const cameraFigures=(()=>{
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
 const ORDER=['gemini-3-flash-preview','claude-sonnet-5-5','gemini-3.1-pro-preview','claude-sonnet-4-6','claude-haiku-4-5-20251001','claude-opus-4-6','claude-haiku-5-5'];
 const NAMES={'gemini-3-flash-preview':'Gemini 3 Flash','claude-sonnet-5-5':'Claude Sonnet 5.5','gemini-3.1-pro-preview':'Gemini 3.1 Pro','claude-sonnet-4-6':'Claude Sonnet 4.6','claude-haiku-4-5-20251001':'Claude Haiku 4.5','claude-opus-4-6':'Claude Opus 4.6','claude-haiku-5-5':'Claude Haiku 5.5'};
 const SHORT={'gemini-3-flash-preview':'Gemini 3 Flash','claude-sonnet-5-5':'Sonnet 5.5','gemini-3.1-pro-preview':'Gemini 3.1 Pro','claude-sonnet-4-6':'Sonnet 4.6','claude-haiku-4-5-20251001':'Haiku 4.5','claude-opus-4-6':'Opus 4.6','claude-haiku-5-5':'Haiku 5.5'};
 const PALETTE=['#257de0','#f47230','#00b894','#f2a600','#ee7fac','#008a17','#6a4ce2'];
 const RAMP=['#cce3fd','#9dc8f7','#6aabf1','#338ced','#2370cd','#1757ac','#0e3d7e'];
 const GRID='#e7e7e7',AXIS='#c2c2c2',SUB='#666666',INK='#191919',SPINE='#333333',SPARE='#8f8f8f',BASE='#c4c4c4',NA='#f0f0f0';
 const VARIANT={base:'Original',critical_flip:'Physical',nuisance_keep:'Lighting',unanswerable_occluded:'Hidden'};
 const f=n=>Math.round(n*10)/10;
 const name=id=>NAMES[id]||String(id);
 const short=id=>SHORT[id]||(String(id).length>14?String(id).slice(0,13)+'…':String(id));
 const pct=x=>x==null?'n/a':Math.round(100*x)+'%';
 const dec=x=>x==null?'n/a':(+x).toFixed(2);
 const secs=ms=>ms==null?'n/a':(ms/1000).toFixed(1)+' s';
 const tw=(s,px=11,bold)=>String(s).length*px*(bold?0.62:0.57);
 const clip=(s,room,bold)=>{s=String(s);if(tw(s,11,bold)<=room)return s;let n=Math.max(1,Math.floor(room/(11*(bold?0.62:0.57)))-1);return s.slice(0,n)+'…'};
 const fixed=o=>o&&Array.isArray(o.models)&&o.models.length?o.models:ORDER;
 const colorOf=(id,o)=>{const i=fixed(o).indexOf(id);return i>=0&&i<PALETTE.length?PALETTE[i]:SPARE};
 const wilson=(h,n)=>{if(!n)return null;const z=1.959964,p=h/n,d=1+z*z/n,m=(p+z*z/(2*n))/d,w=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;return [Math.max(0,m-w),Math.min(1,m+w)]};
 const all=s=>s&&Array.isArray(s.models)?s.models:[];
 const ranked=(s,o)=>{const lst=fixed(o),ix=id=>{const i=lst.indexOf(id);return i<0?1e3:i};return [...all(s)].sort((a,b)=>(b.accuracy.rate??-1)-(a.accuracy.rate??-1)||b.accuracy.hits-a.accuracy.hits||ix(a.id)-ix(b.id)||(a.id<b.id?-1:1))};
 const seed=s=>s&&s.settings&&s.settings.seed!=null?'seed '+s.settings.seed+'; ':'';
 const list=xs=>xs.length<3?xs.join(' and '):xs.slice(0,-1).join(', ')+' and '+xs[xs.length-1];
 // SVG primitives. Grid first, data next, spines last.
 const svg=(w,h,label,body)=>'<svg class="cfSvg" role="img" aria-label="'+esc(label)+'" viewBox="0 0 '+f(w)+' '+f(h)+'" width="100%" font-size="11" style="font-family:inherit">'+body+'</svg>';
 const T=(x,y,s,o={})=>'<text x="'+f(x)+'" y="'+f(y)+'"'+(o.a?' text-anchor="'+o.a+'"':'')+' fill="'+(o.c||INK)+'"'+(o.w?' font-weight="'+o.w+'"':'')+(o.s?' font-size="'+o.s+'"':'')+(o.r!=null?' transform="rotate('+o.r+' '+f(x)+' '+f(y)+')"':'')+'>'+esc(s)+'</text>';
 const L=(x1,y1,x2,y2,c,w=1,dash)=>'<line x1="'+f(x1)+'" y1="'+f(y1)+'" x2="'+f(x2)+'" y2="'+f(y2)+'" stroke="'+c+'" stroke-width="'+w+'"'+(dash?' stroke-dasharray="'+dash+'"':'')+'/>';
 const R=(x,y,w,h,fill,extra='')=>'<rect x="'+f(x)+'" y="'+f(y)+'" width="'+f(Math.max(0,w))+'" height="'+f(Math.max(0,h))+'" fill="'+fill+'"'+extra+'/>';
 const tip=s=>'<title>'+esc(s)+'</title>';
 const dot=(x,y,r,c)=>'<circle cx="'+f(x)+'" cy="'+f(y)+'" r="'+f(r)+'" fill="'+c+'" stroke="#fff" stroke-width="2"/>';
 const spines=(x,y,w,h)=>R(x,y,w,h,'none',' stroke="'+SPINE+'" stroke-width="1"');
 const gridX=(ticks,x,y0,y1,fmt)=>ticks.map(v=>L(x(v),y0,x(v),y1,GRID)+L(x(v),y1,x(v),y1+4,SPINE)+T(x(v),y1+15,fmt(v),{a:'middle'})).join('');
 const gridY=(ticks,y,x0,x1,fmt)=>ticks.map(v=>L(x0,y(v),x1,y(v),GRID)+L(x0-4,y(v),x0,y(v),SPINE)+T(x0-7,y(v)+4,fmt(v),{a:'end'})).join('');
 // A bar rounded 4px at its data end only, anchored at x0.
 const hbar=(x0,y,w,h,c)=>{if(w<=0.5)return '';const r=Math.min(4,w,h/2);return '<path d="M'+f(x0)+' '+f(y)+'H'+f(x0+w-r)+'Q'+f(x0+w)+' '+f(y)+' '+f(x0+w)+' '+f(y+r)+'V'+f(y+h-r)+'Q'+f(x0+w)+' '+f(y+h)+' '+f(x0+w-r)+' '+f(y+h)+'H'+f(x0)+'Z" fill="'+c+'"/>'};
 // Legends: a framed box inside the plot where it covers no data, otherwise a framed row below the plot.
 const swatch=(it,x,y)=>it.kind==='rect'?R(x,y-5,16,10,it.color,' rx="2"'):L(x,y,x+16,y,it.color,2)+(it.kind==='dot'?'<circle cx="'+f(x+8)+'" cy="'+f(y)+'" r="3.5" fill="'+it.color+'" stroke="#fff" stroke-width="1.5"/>':'');
 const stackSize=items=>({w:34+Math.max(...items.map(i=>tw(i.label))),h:items.length*15+8});
 const stack=(x,y,items)=>{const {w,h}=stackSize(items);let g=R(x,y,w,h,'#fff',' fill-opacity="0.94" stroke="#bdbdbd" rx="2"');items.forEach((it,i)=>{const yy=y+12+i*15;g+=swatch(it,x+8,yy-4)+T(x+30,yy,it.label)});return g};
 const flow=(cx,y,maxW,items)=>{
  const rows=[[]];let used=0;
  for(const it of items){const w=24+tw(it.label)+14;if(used+w>maxW-12&&rows[rows.length-1].length){rows.push([]);used=0}rows[rows.length-1].push({it,w});used+=w}
  const bw=Math.min(maxW,12+Math.max(...rows.map(r=>r.reduce((a,c)=>a+c.w,0)))),h=rows.length*15+8,x=cx-bw/2;
  let g=R(x,y,bw,h,'#fff',' stroke="#bdbdbd" rx="2"');
  rows.forEach((r,i)=>{let px=x+8;for(const {it,w} of r){g+=swatch(it,px,y+8+i*15)+T(px+22,y+12+i*15,it.label);px+=w}});
  return {h,svg:g};
 };
 const spot=(box,w,h,pts)=>{
  const p=6,c=[[box.x+box.w-w-p,box.y+box.h-h-p],[box.x+box.w-w-p,box.y+p],[box.x+p,box.y+box.h-h-p],[box.x+p,box.y+p],[box.x+(box.w-w)/2,box.y+box.h-h-p],[box.x+(box.w-w)/2,box.y+p]];
  let best=null;
  for(const [x,y] of c){const hit=pts.filter(q=>q.x>=x-5&&q.x<=x+w+5&&q.y>=y-5&&q.y<=y+h+5).length;if(!best||hit<best.hit)best={x,y,hit}}
  return w<box.w-12&&h<box.h-12&&best.hit===0?best:null;
 };
 const sample=pts=>{const out=[];for(let i=0;i<pts.length;i++){out.push(pts[i]);if(i)for(let k=1;k<10;k++)out.push({x:pts[i-1].x+(pts[i].x-pts[i-1].x)*k/10,y:pts[i-1].y+(pts[i].y-pts[i-1].y)*k/10})}return out};
 const ramp=v=>RAMP[Math.max(0,Math.min(6,Math.floor(v*7)))];
 const inkOn=v=>Math.min(6,Math.floor(v*7))<3?INK:'#fff';
 const colourBar=(x,y,h,label)=>{
  let g='';RAMP.forEach((c,i)=>{g+=R(x,y+h*(1-(i+1)/7),14,h/7+0.3,c)});
  g+=spines(x,y,14,h);
  for(const v of [0,.2,.4,.6,.8,1])g+=L(x+14,y+h*(1-v),x+18,y+h*(1-v),SPINE)+T(x+21,y+h*(1-v)+4,v.toFixed(1));
  return g+T(x+52,y+h/2,label,{a:'middle',r:90});
 };
 const figure=(n,title,body,finding,method,cls)=>'<figure class="cfFig'+(cls?' '+cls:'')+'"><div class="cfTitle">'+esc(title)+'</div>'+body+'<figcaption><b>Figure '+n+'.</b> <b>'+esc(finding)+'</b> <span>'+esc(method)+'</span></figcaption></figure>';
 const waiting=(n,title,cls)=>figure(n,title,'<p class="cfNote">No model has a recorded reply yet.</p>','Waiting for the first model.','Figures fill in from the recorded file as each model finishes.',cls);
 // Baselines: recorded runs with ids "baseline:*" (summary.references) plus the uniform-guess expectation (summary.random).
 // Always grey, hatched and dash-outlined; never a model colour; never in calibration, ROC, latency or agreement.
 const REFNAME={'baseline:colour-rule':'Colour-threshold rule','baseline:text-only':'Text only','baseline:colour-rule-names':'Colour rule + names','baseline:random':'Random guess'};
 const refs=s=>s&&Array.isArray(s.references)?s.references:[];
 const refName=r=>r.id==='baseline:constant'?'Always “'+((r.replies||[]).filter(x=>x!=null)[0]??'?')+'”':REFNAME[r.id]||String(r.id).replace(/^baseline:/,'');
 const constantRef=s=>refs(s).find(r=>r.id==='baseline:constant');
 const complete=ms=>ms.filter(m=>!m.partial);
 const HATCH='<defs><pattern id="cfHatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#e4e4e4"/><line x1="0" y1="0" x2="0" y2="5" stroke="#9c9c9c" stroke-width="1.6"/></pattern></defs>';
 const hatchBar=(x0,y,w,h)=>w<=0.5?'':R(x0,y,w,h,'url(#cfHatch)',' stroke="#7a7a7a" stroke-width="1" stroke-dasharray="3 2"');
 const VERDICT={clear:'clears',overlaps:'overlaps',below:'below'};
 const counts=s=>{const v=s&&s.variants||{},tiers=s&&s.tiers&&s.tiers.length?s.tiers.length:(s&&s.settings&&s.settings.tiers||[]).length||1;return {base:v.base||0,hidden:v.unanswerable_occluded||0,perTier:Math.round((v.base||0)/tiers),scenes:s&&s.scenes||0}};

 // Figure 0: benchmark credibility. Models against simple baselines (A), per-model test table (B), and what the order can
 // and cannot tell you (C), every line generated from the summary.
 function credibility(s,o={}){
  const ms=ranked(s,o),c=counts(s),R0=refs(s),rnd=s&&s.random,best=s&&s.bestBaseline,cov=s&&s.coverage||{};
  const title='Benchmark credibility: models against simple baselines ('+seed(s)+'n = '+c.scenes+' scenes; Wilson 95% intervals)';
  if(!ms.length&&!R0.length)return waiting(0,title,'cfWide');
  const rows=[...ms.map(m=>({id:m.id,label:name(m.id)+(m.partial?' (partial)':''),kind:'model',a:m.accuracy,color:colorOf(m.id,o),partial:m.partial})),
   ...R0.map(r=>({id:r.id,label:refName(r),kind:'baseline',a:r.accuracy,partial:r.partial})),
   ...(rnd&&rnd.rate!=null?[{id:'baseline:random',label:'Random guess (expected)',kind:'expected',a:{rate:rnd.rate,hits:rnd.expectedHits,n:rnd.n}}]:[])]
   .sort((p,q)=>(q.a.rate??-1)-(p.a.rate??-1)||(p.kind==='model'?0:1)-(q.kind==='model'?0:1));
  const W=560,Lx=176,top=22,step=21,bh=12,fw=W-10-Lx,dw=fw-92,fh=rows.length*step+8,H=top+fh+40,x=v=>Lx+dw*v;
  let g=HATCH+gridX([0,.2,.4,.6,.8,1],x,top,top+fh,v=>Math.round(v*100)+'%');
  rows.forEach((r,i)=>{
   const y=top+6+i*step,p=r.a,isRef=r.kind!=='model';
   let e=(r.kind==='model'?R(Lx-16,y+1,10,10,r.color,' rx="2"'):R(Lx-16,y+1,10,10,'url(#cfHatch)',' stroke="#7a7a7a" stroke-dasharray="2 1.5" rx="2"'))+T(Lx-22,y+bh-1,clip(r.label,Lx-28,!isRef),{a:'end',c:isRef?SUB:INK,w:isRef?null:600});
   if(r.kind==='expected')e+=R(x(0),y,dw*p.rate,bh,'none',' stroke="#7a7a7a" stroke-width="1.2" stroke-dasharray="4 3"')+L(x(p.rate),y-2,x(p.rate),y+bh+2,SUB,2);
   else e+=isRef?hatchBar(x(0),y,dw*(p.rate||0),bh):hbar(x(0),y,dw*(p.rate||0),bh,r.color);
   if(p.lo!=null&&r.kind!=='expected')e+=L(x(p.lo),y+bh/2,x(p.hi),y+bh/2,INK,1.2)+L(x(p.lo),y+2,x(p.lo),y+bh-2,INK,1.2)+L(x(p.hi),y+2,x(p.hi),y+bh-2,INK,1.2);
   const lab=r.kind==='expected'?pct(p.rate)+' expected':pct(p.rate),sub=r.kind==='expected'?' '+(+p.hits).toFixed(1)+'/'+p.n:' '+p.hits+'/'+p.n;
   e+='<text x="'+f(Math.max(x(p.rate||0),x(p.hi??p.rate??0))+5)+'" y="'+f(y+bh-1)+'" fill="'+INK+'"><tspan font-weight="600">'+esc(lab)+'</tspan><tspan fill="'+SUB+'">'+esc(sub)+'</tspan></text>';
   e+=R(Lx,y-4,fw,step,'transparent');
   const t=r.kind==='expected'?r.label+': 1 / number of listed choices per scene, summed = '+(+p.hits).toFixed(2)+' of '+p.n+' = '+pct(p.rate)+' (an expectation, no interval)':r.label+': '+p.hits+'/'+p.n+' right = '+pct(p.rate)+' (Wilson 95% CI '+pct(p.lo)+'–'+pct(p.hi)+')'+(r.partial?'; run incomplete, left out of every ranking sentence':'');
   g+='<g>'+tip(t)+e+'</g>';
  });
  if(best&&best.rate!=null){const bx=x(best.rate),bn=best.id==='baseline:random'?'Random guess':refName(R0.find(r=>r.id===best.id)||{id:best.id});
   g+=L(bx,top,bx,top+fh,INK,1.3,'5 3')+T(Math.min(bx,Lx+fw-4),top-7,'best baseline: '+bn+' '+pct(best.rate),{a:bx>Lx+fw*0.6?'end':'middle',w:600,s:10.5})}
  g+=spines(Lx,top,fw,fh)+T(x(.5),top+fh+32,'Share of all scenes right (bar) with Wilson 95% interval (whisker)',{a:'middle'});
  const chart=svg(W,H,'Horizontal bars: overall share right for each model and each simple baseline on one axis, sorted, with 95% intervals and a line at the best baseline',g);
  // B. Table.
  const cell=(p,what)=>!p||!p.n?'<td title="'+esc(what+': nothing to count')+'">n/a</td>':'<td title="'+esc(what+': '+p.hits+'/'+p.n+' (Wilson 95% CI '+pct(p.lo)+'–'+pct(p.hi)+')')+'">'+pct(p.rate)+' <small>'+p.hits+'/'+p.n+'</small></td>';
  const mrow=m=>'<tr><th scope="row"><i class="cfSw" style="background:'+colorOf(m.id,o)+'"></i>'+esc(name(m.id))+(m.partial?' <small>partial</small>':'')+'</th>'+
   '<td'+(m.invalid?' class="cfWarn"':'')+' title="'+esc(m.valid+' valid replies, '+m.invalid+' empty, cut off or not a listed choice, of '+m.answered)+'">'+m.valid+' / '+m.invalid+'</td>'+
   cell(m.revise,'Revise')+cell(m.preserve,'Preserve')+cell(m.abstain,'Abstain')+cell(m.sets,'All three right')+
   '<td class="cfV cfV-'+esc(m.vsBest||'na')+'" title="'+esc(m.vsBest?'Model '+pct(m.accuracy.lo)+'–'+pct(m.accuracy.hi)+' against best baseline '+(best.lo!=null?pct(best.lo)+'–'+pct(best.hi):pct(best.rate)+' (expectation)'):'not computed')+'">'+esc(m.vsBest?VERDICT[m.vsBest]:'n/a')+'</td></tr>';
  const rrow=r=>'<tr class="cfBase"><th scope="row"><i class="cfSw cfSwH"></i>'+esc(refName(r))+'</th><td title="'+esc(r.valid+' valid, '+r.invalid+' invalid')+'">'+r.valid+' / '+r.invalid+'</td>'+cell(r.revise,'Revise')+cell(r.preserve,'Preserve')+cell(r.abstain,'Abstain')+cell(r.sets,'All three right')+'<td>'+(best&&best.id===r.id?'best baseline':'baseline')+'</td></tr>';
  const tab='<div class="cfScroll"><table class="cfTab"><thead><tr><th>Run</th><th>Valid / invalid</th><th>Revise</th><th>Preserve</th><th>Abstain</th><th>3/3 sets</th><th>vs best baseline</th></tr></thead><tbody>'+ms.map(mrow).join('')+R0.map(rrow).join('')+'</tbody></table></div>';
  // C. What this order can and cannot tell you.
  const done=complete(ms),lead=done[0],col=R0.find(r=>r.id==='baseline:colour-rule'),con=constantRef(s),txt=R0.find(r=>r.id==='baseline:text-only'),items=[];
  if(lead){const same=done.filter(m=>m!==lead&&m.accuracy.hi>=lead.accuracy.lo);
   items.push(same.length?'Statistically indistinguishable from the leader '+name(lead.id)+' ('+lead.accuracy.hits+'/'+lead.accuracy.n+'): '+list(same.map(m=>name(m.id)+' ('+m.accuracy.hits+'/'+m.accuracy.n+')'))+' — their 95% intervals overlap, so this order cannot rank them.':name(lead.id)+' ('+lead.accuracy.hits+'/'+lead.accuracy.n+') is separated from every other complete run by non-overlapping 95% intervals.')}
  const col2=R0.find(r=>r.id==='baseline:colour-rule-names');
  if(col&&col2)items.push('The fixed colour rule (orange and teal thresholds) scores '+col.accuracy.hits+' of '+col.accuracy.n+' here because the marker colours changed. The same rule reading the two colour names from the question scores '+col2.accuracy.hits+' of '+col2.accuracy.n+' ('+pct(col2.accuracy.rate)+'), so colour is still a shortcut: the order does not require semantic vision.');
  else if(col)items.push('A colour-threshold rule (about 20 lines: threshold the orange and teal pixels, compare centroids; no learning) scores '+col.accuracy.hits+' of '+col.accuracy.n+' ('+pct(col.accuracy.rate)+'), so the order does not require semantic vision; it tests whether a model reads marker positions reliably.');
  if(con)items.push('A constant answer cannot pass Revise or the set rate: '+refName(con)+' scores '+con.accuracy.hits+'/'+con.accuracy.n+' overall and '+(con.preserve.n?con.preserve.hits+'/'+con.preserve.n+' Preserve':'n/a Preserve')+', but Revise '+(con.revise.n?con.revise.hits+'/'+con.revise.n:'n/a')+' and all-three-right sets '+con.sets.hits+'/'+con.sets.n+'.'+(txt?' The text-only baseline (best fixed reply per question wording, fitted on the key) reaches '+txt.accuracy.hits+'/'+txt.accuracy.n+', Revise '+(txt.revise.n?txt.revise.hits+'/'+txt.revise.n:'n/a')+', sets '+txt.sets.hits+'/'+txt.sets.n+'.':''));
  const ans=cov.answers||{},never=((s&&s.baselines)||[]).map(b=>b.reply).filter(k=>!ans[k]),tot=Object.values(ans).reduce((a,v)=>a+v,0),topA=Object.entries(ans).sort((p,q)=>q[1]-p[1])[0];
  if(topA)items.push('Answer imbalance: '+Object.entries(ans).map(([k,v])=>k+' '+v).join(', ')+(never.length?'; never the answer: '+never.join(', '):'')+'. The commonest answer alone is '+pct(topA[1]/tot)+(rnd&&rnd.rate!=null?'; uniform guessing is expected to score '+pct(rnd.rate)+' ('+(+rnd.expectedHits).toFixed(1)+' of '+rnd.n+')':'')+'.');
  if(cov.tiers&&cov.tiers.length)items.push('Parameter coverage: scenes per tier '+cov.tiers.map(t=>'T'+t.tier+' '+t.scenes).join(', ')+'; per question wording '+(cov.questions||[]).map(q=>q.question+' '+q.scenes+' ('+q.routes.join(', ')+')').join('; ')+'. Each tier cell holds few scenes, so per-slice differences are indicative only.');
  const a=s&&s.audit||{},gen=s&&s.generation||{},facts=[];
  if(a.checksPassed!=null)facts.push(a.checksPassed+' generation checks passed, '+a.checksFailed+' failed');
  if(a.mutationTotal!=null)facts.push(a.mutationKilled+' of '+a.mutationTotal+' planted mistakes caught by the checker');
  if(gen.accepted!=null)facts.push(gen.accepted+' of '+gen.attempts+' render attempts accepted');
  if(gen.rendererSeconds!=null&&c.scenes)facts.push('renderer '+gen.rendererSeconds.toFixed(1)+' s for '+c.scenes+' scenes = '+Math.round(c.scenes/gen.rendererSeconds*60)+' scenes per minute');
  if(facts.length)items.push('Generation: '+facts.join('; ')+'.');
  const rep=(s&&s.repeat||[]).filter(r=>r.n);
  if(rep.length)items.push('Repeat runs: '+list(rep.map(r=>name(r.id)+' gave the same reply on '+r.same+' of '+r.n+' scenes'))+'.');
  const part=ms.filter(m=>m.partial);
  if(part.length)items.push('Incomplete runs are left out of every ranking sentence: '+list(part.map(m=>name(m.id)+' ('+m.answered+'/'+c.scenes+')'))+'.');
  items.push('Cost per valid evaluation: not recorded — token usage was not logged by the collector, so no cost is estimated.');
  const panel='<ul class="cfCan">'+items.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul>';
  // Finding sentence.
  const v=k=>done.filter(m=>m.vsBest===k),bn=best?(best.id==='baseline:random'?'random guessing':refName(R0.find(r=>r.id===best.id)||{id:best.id})):'';
  let finding=!best?'No baseline recorded yet':!done.length?'No complete model run yet':v('clear').length===done.length?'Every complete model clears the best baseline ('+bn+', '+pct(best.rate)+')':
   (v('clear').length?list(v('clear').map(m=>name(m.id)))+' clear'+(v('clear').length===1?'s':'')+' the best baseline':'No model’s 95% interval clears the best baseline')+': '+bn+' scores '+pct(best.rate)+(best.hits!=null?' ('+best.hits+'/'+best.n+')':'')+'; '+v('overlaps').length+' of '+done.length+' complete models overlap it'+(v('below').length?' and '+v('below').length+' fall below it':'');
  const method='Baselines are recorded per-scene predictions scored by the same code as the models: the colour rule was run unchanged on the 70 scene images; constant = the single reply that scores most; text only = the best fixed reply per distinct question wording (all a blind model sees), fitted on the answer key, so an upper bound for any image-blind answerer; random = Σ 1/(choices per scene), an expectation drawn as a dashed outline with no interval. Rule for the last column: “clears” when the model’s Wilson 95% interval lies wholly above the best baseline’s, “below” when wholly under it, otherwise “overlaps”. Non-overlap of two 95% intervals is a conservative test. Grey hatched bars are baselines; colours are models.';
  return figure(0,title,'<div class="cfPanels"><div class="cfPanel"><span class="cfLetter">A.</span><div class="cfScroll">'+chart+'</div></div><div class="cfPanel"><span class="cfLetter">B.</span>'+tab+'<div class="cfCanHead"><b>C. What this order can and cannot tell you</b></div>'+panel+'</div></div>',finding,method,'cfWide cfCred');
 }

 // Figure 1: grouped horizontal bars per model (A) and the headline table (B).
 function leaderboard(s,o={}){
  const ms=ranked(s,o),c=counts(s);
  const title='Accuracy by test, per model ('+seed(s)+c.base+' originals, '+c.base+' sets of three, '+c.hidden+' hidden; n = '+c.scenes+' scenes per model)';
  if(!ms.length)return waiting(1,title,'cfWide');
  const R0=refs(s),cref=constantRef(s),b=cref?{...cref,reply:(cref.replies||[]).filter(x=>x!=null)[0]}:R0.length?null:(s.baselines||[])[0];
  const metrics=[['base','Original'],['revise','Revise'],['preserve','Preserve'],['abstain','Abstain']];
  const groups=ms.map(m=>({m,label:name(m.id),color:colorOf(m.id,o),l2:m.accuracy.hits+'/'+m.accuracy.n+(m.partial?' · partial':' right'),l3:'no reply: '+m.invalid,warn:m.invalid>0}));
  R0.forEach(r=>groups.push({m:r,label:refName(r),ref:true,color:BASE,l2:r.accuracy.hits+'/'+r.accuracy.n+' right',l3:'baseline'}));
  if(!R0.length&&b)groups.push({m:b,label:'Always “'+b.reply+'”',ref:true,color:BASE,l2:'constant baseline',l3:b.accuracy.hits+'/'+b.accuracy.n+' right'});
  const W=560,Lx=192,top=6,fw=W-10-Lx,dw=fw-82,bh=11,step=14,gh=4*step+14,fh=groups.length*gh+6,H=top+fh+40,room=Lx-6-56-10;
  const x=v=>Lx+dw*v;
  let g=HATCH+gridX([0,.2,.4,.6,.8,1],x,top,top+fh,v=>Math.round(v*100)+'%');
  groups.forEach((G,i)=>{
   const y0=top+8+i*gh,cy=y0+2*step-2;
   g+='<g>'+tip(G.label)+T(6,cy-7,clip(G.label,room,!G.ref),{w:G.ref?null:600,c:G.ref?SUB:INK})+'</g>'+T(6,cy+7,clip(G.l2,room),{c:SUB})+T(6,cy+21,clip(G.l3,room,G.warn),{c:G.warn?INK:SUB,w:G.warn?600:null});
   metrics.forEach(([k,lab],j)=>{
    const p=G.m[k]||{n:0},y=y0+j*step,who=G.label+' · '+lab;
    let e=T(Lx-6,y+bh-1,lab,{a:'end',c:SUB});
    if(!p.n){e+=T(x(0)+5,y+bh-1,(k==='revise'||k==='preserve')&&G.m.base&&G.m.base.n?'n/a: no original answered right':'no scenes yet',{c:SUB});g+='<g>'+tip(who+': nothing to count yet')+e+'</g>';return}
    e+=G.ref?hatchBar(x(0),y,dw*p.rate,bh):hbar(x(0),y,dw*p.rate,bh,G.color);
    if(p.lo!=null)e+=L(x(p.lo),y+bh/2,x(p.hi),y+bh/2,INK,1.2)+L(x(p.lo),y+2,x(p.lo),y+bh-2,INK,1.2)+L(x(p.hi),y+2,x(p.hi),y+bh-2,INK,1.2);
    e+='<text x="'+f(Math.max(x(p.rate),x(p.hi??p.rate))+5)+'" y="'+f(y+bh-1)+'" fill="'+INK+'"><tspan font-weight="600">'+pct(p.rate)+'</tspan><tspan fill="'+SUB+'"> '+p.hits+'/'+p.n+'</tspan></text>';
    e+=R(Lx,y-1.5,fw,step,'transparent');
    g+='<g>'+tip(who+': '+p.hits+'/'+p.n+' right = '+pct(p.rate)+' (Wilson 95% CI '+pct(p.lo)+'–'+pct(p.hi)+')'+(p.invalid?'; '+p.invalid+' of the '+p.n+' got no reply and count as misses':''))+e+'</g>';
   });
  });
  g+=spines(Lx,top,fw,top+fh-top)+T(x(.5),top+fh+32,'Share right (bar) with Wilson 95% interval (whisker)',{a:'middle'});
  const chart=svg(W,H,'Grouped bars: share right on originals, revisions, preserved lighting and hidden scenes, per model, with 95% intervals',g);
  const done=complete(ms),lead=done[0]||ms[0],tied=done.filter(m=>m.accuracy.rate===lead.accuracy.rate),next=done.find(m=>m.accuracy.rate!==lead.accuracy.rate);
  let finding=!done.length?'No run is complete yet; '+list(ms.map(m=>name(m.id)+' '+m.accuracy.hits+'/'+m.accuracy.n))+' so far':done.length===1?name(lead.id)+' scores '+pct(lead.accuracy.rate)+' on '+lead.accuracy.n+' scenes':tied.length>1?list(tied.map(m=>name(m.id)))+' tie at '+pct(lead.accuracy.rate):name(lead.id)+' leads the complete runs at '+pct(lead.accuracy.rate);
  if(done.length&&tied.length===1&&next&&lead.accuracy.lo!=null&&next.accuracy.hi!=null&&lead.accuracy.lo<=next.accuracy.hi)finding+=', within the 95% interval of '+name(next.id)+' ('+pct(next.accuracy.rate)+')';
  const able=ms.filter(m=>m.base.n&&m.revise.n),drop=able.filter(m=>m.revise.rate<m.base.rate).length;
  if(able.length)finding+='; '+(drop===able.length?(able.length===1?'it drops':'every model drops'):drop===0?(able.length===1?'it does not drop':'no model drops'):drop+' of '+able.length+' models '+(drop===1?'drops':'drop'))+' on the physical change (Revise below Original)';
  const bad=ms.filter(m=>m.invalid);
  if(bad.length)finding+='; '+list(bad.map(m=>name(m.id)+' had no usable reply on '+m.invalid+' of '+m.answered+' (right on '+m.accuracyValid.hits+' of the '+m.valid+' it gave)'));
  const method='Original = first scene of each set; Revise = physical change answered right, counted only over sets whose original was right; Preserve = lighting change held, same sets; Abstain = CANNOT_DETERMINE on hidden scenes. Labels give right/n; whiskers are Wilson 95% intervals. A missing reply counts as a miss and is listed per model as “no reply”.'+(R0.length?' Grey hatched groups are baselines (recorded per-scene predictions, not models).':'')+(b?' Constant baseline: always answering “'+b.reply+'”, computed from the answer key, scores '+pct(b.accuracy.rate)+' overall, '+pct(b.base.rate)+' Original, '+pct(b.preserve.rate)+' Preserve and '+pct(b.revise.rate)+' Revise, so Revise and the all-three-right set rate are the tests a constant answer cannot pass.':'');
  return figure(1,title,'<div class="cfPanels"><div class="cfPanel"><span class="cfLetter">A.</span>'+chart+'</div><div class="cfPanel"><span class="cfLetter">B.</span>'+table(s,o)+'</div></div>',finding,method,'cfWide');
 }

 // The headline numbers as a booktabs table (Figure 1, panel B).
 function table(s,o={}){
  const ms=ranked(s,o),R0=refs(s),b=R0.length?null:(s&&s.baselines||[])[0];
  if(!ms.length)return '<p class="cfNote">No model has a recorded reply yet.</p>';
  const row=m=>'<tr><th scope="row"><i class="cfSw" style="background:'+colorOf(m.id,o)+'"></i>'+esc(name(m.id))+(m.partial?' <small>partial</small>':'')+'</th>'+
   '<td title="'+esc(m.accuracy.hits+'/'+m.accuracy.n+' right')+'">'+pct(m.accuracy.rate)+' <small>'+pct(m.accuracy.lo)+'–'+pct(m.accuracy.hi)+'</small></td>'+
   '<td'+(m.invalid?' class="cfWarn"':'')+' title="'+esc(m.invalid+' of '+m.answered+' replies were empty, cut off or not a listed choice')+'">'+m.invalid+'<small>/'+m.answered+'</small></td>'+
   '<td title="'+esc(m.accuracyValid.hits+'/'+m.accuracyValid.n+' right among replies that arrived')+'">'+pct(m.accuracyValid.rate)+'</td>'+
   '<td title="'+esc(m.sets.hits+'/'+m.sets.n+' sets with original, physical and lighting scene all right')+'">'+m.sets.hits+'/'+m.sets.n+'</td>'+
   '<td title="'+esc('n = '+m.calibration.n+' valid replies with a stated confidence')+'">'+(m.calibration.ece==null?'n/a':dec(m.calibration.ece))+'</td>'+
   '<td title="'+esc(m.auroc?m.auroc.positives+' right, '+m.auroc.negatives+' wrong':'undefined: needs right and wrong replies with a confidence')+'">'+(m.auroc?dec(m.auroc.value):'n/a')+'</td>'+
   '<td title="'+esc('median of '+m.latency.n+' requests; p90 '+secs(m.latency.p90Ms))+'">'+secs(m.latency.medianMs)+'</td></tr>';
  return '<div class="cfScroll"><table class="cfTab"><thead><tr><th>Model</th><th>Right <small>95% CI</small></th><th>No reply</th><th>Right of replies</th><th>3/3 sets</th><th>ECE</th><th>AUROC</th><th>Median</th></tr></thead><tbody>'+ms.map(row).join('')+
   (b?'<tr class="cfBase"><th scope="row"><i class="cfSw" style="background:'+BASE+'"></i>Always “'+esc(b.reply)+'”</th><td>'+pct(b.accuracy.rate)+' <small>'+pct(b.accuracy.lo)+'–'+pct(b.accuracy.hi)+'</small></td><td>0</td><td>'+pct(b.accuracy.rate)+'</td><td>'+b.sets.hits+'/'+b.sets.n+'</td><td>n/a</td><td>n/a</td><td>n/a</td></tr>':'')+R0.map(r=>'<tr class="cfBase"><th scope="row"><i class="cfSw cfSwH"></i>'+esc(refName(r))+'</th><td title="'+esc(r.accuracy.hits+'/'+r.accuracy.n+' right')+'">'+pct(r.accuracy.rate)+' <small>'+pct(r.accuracy.lo)+'–'+pct(r.accuracy.hi)+'</small></td><td>'+r.invalid+'<small>/'+r.answered+'</small></td><td>'+pct(r.accuracyValid.rate)+'</td><td>'+r.sets.hits+'/'+r.sets.n+'</td><td>n/a</td><td>n/a</td><td>n/a</td></tr>').join('')+'</tbody></table></div>';
 }

 // Figure 2: model × slice heatmap with a number in every cell.
 function heatmap(s,o={}){
  const ms=ranked(s,o),c=counts(s);
  const title='Share right per model and slice ('+seed(s)+c.perTier+' scenes per tier cell, '+c.hidden+' hidden, '+c.scenes+' in All)';
  if(!ms.length)return waiting(2,title,'cfWide');
  const tiers=s.tiers&&s.tiers.length?s.tiers.map(t=>t.tier):[...new Set(ms.flatMap(m=>m.byTier.map(t=>t.tier)))].sort((a,b)=>a-b);
  const cols=[];
  ['base','critical_flip','nuisance_keep'].forEach(v=>tiers.forEach((t,i)=>cols.push({v,t,label:VARIANT[v]+' T'+t,gap:i===0&&cols.length>0})));
  cols.push({v:'unanswerable_occluded',t:null,label:'Hidden',gap:true},{v:null,t:null,label:'All scenes',gap:true});
  const cw=40,ch=24,Lx=150,top=6;let cx=Lx;
  cols.forEach(col=>{if(col.gap)cx+=5;col.x=cx;cx+=cw});
  const gridR=cx,nrX=gridR+14,cbX=nrX+cw+24,W=cbX+62,gh=ms.length*ch,cbH=Math.max(gh,150);
  const get=(m,col)=>{const xs=m.slices.filter(z=>(col.v==null||z.variant===col.v)&&(col.t==null||z.tier===col.t));const n=xs.reduce((a,z)=>a+z.n,0),hits=xs.reduce((a,z)=>a+z.hits,0),inv=xs.reduce((a,z)=>a+(z.invalid||0),0);return {n,hits,inv,rate:n?hits/n:null}};
  let g='';
  ms.forEach((m,i)=>{
   const y=top+i*ch,nm=clip(name(m.id),Lx-36)+(m.partial?' *':'');
   g+=R(Lx-18,y+ch/2-5,10,10,colorOf(m.id,o),' rx="2"')+T(Lx-24,y+ch/2+4,nm,{a:'end'});
   cols.forEach(col=>{
    const v=get(m,col),who=name(m.id)+' · '+col.label+': ';
    g+='<g>'+tip(v.n?who+v.hits+'/'+v.n+' right = '+dec(v.rate)+(v.inv?' ('+v.inv+' with no reply, counted as misses)':''):who+'no scenes yet')+
     R(col.x,y,cw,ch,v.n?ramp(v.rate):NA,' stroke="#fff" stroke-width="1"')+T(col.x+cw/2,y+ch/2+4,v.n?dec(v.rate):'n/a',{a:'middle',c:v.n?inkOn(v.rate):SUB})+'</g>';
   });
   g+='<g>'+tip(name(m.id)+': '+m.invalid+' of '+m.answered+' replies missing or unreadable')+R(nrX,y,cw,ch,'#fafafa',' stroke="#e1e1e1" stroke-width="1"')+T(nrX+cw/2,y+ch/2+4,String(m.invalid),{a:'middle',w:m.invalid?700:null,c:m.invalid?INK:SUB})+'</g>';
  });
  let groupStart=null;
  cols.forEach((col,i)=>{if(col.gap||i===0){if(groupStart)g+=spines(groupStart.x,top,cols[i-1].x+cw-groupStart.x,gh);groupStart=col}});
  g+=spines(groupStart.x,top,gridR-groupStart.x,gh)+spines(nrX,top,cw,gh);
  [...cols,{x:nrX,label:'No reply'}].forEach(col=>{g+=L(col.x+cw/2,top+gh,col.x+cw/2,top+gh+4,SPINE)+T(col.x+cw/2+4,top+gh+14,col.label,{a:'end',r:-40})});
  g+=colourBar(cbX,top,cbH,'share right');
  const H=top+Math.max(gh+70,cbH+8);
  const means=cols.slice(0,-1).map(col=>{const rs=ms.map(m=>get(m,col)).filter(v=>v.n);return {col,n:rs.length,mean:rs.length?rs.reduce((a,v)=>a+v.rate,0)/rs.length:null}}).filter(z=>z.n);
  const lo=means.reduce((a,z)=>!a||z.mean<a.mean?z:a,null),hi=means.reduce((a,z)=>!a||z.mean>a.mean?z:a,null);
  const who=ms.length===1?' for '+name(ms[0].id):' (mean over '+ms.length+' models)';
  const finding=lo&&hi&&lo.mean<hi.mean?'Hardest slice: '+lo.col.label+' at '+dec(lo.mean)+who+'; easiest: '+hi.col.label+' at '+dec(hi.mean):'Every slice scores '+dec(lo&&lo.mean)+who;
  const method='Each cell is the share of scenes answered right. A tier cell holds '+c.perTier+' scenes per model, so one scene moves it by '+(c.perTier?(1/c.perTier).toFixed(2):'n/a')+'; read single cells as indicative. Hidden pools '+c.hidden+' scenes, All '+c.scenes+'. A missing reply counts as a miss in every cell and is totalled under “No reply”. Colour: 7 equal bins of a single-hue scale; * marks a model whose run is incomplete.';
  return figure(2,title,'<div class="cfScroll">'+svg(W,H,'Heatmap of share right for each model and slice, numbers in every cell',g)+'</div>',finding,method,'cfWide');
 }

 // Figure 3: accuracy against difficulty tier, one line per model.
 function difficulty(s,o={}){
  const ms=ranked(s,o).filter(m=>m.byTier&&m.byTier.some(t=>t.n)),c=counts(s);
  const title='Share right against difficulty tier ('+seed(s)+3*c.perTier+' scenes per model per tier; hidden scenes excluded)';
  if(!ms.length)return waiting(3,title);
  const tiers=[...new Set(ms.flatMap(m=>m.byTier.map(t=>t.tier)))].sort((a,b)=>a-b),k=ms.length;
  const W=560,Lx=52,top=8,fw=W-Lx-14,fh=196,box={x:Lx,y:top,w:fw,h:fh};
  const xi=t=>{const i=tiers.indexOf(t);return tiers.length>1?Lx+26+(fw-52)*i/(tiers.length-1):Lx+fw/2},y=v=>top+fh*(1-v/1.06);
  const margin=t=>{const z=(s.tiers||[]).find(q=>q.tier===t);return z&&z.medianAbsMarginMm!=null?Math.round(z.medianAbsMarginMm)+' mm':''};
  let g=gridY([0,.25,.5,.75,1],y,Lx,Lx+fw,v=>Math.round(v*100)+'%');
  tiers.forEach(t=>{g+=L(xi(t),top,xi(t),top+fh,GRID)+L(xi(t),top+fh,xi(t),top+fh+4,SPINE)+T(xi(t),top+fh+15,'T'+t,{a:'middle'})+T(xi(t),top+fh+28,margin(t),{a:'middle',c:SUB})});
  const pts=[];
  ms.forEach((m,i)=>{
   const dx=(i-(k-1)/2)*Math.min(6,30/Math.max(1,k-1)),col=colorOf(m.id,o),p=m.byTier.filter(t=>t.n).map(t=>({x:xi(t.tier)+dx,y:y(t.rate),t}));
   pts.push(...sample(p));
   g+='<g>'+tip(name(m.id)+' by tier: '+p.map(q=>'T'+q.t.tier+' '+q.t.hits+'/'+q.t.n).join(', '))+'<path d="'+p.map((q,j)=>(j?'L':'M')+f(q.x)+' '+f(q.y)).join('')+'" fill="none" stroke="'+col+'" stroke-width="2" stroke-linejoin="round"/></g>';
   p.forEach(q=>{g+='<g>'+tip(name(m.id)+' · T'+q.t.tier+': '+q.t.hits+'/'+q.t.n+' right = '+pct(q.t.rate)+(q.t.invalid?' ('+q.t.invalid+' no reply)':''))+dot(q.x,q.y,4,col)+'</g>'});
  });
  let H=top+fh+50,leg='';
  g+=spines(Lx,top,fw,fh)+T(Lx+fw/2,top+fh+44,'Difficulty tier (median |margin| between the markers)',{a:'middle'})+T(14,top+fh/2,'Share right',{a:'middle',r:-90});
  if(k>1){const items=ms.map(m=>({label:name(m.id),color:colorOf(m.id,o),kind:'dot'})),sz=stackSize(items),at=spot(box,sz.w,sz.h,pts);
   if(at)leg=stack(at.x,at.y,items);else{const fl=flow(Lx+fw/2,H+2,W-8,items);leg=fl.svg;H+=fl.h+8}}
  const first=tiers[0],last=tiers[tiers.length-1];
  const mean=t=>{const rs=ms.map(m=>m.byTier.find(q=>q.tier===t)).filter(q=>q&&q.n);return rs.length?rs.reduce((a,q)=>a+q.rate,0)/rs.length:null};
  const a=mean(first),z=mean(last),who=k===1?name(ms[0].id):'mean of '+k+' models';
  const finding=a==null||z==null||first===last?'Only one tier has data so far':Math.abs(z-a)<0.05?'Tier barely moves accuracy: '+pct(a)+' at T'+first+', '+pct(z)+' at T'+last+' ('+who+')':'Accuracy '+(z<a?'falls':'rises')+' from '+pct(a)+' at T'+first+' to '+pct(z)+' at T'+last+' ('+who+')';
  const w=wilson(Math.round(1.5*c.perTier),3*c.perTier);
  const method='Original, physical and lighting scenes per tier ('+3*c.perTier+' per model per point); points are dodged sideways so equal values stay visible. At n = '+3*c.perTier+' a 95% interval around 50% spans ±'+(w?Math.round(50*(w[1]-w[0])):'n/a')+' points, so neighbouring tiers rarely differ significantly. Tiers are set by the generator; the number under each tier is the median |margin| of its scenes.';
  return figure(3,title,svg(W,H,'Line chart: share right per difficulty tier, one line per model',g+leg),finding,method);
 }

 // Figure 4: reliability diagrams, one small panel per model.
 function calibration(s,o={}){
  const ms=ranked(s,o);
  const title='Reliability of stated confidence ('+seed(s)+'10 equal bins; valid replies that stated a confidence)';
  if(!ms.length)return waiting(4,title);
  const k=ms.length,cols=Math.min(4,k),rows=Math.ceil(k/cols),cw=Math.min(176,536/cols),fs=cw-44,chh=fs+64,ox=(560-cols*cw)/2+10;
  const nMax=Math.max(1,...ms.flatMap(m=>m.calibration.bins.map(b=>b.n)));
  let g='';
  ms.forEach((m,i)=>{
   const c=m.calibration,col=colorOf(m.id,o),px=ox+(i%cols)*cw,py=4+Math.floor(i/cols)*chh,fx=px+30,fy=py+22;
   const X=v=>fx+fs*(v+0.06)/1.12,Y=v=>fy+fs*(1-(v+0.06)/1.12);
   g+=T(fx+fs/2,py+11,String.fromCharCode(65+i)+'. '+short(m.id),{a:'middle',w:600});
   for(const v of [0,.5,1])g+=L(X(v),fy,X(v),fy+fs,GRID)+L(fx,Y(v),fx+fs,Y(v),GRID)+L(X(v),fy+fs,X(v),fy+fs+3,SPINE)+L(fx-3,Y(v),fx,Y(v),SPINE)+T(X(v),fy+fs+13,v?String(v):'0',{a:'middle',s:10})+T(fx-5,Y(v)+3.5,v?String(v):'0',{a:'end',s:10});
   if(!c.n){g+=T(fx+fs/2,fy+fs/2-2,'no stated',{a:'middle',c:SUB})+T(fx+fs/2,fy+fs/2+11,'confidence',{a:'middle',c:SUB})+spines(fx,fy,fs,fs);return}
   g+=L(X(0),Y(0),X(1),Y(1),AXIS,1,'3 3');
   for(const b of c.bins)if(b.n)g+='<g>'+tip(name(m.id)+' · stated '+pct(b.lo)+'–'+pct(b.hi)+' (mean '+pct(b.confidence)+'): '+Math.round(b.accuracy*b.n)+'/'+b.n+' right')+dot(X(b.confidence),Y(b.accuracy),Math.max(4,11*Math.sqrt(b.n/nMax)),col)+'</g>';
   g+='<g>'+tip(name(m.id)+': states '+pct(c.meanConfidence)+' on average, right on '+pct(c.accuracy)+'; ECE '+dec(c.ece)+' over n = '+c.n+(c.distinct===1?'; every stated confidence was '+c.mode.value:''))+T(fx+5,fy+12,'ECE '+dec(c.ece),{s:10})+T(fx+5,fy+24,'n = '+c.n+(c.n<20?' (few)':''),{s:10,c:SUB})+(c.distinct===1?T(fx+5,fy+36,'all '+c.mode.value,{s:10,c:SUB}):'')+'</g>';
   g+=spines(fx,fy,fs,fs);
  });
  const H=4+rows*chh+18;
  g+=T(280,H-6,'Stated confidence (bin mean)',{a:'middle'})+T(12,(H-18)/2,'Share right',{a:'middle',r:-90});
  const with_=ms.filter(m=>m.calibration.n);
  let finding='No model stated a confidence on a valid reply yet';
  if(with_.length){
   const best=with_.reduce((a,m)=>m.calibration.ece<a.calibration.ece?m:a),gap=m=>m.calibration.meanConfidence-m.calibration.accuracy,far=with_.reduce((a,m)=>Math.abs(gap(m))>Math.abs(gap(a))?m:a);
   finding=with_.length===1?name(best.id)+': ECE '+dec(best.calibration.ece)+', stating '+pct(best.calibration.meanConfidence)+' and right on '+pct(best.calibration.accuracy):'Best calibrated: '+name(best.id)+' (ECE '+dec(best.calibration.ece)+'); most '+(gap(far)>=0?'over':'under')+'-confident: '+name(far.id)+' (states '+pct(far.calibration.meanConfidence)+', right on '+pct(far.calibration.accuracy)+')';
   const flat=with_.filter(m=>m.calibration.distinct===1);
   if(flat.length)finding+='; '+list(flat.map(m=>name(m.id)))+' stated one value only';
  }
  const method='Reliability diagram per model: x = mean stated confidence in each of 10 equal-width bins, y = share right in that bin; dot area ∝ replies in the bin (minimum radius 4); dashed = perfect calibration. ECE = Σ (n_b / n)·|share right_b − mean confidence_b|. Replies with no reply or no stated confidence are left out; n is printed per panel. A model that is always right with confidence 100 has ECE 0 and a single dot at the top right.';
  return figure(4,title,svg(560,H,'Small multiples: reliability diagram of stated confidence for each model',g),finding,method);
 }

 // Figure 5: ROC of stated confidence as a detector of a right answer.
 function roc(s,o={}){
  const ms=ranked(s,o);
  const title='ROC: stated confidence as a detector of a right answer ('+seed(s)+'valid replies with a confidence)';
  if(!ms.length)return waiting(5,title);
  const W=560,Lx=52,top=8,sz=270,x=v=>Lx+sz*v,y=v=>top+sz*(1-v);
  const ticks=[0,.2,.4,.6,.8,1];
  let g=gridX(ticks,x,top,top+sz,v=>v.toFixed(1))+gridY(ticks,y,Lx,Lx+sz,v=>v.toFixed(1))+L(x(0),y(0),x(1),y(1),AXIS,1,'4 3');
  const ok=ms.filter(m=>m.auroc),none=ms.filter(m=>!m.auroc);
  [...ok].reverse().forEach(m=>{const a=m.auroc;g+='<g>'+tip(name(m.id)+': AUROC '+dec(a.value)+' over '+a.positives+' right and '+a.negatives+' wrong replies with a stated confidence')+'<path d="'+a.points.map((p,j)=>(j?'L':'M')+f(x(p.fpr))+' '+f(y(p.tpr))).join('')+'" fill="none" stroke="'+colorOf(m.id,o)+'" stroke-width="2" stroke-linejoin="round"/></g>'});
  if(!ok.length)g+=R(x(.5)-118,y(.5)-22,236,40,'#fff',' stroke="#bdbdbd" rx="2"')+T(x(.5),y(.5)-6,'No model has both right and wrong',{a:'middle',c:SUB})+T(x(.5),y(.5)+9,'replies with a stated confidence yet',{a:'middle',c:SUB});
  g+=spines(Lx,top,sz,sz)+T(x(.5),top+sz+32,'False-positive rate (wrong replies at or above the threshold)',{a:'middle'})+T(14,y(.5),'True-positive rate (right replies)',{a:'middle',r:-90});
  const lx=Lx+sz+16;let ly=top;
  if(ok.length){
   const items=ok.map(m=>({label:short(m.id)+'  '+dec(m.auroc.value)+(m.auroc.negatives<5?' †':''),color:colorOf(m.id,o),kind:'line'}));
   g+=T(lx,ly+10,'AUROC',{w:600})+stack(lx,ly+16,items);ly+=16+stackSize(items).h+16;
   if(ok.some(m=>m.auroc.negatives<5)){g+=T(lx,ly,'† fewer than 5 wrong replies:',{c:SUB,s:10})+T(lx,ly+12,'the curve has very few steps',{c:SUB,s:10});ly+=30}
  }
  const why=m=>!m.calibration.n?'no confidence':m.calibration.right===m.calibration.n?'no wrong reply':'no right reply';
  if(none.length){g+=T(lx,ly+10,'Undefined',{w:600});none.forEach((m,i)=>{g+='<g>'+tip(name(m.id)+': AUROC needs at least one right and one wrong reply with a stated confidence ('+why(m)+')')+T(lx,ly+25+i*14,short(m.id)+': '+why(m),{c:SUB})+'</g>'})}
  const H=Math.max(top+sz+40,ly+30+none.length*14);
  const best=ok.reduce((a,m)=>!a||m.auroc.value>a.auroc.value?m:a,null),weak=ok.filter(m=>m.auroc.value<=0.6);
  let finding=!best?'AUROC is undefined for every model so far: '+list(none.map(m=>name(m.id)+' ('+why(m)+')')):(ok.length===1?name(best.id)+'’s stated confidence separates right from wrong at AUROC '+dec(best.auroc.value):'Stated confidence separates right from wrong best for '+name(best.id)+' (AUROC '+dec(best.auroc.value)+')')+(best.auroc.negatives<5?', from only '+best.auroc.negatives+' wrong '+(best.auroc.negatives===1?'reply':'replies'):'');
  if(ok.length>1&&weak.length)finding+='; '+weak.length+' of '+ok.length+' are near chance (≤ 0.60)';
  if(best&&none.length)finding+='; undefined for '+list(none.map(m=>name(m.id)+' ('+why(m)+')'));
  const method='Positive = a valid reply that is right; score = the confidence the model stated (0–100). AUROC = Mann–Whitney probability that a right reply carries a higher confidence than a wrong one, ties counted ½ (equal to the area under the drawn curve). Missing replies and replies without a confidence are left out; a model with no wrong reply has no ROC. Few wrong replies make a curve coarse.';
  return figure(5,title,svg(W,H,'ROC curves of stated confidence, one per model, with AUROC in the legend',g),finding,method);
 }

 // Figure 6: accuracy against median latency.
 function speed(s,o={}){
  const ms=ranked(s,o).filter(m=>m.latency&&m.latency.n&&m.latency.medianMs!=null);
  const title='Share right against median latency per scene ('+seed(s)+'client-side round trip)';
  if(!ms.length)return waiting(6,title);
  const W=560,Lx=52,top=8,fw=W-Lx-14,fh=200;
  const maxS=Math.max(...ms.map(m=>m.latency.medianMs/1000)),step=[0.5,1,2,5,10,20,30,60,120].find(v=>maxS*1.15/v<=6)||Math.ceil(maxS/5),xmax=Math.max(step,Math.ceil(maxS*1.15/step)*step);
  const x=v=>Lx+fw*v/xmax,y=v=>top+fh*(1-v/1.08),xt=[];for(let v=0;v<=xmax+1e-9;v+=step)xt.push(+v.toFixed(3));
  let g=gridX(xt,x,top,top+fh,v=>String(v))+gridY([0,.25,.5,.75,1],y,Lx,Lx+fw,v=>Math.round(v*100)+'%');
  const P=ms.map(m=>({m,px:x(m.latency.medianMs/1000),py:y(m.accuracy.rate),col:colorOf(m.id,o)}));
  P.forEach(p=>{const a=p.m.accuracy;g+='<g>'+tip(name(p.m.id)+': '+a.hits+'/'+a.n+' right = '+pct(a.rate)+' (95% CI '+pct(a.lo)+'–'+pct(a.hi)+'); median '+secs(p.m.latency.medianMs)+', p90 '+secs(p.m.latency.p90Ms)+' over '+p.m.latency.n+' requests')+L(p.px,y(a.lo),p.px,y(a.hi),p.col,2)+L(p.px-3,y(a.lo),p.px+3,y(a.lo),p.col,2)+L(p.px-3,y(a.hi),p.px+3,y(a.hi),p.col,2)+dot(p.px,p.py,5,p.col)+'</g>'});
  const placed=[],boxes=P.map(p=>({x:p.px-7,y:p.py-7,w:14,h:14})),bars=P.map(p=>({x:p.px-4,y:y(p.m.accuracy.hi??p.m.accuracy.rate),w:8,h:Math.max(1,y(p.m.accuracy.lo??p.m.accuracy.rate)-y(p.m.accuracy.hi??p.m.accuracy.rate))}));
  const hit=(b,c)=>b.x<c.x+c.w&&c.x<b.x+b.w&&b.y<c.y+c.h&&c.y<b.y+b.h;
  P.forEach(p=>{
   const lab=short(p.m.id),w=tw(lab),h=12;
   const cand=[[p.px+9,p.py-4],[p.px-9-w,p.py-4],[p.px+9,p.py-18],[p.px+9,p.py+8],[p.px-9-w,p.py-18],[p.px-9-w,p.py+8],[p.px-w/2,p.py-34],[p.px-w/2,p.py+24],[p.px+9,p.py-32],[p.px-9-w,p.py+22]];
   let pick=null,least=Infinity;
   for(const [bx,by] of cand){
    const b={x:bx,y:by,w,h};if(bx<Lx+2||bx+w>Lx+fw-2||by<top+2||by+h>top+fh-2)continue;
    const n=placed.filter(c=>hit(b,c)).length*3+boxes.filter((c,j)=>P[j]!==p&&hit(b,c)).length*2+bars.filter(c=>hit(b,c)).length;
    if(n<least){least=n;pick=b}if(!n)break;
   }
   pick=pick||{x:Math.min(p.px+9,Lx+fw-w-2),y:p.py-4,w,h};placed.push(pick);
   const nx=Math.max(pick.x,Math.min(p.px,pick.x+w)),ny=Math.max(pick.y,Math.min(p.py,pick.y+h)),dist=Math.hypot(nx-p.px,ny-p.py);
   if(dist>13)g+=L(p.px+(nx-p.px)*6/dist,p.py+(ny-p.py)*6/dist,nx,ny,SUB,1);
   g+=T(pick.x,pick.y+10,lab);
  });
  g+=spines(Lx,top,fw,fh)+T(Lx+fw/2,top+fh+32,'Median seconds per scene',{a:'middle'})+T(14,top+fh/2,'Share right',{a:'middle',r:-90});
  let H=top+fh+40;
  if(ms.length>1){const fl=flow(Lx+fw/2,H,W-8,ms.map(m=>({label:name(m.id),color:colorOf(m.id,o),kind:'dot'})));g+=fl.svg;H+=fl.h+6}
  const fast=ms.reduce((a,m)=>m.latency.medianMs<a.latency.medianMs?m:a),best=complete(ms)[0]||ms[0],slow=ms.reduce((a,m)=>m.latency.medianMs>a.latency.medianMs?m:a);
  const finding=ms.length===1?name(best.id)+': '+pct(best.accuracy.rate)+' right at '+secs(best.latency.medianMs)+' median per scene':fast===best?name(best.id)+' is both the most accurate ('+pct(best.accuracy.rate)+') and the fastest ('+secs(best.latency.medianMs)+' median)':name(best.id)+' is the most accurate ('+pct(best.accuracy.rate)+' at '+secs(best.latency.medianMs)+'); '+name(fast.id)+' is the fastest ('+secs(fast.latency.medianMs)+', '+pct(fast.accuracy.rate)+' right)'+(slow!==fast?'; the slowest takes '+(slow.latency.medianMs/fast.latency.medianMs).toFixed(1)+'× as long':'');
  const method='x = median wall-clock time of the recorded request per scene, measured by the collector (network, queueing and two requests in flight included, so it is not pure model speed); y = share right with Wilson 95% whiskers; a missing reply counts as a miss. Tooltips give the 90th percentile and n.';
  return figure(6,title,svg(W,H,'Scatter: share right against median latency, one labelled point per model',g),finding,method);
 }

 // Figure 7: how often two models give the same reply.
 function agreement(s,o={}){
  const ms=ranked(s,o),idx=new Map(all(s).map((m,i)=>[m.id,i]));
  const title='Agreement: share of scenes where two models gave the same reply ('+seed(s)+'both replies valid)';
  if(ms.length<2)return figure(7,title,'<p class="cfNote">Agreement needs two models; '+ms.length+' so far.</p>','Waiting for a second model.','Each cell will give the share of scenes where both models gave the same valid reply.');
  const k=ms.length,cw=46,ch=26,labW=Math.max(...ms.map(m=>tw(short(m.id))))+28,gw=k*cw,need=labW+gw+22+62,W=Math.max(560,need),Lx=(W-need)/2+labW,top=6,gh=k*ch,cbX=Lx+gw+22,cbH=Math.max(gh,130);
  const val=(a,b)=>{const i=idx.get(a.id),j=idx.get(b.id);return {v:s.agreement[i][j],n:s.agreementN[i][j]}};
  let g='';
  ms.forEach((a,i)=>{
   g+=R(Lx-18,top+i*ch+ch/2-5,10,10,colorOf(a.id,o),' rx="2"')+T(Lx-24,top+i*ch+ch/2+4,short(a.id),{a:'end'});
   ms.forEach((b,j)=>{
    const {v,n}=val(a,b),cx=Lx+j*cw,cy=top+i*ch,self=i===j;
    g+='<g>'+tip(self?name(a.id)+' with itself ('+n+' valid replies)':name(a.id)+' & '+name(b.id)+': same reply on '+(v==null?0:Math.round(v*n))+' of '+n+' scenes both answered validly')+
     R(cx,cy,cw,ch,v==null||self?NA:ramp(v),' stroke="#fff" stroke-width="1"')+T(cx+cw/2,cy+ch/2+4,dec(v),{a:'middle',c:v==null||self?SUB:inkOn(v)})+'</g>';
   });
  });
  ms.forEach((b,j)=>{const cx=Lx+j*cw+cw/2;g+=L(cx,top+gh,cx,top+gh+4,SPINE)+T(cx+4,top+gh+14,short(b.id),{a:'end',r:-40})});
  g+=spines(Lx,top,gw,gh)+colourBar(cbX,top,cbH,'share same reply');
  const H=top+Math.max(gh+Math.max(...ms.map(m=>tw(short(m.id))))*0.7+24,cbH+8);
  let best=null,worst=null;
  ms.forEach((a,i)=>ms.forEach((b,j)=>{if(j<=i)return;const {v,n}=val(a,b);if(v==null)return;const z={a,b,v,n};if(!best||v>best.v)best=z;if(!worst||v<worst.v)worst=z}));
  const finding=!best?'No pair of models has a scene they both answered validly yet':best.v===worst.v&&k>2?'Every pair of models gives the same reply on '+pct(best.v)+' of the scenes both answered validly':k===2?name(best.a.id)+' and '+name(best.b.id)+' give the same reply on '+pct(best.v)+' of '+best.n+' scenes':'Most alike: '+name(best.a.id)+' & '+name(best.b.id)+' ('+dec(best.v)+'); least alike: '+name(worst.a.id)+' & '+name(worst.b.id)+' ('+dec(worst.v)+')';
  const method='Share of scenes where both models gave the same valid reply; n per pair (in the tooltip) counts scenes both answered validly, so missing replies are left out. The diagonal is 1.00 by definition and greyed. High agreement can be shared error as well as shared correctness.';
  return figure(7,title,'<div class="cfScroll">'+svg(W,H,'Heatmap of pairwise agreement between models, numbers in every cell',g)+'</div>',finding,method);
 }

 // A short status block: what the file holds and which runs are incomplete or missing replies.
 function header(s,o={}){
  const ms=ranked(s,o),c=counts(s),a=s&&s.audit||{};
  const when=s&&s.created?String(s.created).replace('T',' ').slice(0,16)+' UTC':'unknown time';
  const done=ms.filter(m=>!m.partial).length,part=ms.filter(m=>m.partial);
  let html='<div class="cfHead"><p><b>Recorded benchmark</b> · order created '+esc(when)+' · '+esc(seed(s).replace('; ',''))+(seed(s)?' · ':'')+c.scenes+' scenes ('+c.base+' sets of three over '+(s&&s.tiers?s.tiers.length:0)+' tiers + '+c.hidden+' hidden)'+
   (a.checksPassed!=null?' · order audit: '+a.checksPassed+' checks passed, '+a.checksFailed+' failed'+(a.mutationTotal!=null?'; mutation test '+a.mutationKilled+'/'+a.mutationTotal+' caught':''):'')+'</p>'+
   '<p>'+done+' model'+(done===1?'':'s')+' complete'+(part.length?'; still running: '+esc(list(part.map(m=>name(m.id)+' ('+m.answered+'/'+c.scenes+')'))):'')+'. Every number below is computed from the recorded replies.</p>';
  for(const m of ms.filter(m=>m.invalid))html+='<p class="cfWarnLine">'+esc(name(m.id))+': no usable reply on '+m.invalid+' of '+m.answered+' scenes (empty, cut off or not a listed choice). These count as misses in every rate and are shown separately as “no reply”; they are left out of calibration, ROC and agreement.</p>';
  return html+'</div>';
 }

 function report(s,o={}){
  return '<div class="cfReport">'+header(s,o)+credibility(s,o)+leaderboard(s,o)+heatmap(s,o)+difficulty(s,o)+calibration(s,o)+roc(s,o)+speed(s,o)+agreement(s,o)+'</div>';
 }
 return {report,header,credibility,leaderboard,table,heatmap,difficulty,calibration,roc,speed,agreement,colorOf,name,order:ORDER};
})();
