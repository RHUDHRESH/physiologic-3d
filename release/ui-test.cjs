// Dev-only. Set NODE_PATH to a directory containing jsdom. No dependency in the shipped application.
const {JSDOM,VirtualConsole}=require('jsdom');
const fs=require('node:fs'),assert=require('node:assert/strict');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const errors=[];
function open(name,search=''){
 const v=new VirtualConsole();
 v.on('jsdomError',e=>errors.push(e.message));v.on('error',e=>errors.push(String(e)));
 const dom=new JSDOM(fs.readFileSync(__dirname+'/'+name,'utf8'),{url:'file:///factory/'+name+search,runScripts:'dangerously',virtualConsole:v,pretendToBeVisual:true,beforeParse(w){
  Object.assign(w,{scrollTo(){},matchMedia:()=>({matches:true}),TextEncoder,TextDecoder,structuredClone,Response,Request,fetch:()=>{throw Error('Unexpected remote fetch')},WebAssembly:w.WebAssembly});
  w.URL.createObjectURL=()=> 'blob:test';
  w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.HTMLAnchorElement.prototype.click=()=>{};
 }});
 return {w:dom.window,$:id=>dom.window.document.getElementById(id),doc:dom.window.document};
}
async function until(fn){for(let i=0;i<160;i++){if(fn())return;await delay(50)}throw Error('Timeout '+String(fn)+' '+errors.join(',').slice(0,160))}
(async()=>{
 {
 const {w,$,doc}=open('Studio.html');
 await until(()=>$('board')?.children.length);
 const change=(id,value)=>{$(id).value=value;$(id).dispatchEvent(new w.Event('change',{bubbles:true}))};
 $('flip').click();assert.ok($('change').textContent);$('undo').click();
 change('preset','assembly');change('policy','planned');change('speed','12');$('simulate').click();
 await until(()=>!$('simulate').disabled);
 console.log('Inline WASM', $('motionResult').textContent);
 assert.match($('motionResult').textContent,/0\.82/);
 w.location.hash='#factory';await delay(25);
 change('mode','multi');change('count','100');$('generate').click();
 await until(()=>!$('inspect').hidden);
 assert.match(doc.body.textContent,/700/);
 for(const id of ['public','private']){$(id).click();await until(()=>$('downloadNote').textContent.includes('.zip'));}
 w.close();
 }
 {
 const {w,$}=open('Studio.html','?view=evaluation');
 await until(()=>$('scores')?.children.length);
 $('lot').click();await until(()=>$('info').textContent.includes('10,080'));
 assert.equal($('scores').children.length,7);$('report').click();$('local').click();
 assert.match($('scores').textContent,/91/);$('first').click();assert.match($('verdict').textContent,/verified/);
 $('refine').click();await until(()=>!$('more').hidden);console.log('Follow-up', $('targetresult').textContent);$('switch').click();await until(()=>$('info').textContent.includes('active'));assert.match($('source').textContent,/Targeted/);w.close();
 }
 {
 const {w,$}=open('Studio.html','?view=evidence');
 await until(()=>$('scenes')?.children.length);
 let checks=0;
 for(const [i,s] of [...$('scenes').children].entries()){
   s.click();
   for(let j=0;j<4;j++){
    $('order').value=String(j);$('order').dispatchEvent(new w.Event('change'));
    for(const [k,b] of [...$('choices').children].entries()){
     b.click();assert.equal($('grade').textContent.startsWith('Correct.'),(j+k)%4===(i===1?1:0));checks++;
    }
   }
   $('change').click();assert.equal($('check').textContent,'Key rejected');assert.ok($('choices').children[0].disabled);$('change').click();
 }
 console.log(checks,'grader combinations');w.close();
 }
 {
 const {w,$}=open('Studio.html','?view=perception');
 await until(()=>$('bars')?.children.length);
 $('request').click();assert.match($('decision').textContent,/Both views/);$('uncertain').click();$('rerun').click();assert.match($('stats').textContent,/matched all/);w.close();
 }
 {
 const {w,$,doc}=open('Stage.html');const active=()=>doc.querySelector('section:not([hidden])');
 assert.equal(active().querySelector('.result').style.visibility,'hidden');
 doc.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowLeft'}));assert.equal(active().querySelector('.result').style.visibility,'hidden');
 for(let i=0;i<3;i++){$('next').click();assert.equal(active().querySelector('.result').style.visibility,'visible');$('next').click()}
 for(let i=0;i<5;i++)$('next').click();
 for(const el of doc.querySelectorAll('.run')){el.click();await delay(60);assert.match($('verdict').textContent,/Recorded/)}
 $('mode').click();assert.equal(doc.querySelectorAll('section:not(.omit)').length,7);w.close();
 }
 {
 const {w,$}=open('Drill.html');
 assert.equal($('position').textContent,'1 / 72');
 for(let i=0;i<72;i++){
  assert.ok($('responses').hidden);
  $('reveal').click();assert.ok(!$('responses').hidden&&$('direct').textContent&&$('more').textContent);
  $('next').click();
 }
 $('weak').click();$('flagged').click();assert.equal($('position').textContent,'1 / 1');
 $('weak').click();assert.equal($('position').textContent,'1 / 72');
 $('shuffle').click();$('start').click();assert.equal($('start').textContent,'Pause');
 $('length').value='180';$('length').dispatchEvent(new w.Event('change'));
 assert.equal($('clock').textContent,'03:00');w.close();
 }
 {
 const {w,$}=open('Production.html');
 await until(()=>$('rows').children.length);
 assert.match($('metrics').textContent,/1,008,000/);assert.equal($('bars').children.length,7);
 assert.ok($('preview').src.startsWith('data:image/svg+xml;base64,'));
 const old=$('filename').textContent;$('cycle').click();assert.notEqual(old,$('filename').textContent);
 $('next').click();assert.match($('page').textContent,/2 \/ 20/);$('prev').click();
 $('max').click();assert.match($('command').textContent,/144000/);$('mini').click();assert.match($('total').textContent,/700/);
 assert.match($('verified').textContent,/1,008,000/);assert.ok(!$('score').hidden);
 w.close();
 }
 assert.deepEqual(errors,[]);console.log('Offline DOM workflow passed');
})().catch(e=>{console.error(e,errors.slice(0,3));process.exitCode=1});
