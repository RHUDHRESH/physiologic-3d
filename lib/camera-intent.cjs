// Shared by the browser and planner. Geometry counts never set the batch size.
function cameraIntent(text){
 const str=text.toLowerCase().replace(/\bvari?y?i?n?g\s+eights\b/g,'varying heights')
   .replace(/\bcylindrical markers?\b|\bcylinders?(?= on)/g,'cylinders')
   .replace(/\bboxes(?= on)/g,'cubes')
 const words='zero one two three four five six seven eight nine ten eleven twelve'.split(' ')
 const found={tasks:[]}
 for(const [,raw,noun] of str.matchAll(/\b(\d+(?:\.\d+)?|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[\s-]*(cam(?:era)?s?|views?|balls?|spheres?|cubes?|cylinders?|blocks?|markers?|cylindrical pillars?|box pillars?|pillars?|triplets?|sets?|scenes?|questions?)\b/g)){
  let n=words.includes(raw)?words.indexOf(raw):Number(raw)
  const field=noun.startsWith('block')?'blocks':/^(cam|view)/.test(noun)?'views':/^(ball|sphere|cube|marker|cylind|box|pillar)/.test(noun)?'objectCount':'count'
  if(/^(scene|question)/.test(noun))n/=3
  if(field==='blocks'&&(!Number.isInteger(n)||n<1||n>12))found.error='Choose 1–12 terrain blocks.'
  if(field==='views'&&(!Number.isInteger(n)||n<1||n>3))found.error='Choose one, two or three camera views.'
  if(field==='objectCount'&&![2,3].includes(n))found.error='Use two markers on two pillars, or three on three for height comparisons.'
  if(field==='count'&&(!Number.isInteger(n)||n<1||n>100))found.error='Use 1–100 triplets or 3–300 scenes in multiples of three.'
  if(found[field]!=null&&found[field]!==n)found.error=field==='objectCount'?'Each marker needs its own pillar. Please use matching counts.':'Give one value for the '+(field==='count'?'batch size.':'camera count.')
  found[field]=n
 }
 if(/\bcubes?\b/.test(str))found.markerShape='cube'
 if(/\b(?:cylindrical markers?|cylinder markers?|cylinders? on|discs? on)\b/.test(str))found.markerShape='cylinder'
 if(/\b(balls?|spheres?)\b/.test(str)&&!found.markerShape)found.markerShape='sphere'
 if(/\b(cones?|pyramids?|robots?|arms?|cars?|animals?|people|trees?|rings?|toruses?|drones?)\b/.test(str))found.error='Choose spheres, cubes or cylinders on pillars. Open Supported controls for the full list.'
 const ask=/\b(compare|comparing|which|find|tell|detect|choose|test|identify|pick|judge|decide|recognize|rank|select|predict|check|distinguish|measure|evaluate|determine)\b/.test(str)
 if(/\/height\b/.test(str)||ask&&/\b(height[s]?|higher|highest|taller|tallest|vertical|world z)\b/.test(str))found.tasks.push('height')
 if(/\/wrist\b|\bwrist (?:order|ordering|perspective)\b/.test(str)||ask&&/\b(right|rightmost|farthest right|farther right|horizontal)\b/.test(str))found.tasks.push('wrist')
 if(/\/width\b/.test(str)||ask&&/\b(widths?|wider|widest|thicker)\b/.test(str))found.tasks.push('width')
 if(/\/occlusion\b|\babstain\w*|\brefus\w*|\bcannot determine\b/.test(str)||ask&&/\b(hidden|occlu\w*|visibility|covered)\b/.test(str)){
  if(found.tasks.length===1&&found.tasks[0]==='height'&&!/\b(?:also|separate|both tasks)\b/.test(str))found.tasks=[]
  found.tasks.push('hidden')
 }
 if(found.tasks.length===1)found.task=found.tasks[0]
 if(found.tasks.length>1)found.error='One batch tests one decision. Split these goals into separate batches.'
 return found
}
module.exports=cameraIntent
