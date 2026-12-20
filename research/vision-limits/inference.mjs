// Retrospective test-time voting on the archived seed-42 camera experiment.
import {readFileSync, writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {parseTrial} from '../../release/vision-audit.mjs'

const url=path=>new URL('../../'+path,import.meta.url)
const read=path=>readFileSync(url(path),'utf8')
const write=(ext,text)=>writeFileSync(url('site/findings/inference.'+ext),text)
const models=[
  ['sonnet46','claude-sonnet-4-6','Claude Sonnet 4.6',33],
  ['haiku45','claude-haiku-4-5-20251001','Claude Haiku 4.5',23]
]
// No answer key or correctness fields enter the decision. Set iteration retains
// shift order, so tied plurality labels resolve to the first such label seen.
function vote(replies){
  const count=x=>replies.filter(y=>x===y).length
  const max=Math.max(...replies.map(count))
  const winners=[...new Set(replies.filter(x=>count(x)===max))]
  return {choice:winners[0],tie:winners.length>1}
}
assert.deepEqual(vote(['B','A','A','B']),{choice:'B',tie:true})
assert.deepEqual(vote(['B','A','A','CANNOT_DETERMINE']),{choice:'A',tie:false})

const csv=['model,case_id,reference,shift_0,shift_1,shift_2,shift_3,vote,plurality_tie,first_correct,vote_correct,all_four_correct,corrected,regressed']
const referenceIds=JSON.parse(read('site/evidence/workspace.json')).cases.map(c=>c.case_id).sort()
assert.equal(referenceIds.length,40)
const summaries=models.map(([folder,id,name,expected])=>{
  const raw=read('results/frontier_claude_'+folder+'_40case/predictions.jsonl')
    .trim().split(/\r?\n/).map(JSON.parse).filter(r=>r.condition==='visual')
  const groups=Object.groupBy(raw,r=>r.case_id)
  assert.deepEqual(Object.keys(groups).sort(),referenceIds)
  const stats={first:0,voted:0,robust:0,ties:0,corrected:0,regressed:0}
  for(const key of referenceIds){
    const group=groups[key].sort((a,b)=>a.shift-b.shift)
    assert.deepEqual(group.map(r=>r.shift),[0,1,2,3])
    const replies=group.map(r=>{
      assert.equal(r.model,id)
      const parsed=parseTrial(r.raw_response,r.shift,true)
      assert.ok(parsed,'Unexpected invalid response in '+id+' '+key)
      return parsed.reply
    })
    const {choice,tie}=vote(replies)
    const task=JSON.parse(read('results/proof_seed42_release/'+key+'/task.json'))
    assert.equal(task.case_id,key)
    const ref=task.choices[task.answer_index]
    const first=Number(replies[0]===ref), voted=Number(choice===ref)
    const robust=Number(replies.every(reply=>reply===ref))
    const corrected=Number(voted>first), regressed=Number(voted<first)
    const result={first,voted,robust,ties:Number(tie),corrected,regressed}
    for(const k of Object.keys(stats))stats[k]+=result[k]
    csv.push([id,key,ref,...replies,choice,Number(tie),first,voted,robust,corrected,regressed].join(','))
  }
  assert.equal(stats.first,expected)
  assert.equal(stats.first+stats.corrected-stats.regressed,stats.voted)
  return {name,...stats}
})
console.table(summaries)
write('csv',csv.join('\n')+'\n')

const ink='#132e38',teal='#007360',rust='#a44224',dim='#47616b',line='#dce7e7'
const rect=(x,y,w,h,fill)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+fill+'"/>'
const text=(x,y,s,size=22,weight=400,color=ink,align='start')=>
  '<text x="'+x+'" y="'+y+'" font-size="'+size+'" fill="'+color+'" font-weight="'+weight+'" text-anchor="'+align+'">'+s+'</text>'
const blocks=[
  rect(0,0,1600,900,'white'),
  text(64,58,'PHYSIOLOGIC-3D    /    INFERENCE REPLAY     •     SEED 42',21,700,teal),
  text(64,126,'Voting corrected three Haiku answers and none for Sonnet',49,700),
  text(64,177,'Each model saw the same 40 scenes in four option orders. We compared the first answer with a vote across all four.',25,400,dim),
  rect(64,215,1472,2,line),
  text(64,266,'CORRECT SCENES OUT OF 40',20,700,dim),
  text(1090,266,'ORDER SENSITIVITY',20,700,dim)
]
const left=252,width=680
for(const [i,r] of summaries.entries()){
  const y=330+212*i
  blocks.push(text(64,y,r.name,31,700))
  for(const [j,[label,n,color]] of [['First order',r.first,ink],['Four votes',r.voted,teal]].entries()){
    const top=y+28+j*52
    blocks.push(text(64,top+24,label,23),rect(left,top,width,29,'#edf2f2'),rect(left,top,width*n/40,29,color),text(1025,top+24,n+'/40',26,700,color,'end'))
  }
  blocks.push(text(1090,y,r.robust+'/40 right in every order',25,700),
    text(1090,y+47,r.ties+' tied votes',23,400,dim),
    text(1090,y+89,r.corrected+' corrected',24,700,teal),
    text(1285,y+89,r.regressed+' regressed',24,700,rust),
    rect(64,y+152,1472,2,line))
}
blocks.push(text(64,748,'Four inferences per scene instead of one. The replay uses 160 archived replies per model.',25,700),
  text(64,794,'We removed one optional Markdown fence, decoded each rotation and chose the most frequent semantic answer.',23,400,dim),
  text(64,832,'Ties went to the earliest tied answer in rotation order. Each result uses 12 related triplets and four hidden scenes.',23,400,dim),
  text(64,870,'The observed gain needs a fresh test. This replay does not estimate billing or latency.',23,400,dim))
write('svg','<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" width="1600" height="900" font-family="Arial, sans-serif" role="img"><title>Claude camera response voting on 40 scenes</title>\n'+blocks.join('\n')+'\n</svg>\n')
