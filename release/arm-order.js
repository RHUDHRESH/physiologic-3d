// Convert the reviewed controls into a reproducible recipe. A range overrides
// its own coordinate. Other coordinates can stay fixed or vary independently.
function armOrder(source, sample, submit, loadOrder) {
  const {validateArmRecipe,previewArm,verifyArm}=modules.arm;
  const {parseArmBrief}=modules['arm-brief'];
  const families={pick:'Complete pick',reach:'Reach',grip:'Gripper fit',limits:'Joint angles',collision:'Contact with the post',mixed:'Mix all five questions'};
  const modes={any:'Any result',balanced:'Half pass, half fail',pass:'Only passes',fail:'Only failures',post:'Arm hits the post',reach:'Part outside reach',grip:'Part too wide',limits:'Joint past its limit',close:'Near the contact boundary'};
  const varies={target:'Part position',partWidth:'Part width',fixture:'Post position',start:'Starting angles',yaw:'Tool angle'};
  const axes={
    x:['Part X','target',100,400],y:['Part Y','target',-100,200],z:['Part depth','target',30,140],
    partWidth:['Part width','partWidth',30,80],yaw:['Tool angle','yaw',-90,90],
    postX:['Post X','fixture',200,400],postY:['Post Y','fixture',100,300]
  };
  const examples=[
    ['Balanced picks','100 balanced pick tests, part width 30–80 mm'],
    ['Post collisions','50 picks that hit the post, seed 42'],
    ['Tight clearances','25 collision tests within 10 mm of the post'],
    ['Reach in a zone','80 reach tests, x 100 to 400 mm, y -100 to 200 mm']
  ];
  const spec=copy(source);
  const recent=[];
  try{
    const saved=JSON.parse(localStorage.getItem('arm-recent-v1'));
    if(Array.isArray(saved))for(const raw of saved.slice(0,8))recent.push(validateArmRecipe(raw));
  }catch{}
  const preset=spec.request||{};
  delete spec.request;
  const rangeMarkup=Object.entries(axes).map(([key,[label,,a,b]])=>{
    const range=preset.ranges?.[key], unit=key==='yaw'?'°':'mm';
    const number=(side,value)=>'<input type="number" required step="any" id="range_'+key+'_'+side+'" aria-label="'+label+' '+side+' in '+unit+'" value="'+value+'">';
    return '<div class="aoRange"><label class="vCheck"><input type="checkbox" id="range_'+key+'" '+(range?'checked':'')+'>'+label+'</label>'+
      number('min',range?.min??a)+'<span>to</span>'+number('max',range?.max??b)+'<small>'+unit+'</small></div>';
  }).join('');
  modal('Build a test batch',
    '<section class="aoBrief"><label for="orderBrief">Describe the tests you need</label><div class="aoInput">'+
    '<input id="orderBrief" maxlength="420" placeholder="100 balanced picks, part width 30–80 mm">'+btn('applyBriefArm','Apply request','next')+'</div>'+
    '<div class="aoExamples">'+examples.map(([title],i)=>btn('briefExample'+i,title)).join('')+'</div>'+
    '<div id="briefStatus" role="status">Use a quick example or choose your settings below. Requests are interpreted locally using supported terms.</div></section>'+
    '<div class="armOrder"><section class="aoFields">'+
      pair(select('orderFamily','What to check',families,spec.family),select('orderMode','Cases to include',modes,preset.mode||'any'))+
      '<div id="marginRow">'+input('orderMargin','Maximum gap or overlap (mm)',preset.margin??10,.01,500,'any')+'</div>'+
      '<div class="aoBlock"><h3>How many tests?</h3><div class="armQty">'+[1,10,100,500].map(n=>btn('qty'+n,String(n))).join('')+
      '<input id="armOrderQty" aria-label="Custom number of tests" min="1" max="500" type="number" required value="'+spec.count+'"></div></div>'+
      '<div class="aoBlock"><h3>What can change?</h3><div class="armChoices">'+Object.keys(varies).map(k=>'<label class="vCheck"><input type="checkbox" id="vary_'+k+'" '+(spec[k]==null?'checked':'')+'>'+varies[k]+'</label>').join('')+'</div>'+
      '<small>Unchecked items stay fixed except where you set a range.</small></div>'+
      '<details id="orderRanges" '+(Object.keys(preset.ranges||{}).length?'open':'')+'><summary>Set measurement ranges <span id="rangeCount"></span></summary>'+
      '<small>Positions are relative to the base. Depth increases downward. Use equal limits for a fixed measurement.</small>'+rangeMarkup+'</details>'+
      '<details id="aoSeed"><summary>Repeat a batch or load settings</summary><div class="aoSeedRow">'+input('orderSeed','Random seed',spec.seed,0,999999)+
      btn('orderImport','Load recipe','upload')+'<input type="file" id="orderFile" accept=".json" hidden></div><small>Reuse the same settings and seed to reproduce a batch.</small>'+
      (recent.length?'<div class="aoSeedRow">'+select('aoRecent','Recent batches on this device',Object.fromEntries(recent.map((s,i)=>[i,s.count+' · '+families[s.family]+' · '+modes[s.request?.mode||'any']+' · Seed '+s.seed])),0)+btn('aoLoadRecent','Reuse')+'</div>':'')+'</details>'+
    '</section><section class="armSummary"><div class="row"><h3>Sample tests</h3><div class="line">'+tool('aoPrev','Previous sample','back')+'<span id="aoPage"></span>'+tool('aoNext','Next sample','next')+'</div></div>'+
    '<div id="aoArt"></div><div id="aoOutcome"></div><div id="armOrderText"></div><small id="armOrderTip"></small>'+
    '<small>Includes diagrams, questions and a separate key. Each answer gets a second geometry check.</small></section></div>'+
    '<div class="aoFoot"><div id="aoError" role="alert" hidden></div><div class="row armConfirm">'+btn('orderBack','Edit setup','back')+
    '<div class="line">'+btn('aoSave','Save recipe','download')+btn('armGenerate','Generate tests','','primary')+'</div></div></div>',true);
  const qty=$('armOrderQty'), confirm=$('armGenerate'), mode=$('orderMode'), family=$('orderFamily'), brief=$('orderBrief');
  let ready,examplesReady=[],index=0,pending=false;
  function showExample(){
    const r=examplesReady[index];
    $('aoPrev').disabled=$('aoNext').disabled=examplesReady.length<2;
    $('aoPage').textContent=r?(index+1)+' / '+examplesReady.length:'';
    $('aoArt').innerHTML=r?armSpatial(r.meta,35,{thumbnail:true}):'<span>Adjust settings to see a sample</span>';
    if(!r){$('aoOutcome').replaceChildren();return}
    const pass=r.answer===(r.meta.family==='collision'?'NO':'YES');
    $('aoOutcome').innerHTML='<span class="'+(pass?'aoPass':'aoFail')+'">'+(pass?'Pass':'Fail')+'</span> '+families[r.meta.family]+
      '<small>Part '+(+r.meta.partWidth.toFixed(2))+' mm wide · Tool angle '+(+r.meta.yaw.toFixed(1))+'°</small>';
  }
  on('aoPrev',()=>{index=(index+examplesReady.length-1)%examplesReady.length;showExample()});
  on('aoNext',()=>{index=(index+1)%examplesReady.length;showExample()});
  function refresh(){
    ready=null;examplesReady=[];index=0;confirm.disabled=$('aoSave').disabled=true;
    const n=qty.valueAsNumber, which=mode.value;
    confirm.innerHTML=(qty.validity.valid?'Generate '+n+(n===1?' test':' tests'):'Generate tests')+icon('next');
    const next={...spec,family:family.value,count:n,seed:$('orderSeed').valueAsNumber};
    const error=$('aoError');
    error.hidden=true;error.textContent='';
    $('armOrderText').textContent='';
    $('armOrderTip').textContent='';
    $('marginRow').hidden=which!=='close';
    for(const size of [1,10,100,500])$('qty'+size).setAttribute('aria-pressed',size===n);
    const vary=Object.keys(varies).filter(k=>$('vary_'+k).checked);
    for(const k of Object.keys(varies)){
      if(vary.includes(k))delete next[k];
      else next[k]=spec[k]??sample[k];
    }
    const ranges={};
    for(const key of Object.keys(axes)){
      const on=$('range_'+key).checked, min=$('range_'+key+'_min'),max=$('range_'+key+'_max');
      min.disabled=max.disabled=!on;
      if(on)ranges[key]={min:min.valueAsNumber,max:max.valueAsNumber};
    }
    const keys=Object.keys(ranges);
    for(const k of Object.keys(varies)){
      const custom=keys.some(key=>axes[key][1]===k);
      const control=$('vary_'+k);
      control.indeterminate=custom;
      control.disabled=custom;
      control.closest('label').classList.toggle('customRange',custom);
      control.title=custom?'Edit this under Set measurement ranges.':'';
    }
    $('rangeCount').textContent=keys.length?'· '+keys.length:'';
    if(which!=='any'||keys.length||preset.mode==='any')next.request={mode:which,...(keys.length?{ranges}:{}),...(which==='close'?{margin:$('orderMargin').valueAsNumber}:{})};
    try{
      if(!qty.validity.valid)throw Error('Enter a whole number from 1 to 500.');
      if(!$('orderSeed').value||!$('orderSeed').validity.valid)throw Error('Seed must be a whole number from 0 to 999999.');
      if(which==='close'&&!['pick','collision'].includes(family.value))throw Error('Choose Complete pick or Contact with the post for clearance tests.');
      if(['post','grip','reach','limits'].includes(which)&&family.value!=='pick')throw Error('Select Complete pick to filter by a particular cause of failure.');
      for(const k of keys){
        const {min,max}=ranges[k];
        if(!Number.isFinite(min)||!Number.isFinite(max)||min>max)throw Error('Check the lower and upper limits for '+axes[k][0]+'.');
      }
      const flexible=keys.some(k=>ranges[k].min!==ranges[k].max);
      if(!vary.length&&!flexible&&n>(next.family==='mixed'?5:1))throw Error('Choose what can change or set a range to make more tests.');
      if(family.value==='pick'&&which==='grip'&&!vary.includes('partWidth')&&!ranges.partWidth&&next.partWidth<=next.grip)
        throw Error('Allow part width to vary or set its range above the gripper opening.');
      const checked=validateArmRecipe(next);
      const preview=previewArm(checked,3);
      if(!preview.rows.length||!preview.rows.every(r=>verifyArm(r)))throw Error('Sample verification failed. Try a different setup.');
      examplesReady=preview.rows;
      const conditions=keys.map(k=>axes[k][0]+' '+ranges[k].min+' to '+ranges[k].max+(k==='yaw'?'°':' mm'));
      const description=which==='close'?'Gap or overlap up to '+next.request.margin+' mm':modes[which];
      $('armOrderText').textContent=n+(n===1?' test':' tests')+' · '+description+(conditions.length?' · '+conditions.join(' · '):'');
      $('armOrderTip').textContent=which==='balanced'?'Pass and failure counts differ by at most one. For contact questions, a clear path passes.':
        which==='close'?'Gaps and overlaps are eligible. A small overlap counts as a hit.':
        ['post','grip','reach','limits'].includes(which)?'Every pick must fail this check. Other issues can occur in the same pick.':
        family.value==='grip'&&!vary.includes('partWidth')&&!ranges.partWidth?'The same part and gripper widths give the same answer every time.':
        'Only the preview has been checked so far. The full batch must also meet your settings.';
      if(pending)throw Error('Apply or clear your typed request before generating.');
      ready=checked;confirm.disabled=$('aoSave').disabled=false;
    }catch(err){
      error.hidden=false;error.textContent=err.message;
      if(which==='grip'&&!vary.includes('partWidth')&&!ranges.partWidth&&next.partWidth<=next.grip){
        error.insertAdjacentHTML('beforeend',btn('aoAllowWidth','Vary part width','','ghost green'));
        on('aoAllowWidth',()=>{$('vary_partWidth').checked=true;refresh()});
      }
    }
    showExample();
  }
  const fields=dialog.querySelector('.aoFields');
  fields.oninput=e=>{
    if(e.target.type==='file')return;
    if(!pending)$('briefStatus').textContent='Preview updated from your settings.';
    if(e.target.id.startsWith('vary_')&&Object.keys(varies).every(k=>!$('vary_'+k).checked)&&!$('rangeCount').textContent)
      qty.value=Math.min(+qty.value||1,family.value==='mixed'?5:1);
    refresh();
  };
  for(const n of [1,10,100,500])on('qty'+n,()=>{qty.value=n;if(!pending)$('briefStatus').textContent='Preview updated from your settings.';refresh()});
  function interpret(){
    if(!brief.value.trim()){
      pending=false;
      $('briefStatus').textContent='Type a request or choose an example.';
      refresh();
      brief.focus();
      return;
    }
    const {patch,warnings,matched}=parseArmBrief(brief.value);
    pending=true;
    $('briefStatus').textContent=warnings.length?warnings.join(' '):matched.join(' · ')||'Choose an example or enter a supported request.';
    if(!warnings.length&&matched.length){
      const request=patch.request||{};
      if(patch.count!=null)qty.value=patch.count;
      if(patch.seed!=null)$('orderSeed').value=patch.seed;
      if(patch.family)family.value=patch.family;
      mode.value=request.mode||'any';
      if(request.margin!=null)$('orderMargin').value=request.margin;
      for(const k of Object.keys(axes)){
        const range=request.ranges?.[k];
        $('range_'+k).checked=!!range;
        if(range){$('range_'+k+'_min').value=range.min;$('range_'+k+'_max').value=range.max}
      }
      $('orderRanges').open=false;
      pending=false;
      brief.value='';
    }
    refresh();
  }
  brief.oninput=()=>{
    pending=!!brief.value.trim();
    $('briefStatus').textContent='Apply replaces the case filter and ranges. Other settings stay as shown unless specified.';
    if(!pending)return refresh();
    ready=null;confirm.disabled=$('aoSave').disabled=true;
    $('aoError').hidden=false;$('aoError').textContent='Apply or clear your typed request before generating.';
  };
  brief.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();interpret()}};
  on('applyBriefArm',interpret);
  examples.forEach(([,text],i)=>on('briefExample'+i,()=>{brief.value=text;interpret()}));
  on('aoSave',()=>{if(ready)saveBlob('arm-recipe-'+ready.seed+'.json',JSON.stringify(ready,null,2),'application/json')});
  on('orderImport',()=>$('orderFile').click());
  if(recent.length)on('aoLoadRecent',()=>loadOrder(recent[Number($('aoRecent').value)]));
  $('orderFile').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;
    e.target.value='';
    try{
      if(file.size>65536)throw Error('Choose a recipe file smaller than 64 KB.');
      const data=JSON.parse(await file.text());
      if(!data?.family||!Number.isInteger(data.count))throw Error('Choose a saved arm recipe.');
      const validated=validateArmRecipe(data);
      if(e.target.isConnected&&dialog.open)loadOrder(validated);
    }catch(err){if(e.target.isConnected)report(err.message)}
  };
  on('orderBack',()=>dialog.close());
  confirm.onclick=()=>{if(ready){dialog.close();submit(ready)}};
  refresh();
}
