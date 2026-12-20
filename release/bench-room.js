// Millimetres, Z up. The top of the working surface is Z=0. Fixtures and
// props stay outside the central 380 × 300 mm test area in every workcell.
function benchRoom({box,cyl},room) {
  const alloy='#afb9bd', satin='#ced5d5', rail='#788687', steel='#586570', black='#27343f';
  const ink='#17212c', paper='#f6f5ed', resin='#eff2ef', ivory='#dcded7', yellow='#f2bf29';
  const blue='#285787', navy='#244468', gum='#323f45';
  const lab=room==='lab', pack=room==='packing';
  const metal=(x,y,z,w,d,h,color=alloy)=>box(x,y,z,w,d,h,color,.72,.34);
  const socket=(x,y,z,r=4)=>{
    cyl(x,y,z+.2,r,1.1,steel,.82,.3);
    cyl(x,y,z+.8,r*.54,.18,ink,.18);
  };
  const hollow=(x,y,z,r,h)=>{
    cyl(x,y,z+h/2,r,h,alloy,.9,.28);
    cyl(x,y,z+h,r*.62,.3,ink);
  };
  function tag(x,y,z,w,h) {
    box(x,y,z,w,.5,h,paper);
    // Code bars and a wide human-readable line at a scale where the
    // individual letters are below a pixel. The label carries no task data.
    box(x-w*.19,y-.35,z+h*.22,w*.45,.35,h*.095,steel);
    for(let i=0;i<8;i++)box(x+w*(i-3.5)*.103,y-.35,z-h*.125,w*(i%3===0?.073:.036),.35,h*.37,ink);
  }
  function extrusion(x,y,z,h) {
    metal(x,y,z,34,34,h,satin);
    box(x,y-17,z,6,1,h,steel);
    box(x-Math.sign(x)*17,y,z,1,6,h,steel);
  }
  function beacon(x,y,z) {
    cyl(x,y,z+3,22,6,steel,.72);
    cyl(x,y,z+42,7,80,satin,.92,.25);
    cyl(x,y,z+95,15,29,black);
    ['#46dfa0','#d89b31','#a43e35'].forEach((color,i)=>{
      cyl(x,y,z+126+i*37,15,34,color,i===0?-1:.05,.25);
      cyl(x,y,z+144+i*37,16,3,black);
    });
    cyl(x,y,z+224,15,10,black);
  }

  // The windows wrap around the machine. Separate lights, mullions, wall
  // returns and rails give parallax at the two ends of the camera sweep.
  box(0,0,-771,5400,4500,22,'#abb2b3');
  for(const s of [-1,1]){
    box(1640*s,0,450,30,4200,2700,lab?ivory:'#aab9bc');
    box(s*1618,230,490,20,2130,635,'#c6e0e7',-1);
    for(const y of [-820,-230,360,950,1310])metal(s*1601,y,480,25,30,680);
    for(const h of [160,460,820])metal(s*1601,230,h,25,2180,26,satin);
    box(s*1210,480,-227,478,620,1000,lab?resin:steel);
    metal(s*1210,480,295,508,648,44);
    for(let i=-1;i<2;i++)box(s*1210,168,182+i*66,401,16,52,lab?ivory:rail);
  }
  box(0,1500,500,3840,40,2650,lab?'#e6e9e6':'#b7c2c0');
  box(0,1476,466,3000,12,578,'#d1e7f3',-1);
  for(let i=-3;i<=3;i++)metal(498*i,1455,466,34,22,633,satin);
  for(const z of [167,453,768])metal(0,1455,z,3080,22,32,alloy);
  for(const x of [-755,755]){
    metal(x,775,333,120,130,2200,'#94a1a8');
    box(x,707,70,120,8,340,yellow);
  }
  // There is no sky gap below the horizon when looking past the bench.
  box(0,943,-323,3080,506,820,lab?'#c7d4d9':'#718490');
  metal(0,943,106,3110,546,40);
  for(const x of [-336,336])for(const y of [-245,245])metal(x,y,-416,58,58,688);
  metal(0,0,-52,740,550,44,black);
  metal(0,0,-26,740,550,9,rail);
  box(0,0,-16.5,740,550,11,lab?resin:pack?steel:'#879599',lab ? .08 : .43);
  for(const y of [-268,268])metal(0,y,-8,740,12,6,satin);

  function partsBin(x,y,width,depth,h,color) {
    const side=3,lip=h*.46,z=-11;
    box(x,y,z+2,width,depth,4,color);
    box(x,y+depth/2-2,z+h/2,width,4,h,color);
    for(const sign of [-1,1]){
      box(x+sign*(width-side)/2,y,z+h/2,side,depth,h,color);
      box(x+sign*(width-side)/2,y,z+h-2,side*2,depth,4,color);
      box(x+sign*width*.41,y-depth/2,z+h/2,width*.16,4,h,color);
    }
    box(x,y-depth/2,z+lip/2,width,4,lip,color);
    box(x,y-depth/2-2,z+lip,width,6,4,color);
    box(x,y-depth/2-3,z+lip/2,width*.58,3,lip*.65,navy);
    box(x,y-depth/2-5,z+lip/2,width*.53,2,lip*.53,paper);
    for(let i=-1;i<=1;i++)hollow(x+i*width*.19,y+5,z+4,8,lip+8+i*4);
  }

  function machineShop(){
    // Aluminium T-slot plate with inset tracks, end screws and registration marks.
    metal(0,0,-8,438,338,6,steel);
    for(let i=0;i<6;i++){
      const x=-180+72*i;
      metal(x,0,-3,69,334,6,i%2?'#b0babb':'#b8c2c3');
      for(const y of [-158,158])socket(x,y,0,4.7);
    }
    for(const sign of [-1,1]){
      for(let i=-5;i<=5;i++){
        cyl(205*sign,i*24,.08,3.9,.16,'#5f6a70',.5);
        cyl(205*sign,i*24,.22,2.7,.16,'#36454a');
      }
      const y=sign*179;
      metal(0,y,-4,438,15,14);
      box(0,y,3,431,4,.45,steel);
      for(const x of [-198,-114,114,198])socket(x,y,3,4);
      for(const x of [-208,208]){
        box(x,sign*144,.22,4,31,.44,yellow);
        box(x-Math.sign(x)*12,sign*158,.22,28,4,.44,yellow);
      }
    }
    for(let i=0;i<3;i++)partsBin(-286,187-133*i,119,117,79,[blue,'#45658e',navy][i]);
    // A stop block and captive knob near the right-hand edge.
    for(const y of [-70,74]){
      metal(282,y,-3,103,66,16);
      metal(270,y,12,78,30,16,steel);
      cyl(285,y,24,12,10,satin,.8,.23);
      cyl(285,y,39,18,21,black,.16);
      cyl(285,y,50,10,2,steel,.8);
      box(235,y,22,13,30,9,yellow);
    }
    // Rear assembly rail, terminal blocks and a pneumatic manifold.
    for(const x of [-346,346])extrusion(x,252,269,560);
    metal(0,247,40,670,30,70);
    for(const z of [17,57])box(0,231,z,670,3,6,steel);
    for(let i=0;i<7;i++){
      const x=-206+i*21;
      metal(x,229,51,19,42,74,i%2?alloy:satin);
      box(x,204,73,16,10,20,navy);
      cyl(x,198,41,6,14,steel,.56,.26,'y');
      cyl(x,189,41,7,5,blue,.2,.35,'y');
      cyl(x,186,41,3,.81,ink,.4,.38,'y');
    }
    metal(136,218,44,121,48,110,ivory);
    tag(134,193,41,63,36);
    for(const x of [97,175])box(x,192,75,10,6,10,x===97?'#6ce383':'#eff4dc',-1);
    beacon(287,222,-11);
    // Steel cabinet and a windowed CNC enclosure behind the station.
    box(-480,925,338,660,485,422,resin);
    box(-493,675,362,537,19,328,steel);
    box(-493,660,362,482,17,280,'#5f7b88',.2,.28);
    metal(-493,645,362,14,25,280);
    for(const x of [-538,-448])metal(x,628,349,18,28,157,satin);
    box(391,910,297,531,466,340,alloy);
    for(const z of [195,289,383]){
      box(391,666,z,490,31,86,blue);
      metal(390,645,z+24,425,16,11,satin);
    }
  }

  function parcel(x,y,z,w,d,h,label=true) {
    const kraft=h>115?'#bb8752':'#d09f69';
    box(x,y,z+h/2,w,d,h,kraft);
    box(x,y,z+h+.28,w*.19,d,.56,'#e2bc83',.08,.42);
    box(x,y-d/2-.28,z+h*.84,w*.19,.56,h*.32,'#dbb57c',.08,.42);
    box(x,y,z+h+.6,.9,d,.12,'#967143');
    if(label)tag(x-w*.195,y-d/2-.56,z+h*.39,w*.38,h*.36);
    box(x+w*.255,y,z+h+.4,w*.255,d*.44,.8,paper);
  }
  function shipping(){
    // Flat graphite belt on a steel bed with rollers and yellow side guards.
    box(0,0,-5.5,441,319,11,'#657273',.08,.72);
    for(const sign of [-1,1]){
      for(let i=0;i<6;i++)cyl(sign*(232+24*i),0,-11,11,321,i%2?alloy:satin,.9,.23,'y');
      metal(0,sign*167,-3,740,11,16,satin);
      box(0,sign*174,1,739,6,24,yellow);
      for(let i=-4;i<=4;i++)socket(i*81,sign*167,5,3.8);
      for(let i=-7;i<=7;i++)box(28*i,sign*154,.08,13,3,.16,'#d2d1b9');
    }
    // Cartons rest on a shallow loading shelf behind the belt.
    metal(0,220,-6,728,83,10);
    parcel(-256,220,-1,184,80,107);
    parcel(-92,220,-1,122,79,68);
    parcel(235,219,-1,152,79,93);
    parcel(241,219,93,108,72,58,false);
    // Photoeye on an adjustable stanchion.
    metal(83,219,39,16,17,81,steel);
    box(83,212,79,36,38,60,navy);
    cyl(83,190,81,11,12,ink,.28,.35,'y');
    cyl(83,183,81,7,3,'#455767',.88,.18,'y');
    box(93,192,57,5,2,5,'#a5f789',-1);
    for(const x of [-855,-109,637,1383])box(x,642,431,38,52,825,navy);
    for(const z of [145,426,707]){
      metal(173,891,z,2244,467,34);
      box(173,639,z,2244,43,36,'#b06838');
      for(let i=0;i<6;i++){
        const x=-646+i*370;
        parcel(x,843,z+18,247+i%3*38,321,143+((i+z)%4)*23,false);
      }
    }
  }

  function instrument(x,y,w,h) {
    // Benchtop oscilloscope with an inset bezel, trace and control bank.
    box(x,y,h/2+9,w,69,h,ivory);
    box(x,y-36,h/2+9,w-7,6,h-8,resin);
    const screen=x-w*.17, z=h/2+10;
    box(screen,y-40,z,w*.58,5,h*.74,black);
    box(screen,y-43,z,w*.52,3,h*.62,'#203f50');
    for(let i=-3;i<=3;i++)box(screen+i*w*.062,y-45,z,1,1,h*.6,'#46626c');
    for(let i=-2;i<=2;i++)box(screen,y-45,z+i*h*.104,w*.51,1,1,'#476570');
    for(let i=0;i<22;i++){
      const level=.14*h*Math.sin(i*.53);
      const slope=.14*h*Math.sin((i+1)*.53)-level;
      box(screen+(i-10.5)*w*.022,y-46,z+level+slope/2,w*.022+.4,1,Math.abs(slope)+1.2,'#80d8a9',-1);
    }
    for(let i=0;i<3;i++){
      const x0=x+w*.18+i*24;
      cyl(x0,y-44,z+19,i===2?10:7,15,i===2?blue:alloy,.32,.42,'y');
      for(let j=0;j<3;j++)box(x0,y-41,z-j*10,12,6,6,j===0?'#8aa5be':steel);
      cyl(x0,y-44,z-34,6,16,rail,.86,.34,'y');
    }
  }
  function electronics(){
    // Blue ESD mat on a white laminate counter.
    box(0,0,-6,736,521,10,'#e6eae9');
    box(0,0,-.5,468,334,1,'#7699b2',.01,.82);
    for(const sign of [-1,1]){
      box(sign*224,0,.06,1.3,308,.12,'#b8d3dd');
      box(0,sign*154,.06,449,1.3,.12,'#b8d3dd');
      for(let i=-20;i<=20;i++){
        const length=i%5===0?8:3;
        box(i*10,sign*(154+length/2),.12,1.3,length,.24,'#d6e3e9');
      }
    }
    for(const x of [-210,210])socket(x,-143,.09,6);
    for(const x of [-346,346])extrusion(x,244,279,560);
    metal(0,217,4,660,92,10);
    instrument(-156,225,232,113);
    for(let i=0;i<3;i++){
      const x=52+37*i;
      cyl(x,223,49,15,79,ivory,0,.31);
      cyl(x,223,72,15.2,11,i===0?navy:'#8794ab');
      cyl(x,223,94,11,13,blue);
    }
    // Fixture tray and populated circuit boards along the right edge.
    for(const y of [-76,82]){
      box(296,y,3,108,130,8,ivory);
      box(296,y,8,95,117,2,'#3a6750');
      for(const x of [273,317]){
        box(x,y,12,24,28,6,ink);
        box(x,y+41,15,30,22,12,satin,.82);
        for(let i=-2;i<=2;i++)box(x+i*5,y-34,10,2.5,16,2,'#d9b46b',.65);
      }
    }
    for(const y of [-72,80]){
      box(-293,y,4,104,137,10,alloy);
      for(let i=0;i<4;i++){
        const x=-327+i*22;
        cyl(x,y,15,6,112,i%2?blue:gum,.23,.34,'y');
        cyl(x,y-44,15,6.3,9,ivory,.26,.31,'y');
      }
    }
    for(const x of [-497,259,1015]){
      box(x,968,332,625,471,409,ivory);
      box(x,724,353,493,18,288,satin);
      box(x,711,353,455,14,248,'#9fb8c6',.22,.24);
      metal(x,699,353,10,15,248);
      metal(x+47,685,353,18,22,109);
    }
  }
  if(lab)electronics();
  else if(pack)shipping();
  else machineShop();
}
