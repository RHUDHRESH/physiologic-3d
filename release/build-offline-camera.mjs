// Bundle the camera editor, verified images and recorded replies for offline presentations.
import fs from 'node:fs'
import './build-camera.mjs'
const file=path=>new URL('../site/'+path,import.meta.url)
const text=path=>fs.readFileSync(file(path),'utf8')
const data={},images={}
for(const dir of ['study-v2','extensions/haiku','extensions/sonnet','extensions/gemini']){
  for(const name of ['references.json','responses.jsonl','answers.csv',...(dir==='study-v2'?['direct.json','pixel-audit.json']:[])]){
    data[dir+'/'+name]=text(dir+'/'+name)
  }
  for(const row of JSON.parse(data[dir+'/references.json'])){
    const path=dir+'/public/'+row.id+'.png'
    images[path]='data:image/png;base64,'+fs.readFileSync(file(path),'base64')
  }
}
const embed=obj=>JSON.stringify(obj).replaceAll('<','\\u003c')
const bundle=`const archive=${embed(data)},pictures=${embed(images)}
const fetch=async path=>Object.hasOwn(archive,path)?new Response(archive[path]):new Response('Offline demo',{status:503})
const csvLink=path=>'data:text/csv;charset=utf-8,'+encodeURIComponent(archive[path])
if(!location.hash)history.replaceState(null,'','#benchmark')
`
const source=text('camera.html').replace("s.camera='study-v2/public/'+s.id+'.png'","s.camera=pictures['study-v2/public/'+s.id+'.png']")
  .replace("s.camera=base+'public/'+s.id+'.png'","s.camera=pictures[base+'public/'+s.id+'.png']")
  .replace("links[0].href='/'+folder+'/answers.csv'","links[0].href=csvLink(folder+'/answers.csv')")
  .replace('href="/study-v2/answers.csv"',`download="answers.csv" href="'+csvLink("study-v2/answers.csv")+'"`)
  .replace('href="/" class="cb-logo"','href="#design" class="cb-logo"')
  .replace('PhysioLogic <small>3D</small>','PhysioLogic <small>3D · Offline</small>')
  .replace('async function chooseModels(){','async function chooseModels(){toast("Offline copy. Use the online editor for new model calls.");return;')
  .replace('const modules={},binary=',()=>bundle+'const modules={},binary=')
new Function(source.slice(source.lastIndexOf('<script>')+8,source.lastIndexOf('</script>')))
fs.writeFileSync(new URL('Camera-Demo-Offline.html',import.meta.url),source)
