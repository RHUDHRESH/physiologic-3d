import { audit, plan, packageFiles } from './delivery.mjs';
import { zipStore } from './zip.mjs';

const jsonLines=rows=>rows.map(row=>JSON.stringify(row)).join('\n')+'\n';
const jsonFile=(name,value)=>({name,data:JSON.stringify(value,null,2)+'\n'});
const csvField=value=>'"'+value.replaceAll('"','""')+'"';
const byName=(a,b)=>a.name<b.name?-1:a.name>b.name?1:0;

function instructions(name,format) {
  const read={
    json:'Read the JSON array in order.',
    jsonl:'Read one JSON object per line.',
    png:'Read one JSON object per line. Multiple questions may refer to the same PNG.',
    csv:'Read UTF-8 CSV with a header. Import id as text to preserve leading zeros.',
    hf:'Use the extracted folder as an ImageFolder dataset. Each metadata line references one PNG via file_name. Each image contains a single grid. Multiple questions about one grid have separate copies.'
  };
  return [
    'PhysioLogic-3D visual evaluation', '',
    '1. Extract the ZIP. Open '+name+'. '+read[format],
    '2. Resolve '+(format==='hf'?'file_name':'image')+' relative to this folder. Present only that image and its question, one item at a time.',
    '3. S and G identify the top-left cells of start and goal. Dark cells are obstacles. Each robot step moves one cell horizontally or vertically. Follow the question for units and allowed responses.',
    '4. Copy predictions-template.jsonl to predictions.jsonl. Replace each empty prediction with a short response in the requested form. Preserve the string id exactly and include every id once. Use plain numbers without units for numeric responses.',
    '5. Return predictions.jsonl for scoring. Keep one JSON object per line, even when the questions use another format.', ''
  ].join('\n');
}

// ImageFolder needs decodable rasters. Draw indexed pixels synchronously,
// including in workers and standalone pages without a canvas or fetch.
export function gridPng(w) {
  const size=Math.min(36,Math.max(16,Math.floor(500/Math.max(w.width,w.height))));
  const width=w.width*size+17,height=w.height*size+17,stride=width+1;
  const pixels=new Uint8Array(stride*height); // scanlines start with PNG filter 0
  function rect(x,y,dx,dy,c) {
    for(let i=0;i<dy;i++){
      const pos=(y+i)*stride+x+1;
      pixels.fill(c,pos,pos+dx);
    }
  }
  rect(8,8,width-16,height-16,1);
  const walls=new Set(w.walls.map(String));
  for(let y=0;y<w.height;y++)for(let x=0;x<w.width;x++){
    rect(9+x*size,9+y*size,size-1,size-1,walls.has(x+','+y)?2:0);
  }
  for(const [[x,y],color,letter] of [
    [w.start,3,[31,16,16,31,1,1,31]],
    [w.goal,4,[31,16,16,23,17,17,31]]
  ]){
    const left=9+x*size,top=9+y*size,scale=Math.floor((size-2)/7);
    for(let row=0;row<w.robot;row++)for(let col=0;col<w.robot;col++){
      rect(left+col*size,top+row*size,size-1,size-1,color+2);
    }
    rect(left,top,size-1,size-1,color);
    for(let i=0;i<letter.length;i++)for(let j=0;j<5;j++)if(letter[i]&(16>>j)){
      rect(left+Math.floor((size-1-5*scale)/2)+j*scale,top+Math.floor((size-1-7*scale)/2)+i*scale,scale,scale,0);
    }
  }
  const data=[137,80,78,71,13,10,26,10];
  const u32=n=>[n>>>24,(n>>>16)&255,(n>>>8)&255,n&255];
  function chunk(tag,bytes) {
    data.push(...u32(bytes.length));
    let crc=0xffffffff;
    for(const b of [...new TextEncoder().encode(tag),...bytes]){
      data.push(b);
      crc^=b;
      for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    data.push(...u32(~crc));
  }
  chunk('IHDR',[...u32(width),...u32(height),8,3,0,0,0]);
  chunk('PLTE',[255,255,255,179,196,192,41,62,72,8,117,99,180,80,25,222,244,235,255,232,212]);
  chunk('IDAT',compress(pixels,stride));
  chunk('IEND',[]);
  return Uint8Array.from(data);
}

// One fixed-code DEFLATE block. Grid pixels repeat horizontally and in
// the preceding scanline, so only two match distances are necessary.
function compress(bytes,stride) {
  const out=[0x78,0x01];
  let bits=0,buffer=0;
  function put(value,n) {
    buffer|=value<<bits;
    bits+=n;
    while(bits>=8){out.push(buffer&255);buffer>>>=8;bits-=8}
  }
  function code(value,n) {
    for(let k=n-1;k>=0;k--)put((value>>k)&1,1);
  }
  const lengths=[3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
  const extra=Math.floor(Math.log2(stride-1))-1;
  const distCode=((stride-1)>>extra)+2*extra;
  put(3,3);
  for(let i=0;i<bytes.length;){
    const d=i>=stride&&bytes[i]===bytes[i-stride]?stride:1;
    let n=0;
    while(n<258 && i+n<bytes.length && bytes[i+n]===bytes[i+n-d])n++;
    if(n<3){code(48+bytes[i++],8);continue}
    let k=lengths.length-1;
    while(lengths[k]>n)k--;
    const symbol=257+k;
    if(symbol<280)code(symbol-256,7);
    else code(192+symbol-280,8);
    if(k>=8&&k<28)put(n-lengths[k],(k>>2)-1);
    if(d===1)code(0,5);
    else {code(distCode,5);put((stride-1)&((1<<extra)-1),extra)}
    i+=n;
  }
  code(0,7);
  if(bits)put(0,8-bits);
  let a=1,b=0;
  for(const byte of bytes){a=(a+byte)%65521;b=(b+a)%65521}
  out.push(b>>8,b&255,a>>8,a&255);
  return Uint8Array.from(out);
}

export function fulfillment(run,spec,report,kind) {
  const format=spec?.format;
  if(!['jsonl','csv','json','hf','png'].includes(format))throw Error('Unknown delivery format');
  if(run.rows.some(row=>!row.tasks.length))throw Error('World has no questions');
  if(kind==='private'){
    if(!report||typeof report!=='object')throw Error('Missing acceptance report');
    return zipStore([...packageFiles('private',run),jsonFile('order.json',spec),jsonFile('acceptance.json',report)]);
  }
  if(kind!=='public')throw Error('Unknown delivery package');
  const {questions}=audit(run);
  const hf=format==='hf',png=format==='png',name=hf?'metadata.jsonl':'questions.'+(png?'jsonl':format);
  const images=[],rasters=new Map();
  for(const {id,world,tasks} of run.rows){
    const path='images/'+id+'.svg';
    if(hf)rasters.set(path,gridPng(world));
    else if(png)images.push({name:'images/'+id+'.png',data:gridPng(world)});
    else images.push({name:path,data:plan(world)});
  }
  let data;
  if(hf){
    data=jsonLines(questions.map(({id,image,question})=>{
      const file_name='images/'+id+'.png';
      images.push({name:file_name,data:rasters.get(image)});
      return {id,file_name,question};
    }));
  }else if(png)data=jsonLines(questions.map(q=>({...q,image:q.image.replace('.svg','.png')})));
  else if(format==='csv'){
    data='id,image,question\r\n'+questions.map(({id,image,question})=>[id,image,question].map(csvField).join(',')).join('\r\n')+'\r\n';
  }else if(format==='json')data=JSON.stringify(questions,null,2)+'\n';
  else data=jsonLines(questions);
  // Construct public rows from an allowlist. Neither report nor order
  // details belong in filenames, SVG metadata or submission templates.
  return zipStore([
    {name:'README.txt',data:instructions(name,format)},
    {name,data},
    {name:'predictions-template.jsonl',data:jsonLines(questions.map(({id})=>({id,prediction:''})))},
    ...images.sort(byName)
  ]);
}
