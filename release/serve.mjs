import {createServer} from 'node:http';
import {readdirSync,readFileSync} from 'node:fs';
import {join,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {orderService} from './order-service.mjs';
const root=fileURLToPath(new URL('.',import.meta.url));
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.mjs':'text/javascript','.js':'text/javascript','.wasm':'application/wasm','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.ipynb':'application/x-ipynb+json','.jsonl':'application/x-ndjson','.md':'text/plain; charset=utf-8','.pdf':'application/pdf','.txt':'text/plain; charset=utf-8','.pptx':'application/vnd.openxmlformats-officedocument.presentationml.presentation'};
const pages=new Map();
for(const folder of ['','vendor/','evidence/']){
 for(const entry of readdirSync(join(root,folder),{withFileTypes:true})){
  if(entry.isFile()&&types[extname(entry.name)]&&!entry.name.startsWith('.'))pages.set('/'+folder+entry.name,join(root,folder,entry.name));
 }
}
pages.set('/',pages.get('/Factory.html'));
export function serve(port=5252,open=false,ordersRoot=join(root,'..','orders-local')){
 const orders=orderService(ordersRoot);
 const server=createServer((req,res)=>{
  const file=pages.get(req.url.split('?')[0]);
  if(req.headers.host!=='127.0.0.1:'+server.address().port&&req.headers.host!=='localhost:'+server.address().port)return res.writeHead(403).end();
  if(req.url==='/orders'||req.url.startsWith('/orders/'))return orders(req,res);
  if(!['HEAD','GET'].includes(req.method))return res.writeHead(405).end();
  if(!file)return res.writeHead(404).end('Page not found');
  try{
   const data=readFileSync(file);
   res.writeHead(200,{'Content-Type':types[extname(file)],'Content-Length':data.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self' blob: data:; connect-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'"});
   res.end(req.method==='GET'?data:undefined);
  }catch{res.writeHead(500).end('Unable to read local file')}
 });
 server.listen(port,'127.0.0.1',()=>{
  const url='http://127.0.0.1:'+server.address().port+'/';
  console.log('Order desk '+url+'\nStudio    '+url+'index.html\nProduction '+url+'Production.html\nLeave this window open. Ctrl+C stops the local server.');
  if(open&&process.platform==='win32')spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true}).on('error',()=>console.log('Open the address above in Chrome or Edge.'));
 });
 return server;
}
if(process.argv[1]===fileURLToPath(import.meta.url))serve(5252,process.argv.includes('--open')).on('error',e=>{console.error(e.code==='EADDRINUSE'?'Port 5252 is in use. Close the previous instance and restart.':e.message);process.exitCode=1});
