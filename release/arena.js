// Human choices stay in this tab. Only the explicit fresh retest uses the hosted services.
const arenaSession = { picks: [], round: 0, replay: false };

function renderArena(root, dest, data, imageURL) {
 const { arenaRecords, arenaRounds, arenaAnalysis, arenaPlan, arenaModel } = modules['arena-core'];
 const session = arenaSession;
 const tabs = {arena:'You vs AI',editor:'Scene editor',stress:'Stress test'};
 const labels = {A:'Orange', B:'Teal', SAME_WITHIN_25_MM:'Within 25 mm', CANNOT_DETERMINE:'Cannot tell'};
 const type = {world_height_order:'Height', wrist_horizontal_order:'Wrist position', occluded_world_height_order:'Occlusion'};
 const edit = {base:'Original',critical_flip:'Physical change',nuisance_keep:'Lighting change',unanswerable_occluded:'Hidden marker'};
 const name = k => labels[k] || 'Invalid reply';
 const pic = r => `<img src="${esc(imageURL(r.scene.images.camera))}" alt="Room view on the left and robot wrist view on the right">`;
 const rows = arenaRecords(data);
 const rounds = arenaRounds.map(id=>rows.find(r=>r.scene.case_id===id));
 const hits = list => list.filter(r=>r.hit).length;
 const player = i => rounds[i].scene.answer_text === session.picks[i];
 const proof = c => c.answer_text === 'CANNOT_DETERMINE'
    ? 'The orange marker has zero visible pixels in both views.'
    : `${name(c.answer_text)} is ${Number(Math.abs(c.telemetry.margin_mm).toFixed(2))} mm ${c.route==='world_height_order'?'higher':'farther right in the wrist frame'}.`;
 root.classList.add('arena');
 root.innerHTML = `<div class="arTop"><h1>Vision arena</h1><div class="arTabs" aria-label="Arena views">${Object.entries(tabs).map(([id,title])=>`<button id="ar-${id}" aria-pressed="${id===dest}">${title}</button>`).join('')}</div></div><div id="arStage"></div>`;
 for(const id of Object.keys(tabs))on('ar-'+id,()=>{if(id!==dest)go(id)});
 const host=$('arStage');
 if(dest==='editor')return renderArenaEditor(host,data,imageURL);
 if(dest==='stress')return stress();
 duel();

 function duel(){
  const i=session.round, r=rounds[i], c=r.scene, choice=session.picks[i], finished=i===rounds.length-1;
  const asked=session.picks.length, question=c.route==='wrist_horizontal_order'?'Which marker is farther right in the wrist view?':'Which marker is higher above the table?';
  const scores=[session.picks.filter((_,k)=>player(k)).length,hits(rounds.slice(0,asked))];
  const verdict = scores[0]===scores[1]?'Draw':scores[0]>scores[1]?'You win':'Sonnet wins';
  const score=(title,n)=>`<div><span>${title}</span><strong>${n}</strong></div>`;
  const result=(label,reply,ok)=>`<div class="arAnswer"><span>${label}</span><b class="${ok?'arHit':'arMiss'}">${name(reply)} ${icon(ok?'check':'close')}</b></div>`;
  host.innerHTML=`<div class="arGrid">
   <section class="arScreen">
    <div class="arBar"><span>Round ${i+1} of ${rounds.length}</span><div class="arDots">${rounds.map((_,k)=>`<i class="${k<asked?(player(k)?'won':'lost'):k===i?'active':''}"></i>`).join('')}</div>
     <button id="arZoom" aria-label="Enlarge camera views">${icon('expand')}</button></div>
    <div class="arCamera">${pic(r)}</div>
    <div class="arScore">${score('You',scores[0])}<span>${choice&&finished?verdict:'vs'}</span>${score('Sonnet 4.6',scores[1])}</div>
   </section>
   <section class="arPanel" aria-live="polite">
    <div class="arOver">${choice?'MuJoCo verification':'Your turn'}</div>
    <h2>${choice?proof(c):question}</h2>
    ${choice?`<div class="arResults">${result('You',choice,player(i))}${result('Sonnet 4.6',r.replies[0],r.hit)}</div>
     <p>Sonnet got ${r.replies.filter(x=>x===c.answer_text).length} of 4 answer orders right on this scene.</p>
     ${btn('arenaNext',finished?'Find the weakness':'Next round','next','primary')}
     <div class="arTools">${i===0?btn('arEdit','Edit this setup','sliders'):''}${btn('arProof','All four replies','list')}</div>`:
     `<p>Choose “Cannot tell” if either marker is hidden.</p><div class="arChoices">${Object.entries(labels).map(([key,label])=>`<button data-pick="${key}">${key.length===1?`<i class="arBall ball${key}"></i>`:`<span aria-hidden="true">${key==='CANNOT_DETERMINE'?'?':'≈'}</span>`}${label}</button>`).join('')}</div>`}
   </section></div>
   <div class="arFoot"><span>Recorded · Claude Sonnet 4.6 · Three curated scenes · First answer order scored</span>${btn('arReset','Restart match','rotate')}</div>`;
  on('arZoom',()=>modal('Room and wrist cameras',`<div class="arZoom">${pic(r)}</div>`,true));
  on('arReset',()=>{session.picks=[];session.round=0;session.replay=false;duel()});
  for(const el of host.querySelectorAll('[data-pick]')) el.onclick=()=>{
   if(session.picks.length!==i)return;
   session.picks.push(el.dataset.pick);duel();$('arenaNext').focus({preventScroll:true})
  };
  if(choice){
   on('arenaNext',()=>{
    if(finished)return go('stress');
    session.round++;duel();host.querySelector('[data-pick]').focus({preventScroll:true});
   });
   if(i===0)on('arEdit',()=>{
    const {height,light_position}=c.parameters;
    renderArenaEditor.state={A:Math.round(height.A*1000),B:Math.round(height.B*1000),light:Math.round(light_position[0]*100),hidden:false};
    go('editor');
   });
   on('arProof',()=>inspect(r));
  }
 }

 function inspect(r){
  modal(r.scene.case_id,`<div class="arZoom">${pic(r)}</div><h2>${proof(r.scene)}</h2>
    <p>Recorded Sonnet 4.6 replies by answer order</p>${r.replies.map((x,i)=>info('Order '+(i+1),name(x))).join('')}`,true);
 }

 function stress(){
  const a=arenaAnalysis(rows), t=a.target, retest=session.replay;
  const fraction=list=>`${list.length-hits(list)} / ${list.length}`;
  const seed=1000+Math.floor(Math.random()*998999);
  const plan=arenaPlan(a,seed);
  const live=location.protocol!=='file:';
  const target=type[t.route].toLowerCase();
  const plot = g => `<div class="arPlot"><span>${type[g.route]} · ${edit[g.variant]}</span>
    <div>${g.rows.map(r=>`<button data-case="${r.scene.case_id}" class="${r.hit?'ok':'miss'}" aria-label="Inspect ${r.scene.case_id}, ${r.hit?'correct':'miss'}">${icon(r.hit?'check':'close')}</button>`).join('')}</div><b>${fraction(g.rows)}</b></div>`;
  host.innerHTML=`<div class="arGrid arStress">
   <section class="arReport">
    <div class="arOver">Recorded · Sonnet 4.6 · Seed 42</div>
    <h2>${retest?'Did the same mistake repeat?':'Where did Sonnet miss?'}</h2>
    ${retest?`<div class="arFilm">${a.matched.map(r=>`<button data-case="${r.scene.case_id}">${pic(r)}<b class="${r.hit?'arHit':'arMiss'}">${icon(r.hit?'check':'close')} ${r.hit?'Correct':'Miss'} · ${r.scene.telemetry.margin_mm} mm</b></button>`).join('')}</div>
      <div class="arPlotHead"><b>Held-out scenes</b><span>Misses</span></div>
      ${[...new Set([...a.matched,...a.controls].map(r=>r.scene.variant))].map(variant=>plot({variant,route:t.route,rows:[...a.matched,...a.controls].filter(r=>r.scene.variant===variant)})).join('')}`:
     `<div class="arPlotHead"><b>${hits(a.sample)} of ${a.sample.length} correct</b><span>Misses</span></div>${a.ranked.map(plot).join('')}`}
    <p>Each square opens one camera pair and its four replies. Only the first order counts.</p>
   </section>
   <section class="arPanel">
    <div class="arOver">${retest?'Recorded retest':'Highest miss rate'}</div>
    <h2>${retest?`${fraction(a.matched)} missed again`:`${edit[t.variant]} · ${target}`}</h2>
    <p>${retest?`Sonnet answered ${hits(a.controls)} of ${a.controls.length} original and relit scenes correctly in the same sets. This small replay is exploratory.`:
     `Sonnet missed ${t.misses} of ${t.rows.length} here. Check the same change on three more sets, kept separate during selection.`}</p>
    ${retest?`<div class="arRule"></div><h3>Fresh MuJoCo batch</h3>
     <p>Tier ${a.tier} · ${target} · 2 sets and 1 hidden scene. Verify all 7 scenes, then call Sonnet 4.6 once per scene.</p>
     ${live?btn('arRun','Generate and retest','play','primary'):'<p>Fresh tests require the hosted renderer and model service.</p>'}
     ${btn('arStudy','View the 70-scene study','chart')}`:btn('arReplay','Replay held-out scenes','play','primary')}
   </section></div>
   <div class="arFoot"><span>Recorded split · 20 scenes for selection · 20 reserved · Sets stay together</span>${retest?btn('arBack','Review selection','back'):btn('arStudy','View the 70-scene study','chart')}</div>`;
  for(const el of host.querySelectorAll('[data-case]'))el.onclick=()=>inspect(rows.find(r=>r.scene.case_id===el.dataset.case));
  $('arStudy').insertAdjacentHTML('beforebegin',btn('arAudit','Judge report','doc'));
  on('arAudit',()=>go('audit'));
  on('arStudy',()=>go('loop'));
  on(retest?'arBack':'arReplay',()=>{session.replay=!retest;stress();window.scrollTo(0,0)});
  if($('arRun'))on('arRun',()=>launchArenaRetest(plan,arenaModel));
 }
}
