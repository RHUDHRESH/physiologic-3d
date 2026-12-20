function armDesigner(root, submit, initial = {}, options = {}) {
  const {makeArm, verifyArm, armSchema} = modules.arm;
  const schema = armSchema.properties;
  // An omitted field in a saved recipe means the user chose to vary it.
  const fresh = !initial || !Object.keys(initial).length;
  const values = {family:options.family ?? 'pick', count:100, ...(fresh ? {
    seed:695, link1:300, link2:240, grip:65, partWidth:48, fixture:{x:265,y:250},
    start:{shoulder:-40,elbow:60,wrist:-20}, yaw:15
  } : initial)};
  if(fresh && values.family==='grip')delete values.partWidth;
  const families = {mixed:'Mix all five tests', reach:'Can the arm reach the target?', limits:'Do the joints stay within limits?',
    grip:'Will the gripper fit?', collision:'Will a link hit the post?', pick:'Can the arm complete the pick?'};
  const topics = {reach:'Target reach', limits:'Joint limits', grip:'Gripper fit', collision:'Post contact', pick:'Full pick'};
  const purpose = {
    reach:'Can the arm reach the part and lower the tool far enough?',
    limits:'Do the shoulder, elbow and wrist stay within their allowed angles as the arm moves?',
    grip:'Do the jaws open wide enough to fit around this part?',
    collision:'Does either arm segment touch the post at any of the positions we check?',
    pick:'Can the arm reach and grip the part within its joint limits while keeping both links clear of the post at every checked position?'
  };
  const $arm = key => root.querySelector('#arm_' + key);
  const opt = ['target', 'partWidth', 'yaw', 'fixture', 'start'];
  const defaults = key => values[key] ?? schema[key].default;
  const numeric = (key, label, parent) => {
    const rule = parent ? schema[parent].properties[key] : schema[key];
    const id = parent ? parent + '_' + key : key;
    const value = parent ? values[parent]?.[key] : defaults(key);
    return input('arm_' + id, label, value ?? '', rule.minimum, rule.maximum, rule.type === 'integer' ? 1 : 'any');
  };
  function fixed(key, label, fields) {
    return '<div class="armFixed"><label class="vCheck"><input type="checkbox" id="arm_fix_' + key + '"' +
      (values[key] != null ? ' checked' : '') + '> ' + label + '</label><div id="arm_fields_' + key + '" class="armFields">' + fields + '</div></div>';
  }
  const angles = ['shoulder','elbow','wrist'];
  const joints = group => angles.map(key => numeric(key, key[0].toUpperCase()+key.slice(1), group)).join('');
  function link(key, label) {
    const {minimum, maximum} = schema[key];
    return '<div class="armLink">' + numeric(key, label) +
      '<label class="dial"><input type="range" id="arm_slide_' + key + '" aria-label="'+label+'" min="'+minimum+'" max="'+maximum+'"></label></div>';
  }
  root.innerHTML = heading(families[values.family], 'Move the part or change a measurement to see what happens.',guideSteps(3)) +
    '<div class="vDesign armDesign"><div class="vLeft"><section class="box vPlate">' +
    '<div class="row vTop"><div class="seg" role="group" aria-label="Preview mode">'+btn('arm_spatial','3D setup','cube')+btn('arm_plan','Test image','grid')+'</div>' +
    '<div class="line">'+btn('arm_undo','Undo','back','ghost')+btn('arm_zoom','Enlarge','','ghost')+btn('arm_shuffle','New scene','rotate','ghost green')+'</div></div>' +
    '<div id="vScene" tabindex="0" aria-label="Arm drawing and measurements"></div>' +
    '<div class="armViewInfo"><label class="dial" id="arm_rotation"><span>Rotate view</span><output for="arm_angle" id="arm_degrees"></output>' +
    '<input id="arm_angle" type="range" min="0" max="360" step="1" value="35" aria-label="Rotate view in degrees"></label>' +
    '<small id="arm_mode"></small></div>' +
    '<div class="vCaption"><div class="row"><b id="arm_topic"></b>'+btn('arm_reveal','See measurements','','ghost green')+'</div>' +
    '<p id="arm_purpose"></p><div class="note" id="arm_answer" hidden></div>' +
    '<details><summary>Question included in your download</summary><p id="arm_question"></p></details></div></section>' +
    '<p class="armScope">The test checks individual positions. It can miss contact between them and excludes the tool and payload from collision checks.</p></div>' +
    '<form id="arm_form" class="box vConfig"><div class="row"><h3>Live check</h3>'+btn('arm_parts','Change test','back','ghost green')+'</div>'+
    '<div id="arm_status" aria-live="polite"></div><div id="arm_findings"></div>'+
    '<section class="armGroup"><div class="row"><h3>Your setup</h3><small>Millimeters</small></div>' +
    pair(link('link1','Upper arm'),link('link2','Forearm')) +
    pair(link('grip','Gripper opening'),fixed('partWidth','Part width',link('partWidth','Part width'))) + '</section>' +
    '<details class="rule" id="arm_advanced"><summary>Engineering settings</summary><div class="stack">'+
    select('arm_family','Question',families,defaults('family')) +
    numeric('stroke','How far the tool can lower (mm)')+
    fixed('fixture','Keep the post here',numeric('x','Post X','fixture')+numeric('y','Post Y','fixture')) +
    fixed('target','Keep the part here',numeric('x','Part X','target')+numeric('y','Part Y','target')+numeric('z','Depth','target')) +
    '<small>Positions are measured from the base in millimeters. Depth increases downwards.</small>'+
    '<small>Each limit applies in both directions, in degrees.</small><div class="armFields">'+joints()+'</div>' +
    pair(select('arm_branch','Elbow bend',{positive:'Positive',negative:'Negative'},defaults('branch')),numeric('samples','Positions to check')) +
    fixed('start','Fix start angles in degrees',joints('start')) +
    fixed('yaw','Fix tool orientation',numeric('yaw','Yaw from +X (°)')) +
    pair(numeric('thickness','Link width (mm)'),numeric('fixtureRadius','Post radius (mm)')) +
    pair(numeric('count','Tests · up to '+schema.count.maximum),numeric('seed','Scene seed')) +'</div></details>'+
    '<section class="armGroup"><small id="arm_varies"></small><button type="button" id="arm_adjust" hidden></button><small id="arm_issue" role="status"></small><button class="primary" type="submit" id="armReview"></button></section></form>'+
    '<div class="armExample">'+btn('compareBends','Try an example with two elbow bends','rotate','ghost green')+'</div></div>';

  const form = $arm('form'), scene = root.querySelector('#vScene'), generate = root.querySelector('#armReview');
  $arm('parts').type='button';
  const widthBox=$arm('fix_partWidth').closest('label');
  widthBox.lastChild.textContent=' Fixed width';
  widthBox.parentNode.append(widthBox);
  const links = ['link1','link2'];
  const controls = ['count','seed',...links,...angles,'stroke','grip','thickness','fixtureRadius','samples'];
  let current, row;
  const variableLabels = {target:'target position',partWidth:'part width',fixture:'post position',start:'start angles',yaw:'tool angle'};
  function showVariation(spec) {
    const varying = opt.filter(k => spec[k] == null);
    const onlyTarget = varying.length === 1 && varying[0] === 'target';
    const limit = spec.family === 'mixed' ? Object.keys(topics).length : 1;
    const tooMany = !varying.length && spec.count > limit;
    $arm('varies').textContent = onlyTarget
      ? 'Try different part positions with this arm and post.'
      : varying.length ? 'Each test varies the '+varying.map(k => variableLabels[k]).join(', ')+'.'
      : !tooMany ? 'Test this setup or choose what to vary next.' : 'This setup is fixed. Choose what to vary in the next step.';
    $arm('shuffle').disabled = !varying.length && spec.family !== 'mixed';
    $arm('adjust').hidden = !tooMany;
    if (tooMany) {
      $arm('adjust').textContent = 'Use '+limit+(limit===1?' test':' tests')+' for this fixed setup';
      $arm('adjust').onclick = () => { $arm('count').value = limit; preview(); };
    }
    generate.disabled = false;
  }
  let spatial = typeof armSpatial === 'function';
  const angle = $arm('angle');
  $arm('spatial').hidden = !spatial;
  function draw() {
    if (!row) return;
    let svg = row.svg;
    if (spatial) {
      try {
        const drawing = armSpatial(row.meta, angle.valueAsNumber);
        if (!drawing?.includes('<svg')) throw Error('Missing 3D drawing');
        svg = drawing;
      } catch {
        spatial = false;
        $arm('spatial').hidden = true;
      }
    }
    scene.innerHTML = svg;
    armMotion(scene,spatial ? row.meta : null,angle.valueAsNumber,preview);
    scene.setAttribute('aria-label', spatial ? '3D setup of the robot arm' : 'Exported arm drawing and measurements');
    $arm('spatial').setAttribute('aria-pressed', String(spatial));
    $arm('plan').setAttribute('aria-pressed', String(!spatial));
    $arm('rotation').hidden = !spatial;
    $arm('degrees').textContent = angle.value+'°';
    angle.style.setProperty('--fill', angle.value/3.6+'%');
    $arm('mode').textContent = spatial ? 'Drag the orange part or yellow post to move it.' : 'This is the drawing included with the exported question.';
  }
  function reveal(open) {
    const answer = $arm('answer');
    answer.hidden = !open;
    $arm('reveal').textContent = open ? 'Hide measurements' : 'See measurements';
    $arm('reveal').setAttribute('aria-expanded', String(open));
    if (!open) { answer.replaceChildren(); return; }
    const {margins, closest} = row.meta.check;
    const labels = {radial:'Radial reach', vertical:'Z travel', shoulder:'Shoulder', elbow:'Elbow', wrist:'Wrist', grip:'Jaw opening', fixture:'Post clearance'};
    const groups = {reach:['radial','vertical'], limits:angles, grip:['grip'], collision:['fixture'], pick:Object.keys(labels)};
    const keys = groups[row.meta.family];
    answer.innerHTML = '<strong>Answer · '+esc(row.answer)+'</strong><div class="armMargins">' + keys.map(k => {
      const n = margins[k], display = Math.abs(n)<0.001 ? n : +n.toFixed(3);
      return '<div>'+labels[k]+'<b>'+ (n>0?'+':'') + display + (angles.includes(k)?'°':' mm')+'</b></div>';
    }).join('') + '</div>Negative margins exceed a limit.' +
      (keys.includes('fixture') ? ' Zero post clearance counts as contact. The closest approach occurs at pose '+closest.sample+' on link '+closest.link+'.' : '');
  }
  function findings(){
    const {family,check:{margins:m,closest},machine,partWidth}=row.meta;
    const joint=Math.min(...angles.map(k=>m[k]));
    const jointName=angles.find(k=>m[k]===joint);
    const mm=v=>Math.abs(v)>0&&Math.abs(v)<.05?'under 0.05 mm':+Math.abs(v).toFixed(1)+' mm';
    const checks={
      reach:[m.radial>=0&&m.vertical>=0,m.radial<0?'Part outside reach by '+mm(m.radial):m.vertical<0?'Height outside range by '+mm(m.vertical):'Part within reach'],
      limits:[joint>=0,joint<0?'The '+jointName+' exceeds its limit by '+(+Math.abs(joint).toFixed(2))+'°':'All joints within limits'],
      grip:[m.grip>=0,m.grip<0?'Gripper too narrow by '+mm(m.grip):'Gripper fits '+mm(partWidth)+' part'],
      collision:[m.fixture>0,m.fixture>0?mm(m.fixture)+' from the post':m.fixture===0?'Arm touches the post':'Arm overlaps post by '+mm(m.fixture)]
    };
    const good=family==='collision'?row.answer==='NO':row.answer==='YES';
    const status=$arm('status');
    status.className=good?'ok':'fail';
    status.textContent=family==='pick'?(good?'This pick passes all four checks':'This pick fails'):(good?'This setup passes':'This setup fails');
    const keys=family==='pick'?Object.keys(checks):[family];
    $arm('findings').innerHTML=keys.map(k=>{
      const [ok,msg]=checks[k];
      return '<div class="'+(ok?'ok':'fail')+'">'+icon(ok?'check':'close')+'<span>'+msg+'</span>'+
        (k==='collision'?'<button type="button" class="ghost green" id="arm_seek" title="Show the closest checked position">Show why</button>':'')+'</div>'
    }).join('');
    if($arm('seek'))$arm('seek').onclick=()=>{
      if(!spatial){spatial=true;draw()}
      scene.armSeek?.(closest.sample);
      scene.scrollIntoView({block:'nearest'});
    };
    root.querySelector('h1').textContent=families[current.family];
  }
  const undoStack=[];
  const fields=[...form.querySelectorAll('input:not([type=range]),select')];
  const snapshot=()=>fields.map(el=>el.type==='checkbox'?el.checked:el.value);
  function saveBefore(state=snapshot()){
    if(undoStack.length>=40)undoStack.shift();
    undoStack.push(state);$arm('undo').disabled=false;
  }
  let previous;
  scene.addEventListener('beforemove',()=>saveBefore());
  $arm('undo').disabled=true;
  $arm('undo').onclick=()=>{
    const state=undoStack.pop();
    if(!state)return;
    fields.forEach((el,i)=>el[el.type==='checkbox'?'checked':'value']=state[i]);
    $arm('undo').disabled=!undoStack.length;
    preview();
  };
  function preview() {
    current = null;
    $arm('issue').textContent = '';
    $arm('adjust').hidden = true;
    generate.disabled = true;
    generate.innerHTML = 'Choose tests'+icon('next');
    for (const k of [...links,'grip','partWidth']) {
      const slider = $arm('slide_'+k);
      slider.value = $arm(k).value;
      slider.style.setProperty('--fill',100*(slider.value-slider.min)/(slider.max-slider.min)+'%');
    }
    for (const key of opt) {
      const fields = $arm('fields_'+key);
      fields.hidden = !$arm('fix_'+key).checked;
      for (const el of fields.querySelectorAll('input')) el.disabled = fields.hidden;
    }
    try {
      const bad = form.querySelector('input:invalid');
      if (bad) throw Error('Check '+bad.closest('label').textContent+'. '+bad.validationMessage);
      const spec = {family:$arm('family').value, branch:$arm('branch').value};
      for (const k of controls) spec[k] = $arm(k).valueAsNumber;
      for (const k of opt) if ($arm('fix_'+k).checked) {
        spec[k] = schema[k].properties ? Object.fromEntries(Object.keys(schema[k].properties).map(axis =>
          [axis,$arm(k+'_'+axis).valueAsNumber])) : $arm(k).valueAsNumber;
      }
      const next = makeArm({...spec,count:1}).rows[0];
      if (!verifyArm(next)) throw Error('This diagram failed verification. Try another seed.');
      current = spec;
      row = next;
      draw();
      findings();
      showVariation(spec);
      $arm('question').textContent = row.question;
      $arm('topic').textContent = (spec.family==='mixed' ? 'First test · ' : '') + topics[row.meta.family];
      $arm('purpose').textContent = purpose[row.meta.family];
      generate.innerHTML = 'Choose tests'+icon('next');
      $arm('reveal').disabled = false;
      reveal(!$arm('answer').hidden);
    } catch (error) {
      current=null;
      generate.disabled=true;
      $arm('issue').textContent = error.message;
      $arm('status').className='fail';$arm('status').textContent='Check your settings';
      $arm('findings').replaceChildren();
      $arm('reveal').disabled = true;
      $arm('topic').textContent = 'Last valid scene';
      reveal(false);
    }
    previous=snapshot();
  }
  for (const el of form.querySelectorAll('input[type=number]')) el.required = true;
  for (const k of [...links,'grip','partWidth']) $arm('slide_'+k).oninput = e => { $arm(k).value = e.target.value; };
  for (const k of opt) $arm('fix_'+k).oninput = e => {
    if (!e.target.checked || !row) return;
    const value = row.meta[k];
    if (schema[k].properties) {
      for (const axis of Object.keys(schema[k].properties)) {
        const field = $arm(k+'_'+axis);
        if (!field.value) field.value = +value[axis].toFixed(6);
      }
    } else if (!$arm(k).value) $arm(k).value = value;
  };
  on('compareBends',()=>{
    const sample={count:1,family:'pick',target:{x:400,y:120,z:75},partWidth:48,yaw:15,fixture:{x:265,y:250},start:{shoulder:-40,elbow:60,wrist:-20}};
    const bends=['positive','negative'].map(branch=>makeArm({...sample,branch}));
    if(!bends.every(x=>verifyArm(x.rows[0])))return report('Unable to verify the example.');
    modal('Same part, different elbow bend',
      '<p>Both arm positions reach the same part. Which path keeps the arm clear of the yellow post?</p><div class="armCompare">'+
      bends.map(({rows:[r]},i)=>{
        const m=r.meta.check.margins.fixture;
        return '<div class="stack">'+r.svg+'<h3>'+(m>0?'Clears the post by ':'Overlaps the post by ')+Math.abs(m).toFixed(1)+' mm</h3>'+btn('tryBend'+i,'Use this setup','sliders')+'</div>'
      }).join('')+'</div><small>The starting pose, target, tool angle, arm and post stay fixed. We checked 21 positions along each path. A gap between samples could hide contact.</small>',true);
    bends.forEach(({spec},i)=>on('tryBend'+i,()=>{dialog.close();armDesigner(root,submit,spec,options);$('arm_reveal').click()}))
  });
  $arm('parts').onclick = () => options.back ? options.back() : go('settings');
  $arm('spatial').onclick = () => { spatial = true; draw(); };
  $arm('plan').onclick = () => { spatial = false; draw(); };
  angle.oninput = draw;
  $arm('reveal').onclick = () => reveal($arm('answer').hidden);
  $arm('shuffle').onclick = () => {
    saveBefore();
    $arm('seed').value = (+$arm('seed').value+1) % (schema.seed.maximum+1);
    reveal(false);
    preview();
  };
  $arm('zoom').onclick = e => {
    const enlarged = scene.classList.toggle('armZoom');
    e.currentTarget.textContent = enlarged ? 'Fit' : 'Enlarge';
    e.currentTarget.setAttribute('aria-pressed',String(enlarged));
  };
  function order(){
    const spec=copy(current), sample=copy(row.meta);
    const choices={target:'Part position',partWidth:'Part width',fixture:'Post position',start:'Starting angles',yaw:'Tool angle'};
    const cap=spec.family==='mixed'?5:1;
    const fixedCount=opt.every(k=>spec[k]!=null);
    const startCount=fixedCount?Math.min(spec.count,cap):spec.count;
    modal('Create your tests',
      guideSteps(4)+'<div class="armOrder"><section class="stack"><h3>What should change between tests?</h3>'+
      '<div class="armChoices">'+opt.map(k=>'<label class="vCheck"><input type="checkbox" id="vary_'+k+'" '+(spec[k]==null?'checked':'')+'>'+choices[k]+'</label>').join('')+'</div>'+
      '<small>Unchecked items stay as shown in your setup.</small>'+
      '<h3>How many tests?</h3><div class="armQty">'+[1,10,100,500].map(n=>btn('qty'+n,String(n))).join('')+
      '<input id="armOrderQty" aria-label="Custom number of tests" min="1" max="500" type="number" required value="'+startCount+'"></div>'+
      '<small id="armOrderTip"></small></section><section class="armSummary"><h3>'+families[spec.family]+'</h3>'+
      '<div id="orderSample"></div><p id="armOrderText"></p><small>Includes drawings, questions and a separate answer key. Each answer is checked independently before download.</small>'+
      '<small>Geometry only. These checks cannot confirm a physical grasp.</small></section></div>'+
      '<div class="row armConfirm">'+btn('orderBack','Edit setup','back')+btn('armGenerate','Generate tests','','primary')+'</div>',true);
    const qty=$('armOrderQty'), confirm=$('armGenerate');
    let ready;
    function refreshOrder(){
      ready=null;
      const next={...spec,count:qty.valueAsNumber};
      const vary=opt.filter(k=>$('vary_'+k).checked);
      for(const k of opt){
        if(vary.includes(k))delete next[k];
        else next[k]=spec[k]??sample[k];
      }
      const n=next.count;
      for(const size of [1,10,100,500])$('qty'+size).setAttribute('aria-pressed',size===n);
      $('armOrderTip').textContent=(!vary.length?'This exact setup supports '+cap+(cap===1?' test.':' different questions.')+' Select an item above to make more.':
        spec.family==='grip'&&!vary.includes('partWidth')?'The gripper and part widths are fixed, so the answer will stay the same.':
        spec.family==='reach'&&!vary.includes('target')?'Reach stays the same when the part position is fixed.':'Choose a preset or enter a number from 1 to 500.');
      $('notice').textContent='';
      confirm.disabled=true;
      confirm.innerHTML='Generate tests'+icon('next');
      $('orderSample').replaceChildren();$('armOrderText').textContent='';
      try{
        if(!qty.validity.valid)throw Error('Enter a whole number from 1 to 500.');
        if(!vary.length&&n>cap)throw Error('Choose something to vary or reduce the number of tests.');
        const examples=makeArm({...next,count:Math.min(n,3)}).rows;
        if(!examples.every(r=>verifyArm(r)))throw Error('These examples could not be verified. Edit the setup and try again.');
        $('orderSample').innerHTML=examples.map(r=>r.svg.replaceAll(r.id,'order_'+r.id)).join('');
        $('armOrderText').textContent=n+(n===1?' test':' tests')+(vary.length?' varying '+vary.map(k=>choices[k].toLowerCase()).join(', '):' with this exact setup')+'.';
        confirm.innerHTML='Generate '+n+(n===1?' test':' tests')+icon('next');
        ready=next;confirm.disabled=false;
      }catch(err){$('notice').textContent=err.message}
    }
    for(const n of [1,10,100,500])on('qty'+n,()=>{qty.value=n;refreshOrder()});
    qty.oninput=refreshOrder;
    for(const k of opt)$('vary_'+k).onchange=()=>{
      if(opt.every(key=>!$('vary_'+key).checked))qty.value=Math.min(+qty.value||1,cap);
      refreshOrder();
    };
    on('orderBack',()=>dialog.close());
    confirm.onclick=()=>{if(ready){dialog.close();submit(ready)}};
    refreshOrder();
  }
  let editing;
  form.oninput = e=>{
    if(editing!==e.target||e.target.type==='checkbox'||e.target.tagName==='SELECT')saveBefore(previous);
    editing=e.target;
    preview();
  };
  form.onchange=()=>{editing=null};
  form.onfocusout=()=>{editing=null};
  form.onsubmit = e => { e.preventDefault(); if (current && !generate.disabled) order(); };
  preview();
}
