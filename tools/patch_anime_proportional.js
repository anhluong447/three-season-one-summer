const fs = require('fs');

const code = fs.readFileSync('js/game/Anime.js', 'utf8');
const marker = '  // ================================================================== PROPORTIONAL ANIME SPRITE';
let splitIdx = code.indexOf(marker);
if (splitIdx === -1) {
    const oldMarker = '  // ================================================================== SPRITE';
    splitIdx = code.indexOf(oldMarker);
}
if (splitIdx === -1) {
    console.error('Marker not found in Anime.js');
    process.exit(1);
}

const portraitPart = code.slice(0, splitIdx);

const proportionalSpriteCode = `  // ================================================================== PROPORTIONAL ANIME SPRITE (1:5 Ratio, ~52px height)
  const SPRITE_HEIGHT = 52;
  const PROPORTIONAL = true;

  function drawSprite(ctx, id, x, y, dir, step, L, noShadow) {
    L = Object.assign({ body: '#46739f', pants: '#34405e', shoe: '#282422', skin: '#efc6a4', hair: '#4a3b2f', style: 'plain', hairStyle: 'short', eye: '#3a3040' }, L || {});
    const g = ctx, C = cfgOf(id, L);
    const s = step ? Math.sin(step * 6) : 0;
    const bob = step ? Math.abs(s) * 1.2 : 0;
    const side = dir === 'left' || dir === 'right', back = dir === 'up';
    g.save(); g.translate(Math.round(x), Math.round(y));

    // Multi-layered soft ambient contact shadow at feet
    if (!noShadow) {
      ell(g, 0, -0.6, 11, 3.4, 'rgba(12,18,32,.18)');
      ell(g, 0, -0.6, 7.5, 2.2, 'rgba(12,18,32,.22)');
      ell(g, 0, -0.6, 4.0, 1.3, 'rgba(12,18,32,.28)');
    }
    if (dir === 'left') g.scale(-1, 1);
    g.lineJoin = 'round'; g.lineCap = 'round';

    const skin = L.skin || '#efc6a4';
    const hair = L.hair || '#4a3b2f';
    const hairD = sh(hair, -0.28);
    const hairDD = sh(hair, -0.48);
    const hairL = mx(hair, C.hl || '#ffffff', id === 'yuki' ? 0.62 : 0.52);
    const hairO = sh(hair, -0.72);
    const skinLine = mx(skin, '#4a1e24', 0.58);
    const skinShade = ra(mx(skin, '#c06a6a', 0.25), 0.42);

    const style = L.style || 'plain';
    const hs = L.hairStyle || 'short';
    const role = L.role || id;
    const isGirl = id === 'mira' || id === 'yuki' || id === 'rin' || role === 'lan' || role === 'mina' || role === 'hana' || role === 'ume' || role === 'sunbather';
    const skirt = style === 'dress' || style === 'cardigan' || style === 'florist' || style === 'chic' || style === 'haori';
    const B = -bob;
    const sway = s * 1.8;

    const shaded = (c, x0, x1) => {
      const gr = g.createLinearGradient(x0, 0, x1, 0);
      gr.addColorStop(0, sh(c, 0.16));
      gr.addColorStop(0.55, c);
      gr.addColorStop(1, sh(c, -0.22));
      return gr;
    };
    const rr = (x0, y0, w, h, r, fill, stroke) => {
      A().roundRect(g, x0, y0, w, h, r);
      g.fillStyle = fill; g.fill();
      g.strokeStyle = stroke || ol(typeof fill === 'string' ? fill : L.body);
      g.lineWidth = 0.85; g.stroke();
    };

    // ---------- PROPORTIONAL ANATOMICAL LANDMARKS (Height ~52px)
    // Feet: 0, Knees: -12, Hips: -24, Waist: -30, Shoulders: -38, Chin: -41, Head: -46, Head Top: -52
    const Y_FEET = 0;
    const Y_HIPS = -24 + B * 0.3;
    const Y_WAIST = -30 + B * 0.6;
    const Y_SHOULDER = -38 + B;
    const Y_HEAD = -46 + B;

    // ---------- LEGS & SHOES (Length ~24px, Slender anime legs)
    const legs = (spread, a, b) => {
      [[-spread, a, -1], [spread, b, 1]].forEach(([lx, lift, sd]) => {
        const top = Y_HIPS, bot = -lift * 3.0;
        const legW = 3.0;
        let legCol = L.pants;
        if (id === 'rin') legCol = '#ffffff';
        else if (id === 'yuki') legCol = '#2a243c';
        else if (id === 'mira') legCol = skin;
        else if (skirt) legCol = role === 'hana' ? '#ffffff' : (role === 'ume' ? '#3a3444' : skin);

        const kneeY = (top + bot) / 2;
        rr(lx - legW / 2, top, legW, kneeY - top + 1, 1.4, shaded(legCol, lx - 2, lx + 2));
        rr(lx - legW * 0.45, kneeY, legW * 0.9, bot - kneeY - 1.5, 1.2, shaded(legCol, lx - 2, lx + 2));

        if (id === 'mira') {
          g.fillStyle = '#ffffff';
          g.fillRect(lx - legW / 2, bot - 4.5, legW, 3.0);
          g.strokeStyle = '#d9582b'; g.lineWidth = 0.6;
          g.beginPath(); g.moveTo(lx - legW / 2, bot - 3.2); g.lineTo(lx + legW / 2, bot - 3.2); g.stroke();
        } else if (id === 'rin') {
          g.strokeStyle = 'rgba(212,38,72,.6)'; g.lineWidth = 0.7;
          g.beginPath(); g.moveTo(lx - legW / 2 - 0.2, top + 3); g.lineTo(lx + legW / 2 + 0.2, top + 3); g.stroke();
        }

        let shoeCol = L.shoe || '#282422';
        if (id === 'mira') shoeCol = '#ffffff';
        else if (id === 'rin') shoeCol = '#9e1a38';
        else if (id === 'yuki') shoeCol = '#322634';
        else if (id === 'kaito') shoeCol = '#1a202c';
        else if (id === 'player') shoeCol = '#2a3b5c';

        g.beginPath();
        g.ellipse(lx + (side ? 1.0 : 0), bot - 1.2, 3.0, 1.8, 0, 0, 7);
        g.fillStyle = shoeCol; g.fill();
        g.strokeStyle = ol(shoeCol); g.lineWidth = 0.8; g.stroke();

        if (id === 'mira') {
          g.fillStyle = '#d9582b'; g.fillRect(lx - 2.2, bot - 0.8, 4.4, 1.0);
        } else if (id === 'player') {
          g.fillStyle = '#ffffff'; g.fillRect(lx - 2.2, bot - 0.8, 4.4, 1.0);
        } else if (id === 'rin') {
          g.fillStyle = '#f0d060'; g.beginPath(); g.arc(lx, bot - 1.6, 0.7, 0, 7); g.fill();
        }
      });
    };

    // ---------- TORSO & SKIRTS (Length ~14px)
    const torso = (w) => {
      const top = Y_SHOULDER, bot = Y_HIPS;
      const h = bot - top;
      const x0 = -w / 2;

      g.fillStyle = skin;
      g.fillRect(-1.8, top - 3.0, 3.6, 3.8);
      g.strokeStyle = skinLine; g.lineWidth = 0.7;
      g.strokeRect(-1.8, top - 3.0, 3.6, 3.8);

      if (skirt) {
        const skirtTop = Y_WAIST;
        const skirtBot = Y_HIPS + 3.5;
        let skirtCol = L.body;
        if (id === 'yuki') skirtCol = '#2a3458';
        else if (id === 'rin') skirtCol = '#ab284d';
        else if (role === 'hana') skirtCol = '#d96884';

        g.beginPath();
        g.moveTo(-w / 2 - 0.5, skirtTop);
        g.lineTo(-w / 2 - 2.8, skirtBot);
        g.quadraticCurveTo(0, skirtBot + 2.0, w / 2 + 2.8, skirtBot);
        g.lineTo(w / 2 + 0.5, skirtTop);
        g.closePath();
        g.fillStyle = shaded(skirtCol, -w - 3, w + 3); g.fill();
        g.strokeStyle = ol(skirtCol); g.lineWidth = 0.85; g.stroke();

        if (id === 'rin') {
          g.strokeStyle = '#ffffff'; g.lineWidth = 1.1;
          g.beginPath();
          g.moveTo(-w / 2 - 2.5, skirtBot - 0.4);
          g.quadraticCurveTo(0, skirtBot + 1.4, w / 2 + 2.5, skirtBot - 0.4);
          g.stroke();
          [-2.5, 0, 2.5].forEach(px => {
            g.strokeStyle = 'rgba(100,10,30,.35)'; g.lineWidth = 0.7;
            g.beginPath(); g.moveTo(px, skirtTop); g.lineTo(px * 1.3, skirtBot); g.stroke();
          });
        } else if (id === 'yuki') {
          [-2.8, -1.0, 1.0, 2.8].forEach(px => {
            g.strokeStyle = 'rgba(20,15,40,.4)'; g.lineWidth = 0.7;
            g.beginPath(); g.moveTo(px, skirtTop); g.lineTo(px * 1.25, skirtBot); g.stroke();
          });
        }
      } else if (id === 'mira') {
        const sTop = Y_WAIST, sBot = Y_HIPS + 2.4;
        g.beginPath();
        g.moveTo(-w / 2 - 0.3, sTop);
        g.lineTo(-w / 2 - 1.6, sBot);
        g.lineTo(w / 2 + 1.6, sBot);
        g.lineTo(w / 2 + 0.3, sTop);
        g.closePath();
        g.fillStyle = shaded('#283254', -w, w); g.fill();
        g.strokeStyle = ol('#283254'); g.lineWidth = 0.8; g.stroke();
        g.strokeStyle = '#ffffff'; g.lineWidth = 0.9;
        g.beginPath();
        g.moveTo(-w / 2 - 0.3, sTop); g.lineTo(-w / 2 - 1.4, sBot);
        g.moveTo(w / 2 + 0.3, sTop); g.lineTo(w / 2 + 1.4, sBot);
        g.stroke();
      }

      const topH = skirt ? (Y_WAIST - top + 1.2) : (id === 'mira' ? (Y_WAIST - top + 1.2) : h);
      rr(x0, top, w, topH, 2.2, shaded(L.body, x0, x0 + w));

      g.fillStyle = skin;
      g.beginPath();
      g.moveTo(-2.2, top); g.lineTo(2.2, top); g.lineTo(0, top + 3.0); g.closePath();
      g.fill();
    };

    // ---------- ARMS & HANDS (Length ~13px)
    const arm = (ax, swing, isLeft) => {
      const top = Y_SHOULDER + 1.0, len = 13 - Math.max(0, -swing) * 0.3;
      const aw = 2.8;
      let sleeveCol = L.body;
      if (id === 'rin') sleeveCol = '#c63d6e';
      else if (id === 'yuki') sleeveCol = '#6f63a8';
      else if (id === 'mira') sleeveCol = '#d9582b';
      else if (id === 'kaito') sleeveCol = '#3c4f6d';
      else if (id === 'player') sleeveCol = '#46739f';

      rr(ax - aw / 2, top, aw, len, 1.5, shaded(sleeveCol, ax - 2, ax + 2));

      if (id === 'mira') {
        g.strokeStyle = '#ffffff'; g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(ax, top + 1); g.lineTo(ax, top + len - 1); g.stroke();
      } else if (id === 'rin') {
        g.fillStyle = '#ffffff'; g.fillRect(ax - aw / 2, top + len - 2.0, aw, 2.0);
      } else if (id === 'kaito' || id === 'ota') {
        g.fillStyle = '#ffffff'; g.fillRect(ax - aw / 2, top + len - 1.6, aw, 1.6);
      }

      const hx = ax, hy = top + len + 0.6 + swing * 0.25;
      g.beginPath(); g.arc(hx, hy, 1.5, 0, 7);
      g.fillStyle = skin; g.fill();
      g.strokeStyle = skinLine; g.lineWidth = 0.7; g.stroke();
    };

    // ---------- HEAD FRONT VIEW (Proportional anime face, compact & delicate, width ~11px)
    const drawHeadFront = () => {
      const hy = Y_HEAD;
      g.beginPath();
      g.moveTo(-6.2, hy - 3);
      g.bezierCurveTo(-6.4, hy - 8.5, 6.4, hy - 8.5, 6.2, hy - 3);
      g.bezierCurveTo(6.4, hy + 2.5, 3.8, hy + 6.5, 0, hy + 6.5);
      g.bezierCurveTo(-3.8, hy + 6.5, -6.4, hy + 2.5, -6.2, hy - 3);
      g.closePath();
      g.fillStyle = skin; g.fill();
      g.strokeStyle = skinLine; g.lineWidth = 0.8; g.stroke();

      [-1, 1].forEach(sd => {
        g.beginPath(); g.ellipse(sd * 6.2, hy + 0.4, 1.4, 2.0, sd * 0.1, 0, 7);
        g.fillStyle = skin; g.fill();
        g.strokeStyle = skinLine; g.lineWidth = 0.7; g.stroke();
      });

      g.save();
      g.beginPath();
      g.moveTo(-6.2, hy - 3);
      g.bezierCurveTo(-6.4, hy - 8.5, 6.4, hy - 8.5, 6.2, hy - 3);
      g.bezierCurveTo(6.4, hy + 2.5, 3.8, hy + 6.5, 0, hy + 6.5);
      g.bezierCurveTo(-3.8, hy + 6.5, -6.4, hy + 2.5, -6.2, hy - 3);
      g.closePath(); g.clip();
      g.fillStyle = skinShade;
      g.fillRect(-7, hy - 8.5, 14, 3.0);
      g.restore();

      [-1, 1].forEach((sd) => {
        ell(g, sd * 3.8, hy + 2.5, 1.8, 0.9, 'rgba(255,110,135,.45)');
      });

      if (id === 'mira') {
        g.beginPath();
        g.moveTo(-1.4, hy + 4.2); g.quadraticCurveTo(0, hy + 5.5, 1.4, hy + 4.2);
        g.closePath();
        g.fillStyle = '#a0283c'; g.fill();
        g.strokeStyle = '#681422'; g.lineWidth = 0.6; g.stroke();
        g.fillStyle = '#ffffff';
        g.beginPath(); g.moveTo(-0.8, hy + 4.2); g.lineTo(-0.2, hy + 4.2); g.lineTo(-0.5, hy + 5.0); g.closePath(); g.fill();
      } else {
        g.strokeStyle = '#9c3444'; g.lineWidth = 0.7;
        g.beginPath(); g.moveTo(-1.2, hy + 4.4); g.quadraticCurveTo(0, hy + 5.1, 1.2, hy + 4.4); g.stroke();
      }

      [-1, 1].forEach((sd) => {
        const ex0 = sd * 3.0, ey = hy + 0.4;
        const ew = 1.8, eh = 2.6;

        if (role === 'gen' || role === 'ume') {
          g.strokeStyle = '#2a1a24'; g.lineWidth = 1.1;
          g.beginPath();
          g.moveTo(ex0 - sd * 1.6, ey + 0.6);
          g.quadraticCurveTo(ex0, ey - 1.1, ex0 + sd * 1.6, ey + 0.6);
          g.stroke();
          return;
        }

        g.save();
        g.beginPath();
        g.ellipse(ex0, ey, ew, eh, 0, 0, 7);
        g.clip();

        g.fillStyle = '#fdfaff'; g.fillRect(ex0 - 3, ey - 3, 6, 6);
        g.fillStyle = 'rgba(100,90,130,.22)'; g.fillRect(ex0 - 3, ey - 3, 6, 1.6);

        const ig = g.createLinearGradient(0, ey - 2.5, 0, ey + 2.5);
        ig.addColorStop(0, sh(C.iris, -0.65));
        ig.addColorStop(0.48, C.iris);
        ig.addColorStop(1, mx(C.iris, '#ffffff', 0.58));

        g.fillStyle = ig;
        g.beginPath();
        g.ellipse(ex0, ey + 0.2, ew * 0.92, eh * 0.95, 0, 0, 7);
        g.fill();

        g.fillStyle = '#140812';
        g.beginPath();
        g.ellipse(ex0, ey + 0.25, 0.8, 1.2, 0, 0, 7);
        g.fill();

        g.fillStyle = ra(mx(C.iris, '#ffffff', 0.7), 0.38);
        g.beginPath();
        g.ellipse(ex0, ey + 1.6, 1.2, 0.6, 0, 0, 7);
        g.fill();

        g.fillStyle = '#ffffff';
        g.beginPath(); g.arc(ex0 - 0.5, ey - 0.9, 0.7, 0, 7); g.fill();
        g.beginPath(); g.arc(ex0 + 0.6, ey + 1.0, 0.35, 0, 7); g.fill();
        g.restore();

        g.strokeStyle = '#22121e'; g.lineWidth = 1.0;
        g.beginPath();
        g.ellipse(ex0, ey, ew, eh, 0, 3.45, 6.05);
        g.stroke();

        g.lineWidth = 0.8;
        g.beginPath();
        g.moveTo(ex0 + sd * 1.6, ey - 0.6);
        g.lineTo(ex0 + sd * 2.5, ey - 1.4);
        g.stroke();

        g.strokeStyle = hairO; g.lineWidth = 0.75;
        g.beginPath();
        g.moveTo(ex0 - sd * 1.4, ey - 2.6);
        g.quadraticCurveTo(ex0, ey - 3.4, ex0 + sd * 1.8, ey - 2.8);
        g.stroke();
      });

      if (id === 'yuki') {
        [-1, 1].forEach((sd) => {
          const gx = sd * 3.0, gy = hy + 0.4;
          g.strokeStyle = '#4a3b68'; g.lineWidth = 0.8;
          g.strokeRect(gx - 2.0, gy - 2.0, 4.0, 4.0);
          g.fillStyle = 'rgba(255,255,255,.3)';
          g.beginPath(); g.moveTo(gx - 1.4, gy - 1.6); g.lineTo(gx - 0.6, gy - 1.6); g.lineTo(gx - 1.6, gy); g.closePath(); g.fill();
        });
        g.strokeStyle = '#4a3b68'; g.lineWidth = 0.7;
        g.beginPath(); g.moveTo(-1.0, hy + 0.4); g.lineTo(1.0, hy + 0.4); g.stroke();
      }
    };

    // ---------- FRONT HAIR & ACCESSORIES
    const drawHairFront = () => {
      const hy = Y_HEAD;
      g.beginPath();
      g.moveTo(-6.4, hy - 3);
      g.bezierCurveTo(-6.6, hy - 10.5, 6.6, hy - 10.5, 6.4, hy - 3);

      if (id === 'yuki' || hs === 'hime') {
        g.lineTo(6.4, hy + 2.0);
        g.lineTo(5.5, hy - 0.8);
        g.lineTo(4.2, hy - 2.5);
        g.lineTo(2.0, hy - 1.0);
        g.lineTo(0.4, hy - 2.6);
        g.lineTo(-0.4, hy - 2.6);
        g.lineTo(-2.0, hy - 1.0);
        g.lineTo(-4.2, hy - 2.5);
        g.lineTo(-5.5, hy - 0.8);
        g.lineTo(-6.4, hy + 2.0);
      } else if (id === 'mira') {
        g.lineTo(6.4, hy + 1.6);
        g.lineTo(5.2, hy - 0.9);
        g.lineTo(3.8, hy - 2.8);
        g.lineTo(1.6, hy - 1.2);
        g.lineTo(0.0, hy - 2.9);
        g.lineTo(-1.6, hy - 1.4);
        g.lineTo(-3.8, hy - 2.5);
        g.lineTo(-5.2, hy - 0.6);
        g.lineTo(-6.4, hy + 1.6);
      } else if (id === 'rin') {
        g.lineTo(6.4, hy + 1.6);
        g.lineTo(5.0, hy - 0.8);
        g.lineTo(2.8, hy - 2.4);
        g.lineTo(1.0, hy - 1.0);
        g.lineTo(-1.0, hy - 1.0);
        g.lineTo(-2.8, hy - 2.4);
        g.lineTo(-5.0, hy - 0.8);
        g.lineTo(-6.4, hy + 1.6);
      } else {
        g.lineTo(6.4, hy + 1.6);
        g.lineTo(5.0, hy - 1.0);
        g.lineTo(3.2, hy - 2.5);
        g.lineTo(1.2, hy - 1.2);
        g.lineTo(-1.2, hy - 2.5);
        g.lineTo(-3.2, hy - 1.2);
        g.lineTo(-5.0, hy - 2.4);
        g.lineTo(-6.4, hy + 1.6);
      }
      g.closePath();
      g.fillStyle = hair; g.fill();
      g.strokeStyle = hairO; g.lineWidth = 0.85; g.stroke();

      g.strokeStyle = ra(hairL, 0.45); g.lineWidth = 1.3;
      g.beginPath();
      g.moveTo(-5.0, hy - 5.8); g.quadraticCurveTo(0, hy - 9.2, 5.0, hy - 5.8);
      g.stroke();

      if (id === 'mira') {
        g.beginPath();
        g.moveTo(-6.4, hy - 3.5); g.quadraticCurveTo(0, hy - 8.2, 6.4, hy - 3.5);
        g.lineTo(6.4, hy - 5.2); g.quadraticCurveTo(0, hy - 9.9, -6.4, hy - 5.2);
        g.closePath();
        g.fillStyle = '#fbf6ee'; g.fill();
        g.strokeStyle = '#6a3a28'; g.lineWidth = 0.6; g.stroke();
        g.strokeStyle = '#e8592a'; g.lineWidth = 1.1;
        g.beginPath(); g.moveTo(-6.2, hy - 4.4); g.quadraticCurveTo(0, hy - 9.0, 6.2, hy - 4.4); g.stroke();
      } else if (id === 'yuki') {
        g.fillStyle = '#ffe48a'; g.strokeStyle = '#8a6a1a'; g.lineWidth = 0.5;
        g.beginPath();
        for (let k = 0; k < 10; k++) {
          const a = -Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? 0.9 : 2.2;
          g.lineTo(4.5 + Math.cos(a) * r, hy - 4.0 + Math.sin(a) * r);
        }
        g.closePath(); g.fill(); g.stroke();
      } else if (id === 'rin') {
        g.strokeStyle = hairO; g.lineWidth = 1.4;
        g.beginPath(); g.moveTo(0, hy - 7.5); g.quadraticCurveTo(-1.2, hy - 11.0, 1.4, hy - 10.2); g.stroke();
        g.strokeStyle = hairL; g.lineWidth = 0.8;
        g.beginPath(); g.moveTo(0, hy - 7.5); g.quadraticCurveTo(-1.2, hy - 11.0, 1.4, hy - 10.2); g.stroke();
      }
    };

    // ---------- RIN TWIN DRILLS & MIRA PONYTAIL & YUKI LONG HAIR
    const drawBackHair = () => {
      const hy = Y_HEAD;
      if (id === 'mira') {
        const py = hy - 3.5, px = 5.2;
        g.fillStyle = '#e8592a'; g.beginPath(); g.arc(px, py, 1.6, 0, 7); g.fill();
        g.beginPath();
        g.moveTo(px, py);
        g.bezierCurveTo(px + 5.5 + sway * 1.2, py + 1.5, px + 8.0 + sway * 2.0, py + 12, px + 4.0 + sway * 1.4, py + 18);
        g.bezierCurveTo(px + 1.6 + sway * 0.9, py + 14, px + 3.2, py + 6, px, py);
        g.fillStyle = hair; g.fill();
        g.strokeStyle = hairO; g.lineWidth = 0.8; g.stroke();
      } else if (id === 'rin') {
        [-1, 1].forEach((sd) => {
          const x0 = sd * 7.5, y0 = hy - 2.8;
          g.fillStyle = '#d42648';
          g.beginPath();
          g.moveTo(x0, y0); g.bezierCurveTo(x0 - sd * 3.2, y0 - 2.4, x0 - sd * 4.0, y0 + 2.4, x0, y0 + 0.8);
          g.moveTo(x0, y0); g.bezierCurveTo(x0 + sd * 3.2, y0 - 2.4, x0 + sd * 4.0, y0 + 2.4, x0, y0 + 0.8);
          g.fill();
          const dx = x0 + sd * 1.2 + sway * 0.3;
          for (let i = 0; i < 4; i++) {
            const cy = y0 + 2.4 + i * 3.8;
            g.beginPath();
            g.ellipse(dx, cy, 2.5 - i * 0.28, 1.9, sd * 0.3, 0, 7);
            g.fillStyle = i % 2 === 0 ? hair : hairD; g.fill();
            g.strokeStyle = hairO; g.lineWidth = 0.7; g.stroke();
          }
        });
      } else if (id === 'yuki' || hs === 'long') {
        g.beginPath();
        g.moveTo(-6.4, hy - 3);
        g.bezierCurveTo(-8.5, hy + 5, -8.0, hy + 14, -6.0, hy + 20);
        g.lineTo(6.0, hy + 20);
        g.bezierCurveTo(8.0, hy + 14, 8.5, hy + 5, 6.4, hy - 3);
        g.closePath();
        g.fillStyle = hairD; g.fill();
        g.strokeStyle = hairO; g.lineWidth = 0.8; g.stroke();
      }
    };

    // ---------- DIRECTIONAL COMPOSITION
    if (back) {
      drawBackHair();
      legs(3.0, -s, s);
      torso(11.0);
      [-6.2, 6.2].forEach((ax, idx) => arm(ax, (idx === 0 ? -s : s) * 1.8, idx === 0));
      const hy = Y_HEAD;
      g.beginPath();
      g.arc(0, hy - 2.0, 6.5, 0, 7);
      g.fillStyle = hair; g.fill();
      g.strokeStyle = hairO; g.lineWidth = 0.85; g.stroke();
    } else if (side) {
      drawBackHair();
      legs(0, -s, s);
      torso(9.5);
      arm(0, s * 2.0, false);
      const hy = Y_HEAD;
      g.beginPath();
      g.moveTo(0, hy - 7.5);
      g.quadraticCurveTo(6.4, hy - 3.2, 5.6, hy + 1.6);
      g.lineTo(6.8, hy + 2.4);
      g.lineTo(5.2, hy + 4.0);
      g.quadraticCurveTo(3.2, hy + 6.5, 0, hy + 6.5);
      g.quadraticCurveTo(-4.8, hy + 3.2, -4.0, hy - 3.2);
      g.closePath();
      g.fillStyle = skin; g.fill();
      g.strokeStyle = skinLine; g.lineWidth = 0.8; g.stroke();

      g.fillStyle = C.iris;
      g.beginPath(); g.ellipse(3.4, hy + 1.0, 1.1, 1.8, 0.2, 0, 7); g.fill();
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(3.1, hy + 0.3, 0.5, 0, 7); g.fill();

      g.beginPath();
      g.moveTo(0, hy - 7.8);
      g.quadraticCurveTo(-6.4, hy - 1.6, -4.8, hy + 6.4);
      g.quadraticCurveTo(1.6, hy + 1.6, 5.6, hy - 0.8);
      g.closePath();
      g.fillStyle = hair; g.fill();
      g.strokeStyle = hairO; g.lineWidth = 0.8; g.stroke();
    } else {
      drawBackHair();
      legs(3.0, s, -s);
      torso(11.0);
      [-6.2, 6.2].forEach((ax, idx) => arm(ax, (idx === 0 ? s : -s) * 1.8, idx === 0));
      drawHeadFront();
      drawHairFront();
    }

    g.restore();
  }

  TS.Anime = { drawPortrait, drawSprite, PROPORTIONAL, SPRITE_HEIGHT };
})(typeof window !== 'undefined' ? window : globalThis);
`;

fs.writeFileSync('js/game/Anime.js', portraitPart + proportionalSpriteCode, 'utf8');
console.log('Successfully updated Anime.js with 52px proportional anime sprites!');
