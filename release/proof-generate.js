const sensorGeneration = {run:null, pending:null, error:''};

function renderSensorGenerate(root,ui){
  const state=sensorGeneration;
  const offline=location.protocol==='file:';
  const panel=document.createElement('section');
  panel.className='sgen';
  root.replaceChildren(panel);
  panel.innerHTML=`
    <div class="sgen-config">
      <h2>Generate tabletop scenes</h2>
      <p>Each set includes an original scene, a physical change that reverses the answer and a lighting change that preserves it. Hidden scenes test when the model should abstain.</p>
      <form>
        <fieldset>
          <label>Seed<input name="seed" type="number" required min="0" max="999999" value="42"></label>
          <label>Question<select name="route"><option value="">Alternate both</option><option value="wrist_horizontal_order">Wrist left or right</option><option value="world_height_order">World height</option></select></label>
          <label>Difficulty<select name="tier"><option value="">Mixed tiers</option><option value="1">1 · Easiest</option><option>2</option><option>3</option><option>4</option><option value="5">5 · Hardest</option></select></label>
          <label>Sets of three<input name="triplets" type="number" min="1" max="4" required value="1"></label>
          <label>Hidden scenes<input name="occluded" type="number" min="0" max="4" required value="1"></label>
        <label>Objects<select name="style"><option value="classic">Original</option><option value="varied">Vary each set</option><option value="custom">Customize</option></select></label>
          <label>Ball colors<select name="palette"><option value="orange,teal">Orange and teal</option><option value="yellow,blue">Yellow and blue</option><option value="red,white">Red and white</option></select></label>
          <label>Radius in mm<input name="radius" type="number" min="26" max="36" value="32" required></label>
          <label>Stand<select name="shape"><option>round</option><option>square</option></select></label>
          <label>Finish<select name="finish"><option>slate</option><option>sand</option><option>stone</option><option>clay</option></select></label>
        </fieldset>
        <div class="sgen-row">
          <label><input type="checkbox" name="include_sensors" checked> Depth, segmentation and checker previews</label>
          <button type="submit" class="primary"></button>
        </div>
      </form>
      <p role="status"></p>
    </div>
    <div class="sgen-output"></div>
    <div class="sgen-links">
      <a href="https://physiologic-3d.vercel.app/Tabletop#build" target="_blank" rel="noopener">Open hosted Tabletop ${icon('next')}</a>
      ${btn('sgen-data','Browse dataset','db','ghost')}${btn('sgen-study','View study','doc','ghost')}
    </div>`;
  const get=selector=>panel.querySelector(selector);
  get('#sgen-data').onclick=()=>ui.data();
  get('#sgen-study').onclick=()=>ui.study();
  const form=get('form'), fields=form.elements, submit=get('button[type=submit]'), status=get('[role=status]'), output=get('.sgen-output');
  const prior=state.pending?.body||state.run?.body;
  if(prior){
    for(const key of ['seed','triplets','occluded','tier']) fields[key].value=prior[key]??'';
    fields.route.value=prior.routes?.[0]||'';
    fields.include_sensors.checked=prior.include_sensors;
    const o=prior.objects;
    fields.namedItem('style').value=o?.style||o||'classic';
    if(o?.style==='custom'){fields.palette.value=o.ball_a+','+o.ball_b;fields.shape.value=o.pillar_shape;fields.finish.value=o.pillar_color;fields.radius.value=o.ball_radius_mm}
  }
  function controls(){
    get('fieldset').disabled=fields.include_sensors.disabled=submit.disabled=offline||!!state.pending;
    for(const name of ['palette','radius','shape','finish'])fields[name].closest('label').hidden=fields[name].disabled=fields.namedItem('style').value!=='custom';
    const count=3*fields.triplets.valueAsNumber+fields.occluded.valueAsNumber;
    submit.innerHTML=state.pending?'Generating…':icon('play')+'Generate '+(form.checkValidity()&&Number.isFinite(count)?count+' ':'')+'scenes';
    status.textContent=offline?'Live generation requires the hosted site. Open Tabletop online or explore the dataset and study offline.':
      state.pending?'MuJoCo is rendering both cameras and checking the batch.':
      state.error||(state.run?'Results stay in this tab until you reload or generate another batch.':'Generate sends the settings above to the hosted MuJoCo renderer.');
    status.classList.toggle('sgen-error',!!state.error);
  }
  form.oninput=controls;
  function picture(uri,label){
    return /^data:image\/(png|webp);base64,/.test(uri)?`<img src="${esc(uri)}" alt="${esc(label)}" loading="lazy">`:'';
  }
  const pretty=value=>esc(JSON.stringify(value,null,2));
  function card(c){
    const label={base:'Original',critical_flip:'Physical change',nuisance_keep:'Lighting change',unanswerable_occluded:'Hidden marker'}[c.variant]||c.variant;
    const margin=c.measurements?.margin_mm;
    const previews=['exo','wrist'].map(view=>{
      const sensor=c.sensors?.[view];
      if(!sensor) return '';
      const name=view==='exo'?'World':'Wrist';
      return ['depth','segmentation','checker'].map(kind=>`<figure>${picture(sensor[kind],name+' '+kind)}<figcaption>${name} · ${kind}</figcaption></figure>`).join('');
    }).join('');
    return `<article>
      <div class="sgen-row"><h3>${esc(label)}</h3><small>${esc(c.id)}</small></div>
      ${picture(c.camera,'World and wrist views for '+c.id)}
      <div class="sgen-info">
        <div class="sgen-row"><strong>Answer · ${esc(c.answer)}</strong><span>${margin==null?'No measured margin':esc(margin)+' mm margin'}</span></div>
        <p>${esc(c.notes)}</p>
        <details><summary>Question and choices</summary><p>${esc(c.question)}</p><p>${esc(c.choices.join(' · '))}</p></details>
        ${previews?`<details><summary>Sensor previews</summary><div class="sgen-sensors">${previews}</div></details>`:''}
        <details><summary>Measurements and geometry</summary>${picture(c.blueprint,'Scene blueprint')}<pre>${pretty({measurements:c.measurements,parameters:c.parameters})}</pre></details>
      </div>
    </article>`;
  }
  function download(run,isPrivate){
    const {batch,ordered,body}=run;
    const files=[], rows=[];
    for(const [i,c] of ordered.entries()){
      const id=run.ids[i], image='images/'+id+'.png';
      if(isPrivate){
        rows.push({id,case_id:c.id,answer:c.answer,answer_index:c.choices.indexOf(c.answer)});
      }else{
        rows.push({id,image,question:c.question,choices:c.choices});
        files.push({name:image,data:Uint8Array.from(atob(c.camera.split(',')[1]),s=>s.charCodeAt(0))});
      }
    }
    files.push({name:isPrivate?'answers.jsonl':'tasks.jsonl',data:rows.map(row=>JSON.stringify(row)).join('\n')+'\n'});
    if(isPrivate) files.push({name:'verification.json',data:JSON.stringify({request:body,...batch})});
    const name=(isPrivate?'PRIVATE-answers-':'Tabletop-tasks-')+run.ids[0]+'.zip';
    modules.delivery.saveBlob(name,modules.zip.zipStore(files),'application/zip');
  }
  function paint(){
    controls();
    if(!state.run) return;
    const run=state.run,{batch}=run,{summary,cases}=batch;
    const passed=summary.passed===true;
    output.innerHTML=`
      <div class="sgen-row">
        <div><h2>Seed ${esc(batch.seed)} · ${cases.length} scenes</h2>
        <strong class="${passed?'':'sgen-error'}">${passed?'Verification passed':'Verification failed'}</strong>
        ${summary.elapsed_seconds!=null?' · '+esc(summary.elapsed_seconds)+' s renderer time':''}</div>
        ${passed?`<div class="sgen-links">${btn('sgen-public','Public tasks ZIP','download')}${btn('sgen-private','Private answers ZIP','lock')}</div>`:'<p>Downloads are disabled for failed batches.</p>'}
      </div>
      ${run.body.include_sensors&&cases.some(c=>!c.sensors)?'<p>Some sensor previews were unavailable from this renderer.</p>':''}
      <details><summary>Recipe, verification gates and sensor changes</summary><pre>${pretty({recipe:batch.recipe,verification:summary,sensors:batch.sensor_summary})}</pre></details>
      <div class="sgen-grid">${cases.map(card).join('')}</div>`;
    if(passed){
      get('#sgen-public').onclick=()=>download(run,false);
      get('#sgen-private').onclick=()=>download(run,true);
    }
  }
  async function generate(body){
    const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),90000);
    try{
      const res=await fetch('/api/mujoco',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal});
      if(!res.ok) throw Error(res.status===429?'Renderer busy. Please retry in a few minutes.':'Renderer unavailable (HTTP '+res.status+').');
      const batch=await res.json().catch(()=>null);
      if(batch?.seed!==body.seed||!batch.summary||!Array.isArray(batch.cases)||batch.cases.length!==body.triplets*3+body.occluded||
        batch.cases.some(c=>!/^data:image\/png;base64,iVBOR/.test(c?.camera)||!Array.isArray(c.choices)||!c.choices.includes(c.answer))){
        throw Error('The site did not return a complete MuJoCo batch.');
      }
      // Shuffle public rows independently of the original triplet structure.
      const ordered=batch.cases.slice();
      for(let i=ordered.length-1;i>0;i--){
        const j=Math.floor(Math.random()*(i+1));
        [ordered[i],ordered[j]]=[ordered[j],ordered[i]];
      }
      const ids=ordered.map(()=>Array.from(crypto.getRandomValues(new Uint8Array(6)),n=>n.toString(16).padStart(2,'0')).join(''));
      state.run={batch,body,ordered,ids};
    }catch(e){
      state.error=(e.name==='AbortError'?'Renderer timed out.':e.message)+' Try hosted Tabletop or browse the dataset.'+(state.run?' Previous results remain below.':'');
    }finally{
      clearTimeout(timer);
      state.pending=null;
    }
  }
  form.onsubmit=event=>{
    event.preventDefault();
    if(offline||state.pending||!form.reportValidity()) return;
    const body={action:'factory',seed:fields.seed.valueAsNumber,triplets:fields.triplets.valueAsNumber,occluded:fields.occluded.valueAsNumber,
      include_images:true,include_sensors:fields.include_sensors.checked,audit:false};
    const style=fields.namedItem('style').value;
    if(style==='varied')body.objects=style;
    if(style==='custom'){
     const [ball_a,ball_b]=fields.palette.value.split(',');
     body.objects={style,ball_a,ball_b,ball_radius_mm:fields.radius.valueAsNumber,pillar_shape:fields.shape.value,pillar_color:fields.finish.value}
    }
    if(fields.route.value) body.routes=[fields.route.value];
    if(fields.tier.value) body.tier=Number(fields.tier.value);
    state.error='';
    state.pending={body,promise:generate(body)};
    controls();
    state.pending.promise.then(paint);
  };
  paint();
  state.pending?.promise.then(paint);
}
