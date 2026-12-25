import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createRequire} from 'node:module'
const html=new URL('./Data.html',import.meta.url)
const src=readFileSync(html,'utf8')
const {parseData,rankCurve}=new Function(src.split('<script id="math">')[1].split('</script>')[0]+';return {parseData,rankCurve}')()
test('CSV quoted fields and JSON formats',()=>{
 assert.deepEqual(parseData('x.csv','id,note\r\n1,"a, ""b""\nc"\r\n'),[{id:'1',note:'a, "b"\nc'}])
 assert.deepEqual(parseData('x.json','{"rows":[{"id":8}]}'),[{id:8}])
 assert.deepEqual(parseData('x.jsonl','{"x":0}\n{"x":null}'),[{x:0},{x:null}])
 assert.throws(()=>parseData('x.csv','a,a\n1,2'))
})
test('tied ranks, invalid scores and average precision',()=>{
 const rank=data=>rankCurve(data.map(([y,x])=>({x,y})),'y','x','yes')
 const a=rank([['yes',1],['no',1],['no',null],['yes',' '],['',4]])
 assert.equal(a.auc,.5);assert.equal(a.ap,.5);assert.equal(a.points.length,2)
 assert.deepEqual([a.P,a.N],[1,1])
 assert.equal(rank([['no',1]]),null)
 assert.equal(rank([['yes',1],['no',0]]).auc,1)
 assert.equal(rank([['yes',1],['no',2]]).auc,0)
 const b=rank([['yes',4],['no',3],['yes',2],['no',1]])
 assert.equal(b.auc,.75);assert.ok(Math.abs(b.ap-5/6)<1e-10)
})
test('offline data controls',{skip:!process.argv.includes('--dom')},async()=>{
 const {JSDOM,VirtualConsole}=createRequire(import.meta.url)('jsdom')
 const errors=[],downloads=[],events=new VirtualConsole()
 events.on('jsdomError',e=>errors.push(e.message))
 const dom=new JSDOM(src,{url:html.href,runScripts:'dangerously',virtualConsole:events,beforeParse(w){
   w.Blob=Blob
   w.URL.createObjectURL=b=>{downloads.push(b);return 'blob:local'}
   w.HTMLAnchorElement.prototype.click=()=>{}
   w.confirm=()=>true
 }})
 try{
  const w=dom.window, $=id=>w.document.getElementById(id)
  assert.deepEqual(errors,[])
  assert.match($('count').textContent,/324/)
  console.log($('metric').textContent)
  assert.match($('metric').textContent,/AUC/)
  $('view').value='Heatmap';$('view').onchange()
  assert.equal($('plot').querySelectorAll('g').length,9)
  $('view').value='Histogram';$('view').onchange()
  $('plot').querySelector('rect[data-row]').dispatchEvent(new w.MouseEvent('click',{bubbles:true}))
  $('curve').value='Precision–recall';$('curve').onchange()
  assert.match($('metric').textContent,/AP/)
  $('slider').value='0';$('slider').oninput()
  $('saveCurve').click();assert.match(await downloads.pop().text(),/<svg/)
  w.openData(w.parseData('a.csv','label,score,name\n1,0.9,alpha\n0,0.4,beta'),'a.csv')
  $('notes').value='check';$('decision').value='Flagged';$('edit').querySelector('button').click()
  $('filter').value='Flagged';$('filter').onchange()
  assert.match($('count').textContent,/1 \/ 2/)
  $('export').click()
  const data=w.parseData('a.jsonl',await downloads.pop().text())
  assert.equal(data.length,2);assert.equal(data[0].review.notes,'check')
  assert.equal(data[0].record.name,'alpha')
  w.openData(data,'a.jsonl')
  assert.equal($('notes').value,'check')
  w.openData([{world:JSON.stringify({width:6,height:6,start:[0,0],goal:[2,2],robot:1,walls:[[1,1]]})}],'grid')
  assert.equal($('preview').querySelectorAll('rect').length,4)
  assert.deepEqual(errors,[])
 }finally{dom.window.close()}
})
test('offline data workflow',{skip:!process.argv.includes('--browser')},async()=>{
 const {chromium}=createRequire(import.meta.url)('playwright')
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH})
 try{
 const p=await browser.newPage(), errors=[]
 p.setDefaultTimeout(4000);p.on('pageerror',e=>errors.push(e.message))
 await p.goto(html.href)
 assert.deepEqual(errors,[])
 assert.match(await p.innerText('#count'),/324/)
 console.log(await p.innerText('#metric'))
 for(const width of [1440,1024,768,390]){
   await p.setViewportSize({width,height:850})
   assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth),'overflow '+width)
 }
 await p.selectOption('#view','Heatmap')
 assert.equal(await p.locator('#plot g').count(),9)
 await p.selectOption('#view','Histogram')
 await p.click('#plot rect[data-row]')
 await p.selectOption('#curve','Precision–recall')
 assert.match(await p.innerText('#metric'),/AP/)
 await p.locator('#file').setInputFiles({name:'check.csv',mimeType:'text/csv',buffer:Buffer.from('label,score,name\n1,0.9,alpha\n0,0.4,beta')})
 await p.waitForFunction(()=>document.querySelector('#count').innerText.startsWith('2 /'))
 await p.fill('#notes','check')
 await p.selectOption('#decision','Flagged')
 await p.click('#edit button')
 await p.selectOption('#filter','Flagged')
 assert.match(await p.innerText('#count'),/1 \/ 2/)
 const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#export')])
 const lines=readFileSync(await dl.path(),'utf8').trim().split('\n').map(s=>JSON.parse(s))
 assert.equal(lines.length,2);assert.equal(lines[0].review.notes,'check')
 assert.equal(lines[0].record.name,'alpha')
 assert.deepEqual(errors,[])
 }finally{await browser.close()}
})
