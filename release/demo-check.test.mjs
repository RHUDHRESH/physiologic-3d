import test from 'node:test';
import assert from 'node:assert/strict';
import {checkDemo} from './demo-check.mjs';
const valid=async url=>url.endsWith('mujoco')?Response.json({status:'ok',backend:'google-cloud-run'}):
 url.endsWith('summary')?Response.json({factory:'PhysioLogic-3D',pack:{n_cases:40}}):
 new Response(url.endsWith('.js')?'/api/mujoco':'<title>PhysioLogic-3D Visual Task Factory</title>');
test('Live demo requires all four public endpoints',async()=>{
 const results=await checkDemo(valid);
 assert.equal(results.length,4);assert.ok(results.every(x=>x.ok));
});
for(const [name,res] of [['login page',new Response('sign in')],['outage',new Response('down',{status:502})],['failed checks',Response.json({status:'error'})]]){
 test('Offline on '+name,async()=>{
  const statuses=await checkDemo(url=>url.endsWith('mujoco')?res:valid(url));
  assert.deepEqual(statuses.filter(x=>!x.ok).map(x=>x.name),['Physics']);
 });
}
test('Slow network falls back',async()=>{
 const results=await checkDemo((url,{signal})=>new Promise((_,reject)=>signal.addEventListener('abort',reject)),30);
 assert.ok(results.every(x=>!x.ok));
});
