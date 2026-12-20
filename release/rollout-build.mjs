import fs from 'node:fs';
const base=new URL('.',import.meta.url);
const read=(file,encoding='utf8')=>fs.readFileSync(new URL(file,base),encoding);
function compile(name){
 let src=read(name+'.mjs');
 const exports=[...src.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(m=>m[1]);
 src=src.replace(/^import (\{[^}]+\}) from '\.\/(\w+)\.mjs';?/gm,'const $1 = modules.$2;').replace(/^export /gm,'');
 if(name==='motion'){
  const runtime=read('vendor/mujoco.mjs').replaceAll('import.meta.url','location.href').replace('export default loadMujoco;','');
  src=src.replace("import loadMujoco from './vendor/mujoco.mjs'",()=>runtime)
    .replace('loadMujoco()','loadMujoco({wasmBinary:Uint8Array.from(atob(binary),x=>x.charCodeAt(0))})');
 }
 if(/^import |^export /m.test(src))throw Error('Unsupported module syntax in '+name);
 return 'modules.'+name+'=await (async()=>{\n'+src+'\nreturn {'+exports.join(',')+'};})();\n';
}
const js='(async()=>{"use strict";const modules={},binary="'+read('vendor/mujoco.wasm','base64')+'";\n'+
 ['engine','zip','delivery','motion','trajectory','rollout'].map(compile).join('\n')+
 '})().catch(e=>{document.querySelector("#notice").textContent=e.message;console.error(e)});';
new Function(js);
const style=read('studio.css').split('#studio {')[0]+read('rollout.css');
const html=read('rollout-template.txt').replace('/* STYLE */',()=>style).replace('/* BUNDLE */',()=>js.replace(/<\/script/gi,'<\\/script'));
fs.writeFileSync(new URL('Motion.html',base),html);
console.log('Motion.html',Buffer.byteLength(html),'bytes');
