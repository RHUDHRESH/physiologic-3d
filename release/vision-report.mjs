const names={
 'gemini-3-flash-preview':'Gemini 3 Flash (preview)','gemini-3.1-pro-preview':'Gemini 3.1 Pro (preview)',
 'claude-sonnet-5-5':'Sonnet 5.5','claude-sonnet-4-6':'Sonnet 4.6','claude-opus-4-6':'Opus 4.6',
 'claude-haiku-4-5-20251001':'Haiku 4.5','claude-haiku-5-5':'Haiku 5.5',
 'Qwen/Qwen2.5-VL-3B-Instruct':'Qwen2.5-VL 3B','HuggingFaceTB/SmolVLM2-2.2B-Instruct':'SmolVLM2 2.2B'
};
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const f=x=>x?.n?x.hits+'/'+x.n:'—';
const g=x=>x==null?'—':(x>0?'+':'')+x.toFixed(1)+' pp';
const table=(heads,rows)=>`<div class="vaScroll" tabindex="0"><table><thead><tr>${heads.map(x=>'<th scope="col">'+esc(x)+'</th>').join('')}</tr></thead><tbody>${rows.map(row=>'<tr>'+row.map((x,i)=>i?'<td>'+x+'</td>':'<th scope="row">'+x+'</th>').join('')+'</tr>').join('')}</tbody></table></div>`;
const metric=(x,bar)=>`<span class="${x.n&&100*x.hits>=bar*x.n?'vaGood':'vaBad'}">${f(x)}</span>`;
const gap=m=>m.revise.n?100*(m.preserve.hits-m.revise.hits)/m.revise.n:null;
const label=r=>({A:'Orange',B:'Teal',SAME_WITHIN_25_MM:'Within 25 mm',CANNOT_DETERMINE:'Abstain'})[r]||'Invalid';
function matrix(b,targets){
 const keys=['wrist','height','base','revise','preserve','abstain','sets'];
 return table(['Model','Overall','Wrist','Height','Original','Flip¹','Keep¹','Hidden','Full sets','Gap','vs rule','Screen'],
 b.models.map(m=>[names[m.id],f(m.all),...keys.map(k=>metric(m[k],targets[k])),g(gap(m)),
 (m.deltaVsRule>0?'+':'')+m.deltaVsRule,`<b class="${m.missed.length?'vaBad':'vaGood'}">${m.status}</b>`]));
}
function traceRows(rows){
 return rows.map((r,i)=>`<details><summary>${esc(r.id)} · ${label(r.ref)}</summary>
 <p>Measured answer · ${label(r.ref)} &nbsp; Pixel rule · ${label(r.control)}</p>
 ${r.models.map(t=>`<div class="vaRaw"><b>${names[t.model]} · <span class="${t.hit?'vaGood':'vaBad'}">${label(t.reply)}</span></b>
 <pre>${esc(t.raw)}</pre></div>`).join('')}</details>`).join('');
}
const style=`
.va{--vaInk:#112b36;color:var(--vaInk);font:15px/1.5 "Segoe UI",system-ui,sans-serif;max-width:1230px;margin:auto;font-variant-numeric:tabular-nums}
.va *{box-sizing:border-box}.va h1,.va h2,.va h3,.va p{margin:0}
.va h1{font-size:clamp(26px,3vw,39px);line-height:1.14;letter-spacing:-1px;color:white;max-width:950px}
.va h2{font-size:23px;margin-bottom:10px;letter-spacing:-.5px}.va h3{font-size:17px;margin:20px 0 7px}
.va p{max-width:96ch;color:#425761;margin:10px 0;font-size:15px}
.va .vaIntro{background:#112b36;padding:clamp(18px,3vw,36px);border-radius:14px;color:white}
.va .vaIntro p{color:#dfecf0;margin:14px 0 0}.va .vaKicker{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1.5px;margin-bottom:14px;color:#83ebcc}
.va section{margin:24px 0;padding:clamp(15px,2vw,26px);border:1px solid #d6e2e3;background:white;border-radius:14px;min-width:0}
.va .vaScroll{overflow:auto;margin:14px 0 8px;max-width:100%}
.va table{border-collapse:collapse;font-size:14px;width:100%;color:#142d37;white-space:nowrap}
.va th,.va td{padding:11px 9px;border:none;border-bottom:1px solid #dbe3e6;text-align:right;font-weight:500}
.va th:first-child{text-align:left;position:sticky;left:0;background:white;z-index:1;font-weight:650;white-space:normal;min-width:118px}
.va thead th,.va thead th:first-child{font-size:13px;color:#51626d;background:#eef3f5;white-space:nowrap}
.va .vaGood{color:#036651;font-weight:700}.va .vaBad{color:#a43a0a;font-weight:700}
.va details{border-top:1px solid #dce5e8;margin:12px 0 0}.va summary{cursor:pointer;padding:12px 0;color:#00624e;font-weight:650;overflow-wrap:anywhere}
.va pre{white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.45 Consolas,monospace;background:#edf3f4;padding:12px}
.va .vaNote{font-size:13px}.va .vaCall{border-left:3px solid #00836c;padding-left:16px;font-weight:600}
@media(max-width:680px){.va th:first-child{max-width:114px;min-width:92px}.va th,.va td{padding:9px 6px}.va table{font-size:13px}.va section{margin:14px 0}.va h2{font-size:21px}}
@media print{.va .vaScroll{overflow:visible}.va th,.va td{font-size:9px!important;padding:4px}.va section,.va tr{break-inside:avoid}.va .vaIntro{print-color-adjust:exact}.va details:not([open]){display:none}}
`;

export function report(a){
 const common=a.proof.common, [sonnet,haiku,flash]=common, proof=a.proof.models;
 const cases=sonnet.trials.map((r,i)=>({...r,models:common.map(m=>({...m.trials[i],model:m.id}))}));
 const paired=(m,r)=>[names[m.id],f(r.all),f(r.base),f(r.revise),f(r.preserve),g(r.gap),f(r.complete),f(r.hidden)];
 const heads=['Model','All scenes','Original','Flip¹','Keep¹','Gap','Full sets','Hidden'];
 const auditRows=common.map(m=>[names[m.id],f(m.wrist),f(m.height),f(m.spatialCheck),m.wrongSpatial,m.missingSpatial,m.guesses,m.hiddenInvalid,f(m.highErrors)]);
 const condition={A:'Raw images',B:'Caption only',C0:'Marked images',A1:'Tuned · raw',C1:'Tuned · marked'};
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Robot vision audit · PhysioLogic 3D</title><style>body{background:#f4f7f9;margin:0;padding:3%}</style></head><body>
 <article class="va"><style>${style}</style>
 <div class="vaIntro"><div class="vaKicker">VoltVisionaries · PhysioLogic 3D · Seed 42</div>
 <h1>Gemini passed ${f(flash.complete)} complete sets, Sonnet ${f(sonnet.complete)} and Haiku ${f(haiku.complete)}.</h1>
 <p>Three models saw the same 12 original scenes, 12 physical changes, 12 lighting changes and four hidden markers. A complete set requires all three visible answers to be correct.</p></div>

 <section><h2>Does the answer change when it should?</h2>
 ${table(heads,common.map(m=>paired(m,m)))}
 <p>¹ Only sets with a correct original enter both rates. <b>Flip</b> means the model correctly reversed its answer after a physical change. <b>Keep</b> means it stayed correct after relighting. The <b>flip-consistency gap</b> is Keep minus Flip in percentage points.</p>
 <p class="vaCall">Sonnet preserved ${f(sonnet.preserve)} but revised only ${f(sonnet.revise)}. Haiku’s zero gap hides a weak starting point. It got only ${f(haiku.base)} originals right. Always read the full-set count alongside the gap.</p>
 <p class="vaNote">One shared display order, shift 0. Gemini 3 Flash preview ran fresh on 20 December 2026. The two Claude runs use archived replies. We remove one enclosing Markdown code fence before parsing. No retries or best-of-four selection enter this comparison.</p>
 <details><summary>Compare all edits and strict JSON scoring</summary>
 ${table(['Model','Original','All flips','All relights','Strict invalid','After cleanup'],common.map(m=>[names[m.id],f(m.base),f(m.flip),f(m.keep),m.strictInvalid,m.invalid]))}
 <h3>Strict protocol</h3>${table(heads,common.map(m=>paired(m,m.strict)))}
 <p>Haiku wrapped its answers in Markdown. Under the original strict JSON contract all 40 replies fail parsing. A dash means there was no eligible denominator. Invalid replies always score zero.</p></details>
 </section>

 <section><h2>What the cameras actually test</h2>
 ${table(['Model','Wrist','Height','Spatial check','Wrong A/B','Other format','Hidden guesses','Hidden invalid','Errors at ≥90%'],auditRows)}
 <p><b>Wrist</b> tests which marker lies farther right along the camera’s horizontal axis. <b>Height</b> tests the higher center in world coordinates. <b>Spatial check</b> asks a separate relation on visible scenes, world height for wrist questions and world X for height questions. Only an exact A or B counts.</p>
 <p><b>Abstention</b> earns one point only when a needed marker is hidden. A guess earns zero, as does an invalid reply. We count these failures separately. Abstaining on a visible pair also earns zero.</p>
 <p><b>Confidence</b> is the model’s own reported value. The last column counts wrong answers among high-confidence replies. The spatial check is a separate output and cannot reveal the model’s internal reasoning.</p>
 <h3>Can a pixel rule do the same job?</h3>
 <p>A rule using only the images and question scored <b>${f(a.proof.colour.overall)}</b> and passed <b>${f(a.proof.colour.sets)}</b> complete sets. It compares orange and teal centroids along wrist X or room image Y and abstains if a color has fewer than 30 matching pixels.</p>
 <p>Gemini solved the one case that fooled this rule, <b>triplet-009-critical_flip</b>. That is one extra correct answer. No scene here has a true tie. The four hidden scenes all obscure orange. This study cannot establish general 3D understanding, grasp execution, collision avoidance or real-world robot safety.</p>
 <details><summary>Inspect 40 scenes and all 120 original replies</summary>
 <p>We recomputed reference labels from the saved marker centers, wrist camera axes and visibility counts. All 40 agree with the released key. All 12 groups have the expected flip and preservation, with identical question text. Each camera PNG matches the released image byte for byte.</p>
 <p>The scorer parses the raw response again, maps the displayed letter to its semantic choice, and compares that value with the independently checked key. Here A means orange, B teal, C within 25 mm and D cannot determine. The literal CANNOT_DETERMINE is also accepted. Stored success flags never determine a score.</p>
 ${traceRows(cases)}</details>
 </section>

 <section><h2>What happens when the options move?</h2>
 <p>Four cyclic orders per scene. A robust scene requires four correct answers. A robust set requires all 12 answers across the three edits. The two small pilots cover seven scenes each. Gemini lacks four-order evidence here.</p>
 ${table(['Model','Strict visual','Clean visual','Blind','Blueprint','Robust scenes','Robust sets','Reply changed'],proof.map(m=>[names[m.model],f(m.strict.visual),f(m.clean.visual),f(m.clean.blind),f(m.clean.blueprint),f(m.clean.orderRobust),f(m.clean.fullSets),m.clean.valid.hits?f(m.clean.orderUnstable):'—']))}
 <p>Sonnet’s visual gain over blind was ${g(proof[0].clean.paired.delta)}. The paired 95% bootstrap range was ${g(proof[0].clean.paired.lo)} to ${g(proof[0].clean.paired.hi)} over 10,000 draws of whole scene groups. Repeated answers are correlated. No valid visual replies were recovered for SmolVLM2, so its perceptual skill remains unresolved.</p>
 </section>

 <section><h2>How far do the results generalize?</h2>
 <p>The following runs have aggregate summaries. We reconciled their counts against confusion matrices, edits, tiers and routes. We could not independently reparse their raw responses. Their prompt and scoring conditions differ from the common comparison.</p>
 ${a.batches.map((b,i)=>`<h3>${i?'Hard · tier 5 and similar colors':'Standard · five tiers'} · seed ${b.settings.seed}</h3>
 ${matrix(b,a.targets)}
 <p>Best recorded color rule · ${f(b.control.accuracy)} overall, ${f(b.control.sets)} complete sets. “vs rule” counts extra correct answers. ${i?'The summary lacks served-model IDs. Gemini’s two misses were both 49 mm height gaps reported as within 25 mm. Both had at least 90% confidence.':'On a second pass Gemini repeated 69 of 70 replies and got 69 right.'}</p>`).join('')}
 <details><summary>How we stress-tested the reported counts</summary>
 <p>The factory’s bars are 70% original, 80% flip, 90% keep and 90% abstention. For this retrospective screen we added 90% separately on wrist and height, 80% complete sets, and zero invalid outputs. These are engineering choices for this audit.</p>
 <p>Miss means an observed bar failed. Limited means the observed rates passed but the lower bound of the 95% Wilson interval for full sets or hidden scenes still falls below its bar. Even 10/10 hidden answers yield a lower bound of 72.2%. The counts are too small for deployment decisions.</p>
 ${table(['Batch','Model','Missed bars','Invalid','Hidden guesses','Errors at ≥90%'],a.batches.flatMap(b=>b.models.map(m=>[b.n,names[m.id],m.missed.join(', ')||'None',m.invalid,m.guesses,f(m.highErrors)])))}</details>
 <h3>Targeted follow-up · new layouts</h3>
 ${table(['Model','Question','First','Retest','Retest sets','Retest overall','Gemini overall'],a.followups.map(m=>[names[m.id],m.route.startsWith('wrist')?'Wrist':'Height',f(m.first),f(m.next),f(m.sets),f(m.all),f(m.control)]))}
 <p>Sonnet’s overall score fell from 65/70 to 56/70 as the question mix changed. Its height score actually rose from 10/15 to 46/60. The follow-up exposed a weaker skill without showing a decline on the same task.</p>
 </section>
 <section><h2>Separate 500-task Qwen check</h2>
 <p>Qwen2.5-VL 3B chose one of four options under constrained decoding. Each capability has 125 tasks. These measure frame comparison, predicted stack stability, grasp feasibility and failure recognition in a simulated rollout.</p>
 ${table(['Input','Frame','Stack','Grasp','Rollout','Total','Outside stack','Predicted stable'],a.legacy.map(m=>[condition[m.condition],...m.scores.map(f),f(m.all),f(m.other),m.predictedStable+'/125']))}
 <p>The tuned model picked the majority stack answer on every stack task. The saved label audit gives 101 stable references. Outside stacking, marking plus tuning moved from 109/375 to 112/375. The aggregate gain does not demonstrate general improvement.</p>
 <p class="vaNote">We rescored all 2,500 option predictions using their recorded answer indices. The semantic stable counts come from the separate stack audit. The original legacy Parquet file was unavailable.</p>
 </section>
 </article></body></html>`;
}
