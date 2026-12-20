import fs from 'node:fs'
import {evaluate} from './camera-core.mjs'
const dir=new URL('../site/study-v2/',import.meta.url)
const read=f=>fs.readFileSync(new URL(f,dir),'utf8')
const scenes=JSON.parse(read('references.json')).sort((a,b)=>a.id.localeCompare(b.id))
const file=new URL('responses.jsonl',dir)
const done=new Set((fs.existsSync(file)?read('responses.jsonl'):'').trim().split('\n').filter(Boolean).map(s=>{const r=JSON.parse(s);return r.model+r.id}))
const models=['claude-haiku-5-5','gemini-3-flash-preview','claude-sonnet-4-6']
const jobs=scenes.flatMap(s=>models.map(model=>({s,model}))).filter(({s,model})=>!done.has(model+s.id))
const errors=[]
async function run(){
 while(jobs.length){
  const {s,model}=jobs.shift()
  try{
   const camera='data:image/png;base64,'+fs.readFileSync(new URL('public/'+s.id+'.png',dir)).toString('base64')
   const r=await evaluate({...s,camera},model,'https://physiologic-3d.vercel.app')
   fs.appendFileSync(file,JSON.stringify(r)+'\n')
   console.log(jobs.length,r.served,r.latency_ms)
  }catch(e){console.error(model,s.id,e.message);errors.push(e.message);if(errors.length>=4)break}
 }
}
await Promise.all([run(),run(),run()])
if(errors.length)process.exitCode=1
