const fs = require('fs');

let code = fs.readFileSync('js/game/RenderFP.js', 'utf8');

const targetStr = `   if (!charCanvas) {
     charCanvas = document.createElement('canvas'); charCanvas.width = 80; charCanvas.height = 120;
     charCtx = charCanvas.getContext('2d');
   }
   const b = charCanvas, bc = charCtx;
   for(const it of characters){const e=it.e,xx=(e.rx??e.x)+.5-fp.x,zz=(e.ry??e.y)+.5-fp.z,front=xx*sn+zz*cs,lat=xx*rx+zz*rz;
     if(front<.25||front>16||Math.abs(lat/front)>1)continue;
     const sx=W/2+lat/front*W*.65,ri=clamp((sx/W*rays)|0,0,rays-1);if(front>depth[ri]+.28)continue;
     const h=clamp(380*1.65/2.3/front,9,900),w=h*.60;
     const nid = it.id === 'villager' ? ((it.e && it.e.npc && it.e.npc.id) || 'villager') : it.id;
     bc.clearRect(0,0,80,120);
     TS.Art.drawSprite(bc, nid, 40, 110, 'down', 0, { colors: it.e && it.e.npc ? { body: it.e.npc.color, npcId: it.e.npc.id } : {}, npc: it.e && it.e.npc });
     ctx.drawImage(b,sx-w/2,horizon+h*.42-h,w,h);
     if(front<4.2){
       const label = it.id==='villager' ? ((it.e && it.e.npc && (TS.Strings ? TS.Strings.get(it.e.npc._k + '.name', it.e.npc.name) : it.e.npc.name)) || 'Người dân') : (it.id[0].toUpperCase()+it.id.slice(1));
       ctx.fillStyle='rgba(30,24,44,.78)';smoothRect(ctx,sx-48,horizon-h*.65-25,96,19,6);ctx.fill();ctx.fillStyle='#f9ede2';ctx.font='bold 12px sans-serif';ctx.textAlign='center';ctx.fillText(label,sx,horizon-h*.65-11);
     }
   }`;

// We can search for the start and end tokens
const startToken = "if (!charCanvas) {";
const endToken = "const cx=W/2,cy=H*.51;";

const startIdx = code.indexOf(startToken);
const endIdx = code.indexOf(endToken);

if (startIdx === -1 || endIdx === -1) {
  console.error('Could not find tokens in RenderFP.js');
  process.exit(1);
}

const replacement = `if (!charCanvas) {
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
    `;

code = code.slice(0, startIdx) + replacement + code.slice(endIdx);
fs.writeFileSync('js/game/RenderFP.js', code, 'utf8');
console.log('Successfully patched RenderFP.js with properly scaled FPV anime billboards!');
