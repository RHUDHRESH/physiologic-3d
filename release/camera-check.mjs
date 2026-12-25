// Independent analytic labels from intended dimensions. No simulator, renderer or model imports.
export function checkBatch(scenes){
 const groups=new Map(), ids=new Set(), appearances=new Set(), errors=[]
 const variants=['base','critical_flip','nuisance_keep']
 const counts={A:0,B:0,C:0,SAME_WITHIN_25_MM:0,CANNOT_DETERMINE:0}
 if(!scenes.length)errors.push('Empty batch')
 const checks=scenes.map(row=>{
  const {id,group,settings:s,task,variant,proof:p}=row??{}
  const problems=[]
  const check=(ok,msg)=>{if(!ok){errors.push(id+' · '+msg);problems.push(msg)}}
  if(!s||!p){
   check(false,'Missing settings or verification evidence')
   return {id,errors:problems}
  }
  check(id&&!ids.has(id),'Duplicate or missing ID')
  check((typeof group==='string'&&group.trim())||Number.isInteger(group),'Missing triplet ID')
  check(variants.includes(variant),'Unknown triplet variant')
  check(row.verified!==false,'Unverified scene')
  check(['height','wrist','width','hidden'].includes(task),'Unknown task')
  check(Number.isInteger(s.relight)&&s.relight>=25&&s.relight<=85,'Invalid relighting level')
  ids.add(id)
  if(!groups.has(group))groups.set(group,[])
  groups.get(group).push(row)
  const flip=variant==='critical_flip', blocked=task==='hidden'&&flip
  const triple=s.objectCount===3, markers=triple?['A','B','C']:['A','B']
  check(triple||(s.objectCount??2)===2,'Marker count disagrees')
  check(JSON.stringify(row.choices)===JSON.stringify([...markers,'SAME_WITHIN_25_MM','CANNOT_DETERMINE']),'Incorrect marker choices')
  const route=blocked?'occluded_world_height_order':task==='wrist'?'wrist_horizontal_order':task==='width'?'pillar_width_order':'world_height_order'
  check(row.route===route,'Incorrect comparison route')
  const shape=s.markerShape??'sphere'
  check(shape==='sphere'||(task==='height'&&['cube','cylinder'].includes(shape)),'Unsupported marker shape')
  for(const key of markers){
   const label=(key==='A'?'Marker ':'marker ')+key+' is the '+s['color'+key]+' '+shape
   check(typeof row.question==='string'&&row.question.includes(label),'Marker '+key+' description disagrees')
  }
  let ha=s.heightA,hb=s.heightB,wa=s.widthA??s.width,wb=s.widthB??s.width
  let heights,gap,winner
  if(triple){
   heights=[ha,hb,s.heightC]
   const colors=[s.colorA,s.colorB,s.colorC]
   check(task==='height'&&heights.every(h=>Number.isInteger(h)&&h>=50&&h<=320),'Invalid three-marker heights')
   check(colors.every(c=>typeof c==='string'&&c.length)&&new Set(colors).size===3,'Missing or repeated marker color')
   const [low,second,high]=[...heights].sort((a,b)=>a-b)
   gap=high-second
   if(flip){
    if(gap<=25){
     heights=[300,150,100]
     gap=150
    }else{
     // Equal low supports use the last marker in A, B, C order.
     const from=heights.indexOf(high), to=heights.lastIndexOf(low)
     heights[from]=low
     heights[to]=high
    }
   }
   winner=markers[heights.indexOf(Math.max(...heights))]
  }else if(flip&&task==='height'){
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
  const signedMm=triple?gap:Math.round(1000*(task==='width'?wa-wb:task==='wrist'?wristGap:ha-hb))/1000
  const answer=blocked?'CANNOT_DETERMINE':Math.abs(signedMm)<=25?'SAME_WITHIN_25_MM':triple?winner:signedMm>0?'A':'B'
  if(Object.hasOwn(counts,answer))counts[answer]++
  check(s.task===task&&row.answer===answer,'Incorrect answer or task')
  check(p.steps>0&&p.contacts>=markers.length,'Missing physics evidence')
  if(triple)for(const key of markers){
   const support=p.support?.[key]
   check(support&&[support.maxGapMm,support.maxOffsetMm].every(v=>Number.isFinite(v)&&v>=0&&v<1),'Missing or displaced support '+key)
  }
  check(Math.abs(signedMm-p.signedMm)<=.001&&Math.abs(Math.abs(signedMm)-row.marginMm)<=.001,'Measurement disagrees')
  check(Math.abs(p.projectedMm-signedMm)<(task==='width'?4000/p.room?.pixelsPerMetre:.0011),'Camera projection disagrees')
  check(p.hidden===(blocked?s.cover:null),'Cover disagrees')
  const views=s.views===1?[task==='wrist'?'wrist':'room']:s.views===3?['room','wrist','extra']:['room','wrist']
  let blocks
  if(s.terrain==='blocks'){
   // Material depends on block index. Keep array order and ignore JSON key order.
   blocks=Array.isArray(s.blocks)?s.blocks.map(b=>[b?.x,b?.y,b?.w,b?.d,b?.h]):[]
   check(blocks.length>=1&&blocks.length<=12,'Invalid block count')
   for(const k of views)check(p[k]?.terrainBlockPixels?.length===blocks.length,k+' block count disagrees')
   for(const [i,block] of blocks.entries()){
    const [x,y,w,d,h]=block
    check(block.every(Number.isInteger)&&w>=40&&w<=200&&d>=40&&d<=200&&h>=40&&h<=180&&
      Math.abs(x)+w/2<=600&&Math.abs(y)-d/2>=230&&Math.abs(y)+d/2<=500,'Invalid block '+(i+1))
    check(blocks.slice(0,i).every(([cx,cy,cw,cd])=>
      Math.abs(cx-x)>=(cw+w)/2+10||Math.abs(cy-y)>=(cd+d)/2+10),'Overlapping block '+(i+1))
    const pixels=views.map(k=>p[k]?.terrainBlockPixels?.[i])
    check(pixels.every(n=>Number.isInteger(n)&&n>=0)&&Math.max(...pixels)>=40,'Visibility of block '+(i+1))
   }
  }
  const light=s.light/100*(variant==='nuisance_keep'?s.relight/100:1)
  const cameras=views.map(k=>{
   const lens=row[k]
   check(lens&&Math.abs(lens.light-light)<1e-8,k+' light disagrees')
   if(k==='wrist'&&lens)check(Math.abs(wristGap+distance*Math.cos(lens.azimuth*Math.PI/180-bearing))<.001,'Incorrect wrist direction')
   for(const key of markers){
    const n=p[k]?.[key]
    check(Number.isInteger(n)&&(blocked&&key===s.cover?n===0:n>=40),k+' visibility of '+key)
   }
   if(triple){
    // Recover relative heights from this view, independent of the stored top-two margin.
    const angle=lens?.elevation*Math.PI/180
    const offsets=markers.map((key,i)=>{
     const point=p[k]?.[key.toLowerCase()]
     return 1000*(point?.[2]*Math.sin(angle)-point?.[1]*Math.cos(angle)/p[k]?.pixelsPerMetre)-heights[i]
    })
    // Flat faces settle at slightly different depths across multiple contact points.
    check(Math.max(...offsets)-Math.min(...offsets)<(shape==='sphere'?.0011:.05),k+' marker heights disagree')
   }
   return [k,lens?.azimuth,lens?.elevation,lens?.light]
  })
  const fingerprint=JSON.stringify([heights??[ha,hb],wa,wb,s.radius,s.spacing,s.depth,s.shape,shape,s.colorA,s.colorB,triple?s.colorC:null,s.terrain??'flat',blocks,blocked?[s.cover,s.clearance]:false,cameras])
  const duplicate=appearances.has(fingerprint)
  appearances.add(fingerprint)
  return {id,answer,signedMm,near:!blocked&&Math.abs(Math.abs(signedMm)-25)<=5,duplicate,errors:problems}
 })
 for(const [group,rows] of groups){
  const [a,b,c]=variants.map(key=>rows.find(r=>r.variant===key))
  if(rows.length!==3||!a||!b||!c||a.answer===b.answer||a.answer!==c.answer||
     rows.some(r=>r.question!==a.question||r.task!==a.task||r.tier!==a.tier||JSON.stringify(r.settings)!==JSON.stringify(a.settings))){
   errors.push('Broken triplet '+group)
   continue
  }
  // Relighting must preserve the camera pose and the geometry and visibility evidence.
  for(const k of ['room','wrist','extra']){
   if(!a.proof[k]&&!c.proof[k])continue
   if(a[k]?.light===c[k]?.light||['azimuth','elevation','zoom'].some(key=>a[k]?.[key]!==c[k]?.[key])||
      JSON.stringify(a.proof[k])!==JSON.stringify(c.proof[k]))errors.push('Relighting changed more than light or left it unchanged in '+k+' for triplet '+group)
  }
 }
 return {ok:errors.length===0,errors,counts,checks,near:checks.filter(r=>r.near).length,duplicates:checks.filter(r=>r.duplicate).length}
}
export function faultTest(scenes){
 if(!scenes.length)return []
 const first=scenes.find(s=>s.settings.objectCount===3)??scenes[0]
 const sample=scenes.filter(s=>s.group===first.group).map(({camera,...s})=>s)
 const cases=[
  ['Wrong reference',a=>a[0].answer='BAD_KEY'],
  ['Displaced support',a=>a[0].proof.signedMm+=50],
  ['Missing contacts',a=>a[0].proof.contacts=0],
  ['Impossible mask',a=>(a[0].proof.room??a[0].proof.wrist).A=-1],
  ['Wrong light',a=>(a[0].proof.room?a[0].room:a[0].wrist).light+=1],
  ['Repeated scene ID',a=>a[1].id=a[0].id],
  ['Missing member',a=>a.pop()]
 ]
 if(first.settings.objectCount===3)cases.push(
  ['Two contacts for three markers',a=>a[0].proof.contacts=2],
  ['Hidden marker C',a=>a[0].proof.room.C=0],
  ['Displaced marker C',a=>a[0].proof.room.c[1]+=10],
  ['Missing C support',a=>delete a[0].proof.support.C],
  ['Missing C option',a=>a[0].choices.splice(2,1)]
 )
 if(first.settings.terrain==='blocks')cases.push(['Hidden terrain block',a=>{
  for(const k of ['room','wrist','extra'])if(a[0].proof[k]?.terrainBlockPixels)a[0].proof[k].terrainBlockPixels[0]=0
 }])
 return cases.map(([name,mutate])=>{const a=structuredClone(sample);mutate(a);return {name,detected:!checkBatch(a).ok}})
}
