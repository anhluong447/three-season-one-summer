/* ============================================================================
 * Collect.js  —  collectibles scattered around town (data/collectibles.json) and
 * the photo mode (P key / phone > Album).
 *   TS.Collect : glints, pickup, set rewards, counts
 *   TS.Photo   : snap(), album list (thumbnails kept in the save file)
 * Persistent state lives in GameState: collected {id:{day,slot}}, photos [..].
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;
  const GS = () => TS.GameState;
  const T = (k, f, v) => (TS.UI && TS.UI.T ? TS.UI.T(k, f, v) : f);
  const MAX_PHOTOS = 30;

  const Collect = {
    data() { return TS.Data.collectibles || { sets: {}, items: [] }; },
    setIds() { return Object.keys(this.data().sets || {}); },
    itemsOfSet(s) { return (this.data().items || []).filter((i) => i.set === s); },
    has(id) { return !!GS().collected[id]; },
    count(setId) { return this.itemsOfSet(setId).filter((i) => this.has(i.id)).length; },
    total() { return (this.data().items || []).length; },
    owned() { return (this.data().items || []).filter((i) => this.has(i.id)).length; },
    itemName(i) { return TS.Strings.get('collect.' + i.id + '.name', i.name); },
    itemDesc(i) { return TS.Strings.get('collect.' + i.id + '.desc', i.desc); },
    setName(id) { const s = this.data().sets[id]; return TS.Strings.get('collect.set.' + id + '.name', s.name); },
    /** items you can see on this map right now (not yet found, condition met) */
    visible(mapId) { return (this.data().items || []).filter((i) => i.map === mapId && !this.has(i.id) && (!i.cond || TS.Conditions.check(i.cond))); },

    update(world) {
      if (!world.map || world.frozen) return;
      const fp = TS.FP && TS.FP.active(), p = world.p;
      const px = fp ? TS.FP.x : (p.moving ? p.x + (p.fx - p.x) * p.t : p.x) + 0.5, py = fp ? TS.FP.z : (p.moving ? p.y + (p.fy - p.y) * p.t : p.y) + 0.5;
      for (const it of this.visible(world.mapId)) if (Math.hypot(it.x + 0.5 - px, it.y + 0.5 - py) < (fp ? 0.95 : 0.75)) this.pickup(it);
    },

    pickup(it) {
      const g = GS(); if (g.collected[it.id]) return;
      g.collected[it.id] = { day: g.day, slot: g.slot };
      if (TS.Audio) TS.Audio.sfx('heart');
      if (TS.UI) TS.UI.toast((it.icon || '✦') + '  ' + T('collect.found', 'Found: {name}', { name: this.itemName(it) }) + '  (' + this.count(it.set) + '/' + this.itemsOfSet(it.set).length + ')', 'good');
      const s = this.data().sets[it.set], n = this.count(it.set);
      (s.rewards || []).forEach((r, i) => {
        const key = 'cset_' + it.set + '_' + i;
        if (n >= r.need && !g.flags[key]) {
          g.setFlag(key, true); TS.Effects.run(r.effects);
          if (TS.UI) setTimeout(() => TS.UI.toast('★  ' + this.setName(it.set) + ' ' + n + '/' + this.itemsOfSet(it.set).length + ': ' + TS.Strings.get('collect.set.' + it.set + '.r' + i, r.text), 'save'), 900);
        }
      });
      if (this.owned() === this.total() && !g.flags.cset_all) { g.setFlag('cset_all', true); g.addMoney(100); if (TS.UI) setTimeout(() => TS.UI.toast('🏆  ' + T('collect.all', 'Every collectible found! +100 coins'), 'save'), 1800); }
    },
  };

  // ======================================================================== photo mode
  const Photo = {
    /** which heroine is in the shot? (nearest in front of the camera) */
    subject(world) {
      let best = null, bd = 1e9;
      const fp = TS.FP && TS.FP.active();
      world.heroines.forEach((h) => {
        const hx = (h.rx == null ? h.x : h.rx) + 0.5, hy = (h.ry == null ? h.y : h.ry) + 0.5;
        let d, ok;
        if (fp) { const dx = hx - TS.FP.x, dz = hy - TS.FP.z; d = Math.hypot(dx, dz); ok = d < 9 && d > 0.2 && Math.acos(Math.max(-1, Math.min(1, (dx * Math.sin(TS.FP.yaw) - dz * Math.cos(TS.FP.yaw)) / d))) < 0.55; }
        else { d = Math.hypot(hx - world.p.x - 0.5, hy - world.p.y - 0.5); ok = d < 7; }
        if (ok && d < bd) { bd = d; best = h.id; }
      });
      return best;
    },

    canSnap() { return TS.UI && TS.UI.mode === 'game' && !TS.UI.stack.length && !TS.UI.busy && !(TS.DM && TS.DM.active) && TS.World.map && !TS.World.frozen; },

    snap() {
      if (!this.canSnap()) return false;
      const W = TS.World, g = GS(), cv = W.canvas; if (!cv) return false;
      let url = null;
      try {
        W.noHud = true; W.draw();                      // clean frame: no crosshair, labels or hint bar
        const th = document.createElement('canvas'); th.width = 240; th.height = 172; const x = th.getContext('2d');
        x.drawImage(cv, 0, 0, th.width, th.height);
        url = th.toDataURL('image/jpeg', 0.72);
      } catch (e) { url = null; } finally { W.noHud = false; try { W.draw(); } catch (e2) { /* ignore */ } }
      if (!url) { if (TS.UI) TS.UI.toast(T('photo.fail', 'The camera jammed.'), 'warn'); return false; }
      const who = this.subject(W);
      const place = TS.Data.t(W.map, 'name');
      const ph = { id: Date.now() % 1e9 + '' + g.photos.length, day: g.day, slot: g.slot, map: W.mapId, place, who: who || null, img: url };
      g.photos.push(ph); while (g.photos.length > MAX_PHOTOS) g.photos.shift();
      if (TS.Audio) { TS.Audio.sfx('shutter'); }
      this.flash();
      if (TS.UI) TS.UI.toast('📷  ' + T('photo.saved', 'Photo saved to your album ({n}/{max})', { n: g.photos.length, max: MAX_PHOTOS }), 'good');
      if (who) {
        const key = 'photo_' + who + '_' + g.day;
        if (!g.flags[key]) { g.setFlag(key, true); TS.Affection.add(who, 1, { kind: 'photo' }); g.incFlag('photos_' + who, 1); }
      }
      return true;
    },

    flash() {
      if (!TS.UI || !TS.UI.root) return;
      const f = document.createElement('div'); f.className = 'photo-flash'; TS.UI.root.appendChild(f);
      setTimeout(() => { if (f.parentNode) f.parentNode.removeChild(f); }, 600);
    },

    caption(ph) {
      const slot = TS.util.cap(GS().SLOTS[ph.slot] || '');
      let s = ph.place + ' · ' + T('journal.when', 'Day {d} · {slot}', { d: ph.day, slot: T('slot.' + (GS().SLOTS[ph.slot]), slot) });
      if (ph.who && TS.Data.characters[ph.who]) s += ' · ' + TS.Data.t(TS.Data.characters[ph.who], 'name');
      return s;
    },
    remove(id) { const g = GS(); g.photos = g.photos.filter((p) => p.id !== id); },
  };

  TS.Collect = Collect; TS.Photo = Photo;
})(typeof window !== 'undefined' ? window : globalThis);
