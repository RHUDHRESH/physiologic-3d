import { generate, tasks, validate } from './engine.mjs';
import { audit, plan } from './delivery.mjs';
import { zipStore } from './zip.mjs';
export const predicates={
 route:['Route exists','Can the marked square robot reach G from S?',true],
 visibility:['Line of sight','Is the line between the centers of the start and goal footprints clear? Touching an obstacle blocks visibility.',true],
 placement:['Pallet fits','Can the stated pallet extend right and down from G without leaving the grid or covering obstacles?',true],
 distance:['Shortest path (m)','Shortest legal travel distance in metres',false],
 sizing:['Largest robot (cells)','Largest square robot side in whole cells that can travel between the two fixed anchors, or 0 if none',false],
 capacity:['Pallet capacity','Count of unobstructed whole pallet slots when tiling at the stated size from the upper left',false],
 groups:['Obstacle groups','Count of edge-connected obstacle groups',false]
};
export function conditionText(r){
 const def=predicates[r.family];
 return def[2]?def[1]+' Required answer '+r.op+'.':def[1]+' '+r.op+' '+r.value+'.';
}
export function validateRule(rules,minimum){
 if(!Array.isArray(rules)||rules.length<1||rules.length>12||!Number.isInteger(minimum)||minimum<1||minimum>rules.length)throw Error('Choose one to twelve conditions and a valid minimum.');
 const keys=new Set();
 for(const r of rules){
  if(!Object.hasOwn(predicates,r.family))throw Error('Unknown measurement.');
  const yes=predicates[r.family][2];
  if(yes?!['yes','no'].includes(r.op):!['>=','<=','='].includes(r.op)||!Number.isFinite(r.value)||r.value<0||r.value>1e6)throw Error('Check the comparison and threshold.');
  const key=JSON.stringify([r.family,r.op,yes?null:r.value]);
  if(keys.has(key))throw Error('A condition is repeated. Remove or change it.');
  keys.add(key)
 }
}
export function compose(rules,minimum){
 validateRule(rules,minimum);
 return 'Do at least '+minimum+' of these '+rules.length+' conditions hold? Answer yes or no. '+rules.map((r,i)=>(i+1)+') '+conditionText(r)).join(' ')+' Move in cardinal steps. S and G mark top-left anchors. Keep the entire footprint in bounds and off walls. An impossible route fails every distance comparison. Treat the pallet dimensions as width by height in cells. Ignore markers when counting free space.'
}
export function evaluateRule(measures,rules,minimum){
 const results=rules.map(r=>{
  const a=measures[r.family];
  if(predicates[r.family][2])return a===r.op;
  if(a==='impossible')return false;
  const x=Number(a);return r.op==='>='?x>=r.value:r.op==='<='?x<=r.value:x===r.value;
 });
 return {answer:results.filter(Boolean).length>=minimum?'yes':'no',results}
}
// Vary question IDs with the decision while keeping the same seeded worlds for paired comparisons.
function questionId(worldId,question){
 let h=14695981039346656037n;
 for(const c of worldId+question)h=BigInt.asUintN(64,(h^BigInt(c.codePointAt(0)))*1099511628211n);
 return h.toString(16).padStart(16,'0')
}
export function ruleOrder(spec){
 spec=structuredClone(spec);
 const {world,rules,minimum,seed,count,variation}=spec;
 if(validate(world).length)throw Error('Invalid grid.');
 const question=compose(rules,minimum);
 const recipe={mode:variation?'variation':'multi',family:'route',seed,count};
 const batch=generate(world,recipe);
 audit(batch);
 const rows=batch.rows.map(row=>{
  const measures=Object.fromEntries(row.tasks.map(t=>[t.family,t.answer]));
  const {answer,results}=evaluateRule(measures,rules,minimum);
  return {id:questionId(row.id,question),worldId:row.id,world:row.world,question,answer,measures,results}
 });
 return {spec,rows,rejected:batch.rejected}
}
export function checkRules(order){
 const {rules,minimum}=order.spec;
 const question=compose(rules,minimum),ids=new Set();
 if(!order.rows.length)throw Error('There are no examples to deliver.');
 for(const row of order.rows){
  if(ids.has(row.id)||ids.has(row.worldId)||row.id===row.worldId||![row.id,row.worldId].every(id=>/^[a-f0-9]{16}$/.test(id)))throw Error('Invalid ID.');
  ids.add(row.id);ids.add(row.worldId);
  if(question!==row.question)throw Error('Prompt mismatch.');
  if(row.id!==questionId(row.worldId,question)||row.results.length!==rules.length)throw Error('Invalid question or condition count.');
  const computed=tasks(row.world);
  if(!computed.every(t=>t.verified&&t.answer===row.measures[t.family]))throw Error('Measurement mismatch.');
  let missed=0;
  for(let i=0;i<rules.length;i++){
   const {family,op,value}=rules[i],a=computed.find(t=>t.family===family).answer;
   const failed=op==='yes'?a!=='yes':op==='no'?a!=='no':a==='impossible'||(op==='='?+a!==value:op==='>='?+a<value:+a>value);
   if(row.results[i]!==!failed)throw Error('Clause mismatch.');
   missed+=Number(failed)
  }
  if((missed>rules.length-minimum?'no':'yes')!==row.answer)throw Error('Reference answer rejected.')
 }
 return true
}
export function ruleFiles(order,kind){
 checkRules(order);
 const sorted=[...order.rows].sort((a,b)=>a.id.localeCompare(b.id));
 const lines=xs=>xs.map(x=>JSON.stringify(x)).join('\n')+'\n';
 const images=sorted.map(r=>({name:'images/'+r.worldId+'.svg',data:plan(r.world)}));
 if(kind==='public')return zipStore([{name:'questions.jsonl',data:lines(sorted.map(r=>({id:r.id,image:'images/'+r.worldId+'.svg',question:r.question})))},
 {name:'README.txt',data:'Render the SVG image for each item, ask the supplied question and return predictions.jsonl with id and prediction (yes or no).\n'},...images]);
 if(kind!=='private')throw Error('Unknown delivery type.');
 return zipStore([{name:'answers.jsonl',data:lines(sorted.map(r=>({id:r.id,world:r.worldId,family:'custom',answer:r.answer,verified:true})))},{name:'order.json',data:JSON.stringify(order.spec,null,2)},{name:'evidence.jsonl',data:lines(sorted)},{name:'rejections.json',data:JSON.stringify(order.rejected)}])
}
