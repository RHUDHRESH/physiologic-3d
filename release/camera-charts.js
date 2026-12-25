// Chart builders for the robot camera order desk. Pure functions: data in, HTML or SVG text out.
const cameraCharts=(()=>{
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
 const f=n=>Math.round(n*10)/10;
 const svg=(w,h,label,body)=>'<svg class="ccSvg" role="img" aria-label="'+esc(label)+'" viewBox="0 0 '+w+' '+h+'" width="100%" font-size="11" style="font-family:inherit">'+body+'</svg>';
 const text=(x,y,s,anchor='middle',fill='#666666',extra='')=>'<text x="'+f(x)+'" y="'+f(y)+'" text-anchor="'+anchor+'" fill="'+fill+'"'+extra+'>'+esc(s)+'</text>';
 const ramp=['#cce3fd','#84b9f3','#338ced','#1b64be','#0e3d7e'];

 function line({xs,series}){
  const W=520,H=250,l=40,r=48,t=12,b=42,pw=W-l-r,ph=H-t-b;
  const x=i=>xs.length>1?l+pw*i/(xs.length-1):l+pw/2,y=v=>t+ph*(1-v/100);
  let out='';
  for(const g of [0,25,50,75,100])out+='<line x1="'+l+'" x2="'+(W-r)+'" y1="'+f(y(g))+'" y2="'+f(y(g))+'" stroke="'+(g?'#e7e7e7':'#c2c2c2')+'"/>'+(g%50?'':text(l-6,y(g)+4,g+'%','end'));
  xs.forEach((c,i)=>{out+=text(x(i),H-b+16,c.label,'middle','#191919')+(c.sub?text(x(i),H-b+30,c.sub):'')});
  for(const s of series){
   let d='',pen=false;
   s.points.forEach((p,i)=>{if(!p){pen=false;return}d+=(pen?'L':'M')+f(x(i))+' '+f(y(p.rate));pen=true});
   out+='<path d="'+d+'" fill="none" stroke="'+esc(s.color)+'" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
   s.points.forEach((p,i)=>{
    if(!p)return;
    if(series.length===1)out+='<line x1="'+f(x(i))+'" x2="'+f(x(i))+'" y1="'+f(y(p.lo))+'" y2="'+f(y(p.hi))+'" stroke="'+esc(s.color)+'" stroke-opacity=".45"/>';
    out+='<circle cx="'+f(x(i))+'" cy="'+f(y(p.rate))+'" r="4" fill="'+esc(s.color)+'" stroke="#fff" stroke-width="2"><title>'+esc(s.name+' · '+xs[i].label+' · '+p.hits+' of '+p.n+' right ('+Math.round(p.rate)+'%) · 95% range '+Math.round(p.lo)+'–'+Math.round(p.hi)+'%')+'</title></circle>'
   })
  }
  const legend=series.length>1?'<div class="ccLegend">'+series.map(s=>'<span><i style="background:'+esc(s.color)+'"></i>'+esc(s.name)+'</span>').join('')+'</div>':'';
  return legend+svg(W,H,'Accuracy by difficulty tier for '+series.map(s=>s.name).join(', '),out)
 }

 function heat({cols,rows,max,title}){
  const cell=c=>{
   const share=max?Math.min(1,c.value/max):0,step=c.value>0?Math.min(4,Math.max(0,Math.ceil(share*5)-1)):-1;
   const style='background:'+(step<0?'#f4f6f7':ramp[step])+';color:'+(step>1?'#ffffff':'#191919');
   return '<td style="'+style+'" title="'+esc(c.tip)+'">'+(c.action?'<button type="button" data-cc="'+esc(c.action)+'">'+esc(c.text)+'</button>':esc(c.text))+'</td>'
  };
  return '<table class="ccHeat"><caption>'+esc(title)+'</caption><thead><tr><td></td>'+cols.map(c=>'<th scope="col">'+esc(c)+'</th>').join('')+'</tr></thead><tbody>'+
   rows.map(r=>'<tr><th scope="row">'+esc(r.label)+'</th>'+r.cells.map(cell).join('')+'</tr>').join('')+'</tbody></table>'
 }

 function roc(data){
  if(!data)return '<p class="muted">An ROC needs at least one miss and one right answer among scenes with a measured margin.</p>';
  const W=520,H=250,side=190,l=(W-side)/2+10,t=10,x=v=>l+side*v,y=v=>t+side*(1-v);
  let out='';
  for(const g of [0,.5,1])out+='<line x1="'+f(x(g))+'" x2="'+f(x(g))+'" y1="'+t+'" y2="'+(t+side)+'" stroke="'+(g?'#e7e7e7':'#c2c2c2')+'"/><line x1="'+l+'" x2="'+(l+side)+'" y1="'+f(y(g))+'" y2="'+f(y(g))+'" stroke="'+(g?'#e7e7e7':'#c2c2c2')+'"/>'+text(x(g),t+side+15,g)+text(l-6,y(g)+4,g,'end');
  out+='<line x1="'+f(x(0))+'" y1="'+f(y(0))+'" x2="'+f(x(1))+'" y2="'+f(y(1))+'" stroke="#c2c2c2" stroke-dasharray="4 4"/>';
  out+='<path d="'+data.points.map((p,i)=>(i?'L':'M')+f(x(p.fpr))+' '+f(y(p.tpr))).join('')+'" fill="none" stroke="#257de0" stroke-width="2" stroke-linejoin="round"/>';
  for(const p of data.points)out+='<circle cx="'+f(x(p.fpr))+'" cy="'+f(y(p.tpr))+'" r="3" fill="#257de0" stroke="#fff" stroke-width="1.5"><title>'+esc('False alarm rate '+p.fpr.toFixed(2)+' · misses caught '+p.tpr.toFixed(2))+'</title></circle>';
  out+=text(x(1)-6,y(0)-8,'AUC '+data.auc.toFixed(2),'end','#191919',' font-weight="600"')+text(x(.5),H-6,'False alarm rate')+
   '<text transform="translate('+f(l-34)+' '+f(y(.5))+') rotate(-90)" text-anchor="middle" fill="#666666">Misses caught</text>';
  return svg(W,H,'ROC curve of the measured margin as a predictor of a miss, AUC '+data.auc.toFixed(2)+', from '+data.positives+' misses and '+data.negatives+' right answers',out)
 }

 function histogram({bins,floor,unit}){
  if(!bins?.length)return '';
  const W=720,H=150,l=30,r=12,t=14,b=26,pw=W-l-r,ph=H-t-b,lo=bins[0].from,hi=bins[bins.length-1].to,top=Math.max(1,...bins.map(x=>x.n));
  const x=v=>l+pw*(v-lo)/(hi-lo),y=n=>t+ph*(1-n/top),every=Math.max(1,Math.ceil((bins.length+1)/8));
  let out='<line x1="'+l+'" x2="'+(W-r)+'" y1="'+(t+ph)+'" y2="'+(t+ph)+'" stroke="#c2c2c2"/>'+text(l-6,y(top)+4,top,'end')+text(l-6,t+ph+4,0,'end');
  bins.forEach((bin,i)=>{
   const x0=x(bin.from)+1,x1=x(bin.to)-1,y0=y(bin.n),base=t+ph,q=Math.min(4,(x1-x0)/2,base-y0);
   if(bin.n)out+='<path d="M'+f(x0)+' '+base+'V'+f(y0+q)+'Q'+f(x0)+' '+f(y0)+' '+f(x0+q)+' '+f(y0)+'H'+f(x1-q)+'Q'+f(x1)+' '+f(y0)+' '+f(x1)+' '+f(y0+q)+'V'+base+'Z" fill="#257de0"><title>'+esc(bin.from+'–'+bin.to+' '+unit+' · '+bin.n+' scene'+(bin.n===1?'':'s'))+'</title></path>';
   if(i%every===0)out+=text(x(bin.from),H-8,bin.from)
  });
  out+=text(x(hi),H-8,hi+' '+unit,'end');
  if(floor>lo&&floor<hi)out+='<line x1="'+f(x(floor))+'" x2="'+f(x(floor))+'" y1="'+t+'" y2="'+(t+ph)+'" stroke="#666666" stroke-dasharray="4 4"/>'+text(x(floor)+6,t+10,floor+' '+unit+' floor','start','#191919');
  return svg(W,H,'Scenes by measured margin in '+unit+', from '+lo+' to '+hi,out)
 }
 return {line,heat,roc,histogram}
})();
