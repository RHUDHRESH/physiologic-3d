const $=id=>document.getElementById(id);
const {preset,validate}=modules.engine;
const {plan,saveBlob}=modules.delivery;
const {predicates,checkRules,ruleOrder,ruleFiles}=modules.rules;
let imported,order,index=0,iso=false;
const clauses=[{family:'distance',op:'<=',value:8},{family:'visibility',op:'yes'}];
const option=(text,value)=>new Option(text,value);
function stale(){
 $('counts').textContent='Settings changed. Generate again to update this preview.';
 document.querySelectorAll('#exports button').forEach(b=>b.disabled=true);
}
function controls(k){
 $('clauses').replaceChildren();
 clauses.forEach((r,i)=>{
  const item=document.createElement('div');
  const field=document.createElement('select'),op=document.createElement('select');
  field.setAttribute('aria-label','Measurement '+(i+1));op.setAttribute('aria-label','Comparison '+(i+1));
  for(const [key,[name]] of Object.entries(predicates))field.add(option(name,key));
  field.value=r.family;
  field.onchange=()=>{
   clauses[i]=predicates[field.value][2]?{family:field.value,op:'yes'}:{family:field.value,op:'>=',value:1};
   controls(+$('minimum').value);stale();
  };
  item.append(field,op);
  if(predicates[r.family][2]){
   op.add(option('Yes','yes'));op.add(option('No','no'));op.className='boolean';
  }else{
   for(const sign of ['>=','<=','='])op.add(option(sign,sign));
   const n=document.createElement('input');
   Object.assign(n,{type:'number',step:'any',min:0,max:1000000,required:true,value:r.value});
   n.setAttribute('aria-label','Threshold '+(i+1));n.oninput=()=>r.value=n.valueAsNumber;
   item.append(n);
  }
  op.value=r.op;op.onchange=()=>r.op=op.value;
  const remove=document.createElement('button');
  remove.type='button';remove.textContent='×';remove.setAttribute('aria-label','Remove condition '+(i+1));
  remove.disabled=clauses.length===1;
  remove.onclick=()=>{clauses.splice(i,1);controls(Math.min(clauses.length,+$('minimum').value));stale()};
  item.append(remove);$('clauses').append(item);
 });
 $('minimum').replaceChildren();
 for(let i=1;i<=clauses.length;i++)$('minimum').add(option((i===clauses.length?'All ':'At least ')+i+' of '+clauses.length,i));
 $('minimum').value=String(k);
 $('add').disabled=clauses.length===12;
}
$('spec').oninput=stale;
$('add').onclick=()=>{
 const k=+$('minimum').value;
 const family=Object.keys(predicates).find(f=>!clauses.some(c=>c.family===f))||'distance';
 clauses.push(predicates[family][2]?{family,op:'yes'}:{family,op:'>=',value:clauses.length});
 controls(k===clauses.length-1?k+1:k);stale();
};
$('source').onchange=async()=>{
 const file=$('source').files[0];if(!file)return;
 try{
  if(file.size>1000000)throw Error('Choose a grid under 1 MB.');
  const {width,height,walls,start,goal,cell,robot,pallet}=JSON.parse(await file.text());
  const world={width,height,walls,start,goal,cell,robot,pallet};
  const errors=validate(world);if(errors.length)throw Error(errors.join(' '));
  imported=world;$('layout').lastElementChild.disabled=false;$('layout').value='custom';
  $('fileStatus').textContent=file.name;stale();
 }catch(e){$('fileStatus').textContent='Import failed. '+e.message}
 $('source').value='';
};
function show(){
 const r=order.rows[index];
 $('pos').textContent=(index+1)+' / '+order.rows.length;
 $('prev').disabled=index===0;$('next').disabled=index===order.rows.length-1;
 $('grid').innerHTML=iso?modules.scene.scene(r.world):plan(r.world);
 $('view').textContent=iso?'Show evaluation plan':'Show 3D preview';
 $('prompt').textContent=r.question;
 $('verdict').textContent=r.answer;$('verdict').style.color=r.answer==='yes'?'#087563':'#a24917';
 $('values').replaceChildren();
 order.spec.rules.forEach(({family,op,value},i)=>{
  const row=document.createElement('div'),caption=document.createElement('small'),line=document.createElement('b');
  caption.textContent=predicates[family][0]+' '+op+' '+(value??'');
  line.textContent=r.measures[family]+'  /  '+(r.results[i]?'Pass':'Fail');
  line.style.color=r.results[i]?'#087563':'#a24917';
  row.append(caption,document.createElement('br'),line);$('values').append(row);
 });
}
$('prev').onclick=()=>{index--;show()};$('next').onclick=()=>{index++;show()};$('view').onclick=()=>{iso=!iso;show()};
function generate(){
 const t=performance.now();
 $('error').textContent='';stale();
 try{
  const world=$('layout').value==='custom'?imported:preset($('layout').value);
  const draft=ruleOrder({world,rules:structuredClone(clauses),minimum:+$('minimum').value,seed:$('key').value,count:+$('qty').value,variation:$('variation').value==='all'});
  checkRules(draft);order=draft;index=0;
  const n=order.rows.length,yes=order.rows.filter(r=>r.answer==='yes').length;
  $('counts').textContent=n+' / '+order.spec.count+' verified   ·   '+order.rejected.length+' rejected attempts   ·   '+Math.round(performance.now()-t)+' ms';
  $('mixLabel').textContent=yes+' yes  /  '+(n-yes)+' no';
  $('mix').firstElementChild.style.width=(yes/n*100)+'%';
  const baseline=Math.max(yes,n-yes)/n;
  $('warn').textContent='Majority baseline '+(100*baseline).toFixed(1)+'%.'+(baseline>.8?' Skewed labels. Try another threshold or layout.':'');
  show();document.querySelectorAll('#exports button').forEach(b=>b.disabled=false);
 }catch(e){$('error').textContent=e.message}
}
$('spec').onsubmit=e=>{e.preventDefault();generate()};
for(const kind of ['public','private'])$(kind).onclick=()=>saveBlob(kind+'-conditions.zip',ruleFiles(order,kind),'application/zip');
$('annotation').onclick=()=>{
 checkRules(order);
 const rows=order.rows.map(r=>JSON.stringify({id:r.id,world:r.world,question:r.question,answer:r.answer,...r.measures,passed:r.results.filter(Boolean).length}));
 saveBlob('PRIVATE-conditions.jsonl',rows.join('\n')+'\n','application/x-ndjson');
};
controls(2);generate();
