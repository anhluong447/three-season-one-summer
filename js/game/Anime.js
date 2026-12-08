/**
 * Anime.js — anime-style character art, drawn procedurally (no image files).
 *   TS.Anime.drawPortrait(ctx, id, expr, W, H, dim, look)   200x260 box, 5 expressions
 *   TS.Anime.drawSprite(ctx, id, x, y, dir, step, look)     chibi, feet at (x,y), ~46px tall
 * Art.js delegates here after checking for custom art files; remove this script to get the old look back.
 */
(function (root) {
  'use strict';
  const TS = root.TS;
  const A = () => TS.Art;
  const sh = (c, a) => A().shade(c, a), mx = (a, b, t) => A().mix(a, b, t), ra = (c, a) => A().rgba(c, a), ol = (c) => sh(c, -0.62);
  const ell = (g, x, y, rx, ry, fill, rot) => A().ell(g, x, y, rx, ry, fill, rot);

  // per-character anime colouring (portrait + sprite share these)
  const CFG = {
    mira: { iris: '#e8892a', hl: '#ffd9a8', fang: true },
    yuki: { iris: '#7c5ccf', hl: '#c4d0ff' },
    rin:  { iris: '#1ea8ba', hl: '#c0f8ff' },
    player: { iris: '#3e6ea8', hl: '#92c2f8' },
    kaito: { iris: '#425a7c', hl: '#9eb4d4' },
    // Ambient Town NPCs
    hayashi: { iris: '#584434', hl: '#e4c8b0' },
    lan: { iris: '#704024', hl: '#ffd0a8' },
    rei: { iris: '#5e4eb0', hl: '#00e5ff' },
    mina: { iris: '#94386a', hl: '#ffb0d8' },
    sora: { iris: '#644828', hl: '#ffe498' },
    sunbather: { iris: '#685080', hl: '#e0c0f8' },
    ota: { iris: '#384460', hl: '#a4bce0' },
    bo: { iris: '#406030', hl: '#b4e89c' },
    ume: { iris: '#585060', hl: '#d8d0e4' },
    pip: { iris: '#3a6690', hl: '#a4d8ff' },
    oka: { iris: '#504c48', hl: '#d4d0cc' },
    gen: { iris: '#3c5870', hl: '#a0cce8' },
    hana: { iris: '#904060', hl: '#ffb8d0' },
    taro: { iris: '#408034', hl: '#b8ff98' },
  };
  const cfgOf = (id, L) => CFG[id] || (L && L.role && CFG[L.role]) || { iris: (L && L.eye) || '#4a5a8a', hl: '#ffffff' };
  const OUT = '#2a1822';

  // polyline with rounded joins through midpoints (sharp where points are doubled)
  function smooth(g, pts) {
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) { const m = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2]; g.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]); }
    const l = pts[pts.length - 1]; g.lineTo(l[0], l[1]);
  }

  // ================================================================== PORTRAIT
  const EXPR = {
    neutral: { m: 'neutral', open: 1, blush: 0.22, gx: 0, bi: 0, bo: 0, cut: 0 },
    happy:   { m: 'smile', open: 1, blush: 0.42, gx: 0, bi: -3, bo: -4, cut: 0, closed: true },
    angry:   { m: 'tight', open: 0.9, blush: 0.2, gx: 0, bi: 8, bo: -4, cut: 1 },
    shy:     { m: 'wavy', open: 0.92, blush: 0.75, gx: 4.2, bi: -3, bo: 0, cut: 0, hatch: true },
    sad:     { m: 'frown', open: 0.95, blush: 0.12, gx: 0, bi: -8, bo: 3, cut: -1, tear: true },
  };

  function drawPortrait(ctx, id, expr, W, H, dim, L) {
    W = W || 200; H = H || 260;
    const g = ctx, C = cfgOf(id, L), E = EXPR[expr] || EXPR.neutral;
    const skin = L.skin, skD = mx(skin, '#c06a6a', 0.22), skDD = mx(skin, '#6a2a30', 0.5), skLine = mx(skin, '#4a1e24', 0.62);
    const hair = L.hair, dark = id === 'yuki';
    const hairD = sh(hair, -0.26), hairDD = sh(hair, -0.5), hairO = sh(hair, -0.72);
    const hairL = mx(hair, C.hl, dark ? 0.62 : 0.5);
    g.save(); g.scale(W / 200, H / 260); g.lineJoin = 'round'; g.lineCap = 'round';

    // ---------- helpers
    const fillStroke = (fill, stroke, lw) => { g.fillStyle = fill; g.fill(); if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw || 1.8; g.stroke(); } };
    const hairLayer = (pathFn, y0, y1, o) => {   // cel-shaded hair on a clip path
      o = o || {};
      g.beginPath(); pathFn(); g.fillStyle = lin(y0, y1, [[0, sh(hair, 0.06)], [1, hairD]]); g.fill();
      g.save(); g.beginPath(); pathFn(); g.clip();
      g.fillStyle = lin(y0, y1, [[0, 'rgba(0,0,0,0)'], [0.55, ra(hairDD, 0)], [1, ra(hairDD, o.shadow == null ? 0.55 : o.shadow)]]); g.fillRect(0, 0, 200, 262);
      if (o.band) {   // angel-ring highlight
        g.strokeStyle = ra(hairL, 0.55); g.lineWidth = o.bw || 11; g.beginPath(); g.moveTo(o.band[0], o.band[1]); g.bezierCurveTo(o.band[2], o.band[3], o.band[4], o.band[5], o.band[6], o.band[7]); g.stroke();
        g.strokeStyle = ra('#ffffff', dark ? 0.42 : 0.5); g.lineWidth = 3; g.beginPath(); g.moveTo(o.band[0] + 2, o.band[1] + 2); g.bezierCurveTo(o.band[2], o.band[3] + 3, o.band[4], o.band[5] + 3, o.band[6] - 2, o.band[7] + 2); g.stroke();
      }
      if (o.lines) { g.strokeStyle = ra(hairDD, 0.5); g.lineWidth = 1.3; o.lines.forEach((l) => { g.beginPath(); g.moveTo(l[0], l[1]); g.quadraticCurveTo(l[2], l[3], l[4], l[5]); g.stroke(); }); g.strokeStyle = ra(hairL, 0.4); g.lineWidth = 1.1; o.lines.forEach((l) => { g.beginPath(); g.moveTo(l[0] + 3, l[1]); g.quadraticCurveTo(l[2] + 3, l[3], l[4] + 3, l[5]); g.stroke(); }); }
      g.restore();
      g.beginPath(); pathFn(); g.strokeStyle = hairO; g.lineWidth = 2.2; g.stroke();
    };
    const lin = (y0, y1, stops) => { const gr = g.createLinearGradient(0, y0, 0, y1); stops.forEach((s) => gr.addColorStop(s[0], s[1])); return gr; };

    // ---------- back hair
    if (id === 'yuki') {
      hairLayer(() => { g.moveTo(100, 22); g.bezierCurveTo(34, 22, 26, 120, 34, 200); g.bezierCurveTo(36, 238, 46, 256, 60, 262); g.lineTo(140, 262); g.bezierCurveTo(154, 256, 164, 238, 166, 200); g.bezierCurveTo(174, 120, 166, 22, 100, 22); g.closePath(); }, 22, 262, { shadow: 0.35 });
    } else if (id === 'rin') {
      hairLayer(() => { g.moveTo(100, 20); g.bezierCurveTo(36, 22, 30, 100, 40, 150); g.lineTo(160, 150); g.bezierCurveTo(170, 100, 164, 22, 100, 20); g.closePath(); }, 20, 150, { shadow: 0.3 });
    } else {   // mira: high ponytail
      hairLayer(() => { g.moveTo(100, 24); g.bezierCurveTo(46, 26, 42, 96, 52, 130); g.lineTo(148, 130); g.bezierCurveTo(158, 96, 154, 26, 100, 24); g.closePath(); }, 24, 130, { shadow: 0.3 });
      hairLayer(() => { g.moveTo(128, 44); g.bezierCurveTo(176, 28, 204, 100, 184, 168); g.bezierCurveTo(178, 204, 166, 226, 154, 240); g.bezierCurveTo(162, 196, 156, 150, 138, 106); g.closePath(); }, 40, 240, { shadow: 0.4, lines: [[150, 60, 176, 120, 166, 200], [160, 56, 190, 110, 178, 180]] });
    }

    // ---------- body (shoulders + outfit)
    const body = () => { g.moveTo(10, 262); g.bezierCurveTo(14, 224, 42, 208, 78, 200); g.lineTo(122, 200); g.bezierCurveTo(158, 208, 186, 224, 190, 262); g.closePath(); };
    // neck
    g.beginPath(); g.moveTo(88, 140); g.bezierCurveTo(88, 172, 86, 188, 78, 204); g.lineTo(122, 204); g.bezierCurveTo(114, 188, 112, 172, 112, 140); g.closePath(); fillStroke(skin, skLine, 1.6);
    g.save(); g.beginPath(); g.moveTo(88, 140); g.bezierCurveTo(88, 172, 86, 188, 78, 204); g.lineTo(122, 204); g.bezierCurveTo(114, 188, 112, 172, 112, 140); g.closePath(); g.clip();
    g.fillStyle = ra(skDD, 0.42); g.beginPath(); g.ellipse(100, 160, 22, 18, 0, 0, 7); g.fill(); g.restore();
    g.beginPath(); body(); g.fillStyle = L.body; g.fill();
    g.save(); g.beginPath(); body(); g.clip();
    g.fillStyle = lin(200, 262, [[0, ra('#ffffff', 0.1)], [1, ra('#000000', 0.22)]]); g.fillRect(0, 196, 200, 70);
    g.fillStyle = ra('#1a0a28', 0.2); g.beginPath(); g.moveTo(140, 200); g.bezierCurveTo(170, 214, 186, 236, 190, 262); g.lineTo(150, 262); g.bezierCurveTo(156, 240, 152, 216, 140, 200); g.fill();   // cel shadow right
    if (id === 'mira') {
      g.fillStyle = '#f7efe6'; g.beginPath(); g.moveTo(84, 200); g.quadraticCurveTo(100, 236, 116, 200); g.closePath(); g.fill();   // inner tee
      g.fillStyle = skin; g.beginPath(); g.moveTo(86, 200); g.quadraticCurveTo(100, 222, 114, 200); g.closePath(); g.fill();
      g.strokeStyle = '#fbf4ea'; g.lineWidth = 6; g.beginPath(); g.moveTo(30, 232); g.quadraticCurveTo(22, 246, 18, 262); g.moveTo(170, 232); g.quadraticCurveTo(178, 246, 182, 262); g.stroke();
      g.strokeStyle = sh(L.body, -0.4); g.lineWidth = 2; g.beginPath(); g.moveTo(100, 232); g.lineTo(100, 262); g.stroke(); g.fillStyle = '#d4d4dc'; g.fillRect(98, 228, 4, 8);
      g.fillStyle = sh(L.body, 0.12); g.beginPath(); g.moveTo(80, 198); g.lineTo(100, 226); g.lineTo(88, 232); g.lineTo(70, 206); g.closePath(); g.moveTo(120, 198); g.lineTo(100, 226); g.lineTo(112, 232); g.lineTo(130, 206); g.closePath(); g.fill();
    } else if (id === 'yuki') {
      g.fillStyle = '#fbf9ff'; g.beginPath(); g.moveTo(80, 200); g.lineTo(120, 200); g.lineTo(116, 262); g.lineTo(84, 262); g.closePath(); g.fill();
      g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(80, 200); g.lineTo(98, 226); g.lineTo(86, 228); g.lineTo(72, 206); g.closePath(); g.moveTo(120, 200); g.lineTo(102, 226); g.lineTo(114, 228); g.lineTo(128, 206); g.closePath(); g.fill(); g.strokeStyle = 'rgba(60,40,90,.35)'; g.lineWidth = 1.2; g.stroke();
      g.fillStyle = '#c8405a'; g.beginPath(); g.moveTo(100, 222); g.lineTo(90, 236); g.lineTo(100, 232); g.lineTo(110, 236); g.closePath(); g.fill(); g.beginPath(); g.moveTo(100, 232); g.lineTo(94, 262); g.lineTo(100, 256); g.lineTo(106, 262); g.closePath(); g.fill();
      g.strokeStyle = sh(L.body, -0.4); g.lineWidth = 2.5; g.beginPath(); g.moveTo(80, 202); g.quadraticCurveTo(86, 232, 84, 262); g.moveTo(120, 202); g.quadraticCurveTo(114, 232, 116, 262); g.stroke();
    } else if (id === 'rin') {
      g.fillStyle = '#fffafc'; g.beginPath(); g.moveTo(62, 204); g.quadraticCurveTo(100, 250, 138, 204); g.lineTo(156, 262); g.lineTo(44, 262); g.closePath(); g.fill();
      for (let i = 0; i < 6; i++) { const x = 66 + i * 13.5, y = 208 + Math.abs(i - 2.5) * 5; g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(x, y, 10, 8, 0, 0, 7); g.fill(); g.strokeStyle = ra('#a05070', 0.4); g.lineWidth = 1.2; g.stroke(); }
      g.fillStyle = L.body; g.beginPath(); g.moveTo(40, 262); g.lineTo(60, 232); g.quadraticCurveTo(100, 262, 140, 232); g.lineTo(160, 262); g.closePath(); g.fill();
      g.fillStyle = '#c8203c'; g.beginPath(); g.moveTo(100, 226); g.bezierCurveTo(76, 206, 60, 218, 66, 244); g.bezierCurveTo(80, 246, 94, 238, 100, 226); g.moveTo(100, 226); g.bezierCurveTo(124, 206, 140, 218, 134, 244); g.bezierCurveTo(120, 246, 106, 238, 100, 226); g.fill();
      g.strokeStyle = '#7a1024'; g.lineWidth = 1.5; g.stroke(); g.fillStyle = '#a01630'; g.beginPath(); g.ellipse(100, 229, 8, 9, 0, 0, 7); g.fill();
    }
    g.restore();
    g.beginPath(); body(); g.strokeStyle = sh(L.body, -0.6); g.lineWidth = 2.2; g.stroke();

    // rin's drill twintails hang in front of the shoulders
    if (id === 'rin') {
      [[-1, 40], [1, 160]].forEach(([sd, x0]) => {
        for (let k = 0; k < 6; k++) {
          const y = 108 + k * 23, rr = 20 - k * 2.2, x = x0 + sd * (k * 1.6 - 2);
          g.save(); g.translate(x, y); g.rotate(sd * 0.18);
          g.beginPath(); g.ellipse(0, 0, rr, 15, 0, 0, 7); g.fillStyle = lin(-15, 15, [[0, mx(hair, '#fff2b0', 0.35)], [0.5, hair], [1, hairD]]); g.fill(); g.strokeStyle = hairO; g.lineWidth = 2; g.stroke();
          g.strokeStyle = ra('#ffffff', 0.5); g.lineWidth = 3; g.beginPath(); g.arc(-sd * 2, -2, rr * 0.55, 3.6, 5.2); g.stroke();
          g.restore();
        }
      });
    }

    // ---------- face
    const face = () => { g.moveTo(57, 100); g.bezierCurveTo(57, 60, 143, 60, 143, 100); g.bezierCurveTo(143, 130, 136, 154, 120, 170); g.bezierCurveTo(111, 178, 105, 181, 100, 181); g.bezierCurveTo(95, 181, 89, 178, 80, 170); g.bezierCurveTo(64, 154, 57, 130, 57, 100); g.closePath(); };
    [[56, -1], [144, 1]].forEach(([x, sd]) => { g.beginPath(); g.ellipse(x, 122, 6, 10, sd * 0.1, 0, 7); fillStroke(skin, skLine, 1.4); g.fillStyle = ra(skD, 0.7); g.beginPath(); g.ellipse(x + sd * 0.5, 123, 2.6, 5.5, 0, 0, 7); g.fill(); });
    g.beginPath(); face(); g.fillStyle = skin; g.fill();
    g.save(); g.beginPath(); face(); g.clip();
    g.fillStyle = ra(skD, 0.55); g.beginPath(); g.moveTo(126, 66); g.bezierCurveTo(146, 100, 140, 146, 110, 184); g.lineTo(160, 184); g.lineTo(160, 60); g.closePath(); g.fill();   // cel shadow on the right
    g.fillStyle = ra(skD, 0.5); g.fillRect(50, 60, 100, 34);                                                              // under-fringe shadow
    g.fillStyle = ra(skDD, 0.22); g.beginPath(); g.ellipse(100, 176, 34, 9, 0, 0, 7); g.fill();                           // under chin
    // blush
    [[69, 146], [131, 146]].forEach(([x, y]) => { const gr = g.createRadialGradient(x, y, 0, x, y, 17); gr.addColorStop(0, 'rgba(255,92,120,' + (0.55 * E.blush + 0.05) + ')'); gr.addColorStop(1, 'rgba(255,92,120,0)'); g.fillStyle = gr; g.fillRect(x - 18, y - 12, 36, 24); });
    if (E.hatch) { g.strokeStyle = 'rgba(232,70,96,.7)'; g.lineWidth = 1.5; [69, 131].forEach((x) => { for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(x - 7 + k * 6, 150); g.lineTo(x - 3 + k * 6, 141); g.stroke(); } }); }
    g.restore();
    g.beginPath(); face(); g.strokeStyle = skLine; g.lineWidth = 2; g.stroke();

    // ---------- eyes
    const eyeY = 120;
    const lids = (cx, sd, open) => {
      const o = [cx + sd * 15, eyeY + 4], i = [cx - sd * 12, eyeY + 3], pk = 19 * open;
      return { o, i, up: [[cx - sd * 9, eyeY - pk], [cx + sd * 8, eyeY - pk + 1]], lo: [[cx + sd * 6, eyeY + 17], [cx - sd * 6, eyeY + 17]] };
    };
    [[78, -1], [122, 1]].forEach(([cx, sd]) => {
      const open = E.open, P = lids(cx, sd, open);
      const upper = () => { g.moveTo(P.i[0], P.i[1]); g.bezierCurveTo(P.up[0][0], P.up[0][1], P.up[1][0], P.up[1][1], P.o[0], P.o[1]); };
      if (E.closed) {   // happy: ^ ^ closed eyes
        g.strokeStyle = '#2a1420'; g.lineWidth = 3.6; g.beginPath(); g.moveTo(P.i[0], P.i[1] + 3); g.quadraticCurveTo(cx + sd * 1, eyeY - 14, P.o[0], P.o[1] + 3); g.stroke();
        g.lineWidth = 2.4; g.beginPath(); g.moveTo(P.o[0], P.o[1] + 3); g.lineTo(P.o[0] + sd * 5, P.o[1] - 1); g.stroke();
        return;
      }
      g.save(); g.beginPath(); upper(); g.bezierCurveTo(P.lo[0][0], P.lo[0][1], P.lo[1][0], P.lo[1][1], P.i[0], P.i[1]); g.closePath(); g.clip();
      g.fillStyle = '#fdf8fc'; g.fillRect(cx - 20, eyeY - 24, 40, 46);
      g.fillStyle = ra('#6a5a8a', 0.18); g.fillRect(cx - 20, eyeY - 24, 40, 14);
      const ix = cx + E.gx * (sd < 0 ? 1 : 1), iy = eyeY + 1.5;
      const ig = g.createLinearGradient(0, iy - 14, 0, iy + 14); ig.addColorStop(0, sh(C.iris, -0.6)); ig.addColorStop(0.42, sh(C.iris, -0.12)); ig.addColorStop(1, mx(C.iris, '#ffffff', 0.5));
      g.fillStyle = ig; g.beginPath(); g.ellipse(ix, iy, 11, 14, 0, 0, 7); g.fill();
      g.strokeStyle = ra(sh(C.iris, -0.7), 0.9); g.lineWidth = 1.4; g.stroke();
      g.fillStyle = '#150a14'; g.beginPath(); g.ellipse(ix, iy + 0.5, 4.8, 7, 0, 0, 7); g.fill();
      g.fillStyle = ra(mx(C.iris, '#ffffff', 0.7), 0.35); g.beginPath(); g.ellipse(ix, iy + 9, 7, 3.4, 0, 0, 7); g.fill();   // lower rim light
      g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(ix - 4, iy - 5.5, 3.9, 4.6, -0.3, 0, 7); g.fill();
      g.beginPath(); g.ellipse(ix + 4.2, iy + 5.2, 2, 2, 0, 0, 7); g.fill();
      g.fillStyle = ra('#ffffff', 0.7); g.beginPath(); g.arc(ix + 5, iy - 3, 1.1, 0, 7); g.fill();
      if (E.cut) {   // angry: lid pressed down toward the nose; sad: droop outwards
        const k = E.cut, ixp = P.i[0], oxp = P.o[0];
        g.fillStyle = skin; g.beginPath();
        if (k > 0) { g.moveTo(ixp - sd * 4, eyeY - 30); g.lineTo(oxp + sd * 6, eyeY - 30); g.lineTo(oxp + sd * 6, eyeY - 7); g.lineTo(ixp - sd * 4, eyeY + 1); }
        else { g.moveTo(ixp - sd * 4, eyeY - 30); g.lineTo(oxp + sd * 6, eyeY - 30); g.lineTo(oxp + sd * 6, eyeY + 0); g.lineTo(ixp - sd * 4, eyeY - 8); }
        g.closePath(); g.fill();
        g.strokeStyle = '#2a1420'; g.lineWidth = 3; g.beginPath(); if (k > 0) { g.moveTo(ixp - sd * 4, eyeY + 1); g.lineTo(oxp + sd * 6, eyeY - 7); } else { g.moveTo(ixp - sd * 4, eyeY - 8); g.lineTo(oxp + sd * 6, eyeY + 0); } g.stroke();
      }
      g.restore();
      // upper lash line with wing + lower line
      g.strokeStyle = '#2a1420'; g.lineWidth = 4; g.beginPath(); upper(); g.stroke();
      g.lineWidth = 2.6; g.beginPath(); g.moveTo(P.o[0], P.o[1]); g.quadraticCurveTo(P.o[0] + sd * 4, P.o[1] - 1, P.o[0] + sd * 7, P.o[1] - 6); g.stroke();
      g.lineWidth = 1.6; g.beginPath(); g.moveTo(cx + sd * 8, eyeY - 14 * open); g.lineTo(cx + sd * 12, eyeY - 14 * open - 1.5); g.stroke();
      g.strokeStyle = ra('#2a1420', 0.5); g.lineWidth = 1.2; g.beginPath(); g.moveTo(P.o[0], P.o[1]); g.bezierCurveTo(P.lo[0][0], P.lo[0][1], P.lo[1][0], P.lo[1][1], P.i[0], P.i[1]); g.stroke();
      g.strokeStyle = ra(skDD, 0.55); g.lineWidth = 1.4; g.beginPath(); g.moveTo(P.i[0] + sd * 1, eyeY - 6); g.bezierCurveTo(P.up[0][0], P.up[0][1] - 5, P.up[1][0], P.up[1][1] - 5, P.o[0] - sd * 3, P.o[1] - 6); g.stroke();   // lid crease
      if (E.tear && sd < 0) { g.fillStyle = 'rgba(176,222,255,.85)'; g.beginPath(); g.moveTo(cx - 6, eyeY + 16); g.bezierCurveTo(cx - 12, eyeY + 28, cx - 12, eyeY + 36, cx - 6, eyeY + 38); g.bezierCurveTo(cx - 0, eyeY + 36, cx - 0, eyeY + 28, cx - 6, eyeY + 16); g.fill(); g.strokeStyle = 'rgba(80,140,200,.7)'; g.lineWidth = 1; g.stroke(); g.fillStyle = '#fff'; g.fillRect(cx - 8, eyeY + 26, 1.6, 6); }
    });

    // ---------- nose & mouth
    g.strokeStyle = ra(skDD, 0.75); g.lineWidth = 1.6; g.beginPath(); g.moveTo(98, 148); g.quadraticCurveTo(100, 151, 103, 148.5); g.stroke();
    const my = 163, mc = '#9a3c48';
    if (E.m === 'smile') {
      g.beginPath(); g.moveTo(88, my - 3); g.quadraticCurveTo(100, my + 4, 112, my - 3); g.quadraticCurveTo(108, my + 20, 100, my + 20); g.quadraticCurveTo(92, my + 20, 88, my - 3); g.closePath(); g.fillStyle = '#7a2230'; g.fill();
      g.save(); g.clip(); g.fillStyle = '#ff8a9c'; g.beginPath(); g.ellipse(100, my + 17, 10, 7, 0, 0, 7); g.fill(); g.fillStyle = '#fffafa'; g.fillRect(86, my - 4, 28, 6); g.restore();
      g.strokeStyle = '#4a1420'; g.lineWidth = 2; g.beginPath(); g.moveTo(88, my - 3); g.quadraticCurveTo(100, my + 4, 112, my - 3); g.quadraticCurveTo(108, my + 20, 100, my + 20); g.quadraticCurveTo(92, my + 20, 88, my - 3); g.stroke();
      if (C.fang) { g.fillStyle = '#fff'; g.beginPath(); g.moveTo(91, my - 1); g.lineTo(95, my + 1); g.lineTo(92.5, my + 6); g.closePath(); g.fill(); }
    } else if (E.m === 'tight') {
      g.strokeStyle = mc; g.lineWidth = 2.4; g.beginPath(); g.moveTo(92, my + 2); g.quadraticCurveTo(100, my - 3, 108, my + 2); g.stroke();
    } else if (E.m === 'wavy') {
      g.strokeStyle = mc; g.lineWidth = 2; g.beginPath(); g.moveTo(92, my); g.quadraticCurveTo(96, my - 4, 100, my); g.quadraticCurveTo(104, my + 4, 108, my); g.stroke();
    } else if (E.m === 'frown') {
      g.strokeStyle = mc; g.lineWidth = 2.2; g.beginPath(); g.moveTo(92, my + 4); g.quadraticCurveTo(100, my - 3, 108, my + 4); g.stroke();
    } else {
      g.strokeStyle = mc; g.lineWidth = 2.2; g.beginPath(); g.moveTo(92, my - 1); g.quadraticCurveTo(100, my + 5, 108, my - 1); g.stroke();
      g.fillStyle = ra('#e87a86', 0.55); g.beginPath(); g.ellipse(100, my + 3, 4, 1.4, 0, 0, 7); g.fill();
    }

    // ---------- front hair (bangs + side locks)
    if (id === 'yuki') {   // hime cut: straight bangs, long side locks
      hairLayer(() => {
        g.moveTo(52, 140); g.bezierCurveTo(40, 60, 70, 20, 100, 20); g.bezierCurveTo(130, 20, 160, 60, 148, 140);
        g.lineTo(150, 214); g.lineTo(140, 150); g.lineTo(140, 108); g.lineTo(130, 98); g.lineTo(120, 99); g.lineTo(112, 92); g.lineTo(104, 100); g.lineTo(96, 100); g.lineTo(88, 92); g.lineTo(80, 99); g.lineTo(70, 98); g.lineTo(60, 108); g.lineTo(60, 150); g.lineTo(50, 214); g.closePath();
      }, 20, 214, { shadow: 0.3, band: [58, 66, 66, 34, 134, 34, 142, 66], bw: 10, lines: [[70, 40, 64, 70, 66, 98], [130, 40, 136, 70, 134, 98], [100, 28, 100, 60, 100, 92]] });
    } else if (id === 'rin') {   // centre-parted fringe, long side locks
      hairLayer(() => {
        g.moveTo(50, 130); g.bezierCurveTo(36, 58, 70, 18, 100, 18); g.bezierCurveTo(130, 18, 164, 58, 150, 130);
        g.lineTo(148, 160); g.lineTo(144, 120); g.lineTo(140, 100); g.lineTo(130, 90); g.lineTo(132, 84); g.lineTo(116, 98); g.lineTo(106, 76); g.lineTo(100, 70); g.lineTo(94, 76); g.lineTo(84, 98); g.lineTo(68, 84); g.lineTo(70, 90); g.lineTo(60, 100); g.lineTo(56, 120); g.lineTo(52, 160); g.closePath();
      }, 18, 160, { shadow: 0.3, band: [58, 62, 70, 30, 130, 30, 142, 62], bw: 10, lines: [[84, 30, 82, 56, 88, 86], [116, 30, 118, 56, 112, 86], [66, 60, 58, 90, 58, 118], [134, 60, 142, 90, 142, 118]] });
      // ahoge
      g.beginPath(); g.moveTo(98, 24); g.bezierCurveTo(90, 4, 112, -2, 104, 12); g.strokeStyle = hairO; g.lineWidth = 6; g.stroke(); g.strokeStyle = hair; g.lineWidth = 3.4; g.stroke();
    } else {   // mira: swept fringe
      hairLayer(() => {
        g.moveTo(48, 118); g.bezierCurveTo(34, 58, 68, 20, 100, 20); g.bezierCurveTo(132, 20, 164, 58, 152, 118);
        g.lineTo(150, 156); g.lineTo(146, 124); g.lineTo(142, 102); g.lineTo(132, 86); g.lineTo(128, 96); g.lineTo(112, 80); g.lineTo(104, 96); g.lineTo(92, 78); g.lineTo(82, 98); g.lineTo(70, 84); g.lineTo(66, 98); g.lineTo(58, 106); g.lineTo(54, 126); g.lineTo(50, 150); g.closePath();
      }, 20, 156, { shadow: 0.28, band: [56, 64, 66, 30, 134, 28, 144, 62], bw: 11, lines: [[96, 26, 90, 54, 94, 80], [118, 26, 116, 52, 110, 78], [70, 50, 64, 80, 66, 100]] });
      // headband
      g.beginPath(); g.moveTo(52, 80); g.bezierCurveTo(66, 52, 134, 52, 148, 80); g.lineTo(148, 92); g.bezierCurveTo(134, 64, 66, 64, 52, 92); g.closePath(); g.fillStyle = '#fbf6ee'; g.fill(); g.strokeStyle = '#6a3a28'; g.lineWidth = 1.6; g.stroke();
      g.strokeStyle = '#e8592a'; g.lineWidth = 3; g.beginPath(); g.moveTo(54, 86); g.bezierCurveTo(68, 58, 132, 58, 146, 86); g.stroke();
      g.beginPath(); g.ellipse(132, 52, 9, 6, 0.3, 0, 7); g.fillStyle = '#e8592a'; g.fill(); g.strokeStyle = '#7a2a10'; g.lineWidth = 1.4; g.stroke();   // hair tie
    }
    if (id === 'rin') {   // big red hair ribbon
      g.beginPath(); g.moveTo(74, 34); g.bezierCurveTo(44, 8, 30, 38, 52, 54); g.bezierCurveTo(60, 52, 70, 44, 74, 34); g.moveTo(74, 34); g.bezierCurveTo(96, 6, 112, 30, 94, 54); g.bezierCurveTo(84, 54, 78, 44, 74, 34); g.fillStyle = '#d42a48'; g.fill(); g.strokeStyle = '#7a1024'; g.lineWidth = 1.8; g.stroke();
      g.fillStyle = '#ee5a72'; g.beginPath(); g.ellipse(74, 35, 7, 8, 0, 0, 7); g.fill(); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(56, 28); g.quadraticCurveTo(46, 30, 44, 38); g.stroke();
    }
    if (id === 'yuki') {   // star hair clip
      g.fillStyle = '#ffe48a'; g.strokeStyle = '#8a6a1a'; g.lineWidth = 1.4; g.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? 4.5 : 10; g.lineTo(126 + Math.cos(a) * r, 52 + Math.sin(a) * r); } g.closePath(); g.fill(); g.stroke();
      // glasses
      const lens = (cx) => { g.beginPath(); g.moveTo(cx - 20, 106); g.quadraticCurveTo(cx - 22, 100, cx - 14, 100); g.lineTo(cx + 14, 100); g.quadraticCurveTo(cx + 22, 100, cx + 20, 108); g.lineTo(cx + 17, 134); g.quadraticCurveTo(cx + 15, 142, cx + 6, 142); g.lineTo(cx - 8, 142); g.quadraticCurveTo(cx - 17, 142, cx - 19, 132); g.closePath(); };
      g.fillStyle = 'rgba(200,225,255,.16)'; lens(78); g.fill(); lens(122); g.fill();
      g.fillStyle = 'rgba(255,255,255,.3)'; g.beginPath(); g.moveTo(64, 104); g.lineTo(74, 104); g.lineTo(62, 124); g.lineTo(60, 120); g.closePath(); g.fill(); g.beginPath(); g.moveTo(110, 104); g.lineTo(120, 104); g.lineTo(108, 124); g.lineTo(106, 120); g.closePath(); g.fill();
      g.strokeStyle = '#3a2c5a'; g.lineWidth = 3; lens(78); g.stroke(); lens(122); g.stroke();
      g.lineWidth = 2.4; g.beginPath(); g.moveTo(97, 112); g.quadraticCurveTo(100, 107, 103, 112); g.moveTo(58, 108); g.lineTo(50, 104); g.moveTo(142, 108); g.lineTo(150, 104); g.stroke();
    }

    // ---------- brows (drawn over the fringe, slightly transparent)
    const bc = mx(hairD, '#000000', 0.15);
    [[78, -1], [122, 1]].forEach(([cx, sd]) => {
      const ix = cx - sd * 13, ox = cx + sd * 17, base = id === 'rin' && expr === 'neutral' ? 5 : 0;
      const iy = 90 + E.bi * 0.8 + base, oy = 88 + E.bo - (id === 'rin' ? 1 : 0), my2 = 82 + (E.bi + E.bo) / 2 + (expr === 'angry' ? 4 : 0);
      g.strokeStyle = ra(bc, 0.9); g.lineWidth = 3.4; g.beginPath(); g.moveTo(ix, iy); g.quadraticCurveTo((ix + ox) / 2, my2, ox, oy); g.stroke();
      g.lineWidth = 1.6; g.beginPath(); g.moveTo(ix, iy); g.quadraticCurveTo((ix + ox) / 2, my2 - 0.5, ox, oy); g.stroke();
    });

    g.restore();
    if (dim) { g.save(); g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(20,20,40,.45)'; g.fillRect(0, 0, W, H); g.restore(); }
  }

  // ================================================================== PROPORTIONAL ANIME SPRITE (1:5 Ratio, ~52px height)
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
