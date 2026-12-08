const fs = require('fs');

// 1. Patch RenderFP.js
let fp = fs.readFileSync('js/game/RenderFP.js', 'utf8');

// Update decor props list
fp = fp.replace(
  "'lighthouse','sailboat','picnic','palm','surfbords','rack','mannequin'].includes(d.m)",
  "'lighthouse','sailboat','picnic','palm','surfbords','rack','mannequin','torii','bridge','pier'].includes(d.m)"
);

// Add sprite rendering for @torii, @bridge, @pier
const oldSpriteHook = "}else if(['plant','planter','topiary','palm'].includes(k)){";
const newProps = `}else if(k==='torii'){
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
      ` + oldSpriteHook;

fp = fp.replace(oldSpriteHook, newProps);

// Update vending machine visuals
const oldVending = "else{g.fillStyle='#d8bf9a';for(let i=0;i<3;i++)g.fillRect(54,93+i*39,111,8);}";
const newVending = `else if(k==='vending'){
          g.fillStyle='rgba(255,250,220,.85)';
          for(let r=0;r<3;r++){
            g.fillRect(52,92+r*42,117,24);
            for(let d=0;d<5;d++){
              g.fillStyle=['#c83838','#3888c8','#38a848','#e8a828','#a838a8'][d];
              g.fillRect(56+d*23,94+r*42,14,20);
            }
          }
          g.fillStyle='#1c242c';g.fillRect(55,208,110,20);
        }else{g.fillStyle='#d8bf9a';for(let i=0;i<3;i++)g.fillRect(54,93+i*39,111,8);}`;
fp = fp.replace(oldVending, newVending);

// Update billboard height and charCanvas dimensions
fp = fp.replace(
  "charCanvas = document.createElement('canvas'); charCanvas.width = 80; charCanvas.height = 105;",
  "charCanvas = document.createElement('canvas'); charCanvas.width = 80; charCanvas.height = 120;"
);

fp = fp.replace(
  "bc.clearRect(0,0,80,105);",
  "bc.clearRect(0,0,80,120);"
);

fp = fp.replace(
  "TS.Art.drawSprite(bc, nid, 40, 91, 'down', 0, { colors: it.e && it.e.npc ? { body: it.e.npc.color, npcId: it.e.npc.id } : {}, npc: it.e && it.e.npc });",
  "TS.Art.drawSprite(bc, nid, 40, 110, 'down', 0, { colors: it.e && it.e.npc ? { body: it.e.npc.color, npcId: it.e.npc.id } : {}, npc: it.e && it.e.npc });"
);

fp = fp.replace(
  "const h=clamp(350*1.5/2.3/front,9,900),w=h*.67;",
  "const h=clamp(380*1.65/2.3/front,9,900),w=h*.60;"
);

fp = fp.replace(
  "ctx.drawImage(b,sx-w/2,horizon+h*.35-h,w,h);",
  "ctx.drawImage(b,sx-w/2,horizon+h*.42-h,w,h);"
);

// Add scenic cherry blossom petals in outdoor maps
const oldRain = "if(!indoor&&weather==='rain')for(let i=0;i<34;i++){let x=(i*117+world.time*90)%W,y=(i*53+world.time*190)%H;ctx.strokeStyle='rgba(232,246,255,.30)';ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-6,y+19);ctx.stroke();}";
const newAtmosphere = oldRain + `
    if(!indoor&&(m.id==='shrine'||m.id==='riverside'||m.id==='square')&&weather!=='rain'){
      const t=world.time;
      for(let i=0;i<24;i++){
        const px=(i*97+t*45+Math.sin(t*1.5+i)*35)%W,py=(i*73+t*55+Math.cos(t*1.2+i*2)*25)%H;
        ctx.save();ctx.translate(px,py);ctx.rotate(t*2+i);
        ctx.fillStyle=i%3===0?'rgba(255,190,210,.65)':'rgba(255,220,230,.55)';
        ctx.beginPath();ctx.ellipse(0,0,4.5,2.2,0.4,0,7);ctx.fill();ctx.restore();
      }
    }`;
fp = fp.replace(oldRain, newAtmosphere);

fs.writeFileSync('js/game/RenderFP.js', fp, 'utf8');
console.log('Successfully patched RenderFP.js!');

// 2. Patch Render3D.js for proportional character scale
let r3d = fs.readFileSync('js/game/Render3D.js', 'utf8');
r3d = r3d.replace(
  "const CH = 1.22, SPR_W = SW / SS / TILE * CH, SPR_H = SH / SS / TILE * CH, SPR_SINK = 12 / SS / TILE * CH;",
  "const CH = 1.65, SPR_W = SW / SS / TILE * CH * 0.72, SPR_H = SH / SS / TILE * CH, SPR_SINK = 10 / SS / TILE * CH;"
);
fs.writeFileSync('js/game/Render3D.js', r3d, 'utf8');
console.log('Successfully patched Render3D.js!');
