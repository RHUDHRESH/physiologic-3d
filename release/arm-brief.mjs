// Local grammar for arm orders. Return only settings that were explicitly
// recognized. Keep conflicts and unhandled constraints visible before applying.
const axes = {
  x: ['Part X', -2000, 2000], y: ['Part Y', -2000, 2000], z: ['Part depth', -2000, 2000],
  partWidth: ['Part width', 1, 300], yaw: ['Tool angle', -180, 180],
  postX: ['Post X', -2000, 2000], postY: ['Post Y', -2000, 2000]
}
const familyNames = {
  pick:'Complete pick', grip:'Gripper fit', reach:'Reach', collision:'Contact with the post',
  limits:'Joint limits', mixed:'All five questions'
}
const modeNames = {
  any:'Any outcome', balanced:'Half pass, half fail', pass:'Passing cases', fail:'Failing cases',
  post:'Hits the post', reach:'Beyond reach', grip:'Part too wide', limits:'Joint limit exceeded',
  close:'Near the post contact threshold'
}
const number = String.raw`[+-]?(?:\d+(?:\.\d+)?|\.\d+)`
const unit = String.raw`(?:millimet(?:er|re)s?|centimet(?:er|re)s?|met(?:er|re)s?|mm|cm|m|deg(?:ree)?s?|radians?|rad|inches|inch|ft|kg|lbs?)\b|°|"`
const amount = '('+number+')\\s*('+unit+')?'
const span = amount+'(?:\\s*(?:-|to\\b|through\\b|and(?=\\s*[+-]?\\d)|\\.\\.)\\s*'+amount+')?'
const dimension = new RegExp(
  '\\b((?:post|obstacle|fixture) [xy]|(?:target |part |object )?[xyz]|(?:part|object|workpiece) (?:sizes?|widths?)|tool angles?|yaw|(?:part )?depth)\\b'+
  '\\s*(?:[:=]|is\\b|of\\b|from\\b|between\\b|range\\b)?\\s*'+span+'(?![a-z0-9]|[.,]\\d)', 'g')
function convert(raw, unit, angle) {
  if (!unit) return Number(raw)
  if (angle) return /^(?:deg|°)/.test(unit) ? Number(raw) : NaN
  const scale = /^(?:mm|millim)/.test(unit) ? 1 : /^(?:cm|centim)/.test(unit) ? 10 :
    /^(?:m$|met)/.test(unit) ? 1000 : NaN
  return Number((Number(raw)*scale).toFixed(8))
}

export function parseArmBrief(text) {
  const patch={}, warnings=[], matched=[], result={patch,warnings,matched}
  const warn = message => { if(!warnings.includes(message)) warnings.push(message) }
  if (typeof text!=='string'||!text.trim()||text.length>600) {
    warn('Write a request in 1 to 600 characters.')
    return result
  }
  let rest=text.trim().toLowerCase().replace(/[−–—]/g,'-').replace(/\s+/g,' ')
  if (/\b(?:no|not|never|avoid|except|without|exclude|excluding|instead|either|or|don't|don’t|unless)\b|[<>≤≥]/.test(rest)) {
    warn('Use one request with positive wording. Specify a range with “from” and “to”.')
    return result
  }
  const found=new Map(), blocked=new Set()
  function reject(key,why){blocked.add(key);warn(why)}
  function put(key,value,label) {
    if(found.has(key)&&JSON.stringify(found.get(key).value)!==JSON.stringify(value)){
      reject(key,'Choose one '+(axes[key]?.[0]||{family:'question',mode:'outcome filter',count:'test count',margin:'contact margin',seed:'seed'}[key])+'. The request specifies more than one.')
    }else found.set(key,{value,label})
  }
  const consume=(re,fn)=>{rest=rest.replace(re,(...args)=>{fn(...args);return ' '})}
  function setRange(key,a,u,b,v) {
    const [name,low,high]=axes[key], degrees=key==='yaw', suffix=degrees?'°':' mm'
    const min=convert(a,u||v,degrees), max=convert(b??a,v||u,degrees)
    if(!Number.isFinite(min)||!Number.isFinite(max)||min<low||max>high||min>max)
      reject(key,'Set '+name.toLowerCase()+' from '+low+' to '+high+suffix+', lower value first.')
    else put(key,{min,max},name+' '+min+(min===max?'':' to '+max)+suffix)
  }
  consume(dimension,(_,field,a,u,b,v)=>{
    const key=/^(post|obstacle|fixture) /.test(field)?'post'+field.at(-1).toUpperCase():
      /size|width/.test(field)?'partWidth': /angle|yaw/.test(field)?'yaw':field.endsWith('depth')?'z':field.at(-1)
    setRange(key,a,u,b,v)
  })
  consume(new RegExp('\\b(?:parts?|objects?|workpieces?) (?:from |between )?'+span+'\\s*wide\\b','g'),
    (_,a,u,b,v)=>setRange('partWidth',a,u,b,v))
  consume(new RegExp('(?:^|\\s)'+span+'\\s*(?:wide )?(?:parts?|objects?|workpieces?)\\b','g'),
    (raw,a,u,b,v)=>{if(u||v)setRange('partWidth',a,u,b,v);else warn('Specify the part width in millimeters.')})
  const mode=v=>put('mode',v,modeNames[v])
  const family=v=>put('family',v,familyNames[v])
  consume(new RegExp('\\b(?:within|margin|post clearance|clearance)\\s*(?:of |[:=] *)?'+amount+'(?:\\s+(?:of |from )?(?:the )?(?:post|obstacle|fixture)\\b)?','g'),(_,n,u)=>{
    const margin=convert(n,u,false)
    if(!(margin>=.01&&margin<=500))reject('margin','Use a post contact margin from 0.01 to 500 mm.')
    else {mode('close');put('margin',margin,'Within ±'+margin+' mm of contact')}
  })
  function integer(key,raw,max) {
    const n=Number(raw), low=key==='seed'?0:1
    if(!Number.isInteger(n)||n<low||n>max)reject(key,'Use a whole '+key+' from '+low+' to '+max+'.')
    else if(found.has(key)&&key==='count')reject(key,'Specify one total test count for the order.')
    else put(key,n,key==='seed'?'Seed '+n:n+(n===1?' test':' tests'))
  }
  consume(/\b(seed|count|quantity|batch(?: size)?)\s*(?:[:=#]|is\b|of\b)?\s*([+-]?\d+(?:\.\d+)?)(?![a-z0-9]|[.,]\d)/g,(_,key,n)=>key==='seed'?integer('seed',n,999999):integer('count',n,500))
  consume(/\b(?:50\s*\/\s*50|evenly split|balanced|half pass(?:ing)?(?: and|,)? half fail(?:ing)?)\b/g,()=>mode('balanced'))
  // Specific failure causes precede family names. A collision question
  // returns YES on contact, while a passing move must avoid contact.
  for(const [key,re] of [
    ['post',/\b(?:hits?|hitting|touch(?:es|ing)?|collid(?:e|es|ing) with|collisions? with) (?:the |a )?(?:post|obstacle|fixture)\b|\b(?:post|collision) failures?\b/g],
    ['reach',/\b(?:(?:part|target) (?:is )?)?(?:out[- ]of[- ]reach|outside reach|beyond reach|unreachable|reach failures?|cannot reach (?:the )?part)\b/g],
    ['grip',/\b(?:(?:part|object) (?:is )?)?(?:too wide|too large for the gripper|grip failures?)\b/g],
    ['limits',/\b(?:exceed(?:s|ing)? (?:the )?joint limits?|joint limit failures?|joint past its limit)\b/g],
    ['close',/\b(?:near[- ]contact|close to (?:the )?post|near the contact boundary)\b/g],
    ['pass',/\b(?:pass(?:es|ing)?|success(?:es|ful)?|feasible|succeed(?:s|ing)?)\b/g],
    ['fail',/\b(?:fail(?:s|ed|ing|ures?)?|infeasible|unsuccessful)\b/g],
    ['any',/\b(?:any (?:outcomes?|results?)|all outcomes?|unfiltered|random|standard)\b/g]
  ])consume(re,()=>mode(key))
  for(const [key,re] of [
    ['mixed',/\b(?:mixed|mix(?: of)?|all (?:five|5)(?: skills| questions| families)?)\b/g],
    ['grip',/\b(?:grips?|gripper(?: fit)?|grasp(?:ing)?|jaw fit)\b/g],
    ['limits',/\b(?:joint(?: angles?| limits?)?|wrist(?: limits?)?|limits?)\b/g],
    ['reach',/\b(?:reach(?:ability)?|reachable)\b/g],
    ['collision',/\b(?:post )?(?:collisions?|contacts?)(?: with the post)?\b/g],
    ['pick',/\b(?:full |complete )?pick(?:s|ing)?(?:[- ]up)?\b/g]
  ])consume(re,()=>family(key))
  const outcome=found.get('mode')?.value, question=found.get('family')?.value
  if(['reach','grip','limits','post'].includes(outcome)&&!blocked.has('mode')){
    if(!question)family('pick')
    else if(question!=='pick') reject('mode','Choose complete picks to filter by a specific failure cause.')
  }
  if(outcome==='close'&&question&&!['pick','collision'].includes(question))
    reject('mode','Choose picks or collision tests for the post contact margin.')
  if(blocked.has('mode')||blocked.has('margin')){blocked.add('mode');blocked.add('margin')}
  consume(/\b(?:please|create|make|generate|give|produce|show|me|i|want|need|a|the|set of|robotic|robot|arm|scara|tests?|cases?|questions?|tasks?|scenarios?|examples?|samples?|positions?|situations?|only|all|where|that|with|for|and|using|of|to|are|is)\b/g,()=>{})
  rest=rest.trim().replace(/[.!?]+$/,'')
  // A bare quantity is accepted only after accounting for all constraints.
  // Otherwise "20 kg" or a leftover axis can look like a request for 20 tests.
  if(/^[+\d\s,;.-]*$/.test(rest))consume(/(?:^|\s)([+-]?\d+(?:\.\d+)?)(?=$|[\s,;])(?!,\d)/g,(_,n)=>integer('count',n,500))
  const extra=rest.replace(/[,;.!?\s]+/g,' ').trim()
  if(extra)warn('Some instructions were not recognized. Review the matched settings or simplify the request.')
  for(const [key,{value,label}] of found) {
    if(blocked.has(key))continue
    matched.push(label)
    if(key in axes)((patch.request??={}).ranges??={})[key]=value
    else if(key==='mode'||key==='margin')(patch.request??={})[key]=value
    else patch[key]=value
  }
  if(!matched.length&&!warnings.length)warn('Try a quantity and question, such as “50 reach tests”.')
  return result
}
