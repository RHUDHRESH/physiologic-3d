// No imports. This file also runs inline in the standalone factory.
function labMetrics(scenes, runs) {
  const hidden = 'CANNOT_DETERMINE';
  const labels = ['A','B','SAME_WITHIN_25_MM',hidden];
  const tripleLabels = ['A','B','C','SAME_WITHIN_25_MM',hidden];
  const sceneLabels = scenes.map(({choices,task,settings})=>{
    if (choices?.length===5) {
      if (!Array.isArray(choices) || tripleLabels.some((label,i)=>choices[i]!==label) ||
          (task!=null && task!=='height') || (settings?.objectCount!=null && settings.objectCount!==3)) {
        throw new Error('Three-marker height scenes need A, B, C, tie and abstention in order.');
      }
      return tripleLabels;
    }
    if (settings?.objectCount===3) throw new Error('Missing three-marker choices.');
    return labels;
  });
  const variants = ['base','critical_flip','nuisance_keep'];
  const rate = (hits,n) => n ? hits/n : null;
  const count = (arr,fn) => arr.filter(fn).length;
  const tally = arr => {
    const n = arr.length, hits = count(arr,r=>r.correct);
    return {hits,n,accuracy:rate(hits,n),missing:count(arr,r=>r.status==='missing'),invalid:count(arr,r=>r.status==='invalid')};
  };
  const interval = (p,n) => {
    if (!n) return null;
    const z = 1.95996398454, center = p + z*z/(2*n), half = z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n)), scale=1+z*z/n;
    return [p===0?0:(center-half)/scale,p===1?1:(center+half)/scale];
  };
  function calibration(rows) {
    const sorted = rows.filter(r=>r.confidence!==null).sort((a,b)=>b.confidence-a.confidence);
    const {n,hits} = tally(sorted), misses=n-hits, roc=[];
    let area=0, ap=0, tp=0, fp=0;
    const pr=[];
    if(hits && misses) roc.push({threshold:null,fpr:0,tpr:0});
    for(let i=0;hits && i<n;) {
      const threshold=sorted[i].confidence;
      const prevTP=tp, prevFP=fp;
      do { if(sorted[i++].correct) tp++; else fp++; } while(i<n && sorted[i].confidence===threshold);
      const recall=tp/hits,precision=tp/(tp+fp);
      ap+=precision*(tp-prevTP)/hits;
      pr.push({threshold,recall,precision});
      if(misses){
        area+=(fp-prevFP)*(prevTP+tp)/2;
        roc.push({threshold,fpr:fp/misses,tpr:recall});
      }
    }
    let error=0;
    const bins=[0,20,40,60,80].map(start=>{
      const items=sorted.filter(r=>r.confidence>=start && (start===80 || r.confidence<start+20));
      const bucket=tally(items);
      const mean=rate(items.reduce((s,r)=>s+r.confidence/100,0),items.length);
      error+=items.length*Math.abs(mean-bucket.accuracy);
      return {start,...bucket,mean};
    });
    return {n,hits,misses,auc:rate(area,hits*misses),roc,pr,averagePrecision:hits?ap:null,bins,ece:rate(error,n)};
  }
  if(new Set(scenes.map(s=>String(s.id))).size!==scenes.length ||
     scenes.some((s,i)=>s.id==null || !sceneLabels[i].includes(s.answer) || !variants.includes(s.variant))) {
    throw new Error('Each scene needs a unique ID, a reference answer and a recognized variant.');
  }
  const models = runs.map(run=>{
    const rows=scenes.map(({id,group,task,variant,tier,question,answer,marginMm,light,room,wrist},i)=>{
      const item=Object.hasOwn(run.answers,id) ? run.answers[id] : null;
      const reply=item?.reply??null, raw=String(item?.raw??'');
      const valid=sceneLabels[i].includes(reply);
      const correct=valid && answer===reply;
      const status=correct?'correct':valid?'wrong':item==null || item.missing===true || (reply==null && !raw.trim() && !item.invalid)?'missing':'invalid';
      const c=item?.confidence, latency=item?.latency_ms??item?.latencyMs, illumination=room?.light??wrist?.light??light;
      return {id,group,task,variant,tier,question,answer,reply,raw,status,correct,
        marginMm:Number.isFinite(marginMm)?Math.abs(marginMm):null,
        light:Number.isFinite(illumination)?illumination:null,
        latency_ms:Number.isFinite(latency)&&latency>=0?latency:null,
        confidence:valid && Number.isFinite(c) && c>=0 && c<=100 ? c:null};
    });
    const all=tally(rows), valid=rows.filter(r=>r.status==='correct'||r.status==='wrong');
    const groups=new Map();
    for(const row of rows) {
      const key=JSON.stringify([row.task,row.group]);
      if(!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(row);
    }
    const triplets=[];
    for(const items of groups.values()) {
      const [base,flip,keep]=variants.map(v=>items.find(r=>r.variant===v));
      if(items.length!==3 || !base || !flip || !keep || base.group==null ||
         base.answer===flip.answer || base.answer!==keep.answer) continue;
      triplets.push({group:base.group,task:base.task,base:base.correct,flip:flip.correct,
        keep:keep.correct,correct:items.every(r=>r.correct),valid:items.every(r=>['correct','wrong'].includes(r.status))});
    }
    const consistency=items=>{
      const eligible=items.filter(t=>t.base);
      const revise=count(eligible,t=>t.flip), preserve=count(eligible,t=>t.keep);
      return {n:items.length,eligible:eligible.length,revise,preserve,
        gap:rate(preserve-revise,eligible.length),complete:count(items,t=>t.correct),answered:count(items,t=>t.valid)};
    };
    const blocked=rows.filter(r=>r.answer===hidden), visible=rows.filter(r=>r.answer!==hidden);
    const tasks=[...new Set(rows.map(r=>r.task))];
    const tiers=[...new Set(rows.map(r=>r.tier))].sort((a,b)=>a-b);
    return {id:run.id,label:run.label,rows,...all,interval:interval(all.accuracy,all.n),valid:tally(valid),
      blocked:{...tally(blocked),guesses:count(blocked,r=>r.status==='wrong')},
      visible:{...tally(visible),falseRefusals:count(visible,r=>r.reply===hidden)},
      consistency:consistency(triplets),excludedGroups:groups.size-triplets.length,triplets,
      tasks:tasks.map(task=>{
        const subset=rows.filter(r=>r.task===task);
        return {task,...tally(subset),variants:variants.map(variant=>({variant,...tally(subset.filter(r=>r.variant===variant))})),
          consistency:consistency(triplets.filter(t=>t.task===task))};
      }),
      tiers:tiers.map(tier=>({tier,...tally(rows.filter(r=>r.tier===tier))})),
      confidence:calibration(rows)};
  });
  const comparisons=[];
  for(let i=0;i<models.length;i++) for(let j=i+1;j<models.length;j++){
    let wins=0,losses=0,bothRight=0,bothWrong=0;
    models[i].rows.forEach((a,k)=>{
      const b=models[j].rows[k];
      if([a,b].some(r=>r.status==='invalid'||r.status==='missing')) return;
      if(a.correct && b.correct) bothRight++;
      else if(a.correct) losses++;
      else if(b.correct) wins++;
      else bothWrong++;
    });
    const n=wins+losses+bothRight+bothWrong;
    comparisons.push({first:i,second:j,n,wins,losses,bothRight,bothWrong,delta:rate(wins-losses,n)});
  }
  return {models,comparisons};
}

function tripletSummaryCsv(models){
  const quote=value=>'"'+String(value).replace(/^(\s*[=+@-])/,"'$1").replaceAll('"','""')+'"';
  const percent=(hits,n)=>n?+(100*hits/n).toFixed(4):'';
  return ['run_id,model,triplets,original_correct,flip_correct,keep_correct,flip_percent,keep_percent,keep_minus_flip_pp,all_three_correct,all_three_valid,excluded_groups,missing,invalid',
    ...models.map(m=>{
      const t=m.consistency;
      return [quote(m.id),quote(m.label),t.n,t.eligible,t.revise,t.preserve,percent(t.revise,t.eligible),percent(t.preserve,t.eligible),
        percent(t.preserve-t.revise,t.eligible),t.complete,t.answered,m.excludedGroups,m.missing,m.invalid].join(',');
    })].join('\r\n');
}

function mountAnalysis(host,scenes,runs,inspect,reportName='batch-results') {
  const {models,comparisons}=labMetrics(scenes,runs);
  if(!models.length || !scenes.length){
    host.innerHTML='<div class="la"><p>Score a run on this batch to compare responses with the reference answers.</p></div>';
    return;
  }
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const pct=p=>p==null?'—':+(100*p).toFixed(1)+'%';
  const pp=p=>p==null?'—':(p>0?'+':'')+(100*p).toFixed(1)+' pp';
  const auc=p=>p==null?'—':p.toFixed(3);
  const metric=(hits,n)=>n?`${pct(hits/n)} <small>${hits}/${n}</small>`:'—';
  const taskName=t=>({height:'Height',wrist:'Wrist order',hidden:'Occlusion',width:'Width (experimental)'}[t]||esc(t));
  const variantName=v=>({base:'Original',critical_flip:'Flip',nuisance_keep:'Keep'}[v]);
  const table=(name,heads,body)=>`<div class="la-scroll" tabindex="0" role="region" aria-label="${name}"><table><thead><tr>${heads.map(h=>'<th scope="col">'+h+'</th>').join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
  const tr=cells=>`<tr><th scope="row">${cells[0]}</th>${cells.slice(1).map(c=>'<td>'+c+'</td>').join('')}</tr>`;
  const choose=i=>`<button type="button" data-la-model="${i}">${esc(models[i].label)}</button>`;
  const bar=(fraction,color)=>`<i aria-hidden="true" class="la-track"><i style="width:${fraction*100}%;background:${color}"></i></i>`;
  const rateBar=(hits,n,color)=>metric(hits,n)+(n?bar(hits/n,color):'');
  const outcomes=(good,wrong,invalid=0,missing=0)=>{
    const parts=[good,wrong,invalid,missing],total=parts.reduce((a,b)=>a+b);
    return `<span class="la-split" role="img" aria-label="${good} correct, ${wrong} wrong, ${invalid} invalid, ${missing} missing">${parts.map(n=>`<i style="flex:${n}"></i>`).join('')}</span>`;
  };
  const scoreRow=(m,i)=>{
    const [lo,hi]=m.interval;
    const range=`<span aria-hidden="true" class="la-track la-range"><i style="margin-left:${lo*100}%;width:${100*(hi-lo)}%"></i><em style="left:${m.accuracy*100}%"></em></span>`;
    return tr([choose(i),`<button type="button" class="la-score" data-la-model="${i}" aria-label="Inspect ${esc(m.label)}, ${m.hits} correct out of ${m.n}"><b>${pct(m.accuracy)}</b> ${m.hits}/${m.n}${outcomes(m.hits,m.valid.n-m.hits,m.invalid,m.missing)}</button>`,
      m.interval.map(pct).join(' – ')+range,metric(m.hits,m.valid.n),m.invalid,m.missing,auc(m.confidence.auc),m.confidence.n+'/'+m.n]);
  };
  const consistencyRow=(name,t,index)=>tr([name,t.eligible+'/'+t.n,rateBar(t.revise,t.eligible,'#186adb'),rateBar(t.preserve,t.eligible,'#008668'),
    index!=null&&t.eligible?`<button type="button" data-la-gap="${index}" aria-label="Inspect ${t.eligible} eligible triplets for ${esc(models[index].label)}, gap ${pp(t.gap)}"><b>${pp(t.gap)}</b></button>`:'<b>'+pp(t.gap)+'</b>',
    rateBar(t.complete,t.n,'#077993'),t.answered+'/'+t.n]);
  const consistencyTable=rows=>table('Flip consistency',['Run or task','Original right','Flip correct','Keep correct','Gap (pp)','All three right','All three valid'],rows);
  const colors=['#ffffd9','#edf8b1','#c7e9b4','#7fcdbb','#41b6c4','#1d91c0','#225ea8','#253494','#081d58'];
  const legend=`<div class="la-legend" aria-label="Accuracy scale from zero to one"><i style="background:linear-gradient(to top,${colors.join(',')})"></i>${[1,.8,.6,.4,.2,0].map(t=>`<span style="top:${(1-t)*100}%">${t.toFixed(1)}</span>`).join('')}</div>`;
  const comparison=`<div class="la-comparison">
    <h4>B. Overall accuracy and calibration</h4>
    <div class="la-pair-chart">
    ${models.map((m,i)=>{
      const c=m.confidence;
      const label=`${esc(m.label)} · Accuracy ${pct(m.accuracy)} · ECE ${c.n?pct(c.ece):'unavailable'} · ${c.n} answers with confidence`;
      return `<button class="la-pair" type="button" data-la-model="${i}" aria-label="${label}" title="${label}">
        <span>${esc(m.label)}</span>
        <span class="la-pair-bars"><i style="width:${100*m.accuracy}%"><b>${m.accuracy.toFixed(3)}</b></i>${c.n?`<i style="width:${100*c.ece}%"><b>${c.ece.toFixed(3)}</b></i>`:'<small>No confidence</small>'}</span>
      </button>`;
    }).join('')}
    </div><div class="la-pair la-ticks" aria-hidden="true"><span></span><span>${[0,.25,.5,.75,1,1.25].map(t=>`<small style="left:${t*80}%">${t}</small>`).join('')}</span></div>
    <div class="la-key"><span>Accuracy (higher is better)</span><span>Expected calibration error (ECE) · lower is better</span></div>
  </div>`;
  const dims={model:'Model',test:'Task × edit',task:'Task',variant:'Edit',tier:'Tier',light:'Light multiplier',marginMm:'Margin (mm)'};
  const dimension=(axis,selected)=>`<label>${axis} <select aria-label="Heatmap ${axis} axis" data-la-h${axis.toLowerCase()}>${Object.keys(dims).map(key=>`<option value="${key}" ${selected===key?'selected':''}>${dims[key]}</option>`).join('')}</select></label>`;
  const matrixKeys={
    model:(_,j)=>j,test:r=>r.task+'/'+r.variant,task:r=>r.task,variant:r=>r.variant,tier:r=>r.tier,
    light:r=>r.light===null?-1:r.light<0.5?0:r.light<0.75?1:r.light<1?2:r.light<1.25?3:4,
    marginMm:r=>r.marginMm===null?-1:r.marginMm<=25?0:r.marginMm<=50?1:r.marginMm<=100?2:r.marginMm<=150?3:4
  };
  const matrixLabels={
    model:j=>esc(models[j].label),test:v=>taskName(v.split("/")[0])+" · "+variantName(v.split("/")[1]),task:taskName,variant:variantName,tier:t=>'T'+esc(t),
    light:v=>['&lt;0.5','0.5–&lt;0.75','0.75–&lt;1','1–&lt;1.25','≥1.25'][v]??'Unknown',
    marginMm:v=>['≤25','&gt;25–50','&gt;50–100','&gt;100–150','&gt;150'][v]??'Unknown'
  };
  const countFull=models.filter(m=>m.valid.n===m.n).length;
  const excluded=models[0].excludedGroups;
  const axes={tier:'Difficulty tier',marginMm:'Margin (mm)',light:'Light multiplier',confidence:'Confidence (%)',latency_ms:'Latency (ms)',accuracy:'Accuracy (%)'};
  const picker=(key,names)=>`<label>${key.toUpperCase()} <select data-la-${key} aria-label="${key.toUpperCase()} axis">${names.map(name=>`<option value="${name}">${axes[name]}</option>`).join('')}</select></label>`;
  const method=[
    'Every score compares the supplied semantic reply to the scene reference by ID. Stored scores are ignored. This step does not independently parse raw text or verify scene geometry.',
    'Batch accuracy divides correct answers by all requested scenes. Missing and invalid answers count as misses. Valid accuracy uses only recognized answers. Wilson 95% intervals are descriptive because scenes in a triplet are correlated.',
    'Revise and preserve are fractions correct after the answer changes or stays fixed, among triplets whose original was correct. Gap equals preserve minus revise in percentage points. An absent or invalid follow-up fails that check. A zero gap can accompany low accuracy.',
    'All three right requires the original and both edits to be right in the same group. Groups without one original, one changed answer and one retained answer are excluded from triplet metrics.',
    'Only CANNOT_DETERMINE on a hidden reference earns credit for abstaining. A different recognized answer there is a guess. The same abstention on visible evidence is a false refusal. Malformed and missing responses earn no credit.',
    'AUROC ranks correct answers against incorrect answers using reported confidence, with half credit for ties. It requires both outcomes. ECE averages the absolute difference between mean confidence and accuracy in five equal-width bins, weighted by bin size. Only valid answers with numeric confidence from 0 to 100 enter either measure.',
    'Pairwise deltas compare the second run to the first over scene IDs with a valid answer from both. Coverage can vary by pair. Comparisons describe this batch only.',
    'Average precision sums precision times each increase in recall as the confidence cutoff falls, treating equal scores together. Precision is the share correct among retained answers. Recall is the share of correct answers retained. The false positive rate is the share of wrong answers retained. All three use valid answers with measured confidence.'
  ];
  const judges=`<details><summary>Judge questions and scoring rules</summary>
    <h4>What is the core result?</h4><p data-la-finding></p>
    <h4>How general is this result?</h4><p>${countFull} of ${models.length} runs have valid answers on all ${scenes.length} scenes. Multiple runs can come from one model. For the three-model challenge, use three distinct models on this same full batch and keep the prompt and answer ordering fixed. Repeat on fresh seeds before drawing broader conclusions.</p>
    <h4>How are abstentions scored?</h4><p>${method[4]}</p>
    <h4>Can the scores be reproduced?</h4><p>${method[0]} Download the audit JSON for question text, replies, available raw responses, references and per-scene decisions. It contains the answer key.</p>
    <h4>Metric definitions</h4>${[1,2,3,5,7,6].map(i=>'<p>'+method[i]+'</p>').join('')}</details>`;
  host.innerHTML=`<div class="la">
    <div class="la-line"><h3>Run comparison</h3><div class="la-actions"><button type="button" data-la-export="csv">Results CSV</button><button type="button" data-la-export="json">Audit JSON</button></div></div>
    <p>${scenes.length} scenes per run · ${countFull}/${models.length} runs fully answered. Missing and invalid replies count as misses. Partial scores are provisional.</p>
    <div class="la-key"><span>Correct</span><span>Wrong</span><span>Invalid</span><span>Missing</span> Select a run to explore its scenes.</div>
    ${table('Accuracy and coverage',['Run','Batch accuracy','95% Wilson','Valid accuracy','Invalid','Missing','AUROC','Confidence'],models.map(scoreRow).join(''))}
    <div class="la-line" data-la-triplets><h4>Flip-consistency gap by model</h4><button type="button" data-la-export="gaps">Triplet summary CSV</button></div>
    <p>Each triplet has an original, a change that flips the answer and a lighting change that keeps it. <b>Gap = Keep − Flip</b> in percentage points, using only correct originals. A positive gap means more missed flips. Select a gap to inspect its triplets. A dash means no eligible originals.${excluded?` ${excluded} malformed or incomplete groups excluded.`:''}</p>
    ${consistencyTable(models.map((m,i)=>consistencyRow(choose(i),m.consistency,i)).join(''))}
    ${comparisons.length?`<details><summary>Paired changes on shared valid answers</summary><p>A win means only the second run got the scene right. The delta is the second accuracy minus the first.</p>
      ${table('Matched outcomes',['First → Second','Shared','Wins','Losses','Both right','Both wrong','Delta'],comparisons.map(c=>tr([esc(models[c.first].label)+' → '+esc(models[c.second].label),c.n+'/'+scenes.length,c.wins,c.losses,c.bothRight,c.bothWrong,pp(c.delta)])).join(''))}</details>`:''}
    <div data-la-dock><div data-la-board>
    <div class="la-line"><h3>Accuracy heatmap</h3><button type="button" data-la-expand>Full screen</button></div>
    <div class="la-actions">${dimension('X','model')}${dimension('Y','test')}
      <label>Display <select data-la-display aria-label="Heatmap display"><option value="decimal">Accuracy (0–1)</option><option value="percent">Accuracy %</option><option value="counts">Correct / total</option></select></label>
    </div>
    <p>Select a cell to see the images, reference answers and replies. Hover for sample size.</p>
    <div data-la-matrix class="la-heat"></div>
    </div></div><dialog data-la-full aria-label="Accuracy heatmap and model comparison"></dialog>
    <div class="la-line" data-la-focus><h3>Inspect a run</h3><select data-la-select aria-label="Inspect run">${models.map((m,i)=>`<option value="${i}">${esc(m.label)}</option>`).join('')}</select></div>
    <div class="la-line"><h4>Explore measurements</h4><div class="la-actions">
      ${picker('x',['tier','marginMm','light','confidence','latency_ms'])}
      ${picker('y',['accuracy','confidence','latency_ms','marginMm','light'])}
    </div></div>
    <div data-la-plot></div>
    <div data-la-details></div>
    <div class="la-line"><h4>Does confidence predict correctness?</h4><div class="la-actions">
      <label>Curve <select data-la-curve aria-label="Confidence curve"><option value="roc">ROC</option><option value="pr">Precision–recall</option></select></label>
      <label>Cutoff <input data-la-cutoff type="range" aria-label="Confidence cutoff" min="0" max="100" step="1" value="80"><output data-la-cutoff-label>80%</output></label>
    </div></div>
    <div data-la-confidence></div>
    ${judges}
    <div class="la-line" data-la-review><h4>Scene evidence</h4><select data-la-filter aria-label="Filter responses"><option value="miss">All misses</option><option value="all">All scenes</option><option value="wrong">Wrong answers</option><option value="sure">Wrong at ≥80% confidence</option><option value="invalid">Invalid</option><option value="missing">Missing</option><option value="guess">Guesses on hidden</option><option value="refusal">False refusals</option></select></div>
    <div data-la-rows></div>
  </div>`;

  const el=name=>host.querySelector('[data-la-'+name+']');
  const select=el('select'),filter=el('filter');
  let current=models[0],slice=null,page=0,points=[];
  let cells=[];
  const hx=el('hx'),hy=el('hy'),display=el('display');
  function matrix(){
    const x=hx.value,y=hy.value;
    cells=[];
    const buckets=new Map(),columns=new Set();
    models.forEach((model,j)=>model.rows.forEach((row,i)=>{
      const a=matrixKeys[x](row,j),b=matrixKeys[y](row,j);
      columns.add(a);
      if(!buckets.has(b)) buckets.set(b,new Map());
      const rowMap=buckets.get(b);
      if(!rowMap.has(a)) rowMap.set(a,[]);
      rowMap.get(a).push([j,i]);
    }));
    const sorted=(dim,values)=>[...values].sort((a,b)=>dim==='variant'?['base','critical_flip','nuisance_keep'].indexOf(a)-['base','critical_flip','nuisance_keep'].indexOf(b):a-b);
    const cols=sorted(x,columns);
    const tile=(a,b)=>{
      const entries=buckets.get(b).get(a);
      if(!entries) return '<td>—</td>';
      const name=matrixLabels[y](b)+' · '+matrixLabels[x](a);
      const n=entries.length,hits=entries.filter(([j,i])=>models[j].rows[i].correct).length;
      const k=Math.round(hits/n*(colors.length-1)),index=cells.length;
      const hint=`${name} · ${hits} right of ${n} · ${pct(hits/n)}`;
      cells.push({name,entries,score:hits/n,model:x==='model'?a:y==='model'?b:null});
      return `<td><button type="button" data-la-slice="${index}" aria-label="${hint}" title="${hint}" style="background:${colors[k]};color:${k>=6?'white':'#041b2a'}">${display.value==='counts'?hits+'/'+n+'<small>correct</small>':display.value==='percent'?pct(hits/n):(hits/n).toFixed(2)}</button></td>`;
    };
    const rows=sorted(y,buckets.keys());
    const grid=`<div class="la-grid-scroll" tabindex="0" role="region" aria-label="Accuracy by ${dims[x]} and ${dims[y]}">
      <table><tbody>${rows.map(b=>`<tr><th scope="row">${y==='model'?choose(b):matrixLabels[y](b)}</th>${cols.map(a=>tile(a,b)).join('')}</tr>`).join('')}</tbody>
      <tfoot><tr><td></td>${cols.map(a=>`<th scope="col"><span>${matrixLabels[x](a)}</span></th>`).join('')}</tr></tfoot></table></div>`;
    const low=cells.reduce((a,b)=>b.score<a.score?b:a);
    const preview=cell=>{
      const [j,i]=cell.entries.find(([m,k])=>models[m].rows[k].status==='wrong')??cell.entries[0];
      const row=models[j].rows[i];
      el('example').innerHTML=`<b>${cell===low&&cell.score<1?'Lowest accuracy':'Sample'} · ${cell.name} · ${pct(cell.score)}</b>
        ${thumbnail(i,j).replace('class="la-photo"','class="la-preview"')}
        <span>${esc(models[j].label)} · <strong class="la-${row.status}">${esc(row.reply??row.status)}</strong> &nbsp; / &nbsp; Reference · ${esc(row.answer)}</span>`;
    };
    const matrix=el('matrix');
    matrix.innerHTML=`<div class="la-figure"><strong class="la-figure-title">Camera vision benchmark · ${scenes.length} scenes per model</strong><div class="la-matrix-grid" style="--rows:${rows.length};--cols:${cols.length}"><h4>A. Accuracy by ${dims[y].toLowerCase()} and ${dims[x].toLowerCase()}</h4>${grid}${legend}</div>${comparison}</div><aside class="la-example" data-la-example></aside>`;
    let shown=low;
    preview(shown);
    matrix.onmouseover=matrix.onfocusin=event=>{
      const target=cells[event.target.closest('[data-la-slice]')?.dataset.laSlice];
      if(target && target!==shown) preview(shown=target);
    };
  }
  function chart(){
    const c=current.confidence,pr=el('curve').value==='pr',cutoff=Number(el('cutoff').value);
    el('cutoff-label').textContent=cutoff+'%';
    el('cutoff').disabled=!c.n;
    el('curve').disabled=!c.n;
    if(!c.n){
      el('confidence').innerHTML=`<div class="la-empty">AUROC and calibration are unavailable. This run has no valid answers with confidence. Report a confidence from 0 to 100 per answer.</div>
      <p>All responses · ${current.hits} correct · ${current.valid.n-current.hits} wrong · ${current.invalid} invalid · ${current.missing} missing</p>${outcomes(current.hits,current.valid.n-current.hits,current.invalid,current.missing)}`;
      return;
    }
    const accepted=current.rows.filter(r=>r.confidence!==null&&r.confidence>=cutoff);
    const tp=accepted.filter(r=>r.correct).length,fp=accepted.length-tp;
    const recall=c.hits?tp/c.hits:null,precision=accepted.length?tp/accepted.length:null,fpr=c.misses?fp/c.misses:null;
    const px=x=>38+178*x, py=y=>192-178*y;
    const mx=pr?recall:fpr,my=pr?precision:recall;
    const path=pr?'M38 14 '+c.pr.map(p=>`V${py(p.precision)} H${px(p.recall)}`).join(' '):
      c.roc.map((p,i)=>`${i?'L':'M'}${px(p.fpr)} ${py(p.tpr)}`).join(' ');
    const baseline=pr?`M38 ${py(c.hits/c.n)} H216`:'M38 192 L216 14';
    const coords=pr?c.pr.map(p=>[p.recall,p.precision,p.threshold]):c.roc.map(p=>[p.fpr,p.tpr,p.threshold]);
    const ink=pr?'#007767':'#145cc9';
    const graph=!coords.length?`<div class="la-empty">${pr?'Precision–recall needs a correct example.':'AUROC is undefined. Scored replies need both correct and incorrect examples.'}
      ${!pr&&c.hits?'<button type="button" data-la-pr>Show precision–recall</button>':''}</div>`:
      `<svg viewBox="0 0 236 230" role="img" aria-label="${pr?'Precision–recall curve':'ROC curve'} at ${cutoff}% confidence">
      ${[0,.25,.5,.75,1].map(v=>`<path d="M38 ${py(v)} H216 M${px(v)} 14 V192" stroke="#dbe5eb" stroke-width=".75"/>
        <g font-size="9" text-anchor="middle" fill="#425c66"><text x="24" y="${py(v)+3}">${v}</text><text x="${px(v)}" y="205">${v}</text></g>`).join('')}
      <path d="${path} V192 H38 Z" fill="${ink}" fill-opacity=".16"/>
      <path d="M38 14 V192 H216" fill="none" stroke="#60818a"/><path d="${baseline}" stroke="#505467" stroke-dasharray="4 4"/>
      <path d="${path}" stroke="${ink}" stroke-width="2.6" fill="none" stroke-linejoin="round"/>
      ${coords.map(([x,y,t])=>t===null?'':`<circle cx="${px(x)}" cy="${py(y)}" r="3" fill="white" stroke="${ink}" stroke-width="1.8"><title>≥${t}% · ${pr?'Recall':'False positive rate'} ${pct(x)} · ${pr?'Precision':'True positive rate'} ${pct(y)}</title></circle>`).join('')}
      ${mx!==null&&my!==null?`<path d="M38 ${py(my)} H${px(mx)} V192" fill="none" stroke="#bd4204" stroke-dasharray="2 2"/>
        <circle cx="${px(mx)}" cy="${py(my)}" r="5" fill="#ed5506" stroke="white" stroke-width="1.6"/>`:''}
      <g font-size="10" fill="#142c35"><text text-anchor="middle" transform="translate(8 105) rotate(-90)">${pr?'Precision':'True positive rate'}</text><text x="127" y="222" text-anchor="middle">${pr?'Recall':'False positive rate'}</text></g></svg>`;
    const bucketName=b=>b.start+(b.start===80?'–100%':'–&lt;'+(b.start+20)+'%');
    const bins=c.bins.map((b,i)=>`<button type="button" data-la-bin="${i}" ${b.n?'':'disabled'} aria-label="Confidence ${bucketName(b)}, mean ${pct(b.mean)}, accuracy ${pct(b.accuracy)}, ${b.n} answers">
      <span>${bucketName(b)}</span>${b.n?`<span>${bar(b.mean,'#186adb')}${bar(b.accuracy,'#008668')}</span><span>${pct(b.mean)} / ${pct(b.accuracy)}</span>`:'<span>No answers</span>'}<small>n = ${b.n}</small></button>`).join('');
    el('confidence').innerHTML=`<p>AUROC <b>${auc(c.auc)}</b> · Average precision <b>${auc(c.averagePrecision)}</b> · Calibration error <b>${pct(c.ece)}</b> · ${c.hits} correct and ${c.misses} wrong with confidence</p>
      <div class="la-cal">${graph}<div><p aria-live="polite"><b>At ≥${cutoff}% confidence</b><br>${accepted.length}/${c.n} retained · ${tp} correct · ${fp} wrong<br>Precision ${pct(precision)} · Recall ${pct(recall)} · False positive rate ${pct(fpr)}</p>
      ${accepted.length?'<button type="button" data-la-retained>View retained scenes</button>':''}
      ${coords.length?`<p>Correct answers are positive. ${mx!==null&&my!==null?'The orange dot marks the cutoff.':'No answers retained. Precision is undefined.'} The dashed line shows ${pr?'the fraction correct ('+pct(c.hits/c.n)+').':'chance ranking (AUROC 0.500).'}</p>`:''}</div>
      <div class="la-bins"><b>Confidence calibration</b><div class="la-key"><span>Mean confidence</span><span>Accuracy</span></div>${bins}</div></div>
      <details><summary>Confidence calibration counts</summary>${table('Confidence calibration',['Confidence','Mean','Accuracy','Right'],c.bins.map(b=>tr([bucketName(b),pct(b.mean),pct(b.accuracy),b.hits+'/'+b.n])).join(''))}</details>`;
  }
  // Equal-count partitions of distinct X values keep adjacent labels apart.
  // No ties are split. Each point links back to exactly its contributing rows.
  function plot(){
    const x=el('x').value,y=el('y').value;
    const value=r=>y==='accuracy'?Number(r.correct)*100:r[y];
    const rows=current.rows.filter(r=>Number.isFinite(r[x])&&Number.isFinite(value(r)));
    points=[];
    if(!rows.length){
      el('plot').innerHTML='<div class="la-empty">No scenes have both measurements. Choose another pair of axes. <button type="button" data-la-reset>Show accuracy by tier</button></div>';
      return;
    }
    const xs=[...new Set(rows.map(r=>r[x]))].sort((a,b)=>a-b);
    const count=Math.min(10,xs.length);
    const fmt=n=>String(+n.toFixed(3));
    for(let i=0;i<count;i++){
      const lo=xs[Math.floor(i*xs.length/count)], hi=xs[Math.floor((i+1)*xs.length/count)-1];
      const items=rows.filter(r=>r[x]>=lo&&r[x]<=hi);
      const mean=items.reduce((s,r)=>s+value(r),0)/items.length;
      const name=lo===hi?fmt(lo):fmt(lo)+'–'+fmt(hi);
      const label=`${axes[x]} ${name} · Mean ${axes[y]} ${fmt(mean)} · ${items.length} scenes`;
      points.push({name,label,mean,rows:new Set(items)});
    }
    const percentage=y==='accuracy'||y==='confidence';
    const ceiling=percentage?100:Math.max(...points.map(p=>p.mean))||1;
    const mean=rows.reduce((sum,r)=>sum+value(r),0)/rows.length;
    const label=n=>percentage?pct(n/100):fmt(n);
    const series=points.map((p,i)=>`${(i+.5)*100/count},${100-100*p.mean/ceiling}`).join(' ');
    el('plot').innerHTML=`<p>${rows.length}/${current.n} scenes with both measurements. Points show mean ${axes[y].toLowerCase()} by ${axes[x].toLowerCase()}.${xs.length>count?' Adjacent X values are grouped.':''} Select a point to see its scenes.</p>
      <div class="la-key la-mean"><span>Group mean</span><span>Overall mean · ${label(mean)}</span></div>
      <div class="la-scroll" tabindex="0" role="region" aria-label="${axes[y]} by ${axes[x]}"><div class="la-plot" style="min-width:${count*86}px">
      ${[0,25,50,75,100].map(t=>`<div class="la-grid" style="bottom:${t}%"><span>${fmt(ceiling*t/100)}</span></div>`).join('')}
      ${count>1?`<svg class="la-series" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${series}" fill="none" stroke="#125ec2" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`:''}
      <div class="la-guide" style="bottom:${100*mean/ceiling}%"></div>
      ${points.map((p,i)=>`<div class="la-col"><button type="button" data-la-point="${i}" style="--height:${100*p.mean/ceiling}%" aria-label="${p.label}" title="${p.label}"><span>${label(p.mean)}</span></button>
      <span>${p.name}<small>n = ${p.rows.size}</small></span></div>`).join('')}</div></div>`;
  }
  function thumbnail(i,j){
    const src=scenes[i].camera;
    const safe=typeof src==='string'&&(/^(?:\/)?(?:study-v2|extensions\/(?:gemini|haiku|sonnet))\/public\/[\w-]+\.png$/.test(src)||/^data:image\/png;base64,[a-z0-9+/]+=*$/i.test(src));
    return `<button type="button" class="la-photo" aria-label="View scene ${esc(scenes[i].id)} for ${esc(models[j].label)}" data-la-inspect="${i}" data-la-run="${j}">${safe?`<img loading="lazy" decoding="async" alt="Camera view for ${esc(scenes[i].id)}" src="${src}">`:'View scene'}</button>`;
  }
  function showRows(){
    const mode=filter.value,hidden='CANNOT_DETERMINE';
    const indices=[];
    const runIndex=models.indexOf(current);
    const pooled=slice?.entries && slice.model===null;
    const candidates=slice?.entries??current.rows.map((_,i)=>[runIndex,i]);
    candidates.forEach(([j,i])=>{
      const r=models[j].rows[i];
      if(slice?.test && !slice.test(r))return;
      if(mode==='all'||mode===r.status||mode==='miss'&&!r.correct||mode==='sure'&&r.status==='wrong'&&r.confidence>=80||
        mode==='guess'&&r.status==='wrong'&&r.answer===hidden||mode==='refusal'&&r.status==='wrong'&&r.reply===hidden) indices.push([j,i]);
    });
    const perPage=12, start=page*perPage;
    el('rows').innerHTML=`<div class="la-line"><p aria-live="polite">${slice?.entries?(pooled?'All runs · ':''):esc(current.label)+' · '}${slice?slice.name:'All tasks'} · ${indices.length?`${start+1}–${Math.min(indices.length,start+perPage)} of `:''}${indices.length} matching ${pooled?'responses':'scenes'}</p>
      <div class="la-actions">${slice?'<button type="button" data-la-clear>Clear selection</button>':''}
      ${indices.length>perPage?`<button type="button" data-la-page="-1" ${page?'':'disabled'}>Previous</button><button type="button" data-la-page="1" ${start+perPage<indices.length?'':'disabled'}>Next</button>`:''}</div></div>
      <div class="la-gallery${slice?.triplets&&mode==='all'?' la-triplets':''}">${indices.slice(start,start+perPage).map(([j,i])=>{
        const r=models[j].rows[i];
        return `<div class="la-row">${thumbnail(i,j)}<div>${pooled?`<b>${esc(models[j].label)}</b><br>`:''}<small>Triplet ${esc(r.group)} · ${taskName(r.task)} · ${variantName(r.variant)} · T${esc(r.tier)}</small>
        <strong>${esc(r.question)}</strong><span class="la-${r.status}">${r.status}</span> · Confidence ${r.confidence==null?'—':r.confidence+'%'}
        <div>Reply <b>${esc(r.reply??'—')}</b></div><div>Expected <b>${esc(r.answer)}</b></div>
        <small>${esc(r.id)}</small>
        ${r.raw?`<details><summary>Raw response</summary><pre>${esc(r.raw)}</pre></details>`:''}</div>
        </div>`;
      }).join('')}</div>`;
  }
  function show(index){
    const m=current=models[index], t=m.consistency, b=m.blocked, v=m.visible;
    select.value=String(index);
    const finding=`${m.label} got ${m.hits}/${m.n} scenes right and solved ${t.complete}/${t.n} complete triplets. Flip-consistency gap · ${pp(t.gap)}`;
    el('finding').textContent=finding;
    const ranked=m.tasks.filter(x=>x.n).sort((a,b)=>a.accuracy-b.accuracy);
    const low=ranked[0],high=ranked.at(-1);
    const next={height:'Vary the height gap around 25 mm and compare a second camera view.',wrist:'Sweep camera angle and ask for ordering in the wrist frame.',hidden:'Vary occlusion and prompt for a visibility check before answering.',width:'Vary the width difference and compare views at matched distances.'};
    el('details').innerHTML=`<p>${esc(finding)}</p>
      ${low.accuracy!==high.accuracy?`<p>Highest accuracy on ${taskName(high.task)} (${high.hits}/${high.n}). Lowest on ${taskName(low.task)} (${low.hits}/${low.n}).</p>`:''}
      <p><b>Next experiment</b> · ${m.valid.n<m.n?'Resolve missing and invalid replies before interpreting the task ranking.':low.accuracy===1?'Try tighter margins and new seeds to test the ceiling.':next[low.task]}</p>
      ${consistencyTable(m.tasks.map(x=>consistencyRow(taskName(x.task),x.consistency)).join(''))}
      <h4>Abstention check</h4>
      ${table('Abstention outcomes',['Reference','Correct','Guesses','False refusals','Invalid','Missing'],tr(['Hidden',metric(b.hits,b.n),b.guesses,'—',b.invalid,b.missing])+tr(['Visible',metric(v.hits,v.n),'—',v.falseRefusals,v.invalid,v.missing]))}`;
    page=0;
    chart();
    plot();
    showRows();
  }
  function save(format){
    const fields=['id','group','task','tier','variant','question','answer','reply','confidence','marginMm','light','latency_ms','status','correct','raw'];
    const cell=x=>{
      let s=String(x??'');
      if(/^\s*[=+@-]/.test(s)) s="'"+s;
      return '"'+s.replaceAll('"','""')+'"';
    };
    const data=format==='gaps'?tripletSummaryCsv(models):format==='csv'?['run_id,run_label,'+fields.join(','),...models.flatMap(m=>m.rows.map(r=>[m.id,m.label,...fields.map(f=>r[f])].map(cell).join(',')))].join('\r\n'):
      JSON.stringify({schema:'lab-analysis-v1',method,models,comparisons},null,2);
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([data],{type:format==='json'?'application/json':'text/csv;charset=utf-8'}));
    link.download=reportName.replace(/[^a-zA-Z0-9_-]+/g,'-')+(format==='gaps'?'-triplets.csv':'.'+format);
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1500);
  }
  select.onchange=()=>{slice=null;show(Number(select.value));};
  el('curve').onchange=chart;
  el('cutoff').oninput=()=>{chart();if(slice?.cutoff){slice=null;page=0;showRows();}};
  hx.value='model';hy.value='test';
  hx.onchange=hy.onchange=event=>{
    if(hx.value===hy.value){
      const other=event.target===hx?hy:hx;
      other.value=hx.value==='model'?'task':'model';
    }
    slice=null;page=0;matrix();showRows();
  };
  display.onchange=matrix;
  el('x').onchange=el('y').onchange=()=>{
    plot();slice=null;page=0;showRows();
  };
  filter.onchange=()=>{page=0;showRows();};
  const full=el('full'),board=el('board'),expand=el('expand');
  function collapse(){
    if(!full.open)return;
    full.close();
    el('dock').append(board);
    expand.textContent='Full screen';
    expand.focus({preventScroll:true});
  }
  full.oncancel=e=>{e.preventDefault();collapse();};
  host.querySelector('.la').onclick=e=>{
    const button=e.target.closest('button');
    if(!button)return;
    const d=button.dataset;
    if('laExpand' in d){
      if(full.open)collapse();
      else{
        full.append(board);
        expand.textContent='Exit full screen';
        full.showModal();
      }
      return;
    }
    if(d.laModel||d.laSlice||d.laInspect)collapse();
    if(d.laExport) save(d.laExport);
    if('laReset' in d){el('x').value='tier';el('y').value='accuracy';el('y').onchange();}
    if('laPr' in d){el('curve').value='pr';chart();}
    if(d.laBin){
      const bin=current.confidence.bins[+d.laBin];
      slice={name:'Confidence '+bin.start+'–'+(bin.start===80?'100':'&lt;'+(bin.start+20))+'%',
        test:r=>r.confidence!==null&&r.confidence>=bin.start&&(bin.start===80||r.confidence<bin.start+20)};
      filter.value='all';page=0;showRows();el('review').scrollIntoView({block:'start'});
    }
    if(d.laInspect) inspect(scenes[+d.laInspect].id,(models[+d.laRun]??current).id);
    if('laRetained' in d){
      const cutoff=Number(el('cutoff').value);
      slice={name:'Confidence ≥'+cutoff+'%',cutoff:true,test:r=>r.confidence!==null&&r.confidence>=cutoff};
      filter.value='all';page=0;showRows();el('review').scrollIntoView({block:'start'});
    }
    if(d.laPoint){
      const point=points[Number(d.laPoint)];
      slice={name:point.label,test:r=>point.rows.has(r)};
      filter.value='all';page=0;showRows();el('review').scrollIntoView({block:'start'});
    }
    if(d.laPage){page+=Number(d.laPage);showRows();}
    if('laClear' in d){page=0;slice=null;showRows();}
    if(d.laModel){slice=null;show(+d.laModel);el('focus').scrollIntoView({block:'start'});}
    if('laGap' in d){
      const j=Number(d.laGap),m=models[j];
      const entries=m.triplets.filter(t=>t.base).flatMap(t=>['base','critical_flip','nuisance_keep'].map(variant=>
        [j,m.rows.findIndex(r=>r.task===t.task&&r.group===t.group&&r.variant===variant)]));
      slice={model:j,entries,triplets:true,name:esc(m.label)+' · '+m.consistency.eligible+' eligible triplets · '+pp(m.consistency.gap)};
      filter.value='all';show(j);el('review').scrollIntoView({block:'start'});
    }
    if(d.laSlice){
      slice=cells[Number(d.laSlice)];
      filter.value='all';show(slice.model??models.indexOf(current));el('review').scrollIntoView({block:'start'});
    }
  };
  matrix();
  show(0);
}
