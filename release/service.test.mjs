import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {join,resolve,dirname} from 'node:path';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {serve} from './serve.mjs';
import {preset} from './engine.mjs';
test('local bulk service accepts only bounded same-origin orders, serves real preview and rejects changed ZIPs',async t=>{
 const tmp=resolve('tmp');mkdirSync(tmp,{recursive:true});
 const dir=mkdtempSync(join(tmp,'production-'));assert.equal(dirname(dir),tmp);
 const server=serve(0,false,dir);await once(server,'listening');
 t.after(()=>{server.closeAllConnections();server.close();rmSync(dir,{recursive:true,force:true,maxRetries:3})});
 const origin='http://127.0.0.1:'+server.address().port,url=origin+'/orders';
 const order={plans:28,seed:'clean-ui',workers:2};
 function post(data,source=origin){return fetch(url,{method:'POST',headers:{'X-Factory':'local',Origin:source,'Content-Type':'application/json'},body:JSON.stringify(data)})}
 assert.equal((await post(order,'https://example.org')).status,403);
 for(const bad of [{plans:1e7},{workers:0},{world:{}},{seed:'../test'}])assert.equal((await post({...order,...bad})).status,400);
 assert.equal((await fetch(url+'/nonsense')).status,404);
 for(const data of [order,{...order,world:preset('sorting')}]){
  const req=await post(data);assert.equal(req.status,202);
  const {id}=await req.json(),u=url+'/'+id;
  assert.equal((await post(data)).status,409);
  let state;
  for(let i=0;i<150;i++){
   state=await (await fetch(u)).json();
   if(!state.running)break;await sleep(80)
  }
  assert.equal(state.manifest?.status,'complete',JSON.stringify(state.error));
  assert.equal(state.manifest.verifiedQuestions,196);
  assert.equal(state.manifest.shards.length,data.world?1:4);
  const preview=await (await fetch(u+'/preview/000001.zip')).json();
  assert.ok(preview.image.startsWith('data:image/svg+xml;base64,')&&preview.question&&!preview.answer);
  for(const side of ['customer','private']){
   const res=await fetch(u+'/'+side+'/000001.zip');
   assert.equal(res.status,200);assert.equal((await res.arrayBuffer()).byteLength,state.manifest.shards[0][side].bytes);
  }
  assert.equal((await fetch(u+'/.state/000001.json')).status,404);
  writeFileSync(join(dir,id,'customer','000001.zip'),'bad archive');
  assert.equal((await fetch(u+'/customer/000001.zip')).status,409)
 }
})
