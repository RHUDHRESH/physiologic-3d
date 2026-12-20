function visionStudio(){
 const {makeVision,verifyVision}=modules['vision-maker'],{visionFiles,visionGrade}=modules['vision-kit'];
 const names={right:'Which part is on the right?',higher:'Which part is taller?',clearance:'Can the gripper fit around it?',count:'How many parts are on the right?',occlusion:'Is the line of sight blocked?',nearest:'Which part is closest to the target?',mixed:'Mix all six questions'};
 const short={reach:'Arm reach',limits:'Joint limits',grip:'Gripper opening',collision:'Fixture collision',pick:'Pick feasibility',right:'Left and right',higher:'Height',clearance:'Gripper fit',count:'Counting',occlusion:'Line of sight',nearest:'Distance',mixed:'Mixed skills'};
 const base={family:'right',seed:42,count:100,angle:25,spread:0,objects:5,tolerance:10,grip:50,lighting:false};
 const bounds={seed:[0,999999],count:[1,500],angle:[-90,90],spread:[0,90],objects:[2,8],tolerance:[0,50],grip:[10,100]};
 function normalize(obj){
  const clean={};
  for(const key of Object.keys(base)){
   const v=obj[key],b=bounds[key];
   if(b?(!Number.isInteger(v)||v<b[0]||v>b[1]):key==='lighting'?typeof v!=='boolean':typeof v!=='string'||!Object.hasOwn(names,v))throw Error('Invalid '+key+'. Check the test settings.');
   clean[key]=v
  }
  return clean
 }
 let armRun=false,armInitial,armDeep=location.hash==='#arm';
 let spec={...base},run,elapsed,grade,currentIndex=0,filter='all',show=false;
 try{spec=normalize(JSON.parse(localStorage.getItem('vision-draft-v1')))}catch{}
 function rememberDraft(){try{localStorage.setItem('vision-draft-v1',JSON.stringify(spec))}catch{}}
 function arm(family){
  history.replaceState(null,'','#arm');
  window.scrollTo(0,0);
  armDesigner(main,input=>{armInitial=copy(input);generate(input)},armInitial,{family:typeof family==='string'?family:undefined,loadOrder:openOrder,back:()=>create('arm')})
 }
 function openOrder(input){
  if(busy)return;
  if(dialog.open)dialog.close();
  armInitial=input;
  arm('pick');
  $('armReview').click();
 }
 function custom(){main.innerHTML='<section id="myRules"></section>';customRecipe($('myRules'))}
 function openMode(which){create(which)}
 function create(initial){
  if(busy)return;
  setStudio(false,true);
  screen='settings';
  for(const el of document.querySelectorAll('nav button'))el.setAttribute('aria-current',el.id==='settings'?'page':'false');
  $('count').hidden=true;
  for(const id of ['modeGrid','modeSensors','modeVision'])$(id).setAttribute('aria-pressed',id==='modeVision');
  guideCreate({
   back:create,order:()=>openOrder(),
   arm:family=>{armInitial=undefined;arm(family)},
   parts:family=>{spec={...base,family};rememberDraft();history.replaceState(null,'','#parts');design()},
   floor:family=>{
    if(family==='rules')return custom();
    const d=templateDraft(family==='sizing'?4:family==='visibility'?1:['capacity','placement','groups'].includes(family)?5:0);
    d.spec.family=family;d.spec.mode='standard';d.name=families[family];d.autoName=false;
    setStudio(false);start(d)
   },
   camera:family=>{
    setStudio(true);go('generate');
    const form=main.querySelector('.sgen form');
    form.elements.route.value=family==='hidden'?'':family;
    form.elements.occluded.value=family==='hidden'?3:0;
    form.dispatchEvent(new Event('input'))
   }
  },typeof initial==='string'?initial:undefined)
 }
 function design(){
  history.replaceState(null,'','#parts');
  const slider=(id,title,unit='')=>rangeRow('v_'+id,title,...bounds[id],spec[id],unit);
  main.innerHTML=heading('Create vision tests','Choose a skill. Adjust the scene. Make a set of questions with a separate answer key.',btn('vArm','Pick-and-place arm','cube','primary')+btn('vLoad','Load settings','upload')+btn('vSave','Save settings','download'))+
  '<div class="vDesign"><div class="vLeft"><section class="box vPlate"><div class="row vTop"><div class="line"><span class="vDot"></span><b>Test preview</b><small id="vFamily"></small></div>'+btn('vShuffle','New layout','rotate','ghost green')+'</div>'+
  '<div id="vScene"></div><div class="vCaption"><div class="row"><b>What the AI sees</b>'+btn('vReveal','Show answer','','ghost green')+'</div><p id="vQuestion"></p><p id="vAnswer" class="note" hidden></p></div></section>'+
  '<div class="vAlso"><h2>Other tests you can make</h2><div class="vLinks">'+btn('vCamera','3D camera tests','cube')+btn('vFloor','Routes and pallets','grid')+btn('vRules','Combine pass rules','sliders')+'</div></div></div>'+
  '<form id="vConfig" class="box vConfig">'+select('vSkill','What should the robot work out?',names,spec.family)+
  '<div class="vDials">'+slider('angle','Camera angle','°')+slider('objects','Parts on the table')+
  '<div id="vTie">'+slider('tolerance','Call it a tie within',' mm')+'</div><div id="vGrip">'+slider('grip','Gripper opening',' mm')+'</div></div>'+
  '<div class="rule vDials"><b>What changes between tests?</b><small>Each test places the parts in new positions.</small>'+slider('spread','Vary camera angle by up to','°')+
  '<label class="vCheck"><input type="checkbox" id="vLight" '+(spec.lighting?'checked':'')+'> Vary the lighting</label></div>'+
  pair(input('vCount','Tests · up to 500',spec.count,1,500),input('vSeed','Layout seed',spec.seed,0,999999))+
  '<small>Reuse a seed and settings to recreate a set.</small><button id="vMake" class="primary" type="submit"></button><small id="vIssue" role="status"></small></form></div>'+
  '<input id="vRecipe" type="file" accept=".json" hidden>';
  function preview(){
   const valid=$('vConfig').checkValidity();
   $('vMake').disabled=!valid;
   if(!valid)return;
   spec.family=$('vSkill').value;spec.lighting=$('vLight').checked;spec.count=+$('vCount').value;spec.seed=+$('vSeed').value;
   for(const key of ['angle','objects','tolerance','grip','spread']){
    const el=$('v_'+key),n=spec[key]=+el.value;
    el.style.setProperty('--fill',100*(n-el.min)/(el.max-el.min)+'%');
    $(el.id+'Value').textContent=n+(['angle','spread'].includes(key)?'°':key==='objects'?'':' mm')
   }
   $('vTie').hidden=!['right','higher','mixed'].includes(spec.family);
   $('vGrip').hidden=!['clearance','mixed'].includes(spec.family);
   $('vMake').innerHTML='Generate '+spec.count+(spec.count===1?' test':' tests')+icon('next');
   try{
    const row=makeVision({...spec,count:1}).rows[0];
    if(!verifyVision(row))throw Error('Unable to verify this layout. Choose another seed.');
    $('vScene').innerHTML=row.svg;
    $('vFamily').textContent=short[row.meta.family]+' · '+(+row.meta.angle.toFixed(1))+'°';
    $('vQuestion').textContent=row.question;
    $('vAnswer').textContent='Answer · '+row.answer;
    $('vIssue').textContent='';rememberDraft()
   }catch(e){$('vIssue').textContent=e.message;$('vMake').disabled=true;$('vScene').replaceChildren();$('vQuestion').textContent='';$('vAnswer').textContent=''}
  }
  $('vConfig').oninput=preview;
  $('vConfig').onsubmit=e=>{e.preventDefault();preview();if(!$('vMake').disabled)generate()};
  on('vShuffle',()=>{$('vSeed').value=(spec.seed+1)%1000000;preview()});
  on('vReveal',()=>{$('vAnswer').hidden=!$('vAnswer').hidden;$('vReveal').textContent=$('vAnswer').hidden?'Show answer':'Hide answer'});
  on('vArm',arm);on('vCamera',()=>openMode('camera'));on('vFloor',()=>openMode('floor'));on('vRules',custom);
  on('vSave',()=>{if(!$('vConfig').reportValidity())return;saveBlob('vision-settings.json',JSON.stringify(spec,null,2),'application/json')});
  on('vLoad',()=>$('vRecipe').click());
  $('vRecipe').onchange=async e=>{const f=e.target.files[0];if(!f)return;e.target.value='';try{
    if(f.size>64000)throw Error('Choose a small test settings file.');
    spec=normalize(JSON.parse(await f.text()));design()
   }catch(error){report(error.message)}};
  preview()
 }
 function generate(input){
  const requested=copy(input||spec);
  const maker=input?modules.arm.makeArm:makeVision,check=input?modules.arm.verifyArm:verifyVision;
  busy=true;window.scrollTo(0,0);
  main.innerHTML='<div class="box empty" role="status"><h2>Creating '+requested.count+(requested.count===1?' test':' tests')+'</h2><div id="buildingImage"></div><progress id="buildProgress" max="'+requested.count+'"></progress><p id="buildingText">Drawing the scenes…</p></div>';
  setTimeout(async()=>{
   try{
    const start=performance.now(),next=maker(requested);
    if(next.rows.length!==requested.count||new Set(next.rows.map(r=>r.id)).size!==next.rows.length)throw Error('Unexpected test count or duplicate identifier. Try a different set.');
    for(let i=0;i<next.rows.length;i+=25){
     const batch=next.rows.slice(i,i+25);
     if(!batch.every(r=>check(r)))throw Error('The batch did not pass verification. Change the seed and try again.');
     $('buildingImage').innerHTML=batch.at(-1).svg;
     $('buildProgress').value=i+batch.length;
     $('buildingText').textContent=(i+batch.length)+' of '+requested.count+' answers checked';
     await new Promise(done=>setTimeout(done,0));
    }
    armRun=!!input;run=next;elapsed=performance.now()-start;grade=null;filter='all';show=armRun&&run.spec.family==='pick';currentIndex=0;
    try{localStorage.setItem('last-visual-order-v1',JSON.stringify({arm:armRun,spec:run.spec}))}catch{}
    if(armRun)try{
      const prior=JSON.parse(localStorage.getItem('arm-recent-v1')||'[]');
      const other=Array.isArray(prior)?prior.filter(x=>JSON.stringify(x)!==JSON.stringify(run.spec)):[];
      localStorage.setItem('arm-recent-v1',JSON.stringify([run.spec,...other.slice(0,7)]))
    }catch{}
    busy=false;go('data')
   }catch(e){busy=false;if(input){openOrder(input);$('notice').textContent=e.message}else{go('settings');report(e.message)}}
  },40)
 }
 function download(kind){
  try{
   if(!run.rows.every(r=>(armRun?modules.arm.verifyArm:verifyVision)(r)))throw Error('Verification failed.');
   saveBlob((kind==='blind'?'':'PRIVATE-')+(armRun?'arm-':'vision-')+kind+'-'+run.spec.seed+'.zip',modules.zip.zipStore(visionFiles(run,kind)),'application/zip')
  }catch(e){report(e.message)}
 }
 function results(){
  if(!run)try{
   const last=JSON.parse(localStorage.getItem('last-visual-order-v1'));
   if(last){
    const start=performance.now(),next=last.arm?modules.arm.makeArm(last.spec):makeVision(normalize(last.spec));
    if(next.rows.length>0&&next.rows.every(r=>(last.arm?modules.arm.verifyArm:verifyVision)(r))){
     armRun=!!last.arm;run=next;show=armRun&&run.spec.family==='pick';elapsed=performance.now()-start
    }
   }
  }catch{}
  if(!run){main.innerHTML=heading('Your results','Your most recent set of arm or part tests appears here.','')+'<div class="box empty"><h2>No tests yet</h2>'+btn('vStart','Choose your equipment','plus','primary')+'</div>';on('vStart',()=>create());return}
  const total=run.rows.length,answers=new Map(),counts=new Map();
  for(const r of run.rows){
   answers.set(r.answer,1+(answers.get(r.answer)||0));
   counts.set(r.meta.family,1+(counts.get(r.meta.family)||0))
  }
  const fullPick=armRun&&run.spec.family==='pick';
  const distinct=new Set(run.rows.map(r=>r.svg.replaceAll(r.id,'scene'))).size;
  const sorted=[...answers].sort((a,b)=>b[1]-a[1]),common=sorted[0];
  main.innerHTML=heading(fullPick?total+(total===1?' pick tested':' picks tested'):total+(armRun?' arm':' vision')+(total===1?' test':' tests'),total+' drawings and answers checked in '+elapsed.toFixed(1)+' ms · '+Math.round(total*1000/Math.max(.1,elapsed)).toLocaleString()+' tests/s · Seed '+run.spec.seed,btn('vEdit','Edit setup','sliders')+btn('vPrint','Print or save PDF','doc')+btn('toExports','Get files','download','primary'))+
  (armRun?'<section id="armReport" class="box pad" style="margin-bottom:18px"></section>':'')+
  (fullPick?'<section class="box pad" id="pickReport" style="margin-bottom:18px"></section>':'')+
  '<div class="vDesign"><div class="vLeft"><section class="box vPlate"><div class="row vTop"><div class="line">'+tool('vPrev','Previous test','back')+'<b id="vIdx"></b>'+tool('vNext','Next test','next')+'</div><label class="vCheck" '+(grade?.missed.length?'':'hidden')+'><input id="vFails" type="checkbox" '+(filter==='fail'?'checked':'')+'> Mistakes only</label><span class="pill">'+icon('check')+' '+total+' checked</span></div><div id="vScene"></div><div class="vCaption"><div class="note" id="whyPick" hidden></div><p id="vQuestion"></p><div class="row"><strong id="vTruth"></strong>'+btn('vToggle','Show answer','','ghost green')+'</div><details><summary>Object measurements</summary><pre id="vMeta"></pre></details></div></section></div>'+
  '<div class="stack"><section class="box pad stack" id="useTests"><h2>How will you use the tests?</h2><small>Share only the first ZIP with the AI. The other files include answers.</small>'+btn('vblind','Test an AI · Questions and images','download','primary')+btn('vprivate','Verify answers · Private key and settings','lock')+btn('vtrain','Train a model · Labelled JSONL','download')+btn('vcsv','Analyze in a spreadsheet · CSV','download')+'<small>Each image is an SVG drawing. Use a separate set for training.</small></section>'+
  '<section class="box pad stack"><h2>Grade a model</h2><small>Fill in predictions.jsonl from the test ZIP. Missing answers count as wrong.</small>'+btn('vGrade','Import predictions','upload')+'<input id="vPredictions" type="file" accept=".jsonl,.ndjson" hidden>'+(grade?'<b>'+grade.correct+' / '+total+' correct</b>'+btn('vMarks','Download results','download'):'')+'</section></div></div>'+
  '<section class="box pad vAudit"><h2>Quality report</h2><p>'+distinct+' distinct drawings · '+(total-distinct)+' repeated · '+counts.size+' skills · '+total+' answers checked against geometry</p>'+
  '<p class="muted">Always answering “'+esc(common[0])+'” would score '+(100*common[1]/total).toFixed(1)+'% across this set. '+(common[1]/total>.7?'One answer dominates. Try changing the limits or varying the question.':'')+'</p>'+
  sorted.map(([name,n])=>'<div class="vBar"><strong>'+esc(name)+'</strong><span><i style="width:'+100*n/total+'%"></i></span><b>'+n+'</b></div>').join('')+
  '<p class="muted">These are generated drawings. Checks verify the diagram and its answer. A physical grasp still needs separate testing.</p></section>';
  if(armRun){
   armOrderReport($('armReport'),run);
   if(!run.spec.request){
    $('useTests').insertAdjacentHTML('beforeend',btn('armMeasurements','Inspect measurements · Private CSV','download'));
    on('armMeasurements',()=>saveBlob('PRIVATE-arm-'+run.spec.seed+'-measurements.csv',armMeasurementsCSV(run.rows),'text/csv;charset=utf-8'))
   }
  }
  const rows=filter==='fail'?run.rows.filter(r=>grade.missed.includes(r.id)):run.rows;
  if(armRun){
   $('vScene').insertAdjacentHTML('beforebegin','<div class="replayTools">'+btn('vReplay','Replay this move','play','green')+'</div>');
   on('vReplay',()=>{
    const item=rows[currentIndex],m=item.meta;
    modal('Replay this move','<div class="armReplay"><div id="replayScene"></div></div><p>'+
      (fullPick?esc(armReason(item)):'This replay shows the proposed motion. The answer only covers the chosen question.')+'</p><small>Playback follows the '+m.machine.samples+' sampled positions. It illustrates the vertical motion and does not model forces or timing.</small>',true);
    const viewport=$('replayScene');
    armMotion(viewport,m,35,null);
    viewport.armSeek(1);
    $('arm_play').click()
   })
  }
  function paint(){
   currentIndex=(currentIndex+rows.length)%rows.length;
   const item=rows[currentIndex];
   $('vScene').innerHTML=item.svg;$('vQuestion').textContent=item.question;
   if(fullPick){$('pickReport').selectCase?.(item.id);$('whyPick').hidden=!show;$('whyPick').textContent=armReason(item);$('vQuestion').textContent='Can this arm pick up the part without exceeding its limits or hitting the post?'}
   $('vIdx').textContent=(currentIndex+1)+' of '+rows.length;
   $('vTruth').textContent=(show?'Answer · '+item.answer:short[item.meta.family])+(grade?(grade.missed.includes(item.id)?' · Missed':' · Correct'):'');
   $('vToggle').textContent=show?'Hide answer':'Show answer';
   $('vMeta').textContent=JSON.stringify({id:item.id,...item.meta},null,2);
   $('vPrev').disabled=$('vNext').disabled=rows.length<2
  }
  if(fullPick)armResults($('pickReport'),run,i=>{currentIndex=i;show=true;if(filter==='fail'){filter='all';results()}else paint();$('vScene').scrollIntoView({block:'center'})},s=>{armInitial=copy(s);armDeep=true;go('settings')});
  on('toExports',()=>{$('useTests').scrollIntoView({block:'center'});$('vblind').focus({preventScroll:true})});
  paint();
  on('vPrev',()=>{currentIndex--;paint()});on('vNext',()=>{currentIndex++;paint()});on('vToggle',()=>{show=!show;paint()});
  $('vFails').onchange=e=>{filter=e.target.checked?'fail':'all';currentIndex=0;results()};
  on('vEdit',()=>{if(armRun){armInitial=copy(run.spec);armDeep=true;go('settings')}else{spec=copy(run.spec);history.replaceState(null,'','#parts');go('settings')}});
  on('vPrint',()=>window.print());
  for(const kind of ['blind','private','train','csv'])on('v'+kind,()=>download(kind));
  on('vGrade',()=>$('vPredictions').click());
  if(grade)on('vMarks',()=>saveBlob('vision-score.json',JSON.stringify({spec:run.spec,...grade},null,2),'application/json'));
  $('vPredictions').onchange=async e=>{
   const f=e.target.files[0],target=run;if(!f)return;e.target.value='';
   try{
    if(f.size>2000000)throw Error('Choose a predictions file under 2 MB.');
    const score=visionGrade(target,await f.text());
    if(target!==run||!$('vPredictions'))return;
    grade=score;filter='all';currentIndex=0;results()
   }catch(err){report(err.message)}
  }
 }
 return {create,render(dest){
   if(dest==='generate'&&main.querySelector('.guide')){
    results();if(run)$('vScene').scrollIntoView({block:'center'});return
   }
   if(dest==='settings'&&location.hash==='#order')return openOrder();
   if(dest==='settings'&&(armDeep||location.hash==='#arm')){armDeep=false;return arm()}
   if(dest==='settings'&&location.hash!=='#parts')return create();
   if(dest==='generate'&&$('armReview')){
    $('settings').setAttribute('aria-current','page');$('generate').setAttribute('aria-current','false');
    return $('armReview').click()
   }
   if(dest==='generate'&&$('crRules')){report('Use the generation controls in your custom floor test.');return}
   if(dest==='generate'&&!$('vConfig')){
    if(!run)return create();
    results();$('vScene').scrollIntoView({block:'center'});return
   }
   if(dest==='generate'&&$('vConfig')&&!$('vConfig').reportValidity())return;
   return dest==='settings'?design():dest==='generate'?generate():results()
  }}
}
