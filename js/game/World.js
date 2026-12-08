/* ============================================================================
 * World.js  —  top-down tile map: player movement, collision, NPCs, hotspots,
 * map transitions, time-of-day / weather tint. Pure canvas, no DOM.
 * It only *reports* interactions (events); UI.js decides what they open.
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;
  const TILE = 32, VIEW_W = 800, VIEW_H = 576;
  const SPEED = 6.2;                       // tiles per second
  const DV = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

  const VILLAGER_NAMES = {
    gen: 'Bác ngư dân Gen', bo: 'Bác làm vườn Bo', ume: 'Cụ bà Ume', lan: 'Cô Lan Barista',
    rei: 'Game thủ Rei', pip: 'Mọt sách Pip', sora: 'Người bán dạo Sora', hana: 'Bé bán hoa Hana',
    taro: 'Nhóc Taro', mina: 'Tiểu thư Mina', ota: 'Lễ tân Ota', oka: 'Thủ thư Oka',
    hayashi: 'Quản lý Hayashi', sunbather: 'Cô gái tắm nắng', kenji: 'Người giao hàng Kenji',
    tanaka: 'Học giả Tanaka', patron: 'Khách trọ Patron'
  };

  const World = {
    events: new TS.Emitter(),
    canvas: null, ctx: null,
    map: null, mapId: null,
    p: { x: 1, y: 1, fx: 1, fy: 1, dir: 'down', moving: false, t: 0, step: 0 },
    heroines: [], ambient: [],
    time: 0, frozen: false, focus: null, rain: [],

    init(canvas) {
      this.canvas = canvas; this.ctx = canvas.getContext('2d');
      if (TS.FP) TS.FP.init(canvas);
      for (let i = 0; i < 180; i++) this.rain.push({ x: Math.random() * VIEW_W, y: Math.random() * VIEW_H, v: 500 + Math.random() * 300 });
    },

    // ------------------------------------------------------------------ map loading
    _refreshAmbient() {
      const m = this.map;
      if (!m) return;
      const g = TS.GameState;
      const day = g ? g.day : 1;
      const slot = g ? g.slot : 0;
      const weather = g && g.weather ? g.weather() : 'sunny';
      let scheduled = [];
      if (TS.NPCScheduleManager) {
        scheduled = TS.NPCScheduleManager.getActiveNPCsForMap(m.id, day, slot, weather);
      }
      if (scheduled && scheduled.length > 0) {
        this.ambient = scheduled.map((s) => {
          const l = (TS.Art && TS.Art.look && TS.Art.look(s.id)) || {};
          const friendly = VILLAGER_NAMES[s.id] || (s.id[0].toUpperCase() + s.id.slice(1));
          const name = (TS.Strings && TS.Strings.has && TS.Strings.has('villager.' + s.id + '.name'))
            ? TS.Strings.get('villager.' + s.id + '.name')
            : friendly;
          const npcObj = {
            id: s.id,
            name: name,
            _k: 'villager.' + s.id,
            color: l.body || '#999',
            dialogue: s.dialogue,
            activity: s.activity,
            lines: []
          };
          return {
            npc: npcObj,
            id: s.id,
            x: s.x,
            y: s.y,
            rx: s.x,
            ry: s.y,
            hx: s.x,
            hy: s.y,
            dir: s.dir || 'down',
            step: 0,
            mv: false,
            stepT: 0,
            wt: 1 + Math.random() * 3,
            bt: 4 + Math.random() * 6,
            radius: 2
          };
        });
      } else {
        this.ambient = (m.ambient || []).map((a) => ({
          npc: a,
          id: a.id,
          x: a.x,
          y: a.y,
          rx: a.x,
          ry: a.y,
          hx: a.x,
          hy: a.y,
          dir: a.dir || 'down',
          step: 0,
          mv: false,
          stepT: 0,
          wt: 1 + Math.random() * 3,
          bt: 4 + Math.random() * 6,
          radius: a.wander === undefined ? 2 : a.wander
        }));
      }
    },

    enter(mapId, x, y, dir) {
      const m = TS.Data.maps[mapId];
      if (!m) { TS.warn('World.enter: unknown map ' + mapId); return; }
      this.map = m; this.mapId = mapId;
      const free = (xx, yy) => xx >= 0 && yy >= 0 && xx < m.w && yy < m.h && !m.solid[yy][xx];
      if (!free(x, y)) {        // never drop the player in a wall (e.g. an old save after a map edit)
        const sp = m.spawns.default || m.spawns.start || m.spawns[Object.keys(m.spawns)[0]];
        x = sp[0]; y = sp[1];
      }
      Object.assign(this.p, { x, y, fx: x, fy: y, dir: dir || 'down', moving: false, t: 0, step: 0 });
      this._sync();
      if (TS.FP) TS.FP.reset(this);
      this.reloadEntities();
      TS.Audio.bgm(m.bgm);
      this.events.emit('entered', mapId);
    },

    _sync() { const l = TS.GameState.location; l.map = this.mapId; l.x = this.p.x; l.y = this.p.y; l.dir = this.p.dir; },

    /** Rebuild heroine + villager lists (called after the clock moves or a map loads). */
    reloadEntities() {
      const m = this.map; if (!m) return;
      this.heroines = [];
      for (const h of TS.Flow.presentHeroines(this.mapId)) {
        const l = TS.Flow.loc[h];
        this.heroines.push({ id: h, x: l.x, y: l.y, dir: 'down', step: 0 });
      }
      this._refreshAmbient();
      if (TS.Living) TS.Living.reset(this);
    },

    // ------------------------------------------------------------------ collision / lookup
    entityAt(x, y) {
      for (const h of this.heroines) if (h.x === x && h.y === y) return { type: 'heroine', id: h.id, e: h };
      for (const a of this.ambient) if (a.x === x && a.y === y) return { type: 'npc', npc: a.npc, e: a };
      return null;
    },
    hotspotAt(x, y) {
      for (const hs of this.map.hotspots || []) {
        if (x >= hs.x && x < hs.x + hs.w && y >= hs.y && y < hs.y + hs.h && TS.Flow.hotspotVisible(hs)) return { type: 'hotspot', hs };
      }
      return null;
    },
    transitionAt(x, y) {
      for (const t of this.map.transitions || []) if (x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h) return t;
      return null;
    },
    walkable(x, y) {
      const m = this.map;
      if (x < 0 || y < 0 || x >= m.w || y >= m.h) return false;
      if (m.solid[y][x]) return false;
      return !this.entityAt(x, y);
    },

    /** What would E/Enter do right now? */
    findFocus() {
      const p = this.p; if (!this.map || p.moving) return null;
      const order = [DV[p.dir]].concat(['up', 'down', 'left', 'right'].filter((d) => d !== p.dir).map((d) => DV[d]));
      for (let i = 0; i < order.length; i++) {
        const x = p.x + order[i][0], y = p.y + order[i][1];
        const e = this.entityAt(x, y);
        if (e && (i === 0 || e.type === 'heroine')) return e;
        if (i === 0) { const h = this.hotspotAt(x, y); if (h) return h; }
      }
      // standing on / next to a hotspot while facing a wall: also allow
      for (let i = 0; i < order.length; i++) { const h = this.hotspotAt(p.x + order[i][0], p.y + order[i][1]); if (h) return h; }
      return this.hotspotAt(p.x, p.y);
    },
    focusLabel(f) {
      if (!f) return '';
      if (f.type === 'heroine') return TS.T('ui.talkTo', 'Talk to {name}').replace('{name}', TS.Data.t(TS.Data.characters[f.id], 'name'));
      if (f.type === 'npc') {
        const nid = (f.npc && f.npc.id) || '';
        const friendly = VILLAGER_NAMES[nid] || (f.npc && f.npc.name) || 'Người dân';
        const name = (TS.Strings && TS.Strings.has && TS.Strings.has('villager.' + nid + '.name'))
          ? TS.Strings.get('villager.' + nid + '.name')
          : friendly;
        return TS.T('ui.talkTo', 'Talk to {name}').replace('{name}', name);
      }
      return TS.Strings.get(f.hs._k + '.label', f.hs.label || '');
    },

    // ------------------------------------------------------------------ update
    update(dt, input) {
      this.time += dt;
      if (!this.map) return;
      { const g = TS.GameState; const sk = this.mapId + '|' + (g ? g.day : 1) + '|' + (g ? g.slot : 0) + '|' + (g && g.weather ? g.weather() : 'sunny'); if (sk !== this._lastSlotKey) { this._lastSlotKey = sk; this._refreshAmbient(); if (TS.Living) TS.Living.reset(this); } }
      { const g = TS.GameState, k = this.mapId + '|' + g.slot + '|' + g.weather(); if (k !== this._ambKey && TS.Audio.setAmbience) { this._ambKey = k; TS.Audio.setAmbience({ map: this.mapId, indoor: !!this.map.indoor, slot: g.slot, weather: g.weather() }); } }
      const p = this.p;
      if (TS.Living) TS.Living.update(this, dt);
      if (TS.Collect) TS.Collect.update(this);
      if (TS.FP && TS.FP.active()) { TS.FP.update(this, dt, input); return; }
      // entities face the player when close
      [].concat(this.heroines, this.ambient).forEach((e) => {
        if (e.mv) return;
        const dx = p.x - e.x, dy = p.y - e.y;
        if (Math.abs(dx) + Math.abs(dy) <= 2) e.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
      });
      if (!this.frozen) {
        if (p.moving) {
          p.t += dt * SPEED; p.step += dt;
          if (p.t >= 1) {
            p.t = 0; p.x = p.fx; p.y = p.fy; p.moving = false; this._sync();
            this.events.emit('arrived', p.x, p.y);
            const t = this.transitionAt(p.x, p.y);
            if (t && !this.frozen) { this.events.emit('transition', t); return; }
            this.focus = null;
            this._tryStart(input);
          }
        } else { p.step = 0; this._tryStart(input); }
      }
      this.focus = this.frozen || p.moving ? null : this.findFocus();
    },

    _tryStart(input) {
      const d = input && input.heldDir && input.heldDir();
      if (!d) return;
      const p = this.p;
      p.dir = d;
      const nx = p.x + DV[d][0], ny = p.y + DV[d][1];
      if (!this.walkable(nx, ny)) { this._sync(); return; }
      const t = this.transitionAt(nx, ny);
      if (t && !TS.Conditions.check(t.cond)) {
        if (!this._bump || this.time - this._bump > 1.2) { this._bump = this.time; this.events.emit('blocked', TS.Strings.get(t._k + '.blocked', t.blocked || '')); }
        return;
      }
      p.fx = nx; p.fy = ny; p.moving = true; p.t = 0;
    },

    interact() { return this.focus; },
    freeze(b) { this.frozen = !!b; if (b) this.focus = null; },
    teleport(x, y, dir) { Object.assign(this.p, { x, y, fx: x, fy: y, moving: false, t: 0 }); if (dir) this.p.dir = dir; this._sync(); if (TS.FP) TS.FP.reset(this); },

    // ------------------------------------------------------------------ drawing
    draw() {
      const ctx = this.ctx; if (!ctx) return;
      const gfx = TS.Audio.settings.gfx || (TS.Audio.settings.hd2d === false ? 'flat' : '3d');
      if (this.map && gfx === '3d') {
        if (TS.R3D && TS.R3D.available()) {
          try { return TS.R3D.draw(this); } catch(e) { if(root.console) console.warn('WebGL unavailable. Using first-person Canvas renderer.', e); }
        }
        if (TS.RFP && TS.FP && TS.FP.active()) return TS.RFP.draw(this);
      }
      if (this.map && TS.R25 && gfx !== 'flat' && TS.Audio.settings.hd2d !== false) { try { return TS.R25.draw(this); } catch (e) { TS.Audio.settings.hd2d = false; if (root.console) console.error('HD-2D renderer failed, falling back to flat:', e); } }
      ctx.fillStyle = '#16202c'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      const m = this.map; if (!m) return;
      const mw = m.w * TILE, mh = m.h * TILE, p = this.p;
      const px = (p.moving ? p.x + (p.fx - p.x) * p.t : p.x) * TILE + 16, py = (p.moving ? p.y + (p.fy - p.y) * p.t : p.y) * TILE + 30;
      let ox = mw <= VIEW_W ? (VIEW_W - mw) / 2 : TS.util.clamp(VIEW_W / 2 - px, VIEW_W - mw, 0);
      let oy = mh <= VIEW_H ? (VIEW_H - mh) / 2 : TS.util.clamp(VIEW_H / 2 - py, VIEW_H - mh, 0);
      ox = Math.round(ox); oy = Math.round(oy);
      this.offset = { x: ox, y: oy };
      ctx.drawImage(TS.Art.mapLayer(m), ox, oy);
      TS.Art.drawWater(ctx, m, ox, oy, this.time);

      // hotspot badges
      const glyph = { shop: '$', run: '+', swim: '+', book: '+', sign: 'i', chat: '+', star: '*', cat: '*', shirt: '$', bed: 'z' };
      for (const hs of m.hotspots || []) {
        if (!TS.Flow.hotspotVisible(hs)) continue;
        const cx = ox + (hs.x + hs.w / 2) * TILE, cy = oy + hs.y * TILE - 2 + Math.sin(this.time * 3 + hs.x) * 2;
        ctx.fillStyle = hs.entries && hs.entries.some((e) => e.kind === 'shop') ? '#ffcf4a' : hs.entries ? '#7ad07a' : '#a8c4ff';
        ctx.beginPath(); ctx.arc(cx, cy, 8, 0, 7); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = '#2a2230'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(glyph[hs.icon] || '?', cx, cy + 1);
      }

      // entities, y-sorted
      const list = [];
      this.ambient.forEach((a) => list.push({ y: a.y + 0.01, draw: () => this._drawNPC(a, ox, oy) }));
      this.heroines.forEach((h) => list.push({ y: h.y + 0.02, draw: () => this._drawHeroine(h, ox, oy) }));
      list.push({ y: (p.moving ? p.y + (p.fy - p.y) * p.t : p.y) + 0.03, draw: () => TS.Art.drawSprite(ctx, 'player', ox + px, oy + py - 2 + 0, p.dir, p.moving ? p.step : 0) });
      list.sort((a, b) => a.y - b.y).forEach((o) => o.draw());

      // focus indicator
      if (this.focus) {
        const f = this.focus; let fx, fy;
        if (f.type === 'hotspot') { fx = f.hs.x + f.hs.w / 2; fy = f.hs.y; } else { fx = f.e.x + 0.5; fy = f.e.y - 1.1; }
        ctx.fillStyle = '#fff'; ctx.strokeStyle = '#222'; ctx.lineWidth = 2;
        const bx = ox + fx * TILE, by = oy + fy * TILE - 14 + Math.sin(this.time * 6) * 2;
        ctx.beginPath(); ctx.moveTo(bx - 6, by - 6); ctx.lineTo(bx + 6, by - 6); ctx.lineTo(bx, by + 2); ctx.closePath(); ctx.stroke(); ctx.fill();
      }
      this._drawAtmosphere(ctx);
    },

    _drawHeroine(h, ox, oy) {
      const hx = h.rx == null ? h.x : h.rx;
      const hy = h.ry == null ? h.y : h.ry;
      const ctx = this.ctx, x = ox + hx * TILE + 16, y = oy + hy * TILE + 30;
      TS.Art.drawSprite(ctx, h.id, x, y, h.dir, 0);
      const c = TS.Data.characters[h.id];
      ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      const name = TS.Data.t(c, 'name'), w = ctx.measureText(name).width + 10;
      ctx.fillStyle = 'rgba(20,16,30,.72)'; TS.Art.roundRect(ctx, x - w / 2, y - 58, w, 14, 6); ctx.fill();
      ctx.fillStyle = c.color || '#fff'; ctx.fillText(name, x, y - 47);
      if (TS.Flow.hasMarker(h.id)) {
        const b = Math.sin(this.time * 5) * 3;
        ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(x, y - 68 + b, 9, 0, 7); ctx.fill();
        ctx.strokeStyle = '#6b4a00'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = '#5a3a00'; ctx.font = 'bold 14px sans-serif'; ctx.textBaseline = 'middle'; ctx.fillText('!', x, y - 67 + b);
      }
    },
    _drawNPC(a, ox, oy) {
      const ax = a.rx == null ? a.x : a.rx;
      const ay = a.ry == null ? a.y : a.ry;
      const ctx = this.ctx, x = ox + ax * TILE + 16, y = oy + ay * TILE + 30;
      const nid = (a.npc && a.npc.id) || a.id || 'villager';
      TS.Art.drawSprite(ctx, nid, x, y, a.dir, a.mv ? a.stepT : 0, { colors: { body: (a.npc && a.npc.color) || '#999', hair: '#4a3b2f', npcId: nid }, npc: a.npc });
      const d = Math.abs(this.p.x - ax) + Math.abs(this.p.y - ay);
      if (d <= 3) {
        const friendly = VILLAGER_NAMES[nid] || (a.npc && a.npc.name) || 'Người dân';
        const name = (TS.Strings && TS.Strings.has && TS.Strings.has('villager.' + nid + '.name'))
          ? TS.Strings.get('villager.' + nid + '.name')
          : friendly;
        ctx.font = '11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
        const w = ctx.measureText(name).width + 10;
        ctx.fillStyle = 'rgba(20,16,30,.6)'; TS.Art.roundRect(ctx, x - w / 2, y - 58, w, 14, 6); ctx.fill();
        ctx.fillStyle = '#e8e4f0'; ctx.fillText(name, x, y - 47);
      }
    },

    _drawAtmosphere(ctx) {
      const g = TS.GameState, m = this.map, slot = g.slot, indoor = m.indoor, w = g.weather();
      const grade = (op, col) => { ctx.save(); ctx.globalCompositeOperation = op; ctx.fillStyle = col; ctx.fillRect(0, 0, VIEW_W, VIEW_H); ctx.restore(); };
      const sun = (x, y, r, col) => { const gr = ctx.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(255,255,255,0)'); ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = gr; ctx.fillRect(0, 0, VIEW_W, VIEW_H); ctx.restore(); };
      const k = indoor ? 0.55 : 1;
      if (slot === 0) {          // morning: cool shade with a low warm sun
        grade('multiply', 'rgba(' + (255 - 22 * k | 0) + ',' + (248 - 10 * k | 0) + ',255,1)'); sun(0, 0, 760, 'rgba(255,214,150,' + 0.34 * k + ')');
      } else if (slot === 1) {   // afternoon: clean, slightly warm, high contrast
        sun(VIEW_W * 0.2, -40, 800, 'rgba(255,244,214,' + 0.18 * k + ')');
      } else if (slot === 2) {   // evening: golden hour
        const gr = ctx.createLinearGradient(0, 0, VIEW_W, VIEW_H); gr.addColorStop(0, 'rgba(255,170,90,' + 0.95 + ')'); gr.addColorStop(1, 'rgba(150,96,170,1)');
        ctx.save(); ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = 0.55 * k + 0.2; ctx.fillStyle = gr; ctx.fillRect(0, 0, VIEW_W, VIEW_H); ctx.restore(); sun(VIEW_W * 0.05, VIEW_H * 0.1, 640, 'rgba(255,150,60,' + 0.28 * k + ')');
      } else {                   // night: moonlit blue, lamps and windows glow
        grade('multiply', indoor ? 'rgba(150,150,200,1)' : 'rgba(92,108,178,1)'); grade('source-over', 'rgba(8,12,40,' + (indoor ? 0.1 : 0.14) + ')');
      }
      if (slot >= 2) {   // warm light pools around lamps
        let lamps;
        if (this._lampScreen && TS.Audio.settings.hd2d !== false) lamps = this._lampScreen.map((l) => ({ cx: l[0], cy: l[1], k: l[2] }));
        else { if (!m._lamps) { m._lamps = []; for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) { const t = TS.Data.tiles[m.rows[y][x]]; if (t && t.deco === 'lamp') m._lamps.push([x, y]); } } const o = this.offset || { x: 0, y: 0 }; lamps = m._lamps.map(([x, y]) => ({ cx: o.x + x * TILE + 16, cy: o.y + y * TILE + 10, k: 1 })); }
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        lamps.forEach((l, i) => { const r = (slot === 3 ? 125 : 85) * l.k * (0.97 + 0.03 * Math.sin(this.time * 7 + i)); const gr = ctx.createRadialGradient(l.cx, l.cy, 2, l.cx, l.cy, r); gr.addColorStop(0, 'rgba(255,214,130,' + (slot === 3 ? 0.6 : 0.2) + ')'); gr.addColorStop(0.5, 'rgba(255,170,80,' + (slot === 3 ? 0.2 : 0.09) + ')'); gr.addColorStop(1, 'rgba(255,150,60,0)'); ctx.fillStyle = gr; ctx.fillRect(l.cx - r, l.cy - r, r * 2, r * 2); });
        ctx.restore();
      }
      if (!indoor) {
        if (w === 'cloudy') { grade('multiply', 'rgba(196,205,220,1)'); grade('source-over', 'rgba(110,120,140,.10)'); }
        if (w === 'rain') {
          grade('multiply', 'rgba(150,164,186,1)'); grade('source-over', 'rgba(40,56,86,.18)');
          const dt = 1 / 60;
          [[0, 0.34, 0.8, 8, 0.7], [1, 0.62, 1.3, 15, 1.0]].forEach(([layer, al, lw, len, spd]) => {
            ctx.strokeStyle = 'rgba(214,228,255,' + al + ')'; ctx.lineWidth = lw; ctx.beginPath();
            this.rain.forEach((r, i) => { if (i % 2 !== layer) return; r.y += r.v * spd * dt; r.x -= 110 * spd * dt; if (r.y > VIEW_H) { r.y = -20; r.x = Math.random() * (VIEW_W + 140); } ctx.moveTo(r.x, r.y); ctx.lineTo(r.x - 0.2 * len, r.y + len); });
            ctx.stroke();
          });
        }
      }
      // lens vignette + slight depth of field falloff
      const v = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.42, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.98);
      v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(6,8,18,' + (slot === 3 ? 0.5 : 0.34) + ')'); ctx.fillStyle = v; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    },
  };

  TS.World = World;
})(typeof window !== 'undefined' ? window : globalThis);
