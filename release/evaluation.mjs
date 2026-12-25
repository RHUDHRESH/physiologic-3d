import {families,generate,preset} from './engine.mjs';
import {latestRun,rememberRun,plan,audit,downloadPackage,saveBlob} from './delivery.mjs';
import {assess,same,parsePredictions} from './scoring.mjs';
const $=id=>document.getElementById(id);
const last=await latestRun();
const world=preset('warehouse'), recipe={mode:'standard',family:'route',seed:42,count:100};
const sample={...generate(world,recipe),world,recipe};
let run,answers,questions,byId,items;
let ix=0,weak,preds=null,additional,lot,local=last?.rows?.length?last:sample;
function activate(order){
 run=order;preds=null;
 ({answers,questions}=audit(run));
 byId=new Map(run.rows.map(row=>[row.id,row.world]));
 const map=new Map(answers.map(a=>[a.id,a]));
 const tasks=new Map(run.rows.flatMap(row=>row.tasks.map(t=>[t.id,t])));
 answers=questions.map(t=>map.get(t.id));
 items=questions.map(t=>tasks.get(t.id));
 $('source').textContent=(run===last?'Latest local order':run===sample?'Sample order · Warehouse 42':run===lot?'Visual-Orders.zip':'Targeted follow-up')+' / '+run.rows.length+' worlds';
 $('local').disabled=run===local;
 $('lot').disabled=run===lot;
 $('info').textContent='';show(0);compare();
}
function show(index){
 ix=(index+items.length)%items.length;
 $('plan').innerHTML=plan(byId.get(answers[ix].world));
 $('question').textContent=items[ix].question;
 $('position').textContent=(ix+1)+' / '+items.length;
 $('predict').value='';$('verdict').textContent='';
}
function compare(){
 const stats=assess(answers,preds);
 weak=stats[0];
 $('more').hidden=true;$('targetresult').textContent='';
 $('method').textContent=preds?preds.size+' of '+answers.length+' predictions supplied. The constant baseline is shown alongside each score.':'Always predict the most common answer within each family. This intentionally uses the labels to measure imbalance. It never looks at the plan.';
 $('scores').replaceChildren();
 for(const group of stats){
   const row=document.createElement('div');row.className='row';
   const name=document.createElement('span');name.textContent=families[group.family]+' · '+(preds?'baseline '+group.majority+'/'+group.total:'guess “'+group.guess+'”');
   const score=document.createElement('b');score.className='score';score.textContent=group.correct+' / '+group.total+' · '+(100*group.correct/group.total).toFixed(1)+'%';
   row.append(name,score);$('scores').append(row);
 }
 $('scoretitle').textContent=preds?'Imported predictions':'Majority-answer baseline';
 $('weak').textContent=weak.wrong.length?families[weak.family]+' has the lowest score. '+weak.wrong.length+' errors. Generate new worlds near a one-cell answer change to probe this family.':'No errors in this order. Try a targeted batch to test whether the result survives a change in distribution.';
 $('first').disabled=!weak.wrong.length;
}
$('first').onclick=()=>{const t=weak.wrong[0];show(answers.indexOf(t));$('verdict').textContent='Prediction '+(preds?(preds.get(t.id)??'missing'):weak.guess)+' · verified '+t.answer};
$('prev').onclick=()=>show(ix-1);$('next').onclick=()=>show(ix+1);
$('solve').onsubmit=e=>{e.preventDefault();$('verdict').textContent=(same($('predict').value,answers[ix].answer)?'Correct':'Incorrect')+' · verified '+answers[ix].answer};
$('skip').onclick=()=>{$('verdict').textContent='Verified answer · '+answers[ix].answer};
$('load').onclick=()=>$('input').click();
$('input').onchange=async e=>{
 try{
 const f=e.target.files[0];if(!f)return;
 if(f.size>8000000)throw Error('Limit predictions to 8 MB.');
 preds=parsePredictions(await f.text(),answers);compare();$('info').textContent='Loaded '+f.name;
 }catch(err){$('info').textContent='Import failed. '+err.message}finally{e.target.value=''}
};
$('reset').onclick=()=>{preds=null;compare();$('info').textContent='';show(0)};
$('local').onclick=()=>activate(local);
$('lot').onclick=async()=>{
 $('lot').disabled=true;
 $('info').textContent='Rebuilding the four sample orders from their saved seeds…';
 try{
  if(!lot){
   const data=await fetch('./evidence/production.json').then(r=>r.json());
   const rows=[];
   for(const {world,config} of data.orders){
    await new Promise(r=>setTimeout(r,10));
    rows.push(...generate(world,config).rows);
   }
   if(rows.length!==data.images||rows.reduce((sum,r)=>sum+r.tasks.length,0)!==data.questions)throw Error('Sample counts differ from the recorded release.');
   lot={rows,world:rows[0].world,recipe:{seed:'Delhi',orders:data.orders}};
  }
  activate(lot);
  $('info').textContent=answers.length.toLocaleString('en-US')+' questions ready. Use predictions for Visual-Orders.zip.';
 }catch(e){$('info').textContent=e.message;$('lot').disabled=false}
};
$('report').onclick=()=>{
 const results=assess(answers,preds);
 const report={order:$('source').textContent,method:preds?'imported predictions':'in-sample constant baseline',
  questions:answers.length,missing:preds?answers.length-preds.size:0,correct:results.reduce((n,g)=>n+g.correct,0),
  families:results.map(({wrong,...summary})=>({...summary,errors:wrong.map(t=>({id:t.id,expected:t.answer,prediction:preds?preds.get(t.id)??null:summary.guess}))}))};
 saveBlob('PRIVATE-Scores.json',JSON.stringify(report,null,2),'application/json');
};
$('template').onclick=()=>saveBlob('prediction-template.jsonl',questions.map(t=>JSON.stringify({id:t.id,prediction:''})).join('\n')+'\n','application/x-ndjson');
$('refine').onclick=async()=>{
 $('refine').disabled=true;$('more').hidden=true;$('targetresult').textContent='Searching for one-cell changes…';
 await new Promise(r=>setTimeout(r,20));
 try{
 const focus=weak.wrong[0], basis=focus?byId.get(focus.world):run.world;
 const recipe={mode:'targeted',family:weak.family,seed:String(run.recipe.seed)+'-focus',count:40};
 const t=performance.now(),raw=generate(basis,recipe);
 additional={...raw,world:basis,recipe,elapsedMs:performance.now()-t,motion:null};
 if(!raw.rows.length)throw Error('No valid one-cell changes found. Edit the layout in Studio or select another family.');
 const keys=audit(additional).answers, hits=keys.filter(k=>same(k.answer,weak.guess)).length;
 const fingerprint=w=>JSON.stringify([w.width,w.height,w.cell,w.start,w.goal,w.robot,w.pallet,w.walls.map(String).sort()]);
 const original=new Set(run.rows.map(r=>fingerprint(r.world)));
 const repeated=raw.rows.filter(r=>original.has(fingerprint(r.world))).length;
 $('targetresult').textContent=raw.rows.length+' / 40 worlds accepted. '+raw.rejected.length+' rejected attempts. '+repeated+(repeated===1?' plan recurs':' plans recur')+' from the previous order. This is a diagnostic set. The original constant guess “'+weak.guess+'” now scores '+hits+'/'+keys.length+'. '+(preds?'Rerun your model separately on this new package.':'');
 $('more').hidden=false;
 }catch(err){$('targetresult').textContent=err.message}
 finally{$('refine').disabled=false}
};
for(const [id,kind] of [['blind','public'],['answer','private']])$(id).onclick=()=>downloadPackage(kind,additional).catch(err=>$('targetresult').textContent=err.message);
$('switch').onclick=async()=>{
 local=additional;
 activate(local);
 const saved=await rememberRun(run);
 $('info').textContent='Targeted order active. Import its predictions now.'+(saved?'':' This order is only available in this tab.');
};
activate(local);
