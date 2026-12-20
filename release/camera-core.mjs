export const models={'claude-haiku-5-5':'Claude Haiku 5.5','gemini-3-flash-preview':'Gemini 3 Flash','claude-sonnet-4-6':'Claude Sonnet 4.6','claude-sonnet-5-5':'Claude Sonnet 5.5','claude-haiku-4-5-20251001':'Claude Haiku 4.5','gemini-3.1-pro-preview':'Gemini 3.1 Pro','claude-opus-4-6':'Claude Opus 4.6','gpt-6.3-astra':'GPT-6.3 Astra (direct)'}
export function capture(engine,item,group,id=crypto.randomUUID()){
 const {question,answer,choices,task,variant,tier,settings,route,proof,marginMm,room,wrist}=item
 if(!item.verified)throw Error('Render verification failed')
 const out=document.createElement('canvas'),tile=document.createElement('canvas')
 const views=Object.keys(proof).filter(k=>['room','wrist','extra'].includes(k))
 out.width=512*views.length;out.height=414;tile.width=512;tile.height=384
 const ctx=out.getContext('2d')
 ctx.fillStyle='#132a34';ctx.fillRect(0,0,out.width,414)
 ctx.font='bold 15px sans-serif';ctx.fillStyle='white'
 for(const [i,v] of views.entries()){
  engine.drawScene(tile,item,v,'rgb')
  ctx.drawImage(tile,512*i,30)
  ctx.fillText(v.toUpperCase()+' CAMERA',512*i+14,20)
 }
 return {id,group,task,variant,tier,settings,room,wrist,extra:item.extra,route,question,choices,answer,marginMm,proof,camera:out.toDataURL()}
}
export async function study(engine){
 const scenes=[]
 for(const task of ['height','wrist','hidden'])for(const tier of [2,5]){
  const s=engine.sceneDefaults(task,tier)
  Object.assign(s,{seed:20261220,ranges:{},colorA:tier===2?'orange':'blue',colorB:tier===2?'teal':'yellow'})
  if(tier===5)Object.assign(s,{heightA:110,heightB:139,depth:task==='wrist'?0:95,relight:30,cover:'A'})
  if(task==='wrist'&&tier===5)Object.assign(s,{heightB:110,azimuth:87})
  if(task==='hidden')Object.assign(s,{colorA:'red',colorB:'green',spacing:370})
  const group=scenes.length/3+1
  for(const item of await engine.sceneSet(s))scenes.push(capture(engine,item,group))
 }
 return scenes
}
const pairChoices=['A','B','SAME_WITHIN_25_MM','CANNOT_DETERMINE']
const tripleChoices=['A','B','C','SAME_WITHIN_25_MM','CANNOT_DETERMINE']
export function parseReply(raw,shift=0,direct=false,choices=pairChoices){
 try{
  const p=JSON.parse(String(raw).trim().replace(/^\x60{3}(?:json)?\s*\n([\s\S]*?)\n\x60{3}$/i,'$1'))
  const answers=choices.length===5?tripleChoices:pairChoices
  if(!Array.isArray(choices)||choices.length!==answers.length||answers.some((v,i)=>choices[i]!==v))throw Error()
  const confidence=p.confidence_0_to_100
  if(!Number.isFinite(confidence)||confidence<0||confidence>100)throw Error()
  const a=p.final_answer
  if(!direct && (Object.keys(p).length!==3||!Object.hasOwn(p,'ego_quadrant_or_contact_check')||!Number.isInteger(shift)||shift<0||shift>=answers.length))throw Error()
  let reply=a
  if(!direct && a!=='CANNOT_DETERMINE'){
   const index=typeof a==='string'&&a.length===1?'ABCDE'.indexOf(a):-1
   if(index<0||index>=answers.length)throw Error()
   reply=answers[(index+shift)%answers.length]
  }
  if(!answers.includes(reply))throw Error()
  return {reply,confidence,raw}
 }catch{return {reply:null,confidence:null,raw,invalid:true}}
}
export function replay(scenes,rows){
 const runs=new Map(),choicesById=new Map(scenes.map(s=>[s.id,s.choices]))
 for(const row of rows){
  const {model,id,raw,shift,latency_ms,direct}=row
  if(!choicesById.has(id)||!Object.hasOwn(models,model))throw Error('Unexpected scene or model')
  if(!runs.has(model))runs.set(model,{id:model,label:models[model],answers:{}})
  const answers=runs.get(model).answers
  if(Object.hasOwn(answers,id))throw Error('Duplicate answer')
  answers[id]={...parseReply(raw,shift,direct,choicesById.get(id)),latency_ms}
 }
 return [...runs.values()]
}
export async function evaluate(s,model,base='',shift=0){
 const res=await fetch(base+'/api/eval-claude',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(65000),body:JSON.stringify({model,shift,condition:'visual',mode:'single',live_task:{case_id:s.id,question:s.question,choices:s.choices,answer:s.answer,image_data_url:s.camera,variant:s.variant,route:s.route}})})
 const body=await res.json(),r=body.results?.[0]
 if(!res.ok||!r||r.case_id!==s.id||r.shift!==shift||typeof r.raw_response!=='string')throw Error(body.error||body.errors?.[0]?.error||'No provider response ('+res.status+')')
 return {model,id:s.id,served:r.model,shift:r.shift,raw:r.raw_response,latency_ms:r.latency_ms,at:new Date().toISOString()}
}
