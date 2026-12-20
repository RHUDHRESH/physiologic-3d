import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {zipStore} from './zip.mjs';
import {parsePredictions,assess} from './scoring.mjs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8').replaceAll('\r','');
const html=read('Lab.html');
const script=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0].trim();
assert.equal(script('zip'),read('zip.mjs').trim().replace('export function','function'));
const {generate,files,validate,visible}=Function(script('lab')+'\nreturn {generate,files,validate,visible}')();
let checked=0;
for(const family of ['height','support','adjacent','mixed']){
 for(const density of [3,4,5,6,7]){
  const run=generate({family,density,count:250,seed:density===7?4294967295:0});
  const ids=new Set(),scenes=new Set();
  for(const {task,scenes:pair} of run.pairs){
   if(family!=='mixed')assert.equal(task.family,family);
   assert.deepEqual(pair.map(s=>s.answer).sort(),['no','yes']);
   for(const {id,world,answer} of pair){
    assert.equal(world.length,density);
    assert.equal(validate(world,task),answer);
    assert.ok(world.every(t=>visible(world,t,1)||visible(world,t,-1)));
    ids.add(id);scenes.add(JSON.stringify(world));checked++;
   }
  }
  assert.equal(ids.size,500);
  assert.equal(scenes.size,500);
 }
}
const recipe={family:'mixed',density:5,count:24,seed:421};
for(const change of [{count:251},{seed:-1},{density:8},{family:'oops'}]){
 assert.throws(()=>generate({...recipe,...change}));
}
const run=generate(recipe);
const blind=files(run,'public'),audit=files(run,'private');
for(const [kind,parts] of [['public',blind],['private',audit]]){
 assert.deepEqual(zipStore(files(generate(recipe),kind)),zipStore(parts));
}
assert.equal(blind.length,50);
assert.doesNotMatch(JSON.stringify(blind),/"(?:world|answer|task|family|seed|pair|change)"\s*:|<(?:script|metadata|desc)\b|(?:answers|edits|worlds)\.jsonl/);
const rows=(parts,name)=>parts.find(f=>f.name===name+'.jsonl').data.trim().split('\n').map(JSON.parse);
const questions=rows(blind,'questions'),keys=rows(audit,'answers');
for(const {image,id} of questions){
 assert.ok(keys.some(k=>k.id===id));
 const svg=blind.find(f=>f.name===image).data;
 assert.equal((svg.match(/VIEW /g)||[]).length,2);
 assert.equal((svg.match(/<\/text>/g)||[]).length,12);
}
const predictions=parsePredictions(keys.map(k=>JSON.stringify({id:k.id,prediction:k.answer})).join('\n'),keys);
assert.ok(assess(keys,predictions).every(group=>group.correct===group.total));
for(const corrupt of [
 p=>p.scenes[0].answer=p.scenes[1].answer,
 p=>p.scenes[1].world[0].pieces[0].color=(p.scenes[1].world[0].pieces[0].color+1)%6,
 p=>p.scenes[0].world[0].cell=p.scenes[0].world[1].cell,
 p=>p.scenes[1].id=p.scenes[0].id
]){
 const bad=structuredClone(run);
 corrupt(bad.pairs[0]);assert.throws(()=>files(bad,'public'));assert.throws(()=>files(bad,'private'));
}
// Lightweight DOM stand-in. Real layout checks are separate in lab.browser.mjs.
const nodes={};
for(const [,id] of html.matchAll(/id="([^"]+)"/g)){
 nodes[id]={setAttribute(k,v){this[k]=v},classList:{toggle(){}}};
}
nodes.count.valueAsNumber=24;nodes.seed.valueAsNumber=421;nodes.density.value='5';nodes.family.value='mixed';
const document={getElementById:id=>nodes[id]};
Function('document',script('lab')+'\n'+script('ui'))(document);
assert.match(nodes.stage.innerHTML,/VIEW 1/);
nodes.rear.onclick();assert.match(nodes.stage.innerHTML,/VIEW 2/);
nodes.both.onclick();nodes.edit.onclick();nodes.explain.onclick();
assert.equal(nodes.proof.hidden,false);
nodes.next.onclick();assert.equal(nodes.proof.hidden,true);
nodes.yes.onclick();assert.ok(nodes.feedback.textContent);
nodes.previous.onclick();
nodes.setup.oninput();assert.equal(nodes.blind.disabled,true);
nodes.count.valueAsNumber=1;
nodes.setup.onsubmit({preventDefault(){}});
assert.equal(nodes.blind.disabled,false);assert.equal(nodes.previous.disabled,true);
console.log(checked,'tabletop scenes checked. Export, tamper, repeatability, scoring and control checks passed.');
