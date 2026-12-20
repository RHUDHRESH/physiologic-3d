import {writeFileSync} from 'node:fs'
import {experiment} from './learn.mjs'

const rows = Array.from({length:20},(_,seed)=>{
  const {metrics} = experiment(seed,24).recipe
  const row = {seed}
  for (const [key,values] of Object.entries(metrics)) {
    for (const [metric,v] of Object.entries(values)) {
      if (v===null) throw Error('Metric undefined on seed '+seed)
      row[key+'_'+metric] = v
    }
  }
  return row
})
const keys = Object.keys(rows[0])
const csv = [keys.join(','),...rows.map(r=>keys.map(k=>r[k]).join(','))].join('\n')+'\n'
writeFileSync(new URL('learn-seeds.csv',import.meta.url),csv)
const mean = a => a.reduce((s,x)=>s+x,0)/a.length
const sd = a => Math.sqrt(a.reduce((s,x)=>s+(x-mean(a))**2,0)/(a.length-1))
for (const name of keys.slice(1)) {
  const a = rows.map(r=>r[name])
  console.log(name,mean(a).toFixed(6),sd(a).toFixed(6))
}
for (const metric of ['auc','accuracy','pairAccuracy']) {
  for (const control of ['before','random']) {
    const d = rows.map(r=>r['score_'+metric]-r[control+'_'+metric])
    console.log(metric,'targeted vs',control,'mean',mean(d),'sd',sd(d),
      'wins',d.filter(x=>x>0).length,'ties',d.filter(x=>x===0).length,'losses',d.filter(x=>x<0).length)
  }
}
