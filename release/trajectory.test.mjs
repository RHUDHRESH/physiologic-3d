import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {trajectoryBatch,trajectoryZip} from './trajectory.mjs';
import {preset} from './engine.mjs';
import {parsePredictions,assess} from './scoring.mjs';

function unzip(data){
  const b=Buffer.from(data),result=new Map();
  let pos=0;
  while(b.readUInt32LE(pos)===0x04034b50){
    const n=b.readUInt16LE(pos+26),size=b.readUInt32LE(pos+18);
    const name=b.toString('utf8',pos+30,pos+30+n);
    assert.equal(b.readUInt16LE(pos+8),0);
    assert.ok(!result.has(name));
    pos+=30+n+b.readUInt16LE(pos+28);
    result.set(name,b.toString('utf8',pos,pos+size));
    pos+=size;
  }
  assert.equal(b.readUInt32LE(pos),0x02014b50);
  assert.equal(b.readUInt16LE(b.length-12),result.size);
  return result;
}
const rows=(files,name)=>files.get(name+'.jsonl').trim().split('\n').map(JSON.parse);
const options={family:'warehouse',seed:'keep-this-private',count:4,speeds:[2,4,8],variation:true};
const events=[];
const batch=await trajectoryBatch(options,({done,total})=>events.push([done,total]));

test('Matched speed and controller matrix, measured checks and progress',()=>{
  const {layouts,episodes,summary}=batch;
  assert.equal(summary.episodes,36);
  assert.equal(summary.verified,36);
  assert.equal(events.length,36);
  assert.deepEqual(events.at(-1),[36,36]);
  assert.equal(new Set(episodes.map(e=>e.id)).size,36);
  assert.equal(summary.samples,episodes.reduce((s,e)=>s+e.trace.length,0));
  assert.equal(summary.success+summary.collision+summary.timeout,36);
  for(const row of layouts){
    const subset=episodes.filter(e=>e.layout===row.id);
    assert.equal(subset.length,9);
    for(const speed of options.speeds){
      const matched=subset.filter(e=>e.speed===speed);
      assert.deepEqual(matched.map(e=>e.policy),['direct','planned','turn-aware']);
      assert.deepEqual(matched[1].route,matched[2].route);
      for(const e of matched){
        assert.match(e.engine,/^MuJoCo /);
        assert.equal(e.status,e.replay.status);
        assert.ok(e.physics.maxForceN<=40.000001&&e.physics.maxResidualN<1e-6);
        assert.equal(e.split,row.split);
      }
    }
  }
});

test('Held-out questions are blind, scoreable and separated by layout',()=>{
  const blind=unzip(trajectoryZip(batch,'public'));
  const keys=unzip(trajectoryZip(batch,'private'));
  const train=unzip(trajectoryZip(batch,'training'));
  const answers=rows(keys,'answers'),questions=rows(blind,'questions'),samples=rows(train,'episodes');
  assert.equal(samples.length,27);
  assert.equal(questions.length,9);
  assert.doesNotMatch([...blind.values()].join(''),/keep-this-private|"status"|"answer"|"trace"|"replay"|contactCount|peakSpeed/);
  assert.deepEqual(questions.map(q=>q.id),answers.map(a=>a.id).sort());
  assert.equal(rows(keys,'rollouts').length,9);
  assert.ok(questions.every(q=>blind.has(q.image)&&!train.has(q.image)));
  assert.ok(samples.every(e=>train.has(e.image)&&!blind.has(e.image)));
  const template=rows(blind,'predictions-template');
  assert.ok(template.every(t=>t.prediction===''));
  const preds=answers.map(a=>JSON.stringify({id:a.id,prediction:a.answer})).join('\n');
  assert.ok(assess(answers,parsePredictions(preds,answers)).every(g=>g.correct===g.total));
  for(const e of samples){
    const data=train.get(e.csv).trim().split('\n');
    const layout=batch.layouts.find(l=>l.id===e.layout).world;
    assert.equal(data.length,e.samples+1);
    const frames=data.slice(1).map(s=>s.split(',').map(Number));
    assert.deepEqual(frames[0].slice(0,6),[0,0,...layout.start,0,0]);
    assert.equal(frames.at(-1)[10],1);
    assert.ok(data.at(-1).endsWith(',,,,,1'));
    for(let i=0;i<frames.length-1;i++){
      const [idx,t,x,y,vx,vy,fx,fy]=frames[i];
      const [,,u,v,a,b]=frames[i+1];
      assert.equal(idx,i);
      assert.equal(t,i/100);
      assert.ok(Math.hypot(a-vx-.001*fx,b-vy-.001*fy)<1e-8);
      assert.ok(Math.hypot(u-x-.01*a/layout.cell,v-y-.01*b/layout.cell)<1e-8);
    }
  }
});

test('Recipe regeneration, custom world, singleton and rejection of changes',async()=>{
  const run=await trajectoryBatch({world:preset('warehouse'),seed:123,count:1,speeds:[3]});
  assert.deepEqual(run,await trajectoryBatch(run.spec));
  assert.throws(()=>trajectoryZip(run,'training'),/No training/);
  for(const mutate of [
    x=>x.layouts[0].split='training',
    x=>x.episodes[0].trace[1][0]+=.01,
    x=>x.episodes[0].contactCount=-1,
    x=>x.episodes.pop(),
    x=>x.summary.success++
  ]){
    const bad=structuredClone(run);mutate(bad);
    assert.throws(()=>trajectoryZip(bad,'public'));
  }
  for(const invalid of [{speeds:[]},{speeds:[1,1]},{speeds:[13]},{count:101},{holdout:0},{variation:'yes'}]){
    await assert.rejects(trajectoryBatch(invalid));
  }
  assert.throws(()=>trajectoryZip(run,'other'));
});

test('Standalone module graph can inline the trajectory code',()=>{
  const code=readFileSync(new URL('trajectory.mjs',import.meta.url),'utf8')
   .replace(/^import (\{[^}]+\}) from '\.\/(\w+)\.mjs';?/gm,'const $1 = modules.$2;')
   .replace(/^export /gm,'');
  new Function('modules',code);
});
