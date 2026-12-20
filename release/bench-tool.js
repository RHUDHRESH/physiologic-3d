// Millimetres, +Z up. Camera roll rotates the observation only. The wrist
// inspection view omits the tool to expose the full workpiece footprints.
function benchTool({box,cyl,ball},meta,lift=0,showTool=true) {
  const {x,open,width,height,bx,by,bh,room}=meta;
  const black='#18232e', rubber='#242c34', recess='#101720', graphite='#3e4c59';
  const satin='#adbdc9', steel='#8294a4', bright='#e1e8ef', blue='#2074bf';
  const orange='#f2761a', teal='#079c93';

  // Both parts retain their complete rectangular contact envelopes. Surface
  // details are recessed into the last fraction of a millimetre of each face.
  function part(px,py,w,h,paint,dark) {
    const rim=Math.min(w,40), z=h-.48;
    box(px,py,z/2,w,40,z,paint,.12,.43);
    if(room==='packing'){
      // Parcel seam, wrapping tape, label and printed registration bars.
      const stripe=w*.2;
      box(px,py,z+.15,w,40,.3,paint,.08,.66);
      box(px-w*.18,py,h-.12,stripe,40,.12,'#f2daa9',0,.72);
      box(px-w*.18,py,h-.03,.45,40,.06,'#856e52');
      box(px+w*.19,py+5,h-.12,w*.31,20,.12,'#fffbeb',0,.8);
      for(let i=0;i<8;i++){
        box(px+w*.19,py+10-i*1.1,h-.03,w*.22,.35+.35*(i%2),.06,black);
      }
      box(px+w*.19,py-2,h-.03,w*.21,.8,.06,dark);
      return;
    }
    const radius=rim*.295;
    // Anodized housings with pressed bearing seats. Use the same top finish
    // and hole pattern on both colours, independent of the answer.
    for(const i of [-1,1]){
      box(px,py+i*19.6,h-.24,w,.8,.48,paint,.17);
      box(px+i*(w/2-.4),py,h-.24,.8,38.4,.48,paint,.17);
    }
    const ring=(r,thickness,color,m=.5,rough=.34)=>cyl(px,py,z+thickness*.5,r,thickness,color,m,rough);
    ring(radius+.75,.08,dark,.23);
    ring(radius,.16,satin,.77);
    ring(radius*.84,.24,bright,.66);
    ring(radius*.77,.32,graphite,.53);
    ring(radius*.59,.4,satin,.82);
    ring(radius*.45,.48,recess,.08,.8);
    for(const u of [-1,1])for(const v of [-1,1]){
      const a=px+u*(w/2-3.6),b=py+v*16.4;
      cyl(a,b,z+.12,1.8,.24,steel,.77,.32);
      cyl(a,b,z+.18,.85,.36,recess,.13);
    }
  }
  part(0,0,width,height,orange,'#923d10');
  part(bx,by,40,bh,teal,'#075456');
  if(!showTool)return;

  const B=(u,v,z,w,d,h,color,m=0,r=.5)=>box(x+u,v,z+lift,w,d,h,color,m,r);
  const C=(u,v,z,r,len,color,m=.6,rough=.34,axis='z')=>cyl(x+u,v,z+lift,r,len,color,m,rough,axis);
  const front=(u,v,z,r,len,color,m=.6,rough=.34)=>C(u,v,z,r,len,color,m,rough,'y');
  function screw(u,v,z,r){
    front(u,v,z,r,1.1,steel);
    front(u,v-.58,z,r*.53,.18,recess,.18);
  }
  for(const sign of [-1,1]){
    // Rails and carriage sit above the highest admissible workpiece.
    // The lower assembly occupies exactly [open/2,open/2+12] on its side.
    const axis=sign*(open/2+6);
    B(axis+sign*1.05,.2,57.5,9.1,31.6,95,satin,.69,.33);
    B(axis-sign*4.75,0,57.5,2.5,32,95,rubber,.08,.73);
    B(axis+sign*5.35,-15.8,57.5,1.3,.4,95,bright,.72);
    B(axis+sign*5.8,.2,57.5,.4,12,95,steel,.62);
    B(axis+sign*5.8,15.5,57.5,.4,1,95,bright,.72);
    for(const z of [25,88]){
      // Flush socket inserts in the steel cheeks.
      front(axis+sign,-15.73,z,2.56,.26,graphite);
      front(axis+sign,-15.93,z,1.48,.14,recess);
    }
    for(const y of [-10,10]){
      C(axis+sign*5.73,y,78,2.3,.26,graphite,.68,.33,'x');
      C(axis+sign*5.93,y,78,1.15,.14,recess,.28,.5,'x');
    }
    B(axis,0,108.5,18,38,7,graphite,.46);
    B(axis,0,114,16,40,4,steel,.67);
    B(axis,-20.1,114,13,.45,2.2,blue,.27);
    screw(axis,-19.1,108.5,2.2);
  }
  // Parallel guide, ground rail lips and scales.
  B(0,0,118.5,164,39,5,black,.33);
  for(const sign of [-1,1]){
    B(0,sign*20.25,119,164,1.5,4,steel,.77);
    B(0,sign*21,120.7,164,.45,.65,bright,.75);
  }
  B(0,0,123,170,47,4,graphite,.58);
  B(0,0,125,168,44,1,black);
  B(0,0,140.25,164,46,29.5,'#d8e1e6',.35,.34);
  B(0,0,156,162,45,2,steel,.65);
  B(0,0,159.5,154,41,5,'#e0e6e9',.42,.4);
  for(const sign of [-1,1]){
    B(sign*81.5,0,140.5,6,47,32,black,.24);
    B(sign*85.5,0,140.5,2,43,29,graphite,.37);
    B(sign*81.5,-23.68,140.5,5,.45,19,blue,.25);
    for(const side of [-1,1]){
      screw(sign*74,-23.2,140.5+side*9.5,2.5);
      for(const z of [132.5,148.5]){
        C(sign*86.9,side*15,z,2.72,1.1,satin,.74,.28,'x');
        C(sign*87.52,side*15,z,1.37,.2,recess,.34,.35,'x');
      }
    }
    for(let i=0;i<9;i++)B(sign*(31+i*5),-23.15,128.1,.57,.35,i%4===0?4.6:2.3,graphite,.14);
  }
  // Equipment plate and status lights stay constant for every task.
  B(-48,-23.34,142,36,.9,12,graphite,.32);
  B(-61,-23.86,142,6,.3,8,blue,.12);
  for(let i=0;i<3;i++)B(-47+i*1.5,-23.85,144-i*2.5,18+i*3,.25,1.1,'#e7eceb');
  for(let i=0;i<3;i++){
    front(42+7*i,-23.3,142,2.15,.9,black,.25);
    front(42+7*i,-23.9,142,1.32,.5,i===0?'#51efc1':'#3b6463',i===0?-1:.22);
  }
  // Camera bracket, sealed enclosure, focus and aperture collars.
  B(0,-25,142,48,5,31,graphite,.6);
  B(0,-35.5,141.5,43,16,33,black,.26,.35);
  B(0,-43.8,141.5,41,1.5,31,graphite,.58);
  for(const u of [-17.5,17.5])for(const z of [130,153])screw(u,-44.65,z,1.57);
  front(0,-46,141.5,13,3,black,.54);
  front(0,-48,141.5,12,1.8,satin,.81);
  front(0,-51,141.5,11.7,5,rubber,.25);
  front(0,-54,141.5,11.3,1.4,'#2484b7',.58);
  front(0,-55,141.5,10.7,1.8,black,.68);
  front(0,-56,141.5,8.6,.68,'#0b1a32',.65,.1);
  front(0,-56.36,141.5,6,.28,'#184274',.83,.08);
  front(0,-56.59,141.5,3.9,.27,'#061424',.46,.09);
  front(-3.3,-56.61,144.9,1.36,.3,'#82c6ee',.12,.13);
  // Drive flange, gasket, indexing ring and powder-coated robot wrist.
  C(0,0,164,29,4,black,.34);
  C(0,0,168,34,5,satin,.72);
  C(0,0,171.6,33,2.2,steel,.74);
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4;
    C(Math.cos(a)*29,Math.sin(a)*29,173.3,2.45,1.5,graphite,.67);
  }
  C(0,0,177.5,24.5,10,black,.5);
  C(0,0,182.7,26,3.2,blue,.33);
  C(0,0,188,27,8,satin,.72);
  C(0,0,193,27.5,2.5,graphite,.56);
  C(0,0,212,29,36,'#e3e8ec',.35,.39);
  C(0,0,231,28,2,steel,.69);
  C(0,0,370,26.75,276,'#d8e1e6',.48);
  // Cable gland with a rounded strain relief and service loop to the wrist.
  C(0,-35,160,4.9,4,satin,.81);
  C(0,-35,165,3.5,6,black,.25);
  for(let i=0;i<=23;i++){
    const t=i/23;
    ball(x,-35-3*Math.sin(Math.PI*t)+8*t*t*t,168+39*t+4*Math.sin(Math.PI*t),2.6,rubber,.08,.61);
  }
}
