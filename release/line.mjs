// Oblique machine diagram. Station one is a live miniature of the actual grid.
export function lineArt(w,step,approved=false){
 const ink='#173844',teal='#0d8373',amber='#e47935';
 let art='<svg viewBox="0 0 1000 224" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Input grid, assembly arm, inspection scanner and delivery pallet"><defs><pattern id="haz" width="14" height="8" patternUnits="userSpaceOnUse" patternTransform="skewX(-30)"><rect width="14" height="8" fill="#ffb973"/><rect width="6" height="8" fill="#28434b"/></pattern></defs>';
 const face=(p,c,stroke='none',a=1)=>art+='<polygon points="'+p+'" fill="'+c+'" stroke="'+stroke+'" opacity="'+a+'"/>';
 const rect=(x,y,b,h,c,r=0)=>art+='<rect x="'+x+'" y="'+y+'" width="'+b+'" height="'+h+'" rx="'+r+'" fill="'+c+'"/>';
 const dot=(x,y,r,c)=>art+='<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>';
 const line=(x,y,u,v,c,s=2)=>art+='<path d="M'+x+' '+y+'L'+u+' '+v+'" stroke="'+c+'" stroke-width="'+s+'" stroke-linecap="round"/>';
 const block=(x,y,b,h,d,top='#e8eeeb',front='#a0b6bb',side='#637d87')=>{
  const off=.72*d;rect(x,y-h,b,h,front);
  face([[x,y-h],[x+off,y-h-d],[x+b+off,y-h-d],[x+b,y-h]],top);
  face([[x+b,y],[x+b,y-h],[x+b+off,y-h-d],[x+b+off,y-d]],side);
 };
 const box=(x,y,b=39,h=32,d=23)=>{
  block(x,y,b,h,d,'#ffd09a',amber,'#a54a20');
  rect(x+b*.42,y-h,b*.19,h*.37,'#ffdebc');face([[x+b*.42,y-h],[x+b*.61,y-h],[x+b*.61+.72*d,y-h-d],[x+b*.42+.72*d,y-h-d]],'#fff1da');
  rect(x+5,y-11,b*.35,6,'#ffefdc',1);for(let i=0;i<4;i++)rect(x+6+i*2,y-10,1,4,ink)
 };
 for(let j=0;j<4;j++){
  const x=22+248*j;
  art+='<ellipse cx="'+(x+108)+'" cy="183" rx="108" ry="19" fill="#163a41" opacity=".075"/>';
  if(j===step)art+='<ellipse cx="'+(x+106)+'" cy="178" rx="110" ry="25" stroke="'+(j===3&&!approved?amber:teal)+'" stroke-width="1.6" stroke-dasharray="5 6" fill="none"/>';
 }
 for(let k=0;k<3;k++){
  const x=173+k*248;
  for(const i of [13,106])block(x+i,177,9,37,6,'#91a6ab','#637a80',ink);
  block(x,157,137,13,54,'#b2c3c5',ink,'#677f88');
  for(let i=4;i<135;i+=9){line(x+i,141,x+i+35,93,'#617b85',5);line(x+i,140,x+i+34,93,'#e1e9e9',2)}
  for(let i=5;i<132;i+=14)dot(x+i,150,1.8,'#86a4aa');
  if(k===1)box(x+52,134,34,27,20);
  if(k===2&&approved)box(x+67,135,35,28,20)
 }
 for(let k=0;k<4;k++){
  const x=29+248*k;
  block(x,183,142,13,85,'#68878b',ink,'#33525a');
  block(x,171,142,12,85,'#dce8e6','#a0b7b9','#78979d');
  rect(x+8,173,32,7,teal,1);
  for(let j=0;j<4;j++)rect(x+96+8*j,174,5,4,'#7d999e')
 }
 const sz=Math.min(132/w.width,77/w.height);
 const gx=35+(132-sz*w.width)/2,gy=155-(77-sz*w.height)/2;
 const project=(x,y)=>[gx+x*sz+(w.height-y)*sz*.72,gy-(w.height-y)*sz];
 for(let i=0;i<=w.width;i++)line(...project(i,0),...project(i,w.height),'#a2bbbd',.8);
 for(let i=0;i<=w.height;i++)line(...project(0,i),...project(w.width,i),'#a2bbbd',.8);
 for(const [x,y] of [...w.walls].sort((a,b)=>a[1]-b[1]))block(...project(x,y+1),sz*.95,Math.min(13,sz*1.15),sz*.94,'#637e84','#264b55','#112d39');
 block(...project(w.start[0],w.start[1]+w.robot),sz*w.robot,8,sz*w.robot,'#74d9ba',teal,'#025346');
 block(...project(w.goal[0],w.goal[1]+w.robot),sz*w.robot,5,sz*w.robot,'#ffbc80',amber,'#97481c');
 // Routing arm with two articulated links and end effector.
 block(299,144,51,14,32,'#8ca5a6',ink,'#385863');
 block(307,128,36,22,22,'#7ac5b5',teal,'#105951');
 const arm=(a,b,c,d)=>{line(a,b,c,d,ink,33);line(a,b,c,d,'#f38a38',26);line(a,b-6,c,d-6,'#ffc075',4)};
 arm(333,105,367,31);arm(367,31,438,59);
 for(const [x,y] of [[333,105],[367,31],[438,59]]){dot(x,y,17,ink);dot(x,y,12,'#68848a');dot(x,y,8,'#e9efec');dot(x,y,3,ink)}
 rect(430,70,15,14,ink);rect(416,82,42,7,ink,2);rect(416,86,5,14,ink);rect(453,86,5,14,ink);
 box(414,135,36,28,19);rect(285,159,55,7,'url(#haz)');
 // Optical inspection gate.
 block(613,99,19,67,15,'#c3d8d5',teal,ink);
 block(678,148,21,90,14,'#7cc9b4',teal,'#0c504a');
 box(600,141,43,34,24);
 face('584,63 673,63 659,138 568,138','#58ded3','none',.21);line(581,104,662,104,'#10bca6',2);
 block(563,152,22,92,14,'#63beae',teal,'#07544b');
 block(559,66,145,28,33,'#69c6b4',teal,'#005449');
 rect(602,43,62,18,ink,3);
 for(let j=0;j<5;j++)rect(610+j*10,48,6,7,j===step?'#ffd195':'#62dcc2');
 block(682,28,9,12,6,'#ffc38c',step>=2?teal:amber,ink);rect(565,132,16,9,'url(#haz)');
 // Dispatch on slatted pallet.
 for(let i=0;i<6;i++)block(787+i*18,150,15,8,62,'#edc394','#b58259','#79543b');
 for(let i=0;i<2;i++){box(824+43*i,114);box(800+43*i,143)}
 box(836,88);box(811,111);
 dot(913,77,24,'#fff');dot(913,77,20,approved?teal:'#526c75');
 if(approved){line(903,78,910,85,'white',4);line(910,85,924,69,'white',4)}
 else {rect(905,75,16,13,'white',2);art+='<path d="M908 76V71a5 5 0 0 1 10 0v5" fill="none" stroke="white" stroke-width="3"/>'}
 return art+'</svg>'
}
