// Independent analytic labels from intended dimensions. No simulator, renderer or model imports.
export function checkBatch(scenes){
 const groups=new Map(), ids=new Set(), appearances=new Set(), errors=[]
 const counts={A:0,B:0,SAME_WITHIN_25_MM:0,CANNOT_DETERMINE:0}
 if(!scenes.length)errors.push('Empty batch')
 const checks=scenes.map(row=>{
  const {id,group,settings:s,task,variant,proof:p}=row
  const problems=[]
  const check=(ok,msg)=>{if(!ok){errors.push(id+' · '+msg);problems.push(msg)}}
  check(id&&!ids.has(id),'Duplicate or missing ID')
  ids.add(id)
  if(!groups.has(group))groups.set(group,[])
  groups.get(group).push(row)
  const flip=variant==='critical_flip', blocked=task==='hidden'&&flip
  let ha=s.heightA,hb=s.heightB,wa=s.widthA??s.width,wb=s.widthB??s.width
  if(flip&&task==='height'){
   if(Math.abs(ha-hb)>25)[ha,hb]=[hb,ha]
   else ha=hb+(hb>260?-60:60)
  }
  if(flip&&task==='width'){
   if(Math.abs(wa-wb)>25)[wa,wb]=[wb,wa]
   else wa=wb>97?65:130
  }
  // A wrist flip reflects the baseline about the optical axis, or aligns a tie.
  const distance=Math.hypot(s.spacing,s.depth),bearing=Math.atan2(s.depth,s.spacing)
  const original=-distance*Math.cos(s.azimuth*Math.PI/180-bearing)
  const wristGap=flip&&task==='wrist'?(Math.abs(Math.round(original*1000))<=25000?-distance:-original):original
  const signedMm=Math.round(1000*(task==='width'?wa-wb:task==='wrist'?wristGap:ha-hb))/1000
  const answer=blocked?'CANNOT_DETERMINE':Math.abs(signedMm)<=25?'SAME_WITHIN_25_MM':signedMm>0?'A':'B'
  counts[answer]++
  check(s.task===task&&row.answer===answer,'Incorrect answer or task')
  check(p.steps>0&&p.contacts>=2,'Missing physics evidence')
  check(Math.abs(signedMm-p.signedMm)<=.001&&Math.abs(Math.abs(signedMm)-row.marginMm)<=.001,'Measurement disagrees')
  check(Math.abs(p.projectedMm-signedMm)<(task==='width'?4000/p.room?.pixelsPerMetre:.0011),'Camera projection disagrees')
  check(p.hidden===(blocked?s.cover:null),'Cover disagrees')
  const views=s.views===1?[task==='wrist'?'wrist':'room']:s.views===3?['room','wrist','extra']:['room','wrist']
  const light=s.light/100*(variant==='nuisance_keep'?s.relight/100:1)
  const cameras=views.map(k=>{
   const lens=row[k]
   check(lens&&Math.abs(lens.light-light)<1e-8,k+' light disagrees')
   if(k==='wrist'&&lens)check(Math.abs(wristGap+distance*Math.cos(lens.azimuth*Math.PI/180-bearing))<.001,'Incorrect wrist direction')
   for(const key of ['A','B']){
    const n=p[k]?.[key]
    check(Number.isInteger(n)&&(blocked&&key===s.cover?n===0:n>=40),k+' visibility of '+key)
   }
   return [k,lens?.azimuth,lens?.elevation,lens?.light]
  })
  const fingerprint=JSON.stringify([ha,hb,wa,wb,s.radius,s.spacing,s.depth,s.shape,s.colorA,s.colorB,s.terrain??'flat',blocked?[s.cover,s.clearance]:false,cameras])
  const duplicate=appearances.has(fingerprint)
  appearances.add(fingerprint)
  return {id,answer,signedMm,near:!blocked&&Math.abs(Math.abs(signedMm)-25)<=5,duplicate,errors:problems}
 })
 for(const [group,rows] of groups){
  const [a,b,c]=['base','critical_flip','nuisance_keep'].map(key=>rows.find(r=>r.variant===key))
  if(rows.length!==3||!a||!b||!c||a.answer===b.answer||a.answer!==c.answer||
     rows.some(r=>r.question!==a.question||r.task!==a.task||JSON.stringify(r.settings)!==JSON.stringify(a.settings)))errors.push('Broken triplet '+group)
 }
 return {ok:errors.length===0,errors,counts,checks,near:checks.filter(r=>r.near).length,duplicates:checks.filter(r=>r.duplicate).length}
}
export function faultTest(scenes){
 const sample=scenes.filter(s=>s.group===scenes[0].group).map(({camera,...s})=>s)
 const cases=[
  ['Wrong reference',a=>a[0].answer='BAD_KEY'],
  ['Displaced support',a=>a[0].proof.signedMm+=50],
  ['Missing contacts',a=>a[0].proof.contacts=0],
  ['Impossible mask',a=>(a[0].proof.room??a[0].proof.wrist).A=-1],
  ['Wrong light',a=>(a[0].proof.room?a[0].room:a[0].wrist).light+=1],
  ['Repeated scene ID',a=>a[1].id=a[0].id],
  ['Missing member',a=>a.pop()]
 ]
 return cases.map(([name,mutate])=>{const a=structuredClone(sample);mutate(a);return {name,detected:!checkBatch(a).ok}})
}
