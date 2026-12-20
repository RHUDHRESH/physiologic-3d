import './build-camera-data.mjs';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const read=p=>fs.readFileSync(p,'utf8');
function bundle(name){
 const file=read(name+'.mjs');
 const exports=[...file.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(m=>m[1]);
 const src=file.replace(/^import (\{[^}]+\}) from '\.\/([\w-]+)\.mjs';?/gm,"const $1 = modules['$2'];").replace(/^export /gm,'');
 return "modules['"+name+"']=(()=>{\n"+src+"\nreturn {"+exports.join(',')+"};})();\n";
}

const core=['zip','proof-score','proof-kit','sensor-dataset','camera-order'].map(bundle).join('')+
 "const {scoreProof}=modules['proof-score'], {proofKit,readProofPredictions}=modules['proof-kit'], {sensorFiles}=modules['sensor-dataset'];\n"+
 'const sweepData='+read('sweep-data.json')+';\n'+read('sweep.js');
const examples=JSON.parse(read('../site/evidence/workspace.json')).cases
 .filter(c=>/^triplet-(003|010)-/.test(c.case_id));
if(examples.length!==6||examples.some(c=>!['A','B'].includes(c.answer_text)))throw Error('Missing camera example answers');
const exampleAnswers=Object.fromEntries(examples.map(c=>[c.case_id,c.answer_text]));
const scripts='const exampleAnswers='+JSON.stringify(exampleAnswers)+';\n'+['camera-charts','camera-compare','camera-figures','camera-benchmark','camera-loop-data','camera-loop','camera-order','camera-studio'].map(k=>read(k+'.js')).join('\n');
const css=['workspace','instrument','camera-charts','camera-compare','camera-figures','camera-order','sweep','camera-studio'].map(k=>read(k+'.css')).join('\n');
for(const file of ['Factory.html','../site/index.html']){
 const lab=read('instrument.js').replace('/*ARCHIVE*/',()=>file==='Factory.html'?read('recorded-sensors.json'):'null');
 const app='(()=>{"use strict";const modules={};\n'+core+'\n'+lab+'\n'+scripts+'\n})();';
 new Function(app);
 const out=read('workspace-template.html').replace('/*CSS*/',()=>css).replace('/*APP*/',()=>app.replace(/<\/script/gi,'<\\/script'));
 fs.writeFileSync(file,out);
 console.log(file,Buffer.byteLength(out),'bytes');
}
