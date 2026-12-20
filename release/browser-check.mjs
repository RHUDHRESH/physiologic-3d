// Optional offline visual QA using a fresh Chrome or Edge profile. Node 22+.
import {spawn} from 'node:child_process';
import {existsSync,writeFileSync,mkdtempSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {serve} from './serve.mjs';
import assert from 'node:assert/strict';
const browser=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/chromium'].find(x=>x&&existsSync(x));
if(!browser)throw Error('Set CHROME_PATH to the installed Chrome or Edge executable.');
const profile=mkdtempSync(join(tmpdir(),'physiologic-check-')),server=serve(0);
await once(server,'listening');
const root='http://127.0.0.1:'+server.address().port+'/';
const out=join(process.cwd(),'screenshots');mkdirSync(out,{recursive:true});
let proc,socket;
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
 await size(1440,900);await page('Factory.html','#machine svg');await screen('order-desk');
 await js('document.querySelector("#start").click()');
 await wait('document.querySelector("#badge").textContent==="Quality hold"');await screen('quality-hold');
 await js('document.querySelector("#repair").click()');
 await wait('document.querySelector("#badge").textContent==="Passed"');await screen('quality-passed');
 await page('Production.html','#bars b');await screen('bulk-production');
 await page('Lab.html','svg');await screen('tabletop');
 await page('index.html','#board rect');await screen('studio');
 await js('document.querySelector("#iso").click()');await screen('isometric');
 await js('document.querySelector("#plan").click();document.querySelector("#preset").value="assembly";document.querySelector("#preset").dispatchEvent(new Event("change"));document.querySelector("#policy").value="planned";document.querySelector("#speed").value=12;document.querySelector("#simulate").click()');
 await wait('document.querySelector("#motionResult").textContent.includes("0.82")');await screen('collision');
 await js('location.hash="factory"');await wait('!document.querySelector("#factory").hidden');
 await js('document.querySelector("#mode").value="multi";document.querySelector("#mode").dispatchEvent(new Event("change"));document.querySelector("#count").value=100;document.querySelector("#generate").click()');
 await wait('!document.querySelector("#inspect").hidden');await screen('factory');
 await page('evaluation.html','#scores .row');assert.ok(await js('document.querySelector("#source").textContent.includes("100 worlds")'));await screen('evaluation');
 await page('evidence.html','#choices button');await screen('evidence');
 await page('perception.html','#bars .bar');await screen('camera');
 await page('Stage.html','section:not([hidden])');await screen('stage');
 await size(390,844);await page('Studio.html','#board rect');await screen('mobile');console.log('All visual checks completed');
}finally{clearTimeout(stop);socket?.close();proc?.kill();server.closeAllConnections();server.close()}
