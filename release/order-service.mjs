// Loopback-only job service. Never accepts a path, executable or arbitrary CLI option.
import {Worker} from 'node:worker_threads';
import {existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statfsSync, lstatSync} from 'node:fs';
import {join} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {validate} from './engine.mjs';
const idOK=/^(?:million|job-[0-9a-f]{16})$/;
const digest=b=>createHash('sha256').update(b).digest('hex');
// The bundled writer uses stored ZIP entries. Read a preview from the delivered bytes.
function preview(data){
 let q;
 for(let p=0;p+30<=data.length&&data.readUInt32LE(p)===0x04034b50;){
  if(data.readUInt16LE(p+8)!==0)break;
  const n=data.readUInt16LE(p+26),start=p+30+n+data.readUInt16LE(p+28);
  const end=start+data.readUInt32LE(p+18),name=data.toString('utf8',p+30,p+30+n);
  if(end>data.length)break;
  if(name==='questions.jsonl')q=JSON.parse(data.toString('utf8',start,end).split('\n',1)[0]);
  if(q?.image===name)return {id:q.id,question:q.question,image:'data:image/svg+xml;base64,'+data.toString('base64',start,end)};
  p=end;
 }
 throw Error('Missing preview');
}
export function orderService(root){
 let current;
 const failures=new Map();
 const folder=id=>join(root,id);
 const read=(id,file)=>{
  const p=join(folder(id),file);
  if(!existsSync(p)||lstatSync(folder(id)).isSymbolicLink()||lstatSync(p).isSymbolicLink())return null;
  return readFileSync(p);
 };
 const manifest=id=>{const data=read(id,'manifest.json');return data?JSON.parse(data):null};
 const running=id=>current?.id===id||!!read(id,'.bulk.lock')&&lockActive(id);
 function lockActive(id){
  const pid=Number(read(id,'.bulk.lock'));
  if(!Number.isInteger(pid)||pid<=0)return false;
  try{process.kill(pid,0);return true}catch(e){return e.code!=='ESRCH'}
 }
 function launch(id,args){
  const worker=new Worker(new URL('./bulk.mjs',import.meta.url),{argv:['--out',folder(id),...args],stdout:true,stderr:true});
  current={worker,id};failures.delete(id);
  worker.stdout.resume();worker.stderr.resume();
  worker.on('error',e=>failures.set(id,e.message.slice(0,220)));
  worker.on('exit',code=>{
   if(code&&!failures.has(id))failures.set(id,'Generation stopped. Review your order and resume from the last complete checkpoint.');
   if(current?.id===id)current=null;
  });
 }
 return async(req,res)=>{
  const reply=(status,data,headers={})=>{
   res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',...headers});
   res.end(Buffer.isBuffer(data)?data:JSON.stringify(data));
  };
  try{
   const parts=req.url.split('/').slice(2),id=parts[0];
   if(req.method==='POST'){
    if(req.headers.origin!=='http://'+req.headers.host||req.headers['content-type']!=='application/json'||req.headers['x-factory']!=='local')return reply(403,{error:'Use the local production console.'});
    let size=0;const body=[];
    for await(const chunk of req){if((size+=chunk.length)>50000)return reply(413,{error:'World too large.'});body.push(chunk)}
    let data;try{data=JSON.parse(Buffer.concat(body))}catch{return reply(400,{error:'Malformed order.'})}
    if(!data||typeof data!=='object')return reply(400,{error:'Order required.'});
    if(current)return reply(409,{error:'A local job is already running.'});
    if(idOK.test(id)&&parts.length===2&&parts[1]==='resume'){
     const m=manifest(id);
     if(!m||m.status==='complete'||running(id))return reply(409,{error:'No resumable checkpoint.'});
     launch(id,['--resume']);return reply(202,{id});
    }
    if(req.url!=='/orders')return reply(404,{error:'Unknown action.'});
    const {plans,seed,workers,world}=data;
    if(!Number.isInteger(plans)||plans<1||plans>144000||!Number.isInteger(workers)||workers<1||workers>4||
     typeof seed!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(seed))return reply(400,{error:'Check quantity, workers and seed.'});
    if(world!==undefined&&validate(world).length)return reply(400,{error:validate(world).join(' ')});
    mkdirSync(root,{recursive:true});
    const disk=statfsSync(root);
    if(disk.bavail*disk.bsize<plans*(12500+(world?.width||16)*(world?.height||12)*90)+512e6)return reply(409,{error:'Insufficient free disk for this order. Try a smaller run.'});
    const job='job-'+randomBytes(8).toString('hex'),args=['--plans',String(plans),'--seed',seed,'--workers',String(workers)];
    if(world){
     const spec=join(root,job+'.json');
     writeFileSync(spec,JSON.stringify(Object.fromEntries(['width','height','cell','robot','start','goal','pallet','walls'].map(k=>[k,world[k]]))),{flag:'wx'});
     args.push('--world',spec);
    }
    launch(job,args);return reply(202,{id:job});
   }
   if(req.method!=='GET')return reply(405,{error:'Unsupported method.'});
   if(req.url==='/orders'){
    const ids=existsSync(root)?readdirSync(root,{withFileTypes:true}).filter(d=>d.isDirectory()&&idOK.test(d.name)).map(d=>d.name):[];
    return reply(200,{ids,current:current?.id});
   }
   if(!idOK.test(id))return reply(404,{error:'Unknown job.'});
   const raw=read(id,'manifest.json'),m=raw?JSON.parse(raw):null;
   if(parts.length===1){
    if(!m&&!running(id)&&!failures.has(id))return reply(404,{error:'No local manifest.'});
    const check=read(id,'independent.json'),audit=check?JSON.parse(check):null;
    return reply(200,{id,manifest:m,running:running(id),error:failures.get(id)||m?.error,audit:audit?.manifestSha256===digest(raw||'')?audit:null});
   }
   if(!m||m.status!=='complete')return reply(409,{error:'Only complete orders can be downloaded.'});
   const attachment=name=>({'Content-Disposition':'attachment; filename="'+name+'"'});
   if(parts.length===2&&parts[1]==='manifest.json')return reply(200,raw,attachment(id+'-private-manifest.json'));
   const side=parts[1]==='preview'?'customer':parts[1],file=parts[2];
   if(parts.length!==3||!['customer','private'].includes(side)||!/^\d{6}\.zip$/.test(file))return reply(404,{error:'Unknown package.'});
   const item=m.shards.find(x=>x[side].path===side+'/'+file)?.[side];
   if(!item||lstatSync(join(folder(id),side)).isSymbolicLink())return reply(404,{error:'Unknown package.'});
   const data=read(id,item.path);
   if(!data||digest(data)!==item.sha256)return reply(409,{error:'Package changed. Delivery blocked.'});
   if(parts[1]==='preview')return reply(200,preview(data));
   return reply(200,data,{'Content-Type':'application/zip',...attachment(id+'-'+side+'-'+file)});
  }catch(e){if(!res.headersSent)reply(500,{error:'Unable to read or start this job. Check available disk and local files.'})}
 };
}
