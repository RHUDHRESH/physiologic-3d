// World coordinates and dimensions are millimetres. +Z is up. Roll is in
// degrees. A and B are solid bounding boxes for the purposes of these checks.
export const benchFamilies = ['pick','fit','collision','right','higher']
export const benchBounds = {
  width:[20,100],height:[20,100],open:[20,120],x:[-40,40],
  bx:[-135,135],by:[-100,100],bh:[20,100],roll:[-180,180]
}
export const benchDefaults = {
  family:'pick',width:54,height:55,open:72,x:0,bx:80,by:10,bh:72,
  roll:0,room:'assembly',seed:42,count:1,
  vary:['width','open','x','bx','by','bh','height','roll']
}

const rooms=['assembly','packing','lab']
const keys=Object.keys(benchBounds)
const rad=Math.PI/180
const round=n=>+n.toFixed(8)
const inside=(n,lo,hi)=>Number.isFinite(n)&&lo<=n&&n<=hi
const overlap=m=>Math.abs(m.bx)<m.width/2+20 && Math.abs(m.by)<40

function validateScene(m) {
  if (!rooms.includes(m.room)) throw RangeError('Choose a workbench.')
  for (const k of keys) {
    const [lo,hi]=benchBounds[k]
    if (!inside(m[k],lo,hi)) throw RangeError(k+' must be between '+lo+' and '+hi+'.')
  }
  if (overlap(m)) throw RangeError('The two parts overlap. Move the teal part farther away.')
}

function settings(input) {
  if (!input||typeof input!=='object'||Array.isArray(input)) throw RangeError('Expected workbench settings.')
  for (const key of Object.keys(input)) {
    if (!Object.hasOwn(benchDefaults,key)) throw RangeError('Unknown workbench setting '+key+'.')
  }
  const s={...benchDefaults,...input}
  if (!benchFamilies.includes(s.family)&&s.family!=='mixed') throw RangeError('Choose a supported question.')
  if (!Number.isInteger(s.count)||!inside(s.count,1,500)) throw RangeError('Choose 1 to 500 tests.')
  if (!Number.isInteger(s.seed)||!inside(s.seed,0,999999)) throw RangeError('Choose a seed from 0 to 999999.')
  if (!Array.isArray(s.vary)||s.vary.some(k=>k!=='room'&&!keys.includes(k))||new Set(s.vary).size!==s.vary.length)
    throw RangeError('Check which measurements should vary.')
  s.vary=[...s.vary]
  validateScene(s)
  if (s.vary.every(k=>k==='room')&&s.count>(s.family==='mixed'?benchFamilies.length:1)*(s.vary.length?rooms.length:1))
    throw RangeError('Choose a measurement to vary or ask for fewer tests.')
  return s
}

function margins(m) {
  // The fingers move down to Z=10, below every permitted top face. Only
  // planar separation matters. Finger centres sit 6 mm outside the opening.
  const center=m.open/2+6
  const gap=side=>Math.max(Math.abs(m.bx-(m.x+side*center))-26,Math.abs(m.by)-36)
  const a=m.roll*rad
  return {
    fit:round((m.open-m.width)/2-Math.abs(m.x)),
    collision:round(Math.min(gap(-1),gap(1))),
    right:round(-m.bx*Math.cos(a)-m.by*Math.sin(a)),
    higher:round(m.height-m.bh)
  }
}

function prompt(m) {
  const jaws='The jaws open '+m.open+' mm along X, centered at X='+m.x+' mm and Y=0. '
  const fit='Orange A is '+m.width+' mm wide, centered at X=0. An exact fit counts. '
  const post='Teal B has a 40 × 40 mm footprint centered at ('+m.bx+', '+m.by+') mm. Each finger extends 12 mm outward from its inner face and spans Y from −16 to +16 mm. The fingers descend to 10 mm above the bench, below the top of B. Touching B counts as contact. '
  return {
    pick:'Can both fingers descend around orange A without touching teal B? '+jaws+fit+post+'Check only the open fingers during descent. Reply YES or NO.',
    fit:'Does orange A fit fully between the open fingers? '+jaws+fit+'Ignore teal B. Reply YES or NO.',
    collision:'Does either descending finger touch teal B? '+jaws+post+'Ignore orange A. Reply YES or NO.',
    right:'Which part center is farther right in the downward wrist view? Reply A for orange, B for teal, or TIE if the difference is at most 1 mm.',
    higher:'Which top face is higher above the workbench? Reply A for orange, B for teal, or TIE if the difference is at most 1 mm.'
  }[m.family]
}

function solve(family,d) {
  if (family==='right'||family==='higher') return d[family]>1?'A':d[family]<-1?'B':'TIE'
  const hit=d.collision<=0, fits=d.fit>=0
  return (family==='collision'?hit:family==='fit'?fits:fits&&!hit)?'YES':'NO'
}

// Opaque content-based IDs keep labels and generation order out of filenames.
function identity(m) {
  const s=JSON.stringify([m.family,m.room,...keys.map(k=>m[k])])
  let a=2166136261,b=2246822519
  for (let i=0;i<s.length;i++){
    a=Math.imul(a^s.charCodeAt(i),16777619)
    b=Math.imul(b^s.charCodeAt(i),3266489917)
  }
  return 'v'+[a,b].map(n=>(n>>>0).toString(16).padStart(8,'0')).join('')
}

// Cross-check by comparing opposing interval endpoints, without using the
// solver's finger-centre distances. Rotate a displacement in polar coordinates
// independently of the camera basis used by the primary projection.
function audit(m) {
  const l=m.x-m.open/2,r=m.x+m.open/2
  const a0=-m.width/2,a1=m.width/2
  const b0=m.bx-20,b1=m.bx+20
  const gapY=Math.max(-16-(m.by+20),m.by-20-16)
  const separation=(lo,hi)=>Math.max(lo-b1,b0-hi,gapY)
  const d={
    fit:round(Math.min(a0-l,r-a1)),
    collision:round(Math.min(separation(l-12,l),separation(r,r+12))),
    right:round(Math.hypot(m.bx,m.by)*Math.cos(Math.atan2(-m.by,-m.bx)-m.roll*rad)),
    higher:round(m.height-m.bh)
  }
  if (!m.margins||Object.keys(d).some(k=>!Number.isFinite(m.margins[k])||
    (k==='right'?Math.abs(d[k]-m.margins[k])>1.1e-8:d[k]!==m.margins[k]))) return false
  if (m.family==='higher'||m.family==='right') {
    const offset=m.family==='right'?d.right:round((m.height/2+m.height/2)-(m.bh/2+m.bh/2))
    return Math.abs(offset)<=1?'TIE':offset<0?'B':'A'
  }
  const intersects=(lo,hi)=>lo<=b1+1e-9 && hi>=b0-1e-9 && m.by+20>=-16 && m.by-20<=16
  const collision=m.bh>=10 && (intersects(l-12,l)||intersects(r,r+12))
  const contained=a0>=l-1e-9&&a1<=r+1e-9
  if (m.family==='fit') return contained?'YES':'NO'
  if (m.family==='collision') return collision?'YES':'NO'
  return !contained||collision?'NO':'YES'
}

export function verifyBench(row) {
  try {
    const m=row.meta
    if (!benchFamilies.includes(m.family)) return false
    validateScene(m)
    const reference=audit(m)
    return !!reference&&row.answer===reference&&row.question===prompt(m)&&row.id===identity(m)
  } catch {return false}
}

function sample(s,index,attempt) {
  const family=s.family==='mixed'?benchFamilies[index%benchFamilies.length]:s.family
  const m={family,room:s.room}
  for (const key of keys) m[key]=s[key]
  // Preserve the user's exact setup as the first question.
  if (!index) return m
  let state=(s.seed^Math.imul(index+500*attempt,0x9e3779b1))>>>0
  function random(){
    state=(state+0x6d2b79f5)>>>0
    let z=Math.imul(state^(state>>>15),state|1)
    z^=z+Math.imul(z^(z>>>7),z|61)
    return ((z^(z>>>14))>>>0)/4294967296
  }
  const draw=(lo,hi)=>Math.round((lo+random()*(hi-lo))*10)/10
  const varies=k=>s.vary.includes(k)
  for(const key of keys) if(varies(key))m[key]=draw(...benchBounds[key])
  if (varies('room')) m.room=rooms[Math.floor(random()*rooms.length)]
  // Include both generous and marginal fits, and deliberately explore
  // potential contact corridors. The label always comes from geometry.
  if (varies('x') && random()<.72) m.x=draw(-7,7)
  if (varies('open') && random()<.72) {
    const target=m.width+Math.abs(m.x)*2+draw(-12,38)
    if (inside(target,...benchBounds.open))m.open=+target.toFixed(1)
  }
  if (varies('bx')&&random()<.55) {
    const side=random()<.5?-1:1
    const candidate=m.x+side*(m.open/2+draw(12,36))
    if (inside(candidate,...benchBounds.bx))m.bx=+candidate.toFixed(1)
  }
  if (varies('by')&&random()<.65) m.by=draw(-38,38)
  return m
}

export function makeBench(input={}) {
  const spec=settings(input),rows=[],seen=new Set()
  const stats={attempted:0,rejected:0,reasons:{overlap:0,duplicate:0}}
  for (let index=0;index<spec.count;index++) {
    for(let attempt=0;attempt<512;attempt++){
      const m=sample(spec,index,attempt)
      stats.attempted++
      const id=identity(m)
      if (overlap(m)) stats.reasons.overlap++
      else if (seen.has(id)) stats.reasons.duplicate++
      else {
        m.margins=margins(m)
        const row={id,meta:m,question:prompt(m),answer:solve(m.family,m.margins)}
        if (!verifyBench(row)) throw Error('The independent geometry check failed.')
        seen.add(id)
        rows.push(row)
        break
      }
      stats.rejected++
    }
    if (rows.length<=index) throw RangeError('Only '+rows.length+' distinct layouts found. Vary more measurements or reduce the batch size.')
  }
  return {spec,rows,stats}
}
