import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const html=readFileSync(new URL('./Annotate.html',import.meta.url),'utf8')
const lib=html.split('<script id="core">')[1].split('</script>')[0]
const {boxPoints,area,translate,validate,coco,validShape}=new Function(lib+';return {boxPoints,area,translate,validate,coco,validShape}')()
const samples=JSON.parse(html.split('<script id="samples" type="application/json">')[1].split('</script>')[0])
const box={label:1,kind:'box',points:boxPoints([34,50],[6,7])}
const polygon={label:0,kind:'polygon',points:[[1,1],[11,1],[11,11],[6,6],[1,11]]}
const data={version:1,classes:['a','b'],images:samples.map((sample,i)=>({...sample,width:1024,height:512,objects:i===0?[polygon]:i===1?[box]:[]}))}

test('Offline examples retain the exact local image bytes',()=>{
 for(const {name,src} of samples){
   const bytes=Buffer.from(src.split(',')[1],'base64')
   assert.equal(bytes.readUInt32BE(16),1024)
   assert.equal(bytes.readUInt32BE(20),512)
   assert.deepEqual(bytes,readFileSync(new URL('./evidence/'+name,import.meta.url)))
 }
})
test('COCO retains image and category references, polygon area and rectangle segmentation',()=>{
 const out=coco(validate(JSON.parse(JSON.stringify(data))))
 assert.deepEqual(out.categories,[{id:1,name:'a'},{id:2,name:'b'}])
 assert.equal(out.images.length,3)
 assert.deepEqual(out.images[1],{id:2,file_name:'critical_flip.png',width:1024,height:512})
 assert.deepEqual(out.annotations,[
   {id:1,image_id:1,category_id:1,iscrowd:0,area:75,bbox:[1,1,10,10],segmentation:[polygon.points.flat()]},
   {id:2,image_id:2,category_id:2,iscrowd:0,area:1204,bbox:[6,7,28,43],segmentation:[[6,7,34,7,34,50,6,50]]}
 ])
})
test('Moving beyond any edge keeps box and polygon area constant',()=>{
 for(const shape of [box,polygon])for(const dx of [-9999,9999])for(const dy of [-9999,9999]){
   const moved=translate(shape.points,dx,dy,data.images[0])
   assert.equal(area(moved),area(shape.points))
   assert.ok(validShape({...shape,points:moved},data.images[0]))
 }
})
test('Invalid geometry, external images and ambiguous labels fail validation',()=>{
 for(const points of [
   [[0,0],[1,1],[2,2]],[[1,1],[11,10],[0,11],[11,1]],[[1,1],[20,2],[20,2],[30,30]],
   [[-1,3],[1,2],[3,3]],[[1,1],[10,1],[1,520]],[[1,1],[2,2],[1.5,9]]
 ])assert.ok(!validShape({...polygon,points},data.images[0]))
 for(const change of [{src:'https://invalid.example/foo.png'},{width:0},{objects:[{...polygon,label:2}]},{name:'../image.png'}]){
   assert.throws(()=>validate({...data,images:[{...data.images[0],...change}]}))
 }
 assert.throws(()=>validate({...data,classes:['x','x']}))
 assert.throws(()=>validate({...data,images:[data.images[0],data.images[0]]}))
})
