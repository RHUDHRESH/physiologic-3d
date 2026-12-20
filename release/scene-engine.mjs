import { simulateRigid } from './rigid.mjs';
import { renderScene } from './rigid-view.mjs';

export const sceneColors = {
  orange:'#f17b22', teal:'#03ad9d', yellow:'#ffcf29', magenta:'#d437a6',
  blue:'#2377e8', red:'#d63135', green:'#42b64b', white:'#ffffff'
}
const limits = {
  heightA:[50,320], heightB:[50,320], radius:[20,55], spacing:[260,560], width:[65,130],
  depth:[-120,120], azimuth:[-180,180], elevation:[15,65], light:[50,140],
  relight:[25,85], clearance:[5,30]
}
const cameraLimits={roomAzimuth:[-180,180],roomElevation:[15,65],extraAzimuth:[-180,180],extraElevation:[15,90]}
const fieldsWithCameras={...limits,...cameraLimits}
const threeLimits={...fieldsWithCameras,heightC:[50,320]}
const widthLimits = {...limits,widthA:[65,130],widthB:[65,130],...cameraLimits}
const rad = Math.PI/180
const tie='SAME_WITHIN_25_MM', unknown='CANNOT_DETERMINE'
const pair=['A','B'], trio=['A','B','C']
const markers=s=>s.objectCount===3?trio:pair
const variants = ['base','critical_flip','nuisance_keep']
function requireScene(ok, reason) { if (!ok) throw new RangeError(reason) }
function within(value,[lo,hi]) { return Number.isInteger(value) && value>=lo && value<=hi }

function terrainBlocks(blocks) {
  requireScene(Array.isArray(blocks)&&within(blocks.length,[1,12]),'Use 1–12 terrain blocks.')
  const layout=[]
  for(const b of blocks) {
    const label='Terrain block '+(layout.length+1)
    requireScene(b&&typeof b==='object'&&!Array.isArray(b)&&Object.keys(b).length===5&&
      ['x','y','w','d','h'].every(k=>Object.hasOwn(b,k)&&Number.isInteger(b[k])),
      label+' needs x, y, w, d and h in whole millimetres.')
    const {x,y,w,d,h}=b
    requireScene(within(w,[40,200])&&within(d,[40,200])&&within(h,[40,180]),
      label+' needs width and depth of 40–200 mm and height of 40–180 mm.')
    // The outermost marker base reaches 185 mm in Y, an enclosure 195 mm.
    requireScene(Math.abs(x)+w/2<=600&&Math.abs(y)-d/2>=230&&Math.abs(y)+d/2<=500,
      label+' must fit inside ±600 mm in X and 230–500 mm from the center in either Y direction.')
    for(const [i,a] of layout.entries()) {
      requireScene(Math.abs(x-a.x)>=(w+a.w)/2+10 || Math.abs(y-a.y)>=(d+a.d)/2+10,
        label+' must be at least 10 mm from block '+(i+1)+'.')
    }
    layout.push({x,y,w,d,h})
  }
  return layout
}

export function sceneDefaults(task='height', tier=3, objectCount=2) {
  requireScene(['height','wrist','hidden','width'].includes(task), 'Choose height, wrist, hidden or width.')
  requireScene(within(tier,[1,5]), 'Choose a tier from 1 to 5.')
  requireScene(objectCount===2 || (objectCount===3 && task==='height'), 'Choose two markers or three for height.')
  const i=tier-1, wrist=task==='wrist'
  const heightA=wrist ? 110 : [260,215,180,154,139][i]+(objectCount===3?40:0)
  const azimuth=wrist ? [18,46,65,78,84][i] : 48
  const ranges={spacing:[300,380], light:[85,115]}
  if(wrist) ranges.azimuth=[azimuth-3,azimuth+2]
  else ranges.heightA=[heightA-3,heightA+6]
  const base = { task,tier,seed:42,ranges,heightA,heightB:110,radius:35,spacing:320,width:95,
    depth:0,azimuth,elevation:35,light:100,relight:45,clearance:20,
    roomAzimuth:-12,roomElevation:24,extraAzimuth:0,extraElevation:90,views:2,
    shape:'cylinder',colorA:'orange',colorB:'teal',cover:'B',terrain:'flat' }
  if(objectCount===3) return {...base,objectCount,heightC:150,colorC:'magenta',ranges:{...ranges,heightC:[145,150]}}
  if(task!=='width') return base
  const widthA=[130,116,104,98,93][i]
  return {...base,heightA:160,heightB:160,widthA,widthB:65,
    ranges:{spacing:ranges.spacing,light:ranges.light,widthA:[widthA-3,Math.min(130,widthA+6)]}}
}

// Random access by index. Changing a range cannot perturb draws for other fields.
export function sceneSample(settings,index=0) {
  const s={...sceneDefaults(settings.task,settings.tier,settings.objectCount),...settings}
  const fields=s.objectCount===3?threeLimits:s.task==='width'?widthLimits:fieldsWithCameras
  requireScene(within(s.views,[1,3]),'Choose one, two or three camera views.')
  requireScene(within(index,[0,0xffffffff]) && within(s.seed,[0,0xffffffff]), 'Use a non-negative 32-bit seed and index.')
  requireScene(['box','cylinder'].includes(s.shape), 'Choose box or cylinder pillars.')
  requireScene(s.markerShape===undefined || s.markerShape==='sphere' ||
    (s.task==='height' && ['cube','cylinder'].includes(s.markerShape)),
    'Use sphere markers for all tasks, or cube or cylinder markers for visible height tests.')
  requireScene(['flat','steps','ridge','blocks'].includes(s.terrain),'Choose flat, steps, ridge or blocks terrain.')
  if(s.terrain==='blocks')s.blocks=terrainBlocks(s.blocks)
  else requireScene(s.blocks===undefined,'Select blocks terrain before adding terrain blocks.')
  requireScene(['A','B'].includes(s.cover), 'Choose A or B to hide.')
  requireScene(Object.hasOwn(sceneColors,s.colorA) && Object.hasOwn(sceneColors,s.colorB) && s.colorA!==s.colorB, 'Choose two distinct marker colours.')
  if(s.objectCount===3) {
    const available=color=>typeof color==='string' && Object.hasOwn(sceneColors,color) && color!==s.colorA && color!==s.colorB
    if(!Object.hasOwn(settings,'colorC') && !available(s.colorC)) s.colorC=Object.keys(sceneColors).find(available)
    requireScene(available(s.colorC),'Choose three distinct marker colours.')
  }
  requireScene(s.ranges && typeof s.ranges==='object' && !Array.isArray(s.ranges) &&
    Object.keys(s.ranges).every(k=>Object.hasOwn(fields,k)), 'Use ranges for numeric scene controls only.')
  s.ranges=structuredClone(s.ranges)
  let state=s.seed+Math.imul(index,0x9e3779b9)
  for(const [key,bounds] of Object.entries(fields)) {
    requireScene(within(s[key],bounds), key+' must be a whole number from '+bounds.join(' to ')+'.')
    state=(state+0x6D2B79F5)|0
    let z=Math.imul(state^(state>>>15),1|state)
    z^=z+Math.imul(z^(z>>>7),61|z)
    const u=((z^(z>>>14))>>>0)/4294967296
    if(!Object.hasOwn(s.ranges,key)) continue
    const r=s.ranges[key]
    requireScene(Array.isArray(r) && r.length===2 && within(r[0],bounds) && within(r[1],bounds) && r[0]<=r[1],
      'Set a valid minimum and maximum for '+key+' within '+bounds.join(' to ')+'.')
    if(index) s[key]=r[0]+Math.floor(u*(1+r[1]-r[0]))
  }
  return s
}

function specFor(s,blocked) {
  const bodies=[]
  const add=(id,shape,size,position,color,fixed=true,noShadow=false)=>
    bodies.push({id,shape,size:size.map(x=>x/1000),position:position.map(x=>x/1000),
      color,fixed,noShadow,yaw:0,mass:.15,friction:.7})
  const ids=markers(s)
  const geometry=s.markerShape==='cube'?'box':s.markerShape??'sphere'
  for(const [index,id] of ids.entries()) {
    const offset=index-(ids.length-1)/2, x=offset*s.spacing, y=offset*s.depth
    const h=s['height'+id], r=s.radius, hidden=blocked && id===s.cover
    const w=s.task==='width'?s['width'+id]:s.width
    add('pillar'+id,s.shape,[w,w,h],[x,y,h/2],'#8196a9',true,hidden)
    add(id,geometry,[2*r,2*r,2*r],[x,y,h+r],sceneColors[s['color'+id]],false,hidden)
    if(hidden) {
      // Five non-intersecting walls. A fixed roof height and suppressed internal
      // shadows keep the concealed height from leaking through the enclosure.
      const w=Math.max(s.width,2*r)+2*s.clearance
      for(const d of [-1,1]) {
        add(d<0?'left':'right','box',[40,w+80,440],[x+d*(w/2+20),y,220],'#485971')
        add(d<0?'front':'back','box',[w,40,440],[x,y+d*(w/2+20),220],'#485971')
      }
      add('roof','box',[w+80,w+80,40],[x,y,460],'#485971')
    }
  }
  if(s.terrain==='blocks') {
    const colors=['#bf966e','#829ca0','#caac7c','#a48067']
    for(const [i,{x,y,w,d,h}] of s.blocks.entries()){
      add('terrainBlock'+i,'box',[w,d,h],[x,y,h/2],colors[i%colors.length])
    }
  } else if(s.terrain!=='flat') {
    // Reserve the enclosure footprint in every member of the hidden triplet.
    // The widest legal pillar and enclosure still leave a 60 mm corridor.
    const shell=s.task==='hidden'?Math.max(s.width/2,s.radius)+s.clearance+40:65
    const start=-(ids.length-1)*s.spacing/2
    const left=start+(s.cover==='A'?shell:65)
    const right=start+s.spacing-(s.cover==='B'?shell:65)
    const x=(left+right)/2
    if(s.terrain==='ridge') {
      add('terrainRidge','box',[48,220,60],[x,0,30],'#b59067')
    } else {
      const width=Math.min(150,right-left-12)
      for(let i=0;i<3;i++) {
        const h=40+i*18
        add('terrainStep'+i,'box',[width,60,h],[x,(i-1)*60,h/2],['#cfb79b','#bea17e','#a88b6b'][i])
      }
    }
  }
  const spec={bodies,gravity:9.81,duration:.16,target:'A',action:{type:'release'},goal:{center:[0,0],radius:.5}}
  if(s.terrain==='blocks')spec.terrainBlockCount=s.blocks.length
  return spec
}

function intervention(s) {
  if(s.objectCount===3) {
    const [high,second,low]=trio.map(id=>'height'+id).sort((a,b)=>s[b]-s[a])
    if(s[high]-s[second]<=25) return {...s,heightA:300,heightB:150,heightC:100}
    return {...s,[high]:s[low],[low]:s[high]}
  }
  if(s.task==='width') {
    if(Math.abs(s.widthA-s.widthB)<=25) return {...s,widthA:s.widthB<=97?130:65}
    return {...s,widthA:s.widthB,widthB:s.widthA}
  }
  if(s.task==='height') {
    if(Math.abs(s.heightA-s.heightB)<=25) return {...s,heightA:s.heightB+(s.heightB<=260?60:-60)}
    return {...s,heightA:s.heightB,heightB:s.heightA}
  }
  if(s.task==='wrist') {
    const bearing=Math.atan2(s.depth,s.spacing)/rad
    const margin=s.spacing*Math.cos(s.azimuth*rad)+s.depth*Math.sin(s.azimuth*rad)
    const angle=Math.abs(microns(margin))<=25 ? bearing : 180+2*bearing-s.azimuth
    return {...s,azimuth:(angle+540)%360-180}
  }
  return s
}

// Resolve millimetres to 1 µm before applying the inclusive 25 mm threshold.
// MuJoCo contact settling can otherwise move a 25 mm tie by fractions of a µm.
function microns(mm) { return Math.round(mm*1000)/1000 }
// Flat contacts can settle several micrometres differently across identical
// supports. Compare those markers at 0.1 mm resolution on the 1 mm input grid.
const flatMarker=s=>s.markerShape==='cube'||s.markerShape==='cylinder'
const heightGap=(s,mm)=>flatMarker(s)?Math.round(mm*10)/10:microns(mm)
function highest(s,height) {
  const [first,second]=[...trio].sort((a,b)=>height(b)-height(a))
  const mm=heightGap(s,height(first)-height(second))
  return {mm,answer:mm<=25?tie:first}
}
function measurePair(item) {
  if(item.task==='width') {
    const width=id=>item.spec.bodies.find(b=>b.id==='pillar'+id).size[0]
    return microns((width('A')-width('B'))*1000)
  }
  const pos=id=>item.frame.poses.find(p=>p.id===id).position
  const a=pos('A'), b=pos('B'), angle=item.wrist.azimuth*rad
  const delta=item.task==='wrist' ? (a[0]-b[0])*Math.cos(angle)+(a[1]-b[1])*Math.sin(angle) : a[2]-b[2]
  return heightGap(item.settings,delta*1000)
}
function measure(item,blocked) {
  if(item.settings.objectCount===3) {
    return highest(item.settings,id=>item.frame.poses.find(p=>p.id===id).position[2]*1000)
  }
  const mm=measurePair(item)
  return {mm,answer:blocked ? unknown : Math.abs(mm)<=25 ? tie : mm>0?'A':'B'}
}

export function scenePreview(settings,index=0) {
  const sampled=sceneSample(settings,index)
  const {task,tier,colorA,colorB,colorC,objectCount,markerShape='sphere'}=sampled
  const comparison=objectCount===3?
    ` ${markerShape}, marker B is the ${colorB} ${markerShape} and marker C is the ${colorC} ${markerShape}. Which marker center is highest along world +Z? Answer SAME_WITHIN_25_MM if the two highest centers are within 25 mm.`:
    ` ${markerShape} and marker B is the ${colorB} ${markerShape}. Which marker `+
    (task==='width'?'rests on a wider pillar?':task==='wrist'?'center is farther right along the horizontal axis of the wrist camera coordinate frame?':'center is higher along world +Z?')
  const question='The tabletop displays a calibrated 2 cm square grid. Marker A is the '+colorA+comparison+
    ' Answer CANNOT_DETERMINE if a marker needed for the comparison is hidden.'
  return variants.map(variant=>{
    const flip=variant==='critical_flip', blocked=flip && task==='hidden'
    const s=flip?intervention(sampled):sampled
    const spec=specFor(s,blocked), light=s.light/100*(variant==='nuisance_keep'?s.relight/100:1)
    const frame={t:0,poses:spec.bodies.map(b=>({id:b.id,position:b.position,quat:[1,0,0,0]}))}
    const room={azimuth:s.roomAzimuth,elevation:s.roomElevation,zoom:1,light}
    const wrist={azimuth:s.azimuth,elevation:s.elevation,zoom:1,light}
    const extra={azimuth:s.extraAzimuth,elevation:s.extraElevation,zoom:1,light}
    const route=task==='width'?'pillar_width_order':task==='wrist'?'wrist_horizontal_order':blocked?'occluded_world_height_order':'world_height_order'
    const item={task,tier,variant,index,route,question,choices:[...markers(s),tie,unknown],settings:sampled,spec,frame,
      room,wrist,extra,verified:false,proof:null}
    const {mm,answer}=measure(item,blocked)
    return {...item,answer,marginMm:Math.abs(mm)}
  })
}

const palette=[[83,139,241],[252,141,60],[154,109,232],[20,220,170],
  [196,87,112],[237,96,130],[199,71,91],[255,174,202],[255,85,124],
  [237,214,98],[179,172,67],[131,147,69],
  [104,52,142],[39,143,153],[168,76,54],[49,112,182],[200,96,193],
  [91,182,155],[175,131,74],[217,71,114],[53,158,95]]
export function drawScene(canvas,item,view='room',mode='rgb') {
  const cam=typeof view==='string'?item[view]:{...item.room,...view}
  const s=item.settings, a=cam.azimuth*rad, e=cam.elevation*rad
  const ca=Math.cos(a), sa=Math.sin(a)
  const pillarWidth=s.task==='width'?Math.max(...item.spec.bodies.filter(b=>b.id.startsWith('pillar')).map(b=>b.size[0]*1000)):s.width
  const radius=Math.max(pillarWidth/2,s.radius)+(s.task==='hidden'?s.clearance+40:0)
  const pad=2*radius*(Math.abs(ca)+Math.abs(sa))
  const top=s.task==='hidden'?480:Math.max(...item.spec.bodies.map(b=>1000*(b.position[2]+b.size[2]/2)))
  const gaps=markers(s).length-1
  let width=gaps*Math.abs(s.spacing*ca+s.depth*sa)+pad
  let height=(gaps*Math.abs(s.depth*ca-s.spacing*sa)+pad)*Math.sin(e)+top*Math.cos(e)
  for(const b of item.spec.bodies) if(b.id.startsWith('terrain')) {
    const x=1000*(2*Math.abs(b.position[0])+b.size[0])
    const y=1000*(2*Math.abs(b.position[1])+b.size[1])
    width=Math.max(width,x*Math.abs(ca)+y*Math.abs(sa))
    height=Math.max(height,(x*Math.abs(sa)+y*Math.abs(ca))*Math.sin(e)+top*Math.cos(e))
  }
  const bounds={width:(width+95)/1000,height:(height+95)/1000,z:top/2000}
  return renderScene(canvas,item.spec,item.frame,{...cam,bounds,palette,grid:.02,showGoal:false},mode)
}

function inspect(item,view) {
  const ids=drawScene({width:512,height:384},item,view,'ids')
  const counts=new Uint32Array(item.spec.bodies.length+1)
  for(let i=0;i<ids.length;i++) counts[ids[i]]++
  const pixels=id=>counts[1+item.spec.bodies.findIndex(b=>b.id===id)]
  const center=id=>ids.project(item.frame.poses.find(p=>p.id===id).position)
  const a=center('A'), b=center('B')
  const result={A:pixels('A'),B:pixels('B'),a,b,pixelsPerMetre:ids.pixelsPerMetre}
  if(item.settings.objectCount===3) {
    result.C=pixels('C')
    result.c=center('C')
  }
  if(item.settings.terrain!=='flat') {
    result.terrainPixels=item.spec.bodies.reduce((sum,b,i)=>sum+(b.id.startsWith('terrain')?counts[i+1]:0),0)
    if(item.settings.terrain==='blocks')result.terrainBlockPixels=item.settings.blocks.map((_,i)=>pixels('terrainBlock'+i))
  }
  if(item.task==='width' && view==='room') {
    const yaw=item.room.azimuth*rad
    const extent=item.settings.shape==='box'?Math.abs(Math.cos(yaw))+Math.abs(Math.sin(yaw)):1
    for(const id of ['pillarA','pillarB']) {
      const bodyIndex=item.spec.bodies.findIndex(b=>b.id===id)
      let left=512,right=-1
      for(let i=0;i<ids.length;i++) if(ids[i]===bodyIndex+1) {
        left=Math.min(left,i%512)
        right=Math.max(right,i%512)
      }
      const expected=item.spec.bodies[bodyIndex].size[0]*extent*ids.pixelsPerMetre
      requireScene(Math.abs(right-left+1-expected)<2,'The room image obscures a pillar edge.')
      result[id]=(right-left+1)*1000/(extent*ids.pixelsPerMetre)
    }
  }
  return result
}

export function verifySceneSupport(spec,run) {
  const {frames}=run, final=frames.at(-1)
  const ids=spec.bodies.some(b=>b.id==='pillarC'||b.id==='C')?trio:pair
  requireScene(run.verified && final?.contacts>=ids.length, 'The markers failed the MuJoCo contact check.')
  requireScene(frames[0].t===0 && final.t===spec.duration, 'Incomplete marker support trace.')
  const support={}
  for(const id of ids) {
    const marker=spec.bodies.find(b=>b.id===id)
    const pillar=spec.bodies.find(b=>b.id==='pillar'+id)
    requireScene(marker && pillar,'Missing marker or pillar '+id+'.')
    let maxGapMm=0, maxOffsetMm=0
    for(const {poses} of frames) {
      const [x,y,z]=poses.find(p=>p.id===id).position
      const [cx,cy,cz]=poses.find(p=>p.id===pillar.id).position
      // Negative gaps indicate penetration during contact settling.
      const gapMm=1000*((z-marker.size[2]/2)-(cz+pillar.size[2]/2))
      const offsetMm=1000*Math.hypot(x-cx,y-cy)
      requireScene(Math.hypot(gapMm,offsetMm)<1, 'Marker '+id+' moved off its support.')
      maxGapMm=Math.max(maxGapMm,Math.abs(gapMm))
      maxOffsetMm=Math.max(maxOffsetMm,offsetMm)
    }
    support[id]={maxGapMm,maxOffsetMm}
  }
  return {support,durationSec:final.t,samples:frames.length}
}

export async function sceneSet(settings,index=0) {
  const items=scenePreview(settings,index)
  let original
  for(const item of items) {
    const flip=item.variant==='critical_flip', blocked=flip && item.task==='hidden'
    const run=!original || (flip && item.task!=='wrist') ? await simulateRigid(item.spec) : original
    original??=run
    const supportProof=verifySceneSupport(item.spec,run)
    item.frame=run.frames.at(-1)
    if(flatMarker(item.settings)) {
      const offsets=markers(item.settings).map(id=>{
        const start=item.spec.bodies.find(b=>b.id===id).position[2]
        return 1000*(item.frame.poses.find(p=>p.id===id).position[2]-start)
      })
      requireScene(Math.max(...offsets)-Math.min(...offsets)<.05,'Uneven marker settling changed the height comparison.')
    }
    const cameras={}
    if(item.settings.views>1 || item.task!=='wrist') cameras.room=inspect(item,'room')
    if(item.settings.views>1 || item.task==='wrist') cameras.wrist=inspect(item,'wrist')
    if(item.settings.views===3) cameras.extra=inspect(item,'extra')
    if(item.settings.terrain!=='flat') requireScene(Object.values(cameras).some(c=>c.terrainPixels>=40),
      'Terrain is obscured. Raise the camera or add a top view.')
    if(item.settings.terrain==='blocks')for(const i of item.settings.blocks.keys()){
      requireScene(Object.values(cameras).some(c=>c.terrainBlockPixels[i]>=40),
        'Terrain block '+(i+1)+' is obscured. Raise the camera or add a top view.')
    }
    const {room,wrist}=cameras
    for(const id of markers(item.settings)) {
      for(const [name,view] of Object.entries(cameras)) {
        if(blocked && item.settings.cover===id) {
          requireScene(view[id]===0,'The enclosure failed to hide marker '+id+' from the '+name+' camera.')
        } else {
          requireScene(view[id]>=40,'Marker '+id+' is obscured in the '+name+' view. Adjust the camera angle or separate the pillars.')
        }
      }
    }
    const {mm,answer}=measure(item,blocked)
    const projectedHeight=id=>{
      const [,y,z]=room[id.toLowerCase()], angle=item.room.elevation*rad
      return (z*Math.sin(angle)-y*Math.cos(angle)/room.pixelsPerMetre)*1000
    }
    const projectedTop=item.settings.objectCount===3?highest(item.settings,projectedHeight):null
    const projected=projectedTop ? projectedTop.mm : item.task==='width' ? room.pillarA-room.pillarB : item.task==='wrist' ?
      (wrist.a[0]-wrist.b[0])*1000/wrist.pixelsPerMetre :
      flatMarker(item.settings)?heightGap(item.settings,projectedHeight('A')-projectedHeight('B')):
      ((room.a[2]-room.b[2])*Math.sin(item.room.elevation*rad)-
       (room.a[1]-room.b[1])*Math.cos(item.room.elevation*rad)/room.pixelsPerMetre)*1000
    const tolerance=item.task==='width'?4000/room.pixelsPerMetre:.001
    requireScene(Math.abs(projected-mm)<tolerance && item.answer===answer && (!projectedTop || answer===projectedTop.answer),
      'The camera and physics measurements disagree.')
    item.marginMm=Math.abs(mm)
    item.proof={engine:run.engine,steps:run.steps,contacts:item.frame.contacts,width:512,height:384,
      ...supportProof,...cameras,signedMm:mm,projectedMm:projected,hidden:blocked?item.settings.cover:null}
    item.verified=true
  }
  requireScene(items[0].answer!==items[1].answer && items[0].answer===items[2].answer,
    'The physical and lighting changes failed the triplet check.')
  return items
}
