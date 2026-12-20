function armDesigner(root, submit, initial = {}, options = {}) {
  const {makeArm, verifyArm, armSchema} = modules.arm;
  const schema = armSchema.properties;
  // An omitted field in a saved recipe means the user chose to vary it.
  const fresh = !initial || !Object.keys(initial).length;
  const values = {family:options.family ?? 'pick', count:100, ...(fresh ? {
    seed:695, link1:300, link2:240, grip:65, partWidth:48, fixture:{x:265,y:250},
    start:{shoulder:-40,elbow:60,wrist:-20}, yaw:15
  } : initial)};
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
  root.innerHTML = heading('Test a pick','Set up your SCARA arm and workbench. See which picks clear the post and fit the gripper.',btn('arm_parts','Other tests','back')+btn('compareBends','Compare elbow bends','rotate')) +
    '<div class="vDesign armDesign"><div class="vLeft"><section class="box vPlate">' +
    '<div class="row vTop"><div class="seg" role="group" aria-label="Preview mode">'+btn('arm_spatial','3D setup','cube')+btn('arm_plan','Test image','grid')+'</div>' +
    '<div class="line">'+btn('arm_zoom','Enlarge','','ghost')+btn('arm_shuffle','New scene','rotate','ghost green')+'</div></div>' +
    '<div id="vScene" tabindex="0" aria-label="Arm drawing and measurements"></div>' +
    '<div class="armViewInfo"><label class="dial" id="arm_rotation"><span>Rotate view</span><output for="arm_angle" id="arm_degrees"></output>' +
    '<input id="arm_angle" type="range" min="0" max="360" step="1" value="35" aria-label="Rotate view in degrees"></label>' +
    '<small id="arm_mode"></small></div>' +
    '<div class="vCaption"><div class="row"><b id="arm_topic"></b>'+btn('arm_reveal','Show answer','','ghost green')+'</div>' +
    '<p id="arm_purpose"></p><div class="note" id="arm_answer" hidden></div>' +
    '<details><summary>Full question sent to the model</summary><p id="arm_question"></p></details></div></section>' +
    '<p class="armScope">The test checks individual positions. It can miss contact between them and excludes the tool and payload from collision checks.</p></div>' +
    '<form id="arm_form" class="box vConfig">'+select('arm_family','What should the model check?',families,defaults('family')) +
    '<section class="armGroup"><div class="row"><h3>My arm</h3><small>Millimeters</small></div>' +
    pair(link('link1','Upper arm length'),link('link2','Forearm length')) +
    pair(numeric('stroke','Vertical stroke'),numeric('grip','Jaw opening')) + '</section>' +
    '<section class="armGroup"><div class="row"><h3>Part and post</h3><small>Millimeters from base</small></div>' +
    '<div class="armBench">'+fixed('partWidth','Fix width',numeric('partWidth','Part width')) +
    fixed('fixture','Fix post position',numeric('x','Post X','fixture')+numeric('y','Post Y','fixture'))+'</div>' +
    fixed('target','Use one target position',numeric('x','Target X','target')+numeric('y','Target Y','target')+numeric('z','Z down','target')) +
    '<small id="arm_varies"></small></section>' +
    '<details class="rule"><summary>Joint limits, start pose and tool angle</summary><div class="stack">' +
    '<small>Each limit applies in both directions, in degrees.</small><div class="armFields">'+joints()+'</div>' +
    pair(select('arm_branch','Elbow bend',{positive:'Positive',negative:'Negative'},defaults('branch')),numeric('samples','Positions to check')) +
    fixed('start','Fix start angles in degrees',joints('start')) +
    fixed('yaw','Fix tool orientation',numeric('yaw','Yaw from +X (°)')) + '</div></details>' +
    '<details class="rule"><summary>Link width and post radius</summary>' +
    pair(numeric('thickness','Link width (mm)'),numeric('fixtureRadius','Post radius (mm)')) + '</details>' +
    pair(numeric('count','Tests · up to '+schema.count.maximum),numeric('seed','Scene seed')) +
    '<button type="button" id="arm_adjust" hidden></button><button class="primary" type="submit" id="armGenerate"></button><small id="arm_issue" role="status"></small></form></div>';

  const form = $arm('form'), scene = root.querySelector('#vScene'), generate = root.querySelector('#armGenerate');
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
      ? 'Only the target moves. Compare pick locations with the same arm, part and post.'
      : varying.length ? 'Checked settings stay fixed. Each scene varies the '+varying.map(k => variableLabels[k]).join(', ')+'.'
      : !tooMany ? 'Every test uses this exact setup.' : 'This fixed setup allows '+(limit===1?'one test':'up to '+limit+' tests')+'. Uncheck a setting to vary the scene.';
    $arm('shuffle').disabled = !varying.length && spec.family !== 'mixed';
    $arm('adjust').hidden = !tooMany;
    if (tooMany) {
      $arm('adjust').textContent = 'Use '+limit+(limit===1?' test':' tests')+' for this fixed setup';
      $arm('adjust').onclick = () => { $arm('count').value = limit; preview(); };
    }
    generate.disabled = tooMany;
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
    scene.setAttribute('aria-label', spatial ? '3D setup of the robot arm' : 'Exported arm drawing and measurements');
    $arm('spatial').setAttribute('aria-pressed', String(spatial));
    $arm('plan').setAttribute('aria-pressed', String(!spatial));
    $arm('rotation').hidden = !spatial;
    $arm('degrees').textContent = angle.value+'°';
    angle.style.setProperty('--fill', angle.value/3.6+'%');
    $arm('mode').textContent = spatial ? 'Setup preview only. The model gets the flat drawing under Test image.' : 'This is the image included with the exported question.';
  }
  function reveal(open) {
    const answer = $arm('answer');
    answer.hidden = !open;
    $arm('reveal').textContent = open ? 'Hide answer' : 'Show answer';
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
  function preview() {
    current = null;
    $arm('issue').textContent = '';
    $arm('adjust').hidden = true;
    generate.disabled = true;
    generate.innerHTML = 'Generate tests'+icon('next');
    for (const k of links) {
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
      showVariation(spec);
      draw();
      $arm('question').textContent = row.question;
      $arm('topic').textContent = (spec.family==='mixed' ? 'First test · ' : '') + topics[row.meta.family];
      $arm('purpose').textContent = purpose[row.meta.family];
      generate.innerHTML = 'Generate '+spec.count+(spec.count===1?' test':' tests')+icon('next');
      $arm('reveal').disabled = false;
      reveal(!$arm('answer').hidden);
    } catch (error) {
      $arm('issue').textContent = error.message;
      $arm('reveal').disabled = true;
      $arm('topic').textContent = 'Last valid scene';
      reveal(false);
    }
  }
  for (const el of form.querySelectorAll('input[type=number]')) el.required = true;
  for (const k of links) $arm('slide_'+k).oninput = e => { $arm(k).value = e.target.value; };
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
    $arm('seed').value = (+$arm('seed').value+1) % (schema.seed.maximum+1);
    reveal(false);
    preview();
  };
  $arm('zoom').onclick = e => {
    const enlarged = scene.classList.toggle('armZoom');
    e.currentTarget.textContent = enlarged ? 'Fit' : 'Enlarge';
    e.currentTarget.setAttribute('aria-pressed',String(enlarged));
  };
  form.oninput = preview;
  form.onsubmit = e => { e.preventDefault(); preview(); if (current && !generate.disabled) submit(current); };
  preview();
}
