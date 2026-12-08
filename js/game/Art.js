/* ============================================================================
 * Art.js  —  ALL PLACEHOLDER GRAPHICS live here (drawn procedurally with canvas).
 *
 *   >>> TO USE REAL ART: fill in data/art.json (sprites / portraits / tiles / backgrounds).
 *       Any slot that is set to a file path is drawn instead of the placeholder. <<<
 *
 * Placeholder inventory:   map tiles (textured, 4 variants each, cached) · character sprites
 *                          (32x48, 4 directions, walk cycle) · dialogue portraits (200x260,
 *                          5 expressions) · event backgrounds (layered CSS scenes)
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;
  const TILE = 32;

  // ------------------------------------------------------------------ small helpers
  function hash(x, y, s) {
    let h = (x * 374761393 + y * 668265263 + (s || 0) * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  function rgb(hex) { const n = parseInt(hex.replace('#', ''), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
  function toHex(r, g, b) { return '#' + [r, g, b].map((v) => ('0' + Math.round(clamp(v, 0, 255)).toString(16)).slice(-2)).join(''); }
  /** lighten (amt>0) / darken (amt<0) a #hex colour; always returns #hex so calls chain */
  function shade(hex, amt) {
    const [r, g, b] = rgb(hex), t = Math.abs(amt), f = amt < 0 ? 0 : 255;
    return toHex(r + (f - r) * t, g + (f - g) * t, b + (f - b) * t);
  }
  function mix(a, b, t) { const A = rgb(a), B = rgb(b); return toHex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t); }
  function rgba(hex, a) { const [r, g, b] = rgb(hex); return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')'; }
  function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function ell(g, x, y, rx, ry, fill, rot) { g.beginPath(); g.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot || 0, 0, 7); if (fill) { g.fillStyle = fill; g.fill(); } }
  function lin(g, x0, y0, x1, y1, stops) { const gr = g.createLinearGradient(x0, y0, x1, y1); stops.forEach((s) => gr.addColorStop(s[0], s[1])); return gr; }
  function rad(g, x, y, r0, r1, stops) { const gr = g.createRadialGradient(x, y, r0, x, y, r1); stops.forEach((s) => gr.addColorStop(s[0], s[1])); return gr; }

  /** per-pixel noise fill: every pixel gets the base colour +/- amp brightness */
  function noiseFill(g, base, amp, r, x0, y0, w, h) {
    const [R, G, B] = rgb(base);
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const n = (r() - 0.5) * 2 * amp * 255;
      g.fillStyle = 'rgb(' + clamp(Math.round(R + n), 0, 255) + ',' + clamp(Math.round(G + n), 0, 255) + ',' + clamp(Math.round(B + n * 0.9), 0, 255) + ')';
      g.fillRect(x, y, 1, 1);
    }
  }

  // ---- optional external images (only used when data/art.json provides a path)
  const imgs = {};
  function img(src) {
    if (!src || typeof Image === 'undefined') return null;
    let rec = imgs[src];
    if (!rec) { rec = imgs[src] = { img: new Image(), ok: false, bad: false }; rec.img.onload = () => (rec.ok = true); rec.img.onerror = () => (rec.bad = true); rec.img.src = src; }
    return rec.ok ? rec.img : null;
  }
  const artSlot = (group, key) => { const a = TS.Data.art && TS.Data.art[group]; return a && a[key] ? a[key] : null; };

  // ==================================================================== TILES
  // Each painter draws one 32x32 tile (variant v = 0..3) onto its own offscreen canvas, once.
  const OUTLINE = 'rgba(34,22,30,.62)';
  const P = {};

  P['grass'] = (g, base, v, r) => {
    noiseFill(g, base, 0.04, r, 0, 0, 32, 32);
    for (let i = 0; i < 3; i++) { const x = r() * 32, y = r() * 32; g.fillStyle = rad(g, x, y, 0, 12, [[0, rgba(r() < 0.5 ? '#ffffff' : '#103010', 0.10)], [1, 'rgba(0,0,0,0)']]); g.fillRect(0, 0, 32, 32); }
    for (let i = 0; i < 18; i++) {
      const x = (r() * 30 + 1) | 0, y = (r() * 27 + 4) | 0, h = 3 + ((r() * 3) | 0), dark = r() < 0.5;
      g.fillStyle = shade(base, dark ? -0.17 : 0.13); g.fillRect(x, y - h, 1, h);
      g.fillStyle = shade(base, dark ? -0.06 : 0.28); g.fillRect(x, y - h, 1, 1);
      if (r() < 0.45) { g.fillStyle = shade(base, dark ? -0.12 : 0.1); g.fillRect(x + 1, y - h + 1, 1, h - 1); }
    }
    if (v === 2) { const x = 6 + ((r() * 18) | 0), y = 8 + ((r() * 16) | 0); g.fillStyle = '#ffffff'; g.fillRect(x - 1, y, 3, 1); g.fillRect(x, y - 1, 1, 3); g.fillStyle = '#ffd84a'; g.fillRect(x, y, 1, 1); }
    if (v === 1) { const x = 8 + ((r() * 14) | 0), y = 10 + ((r() * 14) | 0); g.fillStyle = shade(base, -0.28); g.fillRect(x, y, 2, 2); g.fillRect(x + 3, y + 1, 2, 2); g.fillRect(x + 1, y + 3, 2, 2); g.fillStyle = shade(base, -0.1); g.fillRect(x, y, 1, 1); }
  };

  P['cobble'] = (g, base, v, r) => {
    const mortar = shade(base, -0.34);
    g.fillStyle = mortar; g.fillRect(0, 0, 32, 32);
    const rows = [[0, 11], [11, 10], [21, 11]];
    rows.forEach((row, ri) => {
      let x = 0, widths = [];
      const parts = ri === 1 ? [7, 12, 13] : ri === 0 ? [11, 10, 11] : [13, 8, 11];
      widths = parts.slice();
      const off = ((v + ri) % 3) * 0;   // seam positions stay consistent so the pattern tiles
      widths.forEach((w) => {
        const col = shade(base, (r() - 0.5) * 0.14), x0 = x + 1 + off, y0 = row[0] + 1, ww = w - 1, hh = row[1] - 1;
        g.fillStyle = col; roundRect(g, x0, y0, ww, hh, 2); g.fill();
        g.fillStyle = shade(col, 0.2); g.fillRect(x0 + 1, y0, ww - 2, 1); g.fillRect(x0, y0 + 1, 1, hh - 3);
        g.fillStyle = shade(col, -0.18); g.fillRect(x0 + 1, y0 + hh - 1, ww - 2, 1); g.fillRect(x0 + ww - 1, y0 + 2, 1, hh - 3);
        for (let i = 0; i < 4; i++) { g.fillStyle = shade(col, (r() - 0.5) * 0.22); g.fillRect(x0 + 1 + ((r() * (ww - 2)) | 0), y0 + 1 + ((r() * (hh - 2)) | 0), 1, 1); }
        x += w;
      });
    });
    if (v === 3) { g.fillStyle = 'rgba(80,140,60,.55)'; g.fillRect(10, 10, 2, 1); g.fillRect(11, 9, 1, 1); g.fillRect(22, 21, 2, 1); }
  };

  P['sand'] = (g, base, v, r) => {
    noiseFill(g, base, 0.045, r, 0, 0, 32, 32);
    g.lineWidth = 1;
    for (let i = 0; i < 2; i++) {
      const y = 6 + i * 14 + ((r() * 5) | 0); g.strokeStyle = shade(base, -0.1); g.globalAlpha = 0.5;
      g.beginPath(); for (let x = 0; x <= 32; x += 2) { const yy = y + Math.sin((x + v * 5) / 5) * 1.6; x === 0 ? g.moveTo(x, yy) : g.lineTo(x, yy); } g.stroke();
      g.strokeStyle = shade(base, 0.2); g.beginPath(); for (let x = 0; x <= 32; x += 2) { const yy = y + 2 + Math.sin((x + v * 5) / 5) * 1.6; x === 0 ? g.moveTo(x, yy) : g.lineTo(x, yy); } g.stroke(); g.globalAlpha = 1;
    }
    for (let i = 0; i < 4; i++) { const x = (r() * 28 + 2) | 0, y = (r() * 28 + 2) | 0; g.fillStyle = shade(base, -0.22); g.fillRect(x, y, 2, 1); g.fillStyle = shade(base, 0.25); g.fillRect(x, y - 1, 1, 1); }
    if (v === 1) { const x = 18, y = 20; ell(g, x, y, 3, 2.2, '#f7d7d0'); g.strokeStyle = '#d99a95'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x, y + 2); g.lineTo(x - 1.5, y - 1.5); g.moveTo(x, y + 2); g.lineTo(x + 1.5, y - 1.5); g.moveTo(x, y + 2); g.lineTo(x, y - 2); g.stroke(); }
    if (v === 2) { ell(g, 22, 12, 2, 1.5, '#a89888'); ell(g, 21.5, 11.5, 0.8, 0.6, '#d9ccbf'); }
  };

  P['water'] = (g, base, v, r) => {
    g.fillStyle = lin(g, 0, 0, 0, 32, [[0, shade(base, -0.08)], [1, shade(base, 0.08)]]); g.fillRect(0, 0, 32, 32);
    noiseFill(g, base, 0.02, () => r(), 0, 0, 0, 0);
    for (let i = 0; i < 40; i++) { g.fillStyle = rgba(r() < 0.5 ? '#ffffff' : '#0a3a7a', 0.08); g.fillRect((r() * 32) | 0, (r() * 32) | 0, 2 + ((r() * 3) | 0), 1); }
  };

  P['wood floor'] = (g, base, v, r) => {
    const ph = 8;
    for (let row = 0; row < 4; row++) {
      const y0 = row * ph, seam = Math.floor(hash(v, row, 3) * 20) + 6;
      [[0, seam], [seam, 32]].forEach(([a, b]) => {
        const col = shade(base, (r() - 0.5) * 0.12);
        g.fillStyle = col; g.fillRect(a, y0, b - a, ph);
        g.fillStyle = shade(col, 0.16); g.fillRect(a, y0, b - a, 1);
        g.fillStyle = shade(col, -0.2); g.fillRect(a, y0 + ph - 1, b - a, 1);
        g.fillStyle = shade(col, -0.28); g.fillRect(a, y0, 1, ph);
        for (let i = 0; i < 3; i++) { const gy = y0 + 2 + ((r() * 4) | 0), gx = a + 2 + ((r() * Math.max(1, b - a - 8)) | 0); g.fillStyle = shade(col, -0.1); g.fillRect(gx, gy, 5 + ((r() * 6) | 0), 1); }
        if (r() < 0.25) { const kx = a + 4 + ((r() * Math.max(1, b - a - 8)) | 0); ell(g, kx, y0 + 4, 1.6, 1.1, shade(col, -0.25)); }
        g.fillStyle = shade(col, -0.35); g.fillRect(a + 2, y0 + 3, 1, 1); g.fillRect(b - 3, y0 + 3, 1, 1);
      });
    }
  };

  P['covered'] = (g, base, v, r) => {
    noiseFill(g, base, 0.03, r, 0, 0, 32, 32);
    g.fillStyle = shade(base, -0.28); g.fillRect(0, 15, 32, 1); g.fillRect(0, 31, 32, 1); g.fillRect(8 + (v % 2) * 4, 0, 1, 15); g.fillRect(22 - (v % 2) * 4, 16, 1, 15);
    g.fillStyle = shade(base, 0.2); g.fillRect(0, 16, 32, 1); g.fillRect(0, 0, 32, 1);
    g.fillStyle = rgba('#000000', 0.12); g.fillRect(0, 0, 32, 3); g.fillStyle = rgba('#000000', 0.07); g.fillRect(0, 3, 32, 2);
  };

  P['track'] = (g, base, v, r) => {
    noiseFill(g, base, 0.05, r, 0, 0, 32, 32);
    for (let i = 0; i < 30; i++) { g.fillStyle = shade(base, r() < 0.5 ? -0.18 : 0.2); g.fillRect((r() * 32) | 0, (r() * 32) | 0, 1, 1); }
    g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(0, 15, 32, 2);
    g.fillStyle = 'rgba(255,255,255,.4)'; for (let i = 0; i < 6; i++) g.fillRect((r() * 32) | 0, 15, 2 + ((r() * 3) | 0), 2);
    g.fillStyle = rgba('#000000', 0.12); g.fillRect(0, 17, 32, 1);
  };

  P['wall'] = (g, base, v, r) => {
    noiseFill(g, base, 0.03, r, 0, 0, 32, 32);
    for (let row = 0; row < 4; row++) {
      const off = row % 2 ? 8 : 0;
      for (let x = -off; x < 32; x += 16) {
        const col = shade(base, (r() - 0.5) * 0.1);
        g.fillStyle = col; g.fillRect(Math.max(0, x) + 1, row * 8 + 1, Math.min(32, x + 16) - Math.max(0, x) - 1, 7);
        g.fillStyle = shade(col, 0.14); g.fillRect(Math.max(0, x) + 1, row * 8 + 1, Math.min(32, x + 16) - Math.max(0, x) - 1, 1);
      }
      g.fillStyle = shade(base, -0.3); g.fillRect(0, row * 8, 32, 1);
      for (let x = -off; x < 32; x += 16) if (x > 0) g.fillRect(x, row * 8, 1, 8);
    }
    g.fillStyle = lin(g, 0, 22, 0, 32, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.25)']]); g.fillRect(0, 22, 32, 10);
  };

  P['counter'] = (g, base, v, r) => {
    g.fillStyle = shade(base, -0.25); g.fillRect(0, 0, 32, 32);
    g.fillStyle = lin(g, 0, 3, 0, 14, [[0, shade(base, 0.38)], [1, shade(base, 0.22)]]); g.fillRect(0, 3, 32, 11);
    for (let i = 0; i < 5; i++) { g.fillStyle = rgba('#000000', 0.08); g.fillRect(0, 5 + i * 2, 32, 1); }
    g.fillStyle = shade(base, 0.5); g.fillRect(0, 3, 32, 1); g.fillStyle = shade(base, -0.35); g.fillRect(0, 14, 32, 2);
    g.fillStyle = shade(base, 0.05); roundRect(g, 3, 18, 26, 11, 2); g.fill();
    g.strokeStyle = shade(base, -0.4); g.lineWidth = 1; g.strokeRect(3.5, 18.5, 25, 10);
    g.fillStyle = shade(base, 0.15); g.fillRect(4, 19, 24, 1);
    g.fillStyle = lin(g, 0, 0, 0, 3, [[0, 'rgba(0,0,0,.25)'], [1, 'rgba(0,0,0,0)']]); g.fillRect(0, 0, 32, 3);
  };

  P['table'] = (g, base, v, r) => {
    ell(g, 16, 28, 14, 3.5, 'rgba(0,0,0,.25)');
    g.fillStyle = shade(base, -0.4); g.fillRect(5, 22, 4, 7); g.fillRect(23, 22, 4, 7);
    g.fillStyle = shade(base, -0.45); roundRect(g, 2, 4, 28, 21, 3); g.fill();
    g.fillStyle = lin(g, 0, 4, 0, 23, [[0, shade(base, 0.28)], [1, shade(base, 0.1)]]); roundRect(g, 3, 4, 26, 18, 3); g.fill();
    for (let i = 0; i < 4; i++) { g.fillStyle = rgba('#000000', 0.07); g.fillRect(5, 7 + i * 4, 22, 1); }
    g.fillStyle = 'rgba(255,255,255,.28)'; g.fillRect(5, 5, 22, 1);
    if (v === 1) { ell(g, 16, 13, 4, 3, '#f5f0e8'); ell(g, 16, 13, 2.6, 1.9, '#7a4a2a'); g.fillStyle = '#f5f0e8'; g.fillRect(19, 12, 3, 1); }
    if (v === 2) { g.fillStyle = '#a84a5a'; g.fillRect(9, 9, 10, 8); g.fillStyle = '#f5ead0'; g.fillRect(10, 10, 8, 6); g.fillStyle = '#7a3a48'; g.fillRect(9, 9, 1, 8); }
    if (v === 3) { g.fillStyle = 'rgba(255,255,255,.7)'; g.fillRect(8, 9, 16, 9); g.fillStyle = rgba('#d44a5a', 0.7); g.fillRect(8, 9, 16, 1); g.fillRect(8, 17, 16, 1); }
  };

  P['rug'] = (g, base, v, r) => {
    noiseFill(g, base, 0.035, r, 0, 0, 32, 32);
    const light = shade(base, 0.25), dark = shade(base, -0.25), gold = '#f2cd7c';
    g.fillStyle = dark; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2 === 0) { g.beginPath(); g.moveTo(i * 8 + 4, j * 8 + 1); g.lineTo(i * 8 + 7, j * 8 + 4); g.lineTo(i * 8 + 4, j * 8 + 7); g.lineTo(i * 8 + 1, j * 8 + 4); g.closePath(); g.fill(); }
    g.fillStyle = light; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2 === 1) { g.beginPath(); g.moveTo(i * 8 + 4, j * 8 + 3); g.lineTo(i * 8 + 5, j * 8 + 4); g.lineTo(i * 8 + 4, j * 8 + 5); g.lineTo(i * 8 + 3, j * 8 + 4); g.closePath(); g.fill(); }
    g.fillStyle = gold; g.fillRect(0, 0, 32, 1); g.fillRect(0, 31, 32, 1); g.fillRect(0, 0, 1, 32); g.fillRect(31, 0, 1, 32);
    g.fillStyle = rgba('#000000', 0.12); g.fillRect(0, 31, 32, 1);
    for (let y = 0; y < 32; y += 2) { g.fillStyle = rgba('#000000', 0.035); g.fillRect(0, y, 32, 1); }
  };

  function bush(g, cx, cy, rr, base, r) {
    ell(g, cx, cy + 2, rr, rr * 0.9, shade(base, -0.38));
    ell(g, cx, cy, rr, rr * 0.9, shade(base, -0.18));
    ell(g, cx - 1, cy - 1.5, rr * 0.85, rr * 0.75, base);
    ell(g, cx - rr * 0.3, cy - rr * 0.4, rr * 0.45, rr * 0.35, shade(base, 0.22));
    for (let i = 0; i < 10; i++) { const a = r() * 6.28, d = r() * rr * 0.8; g.fillStyle = shade(base, r() < 0.5 ? 0.3 : -0.3); g.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8, 2, 1); }
  }
  P['hedge'] = (g, base, v, r) => {
    g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(0, 26, 32, 5);
    bush(g, 8, 16, 9, base, r); bush(g, 24, 16, 9, base, r); bush(g, 16, 12, 10, base, r);
    if (v === 2) { [[9, 11], [22, 14], [15, 7]].forEach(([x, y]) => { ell(g, x, y, 1.6, 1.6, '#ff5a7a'); }); }
  };

  P['bench'] = (g, base, v, r) => {
    ell(g, 16, 26, 14, 3, 'rgba(0,0,0,.25)');
    g.fillStyle = '#3c3c46'; g.fillRect(3, 14, 3, 12); g.fillRect(26, 14, 3, 12); g.fillRect(2, 24, 5, 2); g.fillRect(25, 24, 5, 2);
    for (let i = 0; i < 2; i++) { g.fillStyle = shade(base, 0.05 + i * 0.05); g.fillRect(1, 4 + i * 5, 30, 4); g.fillStyle = shade(base, 0.3); g.fillRect(1, 4 + i * 5, 30, 1); g.fillStyle = shade(base, -0.35); g.fillRect(1, 7 + i * 5, 30, 1); }
    for (let i = 0; i < 3; i++) { g.fillStyle = shade(base, 0.12 - i * 0.05); g.fillRect(1, 14 + i * 4, 30, 3); g.fillStyle = shade(base, 0.35); g.fillRect(1, 14 + i * 4, 30, 1); g.fillStyle = shade(base, -0.4); g.fillRect(1, 16 + i * 4, 30, 1); }
    g.fillStyle = '#2a2a32'; g.fillRect(1, 12, 2, 6); g.fillRect(29, 12, 2, 6);
  };

  P['piano'] = (g, base, v, r) => {
    ell(g, 16, 29, 15, 3, 'rgba(0,0,0,.28)');
    g.fillStyle = lin(g, 0, 3, 0, 22, [[0, '#2c2c36'], [1, '#101016']]); roundRect(g, 1, 3, 30, 22, 3); g.fill();
    g.fillStyle = 'rgba(255,255,255,.22)'; g.beginPath(); g.moveTo(4, 5); g.lineTo(18, 5); g.lineTo(10, 14); g.lineTo(4, 14); g.closePath(); g.fill();
    g.fillStyle = '#f2f2f2'; g.fillRect(2, 20, 28, 8); g.fillStyle = '#b8b8c0'; for (let i = 1; i < 14; i++) g.fillRect(2 + i * 2, 20, 1, 8);
    g.fillStyle = '#16161c'; for (let i = 0; i < 13; i++) if ([0, 1, 3, 4, 5, 7, 8, 10, 11, 12].indexOf(i) >= 0) g.fillRect(3 + i * 2, 20, 2, 5);
    g.fillStyle = '#5a3a2a'; g.fillRect(1, 28, 30, 2);
  };

  // ---- tall decorations (drawn on top of a ground tile)
  const D = {};
  D['tree'] = (g, base, v, r) => {
    const leaf = ['#3c9648', '#44a04e', '#378c44', '#4aa651'][v];
    ell(g, 16, 28, 12, 3.2, 'rgba(0,0,0,.28)');
    g.fillStyle = '#5a3a20'; g.fillRect(13, 17, 6, 12);
    g.fillStyle = '#7a5230'; g.fillRect(13, 17, 2, 12); g.fillStyle = '#3e2814'; g.fillRect(18, 17, 1, 12);
    g.fillRect(11, 27, 3, 2); g.fillRect(18, 27, 3, 2); g.fillStyle = '#4a2f18'; g.fillRect(15, 20, 1, 3); g.fillRect(16, 24, 1, 3);
    const lobes = [[9, 15, 8], [23, 15, 8], [16, 8, 9.5], [16, 16, 10]];
    lobes.forEach(([x, y, rr]) => ell(g, x, y + 1.5, rr, rr, shade(leaf, -0.42)));
    lobes.forEach(([x, y, rr]) => ell(g, x, y, rr, rr, shade(leaf, -0.2)));
    ell(g, 16, 7.5, 8, 7, leaf); ell(g, 10, 13, 6, 5.5, leaf); ell(g, 22, 13, 6, 5.5, shade(leaf, -0.06));
    ell(g, 13, 5.5, 4.5, 3.2, shade(leaf, 0.2)); ell(g, 8, 11, 3, 2.2, shade(leaf, 0.2));
    for (let i = 0; i < 22; i++) { const a = r() * 6.28, d = r() * 11; const x = 16 + Math.cos(a) * d, y = 11 + Math.sin(a) * d * 0.85; g.fillStyle = shade(leaf, r() < 0.5 ? 0.32 : -0.34); g.fillRect(x, y, 2, 1); }
    if (v === 3) for (let i = 0; i < 6; i++) { g.fillStyle = '#ffb8c8'; g.fillRect(6 + ((r() * 20) | 0), 4 + ((r() * 14) | 0), 2, 2); }
    if (v === 1) for (let i = 0; i < 4; i++) { const x = 8 + ((r() * 16) | 0), y = 6 + ((r() * 12) | 0); ell(g, x, y, 1.6, 1.6, '#e0453a'); g.fillStyle = 'rgba(255,255,255,.6)'; g.fillRect(x - 1, y - 1, 1, 1); }
  };
  D['door'] = (g, base, v, r) => {
    g.fillStyle = '#4a2c12'; g.fillRect(2, 0, 28, 32);
    g.fillStyle = '#7a4a22'; g.fillRect(3, 0, 26, 32);
    g.fillStyle = base; g.fillRect(5, 3, 22, 29);
    for (let i = 0; i < 4; i++) { g.fillStyle = shade(base, i % 2 ? -0.08 : 0.06); g.fillRect(5 + i * 5.5, 3, 5, 29); g.fillStyle = shade(base, -0.32); g.fillRect(5 + i * 5.5, 3, 1, 29); }
    g.fillStyle = '#e8f2ff'; roundRect(g, 10, 6, 12, 8, 3); g.fill(); g.fillStyle = 'rgba(120,180,240,.55)'; g.fillRect(10, 10, 12, 4);
    g.strokeStyle = '#3a2210'; g.lineWidth = 1.2; g.strokeRect(10.5, 6.5, 11, 7); g.beginPath(); g.moveTo(16, 6); g.lineTo(16, 14); g.stroke();
    g.fillStyle = '#ffe27a'; ell(g, 23, 20, 2, 2, '#ffd860'); g.fillStyle = '#fff6c0'; g.fillRect(22, 19, 1, 1);
    g.fillStyle = '#9a9aa6'; g.fillRect(2, 29, 28, 3); g.fillStyle = '#c4c4ce'; g.fillRect(2, 29, 28, 1);
  };
  D['shelf'] = (g, base, v, r) => {
    g.fillStyle = '#2c1a0c'; g.fillRect(0, 0, 32, 32);
    g.fillStyle = '#5a3a20'; g.fillRect(1, 1, 30, 30); g.fillStyle = '#3a2412'; g.fillRect(2, 2, 28, 28);
    const cols = ['#c2506a', '#4a7ac2', '#e8c24a', '#5aa86a', '#9a6ac2', '#d8783a', '#3aa0a8', '#a8404a'];
    [2, 17].forEach((y0, row) => {
      let x = 3;
      while (x < 28) {
        const w = 2 + ((r() * 3) | 0), h = 9 + ((r() * 4) | 0), col = cols[(r() * cols.length) | 0], lean = r() < 0.08;
        if (lean) { g.save(); g.translate(x + w / 2, y0 + 13); g.rotate(0.2); g.fillStyle = col; g.fillRect(-w / 2, -h, w, h); g.restore(); x += w + 2; continue; }
        g.fillStyle = col; g.fillRect(x, y0 + 13 - h, w, h);
        g.fillStyle = shade(col, 0.28); g.fillRect(x, y0 + 13 - h, 1, h); g.fillStyle = shade(col, -0.3); g.fillRect(x + w - 1, y0 + 13 - h, 1, h);
        g.fillStyle = '#f0e0b0'; g.fillRect(x, y0 + 13 - h + 2, w, 1);
        x += w;
      }
      g.fillStyle = '#6a4628'; g.fillRect(2, y0 + 13, 28, 2); g.fillStyle = '#8a5e38'; g.fillRect(2, y0 + 13, 28, 1);
    });
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(2, 2, 28, 2);
  };
  D['flowers'] = (g, base, v, r) => {
    const cols = ['#ff7aa8', '#ffe066', '#ffffff', '#b08aff', '#ff9a5a'];
    for (let i = 0; i < 9; i++) {
      const x = 3 + r() * 26, y = 6 + r() * 22, c = cols[(r() * cols.length) | 0];
      g.fillStyle = '#2f7a3b'; g.fillRect(x, y, 1, 5 + ((r() * 3) | 0)); g.fillStyle = '#4aa855'; g.fillRect(x - 1, y + 3, 2, 1);
      g.fillStyle = c; g.fillRect(x - 1, y - 1, 3, 1); g.fillRect(x - 1, y + 1, 3, 1); g.fillRect(x - 2, y, 5, 1); g.fillRect(x, y - 2, 1, 5);
      g.fillStyle = c === '#ffe066' ? '#e08a2a' : '#ffe066'; g.fillRect(x, y, 1, 1);
    }
  };
  D['fence'] = (g, base, v, r) => {
    g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(0, 27, 32, 3);
    g.fillStyle = '#c6c6cf'; g.fillRect(0, 11, 32, 3); g.fillRect(0, 20, 32, 3);
    g.fillStyle = '#f4f4f8'; g.fillRect(0, 11, 32, 1); g.fillRect(0, 20, 32, 1); g.fillStyle = '#8a8a96'; g.fillRect(0, 13, 32, 1); g.fillRect(0, 22, 32, 1);
    [3, 14, 25].forEach((x) => { g.fillStyle = '#9a9aa6'; g.fillRect(x, 6, 4, 22); g.fillStyle = '#d4d4de'; g.fillRect(x, 6, 1, 22); g.fillStyle = '#74747e'; g.fillRect(x + 3, 6, 1, 22); g.fillStyle = '#e8e8f0'; g.fillRect(x - 1, 4, 6, 3); g.fillStyle = '#74747e'; g.fillRect(x - 1, 6, 6, 1); });
  };
  D['lamp'] = (g, base, v, r) => {
    ell(g, 16, 29, 7, 2.5, 'rgba(0,0,0,.28)');
    g.fillStyle = rad(g, 16, 8, 2, 16, [[0, 'rgba(255,230,150,.45)'], [1, 'rgba(255,230,150,0)']]); g.fillRect(0, 0, 32, 28);
    g.fillStyle = '#34343c'; g.fillRect(14, 12, 4, 17); g.fillStyle = '#5a5a66'; g.fillRect(14, 12, 1, 17);
    g.fillStyle = '#2a2a32'; g.fillRect(11, 27, 10, 3); g.fillRect(13, 25, 6, 2);
    g.fillStyle = '#2a2a32'; g.fillRect(11, 3, 10, 2); g.fillRect(12, 1, 8, 2);
    g.fillStyle = '#fff2b0'; roundRect(g, 12, 5, 8, 8, 2); g.fill(); g.fillStyle = '#ffd860'; g.fillRect(12, 9, 8, 4); g.fillStyle = '#ffffff'; g.fillRect(13, 6, 2, 3);
    g.strokeStyle = '#2a2a32'; g.lineWidth = 1; g.strokeRect(12.5, 5.5, 7, 7); g.beginPath(); g.moveTo(16, 5); g.lineTo(16, 13); g.stroke();
  };
  D['cabinet'] = (g, base, v, r) => {
    ell(g, 16, 31, 14, 2.5, 'rgba(0,0,0,.3)');
    g.fillStyle = '#1c1c40'; roundRect(g, 3, 1, 26, 30, 3); g.fill();
    g.fillStyle = '#34347a'; g.fillRect(3, 3, 3, 27); g.fillStyle = '#12122c'; g.fillRect(26, 3, 3, 27);
    const neon = ['#ff6bd0', '#5be3ff', '#ffe05b'][v % 3];
    g.fillStyle = neon; g.fillRect(6, 2, 20, 3); g.fillStyle = 'rgba(255,255,255,.7)'; g.fillRect(7, 2, 18, 1);
    g.fillStyle = '#050510'; roundRect(g, 6, 6, 20, 13, 1); g.fill();
    const sc = ['#1a3a6a', '#3a1a5a', '#0a4a3a'][v % 3]; g.fillStyle = sc; g.fillRect(7, 7, 18, 11);
    g.fillStyle = neon; const sx = 12 + (v % 2) * 3; [[0, 0], [2, 0], [4, 0], [1, 1], [3, 1], [0, 2], [2, 2], [4, 2]].forEach(([a, b]) => g.fillRect(sx + a * 1.5, 9 + b * 1.5, 1.5, 1.5)); g.fillStyle = '#ffffff'; g.fillRect(15, 15, 2, 2);
    for (let y = 7; y < 18; y += 2) { g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(7, y, 18, 1); }
    g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.moveTo(7, 7); g.lineTo(16, 7); g.lineTo(7, 14); g.closePath(); g.fill();
    g.fillStyle = '#2a2a60'; g.fillRect(5, 20, 22, 4); g.fillStyle = '#c4c4d0'; g.fillRect(9, 19, 2, 4); ell(g, 10, 19, 2.2, 2.2, '#ff3a3a');
    ell(g, 17, 22, 1.6, 1.6, '#40ff60'); ell(g, 21, 22, 1.6, 1.6, '#ffe05b'); ell(g, 24, 21, 1.4, 1.4, '#5be3ff');
    g.fillStyle = '#0c0c24'; g.fillRect(6, 26, 20, 4);
  };
  D['stairs'] = (g, base, v, r) => {
    for (let i = 0; i < 4; i++) {
      const y = i * 8, c = shade('#9a9aa6', i * 0.04);
      g.fillStyle = c; g.fillRect(0, y, 32, 8); g.fillStyle = shade(c, 0.3); g.fillRect(0, y, 32, 2); g.fillStyle = shade(c, -0.32); g.fillRect(0, y + 6, 32, 2);
      for (let k = 0; k < 4; k++) { g.fillStyle = shade(c, (r() - 0.5) * 0.16); g.fillRect(((r() * 30) | 0), y + 2 + ((r() * 4) | 0), 2, 1); }
    }
    g.fillStyle = '#5a5a66'; g.fillRect(0, 0, 2, 32); g.fillRect(30, 0, 2, 32); g.fillStyle = '#8a8a96'; g.fillRect(0, 0, 1, 32);
  };
  D['fountain'] = null;   // animated, see drawFountain

  const tileCache = {};
  function tileCanvas(ch, v) {
    const key = ch + v; if (tileCache[key]) return tileCache[key];
    const T = TS.Data.tiles[ch] || { color: '#ff00ff', solid: true, name: '?' };
    const c = mkCanvas(TILE, TILE), g = c.getContext('2d'), r = rng(hashStr(ch) * 31 + v * 977);
    const decoOnly = T.deco && T.deco !== 'door' && T.deco !== 'shelf' && T.deco !== 'stairs' && T.deco !== 'cabinet';
    if (T.deco === 'door' || T.deco === 'shelf' || T.deco === 'stairs' || T.deco === 'cabinet') { g.fillStyle = T.color; g.fillRect(0, 0, TILE, TILE); }
    if (!decoOnly && P[T.name]) P[T.name](g, T.color, v, r);
    else if (!decoOnly && !T.deco) { noiseFill(g, T.color, 0.03, r, 0, 0, 32, 32); }
    if (T.deco && D[T.deco]) D[T.deco](g, T.color, v, r);
    return (tileCache[key] = c);
  }

  function drawTile(ctx, ch, x, y, tx, ty, time) {
    const T = TS.Data.tiles[ch] || { color: '#f0f', solid: true };
    const custom = img(artSlot('tiles', ch));
    if (custom) { ctx.drawImage(custom, x, y, TILE, TILE); return; }
    if (T.anim === 'fountain') { drawFountain(ctx, x, y, time); return; }
    if (T.anim === 'water') { drawWaterTile(ctx, T, x, y, tx, ty, time); return; }
    ctx.drawImage(tileCanvas(ch, (hash(tx, ty, 1) * 4) | 0), x, y);
  }

  function drawWaterTile(ctx, T, x, y, tx, ty, time) {
    ctx.drawImage(tileCanvas('w', (hash(tx, ty, 1) * 4) | 0), x, y);
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, TILE, TILE); ctx.clip();
    const slot = (TS.GameState && typeof TS.GameState.slot === 'number') ? TS.GameState.slot : 1;
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) {
      const by = y + 6 + i * 10;
      const rippleCol = slot === 2 ? 'rgba(255,225,185,' : slot === 3 ? 'rgba(180,220,255,' : 'rgba(255,255,255,';
      ctx.strokeStyle = rippleCol + (0.24 + 0.12 * Math.sin(time * 1.6 + i + tx)) + ')';
      ctx.beginPath();
      for (let k = 0; k <= 32; k += 2) {
        const gx = tx * 32 + k;
        const yy = by + Math.sin((gx + time * 22 + i * 40) / 7) * 1.8 + Math.sin((gx * 0.3 + time * 11) / 5) * 0.8;
        k === 0 ? ctx.moveTo(x + k, yy) : ctx.lineTo(x + k, yy);
      }
      ctx.stroke();
    }
    const sp = Math.sin(time * 3 + tx * 5.1 + ty * 3.7);
    if (sp > 0.72) {
      const glintAlpha = Math.min(1, (sp - 0.5) * 1.5);
      const glintCol = slot === 2 ? 'rgba(255,230,170,' : slot === 3 ? 'rgba(200,230,255,' : 'rgba(255,255,255,';
      ctx.fillStyle = glintCol + glintAlpha + ')';
      const sx = x + 6 + hash(tx, ty, 8) * 20, sy = y + 6 + hash(tx, ty, 9) * 20;
      ctx.fillRect(sx - 1, sy, 3, 1);
      ctx.fillRect(sx, sy - 1, 1, 3);
      if (sp > 0.88) { ctx.fillStyle = '#ffffff'; ctx.fillRect(sx, sy, 1, 1); }
    }
    ctx.restore();
  }

  function drawFountain(ctx, x, y, time) {
    ell(ctx, x + 16, y + 26, 15, 5, 'rgba(0,0,0,.3)');
    ell(ctx, x + 16, y + 19, 15, 11, '#c8d2de'); ell(ctx, x + 16, y + 19, 15, 11, null);
    ctx.strokeStyle = '#8a98aa'; ctx.lineWidth = 1.2; ctx.stroke();
    ell(ctx, x + 16, y + 17, 15, 10, '#e4ebf3');
    ell(ctx, x + 16, y + 18, 12, 8, '#4fa6e3');
    ctx.fillStyle = lin(ctx, 0, y + 12, 0, y + 26, [[0, '#7ccaf5'], [1, '#3f8fd0']]); ell(ctx, x + 16, y + 18, 12, 8, ctx.fillStyle);
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1;
    for (let i = 0; i < 2; i++) { const k = (time * 0.9 + i * 0.5) % 1; ctx.globalAlpha = 1 - k; ctx.beginPath(); ctx.ellipse(x + 16, y + 18, 3 + k * 8, 1.5 + k * 5, 0, 0, 7); ctx.stroke(); }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#b4c0d0'; ctx.fillRect(x + 14, y + 8, 4, 10); ctx.fillStyle = '#e4ebf3'; ctx.fillRect(x + 14, y + 8, 1, 10);
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    for (let i = 0; i < 7; i++) { const k = (time * 1.4 + i / 7) % 1, a = (i - 3) * 0.28; ctx.fillRect(x + 16 + Math.sin(a) * k * 10 - 0.5, y + 6 + k * k * 12 - Math.cos(a) * k * 4, 1.5, 1.5); }
    ctx.fillStyle = '#ffffff'; ctx.fillRect(x + 15, y + 5, 2, 4);
  }

  // ---- static map layer: ground + neighbour-aware touches (roofs, shorelines, soft edges, shadows)
  const mapCache = {};
  function mapLayer(map, opts) {
    const GROUND = !!(opts && opts.ground);
    const key = map.id + (GROUND ? ':ground' : '');
    if (mapCache[key]) return mapCache[key];
    const c = mkCanvas(map.w * TILE, map.h * TILE), g = c.getContext('2d');
    const at = (x, y) => (y >= 0 && y < map.h && x >= 0 && x < map.w ? map.rows[y][x] : null);
    const tn = (ch) => (ch && TS.Data.tiles[ch] ? TS.Data.tiles[ch].name : null);
    const GROUND_UNDER = { tree: 1, flowers: 1, lamp: 1, fence: 1 };
    const isWater = (ch) => !!(ch && TS.Data.tiles[ch] && TS.Data.tiles[ch].anim === 'water');
    for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) {
      const ch = map.rows[y][x], T = TS.Data.tiles[ch] || {}, px = x * TILE, py = y * TILE, v = (hash(x, y, 1) * 4) | 0;
      if (T.anim === 'water') continue;
      if (GROUND) {   // HD-2D mode: only the floor goes here; tall things are billboards drawn by Render25
        const OBJ = T.deco === 'tree' || T.deco === 'lamp' || T.deco === 'fence' || T.deco === 'shelf' || T.deco === 'cabinet' || T.deco === 'door' || T.name === 'hedge' || T.name === 'bench' || T.name === 'piano' || T.name === 'counter' || T.name === 'table' || T.name === 'wall' || T.anim === 'fountain';
        if (OBJ) {
          const nbn = [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].map(tn);
          const floor = map.indoor || nbn.indexOf('wood floor') >= 0 || nbn.indexOf('rug') >= 0 || nbn.indexOf('table') >= 0 || nbn.indexOf('counter') >= 0;
          g.drawImage(tileCanvas(floor ? 'f' : (nbn.filter((n) => n === 'cobble').length >= 2 ? 'p' : 'g'), v), px, py);
          continue;
        }
        if (T.deco === 'flowers') g.drawImage(tileCanvas('g', v), px, py);
        g.drawImage(tileCanvas(ch, v), px, py);
        continue;
      }
      if (T.deco && GROUND_UNDER[T.deco]) {
        // lamp/fence sitting between cobble tiles get cobble underneath, otherwise grass
        const nb = [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].map(tn);
        const cob = nb.filter((n) => n === 'cobble').length >= 2;
        g.drawImage(tileCanvas(cob && T.deco !== 'tree' ? 'p' : 'g', v), px, py);
      }
      if (T.anim === 'fountain' || T.name === 'hedge' || T.name === 'bench' || T.name === 'piano') {
        const nb = [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].map(tn);
        const under = T.anim === 'fountain' || nb.filter((n) => n === 'cobble').length >= 2 ? 'p' : nb.filter((n) => n === 'wood floor').length >= 1 || T.name === 'piano' ? 'f' : 'g';
        g.drawImage(tileCanvas(under, v), px, py);
      }
      if (T.anim === 'fountain') continue;
      if (T.name === 'table' || T.name === 'counter' || T.name === 'rug' || T.deco === 'shelf' || T.deco === 'cabinet') { /* furniture sits on wood */
        if (T.name === 'table') g.drawImage(tileCanvas('f', v), px, py);
      }
      g.drawImage(tileCanvas(ch, v), px, py);
    }
    // soft transitions: grass picks up the colour of neighbouring sand/cobble; sand darkens near water
    for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) {
      const ch = map.rows[y][x], n = tn(ch), px = x * TILE, py = y * TILE;
      if (n === 'sand') {
        [[0, -1, 0, 0, 32, 5], [0, 1, 0, 27, 32, 5], [-1, 0, 0, 0, 5, 32], [1, 0, 27, 0, 5, 32]].forEach(([dx, dy, rx, ry, rw, rh]) => {
          if (!isWater(at(x + dx, y + dy))) return;
          const horizontal = dx === 0, grd = horizontal ? g.createLinearGradient(0, dy < 0 ? py : py + 32, 0, dy < 0 ? py + 7 : py + 25) : g.createLinearGradient(dx < 0 ? px : px + 32, 0, dx < 0 ? px + 7 : px + 25, 0);
          grd.addColorStop(0, 'rgba(120,100,60,.38)'); grd.addColorStop(1, 'rgba(120,100,60,0)'); g.fillStyle = grd; g.fillRect(px, py, 32, 32);
        });
      }
      if (n === 'grass') {
        [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([dx, dy]) => {
          const nn = tn(at(x + dx, y + dy)); if (nn !== 'cobble' && nn !== 'sand') return;
          const col = nn === 'cobble' ? '#a89878' : '#d8c08a', grd = dy ? g.createLinearGradient(0, dy < 0 ? py : py + 32, 0, dy < 0 ? py + 6 : py + 26) : g.createLinearGradient(dx < 0 ? px : px + 32, 0, dx < 0 ? px + 6 : px + 26, 0);
          grd.addColorStop(0, rgba(col, 0.42)); grd.addColorStop(1, rgba(col, 0)); g.fillStyle = grd; g.fillRect(px, py, 32, 32);
        });
      }
      if (n === 'wall' && !GROUND) {
        const up = tn(at(x, y - 1)) === 'wall', dn = tn(at(x, y + 1)) === 'wall', l = tn(at(x - 1, y)) === 'wall', rr = tn(at(x + 1, y)) === 'wall';
        if (!up) { // roof overhang
          g.fillStyle = '#5a3a30'; g.fillRect(px, py, 32, 9);
          for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#6b463a' : '#7a5144'; g.fillRect(px, py + i * 2, 32, 2); }
          for (let k = 0; k < 32; k += 6) { g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(px + k, py, 1, 8); }
          g.fillStyle = '#3a241c'; g.fillRect(px, py + 8, 32, 1); g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(px, py + 9, 32, 4);
        }
        if (!dn) { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(px, py + 29, 32, 3); g.fillStyle = '#6a6a74'; g.fillRect(px, py + 30, 32, 2); g.fillStyle = '#8a8a94'; g.fillRect(px, py + 30, 32, 1); }
        if (!l) { g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(px, py, 2, 32); }
        if (!rr) { g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(px + 30, py, 2, 32); }
        if (up && l && rr && x % 3 === 1 && tn(at(x, y + 1)) !== null) {  // window
          g.fillStyle = '#3a241c'; g.fillRect(px + 5, py + 5, 22, 20); g.fillStyle = lin(g, 0, py + 7, 0, py + 23, [[0, '#bfe4ff'], [1, '#6aa8dc']]); g.fillRect(px + 7, py + 7, 18, 16);
          g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.moveTo(px + 8, py + 8); g.lineTo(px + 16, py + 8); g.lineTo(px + 8, py + 18); g.closePath(); g.fill();
          g.fillStyle = '#3a241c'; g.fillRect(px + 15, py + 7, 2, 16); g.fillRect(px + 7, py + 14, 18, 2); g.fillStyle = '#8a6a50'; g.fillRect(px + 3, py + 25, 26, 3);
        }
      }
    }
    // ---- realism pass 1: cast shadows (light comes from the upper left)
    const soft = (fn) => { for (let k = 3; k >= 0; k--) { g.globalAlpha = 0.085; fn(k * 1.6); } g.globalAlpha = 1; };
    g.fillStyle = '#121c30';
    for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) {
      const ch = map.rows[y][x], T = TS.Data.tiles[ch] || {}, px = x * TILE, py = y * TILE;
      if (T.deco === 'tree') soft((e) => { g.beginPath(); g.ellipse(px + 27, py + 27, 15 + e, 7 + e * 0.6, 0.35, 0, 7); g.fill(); });
      else if (T.name === 'hedge') soft((e) => { g.beginPath(); g.ellipse(px + 20, py + 28, 16 + e, 5 + e * 0.5, 0, 0, 7); g.fill(); });
      else if (T.deco === 'lamp') soft((e) => { g.beginPath(); g.ellipse(px + 24, py + 30, 9 + e, 3 + e * 0.4, 0.2, 0, 7); g.fill(); });
      else if (T.name === 'bench') soft((e) => { g.beginPath(); g.ellipse(px + 20, py + 28, 14 + e, 3.5 + e * 0.4, 0, 0, 7); g.fill(); });
      else if (T.name === 'wall' && !map.indoor) {
        const dn = tn(at(x, y + 1)), rt = tn(at(x + 1, y));
        if (dn && dn !== 'wall' && dn !== 'door') { const gr = g.createLinearGradient(0, py + 32, 0, py + 48); gr.addColorStop(0, 'rgba(14,22,40,.42)'); gr.addColorStop(1, 'rgba(14,22,40,0)'); g.fillStyle = gr; g.fillRect(px, py + 32, 32, 16); g.fillStyle = '#121c30'; }
        if (rt && rt !== 'wall') { const gr = g.createLinearGradient(px + 32, 0, px + 46, 0); gr.addColorStop(0, 'rgba(14,22,40,.3)'); gr.addColorStop(1, 'rgba(14,22,40,0)'); g.fillStyle = gr; g.fillRect(px + 32, py + 6, 14, 26); g.fillStyle = '#121c30'; }
      }
    }
    // ---- realism pass 2: low-frequency tonal variation breaks up tile repetition
    {
      const rr = rng(hashStr(map.id)), nw = Math.ceil(map.w / 2) + 2, nh = Math.ceil(map.h / 2) + 2, nc = mkCanvas(nw, nh), ng = nc.getContext('2d');
      for (let yy = 0; yy < nh; yy++) for (let xx = 0; xx < nw; xx++) { const v = 128 + ((rr() - 0.5) * 110) | 0; ng.fillStyle = 'rgb(' + v + ',' + v + ',' + (v - 6) + ')'; ng.fillRect(xx, yy, 1, 1); }
      g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.globalCompositeOperation = 'soft-light'; g.globalAlpha = 0.7; g.drawImage(nc, 0, 0, nw * 64, nh * 64); g.restore();
      // gentle ambient-occlusion: darker toward every map edge
      const w = c.width, h = c.height, ao = g.createLinearGradient(0, 0, 0, 14); ao.addColorStop(0, 'rgba(0,0,0,.18)'); ao.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = ao; g.fillRect(0, 0, w, 14);
    }
    return (mapCache[key] = c);
  }

  function drawWater(ctx, map, ox, oy, time) {
    const at = (x, y) => (y >= 0 && y < map.h && x >= 0 && x < map.w ? map.rows[y][x] : null);
    const isW = (ch) => !!(ch && TS.Data.tiles[ch] && TS.Data.tiles[ch].anim === 'water');
    for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) {
      const ch = map.rows[y][x], T = TS.Data.tiles[ch];
      if (!T || !T.anim) continue;
      const px = ox + x * TILE, py = oy + y * TILE;
      drawTile(ctx, ch, px, py, x, y, time);
      if (T.anim === 'water') {   // animated foam along the shore
        const k = 0.55 + 0.45 * Math.sin(time * 2 + x * 0.7 + y * 0.5);
        [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([dx, dy]) => {
          const nch = at(x + dx, y + dy); if (nch === null || isW(nch)) return;
          const grd = dy ? ctx.createLinearGradient(0, dy < 0 ? py : py + 32, 0, dy < 0 ? py + 7 * k + 2 : py + 30 - 7 * k) : ctx.createLinearGradient(dx < 0 ? px : px + 32, 0, dx < 0 ? px + 7 * k + 2 : px + 30 - 7 * k, 0);
          grd.addColorStop(0, 'rgba(255,255,255,.8)'); grd.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = grd; ctx.fillRect(px, py, 32, 32);
        });
      }
    }
  }

  // ==================================================================== SPRITES (32x48 box, feet at x,y)
  const LOOKS = {
    player: { body: '#46739f', hair: '#2e2119', accent: '#ffffff', skin: '#efc6a4', eye: '#3a5a8a', style: 'jacket', hairStyle: 'short', pants: '#34405e', shoe: '#e8e4dc' },
    mira: { body: '#d9582b', hair: '#8a3f1c', accent: '#f3e3d3', skin: '#e6b48c', eye: '#5a3418', style: 'sport', hairStyle: 'ponytail', pants: '#2d3558', shoe: '#ffffff' },
    yuki: { body: '#6f63a8', hair: '#17151f', accent: '#e8e2f4', skin: '#f3d9c4', eye: '#3a2f48', style: 'cardigan', hairStyle: 'long', pants: '#2c2850', shoe: '#3a2a3a', glasses: true },
    rin: { body: '#c63d6e', hair: '#d9a93e', accent: '#f8dbe4', skin: '#f1cdb4', eye: '#4a7f8f', style: 'dress', hairStyle: 'drills', pants: '#ffffff', shoe: '#8a2040' },
    kaito: { body: '#3c4f6d', hair: '#252d43', accent: '#ece9df', skin: '#f2c8b0', eye: '#607a99', style: 'blazer', hairStyle: 'rival', pants: '#273246', shoe: '#1b2233' },
    // Ambient Town NPCs
    hayashi: { body: '#6a5a40', hair: '#4a3b2f', accent: '#e8d8c0', skin: '#efc6a4', eye: '#3a3028', style: 'vest', hairStyle: 'short', pants: '#3a3228', shoe: '#282018', role: 'hayashi' },
    lan: { body: '#d47838', hair: '#5c3a28', accent: '#fff0d8', skin: '#f3d2b8', eye: '#4a2c18', style: 'apron', hairStyle: 'bun', pants: '#3d3028', shoe: '#5c3020', role: 'lan' },
    rei: { body: '#6454a8', hair: '#38324e', accent: '#00e5ff', skin: '#efc6a4', eye: '#504494', style: 'hoodie', hairStyle: 'spiky', pants: '#282638', shoe: '#00e5ff', role: 'rei' },
    mina: { body: '#b84278', hair: '#2e2430', accent: '#fce4ec', skin: '#f5d6c6', eye: '#80345e', style: 'chic', hairStyle: 'bob', pants: '#ffffff', shoe: '#802450', role: 'mina' },
    sora: { body: '#e09830', hair: '#503828', accent: '#fff8e0', skin: '#e4b28c', eye: '#4a3420', style: 'tropical', hairStyle: 'short', pants: '#384860', shoe: '#f0c040', role: 'sora' },
    sunbather: { body: '#806898', hair: '#a07840', accent: '#f0e0f8', skin: '#e8b894', eye: '#504068', style: 'beach', hairStyle: 'long', pants: '#ffffff', shoe: '#a080b0', role: 'sunbather' },
    ota: { body: '#323a54', hair: '#202432', accent: '#d8b850', skin: '#f0d0be', eye: '#30384a', style: 'suit', hairStyle: 'parted', pants: '#242a3e', shoe: '#181c28', role: 'ota' },
    bo: { body: '#4a783e', hair: '#403020', accent: '#f0f8e8', skin: '#e2b088', eye: '#345028', style: 'gardener', hairStyle: 'strawhat', pants: '#344e2c', shoe: '#583e24', role: 'bo' },
    ume: { body: '#7a7082', hair: '#a8a2b0', accent: '#e8e4ec', skin: '#f0d8ca', eye: '#484250', style: 'haori', hairStyle: 'elder_bun', pants: '#403848', shoe: '#282030', role: 'ume' },
    pip: { body: '#487aa8', hair: '#543828', accent: '#e8f4fc', skin: '#f4dac8', eye: '#345878', style: 'sweater', hairStyle: 'short', pants: '#344050', shoe: '#403028', glasses: true, role: 'pip' },
    oka: { body: '#605852', hair: '#88807c', accent: '#e0dedc', skin: '#eed4c2', eye: '#403c38', style: 'tweed', hairStyle: 'parted', pants: '#383430', shoe: '#2c2622', role: 'oka' },
    gen: { body: '#486884', hair: '#949ca8', accent: '#f0d878', skin: '#dca880', eye: '#30485c', style: 'fisherman', hairStyle: 'fisherhat', pants: '#34485c', shoe: '#48382c', role: 'gen' },
    hana: { body: '#d86a8a', hair: '#644030', accent: '#fff0f4', skin: '#f6d8ca', eye: '#783850', style: 'florist', hairStyle: 'braids', pants: '#ffffff', shoe: '#b84868', role: 'hana' },
    taro: { body: '#5ca848', hair: '#443428', accent: '#fff8a0', skin: '#efc6a4', eye: '#386828', style: 'kid', hairStyle: 'cap', pants: '#2e4868', shoe: '#e84030', role: 'taro' },
  };
  const SKINS = ['#efc6a4', '#e3b08a', '#c99068', '#f4d6bd'];
  function look(id, over) {
    const hc = (TS.Data.art && TS.Data.art.heroineColors) || {};
    let L;
    if (LOOKS[id]) {
      L = Object.assign({}, LOOKS[id], hc[id] || {});
    } else if (over && over.npcId && LOOKS[over.npcId]) {
      L = Object.assign({}, LOOKS[over.npcId]);
    } else {
      const key = String(id || '') + String(over && (over.npcId || over.body || over.hair) || '');
      const s = hashStr(key);
      const skin = SKINS[s % 4];
      const hairPalette = ['#2e241c', '#4a3628', '#6a4830', '#8a5834', '#a07848', '#383244', '#707078', '#242a38'];
      const bodyPalette = ['#4a6888', '#588868', '#885868', '#786848', '#685888', '#386878', '#886848', '#586878'];
      const styles = ['jacket', 'vest', 'cardigan', 'hoodie', 'apron', 'sweater'];
      const hairStyles = ['short', 'bob', 'bun', 'parted', 'spiky', 'messy'];
      L = {
        body: (over && over.body) || bodyPalette[s % bodyPalette.length],
        hair: (over && over.hair) || hairPalette[(s >>> 3) % hairPalette.length],
        accent: '#ffffff',
        skin: skin,
        eye: '#303848',
        style: styles[(s >>> 5) % styles.length],
        hairStyle: hairStyles[(s >>> 8) % hairStyles.length],
        pants: ['#2e3444', '#38302c', '#2c3834', '#382e3c'][(s >>> 11) % 4],
        shoe: '#282422'
      };
    }
    return Object.assign(L, over || {});
  }

  function drawSprite(ctx, id, x, y, dir, step, opts) {
    opts = opts || {};
    const custom = img(artSlot('sprites', opts.spriteKey || id));
    if (custom) { ctx.drawImage(custom, x - 16, y - 48, 32, 48); return; }
    if (TS.Anime && !(TS.Audio && TS.Audio.settings && TS.Audio.settings.anime === false)) { TS.Anime.drawSprite(ctx, id, x, y, dir, step, look(id, opts.colors), opts.noShadow); return; }
    const L = look(id, opts.colors);
    const s = step ? Math.sin(step * 6) : 0, bob = step ? Math.abs(s) * 1.3 : 0;
    const side = dir === 'left' || dir === 'right', back = dir === 'up';
    ctx.save(); ctx.translate(Math.round(x), Math.round(y));
    ell(ctx, 3, -1, 13, 4, 'rgba(10,18,30,.20)'); ell(ctx, 2, -1, 9, 2.8, 'rgba(10,18,30,.24)'); ell(ctx, 0, -1, 5, 1.8, 'rgba(10,18,30,.22)');
    if (dir === 'left') ctx.scale(-1, 1);
    ctx.lineJoin = 'round'; ctx.lineWidth = 1.1; ctx.strokeStyle = OUTLINE;
    if (side) spriteSide(ctx, id, L, s, bob); else spriteFront(ctx, id, L, s, bob, back);
    ctx.restore();
  }

  function shadedBox(g, x, y, w, h, col, rr) {
    g.fillStyle = lin(g, x, y, x + w, y, [[0, shade(col, 0.16)], [0.55, col], [1, shade(col, -0.22)]]); roundRect(g, x, y, w, h, rr); g.fill(); g.stroke();
  }

  function hairColors(L) { return { base: L.hair, hi: shade(L.hair, 0.3), lo: shade(L.hair, -0.3) }; }

  const HK = 0.74;
  function scaleHead(g, bob, fn) { g.save(); g.translate(0, -29 - bob); g.scale(HK, HK); g.translate(0, 29 + bob); fn(); g.restore(); }
  function spriteFront(g, id, L, s, bob, back) {
    const H = hairColors(L), hy = -38 - bob;
    const liftL = Math.max(0, s) * 3, liftR = Math.max(0, -s) * 3;
    const skirt = L.style === 'dress' || L.style === 'cardigan';
    // ---- hair behind body
    if (!back) { g.save(); g.translate(0, -4); scaleHead(g, bob, () => {
      if (L.hairStyle === 'long') { g.fillStyle = H.lo; roundRect(g, -11, hy - 8, 22, 28, 6); g.fill(); g.stroke(); }
      if (L.hairStyle === 'drills') { drill(g, -12, hy + 5, H, -1); drill(g, 12, hy + 5, H, 1); }
    }); g.restore(); }
    // ---- legs
    const legTop = -18 - bob;
    [[-6, liftL], [1, liftR]].forEach(([lx, lift]) => {
      const bottom = -4 - lift;
      g.fillStyle = L.style === 'dress' || L.style === 'cardigan' ? (L.style === 'dress' ? '#ffffff' : '#3a3450') : L.style === 'sport' ? L.skin : L.pants;
      g.fillRect(lx, legTop + 2, 5, bottom - legTop - 1); g.strokeRect(lx, legTop + 2, 5, bottom - legTop - 1);
      if (L.style === 'sport') { g.fillStyle = '#ffffff'; g.fillRect(lx, bottom - 3, 5, 2); }
      g.fillStyle = L.shoe; roundRect(g, lx - 0.5, bottom, 6, 4, 1.5); g.fill(); g.stroke();
      g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(lx + 1, bottom + 0.5, 3, 1);
    });
    g.save(); g.translate(0, -4);
    // ---- skirt / shorts
    if (L.style === 'dress') {
      g.fillStyle = lin(g, 0, -20, 0, -9, [[0, shade(L.body, 0.1)], [1, shade(L.body, -0.2)]]);
      g.beginPath(); g.moveTo(-8, -20 - bob); g.lineTo(8, -20 - bob); g.lineTo(11, -10 - bob); g.lineTo(-11, -10 - bob); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#fff'; for (let i = -10; i < 11; i += 5) { g.beginPath(); g.arc(i + 2.5, -10 - bob, 2.6, 0, Math.PI); g.fill(); }
    } else if (L.style === 'cardigan') {
      g.fillStyle = '#2c2850'; g.beginPath(); g.moveTo(-8, -20 - bob); g.lineTo(8, -20 - bob); g.lineTo(10, -11 - bob); g.lineTo(-10, -11 - bob); g.closePath(); g.fill(); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.18)'; for (let i = -6; i <= 6; i += 4) { g.beginPath(); g.moveTo(i * 0.8, -20 - bob); g.lineTo(i * 1.2, -11 - bob); g.stroke(); } g.strokeStyle = OUTLINE;
    } else if (L.style === 'sport') {
      g.fillStyle = L.pants; roundRect(g, -8, -19 - bob, 16, 8, 2); g.fill(); g.stroke(); g.fillStyle = '#fff'; g.fillRect(-8, -16 - bob, 2, 3); g.fillRect(6, -16 - bob, 2, 3);
    }
    if (back && L.hairStyle === 'long') { /* hair drawn later */ }
    // ---- torso
    const torso = back && L.style === 'jacket' ? shade(L.body, -0.05) : L.body;
    shadedBox(g, -8, -30 - bob, 16, 14, torso, 4);
    g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(-7, -20 - bob, 14, 3);
    if (!back) {
      if (L.style === 'jacket') { g.fillStyle = '#fff'; g.fillRect(-1, -30 - bob, 2, 13); g.fillStyle = shade(L.body, -0.35); g.fillRect(0, -30 - bob, 1, 13); g.fillStyle = '#f4f4f4'; g.fillRect(-6, -30 - bob, 4, 3); g.fillRect(2, -30 - bob, 4, 3); g.fillStyle = '#d9a441'; g.fillRect(-7, -29 - bob, 2, 12); g.fillRect(5, -29 - bob, 2, 12); }
      if (L.style === 'sport') { g.fillStyle = L.accent; g.fillRect(-8, -19 - bob, 16, 2); g.fillStyle = '#fff'; g.fillRect(-1, -28 - bob, 2, 6); g.fillRect(-3, -28 - bob, 1, 2); g.fillRect(2, -28 - bob, 1, 2); g.fillStyle = L.skin; g.fillRect(-4, -30 - bob, 8, 2); }
      if (L.style === 'cardigan') { g.fillStyle = '#f4f0ff'; g.fillRect(-3, -30 - bob, 6, 13); g.fillStyle = '#c25a7a'; g.beginPath(); g.moveTo(0, -28 - bob); g.lineTo(-3, -26 - bob); g.lineTo(0, -25 - bob); g.lineTo(3, -26 - bob); g.closePath(); g.fill(); g.fillStyle = shade(L.body, -0.4); g.fillRect(-3, -30 - bob, 1, 13); g.fillRect(2, -30 - bob, 1, 13); g.fillStyle = '#e8e0ff'; for (let i = 0; i < 2; i++) g.fillRect(-0.5, -23 - bob + i * 3, 1, 1); }
      if (L.style === 'dress') { g.fillStyle = '#fff'; g.fillRect(-5, -30 - bob, 10, 3); g.fillStyle = L.accent; g.beginPath(); g.moveTo(0, -26 - bob); g.lineTo(-4, -28 - bob); g.lineTo(-4, -24 - bob); g.closePath(); g.moveTo(0, -26 - bob); g.lineTo(4, -28 - bob); g.lineTo(4, -24 - bob); g.closePath(); g.fill(); g.fillStyle = '#ff4d8a'; g.fillRect(-1, -27 - bob, 2, 2); g.fillStyle = shade(L.body, -0.25); g.fillRect(-8, -19 - bob, 16, 1); }
      if (L.style === 'plain') { g.fillStyle = shade(L.body, 0.35); g.fillRect(-3, -30 - bob, 6, 2); g.fillStyle = shade(L.body, -0.3); g.fillRect(0, -28 - bob, 1, 10); }
    } else if (L.style === 'jacket') { g.fillStyle = '#d9a441'; roundRect(g, -7, -29 - bob, 14, 12, 3); g.fill(); g.stroke(); g.fillStyle = shade('#d9a441', -0.25); g.fillRect(-5, -22 - bob, 10, 1); g.fillRect(-1, -23 - bob, 2, 3); g.fillStyle = shade('#d9a441', 0.3); g.fillRect(-6, -28 - bob, 12, 1); }
    // ---- arms
    const swingL = s * 2.2, swingR = -s * 2.2, sleeve = L.style === 'sport' ? L.skin : (L.style === 'dress' ? '#fff' : shade(L.body, -0.12));
    [[-12, swingL], [8, swingR]].forEach(([ax, sw]) => {
      g.fillStyle = sleeve; roundRect(g, ax, -29 - bob + sw * 0.3, 4, 10, 2); g.fill(); g.stroke();
      g.fillStyle = L.skin; ell(g, ax + 2, -18 - bob + sw * 0.6, 2.2, 2.1, L.skin); g.stroke();
      if (L.style === 'sport') { g.fillStyle = '#fff'; g.fillRect(ax, -22 - bob + sw * 0.3, 4, 2); }
      if (L.style === 'dress') { g.fillStyle = L.body; g.fillRect(ax, -22 - bob + sw * 0.3, 4, 3); }
    });
    // ---- head
    scaleHead(g, bob, () => {
    if (back) {
      if (L.hairStyle === 'long') { g.fillStyle = H.lo; roundRect(g, -11, hy - 9, 22, 30, 6); g.fill(); g.stroke(); g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(-6, hy - 4, 2, 22); g.fillRect(2, hy - 3, 2, 20); }
      if (L.hairStyle === 'drills') { drill(g, -12, hy + 5, H, -1); drill(g, 12, hy + 5, H, 1); }
    }
    g.fillStyle = back ? H.base : lin(g, 0, hy - 9, 0, hy + 10, [[0, shade(L.skin, 0.04)], [1, shade(L.skin, -0.1)]]);
    ell(g, 0, hy, 9.6, 9.4, g.fillStyle); g.stroke();
    if (back) {
      g.fillStyle = H.base; ell(g, 0, hy - 0.5, 10.6, 10.4, H.base); g.stroke();
      g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.ellipse(-3, hy - 4, 5, 3, -0.4, 0, 7); g.fill();
      g.strokeStyle = shade(H.base, -0.28); g.lineWidth = 0.9; g.beginPath(); g.moveTo(0, hy - 10); g.quadraticCurveTo(-2, hy - 2, -1, hy + 7); g.moveTo(-5, hy - 8); g.quadraticCurveTo(-7, hy - 1, -6, hy + 6); g.moveTo(5, hy - 8); g.quadraticCurveTo(7, hy - 1, 6, hy + 6); g.stroke(); g.strokeStyle = OUTLINE; g.lineWidth = 1.1;
      if (L.hairStyle === 'ponytail') { ponytail(g, 0, hy, H, s, true); }
      if (L.hairStyle === 'bun') { ell(g, 0, hy - 11, 4.5, 4, H.base); g.stroke(); }
      if (id === 'rin') bow(g, 0, hy - 10);
    } else {
      // ears
      g.fillStyle = L.skin;
      // face details
      face(g, L, hy);
      // fringe
      g.fillStyle = H.base; g.beginPath(); g.arc(0, hy - 0.5, 10.3, Math.PI * 1.02, Math.PI * 1.98);
      const bangs = L.hairStyle === 'short' ? [[10, hy - 1], [8.5, hy - 5], [6, hy - 2], [3, hy - 7], [0, hy - 3], [-3, hy - 7], [-6, hy - 2], [-9, hy - 5], [-10, hy - 1]] : [[10, hy + 1], [8, hy - 3], [5, hy - 1], [2, hy - 5], [-1, hy - 2], [-4, hy - 5], [-7, hy - 1], [-9, hy - 4], [-10, hy + 1]];
      bangs.forEach((p) => g.lineTo(p[0], p[1])); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = 'rgba(255,255,255,.28)'; g.beginPath(); g.ellipse(-3.5, hy - 8, 4.5, 1.6, -0.35, 0, 7); g.fill();
      if (L.hairStyle === 'long') { g.fillStyle = H.base; [[-11, -9.5], [9.5, 11]].forEach(([a, b]) => { g.fillRect(a, hy - 2, b - a + (b > 0 ? 0 : 1) + 1, 20); g.strokeRect(a, hy - 2, b - a + 1.5, 20); }); }
      if (L.hairStyle === 'bob') { g.fillStyle = H.base; g.fillRect(-11, hy - 3, 3, 12); g.fillRect(8, hy - 3, 3, 12); }
      if (L.hairStyle === 'ponytail') { g.fillStyle = H.base; ell(g, 12, hy + 2, 4, 7, H.base, -0.3); g.stroke(); g.fillStyle = '#fff'; g.fillRect(9, hy - 3, 3, 2); }
      if (L.hairStyle === 'bun') { ell(g, 0, hy - 11, 4.5, 4, H.base); g.stroke(); }
      if (id === 'player') { g.fillStyle = H.base; g.beginPath(); g.moveTo(2, hy - 10); g.quadraticCurveTo(5, hy - 15, 8, hy - 11); g.quadraticCurveTo(5, hy - 11, 5, hy - 9); g.closePath(); g.fill(); g.stroke(); }
      if (id === 'rin') bow(g, 0, hy - 10);
      if (id === 'mira') { g.fillStyle = '#ffffff'; g.fillRect(-10, hy - 5, 20, 2); g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(-10, hy - 3, 20, 1); }
      if (L.glasses) { g.strokeStyle = '#2a2644'; g.lineWidth = 1.1; g.fillStyle = 'rgba(190,220,255,.28)'; roundRect(g, -8.6, hy - 3.8, 7.2, 6.2, 2); g.fill(); g.stroke(); roundRect(g, 1.4, hy - 3.8, 7.2, 6.2, 2); g.fill(); g.stroke(); g.beginPath(); g.moveTo(-1.4, hy - 1.5); g.lineTo(1.4, hy - 1.5); g.stroke(); g.fillStyle = 'rgba(255,255,255,.7)'; g.fillRect(-7.5, hy - 3, 2, 1); g.fillRect(2.6, hy - 3, 2, 1); g.strokeStyle = OUTLINE; g.lineWidth = 1.1; }
    }
    });   // head group
    g.restore();   // upper-body shift
  }
  function face(g, L, hy) {
    [-1, 1].forEach((sd) => {
      const ex = sd * 4.2, ey = hy + 0.6;
      ell(g, ex, ey, 2.4, 3, '#ffffff'); ell(g, ex, ey + 0.4, 1.9, 2.6, L.eye); ell(g, ex, ey + 0.6, 1, 1.5, '#1c1424');
      g.fillStyle = '#fff'; g.fillRect(ex - 1.3, ey - 1.6, 1.3, 1.3); g.fillRect(ex + 0.4, ey + 1, 1, 1);
      g.strokeStyle = '#2a1c2e'; g.lineWidth = 1.1; g.beginPath(); g.arc(ex, ey, 2.6, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
      g.fillStyle = 'rgba(255,120,140,.42)'; ell(g, sd * 6.6, hy + 4.2, 2.2, 1.3, 'rgba(255,120,140,.42)');
    });
    g.strokeStyle = '#a8485a'; g.lineWidth = 1; g.beginPath(); g.moveTo(-1.6, hy + 6); g.quadraticCurveTo(0, hy + 7.4, 1.6, hy + 6); g.stroke(); g.strokeStyle = OUTLINE; g.lineWidth = 1.1;
  }
  function bow(g, x, y) { g.fillStyle = '#ff4d8a'; g.beginPath(); g.moveTo(x, y); g.lineTo(x - 6, y - 4); g.lineTo(x - 6, y + 3); g.closePath(); g.moveTo(x, y); g.lineTo(x + 6, y - 4); g.lineTo(x + 6, y + 3); g.closePath(); g.fill(); g.stroke(); g.fillStyle = '#ff85b3'; g.fillRect(x - 1.5, y - 1.5, 3, 3); }
  function drill(g, x, y, H, sd) {
    for (let i = 0; i < 4; i++) { const yy = y + i * 4.2, rr = 4.2 - i * 0.7; g.fillStyle = i % 2 ? H.base : shade(H.base, 0.1); ell(g, x + sd * (i % 2) * 1, yy, rr, 3, g.fillStyle); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(x - 2, y - 1, 2, 1);
  }
  function ponytail(g, x, hy, H, s, back) {
    const sw = s * 2;
    g.fillStyle = H.base; g.beginPath(); g.moveTo(x - 3, hy - 9); g.quadraticCurveTo(x - 9 + sw, hy + 4, x - 3 + sw * 1.5, hy + 17); g.quadraticCurveTo(x + 4 + sw, hy + 8, x + 3, hy - 9); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(x - 1, hy - 3, 1.5, 12); g.fillStyle = '#ffffff'; g.fillRect(x - 4, hy - 10, 8, 2.4); g.strokeRect(x - 4, hy - 10, 8, 2.4);
  }

  function spriteSide(g, id, L, s, bob) {
    const H = hairColors(L), hy = -38 - bob, sw = s * 3.4;
    // far arm
    g.fillStyle = shade(L.style === 'sport' ? L.skin : L.body, -0.28); roundRect(g, -2 - sw * 0.9, -33 - bob, 4, 10, 2); g.fill(); g.stroke();
    // legs
    [[-sw, 0.2], [sw, 0]].forEach(([dx, tone], i) => {
      const lift = Math.max(0, i === 0 ? -s : s) * 1.6;
      g.fillStyle = L.style === 'dress' ? '#ffffff' : L.style === 'cardigan' ? '#3a3450' : L.style === 'sport' ? L.skin : L.pants;
      if (tone) g.fillStyle = shade(g.fillStyle, -0.15);
      g.fillRect(-2.5 + dx * 0.9, -18 - bob, 5, 14 - lift); g.strokeRect(-2.5 + dx * 0.9, -18 - bob, 5, 14 - lift);
      g.fillStyle = L.shoe; roundRect(g, -3 + dx * 0.9, -4 - lift, 8, 4, 1.6); g.fill(); g.stroke();
    });
    g.save(); g.translate(0, -4);
    scaleHead(g, bob, () => {
    if (L.hairStyle === 'long') { g.fillStyle = H.lo; roundRect(g, -11, hy - 6, 13, 26, 5); g.fill(); g.stroke(); }
    if (L.hairStyle === 'drills') drill(g, -9, hy + 6, H, -1);
    });
    // skirt
    if (L.style === 'dress') { g.fillStyle = shade(L.body, -0.08); g.beginPath(); g.moveTo(-6, -20 - bob); g.lineTo(6, -20 - bob); g.lineTo(9, -10 - bob); g.lineTo(-9, -10 - bob); g.closePath(); g.fill(); g.stroke(); g.fillStyle = '#fff'; for (let i = -8; i < 9; i += 5) { g.beginPath(); g.arc(i + 2.5, -10 - bob, 2.6, 0, Math.PI); g.fill(); } }
    if (L.style === 'cardigan') { g.fillStyle = '#2c2850'; g.beginPath(); g.moveTo(-6, -20 - bob); g.lineTo(6, -20 - bob); g.lineTo(8, -11 - bob); g.lineTo(-8, -11 - bob); g.closePath(); g.fill(); g.stroke(); }
    if (L.style === 'sport') { g.fillStyle = L.pants; roundRect(g, -6, -19 - bob, 12, 8, 2); g.fill(); g.stroke(); g.fillStyle = '#fff'; g.fillRect(-1, -17 - bob, 2, 4); }
    // torso
    shadedBox(g, -6, -30 - bob, 12, 14, L.body, 4);
    g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(-5, -20 - bob, 10, 3);
    if (L.style === 'jacket') { g.fillStyle = '#d9a441'; roundRect(g, -9, -29 - bob, 5, 12, 2); g.fill(); g.stroke(); g.fillStyle = '#fff'; g.fillRect(2, -30 - bob, 3, 2); }
    if (L.style === 'dress') { g.fillStyle = '#fff'; g.fillRect(-5, -30 - bob, 10, 2.5); g.fillStyle = '#ff4d8a'; g.fillRect(3, -27 - bob, 3, 3); }
    if (L.style === 'cardigan') { g.fillStyle = '#f4f0ff'; g.fillRect(3, -30 - bob, 3, 13); }
    if (L.style === 'sport') { g.fillStyle = L.accent; g.fillRect(-6, -19 - bob, 12, 2); }
    // near arm
    g.fillStyle = L.style === 'sport' ? L.skin : L.style === 'dress' ? '#ffffff' : shade(L.body, -0.1); roundRect(g, -2 + sw * 0.9, -29 - bob, 4, 10, 2); g.fill(); g.stroke();
    ell(g, sw * 0.9, -18 - bob, 2.2, 2.1, L.skin); g.stroke();
    // head (facing right)
    scaleHead(g, bob, () => {
    g.fillStyle = lin(g, 0, hy - 9, 0, hy + 10, [[0, shade(L.skin, 0.04)], [1, shade(L.skin, -0.1)]]);
    ell(g, 0, hy, 9.4, 9.4, g.fillStyle); g.stroke();
    ell(g, 7.8, hy + 2, 1.6, 1.4, L.skin);   // nose bump
    // eye
    ell(g, 4.6, hy + 0.6, 2.1, 3, '#fff'); ell(g, 5, hy + 1, 1.7, 2.6, L.eye); ell(g, 5.3, hy + 1.2, 0.9, 1.5, '#1c1424'); g.fillStyle = '#fff'; g.fillRect(4, hy - 1, 1.2, 1.2);
    g.strokeStyle = '#2a1c2e'; g.beginPath(); g.arc(4.7, hy + 0.5, 2.5, Math.PI * 1.15, Math.PI * 1.95); g.stroke();
    ell(g, 5.6, hy + 4.4, 2, 1.2, 'rgba(255,120,140,.4)');
    g.strokeStyle = '#a8485a'; g.beginPath(); g.moveTo(5.6, hy + 6.3); g.quadraticCurveTo(7, hy + 7, 8, hy + 6); g.stroke(); g.strokeStyle = OUTLINE;
    // hair cap
    g.fillStyle = H.base; g.beginPath(); g.arc(-0.5, hy - 0.5, 10.4, Math.PI * 0.95, Math.PI * 1.98);
    [[10, hy], [8.6, hy - 4], [6, hy - 2], [3.5, hy - 6], [0, hy - 1], [-3, hy + 3], [-6, hy + 8], [-10, hy + 7]].forEach((p) => g.lineTo(p[0], p[1])); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.28)'; g.beginPath(); g.ellipse(-1, hy - 8, 4.5, 1.6, -0.2, 0, 7); g.fill();
    if (L.hairStyle === 'ponytail') ponytail(g, -11, hy + 2, H, s * -1, false);
    if (L.hairStyle === 'bob') { g.fillStyle = H.base; roundRect(g, -10, hy - 2, 8, 11, 3); g.fill(); g.stroke(); }
    if (L.hairStyle === 'bun') { ell(g, -5, hy - 10, 4.5, 4, H.base); g.stroke(); }
    if (L.hairStyle === 'long') { g.fillStyle = H.base; roundRect(g, -10, hy - 1, 9, 12, 3); g.fill(); g.stroke(); }
    if (id === 'mira') { g.fillStyle = '#fff'; g.fillRect(-9, hy - 5, 17, 2); }
    if (id === 'rin') bow(g, -2, hy - 10);
    if (id === 'player') { g.fillStyle = H.base; g.beginPath(); g.moveTo(1, hy - 10); g.quadraticCurveTo(4, hy - 15, 8, hy - 11); g.quadraticCurveTo(4, hy - 11, 4, hy - 9); g.closePath(); g.fill(); g.stroke(); }
    if (L.glasses) { g.strokeStyle = '#2a2644'; g.fillStyle = 'rgba(190,220,255,.3)'; roundRect(g, 1.8, hy - 3.2, 7, 6, 2); g.fill(); g.stroke(); g.beginPath(); g.moveTo(1.8, hy - 1); g.lineTo(-6, hy - 2); g.stroke(); g.strokeStyle = OUTLINE; }
    });   // head group
    g.restore();   // upper-body shift
  }

  // ==================================================================== PORTRAITS (200x260 box) — semi-realistic painted style
  function portraitSrc(id, expr) { return artSlot('portraits', id + '_' + expr) || artSlot('portraits', id); }
  const PL = {
    mira: { skin: '#e6b48c', iris: '#6a4020', lip: '#b85a58', brow: '#4a2210' },
    yuki: { skin: '#f3d9c4', iris: '#3a2f48', lip: '#c4707a', brow: '#14121c' },
    rin:  { skin: '#f1cdb4', iris: '#4f8a98', lip: '#c8606c', brow: '#8a6a24' },
  };
  const EXPR = {
    neutral: { open: 1,    bi: 0,  bo: 0,  mouth: 'neutral', gaze: 0, blush: 0.12, lift: 0 },
    happy:   { open: 0.62, bi: -1, bo: -2, mouth: 'smile',   gaze: 0, blush: 0.28, lift: 1 },
    angry:   { open: 0.7,  bi: 7,  bo: -3, mouth: 'tight',   gaze: 0, blush: 0.14, lift: 0 },
    shy:     { open: 0.85, bi: -2, bo: 0,  mouth: 'small',   gaze: 1, blush: 0.5,  lift: 0.4 },
    sad:     { open: 0.88, bi: -7, bo: 3,  mouth: 'frown',   gaze: 0, blush: 0.1,  lift: 0 },
  };
  function drawPortrait(ctx, id, expr, W, H, dim) {
    W = W || 200; H = H || 260;
    ctx.clearRect(0, 0, W, H);
    const custom = img(portraitSrc(id, expr) || (id === 'kaito' && root.TS_EMBEDDED_ART && root.TS_EMBEDDED_ART.portrait_kaito));
    if (custom) { ctx.drawImage(custom, 0, 0, W, H); if (dim) { ctx.fillStyle='rgba(25,25,46,.38)';ctx.fillRect(0,0,W,H); } return; }
    if (TS.Anime) { TS.Anime.drawPortrait(ctx, id, expr, W, H, dim, look(id)); return; }
    const L = look(id), X = PL[id] || { skin: '#e8c4a4', iris: '#4a3a30', lip: '#b8606a', brow: '#3a2a20' }, E = EXPR[expr] || EXPR.neutral;
    const skin = X.skin, sD = shade(skin, -0.14), sDD = shade(skin, -0.3), sL = shade(skin, 0.12), hair = L.hair;
    const hl = shade(hair, 0.35), hd = shade(hair, -0.3), hdd = shade(hair, -0.6);
    const g = ctx; g.save(); g.scale(W / 200, H / 260); g.lineCap = 'round'; g.lineJoin = 'round';
    const r = rng(hashStr(id) + 7);

    // fine hair strands clipped to a shape; dir = general curve offset
    const strands = (clip, bx0, by0, bx1, by1, n, bend, spread) => {
      g.save(); clip(); g.clip();
      for (let i = 0; i < n; i++) {
        const x = bx0 + r() * (bx1 - bx0), x2 = x + (r() - 0.5) * (spread || 10) + bend, y0 = by0 + r() * 8, y1 = by1 - r() * 10;
        g.strokeStyle = r() < 0.5 ? rgba(hl, 0.1 + r() * 0.22) : rgba(hdd, 0.12 + r() * 0.28); g.lineWidth = 0.5 + r() * 1.1;
        g.beginPath(); g.moveTo(x, y0); g.bezierCurveTo(x + bend * 0.2, y0 + (y1 - y0) * 0.35, x2 - bend * 0.3, y0 + (y1 - y0) * 0.7, x2, y1); g.stroke();
      }
      g.restore();
    };
    const sheen = (clip, x0, y0, x1, y1, a) => { g.save(); clip(); g.clip(); g.fillStyle = lin(g, x0, y0, x1, y1, [[0, 'rgba(255,255,255,0)'], [0.5, 'rgba(255,255,255,' + (a || 0.3) + ')'], [1, 'rgba(255,255,255,0)']]); g.fillRect(0, 0, 200, 260); g.restore(); };
    const hairFill = (clip, y0, y1) => { clip(); g.fillStyle = lin(g, 0, y0, 0, y1, [[0, shade(hair, 0.12)], [0.5, hair], [1, hd]]); g.fill(); };

    // ---------------------------------------------------------- back hair
    let backClip;
    if (id === 'yuki') {
      backClip = () => { g.beginPath(); g.moveTo(100, 24); g.bezierCurveTo(34, 24, 28, 116, 34, 190); g.bezierCurveTo(36, 232, 46, 254, 58, 262); g.lineTo(142, 262); g.bezierCurveTo(154, 254, 164, 232, 166, 190); g.bezierCurveTo(172, 116, 166, 24, 100, 24); g.closePath(); };
      hairFill(backClip, 24, 262); strands(backClip, 30, 30, 170, 262, 170, 0, 4);
    } else if (id === 'rin') {
      backClip = () => { g.beginPath(); g.moveTo(100, 22); g.bezierCurveTo(30, 24, 26, 120, 40, 190); g.bezierCurveTo(50, 205, 60, 190, 64, 160); g.lineTo(136, 160); g.bezierCurveTo(140, 190, 150, 205, 160, 190); g.bezierCurveTo(174, 120, 170, 24, 100, 22); g.closePath(); };
      hairFill(backClip, 22, 200); strands(backClip, 30, 24, 170, 200, 150, 0, 6);
    } else {   // mira: high ponytail
      backClip = () => { g.beginPath(); g.moveTo(100, 30); g.bezierCurveTo(48, 30, 44, 100, 54, 128); g.lineTo(146, 128); g.bezierCurveTo(156, 100, 152, 30, 100, 30); g.closePath(); };
      hairFill(backClip, 30, 128); strands(backClip, 44, 32, 156, 128, 90, 0, 4);
      const tail = () => { g.beginPath(); g.moveTo(132, 52); g.bezierCurveTo(176, 40, 196, 110, 178, 176); g.bezierCurveTo(172, 214, 160, 232, 150, 240); g.bezierCurveTo(158, 198, 154, 150, 138, 112); g.closePath(); };
      hairFill(tail, 40, 240); strands(tail, 140, 44, 190, 238, 70, 4, 5); sheen(tail, 150, 60, 190, 160, 0.22);
    }

    // ---------------------------------------------------------- shoulders / outfit
    const bodyPath = () => { g.beginPath(); g.moveTo(6, 262); g.bezierCurveTo(10, 218, 40, 200, 80, 192); g.lineTo(120, 192); g.bezierCurveTo(160, 200, 190, 218, 194, 262); g.closePath(); };
    g.fillStyle = lin(g, 0, 190, 0, 262, [[0, shade(L.body, 0.1)], [1, shade(L.body, -0.28)]]); bodyPath(); g.fill();
    g.save(); bodyPath(); g.clip();
    g.fillStyle = lin(g, 0, 0, 200, 0, [[0, 'rgba(255,255,255,.12)'], [0.5, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.3)']]); g.fillRect(0, 190, 200, 72);
    g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 2; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(40 + i * 12, 205 + i * 4); g.quadraticCurveTo(52 + i * 12, 232, 44 + i * 10, 262); g.stroke(); }
    g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 1.5; for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(60 + i * 14, 200); g.quadraticCurveTo(70 + i * 14, 226, 64 + i * 14, 262); g.stroke(); }
    if (id === 'mira') {     // technical jacket, white piping, zip
      g.fillStyle = skin; g.beginPath(); g.moveTo(84, 190); g.quadraticCurveTo(100, 226, 116, 190); g.closePath(); g.fill();
      g.fillStyle = 'rgba(0,0,0,.2)'; g.beginPath(); g.moveTo(84, 190); g.quadraticCurveTo(100, 216, 116, 190); g.quadraticCurveTo(100, 206, 84, 190); g.fill();
      g.strokeStyle = '#f4efe8'; g.lineWidth = 4; g.beginPath(); g.moveTo(80, 190); g.quadraticCurveTo(100, 232, 120, 190); g.stroke();
      g.strokeStyle = '#f4efe8'; g.lineWidth = 5; g.beginPath(); g.moveTo(26, 226); g.quadraticCurveTo(18, 244, 14, 262); g.moveTo(174, 226); g.quadraticCurveTo(182, 244, 186, 262); g.stroke();
      g.strokeStyle = 'rgba(40,20,10,.55)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(100, 216); g.lineTo(100, 262); g.stroke(); g.fillStyle = '#c8c8d0'; g.fillRect(98, 214, 4, 7);
    } else if (id === 'yuki') {     // knit cardigan over crisp white blouse
      g.fillStyle = '#f3f1f6'; g.beginPath(); g.moveTo(84, 190); g.lineTo(116, 190); g.lineTo(112, 262); g.lineTo(88, 262); g.closePath(); g.fill();
      g.fillStyle = 'rgba(0,0,0,.08)'; g.beginPath(); g.moveTo(100, 200); g.lineTo(112, 262); g.lineTo(100, 262); g.closePath(); g.fill();
      g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(84, 190); g.lineTo(98, 218); g.lineTo(88, 214); g.lineTo(76, 196); g.closePath(); g.moveTo(116, 190); g.lineTo(102, 218); g.lineTo(112, 214); g.lineTo(124, 196); g.closePath(); g.fill(); g.strokeStyle = 'rgba(0,0,0,.22)'; g.lineWidth = 1; g.stroke();
      g.strokeStyle = shade(L.body, -0.38); g.lineWidth = 3; g.beginPath(); g.moveTo(80, 192); g.quadraticCurveTo(88, 230, 88, 262); g.moveTo(120, 192); g.quadraticCurveTo(112, 230, 112, 262); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.1)'; g.lineWidth = 1; for (let y = 198; y < 262; y += 3) { g.beginPath(); g.moveTo(14, y); g.lineTo(84, y); g.moveTo(116, y); g.lineTo(186, y); g.stroke(); }
      g.fillStyle = '#d8d0ea'; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(100, 228 + i * 14, 2.2, 0, 7); g.fill(); }
    } else if (id === 'rin') {     // silk blouse, ruffle, bow
      g.fillStyle = lin(g, 0, 192, 200, 262, [[0, '#fff4f8'], [1, '#e8c6d4']]); g.beginPath(); g.moveTo(66, 194); g.quadraticCurveTo(100, 238, 134, 194); g.lineTo(150, 262); g.lineTo(50, 262); g.closePath(); g.fill();
      for (let i = 0; i < 7; i++) { const x = 66 + i * 11.3, y = 198 + Math.abs(i - 3) * 6; g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(x, y, 9, 8, 0, 0, 7); g.fill(); g.strokeStyle = 'rgba(150,90,110,.4)'; g.lineWidth = 1; g.stroke(); g.fillStyle = 'rgba(0,0,0,.06)'; g.beginPath(); g.ellipse(x + 2, y + 2, 6, 5, 0, 0, 7); g.fill(); }
      g.fillStyle = L.body; g.beginPath(); g.moveTo(100, 218); g.bezierCurveTo(80, 198, 66, 206, 70, 232); g.bezierCurveTo(82, 232, 92, 226, 100, 218); g.moveTo(100, 218); g.bezierCurveTo(120, 198, 134, 206, 130, 232); g.bezierCurveTo(118, 232, 108, 226, 100, 218); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(94, 214); g.quadraticCurveTo(80, 206, 74, 218); g.moveTo(106, 214); g.quadraticCurveTo(120, 206, 126, 218); g.stroke();
      g.fillStyle = shade(L.body, -0.2); g.beginPath(); g.ellipse(100, 219, 7, 8, 0, 0, 7); g.fill();
    }
    g.restore();
    g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 1.5; bodyPath(); g.stroke();

    // ---------------------------------------------------------- neck & collarbones
    g.fillStyle = lin(g, 70, 0, 130, 0, [[0, skin], [1, sD]]); g.beginPath(); g.moveTo(84, 138); g.bezierCurveTo(86, 170, 82, 186, 70, 196); g.lineTo(130, 196); g.bezierCurveTo(118, 186, 114, 170, 116, 138); g.closePath(); g.fill();
    g.fillStyle = lin(g, 0, 150, 0, 188, [[0, 'rgba(90,40,30,.38)'], [1, 'rgba(90,40,30,0)']]); g.fillRect(80, 150, 40, 40);
    if (id !== 'rin' && id !== 'yuki') { g.strokeStyle = rgba(sDD, 0.5); g.lineWidth = 1.4; g.beginPath(); g.moveTo(76, 198); g.quadraticCurveTo(88, 192, 96, 196); g.moveTo(124, 198); g.quadraticCurveTo(112, 192, 104, 196); g.stroke(); }

    // ---------------------------------------------------------- face
    const facePath = () => { g.beginPath(); g.moveTo(54, 98); g.bezierCurveTo(52, 56, 148, 56, 146, 98); g.bezierCurveTo(146, 128, 138, 152, 124, 166); g.bezierCurveTo(116, 175, 108, 178, 100, 178); g.bezierCurveTo(92, 178, 84, 175, 76, 166); g.bezierCurveTo(62, 152, 54, 128, 54, 98); g.closePath(); };
    // ears
    [[53, 1], [147, -1]].forEach(([x, sd]) => { g.fillStyle = sD; g.beginPath(); g.ellipse(x, 116, 6.5, 13, sd * 0.12, 0, 7); g.fill(); g.fillStyle = rgba(sDD, 0.5); g.beginPath(); g.ellipse(x + sd * 1.5, 117, 2.6, 7, 0, 0, 7); g.fill(); });
    facePath(); g.fillStyle = lin(g, 60, 70, 150, 170, [[0, sL], [0.5, skin], [1, sD]]); g.fill();
    g.save(); facePath(); g.clip();
    g.fillStyle = rad(g, 82, 112, 6, 84, [[0, 'rgba(255,245,232,.34)'], [1, 'rgba(255,245,232,0)']]); g.fillRect(40, 50, 120, 140);   // key light
    g.fillStyle = lin(g, 100, 0, 150, 0, [[0, 'rgba(110,50,40,0)'], [1, 'rgba(110,50,40,.3)']]); g.fillRect(100, 50, 60, 140);    // form shadow (right)
    g.fillStyle = rad(g, 100, 182, 10, 52, [[0, 'rgba(90,40,30,.38)'], [1, 'rgba(90,40,30,0)']]); g.fillRect(40, 130, 120, 60);      // under jaw
    g.fillStyle = lin(g, 0, 56, 0, 92, [[0, 'rgba(50,25,20,.4)'], [1, 'rgba(50,25,20,0)']]); g.fillRect(40, 50, 120, 44);          // hairline shadow
    g.fillStyle = rad(g, 124, 134, 4, 22, [[0, 'rgba(120,50,45,.14)'], [1, 'rgba(120,50,45,0)']]); g.fillRect(100, 110, 50, 50);    // cheek hollow
    const bl = E.blush; [[72, 138, 1], [128, 138, 0.8]].forEach(([x, y, k]) => { g.fillStyle = rad(g, x, y, 0, 19, [[0, 'rgba(226,96,96,' + bl * k + ')'], [1, 'rgba(226,96,96,0)']]); g.fillRect(x - 20, y - 20, 40, 40); });
    g.restore();
    facePath(); g.strokeStyle = rgba(sDD, 0.35); g.lineWidth = 1.2; g.stroke();

    // nose
    g.fillStyle = rgba('#ffffff', 0.2); g.beginPath(); g.ellipse(98, 126, 2.4, 11, 0.02, 0, 7); g.fill();
    g.fillStyle = lin(g, 100, 0, 112, 0, [[0, 'rgba(110,55,40,0)'], [1, 'rgba(110,55,40,.28)']]); g.beginPath(); g.moveTo(102, 108); g.bezierCurveTo(106, 124, 112, 134, 110, 142); g.lineTo(102, 142); g.closePath(); g.fill();
    g.fillStyle = 'rgba(80,35,30,.55)'; g.beginPath(); g.ellipse(94.6, 143.6, 3, 1.7, -0.3, 0, 7); g.ellipse(105.4, 143.6, 3, 1.7, 0.3, 0, 7); g.fill();
    g.strokeStyle = rgba(sDD, 0.5); g.lineWidth = 1.6; g.beginPath(); g.moveTo(91, 141); g.quadraticCurveTo(92, 146, 98, 146); g.moveTo(109, 141); g.quadraticCurveTo(108, 146, 102, 146); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.4)'; g.beginPath(); g.ellipse(99, 139, 2.6, 1.5, 0, 0, 7); g.fill();
    g.fillStyle = 'rgba(90,40,30,.2)'; g.beginPath(); g.ellipse(100, 150, 7, 2.6, 0, 0, 7); g.fill();   // philtrum shadow

    // ---------------------------------------------------------- eyes
    const eyeY = 108, open = E.open;
    const eyePath = (cx, sd) => {
      const o = cx + sd * 11, i = cx - sd * 11, up = 9.5 * open, lo = 4.6 + 1.3 * (1 - E.lift * 0.6);
      g.beginPath(); g.moveTo(o, eyeY + 2.2); g.bezierCurveTo(cx + sd * 6, eyeY - up, cx - sd * 5, eyeY - up - 0.6, i, eyeY + 1.5);
      g.bezierCurveTo(cx - sd * 5, eyeY + lo, cx + sd * 5, eyeY + lo - E.lift * 1.8, o, eyeY + 2.2); g.closePath();
    };
    [[78, -1], [122, 1]].forEach(([cx, sd]) => {
      // socket shading
      g.fillStyle = rad(g, cx, eyeY - 2, 4, 24, [[0, 'rgba(120,60,50,.0)'], [0.55, 'rgba(120,60,50,.16)'], [1, 'rgba(120,60,50,0)']]); g.fillRect(cx - 28, eyeY - 24, 56, 44);
      g.save(); eyePath(cx, sd); g.clip();
      g.fillStyle = lin(g, 0, eyeY - 10, 0, eyeY + 6, [[0, '#cfc6c4'], [0.4, '#f1ecea'], [1, '#e2dad8']]); g.fillRect(cx - 14, eyeY - 12, 28, 20);
      const ix = cx + E.gaze * 3.4 * (id === 'yuki' ? -1 : 1) + (expr === 'shy' ? sd * -0.4 : 0), iy = eyeY - 0.6 + (E.open < 0.8 ? 0.7 : 0);
      g.fillStyle = rad(g, ix, iy + 1, 0.5, 7.4, [[0, shade(X.iris, 0.45)], [0.55, X.iris], [1, shade(X.iris, -0.6)]]); g.beginPath(); g.arc(ix, iy, 6.7, 0, 7); g.fill();
      g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 1; g.stroke();
      g.strokeStyle = rgba(shade(X.iris, 0.5), 0.55); g.lineWidth = 0.6; for (let k = 0; k < 14; k++) { const a = k / 14 * 6.28; g.beginPath(); g.moveTo(ix + Math.cos(a) * 2.6, iy + Math.sin(a) * 2.6); g.lineTo(ix + Math.cos(a) * 5.8, iy + Math.sin(a) * 5.8); g.stroke(); }
      g.fillStyle = '#0a0709'; g.beginPath(); g.arc(ix, iy, 2.7, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.ellipse(ix - 2.4, iy - 2.6, 1.7, 1.3, -0.5, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.arc(ix + 2.6, iy + 2.8, 1.1, 0, 7); g.fill();
      g.fillStyle = lin(g, 0, eyeY - 11, 0, eyeY - 2, [[0, 'rgba(30,15,15,.55)'], [1, 'rgba(30,15,15,0)']]); g.fillRect(cx - 14, eyeY - 12, 28, 10);   // lid shadow on the eyeball
      if (expr === 'sad') { g.fillStyle = 'rgba(180,215,255,.35)'; g.fillRect(cx - 14, eyeY + 3, 28, 4); g.fillStyle = 'rgba(255,255,255,.6)'; g.beginPath(); g.ellipse(cx, eyeY + 4.2, 8, 1.1, 0, 0, 7); g.fill(); }
      g.restore();
      // upper lid line (thicker toward the outer corner) + lashes
      const o = cx + sd * 11, i = cx - sd * 11, up = 9.5 * open;
      g.strokeStyle = '#1a1214'; g.lineCap = 'round'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(o + sd * 1.2, eyeY + 1.6); g.bezierCurveTo(cx + sd * 6, eyeY - up - 0.4, cx - sd * 5, eyeY - up - 1, i, eyeY + 1.5); g.stroke();
      g.lineWidth = 1.1; for (let k = 0; k < 6; k++) { const t = 0.12 + k * 0.1, lx = o - sd * (22 * t), ly = eyeY - up * Math.sin(Math.PI * t) * 0.92 + 2 * (1 - t); g.beginPath(); g.moveTo(lx, ly); g.lineTo(lx + sd * 3.2, ly - 3); g.stroke(); }
      g.strokeStyle = rgba(sDD, 0.55); g.lineWidth = 1.2; g.beginPath(); g.moveTo(o - sd * 1, eyeY - 2.5 - up * 0.45); g.bezierCurveTo(cx + sd * 5, eyeY - up - 4.4, cx - sd * 5, eyeY - up - 4.6, i, eyeY - 3.4); g.stroke();   // eyelid crease
      g.strokeStyle = 'rgba(70,30,30,.3)'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(o, eyeY + 2.6); g.bezierCurveTo(cx + sd * 5, eyeY + 6.6, cx - sd * 5, eyeY + 6.6, i, eyeY + 2); g.stroke();   // lower lid
      g.strokeStyle = 'rgba(230,200,190,.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(cx - 8, eyeY + 9); g.quadraticCurveTo(cx, eyeY + 12, cx + 8, eyeY + 9); g.stroke();   // lower highlight
      g.fillStyle = 'rgba(200,100,100,.4)'; g.beginPath(); g.ellipse(i + sd * 0.5, eyeY + 2, 1.7, 2.2, 0, 0, 7); g.fill();   // tear duct
    });

    // ---------------------------------------------------------- brows (built from hair strokes)
    const browHair = X.brow;
    const brow = (cx, sd) => {
      const ix = cx - sd * 14, iy = eyeY - 19 + E.bi * 0.9, ox = cx + sd * 15, oy = eyeY - 22 + E.bo, my = eyeY - 28 + (E.bi + E.bo) / 2 + (expr === 'angry' ? 2.5 : 0);
      const pt = (t) => { const u = 1 - t; return [u * u * ix + 2 * u * t * ((ix + ox) / 2) + t * t * ox, u * u * iy + 2 * u * t * my + t * t * oy]; };
      const top = [], bot = [];
      for (let k = 0; k <= 12; k++) { const t = k / 12, p0 = pt(t), p1 = pt(Math.min(1, t + 0.02)), p2 = pt(Math.max(0, t - 0.02)); const dx = p1[0] - p2[0], dy = p1[1] - p2[1], d = Math.hypot(dx, dy) || 1, th = (1.2 + 3.4 * Math.sin(Math.PI * Math.pow(t, 0.8)) * (t < 0.35 ? 1 : 0.85)) * 0.5, nx = -dy / d, ny = dx / d; top.push([p0[0] + nx * th, p0[1] + ny * th]); bot.push([p0[0] - nx * th, p0[1] - ny * th]); }
      g.fillStyle = rgba(browHair, 0.82); g.beginPath(); top.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); for (let i = bot.length - 1; i >= 0; i--) g.lineTo(bot[i][0], bot[i][1]); g.closePath(); g.fill();
      for (let k = 0; k < 26; k++) { const t = r(), p0 = pt(t), p1 = pt(Math.min(1, t + 0.05)), dx = p1[0] - p0[0], dy = p1[1] - p0[1], d = Math.hypot(dx, dy) || 1; g.strokeStyle = rgba(r() < 0.5 ? shade(browHair, 0.25) : shade(browHair, -0.3), 0.5); g.lineWidth = 0.7; g.beginPath(); g.moveTo(p0[0] - dy / d * (r() - 0.5) * 3, p0[1] + dx / d * (r() - 0.5) * 3); g.lineTo(p0[0] + dx / d * 4.5, p0[1] + dy / d * 4.5 - 0.6); g.stroke(); }
    };
    brow(78, -1); brow(122, 1);

    // ---------------------------------------------------------- mouth
    const my = 158, lipC = X.lip, lipD = shade(lipC, -0.35), lipL = shade(lipC, 0.3);
    const m = E.mouth;
    if (m === 'smile') {
      g.fillStyle = '#5a1e24'; g.beginPath(); g.moveTo(84, my - 3); g.bezierCurveTo(92, my + 1, 108, my + 1, 116, my - 3); g.bezierCurveTo(112, my + 13, 88, my + 13, 84, my - 3); g.closePath(); g.fill();
      g.save(); g.beginPath(); g.moveTo(84, my - 3); g.bezierCurveTo(92, my + 1, 108, my + 1, 116, my - 3); g.bezierCurveTo(112, my + 13, 88, my + 13, 84, my - 3); g.clip();
      g.fillStyle = lin(g, 0, my - 2, 0, my + 5, [[0, '#fbf6f0'], [1, '#dcd2cc']]); g.fillRect(80, my - 4, 40, 8); g.strokeStyle = 'rgba(120,100,100,.5)'; g.lineWidth = 0.8; for (let x = 88; x < 114; x += 4.2) { g.beginPath(); g.moveTo(x, my - 3); g.lineTo(x, my + 4); g.stroke(); }
      g.fillStyle = 'rgba(200,90,100,.8)'; g.beginPath(); g.ellipse(100, my + 11, 10, 5, 0, 0, 7); g.fill(); g.restore();
      g.strokeStyle = lipD; g.lineWidth = 1.6; g.beginPath(); g.moveTo(83, my - 4); g.bezierCurveTo(92, my + 1, 108, my + 1, 117, my - 4); g.stroke();
      g.fillStyle = lipC; g.beginPath(); g.moveTo(84, my - 3); g.bezierCurveTo(92, my - 8, 108, my - 8, 116, my - 3); g.bezierCurveTo(108, my - 4, 92, my - 4, 84, my - 3); g.fill();
      g.fillStyle = lin(g, 0, my + 6, 0, my + 14, [[0, lipC], [1, lipD]]); g.beginPath(); g.moveTo(88, my + 7); g.bezierCurveTo(94, my + 15, 106, my + 15, 112, my + 7); g.bezierCurveTo(106, my + 11, 94, my + 11, 88, my + 7); g.fill();
      g.strokeStyle = rgba(sDD, 0.35); g.lineWidth = 1.2; g.beginPath(); g.moveTo(80, my - 6); g.quadraticCurveTo(78, my, 82, my + 5); g.moveTo(120, my - 6); g.quadraticCurveTo(122, my, 118, my + 5); g.stroke();
    } else {
      const cu = m === 'frown' ? 3.5 : m === 'tight' ? 1.5 : m === 'small' ? -2 : -1, wd = m === 'small' ? 11 : 14, tilt = m === 'shy' ? 1 : 0;
      g.fillStyle = lin(g, 0, my - 7, 0, my, [[0, shade(lipC, 0.05)], [1, lipD]]);
      g.beginPath(); g.moveTo(100 - wd, my + cu * 0.4); g.bezierCurveTo(100 - wd * 0.5, my - 7 + cu * 0.3, 98, my - 7, 100, my - 5); g.bezierCurveTo(102, my - 7, 100 + wd * 0.5, my - 7 + cu * 0.3, 100 + wd, my + cu * 0.4); g.bezierCurveTo(100 + wd * 0.5, my + 1 - cu * 0.2, 100 - wd * 0.5, my + 1 - cu * 0.2, 100 - wd, my + cu * 0.4); g.closePath(); g.fill();
      g.fillStyle = lin(g, 0, my, 0, my + 9, [[0, lipC], [1, shade(lipC, -0.15)]]);
      g.beginPath(); g.moveTo(100 - wd + 1, my + cu * 0.4); g.bezierCurveTo(100 - wd * 0.5, my + 8 - cu * 0.4 + (m === 'frown' ? -1 : 0), 100 + wd * 0.5, my + 8 - cu * 0.4 + (m === 'frown' ? -1 : 0), 100 + wd - 1, my + cu * 0.4); g.bezierCurveTo(100 + wd * 0.5, my + 1 - cu * 0.2, 100 - wd * 0.5, my + 1 - cu * 0.2, 100 - wd + 1, my + cu * 0.4); g.fill();
      g.strokeStyle = lipD; g.lineWidth = 1.5; g.beginPath(); g.moveTo(100 - wd, my + cu * 0.4); g.bezierCurveTo(100 - wd * 0.5, my + 1.5 - cu * 0.25, 100 + wd * 0.5, my + 1.5 - cu * 0.25, 100 + wd, my + cu * 0.4); g.stroke();
      g.fillStyle = 'rgba(255,255,255,.4)'; g.beginPath(); g.ellipse(100, my + 5, 5.4, 1.2, 0, 0, 7); g.fill();
      if (m === 'frown') { g.fillStyle = 'rgba(100,50,50,.18)'; g.beginPath(); g.ellipse(100, my + 14, 6, 2.4, 0, 0, 7); g.fill(); }
    }
    g.fillStyle = 'rgba(90,40,30,.16)'; g.beginPath(); g.ellipse(100, my + 14, 10, 3, 0, 0, 7); g.fill();   // chin shadow
    if (expr === 'sad') { g.fillStyle = 'rgba(190,225,255,.7)'; g.beginPath(); g.moveTo(72, 118); g.bezierCurveTo(68, 128, 68, 136, 72, 140); g.bezierCurveTo(76, 136, 76, 128, 72, 118); g.fill(); g.fillStyle = 'rgba(255,255,255,.8)'; g.fillRect(71, 122, 1.4, 7); }

    // ---------------------------------------------------------- front hair
    let frontClip;
    if (id === 'yuki') {
      frontClip = () => { g.beginPath(); g.moveTo(96, 36); g.bezierCurveTo(40, 40, 42, 110, 44, 156); g.bezierCurveTo(50, 168, 58, 164, 58, 150); g.bezierCurveTo(56, 112, 66, 84, 86, 72); g.bezierCurveTo(96, 74, 110, 80, 124, 70); g.bezierCurveTo(144, 84, 146, 112, 142, 150); g.bezierCurveTo(144, 164, 152, 168, 158, 156); g.bezierCurveTo(160, 108, 158, 40, 96, 36); g.closePath(); };
      hairFill(frontClip, 36, 170); strands(frontClip, 44, 38, 158, 170, 150, 0, 6); sheen(frontClip, 40, 40, 110, 110, 0.34);
    } else if (id === 'rin') {
      frontClip = () => { g.beginPath(); g.moveTo(100, 32); g.bezierCurveTo(44, 34, 40, 100, 50, 138); g.bezierCurveTo(54, 118, 60, 100, 72, 86); g.bezierCurveTo(84, 82, 94, 70, 100, 62); g.bezierCurveTo(110, 76, 124, 84, 136, 88); g.bezierCurveTo(148, 100, 150, 118, 152, 138); g.bezierCurveTo(160, 100, 156, 34, 100, 32); g.closePath(); };
      hairFill(frontClip, 32, 140); strands(frontClip, 44, 34, 156, 140, 120, 0, 8); sheen(frontClip, 40, 40, 120, 110, 0.36);
      // ringlets in front of the shoulders
      [[44, -1], [156, 1]].forEach(([x, sd]) => { for (let k = 0; k < 5; k++) { const y = 138 + k * 24, rr = 16 - k * 1.8; g.fillStyle = lin(g, x - rr, y, x + rr, y, [[0, k % 2 ? hair : hl], [1, hd]]); g.beginPath(); g.ellipse(x + sd * k * 1.2, y, rr, 13, sd * 0.2, 0, 7); g.fill(); g.strokeStyle = rgba(hdd, 0.55); g.lineWidth = 1.2; g.stroke(); g.fillStyle = 'rgba(255,255,255,.25)'; g.beginPath(); g.ellipse(x - 5, y - 6, 5, 2.4, 0.4, 0, 7); g.fill(); } });
    } else {
      frontClip = () => { g.beginPath(); g.moveTo(100, 34); g.bezierCurveTo(50, 34, 48, 90, 56, 120); g.bezierCurveTo(58, 100, 66, 82, 82, 70); g.bezierCurveTo(94, 64, 108, 62, 124, 68); g.bezierCurveTo(138, 76, 144, 96, 144, 120); g.bezierCurveTo(152, 90, 152, 34, 100, 34); g.closePath(); };
      hairFill(frontClip, 34, 120); strands(frontClip, 48, 36, 152, 120, 110, 0, 6); sheen(frontClip, 50, 36, 120, 100, 0.34);
      // loose strands at the temples
      g.strokeStyle = rgba(hair, 0.9); g.lineWidth = 2; g.beginPath(); g.moveTo(58, 104); g.quadraticCurveTo(54, 128, 62, 150); g.moveTo(142, 104); g.quadraticCurveTo(148, 126, 140, 148); g.stroke();
    }
    g.strokeStyle = rgba(hdd, 0.6); g.lineWidth = 1.2; frontClip(); g.stroke();

    // ---------------------------------------------------------- accessories
    if (id === 'mira') {
      g.fillStyle = '#f2ede6'; g.beginPath(); g.moveTo(52, 82); g.bezierCurveTo(70, 56, 130, 56, 148, 82); g.lineTo(148, 90); g.bezierCurveTo(130, 66, 70, 66, 52, 90); g.closePath(); g.fill();
      g.fillStyle = 'rgba(0,0,0,.14)'; g.beginPath(); g.moveTo(52, 90); g.bezierCurveTo(70, 66, 130, 66, 148, 90); g.lineTo(148, 94); g.bezierCurveTo(130, 70, 70, 70, 52, 94); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(0,0,0,.2)'; g.lineWidth = 1; g.stroke();
      g.fillStyle = '#e8e2da'; roundRect(g, 128, 50, 20, 11, 4); g.fill(); g.strokeStyle = 'rgba(0,0,0,.25)'; g.stroke();
    }
    if (id === 'rin') {
      g.fillStyle = L.body; g.beginPath(); g.moveTo(100, 40); g.bezierCurveTo(78, 14, 56, 22, 60, 48); g.bezierCurveTo(74, 56, 92, 48, 100, 40); g.moveTo(100, 40); g.bezierCurveTo(122, 14, 144, 22, 140, 48); g.bezierCurveTo(126, 56, 108, 48, 100, 40); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(88, 34); g.quadraticCurveTo(74, 26, 66, 38); g.moveTo(112, 34); g.quadraticCurveTo(126, 26, 134, 38); g.stroke();
      g.strokeStyle = 'rgba(60,10,30,.5)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(100, 40); g.bezierCurveTo(78, 14, 56, 22, 60, 48); g.moveTo(100, 40); g.bezierCurveTo(122, 14, 144, 22, 140, 48); g.stroke();
      g.fillStyle = shade(L.body, -0.2); g.beginPath(); g.ellipse(100, 41, 7, 8, 0, 0, 7); g.fill();
      g.fillStyle = '#e8c860'; [[54, 138], [146, 138]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 2.6, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.8)'; g.fillRect(x - 1, y - 1, 1, 1); g.fillStyle = '#e8c860'; });
    }
    if (id === 'yuki') {
      g.fillStyle = '#d8d0ea'; roundRect(g, 124, 58, 22, 7, 3); g.fill(); g.strokeStyle = 'rgba(60,40,100,.6)'; g.lineWidth = 1; g.stroke();
      const lens = (cx) => { roundRect(g, cx - 21, 94, 42, 32, 11); };
      g.fillStyle = 'rgba(190,215,240,.14)'; lens(78); g.fill(); lens(122); g.fill();
      g.fillStyle = 'rgba(255,255,255,.22)'; g.beginPath(); g.moveTo(62, 97); g.lineTo(76, 97); g.lineTo(62, 118); g.closePath(); g.fill(); g.beginPath(); g.moveTo(108, 97); g.lineTo(122, 97); g.lineTo(108, 118); g.closePath(); g.fill();
      g.strokeStyle = '#26223a'; g.lineWidth = 2.6; lens(78); g.stroke(); lens(122); g.stroke();
      g.lineWidth = 2; g.beginPath(); g.moveTo(99, 104); g.quadraticCurveTo(100, 100, 101, 104); g.moveTo(57, 104); g.lineTo(48, 102); g.moveTo(143, 104); g.lineTo(152, 102); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; lens(78); g.stroke();
      g.fillStyle = 'rgba(40,20,20,.12)'; g.beginPath(); g.ellipse(80, 129, 18, 3, 0, 0, 7); g.ellipse(124, 129, 18, 3, 0, 0, 7); g.fill();   // lens shadow on skin
    }
    g.restore();
    if (dim) { g.save(); g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(20,20,40,.45)'; g.fillRect(0, 0, W, H); g.restore(); }
  }

  // ==================================================================== BACKGROUNDS (layered CSS scenes)
  const NIGHT = { rooftop_night: 1, fireworks_night: 1, festival_night: 1, arcade_inside: 1 };
  function stars(seed, n) {
    const r = rng(seed), out = [];
    for (let i = 0; i < n; i++) out.push('radial-gradient(' + (r() < 0.2 ? 2 : 1.2) + 'px ' + (r() < 0.2 ? 2 : 1.2) + 'px at ' + ((r() * 100) | 0) + '% ' + ((r() * 62) | 0) + '%, rgba(255,255,255,' + (0.5 + r() * 0.5).toFixed(2) + '), transparent 60%)');
    return out;
  }
  function bgStyle(key) {
    const embedded = root.TS_EMBEDDED_ART && root.TS_EMBEDDED_ART[key];
    if (embedded) return 'linear-gradient(0deg, rgba(17,18,35,.18), transparent 50%), url("' + embedded + '") center / cover no-repeat';
    const b = TS.Data.art && TS.Data.art.backgrounds && TS.Data.art.backgrounds[key];
    if (!b) return '';
    if (b.image) return 'url("' + b.image + '") center/cover, linear-gradient(' + b.colors[0] + ',' + b.colors[1] + ')';
    const c0 = b.colors[0], c1 = b.colors[1], L = [];
    L.push('radial-gradient(ellipse at 50% 120%, rgba(0,0,0,.55), transparent 62%)');            // bottom vignette
    L.push('radial-gradient(ellipse at 50% 0%, rgba(255,255,255,.14), transparent 55%)');         // top glow
    if (NIGHT[key]) {
      L.push.apply(L, stars(hashStr(key), 26));
      if (key !== 'arcade_inside') L.push('radial-gradient(circle at 78% 20%, rgba(255,250,220,.95) 0 14px, rgba(255,250,220,.25) 15px 34px, transparent 36px)');
      if (key === 'arcade_inside') L.push('repeating-linear-gradient(90deg, rgba(255,80,208,.0) 0 38px, rgba(255,80,208,.16) 38px 40px)', 'repeating-linear-gradient(0deg, rgba(91,227,255,.0) 0 38px, rgba(91,227,255,.14) 38px 40px)');
      if (key === 'festival_night') L.push('radial-gradient(circle at 20% 30%, rgba(255,190,90,.5) 0 4px, transparent 22px)', 'radial-gradient(circle at 50% 24%, rgba(255,120,120,.5) 0 4px, transparent 22px)', 'radial-gradient(circle at 80% 32%, rgba(255,220,120,.5) 0 4px, transparent 22px)');
      if (key === 'fireworks_night') L.push('radial-gradient(circle at 30% 30%, rgba(255,120,200,.35), transparent 14%)', 'radial-gradient(circle at 68% 24%, rgba(120,200,255,.35), transparent 16%)');
      if (key === 'rooftop_night') L.push('linear-gradient(0deg, #0a0c20 0 16%, transparent 16%)', 'repeating-linear-gradient(90deg, transparent 0 46px, rgba(255,220,120,.5) 46px 49px, transparent 49px 90px)');
    } else if (key === 'beach_day' || key === 'beach_sunset') {
      const sky = key === 'beach_day';
      L.push('radial-gradient(circle at ' + (sky ? '76%' : '50%') + ' ' + (sky ? '18%' : '46%') + ', rgba(255,255,230,.95) 0 20px, rgba(255,240,180,.35) 21px 48px, transparent 52px)');
      L.push('linear-gradient(0deg, ' + (sky ? '#f4e2a8' : '#c88a6a') + ' 0 24%, transparent 24%)');
      L.push('repeating-linear-gradient(0deg, transparent 0 4px, rgba(255,255,255,.18) 4px 5px)');
      L.push('linear-gradient(0deg, transparent 0 24%, ' + (sky ? '#4aa8e8' : '#4a3a70') + ' 24% 50%, transparent 50%)');
    } else if (key === 'track_morning' || key === 'street_evening' || key === 'street_rain') {
      L.push('radial-gradient(circle at 70% 52%, rgba(255,236,170,.8) 0 26px, transparent 60px)');
      L.push('linear-gradient(0deg, ' + (key === 'track_morning' ? '#c8583a' : '#3a3550') + ' 0 20%, transparent 20%)');
      L.push('linear-gradient(0deg, transparent 0 20%, rgba(40,30,60,.35) 20% 42%, transparent 42%)');
      if (key === 'street_rain') L.push('repeating-linear-gradient(105deg, rgba(255,255,255,.12) 0 1px, transparent 1px 14px)');
    } else if (key === 'hotel_garden') {
      L.push('radial-gradient(ellipse at 20% 80%, rgba(30,100,50,.7), transparent 40%)', 'radial-gradient(ellipse at 80% 78%, rgba(30,100,50,.7), transparent 42%)', 'radial-gradient(circle at 74% 22%, rgba(255,255,220,.7), transparent 18%)');
    } else {   // interiors: wall + wood floor + window light
      L.push('repeating-linear-gradient(90deg, rgba(0,0,0,.12) 0 2px, transparent 2px 64px)');
      L.push('linear-gradient(0deg, rgba(60,36,20,.55) 0 26%, transparent 26%)');
      L.push('repeating-linear-gradient(0deg, transparent 0 14px, rgba(255,255,255,.05) 14px 15px)');
      L.push('linear-gradient(110deg, transparent 0 58%, rgba(255,246,210,.28) 58% 74%, transparent 74%)');
    }
    return L.join(',') + ',linear-gradient(180deg,' + c0 + ',' + c1 + ')';
  }

  TS.Art = { TILE, hash, shade, tileCanvas, rng, hashStr, ell, rad, lin, rgba, mix, mkCanvas, drawTile, mapLayer, drawWater, drawSprite, drawPortrait, bgStyle, roundRect, look, clearMapCache: () => { for (const k in mapCache) delete mapCache[k]; for (const k in tileCache) delete tileCache[k]; } };
})(typeof window !== 'undefined' ? window : globalThis);
