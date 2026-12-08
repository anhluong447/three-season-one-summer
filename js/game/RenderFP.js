/* First-person software renderer. The THREE renderer is preferred on GPUs with WebGL;
   this CPU Canvas raycaster preserves the same POV, navigation, collisions and story
   interactions when WebGL is unavailable (file:// and sandboxed Chromium included).
   Layered coastal skies, perspective floors, textured architecture and genuine
   object billboards (NOT giant full-height walls for trees and furniture).
   Rendering stays completely offline; collision remains owned by TS.FP. */
(function(root) {
 'use strict';
 const TS=root.TS, W=800,H=576;
 const color=(hex)=>{const v=parseInt((hex||'#777777').replace('#',''),16);return [(v>>16)&255,(v>>8)&255,v&255]};
 const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
 const shade=(c,n)=>`rgb(${clamp(c[0]*n,0,255)|0},${clamp(c[1]*n,0,255)|0},${clamp(c[2]*n,0,255)|0})`;
 const matPalette={g:'#799b7b',p:'#c6b1a0',s:'#e8cda0',w:'#6eafc5',t:'#789a7d',b:'#b09c91',d:'#a67d6f',f:'#af9b86',c:'#a87c61',k:'#806358',T:'#9f7a5b',R:'#a66e81',h:'#62916f',F:'#a7ac7b',x:'#9eaaa8',u:'#ad716a',l:'#9eaaa8',n:'#ae8466',m:'#8984a0',P:'#504854',o:'#8bbdbf',v:'#c5ae88',y:'#a8abb1'};
 const props=['t','h','l','n','T','o','x','P','F'];
 const structure=['b','k','m','c'];
 let current=null, floor, ftx, pixels, tiles=[], propSprites={}, charCanvas=null, charCtx=null;
 const rnd=n=>((Math.sin(n*12.9898)*43758.5453)%1+1)%1;
 function prepare(m){
   if(current===m.id)return;
   current=m.id;tiles=[];
   for(let z=0;z<m.h;z++)for(let x=0;x<m.w;x++){
     const ch=m.rows[z][x]; if(props.includes(ch)){
       // Skip sprawling hedge interiors, retain recognizable edges.
       if(ch==='h' && x>0 && z>0 && m.rows[z-1][x]==='h' && m.rows[z][x-1]==='h') continue;
       tiles.push({ch,x:x+.5,z:z+.5});
     }
   }
   // Existing map decoration data drives scene dressing in the software renderer,
   // too: first-person should not lose the furniture seen in 3D/top-down.
   const decor=window.TS_DATA?.['decor.json']?.[m.id]||[];
   for(const d of decor){
     if(!d.m || typeof d.x!=='number'||typeof d.y!=='number')continue;
     if(['sofa','armchair','wardrobe','window','frame','clock','plant','floorlamp','pendant',
         'bookstack','chandelier','topiary','statue','globe','cart','crates','barrel',
         'umbrella','boat','lifeguard','mailbox','vending','claw','planter','bench',
         'lighthouse','sailboat','picnic','palm','surfbords','rack','mannequin','torii','bridge','pier','shrine_lantern','saisenbako','sakura_tree','willow','espresso_machine','pastry_case','neon_sign','outdoor_cafe','chozubachi','tatami_table'].includes(d.m)){
       tiles.push({ch:'@'+d.m,x:d.x,z:d.y});
     }
   }
   floor=document.createElement('canvas');floor.width=240;floor.height=174;
   ftx=floor.getContext('2d',{willReadFrequently:true});pixels=ftx.createImageData(240,174);
 }
 function smoothRect(ctx,x,y,w,h,r){ctx.beginPath();ctx.roundRect(x,y,w,h,r);}
 function sprite(ch){
   if(propSprites[ch])return propSprites[ch];
   const c=document.createElement('canvas');c.width=220;c.height=310;const g=c.getContext('2d');
   let v;
   if(ch.startsWith('@')){
     const k=ch.slice(1);
     const wall=['window','frame','clock'].includes(k);
     if(wall){
       const x=45,y=74,w=130,h=130;
       g.fillStyle='#54495b';smoothRect(g,x-7,y-7,w+14,h+14,5);g.fill();
       g.fillStyle=k==='window'?'#83b6c2':k==='frame'?'#bc9a83':'#e6d9bd';g.fillRect(x,y,w,h);
       if(k==='window'){
         const v=g.createLinearGradient(x,y,x+w,y+h);v.addColorStop(0,'#dbe6db');v.addColorStop(1,'#5c96b5');g.fillStyle=v;g.fillRect(x+5,y+5,w-10,h-10);
         g.fillStyle='#c9b7aa';g.fillRect(107,y,7,h);g.fillRect(x,y+60,w,7);
       }else if(k==='clock'){
         g.fillStyle='#f5e8cd';g.beginPath();g.arc(110,140,48,0,7);g.fill();g.strokeStyle='#89705c';g.lineWidth=5;g.stroke();
         g.strokeStyle='#46435a';g.beginPath();g.moveTo(110,140);g.lineTo(110,111);g.moveTo(110,140);g.lineTo(131,155);g.stroke();
       }else{g.fillStyle='#8d778d';g.fillRect(x+14,y+14,w-28,h-28);g.fillStyle='#c2b0af';g.beginPath();g.ellipse(110,139,24,39,0,0,7);g.fill();}
     }else if(['sofa','armchair','picnic'].includes(k)){
       const arm=k==='armchair'?40:14;
       const grad=g.createLinearGradient(0,130,0,290);grad.addColorStop(0,k==='picnic'?'#bb9578':'#ad8294');grad.addColorStop(1,'#745b78');g.fillStyle=grad;
       smoothRect(g,arm,151,220-arm*2,96,15);g.fill();g.fillStyle='#7a5a61';smoothRect(g,arm,219,220-arm*2,57,12);g.fill();
       g.fillStyle='#55465b';g.fillRect(arm+16,264,13,27);g.fillRect(183-arm,264,13,27);
     }else if(['wardrobe','vending','claw','mannequin','rack'].includes(k)){
       g.fillStyle=k==='claw'?'#bf85b2':k==='vending'?'#c77b83':'#9b7b73';smoothRect(g,34,58,153,232,10);g.fill();
       g.fillStyle=k==='claw'?'#d8c5e6':k==='vending'?'#3e586f':'#bfa492';g.fillRect(45,80,131,154);
       if(k==='wardrobe'){g.strokeStyle='#64545b';g.lineWidth=3;g.beginPath();g.moveTo(110,80);g.lineTo(110,235);g.stroke();g.fillStyle='#f8daa7';g.fillRect(100,166,4,6);g.fillRect(115,166,4,6);}
       else if(k==='vending'){
          g.fillStyle='rgba(255,250,220,.85)';
          for(let r=0;r<3;r++){
            g.fillRect(52,92+r*42,117,24);
            for(let d=0;d<5;d++){
              g.fillStyle=['#c83838','#3888c8','#38a848','#e8a828','#a838a8'][d];
              g.fillRect(56+d*23,94+r*42,14,20);
            }
          }
          g.fillStyle='#1c242c';g.fillRect(55,208,110,20);
        }else{g.fillStyle='#d8bf9a';for(let i=0;i<3;i++)g.fillRect(54,93+i*39,111,8);}
     }else if(k==='torii'){
        g.fillStyle='#c73828';
        g.fillRect(35,60,16,230); g.fillRect(169,60,16,230);
        g.fillRect(20,100,180,14);
        g.fillRect(10,52,200,18);
        g.fillStyle='#261b1a'; g.fillRect(6,46,208,8);
        g.fillRect(103,70,14,30);
      }else if(k==='bridge'){
        g.fillStyle='#9e9b96';smoothRect(g,20,180,180,30,4);g.fill();
        g.strokeStyle='#5a5854';g.lineWidth=4;g.stroke();
        for(let i=0;i<5;i++){g.fillStyle='#8a8782';smoothRect(g,26+i*38,150,14,60,3);g.fill();}
      }else if(k==='pier'){
        g.fillStyle='#7a604c';smoothRect(g,15,200,190,50,6);g.fill();
        g.strokeStyle='#4e3a2b';g.lineWidth=3;
        for(let i=0;i<7;i++){g.beginPath();g.moveTo(25+i*25,200);g.lineTo(25+i*25,250);g.stroke();}
      }else if(k==='shrine_lantern'){
        g.fillStyle='#787570';smoothRect(g,75,250,70,40,4);g.fill();
        g.fillRect(96,160,28,95);
        g.fillStyle='#5c5955';smoothRect(g,65,145,90,18,3);g.fill();
        g.fillStyle='#fff0b0';g.fillRect(72,95,76,50);
        g.fillStyle='#3a3834';g.fillRect(72,95,76,8);g.fillRect(72,137,76,8);
        for(let i=0;i<4;i++)g.fillRect(80+i*18,95,6,50);
        g.fillStyle='#6b6762';smoothRect(g,55,75,110,22,5);g.fill();
        g.fillStyle='#8a8580';g.beginPath();g.arc(110,70,12,0,7);g.fill();
      }else if(k==='saisenbako'){
        g.fillStyle='#8a4a28';smoothRect(g,40,160,140,100,6);g.fill();
        g.strokeStyle='#4a2210';g.lineWidth=4;g.strokeRect(40,160,140,100);
        g.fillStyle='#e8b840';for(let i=0;i<6;i++)g.fillRect(52+i*20,168,12,84);
        g.fillStyle='#2a140a';g.fillRect(48,162,124,6);
      }else if(k==='chozubachi'){
        g.fillStyle='#65625e';smoothRect(g,50,180,120,80,12);g.fill();
        g.fillStyle='#5090b0';g.beginPath();g.ellipse(110,195,45,18,0,0,7);g.fill();
        g.strokeStyle='#a89060';g.lineWidth=5;g.beginPath();g.moveTo(70,175);g.lineTo(150,190);g.stroke();
        g.fillStyle='#c8b080';smoothRect(g,140,180,18,16,2);g.fill();
      }else if(k==='sakura_tree'){
        g.fillStyle='rgba(18,29,36,.2)';g.beginPath();g.ellipse(112,294,65,11,0,0,7);g.fill();
        g.strokeStyle='#5a4238';g.lineCap='round';g.lineWidth=18;g.beginPath();g.moveTo(112,290);g.lineTo(113,115);g.stroke();
        for(let i=0;i<65;i++){
          const x=109+(rnd(i+8)*2-1)*90,y=118+(rnd(i*2+9)*2-1)*95,r=24+rnd(i*9)*16;
          const v2=g.createRadialGradient(x-7,y-7,2,x,y,r);
          v2.addColorStop(0,'#ffe0ea');v2.addColorStop(0.6,'#f5a8be');v2.addColorStop(1,'#d97595');
          g.globalAlpha=0.85;g.fillStyle=v2;g.beginPath();g.ellipse(x,y,r*.95,r*.75,rnd(i)*2,0,7);g.fill();
        }
        g.globalAlpha=1;
      }else if(k==='willow'){
        g.strokeStyle='#4a382c';g.lineWidth=16;g.beginPath();g.moveTo(110,290);g.lineTo(110,110);g.stroke();
        for(let i=0;i<18;i++){
          const bx=50+i*8,by=100+rnd(i)*30;
          g.strokeStyle='#5a8a50';g.lineWidth=3;g.beginPath();g.moveTo(110,110);g.quadraticCurveTo(bx,by,bx-10+rnd(i*3)*20,240+rnd(i*2)*40);g.stroke();
        }
      }else if(k==='espresso_machine'){
        g.fillStyle='#b8c0c8';smoothRect(g,55,140,110,120,6);g.fill();
        g.fillStyle='#2a2d32';g.fillRect(65,155,90,40);
        g.fillStyle='#e8a030';g.beginPath();g.arc(90,175,8,0,7);g.arc(130,175,8,0,7);g.fill();
        g.fillStyle='#3a3a40';g.fillRect(80,210,60,12);
        g.fillStyle='#f0f0f0';smoothRect(g,95,225,30,25,3);g.fill();
      }else if(k==='pastry_case'){
        g.fillStyle='#654321';smoothRect(g,40,210,140,55,4);g.fill();
        g.fillStyle='rgba(180,225,245,.45)';smoothRect(g,45,130,130,85,10);g.fill();
        g.strokeStyle='rgba(255,255,255,.7)';g.lineWidth=2;g.stroke();
        g.fillStyle='#e8a850';smoothRect(g,60,175,25,18,4);g.fill();
        g.fillStyle='#d85060';smoothRect(g,95,175,25,18,4);g.fill();
        g.fillStyle='#704020';smoothRect(g,130,175,25,18,4);g.fill();
      }else if(k==='neon_sign'){
        g.fillStyle='#1c1825';smoothRect(g,60,60,100,160,8);g.fill();
        g.strokeStyle='#ff3070';g.lineWidth=5;g.strokeRect(65,65,90,150);
        const ng=g.createRadialGradient(110,140,10,110,140,80);
        ng.addColorStop(0,'rgba(255,50,120,.5)');ng.addColorStop(1,'rgba(255,50,120,0)');
        g.fillStyle=ng;g.fillRect(30,30,160,220);
        g.fillStyle='#fff0f8';g.font='bold 36px sans-serif';g.textAlign='center';g.fillText('夢',110,130);g.fillText('光',110,180);
      }else if(k==='outdoor_cafe'){
        g.fillStyle='#d84848';g.beginPath();g.moveTo(110,60);g.lineTo(40,130);g.lineTo(180,130);g.closePath();g.fill();
        g.fillStyle='#f0e8d8';for(let i=0;i<3;i++){
          g.beginPath();g.moveTo(110,60);g.lineTo(60+i*40,130);g.lineTo(75+i*40,130);g.closePath();g.fill();
        }
        g.strokeStyle='#4a4038';g.lineWidth=6;g.beginPath();g.moveTo(110,130);g.lineTo(110,260);g.stroke();
        g.fillStyle='#8a6040';smoothRect(g,65,210,90,20,4);g.fill();
        g.fillStyle='#5a4030';smoothRect(g,40,225,25,45,3);g.fill();smoothRect(g,155,225,25,45,3);g.fill();
      }else if(k==='tatami_table'){
        g.fillStyle='#6d503b';smoothRect(g,45,210,130,35,5);g.fill();
        g.fillStyle='#4a3525';g.fillRect(55,245,15,30);g.fillRect(150,245,15,30);
        g.fillStyle='#506840';smoothRect(g,25,255,35,16,4);g.fill();smoothRect(g,160,255,35,16,4);g.fill();
        g.fillStyle='#c8d8c0';g.beginPath();g.arc(110,210,9,0,7);g.fill();
      }else if(['plant','planter','topiary','palm'].includes(k)){
       g.fillStyle='#bc8d83';smoothRect(g,75,236,73,58,10);g.fill();g.fillStyle='#665d54';g.fillRect(81,249,61,6);
       g.strokeStyle='#69775d';g.lineWidth=9;g.beginPath();g.moveTo(111,236);g.lineTo(112,110);g.stroke();
       for(let i=0;i<26;i++){const a=i*9.15,x=110+Math.sin(a)*76*(.38+rnd(i)),y=127+Math.cos(a)*73*(.36+rnd(i+15));g.fillStyle=i%4?'#709b7b':'#acc49c';g.beginPath();g.ellipse(x,y,17,11,a,0,7);g.fill();}
     }else if(['pendant','floorlamp','chandelier'].includes(k)){
       g.strokeStyle='#5f5666';g.lineWidth=6;g.beginPath();g.moveTo(111,k==='floorlamp'?279:0);g.lineTo(111,158);g.stroke();
       const v=g.createRadialGradient(110,159,1,110,159,90);v.addColorStop(0,'rgba(255,230,166,.76)');v.addColorStop(1,'rgba(255,226,175,0)');g.fillStyle=v;g.fillRect(16,55,188,196);
       g.fillStyle='#f1d5a7';g.beginPath();g.moveTo(74,156);g.lineTo(145,156);g.lineTo(125,200);g.lineTo(92,200);g.fill();
     }else if(['bookstack','globe'].includes(k)){
       for(let i=0;i<6;i++){g.fillStyle=['#be8b76','#6d8a92','#89769a'][i%3];smoothRect(g,66+i%3*7,265-i*17,100,18,2);g.fill();}
     }else if(['statue','lighthouse'].includes(k)){
       g.fillStyle='#c3bbad';g.fillRect(86,113,49,165);g.fillStyle='#748aa0';g.beginPath();g.moveTo(81,116);g.lineTo(112,88);g.lineTo(140,116);g.fill();
     }else if(['cart','crates','barrel','boat','sailboat','umbrella','mailbox','lifeguard'].includes(k)){
       g.fillStyle=['#b98f79','#997a6a','#a88d87'][k.length%3];smoothRect(g,37,188,154,100,10);g.fill();
       g.strokeStyle='#6e5559';g.lineWidth=5;g.strokeRect(49,205,130,58);
     }else {g.fillStyle='#9b8e75';smoothRect(g,45,188,127,93,16);g.fill();}
   }else if(ch==='t'){
     g.fillStyle='rgba(18,29,36,.2)';g.beginPath();g.ellipse(112,294,65,11,0,0,7);g.fill();
     g.strokeStyle='#755a50';g.lineCap='round';g.lineWidth=16;g.beginPath();g.moveTo(112,290);g.lineTo(113,119);g.stroke();
     g.strokeStyle='#806258';g.lineWidth=6;for(const [x,y] of [[52,115],[168,98],[72,158],[151,145]]){g.beginPath();g.moveTo(111,195);g.quadraticCurveTo((x+110)/2,110,x,y);g.stroke();}
     for(let i=0;i<58;i++){
       const x=109+(rnd(i+8)*2-1)*86,y=126+(rnd(i*2+9)*2-1)*93;
       const r=22+rnd(i*9)*15;v=g.createRadialGradient(x-7,y-7,2,x,y,r);
       const pink=i%11<2;v.addColorStop(0,pink?'#f6cbd0':'#adc49a');v.addColorStop(.6,pink?'#e7acb8':'#699a80');v.addColorStop(1,pink?'#bf869e':'#4f7d73');
       g.globalAlpha=.8;g.fillStyle=v;g.beginPath();g.ellipse(x,y,r*.92,r*.70,rnd(i)*2,0,7);g.fill();
     }g.globalAlpha=1;
     for(let i=0;i<34;i++){const x=108+(rnd(i*18)*2-1)*88,y=110+(rnd(i*19)*2-1)*92;g.fillStyle=i%2?'#ffe5d5':'#d6a6bb';g.fillRect(x,y,2+rnd(i)*4,2+rnd(i+1)*4);}
   } else if(ch==='h'||ch==='F'){
     g.fillStyle='rgba(17,30,34,.2)';g.beginPath();g.ellipse(110,293,85,10,0,0,7);g.fill();
     const grad=g.createLinearGradient(0,163,0,290);grad.addColorStop(0,ch==='F'?'#8db28a':'#80ab89');grad.addColorStop(1,'#426e62');g.fillStyle=grad;
     smoothRect(g,12,176,197,112,27);g.fill();
     for(let i=0;i<34;i++){const x=15+rnd(i+1)*190,y=160+rnd(i+21)*99;
       g.fillStyle=ch==='F'?(i%3?'#edc5ba':'#e9d68f'):(i%3?'#6c9b78':'#b9cc99');g.beginPath();g.arc(x,y,3+rnd(i+2)*8,0,7);g.fill();}
   } else if(ch==='l'){
     g.fillStyle='rgba(16,25,37,.2)';g.beginPath();g.ellipse(109,296,38,9,0,0,7);g.fill();
     g.strokeStyle='#383d54';g.lineCap='round';g.lineWidth=9;g.beginPath();g.moveTo(109,289);g.lineTo(109,70);g.stroke();
     g.strokeStyle='#d9c8a0';g.lineWidth=2;g.stroke();
     g.fillStyle='#3e4554';g.fillRect(79,42,61,9);g.beginPath();g.moveTo(78,44);g.lineTo(109,21);g.lineTo(140,44);g.fill();
     const glow=g.createRadialGradient(109,72,4,109,72,81);glow.addColorStop(0,'rgba(255,231,167,.65)');glow.addColorStop(1,'rgba(255,231,167,0)');g.fillStyle=glow;g.fillRect(25,0,168,166);
     g.fillStyle='#f8e6b5';g.fillRect(87,52,44,54);g.strokeStyle='#404454';g.lineWidth=4;g.strokeRect(87,52,44,54);
   } else if(ch==='n'){
     g.fillStyle='rgba(24,27,39,.17)';g.beginPath();g.ellipse(109,294,80,10,0,0,7);g.fill();
     g.strokeStyle='#515361';g.lineWidth=8;g.beginPath();g.moveTo(42,287);g.lineTo(53,198);g.moveTo(169,286);g.lineTo(163,198);g.stroke();
     for(let i=0;i<4;i++){g.fillStyle=i%2?'#b17c60':'#c49070';smoothRect(g,34,174+i*19,150,13,4);g.fill();}
     g.fillStyle='#694e49';smoothRect(g,30,259,162,15,4);g.fill();
   } else if(ch==='o'){
     g.fillStyle='rgba(22,51,77,.17)';g.beginPath();g.ellipse(112,295,99,12,0,0,7);g.fill();
     g.fillStyle='#aab0a5';g.beginPath();g.ellipse(110,250,98,36,0,0,7);g.fill();
     g.fillStyle='#7cbdc4';g.beginPath();g.ellipse(110,243,85,26,0,0,7);g.fill();
     g.fillStyle='#d4ccc0';g.fillRect(98,177,24,75);g.beginPath();g.ellipse(110,181,56,17,0,0,7);g.fill();
     g.fillStyle='#78bbca';g.beginPath();g.ellipse(110,178,50,12,0,0,7);g.fill();
     g.strokeStyle='rgba(225,250,255,.9)';g.lineWidth=3;
     for(let i=0;i<9;i++){let x=75+i*9;g.beginPath();g.moveTo(110,157);g.quadraticCurveTo(x,120+i%3*5,x,181);g.stroke();}
   } else if(ch==='x'){
     g.strokeStyle='#c4c3b4';g.lineWidth=9;g.beginPath();g.moveTo(25,195);g.lineTo(25,288);g.moveTo(193,195);g.lineTo(193,288);g.stroke();
     g.strokeStyle='#878f92';g.lineWidth=12;g.beginPath();g.moveTo(20,208);g.lineTo(199,208);g.moveTo(20,257);g.lineTo(199,257);g.stroke();
   } else if(ch==='T'){
     g.fillStyle='rgba(22,16,19,.22)';g.beginPath();g.ellipse(109,289,76,9,0,0,7);g.fill();
     g.fillStyle='#80625b';g.fillRect(43,208,10,76);g.fillRect(166,208,10,76);g.fillStyle='#bc8d69';smoothRect(g,23,200,172,26,8);g.fill();
   } else if(ch==='P'){
     g.fillStyle='#302c3b';smoothRect(g,22,175,177,94,9);g.fill();g.fillStyle='#555366';g.fillRect(31,256,10,37);g.fillRect(183,256,10,37);
     g.fillStyle='#ded8c8';g.fillRect(33,239,155,14);for(let i=0;i<12;i++){g.fillStyle='#33323d';g.fillRect(39+i*12,239,6,10);}
   }
   propSprites[ch]=c;return c;
 }
 function skyline(ctx,m,horizon,yaw,slot,weather){
   if(m.indoor){
     ctx.strokeStyle='rgba(255,234,198,.09)';ctx.lineWidth=7;
     for(let i=0;i<7;i++){let x=i*150+((yaw*45)%150);ctx.beginPath();ctx.moveTo(400,horizon+25);ctx.lineTo(x,-30);ctx.stroke();}
     return;
   }
   const shift=yaw*45;
   // haze, distant mountains and coherent sea horizon (no UI baked into scenery).
   const haze=ctx.createLinearGradient(0,horizon-115,0,horizon+10);haze.addColorStop(0,'rgba(249,224,198,0)');haze.addColorStop(1,slot===3?'rgba(69,89,133,.58)':'rgba(219,218,207,.5)');ctx.fillStyle=haze;ctx.fillRect(0,horizon-115,W,125);
   ctx.beginPath();ctx.moveTo(0,horizon-33);
   for(let x=-90;x<950;x+=30)ctx.lineTo(x,horizon-65-Math.sin((x+shift)*.008)*23-Math.sin((x+shift)*.024)*12);
   ctx.lineTo(950,horizon+14);ctx.lineTo(0,horizon+14);ctx.closePath();ctx.fillStyle=slot===3?'#455575':'#93a7a8';ctx.fill();
   if(['beach','square','hotel','rooftop','arcade'].includes(m.id)){
     ctx.fillStyle=slot===3?'#3b5b77':'#86b3bd';ctx.fillRect(0,horizon-13,W,36);
     for(let i=0;i<22;i++){const x=((i*139+shift*1.5)%870+870)%870-35,y=horizon-7+i%3*6;ctx.fillStyle=slot===3?'rgba(182,216,229,.19)':'rgba(239,247,236,.40)';ctx.fillRect(x,y,12+i%4*7,1.4);}
   }
   for(let i=0;i<21;i++){
     let x=((i*67+shift*.55)%950+950)%950-75;
     const yy=horizon+5-(i%3)*2,ww=12+(i%3)*7,hh=12+(i%4)*8;
     ctx.fillStyle=slot===3?'#56647b':'#d4c4ab';ctx.fillRect(x,yy-hh,ww,hh);ctx.fillStyle=slot===3?'#64738a':'#b58a7c';ctx.beginPath();ctx.moveTo(x-3,yy-hh);ctx.lineTo(x+ww/2,yy-hh-8);ctx.lineTo(x+ww+3,yy-hh);ctx.fill();
     if(slot===3){ctx.fillStyle='#e7cc8e';ctx.fillRect(x+ww/3,yy-hh+5,3,4);}
   }
   for(let i=0;i<11;i++){
     const cx=((i*131+shift*.4)%1020+1020)%1020-100,cy=42+i%5*37;
     ctx.fillStyle=weather==='rain'?'rgba(230,232,247,.14)':slot===3?'rgba(221,230,255,.1)':'rgba(255,246,230,.28)';
     ctx.beginPath();ctx.ellipse(cx,cy,59,14,0,0,7);ctx.ellipse(cx+20,cy-8,45,18,0,0,7);ctx.fill();
   }
 }
 function draw(world){
   const fp=TS.FP,m=world.map,ctx=world.ctx;if(!fp||!m)return;
   prepare(m);const slot=TS.GameState.slot,weather=TS.GameState.weather(),indoor=!!m.indoor;
   const sn=Math.sin(fp.yaw),cs=-Math.cos(fp.yaw),rx=Math.cos(fp.yaw),rz=Math.sin(fp.yaw);
   const bob=fp.moving?Math.sin(fp.bob)*2:0;
   const horizon=clamp(282+Math.tan(fp.pitch)*154+bob,85,470);
   const sky=ctx.createLinearGradient(0,0,0,horizon+15);
   const top=indoor?m.id==='hotel'?'#62576b':'#413950':slot===3?'#182849':slot===2?'#896f95':weather==='rain'?'#647d96':'#6ba2bc';
   const bot=indoor?m.id==='hotel'?'#b4a39c':'#9f8d86':slot===3?'#65738d':slot===2?'#f4b799':weather==='rain'?'#b7bfc9':'#d7dcd3';
   sky.addColorStop(0,top);sky.addColorStop(1,bot);ctx.fillStyle=sky;ctx.fillRect(0,0,W,H);
   skyline(ctx,m,horizon,fp.yaw,slot,weather);
   const light=slot===3?.64:slot===2?.82:weather==='rain'?.85:1;
   const raw=pixels.data,cw=240,ch=174;
   // Perspective floor tiles. Cache ImageData; derive stone joints / plank seams.
   const far=390;
   for(let y=0;y<ch;y++){
     const sy=(y+.5)*H/ch;if(sy<horizon)continue;
     const dep=clamp(far/(sy-horizon+7),.2,70),xx0=fp.x+sn*dep,zz0=fp.z+cs*dep,span=dep*.83;
     for(let x=0;x<cw;x++){
       const u=(x+.5)/cw*2-1,xx=xx0+rx*span*u,zz=zz0+rz*span*u,ix=Math.floor(xx),iz=Math.floor(zz),tt=(m.rows[iz]||'')[ix]||'p';
       const col=color(matPalette[tt]||'#b7a99a');const a=xx-Math.floor(xx),b=zz-Math.floor(zz),joint=(a<.028||b<.028),grain=((ix*17+iz*13+x*3+y*7)%13)*.008;
       const k=Math.max(.6,1-dep*.009)*light*(joint?.82:1)*(1+grain);
       const o=(y*cw+x)*4;raw[o]=col[0]*k;raw[o+1]=col[1]*k;raw[o+2]=col[2]*k;raw[o+3]=255;
     }
   }
   ftx.putImageData(pixels,0,0);ctx.imageSmoothingEnabled=true;
   const line=clamp((horizon/H*ch)|0,0,ch-1);ctx.drawImage(floor,0,line,cw,ch-line,0,horizon,W,H-horizon);
   // Cast architectural walls. Trees, furniture and fences remain physical
   // collision obstacles but render as correctly scaled, transparent props.
   const rays=240,rw=W/rays,depth=new Float32Array(rays),matDepth=new Float32Array(rays);
   for(let i=0;i<rays;i++){
     const plane=(2*(i+.5)/rays-1)*.77,dx=sn+rx*plane,dz=cs+rz*plane;
     let tx=Math.floor(fp.x),tz=Math.floor(fp.z),ux=Math.abs(1/dx),uz=Math.abs(1/dz),stepX,stepZ,ddx,ddz;
     if(dx<0){stepX=-1;ddx=(fp.x-tx)*ux;}else{stepX=1;ddx=(tx+1-fp.x)*ux;}
     if(dz<0){stepZ=-1;ddz=(fp.z-tz)*uz;}else{stepZ=1;ddz=(tz+1-fp.z)*uz;}
     let hit=false,side=0,ch0='';
     for(let q=0;q<49;q++){
       if(ddx<ddz){ddx+=ux;tx+=stepX;side=0;}else{ddz+=uz;tz+=stepZ;side=1;}
       if(tx<0||tz<0||tx>=m.w||tz>=m.h)break;
       ch0=m.rows[tz][tx];if(structure.includes(ch0)){hit=true;break;}
     }
     const dist=hit?Math.max(.08,side?ddz-uz:ddx-ux):75;depth[i]=dist;
     if(!hit||dist>57)continue;
     const bcol=color(matPalette[ch0]),h=ch0==='c'?1.25:ch0==='m'?1.75:ch0==='k'?2.2:2.65;
     const height=clamp(380*h/2.2/dist,1,1600),topY=horizon-height*.64,bottY=horizon+height*.36;
     const fog=clamp(1-dist*.022,.38,1),lit=light*(side?.68:.98)*fog;
     ctx.fillStyle=shade(bcol,lit);ctx.fillRect(i*rw,topY,rw+1,bottY-topY);
     const wallHit=(side?fp.x+dist*dx:fp.z+dist*dz),uv=(wallHit-Math.floor(wallHit));
     // Window/brick textures drawn in perspective.
     if(uv<.055||uv>.94){ctx.fillStyle='rgba(55,43,63,.19)';ctx.fillRect(i*rw,topY,rw+1,height);}
     if(ch0==='k'){
       const stripe=(uv*7)%1;ctx.fillStyle=stripe<.25?'rgba(215,170,110,.57)':'rgba(46,47,79,.46)';ctx.fillRect(i*rw,topY+height*.14,rw+1,height*.54);
       ctx.fillStyle='rgba(255,226,192,.25)';ctx.fillRect(i*rw,topY+height*.71,rw+1,2);
     }else if(ch0==='b'){
       ctx.fillStyle='rgba(252,223,206,.10)';
       for(let j=1;j<6;j++)ctx.fillRect(i*rw,topY+height*j/6,rw+1,Math.max(1,1.8/dist));
       // Recessed windows with wide interval, no giant blank green walls.
       if(uv>.26&&uv<.75){ctx.fillStyle='rgba(50,58,80,.35)';ctx.fillRect(i*rw,topY+height*.24,rw+1,height*.30);}
     }else if(ch0==='c'||ch0==='m'){
       ctx.fillStyle='rgba(237,219,185,.24)';ctx.fillRect(i*rw,topY+height*.12,rw+1,Math.max(1,3/dist));
     }
   }
   // World-space scenery, depth sorted. A tree is a tree, not a wall.
   const visible=[];
   for(const a of tiles){const xx=a.x-fp.x,zz=a.z-fp.z,front=xx*sn+zz*cs,lat=xx*rx+zz*rz;
     if(front<=.28||front>25||Math.abs(lat/front)>.92)continue;
     const sx=W*.5+lat/front*W*.65,ri=clamp((sx/W*rays)|0,0,rays-1);
     if(front>depth[ri]+.4)continue;
     visible.push({a,front,sx});
   }
   visible.sort((a,b)=>b.front-a.front);
   for(const v of visible){
     const im=sprite(v.a.ch),u=v.a.ch;
     const height=({t:2.8,h:.9,l:2.7,n:.8,T:.8,o:1.35,x:.92,P:1.4,F:.65})[u]||(u[0]==='@'?(['lighthouse','palm','chandelier'].includes(u.slice(1))?2.8:1.6):1);
     const spriteH=clamp(390*height/2.4/v.front,3,1200),spriteW=spriteH*(u==='t'?.68:u==='o'?1.2:1.06);
     ctx.drawImage(im,v.sx-spriteW/2,horizon+spriteH*.37-spriteH,spriteW,spriteH);
   }
   // NPC and heroine billboards, respecting architectural occlusion.
   const characters=[...world.ambient.map(e=>({id:(e.npc && e.npc.id) || e.id || 'villager',e})),...world.heroines.map(e=>({id:e.id,e}))];
   characters.sort((a,b)=>Math.hypot((b.e.rx??b.e.x)+.5-fp.x,(b.e.ry??b.e.y)+.5-fp.z)-Math.hypot((a.e.rx??a.e.x)+.5-fp.x,(a.e.ry??a.e.y)+.5-fp.z));
   if (!charCanvas) {
      charCanvas = document.createElement('canvas'); charCanvas.width = 48; charCanvas.height = 64;
      charCtx = charCanvas.getContext('2d');
    }
    const VILLAGER_NAMES = {
      gen: 'Bác ngư dân Gen', bo: 'Bác làm vườn Bo', ume: 'Cụ bà Ume', lan: 'Cô Lan Barista',
      rei: 'Game thủ Rei', pip: 'Mọt sách Pip', sora: 'Người bán dạo Sora', hana: 'Bé bán hoa Hana',
      taro: 'Nhóc Taro', mina: 'Tiểu thư Mina', ota: 'Lễ tân Ota', oka: 'Thủ thư Oka',
      hayashi: 'Quản lý Hayashi', sunbather: 'Cô gái tắm nắng', kenji: 'Người giao hàng Kenji',
      tanaka: 'Học giả Tanaka', patron: 'Khách trọ Patron'
    };
    const b = charCanvas, bc = charCtx;
    for(const it of characters){const e=it.e,xx=(e.rx??e.x)+.5-fp.x,zz=(e.ry??e.y)+.5-fp.z,front=xx*sn+zz*cs,lat=xx*rx+zz*rz;
      if(front<.25||front>16||Math.abs(lat/front)>1)continue;
      const sx=W/2+lat/front*W*.65,ri=clamp((sx/W*rays)|0,0,rays-1);if(front>depth[ri]+.28)continue;
      const personH=clamp(275/front,10,540);
      const canvasH=personH*(64/52), canvasW=canvasH*(48/64);
      const feetY=horizon+137/front;
      const drawY=feetY-canvasH*(58/64);
      const nid = it.id === 'villager' ? ((it.e && it.e.npc && it.e.npc.id) || 'villager') : it.id;
      bc.clearRect(0,0,48,64);
      TS.Art.drawSprite(bc, nid, 24, 58, 'down', 0, { colors: it.e && it.e.npc ? { body: it.e.npc.color, npcId: it.e.npc.id } : {}, npc: it.e && it.e.npc });
      ctx.drawImage(b,sx-canvasW/2,drawY,canvasW,canvasH);
      if(front<4.2){
        const friendly = VILLAGER_NAMES[nid] || (it.e && it.e.npc && it.e.npc.name) || 'Người dân';
        const label = it.id==='villager' ? ((TS.Strings && TS.Strings.has && TS.Strings.has('villager.' + nid + '.name')) ? TS.Strings.get('villager.' + nid + '.name') : friendly) : (it.id[0].toUpperCase()+it.id.slice(1));
        ctx.fillStyle='rgba(30,24,44,.78)';smoothRect(ctx,sx-48,drawY-26,96,19,6);ctx.fill();ctx.fillStyle='#f9ede2';ctx.font='bold 12px sans-serif';ctx.textAlign='center';ctx.fillText(label,sx,drawY-12);
      }
    }
    const cx=W/2,cy=H*.51;
   ctx.lineWidth=4;ctx.strokeStyle='rgba(26,23,39,.64)';ctx.beginPath();ctx.moveTo(cx-9,cy);ctx.lineTo(cx-3,cy);ctx.moveTo(cx+3,cy);ctx.lineTo(cx+9,cy);ctx.moveTo(cx,cy-9);ctx.lineTo(cx,cy-3);ctx.moveTo(cx,cy+3);ctx.lineTo(cx,cy+9);ctx.stroke();ctx.lineWidth=1.8;ctx.strokeStyle='#fff6e5';ctx.stroke();
   if(world.focus){ctx.fillStyle='rgba(28,22,44,.86)';smoothRect(ctx,cx-112,cy+23,224,31,9);ctx.fill();ctx.fillStyle='#ffe3ac';ctx.font='bold 13px sans-serif';ctx.textAlign='center';ctx.fillText('E · '+world.focusLabel(world.focus),cx,cy+43);}
   const vignette=ctx.createRadialGradient(400,265,160,400,288,565);vignette.addColorStop(0,'rgba(17,16,29,0)');vignette.addColorStop(1,'rgba(14,14,33,.35)');ctx.fillStyle=vignette;ctx.fillRect(0,0,W,H);
   if(!indoor&&weather==='rain')for(let i=0;i<34;i++){let x=(i*117+world.time*90)%W,y=(i*53+world.time*190)%H;ctx.strokeStyle='rgba(232,246,255,.30)';ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-6,y+19);ctx.stroke();}
    if(!indoor&&(m.id==='shrine'||m.id==='riverside'||m.id==='square')&&weather!=='rain'){
      const t=world.time;
      for(let i=0;i<24;i++){
        const px=(i*97+t*45+Math.sin(t*1.5+i)*35)%W,py=(i*73+t*55+Math.cos(t*1.2+i*2)*25)%H;
        ctx.save();ctx.translate(px,py);ctx.rotate(t*2+i);
        ctx.fillStyle=i%3===0?'rgba(255,190,210,.65)':'rgba(255,220,230,.55)';
        ctx.beginPath();ctx.ellipse(0,0,4.5,2.2,0.4,0,7);ctx.fill();ctx.restore();
      }
    }
 }
 TS.RFP={draw,software:true,version:2};
})(window);


/* Runtime integrity: prevent conversations through solid walls and repair
   async portrait redraw after an image becomes available. */
(function(){
 const TS=window.TS;
 const orig=TS.FP._focus;
 TS.FP._focus=function(world){
   const focus=orig.call(this,world);
   if(!focus||!(focus.type==='heroine'||focus.type==='npc'))return focus;
   const ex=(focus.e.rx??focus.e.x)+.5,ez=(focus.e.ry??focus.e.y)+.5;
   const dx=ex-this.x,dz=ez-this.z,d=Math.hypot(dx,dz);
   // Step along the sight line and stop before the target tile. This avoids
   // selecting characters who are behind walls, cabinets or bookcases.
   for(let step=.18;step<d-.42;step+=.12){
     const ix=Math.floor(this.x+dx*step/d),iz=Math.floor(this.z+dz*step/d);
     const c=world.map.rows[iz]?.[ix];
     if(c==='b'||c==='k'||c==='m'||c==='c')return null;
   }
   return focus;
 };
 const cache={};const base=TS.Art.drawPortrait;
 // Keep the original picture data for fallback; portrait redraw is scheduled
 // after asset loading, including on Save/Load and delayed scene changes.
 TS.Art.drawPortrait=function(ctx,id,expr,w,h,dim){
   const src=(window.TS_PAINTED_ASSETS||{})[id];
   if(!src)return base.apply(this,arguments);
   let im=cache[id];
   if(!im){im=cache[id]=new Image();im.onload=()=>{
      for(const layer of TS.UI.stack||[]){
        if(layer.isDialogue&&layer.view?.portrait?.id===id&&layer.canvas){
          base.call(TS.Art,layer.canvas.getContext('2d'),id,layer.view.portrait.expr,layer.canvas.width,layer.canvas.height,layer.view.portrait.dim);
          TS.Art.drawPortrait(layer.canvas.getContext('2d'),id,layer.view.portrait.expr,layer.canvas.width,layer.canvas.height,layer.view.portrait.dim);
        }
      }
   };im.src=src;}
   if(!im.complete||!im.naturalWidth)return base.apply(this,arguments);
   ctx.clearRect(0,0,w,h);ctx.save();
   // Portrait assets already carry a soft transparent edge and have the exact
   // aspect ratio of the 300x390 conversation canvas.
   ctx.drawImage(im,0,0,w,h);
   if(expr==='sad'){ctx.fillStyle='rgba(45,57,99,.15)';ctx.fillRect(0,0,w,h);}
   if(expr==='angry'){ctx.fillStyle='rgba(129,40,55,.11)';ctx.fillRect(0,0,w,h);}
   if(expr==='shy'){const x=ctx.createRadialGradient(w*.53,h*.42,5,w*.53,h*.42,w*.53);x.addColorStop(0,'rgba(255,125,150,.11)');x.addColorStop(1,'rgba(255,125,150,0)');ctx.fillStyle=x;ctx.fillRect(0,0,w,h);}
   if(dim){ctx.fillStyle='rgba(23,21,45,.38)';ctx.fillRect(0,0,w,h);}ctx.restore();
 };
 // Camera state is part of the save-game, not just ephemeral renderer state.
 // Looking around while standing still must update the persisted facing direction.
 const savedReset=TS.FP.reset;
 TS.FP.reset=function(world){
   const loc=TS.GameState.location;
   const stored=loc.fpCamera && loc.fpCamera.map===world.mapId ? loc.fpCamera : null;
   savedReset.call(this,world);
   if(stored && Number.isFinite(stored.yaw)&&Number.isFinite(stored.pitch)){
     this.yaw=stored.yaw;this.pitch=stored.pitch;
   }
   loc.fpCamera={map:world.mapId,yaw:this.yaw,pitch:this.pitch};
 };
 const update=TS.FP.update;
 TS.FP.update=function(world,dt,input){
   update.call(this,world,dt,input);
   const loc=TS.GameState.location;
   if(world.mapId===loc.map){
      loc.dir=world.p.dir;
      loc.fpCamera={map:world.mapId,yaw:this.yaw,pitch:this.pitch};
   }
 };
 // The standard renderer should not use a screenshot containing fake dialogue
 // choices as a scenic CG. The clean beach artwork is now the keyed asset.
 document.documentElement.classList.add('ts-repaired');
})();

(function(){
 const TS=window.TS;
 const old=TS.Audio.loadSettings;
 TS.Audio.loadSettings=function(){old.call(this);
   try{const v=TS.Platform.storage.getItem('ts_fp_repair_v2');
     if(!v){this.settings.gfx='3d';this.settings.view='fp';
       TS.Platform.storage.setItem('ts_fp_repair_v2','1');this.saveSettings();}}
   catch(e){}
 };
})();
