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
const js='(async()=>{"use strict";const modules={},binary="'+read('vendor/mujoco.wasm','base64')+'";\n'+
 'const rosReplay='+JSON.stringify(read('ros-replay.py'))+';\n'+
 ['zip','rigid','rigid-view','visual-orders','task-rules','dynamics'].map(compile).join('\n')+
 '})().catch(e=>{document.querySelector("#notice").textContent=e.message;console.error(e)});';
new Function(js);
const style='@font-face{font-family:DM Sans;src:url(data:font/woff2;base64,'+read('fonts/dm-sans-latin.woff2','base64')+') format("woff2");font-weight:400 700}/* '+read('fonts/OFL.txt')+' */\n'+read('dynamics.css');
const template=read('dynamics-template.txt');
// Add markup before inserting JS. The embedded MJCF also contains closing body tags.
const bundle=page=>{
 const license='<details style="padding:12px 2%"><summary>MuJoCo license</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+read('vendor/mujoco-LICENSE.txt').replaceAll('&','&amp;').replaceAll('<','&lt;')+'</pre></details>';
 const script=js.replace(/<\/script/gi,'<\\/script');
 const html=page.replace('</body>',()=>license+'</body>').replace('/* STYLE */',()=>style).replace('/* BUNDLE */',()=>script);
 if(!html.includes('<script>'+script+'</script>'+license+'</body>'))throw Error('Unexpected script or license placement');
 return html;
};
const html=bundle(template);
fs.writeFileSync(new URL('Dynamics.html',base),html);
console.log('Dynamics.html',Buffer.byteLength(html),'bytes');
// The public site has a different navigation tree than the offline team kit.
const publicPage=template.replace(/<nav>.*?<\/nav>/,'<nav><a href="/">Factory</a><a href="/camera">Camera lab</a><a aria-current="page" href="/editor">Task editor</a><a href="/#results">Results</a><a href="/report">Findings</a></nav>')
 .replace('href="Factory.html"','href="/"')
 .replace('<a href="Data.html">Analyze CSV ↗</a>','')
 .replace('<p><a href="Annotate.html">Review images ↗</a></p>','')
 .replace('Editable boxes for Annotate','Download labeled boxes')
 .replace('MuJoCo · Local','MuJoCo · In browser');
if(/href="[^"]+\.html"/.test(publicPage))throw Error('Offline link in hosted editor');
const online=bundle(publicPage);
fs.writeFileSync(new URL('../site/editor.html',base),online);
console.log('site/editor.html',Buffer.byteLength(online),'bytes');
