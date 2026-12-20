// Optional offline visual QA using a fresh Chrome or Edge profile. Node 22+.
import {spawn} from 'node:child_process';
import {existsSync,writeFileSync,mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
const browser=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/chromium'].find(x=>x&&existsSync(x));
if(!browser)throw Error('Set CHROME_PATH to the installed Chrome or Edge executable.');
const profile=mkdtempSync(join(tmpdir(),'lab-check-')),root=new URL('./',import.meta.url).href,out=profile;
console.log('Screenshots',out);let proc,socket;
const stop=setTimeout(()=>{proc?.kill();process.exit(2)},90000);
try{
 proc=spawn(browser,['--user-data-dir='+profile,'--no-first-run','--disable-background-networking','--headless','--remote-debugging-port=0','about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']});
 const port=await new Promise((resolve,reject)=>{
   proc.on('error',reject);proc.once('exit',()=>reject(Error('Browser closed before startup')));
   proc.stderr.on('data',d=>{const m=String(d).match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/);if(m)resolve(m[1])});
 });
 const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
 socket=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
 await once(socket,'open');
 const pending=new Map();let id=0;
 socket.onmessage=e=>{const r=JSON.parse(e.data);if(r.id&&pending.has(r.id)){pending.get(r.id)(r);pending.delete(r.id)}};
 function call(method,params={}){return new Promise((resolve,reject)=>{
  pending.set(++id,r=>r.error?reject(Error(r.error.message)):resolve(r.result));socket.send(JSON.stringify({id,method,params}));
 })}
 async function js(expression){const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value}
 async function wait(expr){for(let n=0;n<125;n++){if(await js(expr))return;await sleep(80)}throw Error('Check failed: '+expr)}
 async function page(name,selector){await call('Page.navigate',{url:root+name});await wait('location.href==='+JSON.stringify(root+name)+' && document.readyState==="complete" && document.querySelector('+JSON.stringify(selector)+')!==null')}
 async function size(width,height){await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})}
 async function screen(name){await sleep(250);const r=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(join(out,name+'.png'),Buffer.from(r.data,'base64'));console.log('Captured',name)}
 await size(1440,900);
 await page('Lab.html','#stage svg');
 await screen('desktop');
 await js("$('edit').click();$('rear').click();$('explain').click()");
 await screen('edited');
 assert.equal(await js("$('proof').hidden"),false);
 await js("$('next').click();$('both').click()");
 await screen('support');
 assert.equal(await js("document.querySelectorAll('#stage svg text').length"),12);
 await js("$('no').click();$('previous').click();$('front').click()");
 for(const width of [1440,1024,768,390,320]){
   await size(width,844);await sleep(120);
   assert.equal(await js('document.documentElement.scrollWidth'),width);
   if(width===390)await screen('mobile');
 }
 await js("$('count').value=250;$('count').dispatchEvent(new Event('input',{bubbles:true}))");
 assert.equal(await js("$('blind').disabled"),true);
 await js("$('setup').requestSubmit()");
 assert.equal(await js("batch.pairs.length"),250);
 await js("HTMLAnchorElement.prototype.click=function(){window.zip=this.download};$('blind').click()");
 assert.match(await js('window.zip'),/^Blind/);
 await js("$('audit').click()");
 assert.match(await js('window.zip'),/^PRIVATE/);
 console.log('Offline controls passed');
}finally{clearTimeout(stop);socket?.close();proc?.kill()}

