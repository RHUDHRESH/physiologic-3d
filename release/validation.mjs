import { families, validate } from './engine.mjs';
import { inspectQuality } from './quality.mjs';
import { plan } from './delivery.mjs';

const same = (a,b) => JSON.stringify(a) === JSON.stringify(b)
const params = w => [w.width,w.height,w.robot,w.cell,w.start,w.goal,w.pallet]
const layout = w => w.walls.map(([x,y])=>y*w.width+x).sort((a,b)=>a-b)
const yesNo = b => b ? 'yes' : 'no'

// Independent of engine.tasks, its occupancy tables and the stored verification flags.
// Scan each rectangle directly. Search successive distance layers and try square
// sizes in increasing order until the first impossible size.
function solve(w, wanted) {
  const {width:n,height:h,start:[sx,sy],goal:[gx,gy],robot,pallet:[a,b]} = w
  const walls = new Uint8Array(n*h)
  for (const [x,y] of w.walls) walls[y*n+x]=1
  function fits(x,y,width,height) {
    if(x<0 || y<0 || x+width>n || y+height>h) return false
    for(let j=y;j<y+height;j++) for(let i=x;i<x+width;i++) if(walls[j*n+i]) return false
    return true
  }
  function distance(side) {
    if(!fits(sx,sy,side,side) || !fits(gx,gy,side,side)) return -1
    const seen = walls.slice()
    let frontier=[sy*n+sx]
    seen[frontier[0]]=1
    for(let d=0;frontier.length;d++) {
      const next=[]
      function step(x,y) {
        const k=y*n+x
        if(seen[k] || !fits(x,y,side,side)) return
        seen[k]=1
        next.push(k)
      }
      for(const k of frontier) {
        if(k===gy*n+gx) return d
        const x=k%n, y=Math.floor(k/n)
        step(x+1,y); step(x-1,y); step(x,y+1); step(x,y-1)
      }
      frontier=next
    }
    return -1
  }
  const answers={}
  if(wanted.has('route') || wanted.has('distance')) {
    const d=distance(robot)
    answers.route=yesNo(d>=0)
    answers.distance=d<0?'impossible':String(d*Math.round(w.cell*1000)/1000)
  }
  if(wanted.has('sizing')) {
    let size=0
    while(distance(size+1)>=0) size++
    answers.sizing=String(size)
  }
  if(wanted.has('visibility')) {
    // Coordinates doubled for exact integer intersections, including tangencies.
    const x0=2*sx+robot, y0=2*sy+robot, x1=2*gx+robot, y1=2*gy+robot
    const cross=(x,y)=>(x-x0)*(y1-y0)-(y-y0)*(x1-x0)
    answers.visibility=yesNo(!w.walls.some(([i,j])=>{
      const x=i*2,y=j*2
      if(x>Math.max(x0,x1)||x+2<Math.min(x0,x1)||y>Math.max(y0,y1)||y+2<Math.min(y0,y1)) return false
      const corners=[cross(x,y),cross(x+2,y),cross(x,y+2),cross(x+2,y+2)]
      return Math.min(...corners)<=0 && Math.max(...corners)>=0
    }))
  }
  if(wanted.has('placement')) answers.placement=yesNo(fits(gx,gy,a,b))
  if(wanted.has('capacity')) {
    let count=0
    for(let x=0;x<n;x+=a) for(let y=0;y<h;y+=b) if(fits(x,y,a,b)) count++
    answers.capacity=String(count)
  }
  if(wanted.has('groups')) {
    // Count horizontal wall runs, merging runs that touch in consecutive rows.
    const labels=new Uint16Array(n*h)
    let groups=0
    for(let k=0;k<walls.length;k++) if(walls[k]) {
      const left=k%n?labels[k-1]:0, up=labels[k-n]||0
      if(!left&&!up) groups++
      if(left&&up&&left!==up) {
        groups--
        for(let j=k-n;j<k;j++) if(labels[j]===up) labels[j]=left
      }
      labels[k]=left||up||k+1
    }
    answers.groups=String(groups)
  }
  return answers
}

// Check the vector plan the delivery renderer actually emits. Recover scale
// from the floor instead of relying on a fixed pixel size or grid preset.
export function planMatches(w,svg) {
  const rects=[...svg.matchAll(/<rect [^>]+>/g)].map(m=>Object.fromEntries(
    [...m[0].matchAll(/([\w-]+)="([^"]+)"/g)].map(([,key,value])=>[key,value])))
  const s=Number(rects[1]?.width)/w.width
  if(!Number.isInteger(s)||s<1 || Number(rects[1]?.height)!==w.height*s || rects.length!==w.walls.length+4) return false
  const cells=new Set(w.walls.map(String))
  for(const r of rects.slice(2,-2)) {
    if(r.fill!=='#293e48'||+r.width!==s-2||+r.height!==s-2 || !cells.delete([(r.x-1)/s,(r.y-1)/s].join(','))) return false
  }
  const text=[...svg.matchAll(/<text [^>]+>([^<]+)<\/text>/g)].map(m=>m[1])
  const header=[w.width+' × '+w.height+' cells',w.cell+' m per cell','Robot '+w.robot+' × '+w.robot,'Pallet '+w.pallet.join(' × ')]
  const grid=[...svg.matchAll(/<path d="([^"]+)"/g)]
  if(grid.length!==1) return false
  const lines=new Set(grid[0][1].split('M').slice(1))
  for(let x=0;x<=w.width;x++) if(!lines.delete(x*s+' 0L'+x*s+' '+w.height*s)||x<w.width&&text[1+x]!==String(x)) return false
  for(let y=0;y<=w.height;y++) if(!lines.delete('0 '+y*s+'L'+w.width*s+' '+y*s)||y<w.height&&text[1+w.width+y]!==String(y)) return false
  return !lines.size && same(text[0]?.split(/\s+\/\s+/),header) && !cells.size && [w.start,w.goal].every(([x,y],i)=>{
    const r=rects.at(i-2)
    const cx=(x+.5)*s,cy=(y+.5)*s
    return +r.x===s*x+2 && +r.y===s*y+2 && +r.width===s*w.robot-4 && +r.height===s*w.robot-4 &&
      text.at(i-4)==='SG'[i] && svg.includes('<circle cx="'+cx+'" cy="'+cy+'"') &&
      svg.includes('<text x="'+cx+'" y="'+(cy+s*.13)+'"')
  })
}

function manifestMatches(run,spec,step) {
  const {recipe:r,rows}=run
  if(!Number.isInteger(r.count)||r.count<1||r.count>1000||!Object.hasOwn(families,r.family)||
    !['standard','targeted','counterfactual','multi','variation'].includes(r.mode)||
    !(typeof r.seed==='string'||Number.isFinite(r.seed))||validate(run.world).length) return false
  if(spec.world && (validate(spec.world).length||!same(params(spec.world),params(run.world))||!same(layout(spec.world),layout(run.world)))) return false
  if(r.editBudget!==undefined&&(!Number.isInteger(r.editBudget)||r.editBudget<1||r.editBudget>100)) return false
  for(const k of ['mode','family','seed','count','batch','editBudget']) if(spec[k]!==undefined&&spec[k]!==r[k]) return false
  if(spec.world && spec.editBudget!==r.editBudget) return false
  if(run.mode!==r.mode||run.family!==r.family||run.seed!==r.seed||run.requested!==r.count||
    !Number.isInteger(run.accepted)||run.accepted*step!==rows.length||rows.length>r.count*step||!Array.isArray(run.rejected)) return false
  if(['standard','multi','variation'].includes(r.mode) &&
    (!same(params(run.world),params(rows[0].world))||!same(layout(run.world),layout(rows[0].world)))) return false
  if(r.batches===undefined) return r.batch===undefined
  if(!Array.isArray(r.batches)||!Number.isInteger(r.batch)||r.batch<1||r.batch>1000||r.batches.length!==Math.ceil(r.count/r.batch)) return false
  let retained=0,rejected=0
  for(const [i,b] of r.batches.entries()) {
    if(b.index!==i+1 || b.requested!==Math.min(r.batch,r.count-i*r.batch) || !Number.isInteger(b.accepted) ||
      b.accepted<0||b.accepted>b.requested||!Number.isInteger(b.rejected)||b.rejected<0||
      !Array.isArray(b.sources)||!b.sources.length||b.sources.length>4) return false
    rejected+=b.rejected
    let size=0
    for(const [j,{recipe,keep}] of b.sources.entries()) {
      const seed=i||j?r.seed+'-b'+(i+1)+'-'+j:r.seed
      const remaining=b.requested-size/step
      const count=Math.min(1000,remaining+(i||j?Math.min(40,Math.ceil(remaining*.12)+1):0))
      if(recipe.seed!==seed||recipe.mode!==r.mode||recipe.family!==r.family||recipe.editBudget!==r.editBudget||
        recipe.count!==count||count<1||!Array.isArray(keep)||keep.length%step) return false
      for(const [k,index] of keep.entries()) {
        if(!Number.isInteger(index)||index<0||index>=recipe.count*step||(k&&index<=keep[k-1])||
          (step===2&&(index%2!==k%2||(k%2&&index!==keep[k-1]+1)))) return false
      }
      size+=keep.length
    }
    if(size!==b.accepted*step) return false
    retained+=size
  }
  return retained===rows.length && rejected===run.rejected.length
}

function toggled(row) {
  const {world,cell}=row
  if(!Array.isArray(cell)||cell.length!==2||!cell.every(Number.isInteger)) return null
  const walls=world.walls.filter(p=>!same(p,cell))
  if(walls.length===world.walls.length) walls.push(cell)
  const other={...world,walls}
  return validate(other).length?null:other
}

const remedies={
  'Order yield':'Regenerate with more editable floor cells or change the seed.',
  'Answer concentration':'Try targeted sampling for the dominant family and recheck the new run.',
  'Unique layouts':'Increase the grid size or reduce the requested count.',
  'Unique IDs':'Regenerate the run together so worlds, pairs and questions have separate IDs.',
  'Question coverage':'Restore the complete set of questions for each world.',
  'Independent verification':'Restore the original prompts, answers and verification flags from the recipe.'
}

export function validateRun(run, spec={}) {
  const checks=[], byFamily={}
  const add=(name,pass,detail,fix)=>checks.push({name,pass:!!pass,detail,fix:pass?'':fix})
  const report={version:1,ok:false,checks,byFamily,worlds:0,questions:0,matched:0,plans:0,
    method:'The separate solver scans raw cells. It uses distance layers for routes, increasing square sizes for clearance, exact corner tests for sight, row labels for groups and rectangle scans for pallets.',
    limits:'These checks cover discrete grid answers and the SVG preview. They do not decode PNGs, inspect final ZIP bytes, replay every seed, test model accuracy or establish real-world robot safety.'}
  try {
    const {recipe:r,rows}=run
    const paired=r.mode==='counterfactual', targeted=r.mode==='targeted'
    if(!Array.isArray(rows)||!rows.length||rows.length>2000) throw Error('Expected a nonempty set of up to 2,000 worlds.')
    report.worlds=rows.length
    const manifest=manifestMatches(run,spec,paired?2:1)
    add('Order and batch records',manifest,manifest?
      rows.length+' worlds match the order counts across '+(r.batches?.length??1)+' batches.':
      'The recipe, edit budget, source layout, retained rows or batch totals disagree.','Regenerate the complete order from its saved settings.')
    // Variation can clear new anchors. Targeted and paired searches can
    // move beyond the initial perturbation when seeking an answer change.
    const direct=['standard','multi'].includes(r.mode)
    const original=new Set(run.world.walls.map(String))
    let maxChanges=0
    let valid=0,changed=0
    const cases=[], errors=[]
    for(const [i,row] of rows.entries()) {
      const w=row.world
      const issue=validate(w)[0]
      if(issue||!Array.isArray(row.tasks)||!row.tasks.length||row.tasks.length>7) throw Error('World '+(i+1)+'. '+(issue||'Invalid question list.'))
      if(w.width===run.world.width && w.height===run.world.height && (r.mode==='variation'||same(params(w),params(run.world)))) valid++
      if(direct) {
        const shared=w.walls.reduce((n,p)=>n+Number(original.has(String(p))),0)
        maxChanges=Math.max(maxChanges,w.walls.length+original.size-2*shared)
      }
      if(planMatches(w,plan(w))) report.plans++
      const wanted=new Set(row.tasks.map(t=>t.family))
      const answers=solve(w,wanted)
      for(const t of row.tasks) {
        if(!Object.hasOwn(families,t.family)||typeof t.family!=='string') throw Error('Unknown family in world '+(i+1)+'.')
        const stats=byFamily[t.family]??={total:0,matched:0}
        stats.total++
        report.questions++
        if(answers[t.family]===t.answer) { report.matched++; stats.matched++ }
        else if(errors.length<3) errors.push('World '+(i+1)+' needs '+answers[t.family]+' for '+families[t.family].toLowerCase()+'.')
      }
      if(paired||targeted) {
        const before=changed
        const next=toggled(row)
        if(paired) {
          const mate=rows[i^1]
          if(next && mate && row.pairId===mate.pairId && same(row.cell,mate.cell) &&
            same(params(w),params(mate.world)) && same(layout(next),layout(mate.world)) &&
            row.tasks[0].answer!==mate.tasks[0].answer) changed++
        } else if(next && row.pairId===undefined && solve(next,wanted)[r.family]!==answers[r.family]) changed++
        if(changed===before&&cases.length<3) cases.push(i+1)
      } else if(row.pairId===undefined && row.cell===undefined) changed++
    }
    if(direct&&r.editBudget!==undefined) add('Wall edit budget',maxChanges<=r.editBudget,
      'Maximum wall changes from the source grid were '+maxChanges+' of '+r.editBudget+' allowed.',
      'Restore the original grid or regenerate this run with the intended wall edit budget.')
    add('Grid constraints',valid===rows.length,valid+'/'+rows.length+' worlds respect the order dimensions and allowed parameter changes.',
      'Restore the order’s anchors, scale, robot and pallet. Only variation mode can resample these settings.')
    add('Geometry recheck',report.matched===report.questions,report.matched+'/'+report.questions+' stored answers agree with a separate grid solver.'+
      (errors.length?' '+errors.join(' '):''),'Inspect the listed worlds and regenerate their answers from the original layout.')
    add('SVG plan integrity',report.plans===rows.length,report.plans+'/'+rows.length+' vector plans match the grid dimensions, legend, walls and footprints.',
      'Check the SVG renderer against the source worlds before exporting.')
    add(paired?'Counterfactual pairs':targeted?'Targeted edits':'Edit metadata',changed===rows.length,
      changed+'/'+rows.length+' worlds '+(paired?'belong to adjacent pairs with one declared wall change, fixed parameters and different answers.':
        targeted?'change answer when the marked cell is toggled.':'have no unexpected edit markers.')+(cases.length?' Check worlds '+cases.join(', ')+'.':''),
      'Regenerate complete units and retain each declared edit cell with its original world.')
    const quality=inspectQuality(run,spec)
    for(const check of quality.checks) add(check.name,check.pass,check.detail,remedies[check.name]||'Regenerate and recheck this run.')
    report.ok=checks.every(c=>c.pass)
  } catch(error) {
    add('Readable run',false,'Validation stopped. '+error.message,'Restore a complete run with its original recipe and regenerate missing data.')
  }
  return report
}
