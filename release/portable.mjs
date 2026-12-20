// Bundle this release's small, known module graph into an offline file. No CDN or build tools.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const read=name=>fs.readFileSync(name,'utf8');
const json=v=>JSON.stringify(v).replace(/</g,'\\u003c');
const binary=name=>fs.readFileSync(name).toString('base64');
const pageNames=['index','evaluation','evidence','perception'];
const head=read('index.html').split('</head>')[0].replace(/<script .*?<\/script>|<link rel="stylesheet".*?>/g,'');
const views={};
for(const page of pageNames){
 const html=read(page+'.html');
 const markup=html.split(/<body[^>]*>/)[1].split('</body>')[0].replace(/<script .*?<\/script>/g,'')
 .replaceAll(/href="(?:\.\/)?(index|evaluation|perception|evidence)\.html/g,'href="Studio.html?view=$1');
 views[page]={markup,title:html.match(/<title>(.+?)<\/title>/)[1],css:(html.match(/<style>([\s\S]*?)<\/style>/)?.[1]||'')};
}
const modules=['engine','zip','delivery','scoring','motion','studio','evaluation','evidence','perception'];
function build(name){
 let code=read(name+'.mjs');
 const exports=[...code.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(x=>x[1]);
 code=code.replace(/^import (\{[^}]+\}) from '\.\/(\w+)\.mjs';?/gm,'const $1 = modules.$2;')
   .replace(/^export /gm,'').replace("await import('./motion.mjs')","modules.motion");
 if(name==='motion'){
   const vendor=read('vendor/mujoco.mjs').replaceAll('import.meta.url','location.href').replace('export default loadMujoco;','');
   code=code.replace("import loadMujoco from './vendor/mujoco.mjs'",()=>vendor)
    .replace('loadMujoco()','loadMujoco({wasmBinary:Uint8Array.from(atob(wasm), c=>c.charCodeAt(0))})');
 }
 if(name==='perception')code=code.replace("fetch('./evidence/perception.json').then(r=>r.json())","Promise.resolve(records['perception.json'])");
 if(name==='evaluation')code=code.replace("fetch('./evidence/production.json').then(r=>r.json())","Promise.resolve(records['production.json'])");
 if(name==='evidence'){
   code=code.replace("fetch('./evidence/'+f+'.json').then(r=>r.json())","Promise.resolve(records[f+'.json'])")
    .replace("'./evidence/'+scene.file","pictures[scene.file]")
    .replace("l.href='./evidence/'+f","l.href=URL.createObjectURL(new Blob([typeof records[f]==='string'?records[f]:JSON.stringify(records[f])]))");
 }
 if(/^import /m.test(code)||/^export /m.test(code))throw Error(name+' has an unsupported import');
 const ui=['studio','evaluation','evidence','perception'].includes(name);
 return (ui?'if(current==="'+(name==='studio'?'index':name)+'") ':'')+'modules.'+name+'=await (async()=>{\n'+code+'\nreturn {'+exports.join(',')+'};})();\n';
}
const pictures={},records={};
for(const f of fs.readdirSync('evidence')){
 if(['base.png','critical_flip.png','nuisance_keep.png'].includes(f))pictures[f]='data:image/png;base64,'+binary('evidence/'+f);
 if(f.endsWith('.json'))records[f]=JSON.parse(read('evidence/'+f));
 if(f.endsWith('.jsonl'))records[f]=read('evidence/'+f);
}
const code='(async()=>{"use strict";\nconst views='+json(views)+',modules={},records='+json(records)+',pictures='+json(pictures)+',wasm='+json(binary('vendor/mujoco.wasm'))+';\n'+
  'let current=new URLSearchParams(location.search).get("view");if(!Object.hasOwn(views,current))current="index";const view=views[current];document.title=view.title;document.body.className=current==="index"?"":"review";document.body.innerHTML=view.markup;document.head.appendChild(document.createElement("style")).textContent=view.css;\n'+
  modules.map(build).join('\n')+
  '})().catch(e=>{console.error(e);document.body.prepend("Unable to load the workstation. Use START-FACTORY.cmd. "+e.message);});';
new Function(code); // Reject syntax errors before shipping.
fs.writeFileSync('Studio.html',head+'<style>'+read('studio.css')+'\n'+read('review.css')+'</style></head><body><script>'+code.replace(/<\/script/gi,'<\\/script')+'</script></body></html>');
console.log('Studio.html',fs.statSync('Studio.html').size,'bytes');
