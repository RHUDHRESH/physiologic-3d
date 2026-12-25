// Public, read-only startup checks. Never submit a simulation or spend model credits.
import {pathToFileURL} from 'node:url';
const base='https://physiologic-3d.vercel.app/';
export async function checkDemo(request=globalThis.fetch,timeout=5000){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),timeout);
 const checks=[
  ['Factory','',async r=>(await r.text()).includes('PhysioLogic-3D Visual Task Factory')],
  ['Application','factory.js',async r=>(await r.text()).includes('/api/mujoco')],
  ['Physics','api/mujoco',async r=>{const h=await r.json();return h.status==='ok'&&h.backend==='google-cloud-run'}],
  ['Export','api/export?format=summary',async r=>{const e=await r.json();return e.factory==='PhysioLogic-3D'&&e.pack?.n_cases>0}]
 ];
 try{
  return await Promise.all(checks.map(async ([name,path,verify])=>{
   try{
    const r=await request(base+path,{signal:controller.signal,redirect:'error',cache:'no-store'});
    return {name,ok:r.status===200&&await verify(r)};
   }catch{return {name,ok:false}}
  }));
 }finally{clearTimeout(timer)}
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
 const results=await checkDemo();
 for(const r of results)console.log(r.name,r.ok?'OK':'unavailable');
 const live=results.every(r=>r.ok);
 console.log(live?'Use '+base:'Use the offline factory on this computer.');
 process.exit(live?0:1);
}
