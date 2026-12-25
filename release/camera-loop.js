// Closed-loop camera figure: for each model, first batch -> the follow-up order reorder() proposed, on the targeted
// question and on all scenes, with Wilson 95% whiskers and the control model beside it. html(data) is pure; CSS is in .css.
const cameraLoopView=(()=>{
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
 const C={first:'#257de0',next:'#f47230',ink:'#191919',sub:'#666666',grid:'#e7e7e7'};
 const W=440,H=226,L=40,TOP=16,BOT=170,font='font-family="inherit" font-size="13"';
 const y=p=>BOT-(BOT-TOP)*Math.max(0,Math.min(100,p))/100;
 const pct=v=>v==null?'n/a':Math.round(v)+'%';
 const signed=v=>{const t=Math.abs(v).toFixed(1);return (t==='0.0'?'':v>0?'+':'−')+t};
 const frac=m=>m&&m.n?m.hits+'/'+m.n:'not run';

 // One slope pair: first batch (blue) to follow-up (orange), whiskers are the Wilson 95% interval.
 function pair(gx,gw,title,a,b){
  const x1=gx+gw*0.27,x2=gx+gw*0.73,out=[];
  const dot=(x,m,col,side)=>{
   if(!m||!m.n)return '';
   const cy=y(m.pct),lo=y(m.lo),hi=y(m.hi),tx=side<0?x-9:x+9,anchor=side<0?'end':'start';
   return '<line x1="'+x+'" x2="'+x+'" y1="'+lo+'" y2="'+hi+'" stroke="'+col+'" stroke-width="2"/>'+
    '<line x1="'+(x-4)+'" x2="'+(x+4)+'" y1="'+lo+'" y2="'+lo+'" stroke="'+col+'" stroke-width="2"/>'+
    '<line x1="'+(x-4)+'" x2="'+(x+4)+'" y1="'+hi+'" y2="'+hi+'" stroke="'+col+'" stroke-width="2"/>'+
    '<circle cx="'+x+'" cy="'+cy+'" r="4.5" fill="'+col+'" stroke="#fff" stroke-width="1.5"/>'+
    '<text x="'+tx+'" y="'+(cy+4)+'" text-anchor="'+anchor+'" fill="'+C.ink+'" '+font+' font-weight="600">'+pct(m.pct)+'</text>';
  };
  if(a&&a.n&&b&&b.n)out.push('<line x1="'+x1+'" x2="'+x2+'" y1="'+y(a.pct)+'" y2="'+y(b.pct)+'" stroke="'+C.sub+'" stroke-width="1.5"/>');
  out.push(dot(x1,a,C.first,-1),dot(x2,b,C.next,1));
  out.push('<text x="'+(gx+gw/2)+'" y="'+(BOT+20)+'" text-anchor="middle" fill="'+C.ink+'" '+font+' font-weight="600">'+esc(title)+'</text>');
  out.push('<text x="'+(gx+gw/2)+'" y="'+(BOT+36)+'" text-anchor="middle" fill="'+C.sub+'" '+font+'>'+esc(frac(a)+' → '+frac(b))+'</text>');
  return out.join('');
 }
 function chart(m){
  const f=m.followup||{},c=m.control||{},cf=c.followup||{},gw=(W-L)/3;
  const grid=[0,50,100].map(p=>'<line x1="'+L+'" x2="'+W+'" y1="'+y(p)+'" y2="'+y(p)+'" stroke="'+C.grid+'"/><text x="'+(L-6)+'" y="'+(y(p)+4)+'" text-anchor="end" fill="'+C.sub+'" '+font+'>'+p+'%</text>').join('');
  const sep='<line x1="'+(L+2*gw)+'" x2="'+(L+2*gw)+'" y1="'+(TOP-6)+'" y2="'+(BOT+40)+'" stroke="'+C.grid+'" stroke-dasharray="3 3"/>';
  const say=(t,a,b)=>t+' '+pct(a&&a.pct)+' to '+pct(b&&b.pct);
  const aria=m.label+', accuracy first batch to follow-up. '+say(cap(m.slice.label)+' question:',m.first.slice,f.slice)+'. '+say('All scenes:',m.first.all,f.all)+'. '+say('Control '+c.label+', all scenes:',c.first&&c.first.all,cf.all)+'.';
  return '<svg class="clSvg" viewBox="0 0 '+W+' '+H+'" width="100%" role="img" aria-label="'+esc(aria)+'">'+grid+sep+
   pair(L,gw,cap(String(m.slice.label).split(/[ /]/)[0])+' question',m.first.slice,f.slice)+pair(L+gw,gw,'All scenes',m.first.all,f.all)+
   pair(L+2*gw,gw,'Control · all',c.first&&c.first.all,cf.all)+'</svg>';
 }
 const cap=s=>String(s||'').charAt(0).toUpperCase()+String(s||'').slice(1);
 // The finding is computed from the numbers, including when the prediction failed.
 function finding(m){
  const f=m.followup,d=m.change&&m.change.overall;
  if(!f||!f.all||!f.all.n||!d)return m.label+': the follow-up was not tested, so there is no finding.';
  const s1=Math.round(100*m.first.sliceShare.n/m.first.sliceShare.of),s2=Math.round(100*f.sliceShare.n/f.sliceShare.of);
  const noise=d.lo<=0&&d.hi>=0,sl=m.first.slice,sf=f.slice,bl=m.baseline&&m.baseline.followup;
  const what=m.outcome==='CONCENTRATED'?(noise?'the failure was concentrated, but the drop is within noise':'the follow-up concentrated the failure')
   :m.outcome==='CONTRADICTED'?'accuracy rose, the opposite of what the loop is meant to do':'the follow-up did not move accuracy beyond noise';
  const cd=m.control&&m.control.change&&m.control.change.overall;
  // One sentence: share, overall change with its interval, the targeted question alone, the guessing baseline, the control, the verdict, the prediction.
  return m.label+': with the '+m.slice.label+' question raised from '+s1+'% to '+s2+'% of answerable scenes, overall accuracy went from '+pct(m.first.all.pct)+' to '+pct(f.all.pct)+
   ' ('+signed(d.pp)+' points, 95% CI '+signed(d.lo)+' to '+signed(d.hi)+') and the '+m.slice.label+' question alone from '+pct(sl.pct)+' to '+pct(sf.pct)+
   (bl&&bl.n?(f.all.pct<bl.pct?'; the follow-up score is below':'; the follow-up score beats')+' the '+pct(bl.pct)+' one-fixed-reply baseline':'')+
   (cd?', and the control moved '+signed(cd.pp)+' points':'')+'; '+what+'; '+held(m.prediction,'the pre-registered prediction');
 }
 // Every claim held, none held, or some: the sentence says which.
 function held(p,who){
  const cs=(p&&p.claims||[]).filter(c=>c.held!=null),n=cs.length,k=cs.filter(c=>c.held).length;
  if(!n)return '';
  if(k===n)return who+' held.';
  const miss=cs.filter(c=>!c.held).map(c=>c.claim).join('; ');
  return k?who+' held only in part ('+k+' of '+n+' claims; not held: '+miss+').':who+' did not hold (not held: '+miss+').';
 }
 function card(m){
  const o=m.order||{},d=m.change&&m.change.overall,badge=m.outcome==='CONCENTRATED'?(d&&d.lo<=0&&d.hi>=0?'Concentrated, within noise':'Concentrated'):m.outcome==='CONTRADICTED'?'Contradicted':m.outcome==='NO EFFECT'?'No effect':'Not run';
  const inv=(m.followup&&m.followup.invalid)||0,cinv=(m.control&&m.control.followup&&m.control.followup.invalid)||0;
  return '<article class="clCard"><h4 class="clName">'+esc(m.label)+' <span class="clBadge">'+esc(badge)+'</span></h4>'+
   '<p class="clSet"><b>reorder() proposed:</b> '+esc(m.proposal.plain)+'. '+(o.verified?'Verified: '+esc(o.checksPassed)+' checks passed, '+esc(o.checksFailed)+' failed.':'Not verified.')+'</p>'+
   chart(m)+'<p class="clFind">'+esc(finding(m))+'</p>'+
   '<p class="clNote">Pre-registered: '+esc(m.prediction.text)+' '+esc(held(m.controlPrediction,'Control prediction'))+' Invalid replies in the follow-up: '+esc(inv)+' (control '+esc(cinv)+').'+
   (m.baseline&&m.baseline.first&&m.baseline.followup?' Guessing baseline, one fixed reply for every scene: '+esc(pct(m.baseline.first.pct))+' first, '+esc(pct(m.baseline.followup.pct))+' follow-up.':'')+'</p></article>';
 }
 function html(data){
  const ms=data&&Array.isArray(data.models)?data.models:[];
  if(!ms.length)return '<figure class="clFig"><p class="clNote">No closed-loop run is recorded.</p></figure>';
  return '<figure class="clFig"><figcaption class="clCap"><b>Closed loop.</b> A recorded miss, the follow-up order the factory proposed, fresh verified scenes, the same model again. '+
   '<span class="clKey"><i style="background:'+C.first+'"></i>First batch</span><span class="clKey"><i style="background:'+C.next+'"></i>Follow-up</span> Whiskers: Wilson 95%.</figcaption>'+
   '<div class="clGrid">'+ms.map(card).join('')+'</div>'+
   '<p class="clNote">'+esc(data.readingRule)+' '+esc(data.intervals)+' Pre-registered '+esc(data.preregistered)+'.</p></figure>';
 }
 const css='.clFig{margin:0;color:#191919}.clCap{font-size:14px;line-height:1.5;margin:0 0 10px}.clKey{display:inline-flex;align-items:center;gap:5px;margin:0 10px 0 4px;color:#666666}'+
  '.clKey i{display:inline-block;width:10px;height:10px;border-radius:50%}.clGrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px}'+
  '.clCard{border:1px solid #e7e7e7;border-radius:8px;padding:12px 14px;min-width:0}.clName{font-size:15px;margin:0 0 4px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}'+
  '.clBadge{font-size:12px;font-weight:600;border:1px solid #191919;border-radius:10px;padding:1px 8px}.clSet,.clNote{font-size:12.5px;line-height:1.45;color:#666666;margin:4px 0}'+
  '.clFind{font-size:13.5px;line-height:1.5;margin:6px 0}.clSvg{display:block;height:auto;max-width:560px}';
 return {html,css};
})();
