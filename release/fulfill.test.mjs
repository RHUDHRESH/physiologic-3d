import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {preset,generate} from './engine.mjs';
import {audit,plan} from './delivery.mjs';
import {parsePredictions} from './scoring.mjs';
import {fulfillment} from './fulfill.mjs';

const recipe={seed:'PRIVATE-SEED',mode:'multi',count:6},world=preset('inspection');
const run={...generate(world,recipe),world,recipe,elapsedMs:7};
const spec={customer:'PRIVATE-CUSTOMER',format:'jsonl'};
const report={status:'PRIVATE-PASSED',gates:[{sample:true}]};
const {questions,answers}=audit(run);
const lines=buffer=>buffer.toString().trim().split('\n').map(JSON.parse);

function unzip(bytes){
  assert.ok(bytes instanceof Uint8Array);
  const b=Buffer.from(bytes),files=new Map();
  let p=0;
  while(b.readUInt32LE(p)===0x04034b50){
    assert.equal(b.readUInt16LE(p+8),0);
    const size=b.readUInt32LE(p+18),n=b.readUInt16LE(p+26),extra=b.readUInt16LE(p+28);
    const name=b.toString('utf8',p+30,p+30+n);
    p+=30+n+extra;
    assert.ok(!files.has(name));
    files.set(name,b.subarray(p,p+size));
    p+=size;
  }
  assert.equal(b.readUInt32LE(p),0x02014b50);
  assert.equal(b.readUInt32LE(b.length-22),0x06054b50);
  assert.equal(b.readUInt16LE(b.length-12),files.size);
  return files;
}

function verifyPixels(png,w){
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  const width=png.readUInt32BE(16),height=png.readUInt32BE(20);
  const size=(width-17)/w.width;
  assert.equal(size,(height-17)/w.height);
  const p=png.indexOf('IDAT');
  const pixels=inflateSync(png.subarray(p+4,p+4+png.readUInt32BE(p-4)));
  assert.equal(pixels.length,(width+1)*height);
  const at=(x,y)=>pixels[y*(width+1)+x+1];
  for(let y=0;y<w.height;y++)for(let x=0;x<w.width;x++){
    const inside=([a,b])=>x>=a&&x<a+w.robot&&y>=b&&y<b+w.robot;
    const key=String([x,y]),wall=w.walls.some(pos=>String(pos)===key);
    const expected=wall?2:String(w.start)===key?3:String(w.goal)===key?4:inside(w.start)?5:inside(w.goal)?6:0;
    assert.equal(at(8+size*x,8+size*y),1);
    assert.equal(at(9+size*x,9+size*y),expected);
  }
}

for(const format of ['jsonl','json','csv','hf','png'])test('Blind '+format+' round trip',()=>{
  const encode=()=>fulfillment(run,{...spec,format},report,'public');
  const bytes=encode(),files=unzip(bytes);
  assert.deepEqual(encode(),bytes);
  assert.doesNotMatch(Buffer.from(bytes).toString(),/PRIVATE-|pairId|"answer"|recipe\.json|verification\.json/);
  const hf=format==='hf',raster=hf||format==='png';
  const name=hf?'metadata.jsonl':format==='png'?'questions.jsonl':'questions.'+format;
  assert.ok(files.get('README.txt').toString().includes(name));
  assert.equal(files.size,(hf?questions.length:run.rows.length)+3);
  const data=files.get(name);
  let rows;
  if(format==='csv'){
    const [header,...records]=data.toString().trim().split('\r\n');
    assert.equal(header,'id,image,question');
    rows=records.map(line=>{
      const [,id,image,question]=line.match(/^"([^"]+)","([^"]+)","(.*)"$/);
      return {id,image,question:question.replaceAll('""','"')};
    });
  }else rows=format==='json'?JSON.parse(data):lines(data);
  const template=lines(files.get('predictions-template.jsonl'));
  assert.deepEqual(template,questions.map(({id})=>({id,prediction:''})));
  assert.equal(parsePredictions(template.map(t=>JSON.stringify({...t,prediction:'yes'})).join('\n'),answers).size,questions.length);
  assert.equal(rows.length,questions.length);
  for(const [i,{id,image,question}] of questions.entries()){
    const path=hf?'images/'+id+'.png':raster?image.replace('.svg','.png'):image;
    assert.deepEqual(rows[i],hf?{id,file_name:path,question}:{id,image:path,question});
    const w=run.rows.find(row=>image==='images/'+row.id+'.svg').world;
    if(raster)verifyPixels(files.get(path),w);
    else assert.equal(files.get(path).toString(),plan(w));
  }
});
test('Raster limits and mixed aspect ratios',()=>{
  for(const [width,height] of [[2,2],[2,40],[17,23],[40,40],[40,2]]){
    const w={...preset('blank'),width,height,start:[0,0],goal:[width-1,height-1]};
    const sample=generate(w);
    const files=unzip(fulfillment(sample,{format:'png'},report,'public'));
    verifyPixels(files.get('images/'+sample.rows[0].id+'.png'),w);
  }
});
test('Private order, acceptance report, verification and keys',()=>{
  const files=unzip(fulfillment(run,spec,report,'private'));
  assert.deepEqual(JSON.parse(files.get('order.json')),spec);
  assert.deepEqual(JSON.parse(files.get('acceptance.json')),report);
  assert.equal(JSON.parse(files.get('verification.json')).verified,questions.length);
  assert.deepEqual(lines(files.get('answers.jsonl')),answers);
  assert.deepEqual(JSON.parse(files.get('recipe.json')).recipe,recipe);
  assert.equal(lines(files.get('worlds.jsonl')).length,run.rows.length);
});
test('Refuse unknown formats, misdirected packages and invalid keys',()=>{
  assert.throws(()=>fulfillment(run,{format:'pdf'},report,'public'));
  assert.throws(()=>fulfillment(run,spec,report,'both'));
  const bad=structuredClone(run);
  bad.rows[0].tasks[0].answer='tampered';
  for(const kind of ['private','public'])assert.throws(()=>fulfillment(bad,spec,report,kind),/Verification failed/);
});
test('Portable build syntax',()=>{
  const src=readFileSync(new URL('fulfill.mjs',import.meta.url),'utf8')
    .replace(/^import (\{[^}]+\}) from '\.\/(\w+)\.mjs';?/gm,'const $1 = modules.$2;')
    .replace(/^export /gm,'');
  new Function('modules',src);
});
