// One optional review per click. Only aggregate measures enter the prompt.
const model='claude-haiku-5-5'
const buckets=new Map()
const tasks=['height','width','wrist','hidden']
const pairs=[...tasks,'revise','preserve','complete','abstain']
const counts=['correct','total','invalid','missing','guesses']
const labels={
  height:'Height comparisons',width:'Pillar width comparisons',wrist:'Wrist order',
  hidden:'Occlusion task',revise:'Revision after a change',preserve:'Accuracy after relighting',
  abstain:'Correct abstentions on hidden scenes'
}
function valid(d){
  const count=n=>Number.isInteger(n)&&n>=0&&n<=300
  if(!d||typeof d!=='object'||Array.isArray(d)||Object.keys(d).length!==pairs.length+counts.length+1||
     !counts.every(k=>count(d[k]))||!d.total||d.correct+d.invalid+d.missing>d.total||
     !(d.auc===null||Number.isFinite(d.auc)&&d.auc>=0&&d.auc<=1))return false
  for(const k of pairs){
    const x=d[k]
    if(!Array.isArray(x)||x.length!==2||!count(x[0])||!count(x[1])||x[0]>x[1]||x[1]>d.total)return false
  }
  return tasks.reduce((n,k)=>n+d[k][0],0)===d.correct &&
    tasks.reduce((n,k)=>n+d[k][1],0)===d.total &&
    d.guesses+d.abstain[0]<=d.abstain[1] && d.abstain[1]<=d.hidden[1] &&
    d.revise[1]===d.preserve[1] && d.revise[1]<=d.complete[1] &&
    d.complete[1]*3<=d.total && d.complete[0]<=Math.min(d.revise[0],d.preserve[0])
}
function permitted(req){
  const ip=String(req.headers?.['x-vercel-forwarded-for']||req.headers?.['x-forwarded-for']||req.socket?.remoteAddress||'unknown')
    .split(',')[0].trim().slice(0,64)
  const now=Date.now()
  for(const [k,b] of buckets)if(b.until<=now)buckets.delete(k)
  if(!buckets.has(ip)&&buckets.size>=4096)return false
  const b=buckets.get(ip)||{until:now+600000,n:0}
  buckets.set(ip,b)
  return ++b.n<=12
}
function evidence(d){
  const measured=Object.keys(labels).filter(k=>d[k][1])
    .sort((a,b)=>d[a][0]/d[a][1]-d[b][0]/d[b][1])
  const finding=k=>measured.filter(other=>d[k][0]*d[other][1]===d[other][0]*d[k][1])
    .map(other=>labels[other]+' · '+d[other].join('/')+' correct.').join(' ')
  const strength=d.correct?finding(measured.at(-1)):'No correct answers in '+d.total+' scenes.'
  const weakness=d.missing||d.invalid?d.missing+' missing and '+d.invalid+' invalid replies in '+d.total+' scenes.':
    d.correct===d.total?'No errors in '+d.total+' scenes.':finding(measured[0])
  const next=d.complete[0]+'/'+d.complete[1]+' full triplets correct. Hypothesis to test ·'
  return {strength,weakness,next}
}
const system=`Write brief feedback on a camera reasoning benchmark. Return only JSON with exactly three strings named strength, weakness and next.
Each field follows the supplied measured evidence. Write one plain sentence each for strength and weakness. Use no digits, statistics or markdown. Do not repeat the counts. Base all findings solely on measured scores in this run. Do not infer causes, intentions, failure mechanisms or general ability. When several scores are listed together they are tied. Never rank one tied score above another.
Interpret the given strength and weakness cautiously. If there were no successes, say no strength was demonstrated. For perfect results describe the limit of the evidence, never invent a failure. If incomplete, prioritize missing or invalid replies.
Revision and relighting include only sets with a correct original. A full triplet requires original, physical change and relighting all correct. A denominator of zero means unmeasured.
For next write a concrete proposed fix as a hypothesis based on the measured weakness. Then describe a controlled retest comparing the original and changed condition, naming the variable held fixed and the score to compare. Use only relevant controls such as view angle, lighting, visibility or pillar dimensions. For perfect scores propose a stress test instead. Never guarantee improvement. Keep the whole response under one hundred words.`

module.exports=async function handler(req,res){
  res.setHeader('Cache-Control','no-store')
  const fail=(code,error)=>res.status(code).json({error})
  if(req.method!=='POST')return fail(405,'Use POST.')
  let data=req.body
  try{if(typeof data==='string')data=JSON.parse(data)}catch{return fail(400,'Invalid JSON.')}
  if(!valid(data))return fail(400,'Expected valid aggregate camera scores.')
  const key=process.env.ANTHROPIC_API_KEY?.trim()
  if(!key)return fail(503,'Haiku feedback is unavailable.')
  if(!permitted(req))return fail(429,'Feedback limit reached. Try again in ten minutes.')
  const facts=evidence(data)
  try{
    const response=await fetch('https://api.anthropic.com/v1/messages',{
      method:'POST',signal:AbortSignal.timeout(20000),
      headers:{'x-api-key':key,'anthropic-version':'2023-06-01','content-type':'application/json'},
      body:JSON.stringify({model,thinking:{type:'disabled'},max_tokens:480,system,
        messages:[{role:'user',content:JSON.stringify({facts,scores:data})}]})
    })
    if(!response.ok)return fail(502,'Haiku is temporarily unavailable.')
    const result=await response.json()
    if(result.stop_reason==='max_tokens'||result.content?.length!==1||result.content[0].type!=='text')throw Error()
    const text=JSON.parse(result.content[0].text)
    if(Object.keys(text).length!==3)throw Error()
    const reply={model}
    for(const k of Object.keys(facts)){
      const s=text[k]
      if(typeof s!=='string'||!s.trim()||s.length>400||/\d/.test(s)||s.includes(key)||
          /\b(?:guarantee\w*|will (?:improve|increase|fix|reduce|eliminate|ensure))\b/i.test(s))throw Error()
      reply[k]=facts[k]+' '+s.trim()
    }
    return res.status(200).json(reply)
  }catch{return fail(502,'Could not read complete Haiku feedback. Please retry.')}
}
