// Render the two studies separately. The original batches use different protocols.
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {score} from './score.mjs'

const root=new URL('../../',import.meta.url)
const source=readFileSync(new URL('release/camera-benchmark.js',root),'utf8')
const camera=JSON.parse(source.match(/^const cameraBenchmark=(.*);$/m)[1])
const names={
  'gemini-3-flash-preview':'Gemini 3 Flash',
  'gemini-3.1-pro-preview':'Gemini 3.1 Pro',
  'claude-sonnet-5-5':'Claude Sonnet 5.5',
  'claude-sonnet-4-6':'Claude Sonnet 4.6',
  'claude-opus-4-6':'Claude Opus 4.6',
  'claude-haiku-4-5-20251001':'Claude Haiku 4.5',
  'claude-haiku-5-5':'Claude Haiku 5.5',
  'gpt-6.3-astra':'GPT-6.3 Astra',
  'gpt-6.2-astra':'GPT-6.2 Astra',
  'gpt-6.1-terra':'GPT-6.1 Terra'
}
const ink='#112d39',dim='#47636e',teal='#006e61'
const palette=[
  [1,'#096c5d','#ffffff','100%'],
  [.8,'#bce7da','#0b4a40','80 to <100%'],
  [.6,'#f9e1c6','#763c1e','60 to <80%'],
  [0,'#a24126','#ffffff','<60%']
]
const escape=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const box=(x,y,w,h,c,r=0)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+c+'"/>'
const text=(x,y,s,size=22,color=ink,weight=400,align='start')=>'<text x="'+x+'" y="'+y+'" fill="'+color+'" font-size="'+size+'" font-weight="'+weight+'" text-anchor="'+align+'">'+escape(s)+'</text>'

function render({file,title,summary,study,cols,rows,notes,direct=false}){
  const width=direct?152:190, start=direct?454:378, step=direct?74:66
  const svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900" role="img" font-family="Arial, sans-serif">',
    '<title>'+escape(title)+'</title><desc>'+escape([summary,...notes].join(' '))+'</desc>',
    box(0,0,1600,900,'white'),text(60,55,'PHYSIOLOGIC–3D     /     '+study,20,teal,700),
    text(60,124,title,49,ink,700),text(60,173,summary,26,dim),
    text(60,238,'Model',21,dim,700)]
  if(direct)svg.push(text(296,238,'Order',21,dim,700))
  cols.forEach((name,j)=>svg.push(text(start+width*(j+.5),238,name,21,dim,700,'middle')))
  rows.forEach(({name,order,cells},i)=>{
    assert.ok(name)
    assert.equal(cells.length,cols.length)
    const y=257+i*step+(direct?Math.floor(i/2)*10:0)
    svg.push(text(60,y+step/2+8,name,24,ink,700))
    if(order)svg.push(text(296,y+step/2+8,order,22,dim))
    cells.forEach(({hits,n},j)=>{
      assert.ok(Number.isInteger(n)&&Number.isInteger(hits)&&hits>=0&&hits<=n)
      const [,bg,fg]=n?palette.find(([cut])=>hits/n>=cut):[0,'#edf0f1',dim]
      const label=n?hits+'/'+n:'N/A'
      const x=start+j*width
      svg.push('<g><title>'+escape([name,order,cols[j],label].filter(Boolean).join(' · '))+'</title>',
        box(x+4,y+3,width-8,step-6,bg,6),text(x+width/2,y+step/2+9,label,26,fg,700,'middle'),'</g>')
    })
  })
  svg.push(text(60,770,'Correct / tested',21,ink,700))
  palette.forEach(([,bg,,label],i)=>{
    const x=310+235*i
    svg.push(box(x,751,28,22,bg,4),text(x+39,770,label,21,dim))
  })
  svg.push(text(1260,770,'N/A = no trials',20,dim),box(60,794,1480,1,'#cededc'),
    text(60,832,notes[0],21,dim),text(60,864,notes[1],21,dim),'</svg>')
  writeFileSync(new URL('site/findings/'+file+'.svg',root),svg.join('\n')+'\n')
}

const rows=[...camera.models].sort((a,b)=>b.accuracy.hits-a.accuracy.hits).map(m=>{
  const routes=['wrist_horizontal_order','world_height_order','occluded_world_height_order'].map(k=>m.byRoute.find(r=>r.route===k))
  assert.equal(routes.reduce((a,r)=>a+r.hits,0),m.accuracy.hits)
  assert.equal(routes.reduce((a,r)=>a+r.n,0),70)
  return {name:names[m.id],cells:[...routes,m.revise,m.preserve,m.sets]}
})
assert.equal(rows.length,7)
for(const name of ['Claude Sonnet 4.6','Claude Opus 4.6']){
  assert.deepEqual(rows.find(m=>m.name===name).cells.slice(0,2).map(r=>[r.hits,r.n]),[[45,45],[10,15]])
}
render({file:'camera-skills',title:'A perfect wrist score can hide height errors',
  summary:'Sonnet 4.6 and Opus 4.6 each got all 45 wrist views right but missed 5 of 15 height comparisons.',
  study:'CAMERA STUDY     /     70 SCENES     /     SEED 2026',
  cols:['Wrist order','Height','Hidden','Revise','Preserve','Full sets'],rows,
  notes:['Revise and preserve include only correct originals. Full sets require a correct original, physical change and relit view.',
    'Hidden measures correct abstention. Two missing Sonnet 5.5 replies count as misses. The columns overlap.']})

const first=score('stress'),second=score('stress',true)
const tasks=['loom','bus','clamp','clearance','holes']
const pairs=first.models.flatMap(m=>[first,second].map(b=>{
  const run=b.models.find(r=>r.model===m.model)
  const cells=tasks.map(k=>run.tasks[k])
  assert.equal(cells.reduce((a,r)=>a+r.hits,0),run.hits)
  return {name:names[m.model],order:b.order==='forward'?'Forward':'Reverse',cells:[...cells,run,{hits:run.complete,n:run.sets}]}
}))
assert.deepEqual(pairs.filter(m=>m.name==='GPT-6.3 Astra').map(m=>m.cells.map(c=>c.hits)),[[3,3,1,3,3,13,4],[3,0,3,3,3,12,4]])
render({file:'gpt-skills',direct:true,title:'GPT-6.3 Astra missed different cables on each pass',
  summary:'Its two first-pass errors came from Cable 3. On the repeat, it missed all three Cable 2 views and solved Cable 3.',
  study:'DIRECT AGENTS     /     15 DIAGRAMS     /     TWO PASSES',
  cols:['Cable 1','Cable 2','Cable 3','Clearance','Hole count','All images','Full sets'],rows:pairs,
  notes:['Each task has three related images. Full sets require all three correct. Cable 3 includes one hidden connection that requires abstention.',
    'The repeat used a fresh agent and reversed the same 15 images. Both factors changed together, so the cause of the difference is unknown.']})
