const fs=require('node:fs'),assert=require('node:assert/strict');
const {JSDOM,VirtualConsole}=require('jsdom'),{Worker}=require('node:worker_threads');
const html=fs.readFileSync(__dirname+'/Classic.html','utf8');
const snooze=ms=>new Promise(r=>setTimeout(r,ms));
async function testDesk(workers){
 const errors=[],downloads=[],urls=new Map();
 const events=new VirtualConsole();events.on('jsdomError',e=>errors.push(e.message));
 const dom=new JSDOM(html,{url:'file:///demo/Classic.html',runScripts:'dangerously',virtualConsole:events,beforeParse(w){
  Object.assign(w,{TextEncoder,TextDecoder,structuredClone,Blob});
  w.URL.createObjectURL=b=>{const url='blob:'+urls.size;urls.set(url,b);return url};
  w.URL.revokeObjectURL=url=>urls.delete(url);
  w.HTMLAnchorElement.prototype.click=function(){downloads.push([this.download,urls.get(this.href)])};
  if(workers)w.Worker=class{
   constructor(url){
    this.ready=urls.get(url).text().then(src=>{
     this.w=new Worker("const {parentPort}=require('node:worker_threads');global.self=global;global.postMessage=(...a)=>parentPort.postMessage(...a);parentPort.on('message',data=>self.onmessage({data}));\n"+src,{eval:true});
     this.w.on('message',data=>this.onmessage({data}));this.w.on('error',e=>this.onerror(e))
    })
   }
   postMessage(d){this.ready.then(()=>this.w.postMessage(d))}
   terminate(){this.ready.then(()=>this.w.terminate())}
  }
 }});
 const w=dom.window,$=id=>w.document.getElementById(id),click=id=>$(id).click();
 async function wait(predicate){for(let i=0;i<300;i++){if(predicate())return;await snooze(25)}throw Error(String(predicate)+' '+$('notice').textContent+' '+errors)}
 const change=(id,v)=>{$(id).value=v;$(id).dispatchEvent(new w.Event('input',{bubbles:true}));$(id).dispatchEvent(new w.Event('change',{bubbles:true}))};
 try{
 assert.deepEqual(errors,[]);assert.ok($('machine').querySelector('svg'));assert.ok($('plan').querySelector('svg'));
 click('start');await wait(()=>$('badge').textContent==='Quality hold');
 assert.match($('hist').textContent,/91.0%/);assert.ok($('public').disabled);
 click('defect');assert.match($('caught').textContent,/99 of 100/);
 click('repair');await wait(()=>$('badge').textContent==='Passed');
 assert.match($('delta').textContent,/91.0%.*50.0%/);assert.ok(!$('public').disabled);
 for(const id of ['public','private']){click(id);await wait(()=>!$('start').disabled);assert.ok(downloads.at(-1)[1].size>100)}
 click('baseline');assert.match($('result').textContent,/50\/100/);assert.ok(!$('failures').hidden);
 click('failures');await wait(()=>!$('start').disabled);assert.match($('category').textContent,/Run 3/);
 change('versions','1');assert.match($('hist').textContent,/91.0%/);
 change('batch','25');change('mode','multi');change('maxMajority','100');click('start');await wait(()=>!$('start').disabled);
 assert.match($('stats').textContent,/700/);assert.equal($('events').textContent.match(/Batch /g).length,4);
 change('mode','standard');change('count','800');click('start');click('stop');await wait(()=>!$('start').disabled);
 assert.match($('notice').textContent,/Stopped/);
 click('reset');change('purpose','review');assert.equal($('format').value,'csv');click('save');assert.match(downloads.at(-1)[0],/recipe/);
 assert.deepEqual(errors,[]);
 console.log('Order workflow OK, workers =',workers)
 }finally{w.close()}
}
(async()=>{await testDesk(false);await testDesk(true)})().catch(e=>{console.error(e);process.exitCode=1})
