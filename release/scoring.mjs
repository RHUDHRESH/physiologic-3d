export const labels={A:'Orange',B:'Teal',SAME_WITHIN_25_MM:'Within 25 mm',CANNOT_DETERMINE:'Insufficient evidence'};
export function rotated(order){
 const xs=Object.keys(labels);
 return xs.map((_,i)=>xs[(i+order)%xs.length]);
}
export function checkScene(scene,order,index,corrupt=false){
 const observed=scene.optical.map(d=>d>25?'A':d< -25?'B':'SAME_WITHIN_25_MM');
 const key=corrupt?(scene.truth==='B'?'A':'B'):scene.truth;
 const valid=observed.length===2&&observed.every(x=>x===key);
 return {key,valid,correct:valid&&rotated(order)[index]===key};
}
export function same(a,b){
 const norm=x=>String(x).trim().toLowerCase(), numeric=/^\d+(?:\.\d+)?$/;
 const x=norm(a),y=norm(b);
 return x===y||numeric.test(x)&&numeric.test(y)&&Number(x)===Number(y);
}
export function parsePredictions(text,keys){
 const out=new Map(),ids=new Set(keys.map(t=>t.id));
 for(const line of text.split(/\r?\n/)){
   if(!line.trim())continue;
   const row=JSON.parse(line);
   if(!ids.has(row?.id)||out.has(row.id)||!['number','string'].includes(typeof row.prediction)||!String(row.prediction).trim())throw Error('Every row needs a unique ID from this order and a prediction.');
   out.set(row.id,String(row.prediction));
 }
 if(!out.size)throw Error('No predictions found.');
 return out;
}
export function assess(keys,predictions){
 const groups=Object.groupBy(keys,t=>t.family);
 return Object.entries(groups).map(([family,items])=>{
  const hist=new Map();
  for(const t of items)hist.set(t.answer,(hist.get(t.answer)||0)+1);
  const [guess,majority]=[...hist].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0];
  const wrong=items.filter(t=>!same(t.answer,predictions?predictions.get(t.id):guess));
  return {family,guess,majority,correct:items.length-wrong.length,total:items.length,wrong};
 }).sort((a,b)=>a.correct/a.total-b.correct/b.total);
}
