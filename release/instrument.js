// A scene is the join key for each recorded image, camera, trace and reference.
function sensorLab(){
 const archive=/*ARCHIVE*/;
 let data,angles,loading,custom=null,selected='triplet-010-critical_flip',model='0',condition='visual',channel='rgb',compare='base',camera='wrist',ball='A',filter='all',deg='all',failOnly=false,zoom=1;
 const lab=()=>document.querySelector('.instrument');
 const label={base:'Original',critical_flip:'Physical change',nuisance_keep:'Lighting change',unanswerable_occluded:'Occluded'};
 const routeName={wrist_horizontal_order:'Wrist orientation',world_height_order:'Relative height',occluded_world_height_order:'Occlusion'};
 const channels={rgb:'RGB',depth:'Depth',seg:'Mask',fit:'3D fit',blueprint:'Blueprint'};
 const text=x=>x==null?'—':esc(x);
 const format=(x,d=2)=>Number.isFinite(x)?x.toFixed(d):'—';
 const sign=x=>(x>0?'+':'')+x+'°';
 const answer=x=>({A:'A · orange',B:'B · teal',SAME_WITHIN_25_MM:'Within 25 mm',CANNOT_DETERMINE:'Cannot determine'})[x]||'Invalid';
 const fraction=x=>x.n?x.hits+' / '+x.n:'—';
 const percent=x=>x.n?+(100*x.hits/x.n).toFixed(1)+'%':'—';
 const imageURL=key=>archive?'data:image/'+(key.endsWith('.png')?'png':'webp')+';base64,'+archive.images[key]:'./evidence/'+key;
 const url=(c,view=camera,type=channel)=>imageURL(type==='blueprint'?c.images.blueprint:'angles/'+angles.cases[c.case_id].files[view+'_'+type].path);
 const source=c=>angles.cases[c.case_id];
 const wrist=c=>c.parameters.wrist_azimuth_deg;
 const traces=()=>model==='mine'?custom:data.pilots[+model].traces.filter(t=>t.condition===condition);
 const records=c=>traces().filter(t=>t.case_id===c.case_id).sort((a,b)=>a.shift-b.shift);
 const stats=c=>{const ts=records(c);return {n:ts.length,hits:ts.filter(t=>t.strict_correct&&t.strict_valid).length}};
 const side=c=>c.variant==='critical_flip'?'critical':c.variant;
 const getJson=async p=>{const res=await fetch('./evidence/'+p);if(!res.ok)throw Error('Evidence unavailable, HTTP '+res.status);return res.json()};
 async function load(){
  if(data&&angles)return;
  loading??=archive?Promise.resolve([archive.workspace,archive.angles]):Promise.all([getJson('workspace.json'),getJson('angles/index.json')]);
  try{[data,angles]=await loading;
   if(!data.cases.every(c=>source(c)?.match?.exact&&source(c).scene.answer===c.answer_text))throw Error('Sensor records do not match the reference cases.')
  }catch(e){loading=null;data=angles=null;throw e}
 }
 async function bytesFor(keys){
  let result=new Map(),queue=[...new Set(keys)];
  await Promise.all(Array.from({length:8},async()=>{
   while(queue.length){
    const k=queue.shift();
    if(archive){if(!archive.images[k])throw Error('Missing '+k);result.set(k,Uint8Array.from(atob(archive.images[k]),x=>x.charCodeAt(0)))}
    else {const response=await fetch(imageURL(k));if(!response.ok)throw Error('Image unavailable. Retry the export.');const bytes=new Uint8Array(await response.arrayBuffer());
     if(k.endsWith('.png')?bytes[0]!==137:String.fromCharCode(...bytes.slice(8,12))!=='WEBP')throw Error('Invalid image. Export stopped.');
     result.set(k,bytes)}
   }
  }));
  return key=>{if(!result.has(key))throw Error('Missing image '+key);return result.get(key)}
 }
 function getGroup(c){return data.cases.filter(x=>c.triplet_id?x.triplet_id===c.triplet_id:x.case_id===c.case_id)}
 function pick(){
  return data.cases.filter(c=>(filter==='all'||c.route===filter)&&(deg==='all'||wrist(c)===Number(deg))&&(!failOnly||stats(c).n>stats(c).hits))
 }
 async function deliver(button,kind,rows){
  const orig=button.innerHTML;button.disabled=true;button.textContent='Preparing…';
  try{
   if(!rows.length)throw Error('Choose a nonempty selection.');
   const keys=rows.map(c=>c.images.camera);
   if(kind==='sensor')for(const c of rows)for(const k of Object.keys(source(c).files))if(/^(exo|wrist)_/.test(k))keys.push('angles/'+source(c).files[k].path);
   const bytes=await bytesFor(keys);
   const files=kind==='sensor'?sensorFiles(rows,angles,bytes):proofKit(rows,data.pilots[0].traces.filter(t=>t.condition==='visual'),id=>bytes('pack40/'+id+'/camera.png')).files;
   saveBlob(kind==='sensor'?'PRIVATE-sensor-training-'+rows.length+'.zip':'camera-challenge-160.zip',modules.zip.zipStore(files),'application/zip')
  }catch(e){report(e.message)}finally{button.disabled=false;button.innerHTML=orig}
 }
 function switchPage(dest){go(dest)}
 function modelName(){return model==='mine'?'Imported predictions':data.pilots[+model].short_name}
 function modelFields(){
  const list=Object.fromEntries(data.pilots.map((p,i)=>[String(i),p.short_name]));
  if(custom)list.mine='Imported predictions';
  return '<div class="senseModels">'+select('sModel','Evaluation',list,model)+select('sCond','Evidence',model==='mine'?{visual:'Both cameras'}:{visual:'Both cameras',blueprint:'Blueprint',blind:'Question only'},condition)+'</div>'
 }
 function bindModel(draw){
  $('sModel').onchange=()=>{model=$('sModel').value;if(model==='mine')condition='visual';draw()};
  $('sCond').onchange=()=>{condition=$('sCond').value;draw()}
 }
 function dataset(){
  const pane=lab(),checked=scoreProof(data.cases,traces());
  const metrics=[['Correct responses',checked,'All observed trials'],['Physical change',checked.flipAfterBase,'When original was right'],['Lighting change',checked.lightAfterBase,'When original was right'],['Complete groups',checked.robust,'All 12 responses right']];
  pane.innerHTML=heading('Model results','Seed 42 · 40 MuJoCo scenes · four answer orders',btn('sScore','Import predictions','upload')+btn('sBlind','Blind kit','download')+btn('sTrain','Training data','download','primary'))+
  '<div class="row sModelRow">'+modelFields()+btn('sResult','Save scorecard','doc')+'</div>'+
  '<div class="box sNumbers">'+metrics.map(([title,m,sub])=>'<div><small>'+title+'</small><strong>'+fraction(m)+'</strong><small>'+sub+'</small></div>').join('')+'</div>'+
  '<div class="sFine">Strict scoring · Invalid responses count as misses. Comparisons require the same answer order. Recorded examples share geometry across interventions. The 40 scenes are public.</div>'+
  '<div class="sFilters">'+select('sTask','Capability',{all:'All tasks',...routeName},filter)+select('sAngle','Wrist azimuth',{all:'All angles',...Object.fromEntries([...new Set(data.cases.map(wrist))].map(x=>[String(x),sign(x)]))},deg)+
  '<label><input id="sErrors" type="checkbox" '+(failOnly?'checked':'')+'> Has an error</label>'+btn('sClear','Reset','','ghost')+'<span class="sGrow"></span><strong id="sTotal"></strong></div>'+
  '<section class="sTable box"><table><thead><tr><th>Camera pair</th><th>Task</th><th>Condition</th><th>Azimuth</th><th>Margin</th><th>Reference</th><th>Correct</th></tr></thead><tbody id="sTableRows"></tbody></table></section><input id="sUpload" type="file" accept=".jsonl,.ndjson" hidden>';
  const draw=()=>{
   const rows=pick();$('sTotal').textContent=rows.length+' scenes';$('sTrain').disabled=!rows.length;
   $('sTableRows').innerHTML=rows.map((c,i)=>{const st=stats(c);return '<tr><td><button id="sRow'+i+'" class="sThumb"><img loading="lazy" alt="View '+esc(c.case_id)+'" src="'+imageURL(c.images.camera)+'"></button></td><td>'+routeName[c.route]+'<small>'+esc(c.case_id)+'</small></td><td>'+label[c.variant]+'</td><td>'+sign(wrist(c))+'</td><td>'+(c.telemetry.margin_mm==null?'—':format(Math.abs(c.telemetry.margin_mm))+' mm')+'</td><td>'+answer(c.answer_text)+'</td><td><span class="pill '+(!st.n?'grey':st.n===st.hits?'':'hold')+'">'+fraction(st)+'</span></td></tr>'}).join('')||'<tr><td colspan="7">No matching scenes. Reset the filters to see all records.</td></tr>';
   rows.forEach((c,i)=>$('sRow'+i).closest('tr').onclick=()=>{selected=c.case_id;compare='base';switchPage('settings')})
  };
  draw();bindModel(dataset);
  $('sTask').onchange=()=>{filter=$('sTask').value;draw()};
  $('sAngle').onchange=()=>{deg=$('sAngle').value;draw()};
  $('sErrors').onchange=()=>{failOnly=$('sErrors').checked;draw()};
  on('sClear',()=>{filter=deg='all';failOnly=false;dataset()});
  on('sTrain',()=>deliver($('sTrain'),'sensor',pick()));
  on('sBlind',()=>deliver($('sBlind'),'blind',data.cases));
  on('sScore',()=>$('sUpload').click());
  $('sUpload').onchange=async event=>{
   const f=event.target.files[0];if(!f)return;event.target.value='';
   try{
    if(f.size>2000000)throw Error('Upload a predictions JSONL file under 2 MB.');
    custom=readProofPredictions(data.cases,data.pilots[0].traces.filter(t=>t.condition==='visual'),await f.text());
    model='mine';condition='visual';dataset();report('Scored 160 responses. Imported results stay in this tab.')
   }catch(e){report(e.message)}
  };
  on('sResult',()=>saveBlob('PRIVATE-camera-scorecard.json',JSON.stringify({model:modelName(),condition,seed:42,scoring:'Strict. Invalid replies count as misses. Group success requires all 12 answers. Full study, independent of table filters.',metrics:checked,records:traces().map(({case_id,shift,strict_valid,strict_correct,normalized})=>({case_id,shift,strict_valid,strict_correct,semantic:normalized?.semantic_text}))},null,2),'application/json'));
 }
 function inspectCalibration(c){
  const a=source(c),cam=a.cameras[camera],stats=a.picture_stats[camera];
  function matrix(name,arr){return '<div><h3>'+name+'</h3><pre>'+arr.map(row=>row.map(x=>x.toFixed(5).padStart(11)).join(' ')).join('\n')+'</pre></div>'}
  modal('Camera calibration · '+(camera==='wrist'?'Wrist':'Room'),'<div class="sCal stack">'+matrix('Intrinsic matrix K · native 512 × 512 px',cam.K)+matrix('World from optical frame · translation in metres',cam.world_from_optical)+
   '<p>Camera origin in metres · '+stats.camera_position_m.join(', ')+'</p><p class="muted">The image previews are 384 × 384. Scale the first two rows of K by 0.75 for those files. Depth previews are color mapped. Source coordinates and center fits refer to the native sensor arrays.</p>'+
   btn('sCalSave','Download calibration','download')+'</div>');
  on('sCalSave',()=>saveBlob(c.case_id+'-camera.json',JSON.stringify({case_id:c.case_id,cameras:a.cameras,resolution:[512,512],parameters:c.parameters},null,2),'application/json'))
 }
 function inspectTrials(c){
  const ts=records(c);
  modal('Recorded responses', '<p>'+esc(modelName())+' · '+esc(condition)+' · '+esc(c.case_id)+'</p><p>'+esc(c.question)+'</p>'+
   ts.map(t=>'<details class="sTrace"><summary>Order '+(t.shift+1)+' · '+(t.strict_valid?answer(t.normalized.semantic_text):'Invalid format')+' · '+(t.strict_correct?'Correct':'Miss')+'</summary><pre>'+esc(t.raw_response)+'</pre></details>').join('')+
   (!ts.length?'<p>No observations for this scene.</p>':'')+'<small>Reference · '+answer(c.answer_text)+'. Each order permutes option letters. Scoring uses their meaning.</small>')
 }
 function study(){
  const c=data.cases.find(x=>x.case_id===selected),group=getGroup(c);
  const ref=group[0],a=source(c),fit=a.fit[camera][ball],ps=a.picture_stats[camera];
  const hidden=!c.triplet_id, physical=group.find(x=>x.variant==='critical_flip'),lit=group.find(x=>x.variant==='nuisance_keep');
  const pair=hidden?[c,c]:[ref,c.variant==='base'?(compare==='light'?lit:physical):c];
  const view=(x,i)=>hidden?(i?'wrist':'exo'):camera;
  const signed=x=>x>0?'+'+format(x):format(x);
  function shot(x,i){
   const current=view(x,i),measurement=source(x).fit[current][ball],score=stats(x),active=hidden?camera===current:x.case_id===selected;
   const pos=measurement?.fitted_px;
   const marker=pos&&channel==='rgb'?'<span class="aim" style="left:'+pos[0]*100/512+'%;top:'+pos[1]*100/512+'%"></span>':'';
   const desc=hidden?(i?'Wrist camera':'Room camera'):label[x.variant];
   const az=current==='wrist'?sign(wrist(x)):'Room view';
   return '<button id="shot'+i+'" class="sShot" aria-pressed="'+active+'"><span class="sFrame"><img alt="'+desc+' · '+channels[channel]+'" src="'+url(x,current)+'" style="transform:scale('+zoom+')">'+(zoom===1?marker:'')+'<span class="sTag">'+desc+'</span><span class="sAz">'+(channel==='blueprint'?'Plan':az)+'</span></span><span class="sCap"><span>'+answer(x.answer_text)+'</span><b class="'+(score.hits===score.n?'':'warning')+'">'+fraction(score)+' correct</b></span></button>'
  }
  const shown=stats(c);
  const route=c.route==='wrist_horizontal_order';
  const sceneTitle=route?'Which ball is farther right from the wrist camera’s point of view?':'Which marker is higher above the table?';
  const sceneDetail=hidden?'Hidden markers require abstention.':pair[1]===lit?'Only lighting changes. The answer stays the same.':route?'The camera moves from '+sign(wrist(ref))+' to '+sign(wrist(physical))+'. The correct answer changes.':'Marker A moves '+signed((physical.parameters.height.A-ref.parameters.height.A)*1000)+' mm vertically. The correct answer changes.';
  const z=a.scene.physics_centres_m[ball];
  const coordinates=arr=>arr?arr.map(v=>format(v,3)).join('   '):'Hidden';
  const selectedIndex=data.cases.indexOf(c);
  const azList=[...new Set(data.cases.map(wrist))].sort((a,b)=>a-b);
  const sceneGroups=data.cases.filter(x=>x.variant==='base'||!x.triplet_id);
  lab().innerHTML=heading('Robot vision tests','MuJoCo '+angles.mujoco_version+' · Seed 42 · '+data.cases.length+' recorded scenes',(typeof showSweep==='function'?btn('sSweep','Move camera','rotate'):'')+btn('sensorResults','Score models','list')+btn('sensorExport','Export scene','download','primary'))+
  '<div class="sWork"><div class="sLeft"><section class="box sStage"><div class="sTools"><div class="seg">'+Object.entries(channels).map(([key,val])=>btn('channel'+key,val)).join('')+'</div><div class="line">'+(hidden?'':'<div class="seg">'+btn('camW','Wrist')+btn('camE','Room')+'</div>')+btn('sZoom',zoom===1?'2×':'1×')+'</div></div>'+
  '<div class="sPair">'+pair.map(shot).join('')+'</div><div class="sBelow"><div><h2>'+sceneTitle+'</h2><p class="muted">'+sceneDetail+'</p></div>'+(!hidden?'<div class="seg">'+btn('geometry','Geometry')+btn('lighting','Lighting')+'</div>':'')+'</div></section>'+
  '<div class="box sRuns"><div class="row"><h2>Scene groups</h2><div class="line">'+tool('sPrev','Previous scene','back')+'<span>'+String(selectedIndex+1).padStart(2,'0')+' / 40</span>'+tool('sNext','Next scene','next')+'</div></div><div class="sReel">'+sceneGroups.map((x,k)=>'<button id="sGroup'+k+'" aria-pressed="'+(x.cluster_id===c.cluster_id)+'"><img src="'+url(x,'wrist','rgb')+'" alt="Group '+(k+1)+'"><span>'+String(k+1).padStart(2,'0')+' · '+(x.triplet_id?x.route==='world_height_order'?'Height':'Wrist':'Hidden')+'</span></button>').join('')+'</div></div></div>'+
  '<section class="box sInspector"><div class="row"><h2>Measurements</h2><span class="pill">'+icon('check')+' '+c.checks_passed+'/'+c.checks_total+'</span></div><small>'+esc(c.case_id)+'</small>'+
  '<div class="sControl">'+rangeRow('anglePick','Wrist azimuth',0,azList.length-1,azList.indexOf(wrist(c)))+'<small>Browse recorded poses across scenes</small></div>'+
  '<div class="seg sBall">'+btn('sA','<i></i> A · Orange')+btn('sB','<i></i> B · Teal')+'</div>'+
  '<div class="summary sVals">'+info('Center XYZ · m',coordinates(z))+info('Sensor estimate · m',coordinates(fit.fitted_world_m))+info('Fit error',fit.visible?format(fit.error_mm,4)+' mm':'Hidden')+info('Visible area',num(fit.visible_pixels)+' px')+info('Median surface depth',fit.visible?format(ps.ball_surface_depth_median_m[ball],4)+' m':'—')+info('Separation',a.margin_mm==null?'Hidden':format(Math.abs(a.margin_mm))+' mm')+info('Settled contacts',a.scene.contacts)+
  '</div><div class="row sLinks">'+btn('sCal','Calibration','sliders','ghost green')+btn('sMeta','Raw JSON','download','ghost')+'</div>'+
  '<div class="rule">'+modelFields()+'<div class="row sStats"><b>'+fraction(shown)+' correct</b>'+btn('sTrace','Responses '+icon('right'),'','ghost green')+'</div><small>Scores use the selected evidence and all available answer orders.</small></div></section></div>'+
  '<div class="sFine">Select an image to inspect its measurements. Crosshairs show the fitted center. Depth is color mapped. Camera azimuth describes the viewpoint. Joint encoders are unavailable. The two RGB cameras together form the visual model input.</div>';
  function choose(x){selected=x.case_id;study()}
  for(let k=0;k<2;k++)on('shot'+k,()=>{if(hidden)camera=view(c,k);choose(pair[k])});
  for(const k of Object.keys(channels)){
   $('channel'+k).setAttribute('aria-pressed',k===channel);
   on('channel'+k,()=>{channel=k;study()})
  }
  if(!hidden){
   $('geometry').setAttribute('aria-pressed',pair[1]===physical);$('lighting').setAttribute('aria-pressed',pair[1]===lit);
   on('geometry',()=>{compare='base';choose(physical)});on('lighting',()=>{compare='light';choose(lit)});
   for(const [id,view] of [['camW','wrist'],['camE','exo']]){$(id).setAttribute('aria-pressed',camera===view);on(id,()=>{camera=view;study()})}
  }
  on('sZoom',()=>{zoom=zoom===1?2:1;study()});
  for(const marker of ['A','B']){$('s'+marker).setAttribute('aria-pressed',marker===ball);on('s'+marker,()=>{ball=marker;study()})}
  $('anglePickValue').textContent=sign(wrist(c));
  $('anglePick').style.setProperty('--fill',azList.indexOf(wrist(c))/(azList.length-1)*100+'%');
  $('anglePick').oninput=e=>{$('anglePickValue').textContent=sign(azList[+e.target.value]);e.target.style.setProperty('--fill',e.target.value/(azList.length-1)*100+'%')};
  $('anglePick').onchange=e=>{
   const candidates=data.cases.filter(x=>wrist(x)===azList[+e.target.value]);camera='wrist';
   choose(candidates.find(x=>x.cluster_id===c.cluster_id)||candidates.find(x=>x.route===c.route)||candidates[0])
  };
  const reel=lab().querySelector('.sReel');
  sceneGroups.forEach((x,k)=>{on('sGroup'+k,()=>{compare='base';choose(getGroup(x)[1]||x)});if(x.cluster_id===c.cluster_id)reel.scrollLeft=$('sGroup'+k).offsetLeft-reel.clientWidth/2+45});
  on('sPrev',()=>choose(data.cases[(selectedIndex+39)%40]));on('sNext',()=>choose(data.cases[(selectedIndex+1)%40]));
  if($('sSweep'))on('sSweep',showSweep);
  bindModel(study);on('sTrace',()=>inspectTrials(c));on('sCal',()=>inspectCalibration(c));
  on('sMeta',()=>saveBlob(c.case_id+'-PRIVATE.json',JSON.stringify({scene:c,sensors:a,responses:records(c)},null,2),'application/json'));
  on('sensorExport',()=>deliver($('sensorExport'),'sensor',[c]));on('sensorResults',()=>go('data'))
 }
 async function render(dest){
  main.innerHTML='<div class="instrument"><div class="pad muted">Opening sensor records…</div></div>';
  const token=lab();
  const ui={imageURL,study:()=>go('settings'),data:()=>go('data'),report};
  if(dest==='generate'){renderCameraOrder(token,ui);return}
  try{
   await load();if(lab()!==token)return;
   if(['arena','editor','stress'].includes(dest))renderArena(token,dest,data,imageURL);
   else if(dest==='settings')study();else dataset()
  }catch(e){token.innerHTML='<div class="box empty"><h2>Unable to load sensor evidence</h2><p>'+esc(e.message)+'</p>'+btn('labRetry','Retry')+'</div>';on('labRetry',()=>render(dest))}
 }
 return {render}
}
