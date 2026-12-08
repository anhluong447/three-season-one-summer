/* ============================================================================
 * Living.js  —  the "living world" layer: villagers who wander and chatter,
 * and small critters (cats, pigeons, gulls, crabs) that flee from the player.
 * Data: data/ambient.json  { barks:{any|weather|slot:[...]}, critters:{map:[{kind,x,y}]} }
 * Runtime only (nothing here is saved). DOM-free except the tiny sprite canvases.
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;
  const SLOT = ['morning', 'afternoon', 'evening', 'night'];
  const DIRS = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];
  const WALK = 1.5;          // villager speed, tiles/s
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  const L = {
    critters: [],

    /** Called by World.reloadEntities after ambient NPCs are (re)built. */
    reset(world) {
      for (const a of world.ambient) {
        a.hx = a.x; a.hy = a.y; a.rx = a.x; a.ry = a.y; a.wt = 1 + rnd() * 4; a.bt = 4 + rnd() * 8; a.bubble = null; a.mv = false; a.stepT = 0;
        a.radius = a.npc.wander === undefined ? 2 : a.npc.wander;
      }
      for (const h of world.heroines) { h.rx = h.x; h.ry = h.y; }
      this.critters = [];
      const list = ((TS.Data.ambient || {}).critters || {})[world.mapId] || [];
      const m = world.map;
      list.forEach((c, i) => {
        if (m.solid[c.y] && m.solid[c.y][c.x]) return;
        this.critters.push({ kind: c.kind, x: c.x + 0.5, y: c.y + 0.5, hx: c.x + 0.5, hy: c.y + 0.5, dir: 'down', t: rnd() * 3, mode: 'idle', tx: 0, ty: 0, fl: 0, anim: rnd() * 5, id: i });
      });
      world.critters = this.critters;
    },

    _free(world, x, y) {
      const m = world.map;
      if (x < 0 || y < 0 || x >= m.w || y >= m.h || m.solid[y][x]) return false;
      if (world.hotspotAt(x, y) && (world.hotspotAt(x, y).hs.entries || []).length) return false;   // keep doors/counters clear
      if (world.transitionAt(x, y)) return false;
      return true;
    },

    update(world, dt) {
      if (!world.map) return;
      const p = world.p;
      const px = TS.FP && TS.FP.active() ? TS.FP.x : p.x + 0.5, py = TS.FP && TS.FP.active() ? TS.FP.z : p.y + 0.5;
      const ptx = Math.floor(px), pty = Math.floor(py);
      const taken = (x, y, self) => (p.x === x && p.y === y) || (p.moving && p.fx === x && p.fy === y) || (ptx === x && pty === y) ||
        world.heroines.some((h) => h.x === x && h.y === y) || world.ambient.some((o) => o !== self && o.x === x && o.y === y);
      const lines = world.frozen;
      for (const a of world.ambient) {
        const arx = a.rx == null || isNaN(a.rx) ? a.x : a.rx;
        const ary = a.ry == null || isNaN(a.ry) ? a.y : a.ry;
        const dist = Math.hypot(arx + 0.5 - px, ary + 0.5 - py);
        // glide toward the reserved tile
        if (a.mv) {
          const dx = a.x - arx, dy = a.y - ary, d = Math.hypot(dx, dy), st = WALK * dt;
          a.stepT += dt;
          if (d <= st) { a.rx = a.x; a.ry = a.y; a.mv = false; a.wt = 1.5 + rnd() * 5; a.stepT = 0; } else { a.rx = arx + dx / d * st; a.ry = ary + dy / d * st; }
        } else if (!lines) {
          if (dist < 2.6) { const dx = px - (arx + 0.5), dy = py - (ary + 0.5); a.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'); a.wt = Math.max(a.wt, 1); }
          else {
            a.wt -= dt;
            if (a.wt <= 0 && a.radius > 0) {
              const opts = DIRS.slice().sort(() => rnd() - 0.5);
              for (const [d, dx, dy] of opts) {
                const nx = a.x + dx, ny = a.y + dy;
                if (Math.abs(nx - a.hx) > a.radius || Math.abs(ny - a.hy) > a.radius) continue;
                if (!this._free(world, nx, ny) || taken(nx, ny, a)) continue;
                a.dir = d; a.x = nx; a.y = ny; a.mv = true; break;
              }
              if (!a.mv) a.wt = 1 + rnd() * 2;
            }
          }
        }
        // chatter bubbles
        if (a.bubble) { a.bubble.t -= dt; if (a.bubble.t <= 0) a.bubble = null; }
        else if (!lines) {
          a.bt -= dt;
          if (a.bt <= 0) { a.bt = 7 + rnd() * 10; if (dist < 6.5) a.bubble = { text: this.bark(a), t: 3.6 }; }
        }
      }
      // critters
      for (const c of this.critters) this._critter(world, c, dt, px, py);
    },

    bark(a) {
      const own = a.npc.barks;
      const B = (TS.Data.ambient || {}).barks || {};
      const pool = [];
      const w = TS.GameState.weather(), s = SLOT[TS.GameState.slot];
      const add = (key, arr) => (arr || []).forEach((t, i) => pool.push(TS.Strings.get('ambient.barks.' + key + '.' + i, t)));
      if (own && own.length) own.forEach((t, i) => { pool.push(TS.Strings.get(a.npc._k + '.bark.' + i, t)); pool.push(TS.Strings.get(a.npc._k + '.bark.' + i, t)); });
      add(w, B[w]); add(s, B[s]); add('any', B.any);
      return pool.length ? pool[Math.floor(rnd() * pool.length)] : '...';
    },

    _critter(world, c, dt, px, py) {
      const fly = c.kind === 'pigeon' || c.kind === 'gull';
      c.anim += dt;
      const dist = Math.hypot(c.x - px, c.y - py), m = world.map;
      const ok = (x, y) => { const tx = Math.floor(x), ty = Math.floor(y); return tx >= 0 && ty >= 0 && tx < m.w && ty < m.h && !m.solid[ty][tx]; };
      if (c.mode !== 'flee' && dist < (fly ? 2.2 : 1.8)) {
        c.mode = 'flee'; c.t = fly ? 1.6 : 1.2;
        const dx = c.x - px, dy = c.y - py, d = Math.max(0.1, Math.hypot(dx, dy));
        c.tx = dx / d; c.ty = dy / d; c.fl = fly ? 1 : 0;
      }
      if (c.mode === 'flee') {
        c.t -= dt;
        const sp = c.kind === 'cat' ? 4.2 : c.kind === 'crab' ? 3.4 : 5.5;
        const nx = c.x + c.tx * sp * dt, ny = c.y + c.ty * sp * dt;
        if (fly || ok(nx, ny)) { c.x = nx; c.y = ny; } else { c.t = 0; }
        c.dir = Math.abs(c.tx) > Math.abs(c.ty) ? (c.tx > 0 ? 'right' : 'left') : (c.ty > 0 ? 'down' : 'up');
        if (fly) c.air = Math.min(1, (c.air || 0) + dt * 3);
        if (c.t <= 0) { c.mode = 'idle'; c.t = 2 + rnd() * 3; if (fly) { c.air = 0; c.x = Math.max(0.5, Math.min(m.w - 0.5, c.x)); c.y = Math.max(0.5, Math.min(m.h - 0.5, c.y)); if (!ok(c.x, c.y)) { c.x = c.hx; c.y = c.hy; } } }
      } else {
        c.air = 0;
        c.t -= dt;
        if (c.t <= 0) {
          if (c.mode === 'idle') {
            if (rnd() < 0.55) { const a = rnd() * 6.283; c.tx = Math.cos(a); c.ty = Math.sin(a); c.mode = 'amble'; c.t = 0.4 + rnd() * 0.9; c.dir = Math.abs(c.tx) > Math.abs(c.ty) ? (c.tx > 0 ? 'right' : 'left') : (c.ty > 0 ? 'down' : 'up'); }
            else c.t = 1.5 + rnd() * 3;
          } else { c.mode = 'idle'; c.t = 1.5 + rnd() * 4; }
        }
        if (c.mode === 'amble') {
          const sp = c.kind === 'cat' ? 0.9 : c.kind === 'crab' ? 1.1 : 0.6, nx = c.x + c.tx * sp * dt, ny = c.y + c.ty * sp * dt;
          if (ok(nx, ny) && Math.hypot(nx - c.hx, ny - c.hy) < 4) { c.x = nx; c.y = ny; } else c.mode = 'idle';
        }
      }
    },

    // ------------------------------------------------------------------ critter sprites (48 x 40, feet at bottom centre)
    _sc: {},
    sprite(c) {
      const moving = c.mode !== 'idle', air = c.air > 0.1;
      const fr = air ? 1 + (Math.floor(c.anim * 12) & 1) : moving ? (Math.floor(c.anim * 8) & 1) : (c.kind === 'cat' && Math.floor(c.anim * 0.8) % 4 === 3 ? 2 : 0);
      const flip = c.dir === 'left' ? 1 : 0;
      const key = c.kind + '|' + fr + '|' + flip + '|' + (air ? 1 : 0);
      if (this._sc[key]) return this._sc[key];
      const cv = document.createElement('canvas'); cv.width = 48; cv.height = 40;
      const g = cv.getContext('2d'); g.translate(24, 36);
      if (flip) g.scale(-1, 1);
      const o = '#2a2230';
      const blob = (x, y, rx, ry, col) => { g.fillStyle = col; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); g.strokeStyle = o; g.lineWidth = 1.2; g.stroke(); };
      if (c.kind === 'cat') {
        const col = (c.id & 1) ? '#e8a35a' : '#4b4458', lt = (c.id & 1) ? '#f6cf98' : '#7a7390';
        if (fr === 2) {           // sleeping loaf
          blob(0, -6, 13, 7, col); blob(9, -8, 6, 5, col); blob(-12, -4, 5, 2.5, col);
        } else if (moving) {       // walking
          const s = fr ? 2 : -2;
          g.strokeStyle = o; g.lineWidth = 2.4; g.lineCap = 'round'; [[-8, s], [-4, -s], [5, s], [9, -s]].forEach(([x, d]) => { g.beginPath(); g.moveTo(x, -8); g.lineTo(x + d, -1); g.stroke(); });
          blob(0, -11, 12, 5.5, col); blob(12, -15, 5.5, 5, col);
          g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); g.moveTo(-11, -12); g.quadraticCurveTo(-18, -22, -13, -26); g.stroke();
          g.fillStyle = col; g.beginPath(); g.moveTo(9, -19); g.lineTo(11, -24); g.lineTo(13, -19); g.fill(); g.beginPath(); g.moveTo(14, -19); g.lineTo(16, -24); g.lineTo(17, -18); g.fill();
        } else {                  // sitting
          blob(-1, -9, 8, 9, col); blob(3, -21, 6, 5.5, col);
          g.fillStyle = col; g.beginPath(); g.moveTo(-1, -24); g.lineTo(0, -30); g.lineTo(3, -25); g.fill(); g.beginPath(); g.moveTo(5, -25); g.lineTo(8, -30); g.lineTo(9, -23); g.fill();
          blob(-1, -6, 3, 4, lt);
          g.strokeStyle = col; g.lineWidth = 3; g.lineCap = 'round'; g.beginPath(); g.moveTo(-8, -3); g.quadraticCurveTo(-15, -2, -14, -9 + (Math.sin(c.anim * 2) * 3)); g.stroke();
          g.fillStyle = '#2a2230'; g.fillRect(4, -22, 1.6, 2.4); g.fillRect(8, -22, 1.6, 2.4);
        }
        if (fr !== 2) { g.fillStyle = '#2a2230'; if (moving) { g.fillRect(14, -17, 1.5, 2.2); } }
      } else if (c.kind === 'pigeon' || c.kind === 'gull') {
        const gull = c.kind === 'gull', body = gull ? '#f4f4f6' : '#8f93a8', wing = gull ? '#9aa4b4' : '#6a6f86', neck = gull ? '#ffffff' : '#5c8f94';
        if (air) {
          const up = fr === 1;
          g.translate(0, -16);
          blob(0, 0, 9, 4.5, body); blob(9, -1, 4, 3.5, neck);
          g.fillStyle = gull ? '#f0a020' : '#e8a8a0'; g.beginPath(); g.moveTo(12, -1); g.lineTo(17, 0); g.lineTo(12, 1); g.fill();
          g.fillStyle = wing; g.strokeStyle = o; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-2, 0); g.lineTo(up ? -8 : -10, up ? -16 : 8); g.lineTo(up ? 6 : 8, up ? -12 : 7); g.lineTo(5, 0); g.closePath(); g.fill(); g.stroke();
        } else {
          const s = moving && fr ? 1.4 : 0;
          g.strokeStyle = gull ? '#f0a020' : '#c46b6b'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(-2, -6); g.lineTo(-2 + s, -1); g.moveTo(3, -6); g.lineTo(3 - s, -1); g.stroke();
          blob(0, -10, 9, 6, body); blob(8, -17, 4, 4, neck);
          g.fillStyle = wing; g.beginPath(); g.ellipse(-2, -10, 6, 3.5, -0.2, 0, 7); g.fill();
          g.fillStyle = gull ? '#f0a020' : '#e8a8a0'; g.beginPath(); g.moveTo(11, -17); g.lineTo(15.5, -16); g.lineTo(11, -15); g.fill();
          g.fillStyle = o; g.fillRect(8.5, -18.5, 1.4, 1.6);
        }
      } else if (c.kind === 'crab') {
        const s = fr ? 2 : -2;
        g.strokeStyle = '#c94c3a'; g.lineWidth = 1.6; g.lineCap = 'round';
        [-7, -4, 4, 7].forEach((x, i) => { g.beginPath(); g.moveTo(x, -5); g.lineTo(x + (x < 0 ? -4 : 4), -1 + (i % 2 ? s : -s) * 0.4); g.stroke(); });
        blob(0, -7, 8, 5, '#e65f48');
        g.strokeStyle = '#c94c3a'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(-7, -9); g.lineTo(-11, -14 + s * 0.5); g.moveTo(7, -9); g.lineTo(11, -14 - s * 0.5); g.stroke();
        blob(-11, -15 + s * 0.5, 3.4, 3, '#f0725a'); blob(11, -15 - s * 0.5, 3.4, 3, '#f0725a');
        g.fillStyle = '#fff'; g.fillRect(-3.5, -13, 2, 3); g.fillRect(1.5, -13, 2, 3); g.fillStyle = o; g.fillRect(-3, -12, 1, 1.6); g.fillRect(2, -12, 1, 1.6);
      }
      return (this._sc[key] = cv);
    },
    /** vertical lift (in tiles) for flying critters */
    lift(c) { return c.air > 0 ? Math.min(1.4, c.air * 1.4) : 0; },
  };

  TS.Living = L;
})(typeof window !== 'undefined' ? window : globalThis);
