import './build-camera-data.mjs';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const read=p=>fs.readFileSync(p,'utf8');
function bundle(name){
 const file=read((name==='arm'?(fs.existsSync('../mcp/arm.mjs')?'../mcp/':'mcp/'):'')+name+'.mjs');
 const exports=[...file.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(m=>m[1]);
 const src=file.replace(/^import (\{[^}]+\}) from '\.\/([\w-]+)\.mjs';?/gm,"const $1 = modules['$2'];").replace(/^export /gm,'');
 return "modules['"+name+"']=(()=>{\n"+src+"\nreturn {"+exports.join(',')+"};})();\n";
}
const lib='"use strict";const modules={};\n'+['engine','zip','delivery','scoring','quality','fulfill','desk-core','scene','validation','robotics'].map(bundle).join('');
const worker=lib+`let cancelled=false;
self.onmessage=async({data:d})=>{
 if(d.stop){cancelled=true;return}
 try{
  const send=progress=>postMessage({progress});
  if(d.op==='make')postMessage({result:await modules['desk-core'].manufacture(d.spec,send,()=>cancelled)});
  else if(d.op==='patch')postMessage({result:modules.quality.patchOrder(d.run,d.spec)});
  else {const result=d.op==='robotics'?modules.zip.zipStore(modules.robotics.roboticsFiles(d.run)):modules.fulfill.fulfillment(d.run,d.spec,d.report,d.op);postMessage({result},[result.buffer])}
 }catch(e){postMessage({error:e.message})}
};`;
new Function(worker);
const code='(()=>{'+lib+bundle('brief')+'const workerCode='+JSON.stringify(worker)+';\n'+read('desk.js')+'\n})();';
new Function(code);
const panels=read('desk-template.html').split('<div id="quality"')[1].split('</section>')[0];
const html=read('workbench.html').replace('<!--PANELS-->',()=>'<div id="quality"'+panels).replace('/*CSS*/',()=>read('workbench.css')).replace('/*APP*/',()=>code.replace(/<\\?\/script/gi,'<\\/script'));
fs.writeFileSync('Classic.html',html);
function workspace(file,links){
 const sweep=fs.existsSync('sweep-data.json')&&fs.existsSync('sweep.js')&&fs.existsSync('sweep.css');
 const sensorLib=['proof-score','proof-kit','sensor-dataset','rules','vision-maker','vision-kit','arm','arm-brief'].map(bundle).join('')+
  "const {scoreProof}=modules['proof-score'], {proofKit,readProofPredictions}=modules['proof-kit'], {sensorFiles}=modules['sensor-dataset'];\n"+
  (sweep?'const sweepData='+read('sweep-data.json')+';\n'+read('sweep.js'):'')+
  '\n'+read('instrument.js').replace('/*ARCHIVE*/',()=>file==='Factory.html'?read('recorded-sensors.json'):'null')+'\n'+read('proof-generate.js')+'\n';
 const app='(()=>{'+lib+bundle('brief')+'const workerCode='+JSON.stringify(worker)+';\n'+
  sensorLib+['workspace-db.js','explorer.js','audit-pane.js','validation-pane.js','creator.js','generation-strip.js','model-lab.js','insights.js','custom-recipe.js','arm-3d.js','arm-results.js','arm-order.js','arm-report.js','arm-ui.js','guide.js','vision-studio.js','workspace.js'].map(read).join('\n')+'\n})();';
 new Function(app);
 const output=read('workspace-template.html').replace('/*CSS*/',()=>['workspace.css','explorer.css','audit-pane.css','validation-pane.css','creator.css','generation-strip.css','model-lab.css','insights.css','instrument.css','proof-generate.css','custom-recipe.css','vision-studio.css','arm-ui.css','arm-3d.css','arm-results.css','arm-order.css','arm-report.css','guide.css',...(sweep?['sweep.css']:[])].map(read).join('\n').replace('/*SHEET*/',()=> 'data:image/webp;base64,'+fs.readFileSync('template-assets.webp').toString('base64'))).replace('/*APP*/',()=>app.replace(/<\\?\/script/gi,'<\\/script'));
 fs.writeFileSync(file,output.replace('<!--TOOLS-->',()=>links.map(([url,label])=>'<a class="btn" href="'+url+'">'+label+'</a>').join('')));
 console.log(file, output.length);
}
workspace('Factory.html',[['Classic.html','Classic workbench & all labs'],['Dynamics.html','3D physics'],['Rules.html','Custom tasks'],['Data.html','Data lab'],['Atlas.html','Benchmarks']]);
if(fs.existsSync('../site/Tabletop.html')) workspace('../site/index.html',[['Tabletop.html','Cloud physics · Tabletop simulator']]);
const rules='(()=>{'+lib+bundle('rules')+read('rules-ui.js')+'\n})();';
new Function(rules);
const header=html.slice(html.indexOf('<header>'),html.indexOf('</header>')+9).replace(' class="here"','').replace('</nav>','<a href="Rules.html" class="here">Custom tasks</a></nav>');
fs.writeFileSync('Rules.html',read('rules-template.txt').replace('<!--HEADER-->',()=>header).replace('/*CSS*/',()=>read('workbench.css')).replace('/*APP*/',()=>rules.replace(/<\\?\/script/gi,'<\\/script')));
