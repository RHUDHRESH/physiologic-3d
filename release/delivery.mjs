import { zipStore } from './zip.mjs';
import { tasks, validate, families } from './engine.mjs';

const jsonl = rows => rows.map(x => JSON.stringify(x)).join('\n')+'\n';
const file = (name,data) => ({name,data});
const json = (name,data) => file(name,JSON.stringify(data,null,2)+'\n');
const idPattern = /^[a-f0-9]{16}$/;
const fmt = n => Number(n.toFixed(4));

/** Public visual. No route, verdict, difficulty, recipe, private labels or pair names. */
export function plan(w) {
  const {width:cols,height:rows,cell,pallet,robot,start:[sx,sy],goal:[gx,gy]} = w;
  const errors=validate(w);
  if (errors.length) throw Error(errors.join(' '));
  const s=Math.max(25,Math.min(68,Math.floor(880/Math.max(cols,rows))));
  const width=Math.max(670,cols*s+96), height=rows*s+174;
  const label=(x,y,t,f=14,c='#102934')=>`<text x="${x}" y="${y}" font-size="${f}" fill="${c}">${t}</text>`;
  const x0=(width-cols*s)/2, y0=83;
  const pieces=[`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Arial,sans-serif" text-anchor="middle"><rect width="100%" height="100%" fill="#fff"/>`,
    label(width/2,30,`${cols} × ${rows} cells     /     ${fmt(cell)} m per cell     /     Robot ${robot} × ${robot}     /     Pallet ${pallet.join(' × ')}`,17),
    `<g transform="translate(${x0} ${y0})"><rect width="${cols*s}" height="${rows*s}" fill="#f5f7f5"/>`];
  const line=(a,b,c,d)=>`M${a} ${b}L${c} ${d}`;
  let grid='';
  for(let x=0;x<=cols;x++){
    grid+=line(x*s,0,x*s,rows*s);
    if(x<cols)pieces.push(label((x+.5)*s,-13,x));
  }
  for(let y=0;y<=rows;y++){
    grid+=line(0,y*s,cols*s,y*s);
    if(y<rows)pieces.push(label(-20,(y+.5)*s+5,y));
  }
  pieces.push(`<path d="${grid}" stroke="#bac8c8" fill="none"/>`);
  for(const [x,y] of [...w.walls].sort((a,b)=>a[1]-b[1]||a[0]-b[0]))pieces.push(`<rect x="${x*s+1}" y="${y*s+1}" width="${s-2}" height="${s-2}" fill="#293e48"/>`);
  for(const [x,y,t,color] of [[sx,sy,'S','#087563'],[gx,gy,'G','#b45019']]){
    pieces.push(`<rect x="${x*s+2}" y="${y*s+2}" width="${s*robot-4}" height="${s*robot-4}" fill="${color}" fill-opacity=".09" stroke="${color}" stroke-width="2"/><circle cx="${(x+.5)*s}" cy="${(y+.5)*s}" r="${s*.36}" fill="${color}"/>`, label((x+.5)*s,(y+.5)*s+s*.13,t,Math.round(s*.4),'white'));
  }
  pieces.push('</g>',label(width/2,height-48,'S = start     /     G = goal     /     Dark cells = obstacles     /     All other cells = floor',16),
    label(width/2,height-21,'Coordinates (column, row) start at 0. Footprints extend right and down from the anchor.',14),'</svg>');
  return pieces.join('');
}

export function audit(run) {
  const ids=new Set(), scenes=new Set(), distribution={}, answers=[], questions=[];
  for(const {id,world,tasks:items} of run.rows){
    if(typeof id!=='string'||!idPattern.test(id)||scenes.has(id)) throw Error('Invalid or repeated world ID');
    scenes.add(id);
    if(validate(world).length) throw Error('Invalid world '+id);
    const gold=new Map(tasks(world).map(t=>[t.family,t]));
    for(const t of items){
      const expected=gold.get(t.family);
      if(typeof t.id!=='string'||!idPattern.test(t.id)||ids.has(t.id)) throw Error('Invalid or repeated question ID');
      ids.add(t.id);
      if(!expected?.verified||!t.verified||t.answer!==expected.answer||t.question!==expected.question) throw Error('Verification failed for '+t.id);
      const freq=distribution[t.family]??={};
      freq[t.answer]=(freq[t.answer]||0)+1;
      questions.push({id:t.id,image:'images/'+id+'.svg',question:t.question});
      answers.push({id:t.id,world:id,family:t.family,answer:t.answer,verified:true});
    }
  }
  if(!ids.size) throw Error('No verified tasks to export.');
  questions.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  return {questions,answers,distribution};
}
export function packageFiles(kind,run) {
  const {questions,answers,distribution}=audit(run);
  if(kind==='public')return [
    file('README.txt','PhysioLogic-3D / Visual evaluation\nRead questions.jsonl one record at a time. Resolve each SVG image relative to this folder. A square robot moves in cardinal steps without crossing a wall. S and G mark top-left anchor cells. Treat dimensions as cells unless specified. Return predictions.jsonl with one {"id":"…","prediction":"…"} per question. Do not use external metadata.\n'),
    file('questions.jsonl',jsonl(questions)), ...run.rows.map(r=>file('images/'+r.id+'.svg',plan(r.world))).sort((a,b)=>a.name<b.name?-1:1)];
  if(kind!=='private')throw Error('Unexpected package type');
  const files=[
    file('README.txt','PRIVATE / Keep separate from evaluation inputs. Join answers to questions on id. Reproduce using the matching release engine and generate(world,recipe) from recipe.json. The optional motion record describes the Studio scene only. It is never inferred for the rest of a batch.\n'),
    json('recipe.json',{version:1,world:run.world,recipe:run.recipe}),
    file('answers.jsonl',jsonl(answers)),
    file('worlds.jsonl',jsonl(run.rows.map(({tasks,...r})=>r))),
    json('verification.json',{verified:answers.length,acceptedWorlds:run.rows.length,rejected:run.rejected,distribution,elapsedMs:run.elapsedMs,motion:run.motion?'Separate studio replay':'No trajectory requested'}),
  ];
  if(run.motion) files.push(json('studio-motion.json',run.motion));
  return files;
}
export function saveBlob(name,data,type='application/octet-stream'){
  const url=URL.createObjectURL(new Blob([data],{type})), a=document.createElement('a');
  a.href=url; a.download=name; document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export async function downloadPackage(kind,run){
  saveBlob(kind==='public'?'Customer-Evaluation.zip':'PRIVATE-Audit.zip',zipStore(packageFiles(kind,run)),'application/zip');
}
function persist(write,run){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('physiologic-workstation-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('orders');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result,tx=db.transaction('orders',write?'readwrite':'readonly'),s=tx.objectStore('orders');
      const op=write?s.put(run,'latest'):s.get('latest');
      tx.oncomplete=()=>{db.close();resolve(op.result)};
      tx.onabort=()=>{db.close();reject(tx.error)};
    };
  });
}
export const rememberRun=run=>persist(true,run).then(()=>true).catch(()=>false);
export const latestRun=()=>persist(false).catch(()=>null);
