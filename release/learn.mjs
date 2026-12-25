import {preset, tasks} from './engine.mjs'

const config = {initial: 32, pool: 240, holdout: 120, folds: 4, epochs: 180, rate: .22, l2: .015}
const features = ['robot side', 'wall fraction', 'anchor separation', 'fewest free sides',
  'mean free sides', 'peak column fill', 'walls in anchor band', 'side × wall fraction']
const bands = ['Light', 'Medium', 'Dense']
const bin = w => w.walls.length < 21 ? 0 : w.walls.length < 42 ? 1 : 2

// Features see only the input grid. Count free edges of the two footprints locally.
export function observe({robot:r, walls, start, goal, width, height}) {
  const fill = walls.length / (width*height)
  const columns = Array(width).fill(0)
  const low = Math.min(start[1], goal[1]), high = Math.max(start[1], goal[1])+r-1
  let band = 0
  for (const [x,y] of walls) {
    columns[x]++
    if (y >= low && y <= high) band++
  }
  function free([x,y]) {
    return [[x-1,y,1,r],[x+r,y,1,r],[x,y-1,r,1],[x,y+r,r,1]].filter(([a,b,w,h]) =>
      a >= 0 && b >= 0 && a+w <= width && b+h <= height &&
      !walls.some(([i,j]) => i >= a && i < a+w && j >= b && j < b+h)).length
  }
  const a = free(start), b = free(goal)
  return [r, fill, Math.abs(goal[0]-start[0])+Math.abs(goal[1]-start[1]),
    Math.min(a,b), (a+b)/2, Math.max(...columns)/height, band/(width*(high-low+1)), r*fill]
}

export function sample(seed) {
  let state = seed
  const rand = () => (state = (Math.imul(state,1664525)+1013904223) >>> 0) / 4294967296
  const seen = new Set(), base = preset('blank')
  const {width,height} = base
  function draw(count) {
    const groups = []
    while (groups.length < count) {
      const start = [1, Math.floor(rand()*(height-1))], goal = [width-3, Math.floor(rand()*(height-1))]
      const p = .04 + rand()*.42, walls = []
      for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
        if ([start,goal].some(([a,b])=>x>=a && x<a+2 && y>=b && y<b+2)) continue
        if (rand()<p) walls.push([x,y])
      }
      const key = JSON.stringify(walls) // row-major, fixed dimensions
      if (seen.has(key)) continue
      seen.add(key)
      const layout = seed+'-L'+seen.size
      const rows = [1,2].map(robot => {
        const world = {...base, walls, start, goal, robot}
        return {world,layout,id:layout+'-'+robot,x:observe(world)}
      })
      groups.push({layout,rows,band:bin(rows[0].world)})
    }
    return groups
  }
  return {initial:draw(config.initial), pool:draw(config.pool), holdout:draw(config.holdout)}
}

function label(groups) {
  return groups.flatMap(group => group.rows.map(row => {
    const task = tasks(row.world).find(t => t.family === 'route')
    if (!task.verified) throw Error('Route check failed on '+row.id)
    return {...row,y:Number(task.answer==='yes'),band:group.band}
  }))
}

const mean = a => a.reduce((sum,x)=>sum+x,0)/a.length
const sigmoid = (w,x) => 1/(1+Math.exp(-x.reduce((sum,v,i)=>sum+v*w[i],0)))
const standardize = (m,x) => [1,...m.indices.map((j,i)=>(x[j]-m.center[i])/m.scale[i])]
export const predict = (m,x) => sigmoid(m.weights,standardize(m,x))

// Full batch logistic regression, intercept unpenalized. Fit scaling per training fold.
function fit(rows,indices=features.map((_,i)=>i)) {
  const center = indices.map(j=>mean(rows.map(r=>r.x[j])))
  const scale = indices.map((j,i)=>Math.sqrt(mean(rows.map(r=>(r.x[j]-center[i])**2))) || 1)
  const weights = Array(indices.length+1).fill(0)
  const model = {indices,center,scale,weights}
  const inputs = rows.map(r=>standardize(model,r.x))
  for (let e=0;e<config.epochs;e++) {
    const gradient = weights.map((w,j)=>j ? config.l2*w : 0)
    for (let i=0;i<rows.length;i++) {
      const error = (sigmoid(weights,inputs[i])-rows[i].y)/rows.length
      for (let j=0;j<weights.length;j++) gradient[j] += error*inputs[i][j]
    }
    for (let j=0;j<weights.length;j++) weights[j] -= config.rate*gradient[j]
  }
  return model
}

const wrong = (p,y) => Number(p>=.5) !== y
function diagnose(initial) {
  const stats = bands.map(name=>({name,errors:0,n:0}))
  for (let k=0;k<config.folds;k++) {
    const inFold = i => Math.floor(i/2)%config.folds === k
    const model = fit(initial.filter((r,i)=>!inFold(i)))
    initial.forEach(({x,y,band},i)=>{
      if (!inFold(i)) return
      stats[band].n++
      if (wrong(predict(model,x),y)) stats[band].errors++
    })
  }
  return stats
}

// No labels exist in the pool at selection time. Stable ties preserve draw order.
export function selectGroups(pool,model,stats,budget) {
  function priority({band,rows}) {
    const {errors,n} = stats[band]
    const uncertainty = Math.max(...rows.map(r=>1-2*Math.abs(.5-predict(model,r.x))))
    return (errors+1)/(n+2) + .5*uncertainty
  }
  return pool.map(g=>({g,rank:priority(g)})).sort((a,b)=>b.rank-a.rank).slice(0,budget).map(r=>r.g)
}

export function evaluate(y,scores) {
  const yes = scores.filter((_,i)=>y[i]), no = scores.filter((_,i)=>!y[i])
  let wins = 0
  for (const a of yes) for (const b of no) wins += a===b ? .5 : Number(a>b)
  const errors = scores.map((s,i)=>wrong(s,y[i]))
  return {auc:yes.length && no.length ? wins/(yes.length*no.length) : null,
    accuracy:mean(errors.map(e=>Number(!e))),pairAccuracy:mean(errors.filter((_,i)=>i%2===0)
      .map((e,i)=>Number(!e && !errors[2*i+1])))}
}

export function experiment(seed=42,budget=24) {
  if (!Number.isInteger(seed) || seed<0 || seed>4294967295) throw Error('Choose a whole seed from 0 to 4294967295.')
  if (!Number.isInteger(budget) || budget<1 || budget>config.pool) throw Error('Invalid number of added layouts.')
  const split = sample(seed)
  const initial = label(split.initial), stats = diagnose(initial), before = fit(initial)
  const random = split.pool.slice(0,budget)
  const targeted = selectGroups(split.pool,before,stats,budget)
  const updated = initial.concat(label(targeted))
  const models = {before, random:fit(initial.concat(label(random))), score:fit(updated),
    robotOnly:fit(updated,[0]), densityOnly:fit(updated,[1])}
  const holdout = label(split.holdout)
  const predictions = holdout.map(({id,layout,y,x,world,band})=>({
    id,layout,label:y?'yes':'no', ...Object.fromEntries(Object.entries(models).map(([k,m])=>[k,predict(m,x)])),
    robot:world.robot,walls:world.walls.length,band:bands[band],world
  }))
  const metrics = Object.fromEntries(Object.keys(models).map(k=>
    [k,evaluate(holdout.map(r=>r.y),predictions.map(r=>r[k]))]))
  const ids = groups => groups.map(g=>g.layout)
  const layouts = {initial:ids(split.initial),targeted:ids(targeted),random:ids(random),holdout:ids(split.holdout)}
  stats.forEach((b,i)=>{
    b.targeted = targeted.filter(g=>g.band===i).length
    b.random = random.filter(g=>g.band===i).length
  })
  return {recipe:{format:'route-learning-v1',seed,budget,config,features,models,metrics,stats,layouts,
    positive:'yes',threshold:.5,score:'targeted',task:'route'},predictions}
}
