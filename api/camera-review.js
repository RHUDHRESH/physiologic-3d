// Nine independent specialist calls. Inputs are aggregate counts only.
const roles=['height comparisons','wrist ordering','occlusion and guesses','physical revisions','lighting robustness','confidence ranking','invalid or missing replies','complete triplets','a follow-up test for the weakest observed capability']
const buckets=new Map()
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 const fail=(code,error)=>res.status(code).json({error})
 if(req.method!=='POST')return fail(405,'Use POST')
 const key=process.env.ANTHROPIC_API_KEY
 if(!key)return fail(503,'Review unavailable')
 const data=req.body
 const expected=['correct','total','height','wrist','hidden','width','revise','preserve','complete','abstain','guesses','invalid','missing','auc']
 if(!data||!expected.every(k=>Object.hasOwn(data,k))||Object.keys(data).length!==expected.length)return fail(400,'Review requires aggregate measures')
 const count=n=>Number.isInteger(n)&&n>=0&&n<=300
 for(const [k,x] of Object.entries(data)){
  if(k==='auc'?x!==null&&!(Number.isFinite(x)&&x>=0&&x<=1):
    ['height','wrist','hidden','width','revise','preserve','complete','abstain'].includes(k)?
    !Array.isArray(x)||x.length!==2||!x.every(count)||x[0]>x[1]:!count(x))return fail(400,'Invalid aggregate')
 }
 if(!data.total||data.correct>data.total)return fail(400,'Empty or invalid run')
 const ip=String(req.headers['x-vercel-forwarded-for']||req.headers['x-forwarded-for']||req.socket.remoteAddress).split(',')[0]
 const now=Date.now()
 for(const [ip,b] of buckets)if(now>b.until)buckets.delete(ip)
 if(!buckets.has(ip)&&buckets.size>=4096)return fail(429,'Review busy')
 const bucket=buckets.get(ip)||{until:now+600000,n:0}
 buckets.set(ip,bucket)
 if(++bucket.n>3)return fail(429,'Three panels per ten minutes. Try later.')
 const model='claude-haiku-5-5'
 const slices=[{height:data.height,width:data.width},{wrist:data.wrist},{abstain:data.abstain,guesses:data.guesses},{revise:data.revise},{preserve:data.preserve},{auc:data.auc},{invalid:data.invalid,missing:data.missing,total:data.total},{complete:data.complete},{height:data.height,width:data.width,wrist:data.wrist,abstain:data.abstain,revise:data.revise,preserve:data.preserve}]
 async function review(role,index){
  if(index===0&&data.width[1]&&!data.height[1])role='pillar width comparisons'
  const slice=slices[index]
  const finding=Object.entries(slice).map(([key,value])=>key+' '+(Array.isArray(value)?value[1]?value.join('/'):'unmeasured':value==null?'unavailable':Number(value.toFixed(3)))).join(' · ')
  try{
   const response=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',signal:AbortSignal.timeout(26000),headers:{'content-type':'application/json','anthropic-version':'2023-06-01','x-api-key':key},body:JSON.stringify({model,thinking:{type:'disabled'},max_tokens:512,system:'Suggest a follow-up to a small two-ball camera experiment about '+role+'. The exact measured score is already printed above your answer. Output only one short proposed action starting with a verb. Never repeat numbers or claim a finding. Use camera angle, marker colors, light intensity, height, pillar width, separation or full occlusion. If unmeasured propose a control test. At most 30 words.',messages:[{role:'user',content:finding}]})})
   const body=await response.json()
   const text=body.content?.find(c=>c.type==='text')?.text
   if(!response.ok)return {role,error:'Provider returned HTTP '+response.status}
   if(!text||body.stop_reason==='max_tokens')return {role,error:'Incomplete review'}
   return {role,model:body.model,finding,text}
  }catch{return {role,error:'Reviewer unavailable'}}
 }
 return res.status(200).json({reviews:await Promise.all(roles.map(review))})
}
