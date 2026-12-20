import './build-camera-data.mjs';
import {audit} from './vision-audit.mjs';
import {report} from './vision-report.mjs';
import {score as directScore} from '../research/vision-limits/score.mjs';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const read=p=>fs.readFileSync(p,'utf8');
const evidence=audit(), judgeReport=report(evidence);
const direct={pilot:directScore('pilot'),stress:directScore('stress'),repeat:directScore('stress',true).models};
fs.mkdirSync('../site/limits',{recursive:true});
const images={};
for(const item of direct.stress.cases){
 const bytes=fs.readFileSync('../research/vision-limits/stress/public/'+item.id+'.png');
 fs.writeFileSync('../site/limits/'+item.id+'.png',bytes);
 images[item.id]='data:image/png;base64,'+bytes.toString('base64');
}
fs.writeFileSync('Vision-Audit.html',judgeReport);
fs.writeFileSync('vision-audit.json',JSON.stringify(evidence,null,2)+'\n');
function bundle(name){
 const file=read(name+'.mjs');
 const exports=[...file.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(m=>m[1]);
 const src=file.replace(/^import (\{[^}]+\}) from '\.\/([\w-]+)\.mjs';?/gm,"const $1 = modules['$2'];").replace(/^export /gm,'');
 return "modules['"+name+"']=(()=>{\n"+src+"\nreturn {"+exports.join(',')+"};})();\n";
}

const core=['zip','proof-score','proof-kit','sensor-dataset','camera-order','arena-core'].map(bundle).join('')+
 "const {scoreProof}=modules['proof-score'], {proofKit,readProofPredictions}=modules['proof-kit'], {sensorFiles}=modules['sensor-dataset'];\n"+
 'const sweepData='+read('sweep-data.json')+';\n'+read('sweep.js');
const examples=JSON.parse(read('../site/evidence/workspace.json')).cases
 .filter(c=>/^triplet-(003|010)-/.test(c.case_id));
if(examples.length!==6||examples.some(c=>!['A','B'].includes(c.answer_text)))throw Error('Missing camera example answers');
const exampleAnswers=Object.fromEntries(examples.map(c=>[c.case_id,c.answer_text]));
const sensors=JSON.parse(read('../site/evidence/angles/index.json')).cases;
const crosshairs=Object.fromEntries(examples.map(({case_id:id})=>[id,
 ['exo','wrist'].map(camera=>['A','B'].map(k=>sensors[id].fit[camera][k].physics_px))]));
const previewData='const markerCenters='+JSON.stringify(crosshairs)+',judgeModels='+JSON.stringify(evidence.proof.common.map(m=>({
 id:m.id,total:m.all.hits,sets:m.complete.hits,hidden:m.hidden.hits,
 trials:m.trials.map(({id,set,variant,ref,reply,hit})=>({id,set,variant,ref,reply,hit}))
})))+';\n';
const fonts=['latin','latin-ext'].map(subset=>
 '@font-face{font-family:"DM Sans";font-weight:400 700;font-display:swap;src:url(data:font/woff2;base64,'+
 fs.readFileSync('fonts/dm-sans-'+subset+'.woff2').toString('base64')+') format("woff2");'+
 (subset==='latin-ext'?'unicode-range:U+0100-02BA,U+1E00-1EFF;':'')+'}').join('\n');
const scripts='const exampleAnswers='+JSON.stringify(exampleAnswers)+';\n'+['camera-charts','camera-compare','camera-figures','camera-benchmark','camera-loop-data','camera-loop','camera-order','arena-editor','arena','camera-studio'].map(k=>read(k+'.js')).join('\n');
const css=['workspace','instrument','camera-charts','camera-compare','camera-figures','camera-order','sweep','camera-studio','arena-editor','arena'].map(k=>read(k+'.css')).join('\n');
for(const file of ['Factory.html','../site/index.html']){
 const lab=read('instrument.js').replace('/*ARCHIVE*/',()=>file==='Factory.html'?read('recorded-sensors.json'):'null');
 const limits='const limitsData='+JSON.stringify(direct)+',limitsImages='+JSON.stringify(file==='Factory.html'?images:{})+';\n';
 const app='(()=>{"use strict";const modules={};\nconst judgeReport='+JSON.stringify(judgeReport)+';\n'+limits+previewData+core+'\n'+lab+'\n'+read('bench-view.js')+'\n'+scripts+'\n})();';
 new Function(app);
 const out=read('workspace-template.html').replace('/*CSS*/',()=>fonts+'\n/* '+read('fonts/OFL.txt')+' */\n'+css+'\n'+read('bench-view.css')).replace('/*APP*/',()=>app.replace(/<\/script/gi,'<\\/script'));
 fs.writeFileSync(file,file==='Factory.html'?out.replace('href="/camera#design"','href="https://physiologic-3d.vercel.app/camera#design"'):out);
 if(file==='Factory.html'){
  const arena=out.replace('href="/camera#design"','href="https://physiologic-3d.vercel.app/camera#design"').replace('<body>','<body data-start="arena">');
  fs.writeFileSync('Arena.html',arena);
 }
 console.log(file,Buffer.byteLength(out),'bytes');
}
