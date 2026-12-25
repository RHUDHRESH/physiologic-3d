// Equal-radius markers share a fixed offset from their pedestal tops.
// The editable elevation is local. Only exact presets have camera evidence.
function renderArenaEditor(host,data,imageURL){
 const presets=['base','critical_flip','nuisance_keep'].map((variant,i)=>{
  const scene=data.cases.find(c=>c.case_id==='triplet-005-'+variant);
  const {height,light_position}=scene.parameters;
  return {scene,label:['Original','Raise A','Relight'][i],A:Math.round(height.A*1000),B:Math.round(height.B*1000),light:Math.round(light_position[0]*100)};
 });
 const state=renderArenaEditor.state??={A:presets[0].A,B:presets[0].B,light:presets[0].light,hidden:false};
 const match=()=>!state.hidden&&presets.find(p=>p.A===state.A&&p.B===state.B&&p.light===state.light);
 const answers={A:'Orange is higher',B:'Teal is higher',SAME_WITHIN_25_MM:'Within 25 mm',CANNOT_DETERMINE:'Cannot determine'};
 const slider=(k,label,lo,hi)=>'<label class="aeSlider"><span>'+label+'</span><output id="aeOut'+k+'" for="ae'+k+'"></output>'+
  '<input type="range" id="ae'+k+'" min="'+lo+'" max="'+hi+'" step="1" aria-label="'+label+'"></label>';
 host.innerHTML='<div class="aeLayout">'+
  '<div class="aePanel"><div class="aeHead"><b>Side view</b><span>Drag a marker up or down</span></div>'+
  '<svg id="aeStage" viewBox="0 0 720 400" aria-label="Editable side view of the marker heights" role="img"></svg>'+
  '<div class="aePresets">'+presets.map((p,i)=>btn('aeSet'+i,p.label)).join('')+'</div>'+
  '<div class="aeProof"><span id="aeSource"></span>'+btn('aeInspect','View cameras','camera')+'</div></div>'+
  '<div class="aeControls box"><div class="aeVerdict" role="status"><span>Which marker is higher?</span><h2 id="aeResult"></h2><p id="aeGap"></p></div>'+
  slider('A','Orange pedestal · A',0,250)+slider('B','Teal pedestal · B',0,250)+slider('light','Light position',-50,50)+
  '<label class="aeShutter"><input type="checkbox" id="aeHide">Hide orange behind a screen</label>'+
  '<p class="aeFoot">Local geometry preview. The camera challenge uses the original MuJoCo recordings.</p>'+
  btn('aeDuel','Play the recorded challenge','play','primary')+'</div></div>';
 const svg=$('aeStage');
 function draw(){
  const {A,B,light,hidden}=state,gap=Math.abs(A-B);
  const verdict=modules['arena-core'].heightVerdict(A,B,hidden);
  const preset=match();
  $('aeResult').textContent=answers[verdict];
  $('aeGap').textContent=hidden?'The screen blocks marker A.':gap+' mm apart · '+(gap<=25?'Inside':'Outside')+' the 25 mm tolerance';
  $('aeSource').textContent=preset?'Recorded match · '+preset.scene.case_id:'Custom edit · Select a preset to see cameras';
  $('aeInspect').disabled=!preset;
  $('aeHide').checked=hidden;
  presets.forEach((p,i)=>$('aeSet'+i).setAttribute('aria-pressed',p===preset));
  for(const k of ['A','B','light']){
   const input=$('ae'+k),v=state[k];
   const value=k==='light'?(v===0?'Centered':Math.abs(v)+' cm '+(v<0?'left':'right')):v+' mm';
   input.value=v;input.disabled=hidden&&k==='A';
   input.setAttribute('aria-valuetext',value);
   $('aeOut'+k).textContent=input.disabled?'Hidden':value;
  }
  // A millimetre is one SVG unit. Keep the camera-facing view unforeshortened.
  const yA=302-A,yB=302-B,mid=(yA+yB)/2,lightX=360+light*7;
  const marker=(k,x,y)=>{
   const lit=50+(lightX-x)/14,shadow=(x-lightX)*(334-y)/1600;
   return '<defs><radialGradient id="aeBall'+k+'" cx="'+lit+'%" cy="23%" r="81%">'+
    (k==='A'?'<stop stop-color="#ffdb9c"/><stop offset=".26" stop-color="#ff9644"/><stop offset=".7" stop-color="#e3500e"/><stop offset="1" stop-color="#7f2c17"/>':
     '<stop stop-color="#afffe6"/><stop offset=".26" stop-color="#42e1c3"/><stop offset=".7" stop-color="#079a86"/><stop offset="1" stop-color="#03544d"/>')+
    '</radialGradient><linearGradient id="aeStand'+k+'"><stop stop-color="#405961"/><stop offset="'+lit+'%" stop-color="#8198a6"/><stop offset="1" stop-color="#354957"/></linearGradient></defs>'+
    '<ellipse fill="#06141e" opacity=".55" cx="'+(x+shadow/2)+'" cy="339" rx="'+(56+Math.abs(shadow)/2)+'" ry="9"/>'+
    '<g data-drag="'+k+'"><rect x="'+(x-51)+'" y="'+(y+32)+'" width="102" height="'+state[k]+'" fill="url(#aeStand'+k+')"/>'+
    '<path d="M'+(x-51)+' '+(y+32)+'h102" stroke="#bbccd2" stroke-width="2"/>'+
    '<circle cx="'+x+'" cy="'+y+'" r="32" fill="url(#aeBall'+k+')"/>'+
    '<circle cx="'+x+'" cy="'+y+'" r="48" fill="transparent"/>'+
    '<text x="'+x+'" y="'+(y+7)+'" font-size="22" font-weight="700" fill="#10242c">'+k+'</text></g>';
  };
  const grid=Array.from({length:11},(_,i)=>{
   const y=334-i*25;
   return '<path d="M65 '+y+'H696" stroke="#bddde9" opacity="'+(i%2?'.08':'.16')+'"/>'+
    (i%2?'':'<text x="35" y="'+(y+5)+'">'+i*25+'</text>');
  }).join('');
  const measure='<path d="M236 '+yB+'H360V'+yA+'H484" stroke="#d6ecee" stroke-dasharray="5 5" fill="none"/>'+
   '<path d="M352 '+yB+'h16m-8 0V'+yA+'m-8 0h16" stroke="#d6ecee" stroke-width="2"/>'+
   '<rect x="303" y="'+(mid-19)+'" width="114" height="38" rx="8" fill="#e7f5f2"/>'+
   '<text x="360" y="'+(mid+7)+'" fill="#122a34" font-size="21" font-weight="700">'+gap+' mm</text>';
  svg.innerHTML='<defs><radialGradient id="aeSky" cx="'+lightX/7.2+'%" cy="0%" r="100%"><stop stop-color="#365260"/><stop offset="1" stop-color="#101f29"/></radialGradient>'+
   '<pattern id="aeSlats" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#3f5663"/><path d="M0 0H8" stroke="#617b88"/></pattern></defs>'+
   '<rect width="720" height="400" fill="url(#aeSky)"/><g text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="16" fill="#bfd6df">'+
   '<text x="35" y="47">mm</text>'+grid+'<path d="M65 334H696" stroke="#86a2b2"/>'+
   marker('B',198,yB)+(hidden?'<rect x="432" y="12" width="180" height="322" rx="5" fill="url(#aeSlats)" stroke="#90a9b7"/><rect x="432" y="150" width="180" height="44" fill="#223744"/><text x="522" y="178" font-size="19" fill="white">View blocked</text>':marker('A',522,yA)+measure)+
   '<text x="198" y="377" fill="#71ead1" font-size="19">Teal · B</text><text x="522" y="377" fill="#ffae74" font-size="19">Orange · A</text></g>';
 }
 for(const k of ['A','B','light'])$('ae'+k).oninput=e=>{state[k]=e.target.valueAsNumber;draw()};
 $('aeHide').onchange=e=>{state.hidden=e.target.checked;draw()};
 presets.forEach(({A,B,light},i)=>on('aeSet'+i,()=>{Object.assign(state,{A,B,light,hidden:false});draw()}));
 on('aeDuel',()=>go('arena'));
 on('aeInspect',()=>{
  const p=match();if(!p)return;
  modal('Recorded views · '+p.label,'<img class="aeCamera" alt="Room view on the left and wrist camera on the right" src="'+esc(imageURL(p.scene.images.camera))+'">'+
   '<div class="row"><strong>'+esc(answers[p.scene.answer_text])+'</strong><span>'+p.scene.telemetry.margin_mm+' mm measured gap</span></div>',true);
 });
 let drag;
 svg.onpointerdown=e=>{
  const k=e.target.closest('[data-drag]')?.dataset.drag;
  if(!k||e.button!==0||drag)return;
  svg.setPointerCapture(e.pointerId);
  drag={k,y:e.clientY,start:state[k],id:e.pointerId};
 };
 svg.onpointermove=e=>{
  if(!drag||drag.id!==e.pointerId)return;
  state[drag.k]=Math.max(0,Math.min(250,Math.round(drag.start+(drag.y-e.clientY)*400/svg.getBoundingClientRect().height)));
  draw();
 };
 svg.onlostpointercapture=()=>{drag=null};
 draw();
}
