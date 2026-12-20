// Side-by-side reading of one robot-camera triplet: blink, slide or pixel difference between the Original and one edited scene.
// html() renders every scene and its facts once; bind() only switches what is shown, so it needs nothing but the container.
const cameraCompare=(()=>{
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
 const BLINK_MS=700,NOISE=32;// A pixel differs when any RGB channel moves by more than 32 of 255.
 const modes=[['blink','Blink'],['slide','Slide'],['diff','Difference']];
 const cross='<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
 const pressed=on=>' aria-pressed="'+on+'"';

 function html({scenes,start}={}){
  if(!Array.isArray(scenes)||scenes.length<2)return '<p class="cmpMsg">A comparison needs at least two scenes.</p>';
  const n=scenes.length,active=Math.min(n-1,Math.max(1,Math.trunc(Number(start??1))||1)),base=scenes[0].label;
  const pick=n>2?'<div class="cmpSeg" role="group" aria-label="Compare the Original with">'+scenes.slice(1).map((s,j)=>'<button type="button" data-cmp-scene="'+(j+1)+'"'+pressed(j+1===active)+'>'+esc(s.label)+'</button>').join('')+'</div>'
   :'<span class="cmpPair">'+esc(base)+' vs '+esc(scenes[1].label)+'</span>';
  const facts=(s,i)=>'<div class="cmpFacts" data-cmp-facts="'+i+'"'+(i===active?'':' hidden')+'>'+
   (s.change?'<p class="cmpChange">'+esc(s.change)+'</p>':'')+'<p class="cmpRef">Reference · '+esc(s.reference)+'</p>'+
   (s.reply==null?'':'<p class="cmpSaid'+(s.wrong?' cmpMiss':'')+'">'+(s.wrong?cross:'')+'Model said · '+esc(s.reply)+(s.wrong?' <b>Miss</b>':'')+'</p>')+'</div>';
  return '<div class="cmp"><div class="cmpBar">'+pick+'<div class="cmpSeg" role="group" aria-label="View">'+
   modes.map(([m,t])=>'<button type="button" data-cmp-mode="'+m+'"'+pressed(m==='blink')+'>'+t+'</button>').join('')+'</div></div>'+
   '<div class="cmpStage" tabindex="0" role="group" aria-label="Comparison stage. In Blink, Space pauses or plays." data-mode="blink">'+
   '<canvas hidden role="img" aria-label="Pixels that differ"></canvas>'+
   scenes.map((s,i)=>'<img src="'+esc(s.image)+'" alt="'+esc(s.label+(s.change?' ('+s.change+')':'')+'. Room camera on the left, wrist camera on the right.')+'" data-label="'+esc(s.label)+'" draggable="false"'+(i&&i!==active?' hidden':'')+'>').join('')+
   '<div class="cmpLine" hidden></div><input class="cmpRange" type="range" min="0" max="100" step="1" value="50" aria-label="Divider position" hidden>'+
   '<span class="cmpTag" aria-hidden="true">'+esc(scenes[active].label)+'</span><span class="cmpTag cmpTagR" aria-hidden="true" hidden></span></div>'+
   '<div class="cmpFoot"><button type="button" data-cmp-play>Pause</button><span class="cmpHint" hidden>Drag the divider, or Tab to it and use the arrow keys.</span>'+
   '<p class="cmpPct" hidden><i aria-hidden="true"></i><span></span></p><p class="cmpMsg" role="status" hidden></p></div>'+
   '<div class="cmpAbout" aria-live="polite">'+scenes.map((s,i)=>i?facts(s,i):'').join('')+'</div></div>'
 }

 // Grey, dimmed copy of the Original with every differing pixel painted #e0401f; pct is the share of painted pixels.
 async function difference(a,b){
  const ready=im=>im.complete&&im.naturalWidth?Promise.resolve():im.decode();
  await Promise.all([ready(a),ready(b)]);
  const w=a.naturalWidth,h=a.naturalHeight;
  if(!w||w!==b.naturalWidth||h!==b.naturalHeight)return {error:'Difference unavailable: the two images are not the same size.'};
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const g=c.getContext('2d',{willReadFrequently:true});
  g.drawImage(a,0,0);const out=g.getImageData(0,0,w,h),p=out.data;
  g.clearRect(0,0,w,h);g.drawImage(b,0,0);const q=g.getImageData(0,0,w,h).data;
  let n=0;
  for(let k=0;k<p.length;k+=4){
   if(Math.max(Math.abs(p[k]-q[k]),Math.abs(p[k+1]-q[k+1]),Math.abs(p[k+2]-q[k+2]))>NOISE){p[k]=224;p[k+1]=64;p[k+2]=31;n++}
   else p[k]=p[k+1]=p[k+2]=Math.round(28+.45*(.299*p[k]+.587*p[k+1]+.114*p[k+2]));
   p[k+3]=255
  }
  return {image:out,pct:100*n/(w*h)}
 }

 function bind(root){
  const q=s=>root.querySelector(s),box=q('.cmp'),stage=q('.cmpStage');
  if(!box||!stage)return ()=>{};
  const imgs=[...stage.querySelectorAll('img')],canvas=q('.cmpStage canvas'),range=q('.cmpRange'),line=q('.cmpLine'),play=q('[data-cmp-play]');
  const hint=q('.cmpHint'),pct=q('.cmpPct'),msg=q('.cmpMsg'),tagL=q('.cmpTag'),tagR=q('.cmpTagR'),off=new AbortController(),on={signal:off.signal};
  const first=imgs.findIndex((im,i)=>i&&!im.hidden);
  const st={mode:'blink',scene:first>0?first:1,shown:true,playing:!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches};
  const diffs=new Map(),label=i=>imgs[i].dataset.label;
  let timer=0,painted=-1,drag=null;

  // The blink itself: one hidden toggle and one label swap, nothing animated.
  function frame(){
   const top=st.mode==='slide'||st.mode==='blink'&&st.shown;
   imgs.forEach((im,i)=>{if(i)im.hidden=!(top&&i===st.scene)});
   tagL.textContent=st.mode==='blink'&&st.shown?label(st.scene):label(0)
  }
  function tick(){
   if(!box.isConnected){st.playing=false;sync();return}
   st.shown=!st.shown;frame()
  }
  function sync(){
   const want=st.mode==='blink'&&st.playing&&box.isConnected;
   if(want&&!timer)timer=setInterval(tick,BLINK_MS);
   if(!want&&timer){clearInterval(timer);timer=0}
   play.textContent=st.playing?'Pause':'Play'
  }
  function place(x){
   const v=Math.min(100,Math.max(0,x));
   stage.style.setProperty('--cmp-pos',v+'%');range.value=Math.round(v)
  }
  function render(){
   const {mode,scene}=st,res=diffs.get(scene),diff=mode==='diff';
   stage.dataset.mode=mode;
   box.querySelectorAll('[data-cmp-mode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.cmpMode===mode));
   box.querySelectorAll('[data-cmp-scene]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.cmpScene===scene));
   box.querySelectorAll('[data-cmp-facts]').forEach(f=>{f.hidden=+f.dataset.cmpFacts!==scene});
   line.hidden=range.hidden=hint.hidden=tagR.hidden=mode!=='slide';
   play.hidden=mode!=='blink';tagL.hidden=diff;
   tagR.textContent=label(scene);
   range.setAttribute('aria-label','Divider: '+label(0)+' on the left, '+label(scene)+' on the right');
   frame();sync();
   if(diff&&!diffs.has(scene)){
    diffs.set(scene,null);// computed once per pair, the first time it is asked for
    difference(imgs[0],imgs[scene]).catch(()=>({error:'Difference unavailable: this browser would not let the page read the image pixels.'}))
     .then(r=>{diffs.set(scene,r);if(!off.signal.aborted)render()})
   }
   const ok=diff&&res?.image;
   canvas.hidden=pct.hidden=!ok;msg.hidden=!(diff&&res?.error);msg.textContent=diff&&res?.error||'';
   if(!ok)return;
   if(painted!==scene){canvas.width=res.image.width;canvas.height=res.image.height;canvas.getContext('2d').putImageData(res.image,0,0);painted=scene}
   canvas.setAttribute('aria-label','Pixels that differ between '+label(0)+' and '+label(scene)+', marked in red on a grey copy of '+label(0));
   pct.dataset.cmpPct=res.pct;
   pct.lastChild.textContent=(res.pct===0?'0':res.pct<.1?'Under 0.1':res.pct.toFixed(1))+'% of pixels differ'
  }

  box.addEventListener('click',e=>{
   const b=e.target.closest('button');
   if(!b||!box.contains(b))return;
   if(b.dataset.cmpMode){st.mode=b.dataset.cmpMode;st.shown=true}
   else if(b.dataset.cmpScene){st.scene=+b.dataset.cmpScene;st.shown=true}
   else if(b.hasAttribute('data-cmp-play'))st.playing=!st.playing;
   else return;
   clearInterval(timer);timer=0;// each choice restarts the 700 ms phase
   render()
  },on);
  stage.addEventListener('keydown',e=>{
   if(e.target!==stage||st.mode!=='blink'||e.key!==' ')return;
   e.preventDefault();st.playing=!st.playing;sync()
  },on);
  const at=e=>{const r=stage.getBoundingClientRect();return (e.clientX-r.left)/r.width*100};
  stage.addEventListener('pointerdown',e=>{
   if(st.mode!=='slide'||e.button>0)return;
   drag=e.pointerId;try{stage.setPointerCapture(e.pointerId)}catch{}
   place(at(e));e.preventDefault()
  },on);
  stage.addEventListener('pointermove',e=>{if(e.pointerId===drag)place(at(e))},on);
  for(const t of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(t,e=>{if(e.pointerId===drag)drag=null},on);
  range.addEventListener('input',()=>place(+range.value),on);
  const fit=()=>{if(imgs[0].naturalWidth)stage.style.setProperty('--cmp-r',imgs[0].naturalWidth/imgs[0].naturalHeight)};
  imgs[0].addEventListener('load',fit,on);fit();
  render();
  return ()=>{off.abort();clearInterval(timer);timer=0}
 }
 return {html,bind}
})();
