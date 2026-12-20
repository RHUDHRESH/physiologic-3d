import fs from 'node:fs';
const base=new URL('.',import.meta.url);
const read=(file,encoding='utf8')=>fs.readFileSync(new URL(file,base),encoding);
function compile(name){
 let src=read(name+'.mjs');
 const exports=[...src.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(m=>m[1]);
 src=src.replace(/^import (\{[^}]+\}) from '\.\/([\w-]+)\.mjs';?/gm,'const $1 = modules["$2"];').replace(/^export /gm,'');
 if(name==='rigid'){
  const runtime=read('vendor/mujoco.mjs').replaceAll('import.meta.url','location.href').replace('export default loadMujoco;','');
  src=src.replace("import loadMujoco from './vendor/mujoco.mjs'",()=>runtime)
    .replace('loadMujoco()','loadMujoco({wasmBinary:Uint8Array.from(atob(binary),x=>x.charCodeAt(0))})');
 }
 if(/^import |^export /m.test(src))throw Error('Unsupported module syntax in '+name);
 return 'modules["'+name+'"] = await (async()=>{\n'+src+'\nreturn {'+exports.join(',')+'};})();\n';
}
import { profiles } from '../research/vision-limits/profiles.mjs'
const optional=name=>fs.existsSync(new URL(name,base))?read(name):''
const js='(async()=>{"use strict";const modules={},binary="'+read('vendor/mujoco.wasm','base64')+'";\n'+
 ['zip','rigid','rigid-view','scene-engine','camera-core','camera-check','camera-harder'].map(compile).join('\n')+
 'const engine=modules["scene-engine"],camera=modules["camera-core"],profiles='+JSON.stringify(profiles)+';\n'+
 read('../lib/camera-intent.cjs').replace('module.exports=cameraIntent','')+'\n'+
 ['workcell','lab-analysis','camera-brief','camera-guide','camera-chat','camera-results','camera-extensions','camera-app'].map(k=>optional(k+'.js')).join('\n')+
 'window.makeStudy=()=>camera.study(engine);window.captureSettings=async(settings,group)=>(await engine.sceneSet(settings)).map(item=>camera.capture(engine,item,group));})().catch(e=>{document.body.append(e.message);console.error(e)});'
new Function(js)
const style='@font-face{font-family:DM Sans;src:url(data:font/woff2;base64,'+read('fonts/dm-sans-latin.woff2','base64')+') format("woff2");font-weight:400 700}/* '+read('fonts/OFL.txt')+' */\n'+['camera-app','workcell','lab-analysis','camera-chat','camera-review','camera-guide'].map(k=>optional(k+'.css')).join('\n')
const license='<details style="padding:12px 2%"><summary>MuJoCo license</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+read('vendor/mujoco-LICENSE.txt').replaceAll('&','&amp;').replaceAll('<','&lt;')+'</pre></details>'
const template=optional('camera-template.txt')||'<body></body>'
const html=template.replace('</body>',()=>license+'<style>'+style+'</style><script>'+js.replace(/<\/script/gi,'<\\/script')+'</script></body>')
fs.writeFileSync(new URL('../site/camera.html',base),html)
console.log('camera.html',Buffer.byteLength(html))
