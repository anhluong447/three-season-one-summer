/**
 * FirstPerson.js — Skyrim-style first-person control for the 3D renderer.
 * Continuous movement with tile collision, mouse look (pointer lock; drag-to-look or arrow keys as fallback),
 * and crosshair interaction. The grid state in World.p (x, y = current tile) is kept in sync, so every
 * game system (events, schedules, transitions, hotspots) works exactly as in the top-down view.
 * Controls: W/S move, A/D strafe, mouse or arrows look, Shift run, E / Enter / click interact, Esc / Tab menu.
 */
(function (root) {
  'use strict';
  const TS = root.TS;
  const R = 0.3, WALK = 4.4, RUN = 6.8, SENS = 0.0022;
  const YAW = { up: 0, right: Math.PI / 2, down: Math.PI, left: -Math.PI / 2 };

  const FP = {
    x: 1.5, z: 1.5, yaw: 0, pitch: 0, bob: 0, moving: false, locked: false, hintT: 10,
    mdx: 0, mdy: 0, _unlockByCode: false, _lockTry: 0, _bump: 0, _init: false,

    active() {
      const S = TS.Audio && TS.Audio.settings; if (!S || !TS.World || !TS.World.map) return false;
      return (S.view || 'fp') === 'fp' && (S.gfx || '3d') === '3d';
    },

    init(canvas) {
      if (this._init || !canvas) return; this._init = true;
      document.addEventListener('mousemove', (e) => {
        if (this.locked) { this.mdx += e.movementX || 0; this.mdy += e.movementY || 0; }
        else if (this._drag && TS.World.frozen !== true) { this.mdx += (e.movementX || 0) * 0.8; this.mdy += (e.movementY || 0) * 0.8; }
      });
      canvas.addEventListener('mousedown', (e) => {
        if (!this.active() || e.button !== 0) return;
        if (TS.World.frozen || !TS.UI.isWorldActive()) return;
        if (this.locked) { TS.UI.press('confirm'); return; }
        this._drag = true; this.tryLock();
      });
      window.addEventListener('mouseup', () => { this._drag = false; });
      document.addEventListener('pointerlockchange', () => {
        const was = this.locked; this.locked = document.pointerLockElement === canvas;
        if (was && !this.locked) {
          if (!this._unlockByCode && this.active() && TS.UI.isWorldActive()) TS.Screens.openPhone();   // Esc in pointer lock = menu
          this._unlockByCode = false;
        }
      });
      document.addEventListener('pointerlockerror', () => { this.locked = false; });
      this.canvas = canvas;
    },

    tryLock() {
      const now = performance.now(); if (now - this._lockTry < 1200 || this.locked || !this.canvas) return; this._lockTry = now;
      try { const r = this.canvas.requestPointerLock && this.canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* fall back to drag / arrows */ }
    },
    release() { if (document.pointerLockElement) { this._unlockByCode = true; try { document.exitPointerLock(); } catch (e) { /* ignore */ } } },

    /** called by World.enter / teleport */
    reset(world) {
      const p = world.p, m = world.map;
      if (this._lastMap === world.mapId && Math.floor(this.x) === p.x && Math.floor(this.z) === p.y) return;   // same spot (e.g. after an event): keep the view
      this._lastMap = world.mapId;
      this.x = p.x + 0.5; this.z = p.y + 0.5; this.pitch = 0; this.moving = false; this.hintT = 10; this.mdx = this.mdy = 0;
      // look toward the middle of the map (you have just come in through a door)
      const cx = m ? m.w / 2 : this.x, cz = m ? m.h / 2 : this.z, dx = cx - this.x, dz = cz - this.z;
      this.yaw = Math.hypot(dx, dz) > 2 ? Math.atan2(dx, -dz) : (YAW[p.dir] != null ? YAW[p.dir] : 0);
    },

    // ---------------------------------------------------------------- collision
    _blockedTile(world, tx, ty) {
      const m = world.map;
      if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) return true;
      if (m.solid[ty][tx]) return true;
      const t = world.transitionAt(tx, ty);
      if (t && !TS.Conditions.check(t.cond)) {
        if (!this._bump || world.time - this._bump > 1.2) { this._bump = world.time; world.events.emit('blocked', TS.Strings.get(t._k + '.blocked', t.blocked || '')); }
        return true;
      }
      return false;
    },
    _move(world, dx, dz) {
      let x = this.x, z = this.z;
      if (dx) {
        const nx = x + dx, edge = nx + (dx > 0 ? R : -R), tx = Math.floor(edge);
        let hit = false; for (let ty = Math.floor(z - R + 0.001); ty <= Math.floor(z + R - 0.001); ty++) if (this._blockedTile(world, tx, ty)) hit = true;
        x = hit ? (dx > 0 ? tx - R - 0.001 : tx + 1 + R + 0.001) : nx;
      }
      if (dz) {
        const nz = z + dz, edge = nz + (dz > 0 ? R : -R), ty = Math.floor(edge);
        let hit = false; for (let tx = Math.floor(x - R + 0.001); tx <= Math.floor(x + R - 0.001); tx++) if (this._blockedTile(world, tx, ty)) hit = true;
        z = hit ? (dz > 0 ? ty - R - 0.001 : ty + 1 + R + 0.001) : nz;
      }
      // people are solid too
      [].concat(world.heroines, world.ambient).forEach((e) => {
        const ex = (e.rx == null ? e.x : e.rx) + 0.5, ez = (e.ry == null ? e.y : e.ry) + 0.5, ddx = x - ex, ddz = z - ez, d = Math.hypot(ddx, ddz), min = 0.62;
        if (d < min && d > 0.0001) { x = ex + ddx / d * min; z = ez + ddz / d * min; }
      });
      this.x = x; this.z = z;
    },

    // ---------------------------------------------------------------- focus (what the crosshair points at)
    _focus(world) {
      const fx = Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      let best = null, bs = 1e9;
      const cand = [].concat(world.heroines.map((e) => ({ e, t: 'heroine' })), world.ambient.map((e) => ({ e, t: 'npc' })));
      cand.forEach((c) => {
        const dx = (c.e.rx == null ? c.e.x : c.e.rx) + 0.5 - this.x, dz = (c.e.ry == null ? c.e.y : c.e.ry) + 0.5 - this.z, d = Math.hypot(dx, dz);
        if (d > 2.7) return;
        const ang = d < 0.2 ? 0 : Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / d)));
        if (ang > 0.6) return;
        const sc = ang * 2 + d * 0.3; if (sc < bs) { bs = sc; best = c; }
      });
      if (best) return best.t === 'heroine' ? { type: 'heroine', id: best.e.id, e: best.e } : { type: 'npc', npc: best.e.npc, e: best.e };
      for (let t = 0.2; t <= 2.2; t += 0.2) {
        const tx = Math.floor(this.x + fx * t), ty = Math.floor(this.z + fz * t);
        const h = world.hotspotAt(tx, ty); if (h) return h;
        if (tx < 0 || ty < 0 || tx >= world.map.w || ty >= world.map.h || world.map.solid[ty][tx]) break;
      }
      return world.hotspotAt(world.p.x, world.p.y);
    },

    // ---------------------------------------------------------------- per-frame
    update(world, dt, input) {
      const p = world.p, C = (TS.Input && TS.Input.codes) || {};
      if (world.frozen || !input) { this.release(); world.focus = null; this.moving = false; this.mdx = this.mdy = 0; this._drag = false; return; }
      this.hintT = Math.max(0, this.hintT - dt * (this.locked ? 4 : 0.25));
      // look
      this.yaw += this.mdx * SENS + ((C.ArrowRight ? 1 : 0) - (C.ArrowLeft ? 1 : 0)) * 1.9 * dt;
      this.pitch = Math.max(-1.25, Math.min(1.25, this.pitch - this.mdy * SENS)); this.mdx = this.mdy = 0;
      this.yaw = ((this.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      // move
      const pad = input.padPrev || {};
      const f = (input.held('up') ? 1 : 0) - (input.held('down') ? 1 : 0), s = ((C.KeyD || pad.right) ? 1 : 0) - ((C.KeyA || pad.left) ? 1 : 0);
      if ((f || s) && !this.locked && !this._drag) this.tryLock();
      const sp = (C.ShiftLeft || C.ShiftRight) ? RUN : WALK, k = f && s ? 0.7071 : 1, sn = Math.sin(this.yaw), cs = Math.cos(this.yaw);
      const dx = (f * sn + s * cs) * sp * k * dt, dz = (-f * cs + s * sn) * sp * k * dt;
      this.moving = !!(f || s); if (this.moving) this.bob += dt * sp * 1.9;
      if (dx || dz) {
        const step = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.2));   // sub-step so fast frames can't tunnel through walls
        for (let i = 0; i < step; i++) this._move(world, dx / step, dz / step);
      }
      // keep the tile grid state in sync (events, transitions)
      const tx = Math.floor(this.x), ty = Math.floor(this.z);
      const a = ((this.yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      p.dir = a < Math.PI / 4 || a >= Math.PI * 1.75 ? 'up' : a < Math.PI * 0.75 ? 'right' : a < Math.PI * 1.25 ? 'down' : 'left';
      p.moving = false;
      if (tx !== p.x || ty !== p.y) {
        p.x = p.fx = tx; p.y = p.fy = ty; world._sync();
        world.events.emit('arrived', tx, ty);
        const t = world.transitionAt(tx, ty);
        if (t && !world.frozen) { world.events.emit('transition', t); world.focus = null; return; }
      }
      world.focus = this._focus(world);
    },
  };

  TS.FP = FP;
})(typeof window !== 'undefined' ? window : globalThis);
