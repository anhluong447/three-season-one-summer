/* ============================================================================
 * DataStore.js  —  loads every JSON file and exposes it as TS.Data
 *
 * Input is a flat map  { "characters/mira.json": {...}, "dialogue/x.json": {...} }
 * (built from a bundle in the browser, or from the disk in Node tools).
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;

  const Data = {
    config: {}, tiles: {}, art: {}, journal: {}, activities: {}, shops: {},
    characters: {}, dialogues: {}, events: [], eventsById: {}, items: {},
    schedules: {}, maps: {}, endings: [], minigames: {}, heroineIds: [],
    loaded: false,

    reset() {
      Object.assign(this, {
        config: {}, tiles: {}, art: {}, journal: {}, activities: {}, shops: {},
        characters: {}, dialogues: {}, events: [], eventsById: {}, items: {},
        schedules: {}, maps: {}, endings: [], minigames: {}, heroineIds: [], loaded: false,
      });
      TS.Strings.reset();
    },

    loadFiles(files) {
      this.reset();
      const paths = Object.keys(files).sort();
      for (const p of paths) {
        const obj = files[p];
        const parts = p.split('/');
        const dir = parts.length > 1 ? parts[0] : '';
        const name = parts[parts.length - 1].replace(/\.json$/, '');
        try {
          switch (dir) {
            case '': this[name] = obj; break;
            case 'characters': this.characters[obj.id] = obj; break;
            case 'dialogue':
              for (const id of Object.keys(obj)) { obj[id].id = id; obj[id]._file = p; this.dialogues[id] = obj[id]; }
              break;
            case 'events': (Array.isArray(obj) ? obj : [obj]).forEach((e) => { e._file = p; this.events.push(e); }); break;
            case 'items': for (const id of Object.keys(obj)) this.items[id] = Object.assign({ id }, obj[id]); break;
            case 'schedules': this.schedules[obj.heroine] = obj; break;
            case 'maps': this.maps[obj.id] = obj; break;
            case 'endings': (Array.isArray(obj) ? obj : [obj]).forEach((e) => this.endings.push(e)); break;
            case 'minigames': this.minigames[name] = obj; break;
            case 'strings':
              if (name[0] === '_') break;              // _template files are for translators, never loaded
              if (name === 'ui') for (const k of Object.keys(obj)) TS.Strings.register(k, obj[k]);
              else TS.Strings.loadTable(name, obj);
              break;
            default: TS.warn('Data: unknown folder ' + p);
          }
        } catch (e) { TS.warn('Data: failed to load ' + p + ': ' + e.message); }
      }
      this._finalize();
      this.loaded = true;
    },

    _finalize() {
      const S = TS.Strings;
      const reg = (key, text) => { if (text !== undefined && text !== null) S.register(key, text); };

      // heroine order: explicit "order" field, then id
      this.heroineIds = Object.keys(this.characters).sort((a, b) => {
        const oa = this.characters[a].order, ob = this.characters[b].order;
        if (oa !== undefined && ob !== undefined && oa !== ob) return oa - ob;
        return a < b ? -1 : 1;
      });

      // ---- characters
      for (const id of this.heroineIds) {
        const c = this.characters[id];
        c._k = 'char.' + id;
        reg(c._k + '.name', c.name); reg(c._k + '.title', c.title);
        (c.bio || []).forEach((b, i) => { b._k = c._k + '.bio.' + i; reg(b._k + '.text', b.text); });
        (c.stageNames || []).forEach((s, i) => reg(c._k + '.stage.' + i, s));
        (c.nicknames || []).forEach((s, i) => reg(c._k + '.nick.' + i, s));
        for (const lvl of Object.keys(c.giftReactions || {})) c.giftReactions[lvl].forEach((s, i) => reg(c._k + '.gift.' + lvl + '.' + i, s));
        for (const it of Object.keys(c.itemLines || {})) reg(c._k + '.itemline.' + it, c.itemLines[it]);
        for (const st of Object.keys(c.idleLines || {})) c.idleLines[st].forEach((s, i) => reg(c._k + '.idle.' + st + '.' + i, s));
        (c.outings || []).forEach((o) => { o._k = c._k + '.outing.' + o.id; reg(o._k + '.label', o.label); reg(o._k + '.desc', o.desc); });
      }

      // ---- dialogues
      for (const id of Object.keys(this.dialogues)) {
        const d = this.dialogues[id];
        for (const nid of Object.keys(d.nodes || {})) {
          const n = d.nodes[nid];
          n._k = id + '.' + nid;
          reg(n._k + '.text', n.text);
          (n.choices || []).forEach((c, i) => { c._k = n._k + '.c' + i; reg(c._k + '.text', c.text); reg(c._k + '.hint', c.lockedHint); });
        }
      }

      // ---- events
      for (const e of this.events) {
        this.eventsById[e.id] = e;
        e._k = 'event.' + e.id;
        reg(e._k + '.menuLabel', e.menuLabel);
        if (e.journal && typeof e.journal === 'object') { reg(e._k + '.jtitle', e.journal.title); reg(e._k + '.jtext', e.journal.text); }
      }

      // ---- items / shops / activities / journal / endings
      for (const id of Object.keys(this.items)) { const it = this.items[id]; it._k = 'item.' + id; reg(it._k + '.name', it.name); reg(it._k + '.desc', it.desc); }
      for (const id of Object.keys(this.shops)) { const s = this.shops[id]; s._k = 'shop.' + id; reg(s._k + '.name', s.name); reg(s._k + '.greeting', s.greeting); }
      for (const id of Object.keys(this.activities)) {
        const a = this.activities[id]; a._k = 'act.' + id;
        reg(a._k + '.label', a.label); reg(a._k + '.desc', a.desc);
        (a.flavor || []).forEach((f, i) => reg(a._k + '.flavor.' + i, f));
        for (const t of Object.keys(a.results || {})) reg(a._k + '.res.' + t + '.text', a.results[t].text);
      }
      for (const id of Object.keys(this.journal)) { const j = this.journal[id]; j._k = 'journal.' + id; reg(j._k + '.title', j.title); reg(j._k + '.text', j.text); }
      this.endings.forEach((e) => {
        e._k = 'ending.' + e.id; reg(e._k + '.title', e.title);
        (e.epilogue || []).forEach((p, i) => reg(e._k + '.epilogue.' + i, p));
      });
      this.endings.sort((a, b) => (b.priority || 0) - (a.priority || 0));

      // ---- cooking recipe strings
      { const R = (this.minigames.cooking || {}).recipes || {}; for (const rid of Object.keys(R)) { reg('mg.cook.' + rid + '.title', R[rid].title); R[rid].steps.forEach((st, i) => reg('mg.cook.' + rid + '.step.' + i, st.label)); } }
      // ---- collectibles
      { const C = this.collectibles || {}; (C.items || []).forEach((i) => { reg('collect.' + i.id + '.name', i.name); reg('collect.' + i.id + '.desc', i.desc); });
        for (const sid of Object.keys(C.sets || {})) { const s = C.sets[sid]; reg('collect.set.' + sid + '.name', s.name); reg('collect.set.' + sid + '.hint', s.hint); (s.rewards || []).forEach((r, i) => reg('collect.set.' + sid + '.r' + i, r.text)); } }
      // ---- villager friendship strings
      { const V = this.villagers || {}; for (const id of Object.keys(V)) { if (id === 'levels' || id === 'levelNames') continue; const v = V[id], k = 'villager.' + id;
        (v.chat || []).forEach((c, i) => reg(k + '.chat.' + i, c.text));
        if (v.favor) { reg(k + '.favor.ask', v.favor.ask); reg(k + '.favor.hint', v.favor.hint); reg(k + '.favor.done', v.favor.done); }
        (v.gossip || []).forEach((x, i) => reg(k + '.gossip.' + i, x.text));
        if (v.bond) reg(k + '.bond', v.bond.text); }
        (V.levelNames || []).forEach((n, i) => reg('friend.' + i, n)); }
      // ---- ambient chatter
      { const B = (this.ambient && this.ambient.barks) || {}; for (const k of Object.keys(B)) B[k].forEach((t, i) => reg('ambient.barks.' + k + '.' + i, t)); }
      // ---- scars & memories
      this.scars = (this.memories && this.memories.scars) || {};
      for (const id of Object.keys(this.scars)) {
        const sc = this.scars[id];
        sc._k = 'scar.' + id;
        reg(sc._k + '.name', sc.name);
      }
      // ---- maps: collision grid + string keys
      for (const id of Object.keys(this.maps)) {
        const m = this.maps[id];
        m._k = 'map.' + id;
        reg(m._k + '.name', m.name);
        m.w = m.rows[0].length; m.h = m.rows.length;
        m.solid = m.rows.map((row) => Array.from(row).map((ch) => (this.tiles[ch] ? !!this.tiles[ch].solid : true)));
        ((this.decor || {})[id] || []).forEach((d) => {          // solid scenery blocks its footprint (see data/decor.json)
          if (!d.solid) return;
          const w = d.w || 1, h = d.h || 1, x0 = Math.round(d.x - w / 2), y0 = Math.round(d.y - h / 2);
          for (let yy = y0; yy < y0 + h; yy++) for (let xx = x0; xx < x0 + w; xx++) if (m.solid[yy] && m.solid[yy][xx] !== undefined) m.solid[yy][xx] = true;
        });
        (m.hotspots || []).forEach((h) => {
          h._k = m._k + '.hs.' + h.id;
          reg(h._k + '.label', h.label); reg(h._k + '.text', h.text);
        });
        (m.ambient || []).forEach((a) => {
          (a.barks || []).forEach((t, i) => reg(m._k + '.amb.' + a.id + '.bark.' + i, t));
          a._k = m._k + '.amb.' + a.id;
          reg(a._k + '.name', a.name);
          (a.lines || []).forEach((l, i) => reg(a._k + '.line.' + i, l.text !== undefined ? l.text : l));
        });
        (m.transitions || []).forEach((t, i) => { t._k = m._k + '.tr.' + i; reg(t._k + '.blocked', t.blocked); });
      }
    },

    /** Resolve an inline-or-localised text field of an object that has a `_k` key. */
    t(obj, field, fallback) {
      if (!obj) return fallback || '';
      return TS.Strings.get(obj._k + '.' + field, obj[field] !== undefined ? obj[field] : fallback);
    },
    heroine(id) { return this.characters[id]; },
    item(id) { return this.items[id]; },
    itemName(id) { const it = this.items[id]; return it ? this.t(it, 'name') : id; },
  };

  TS.Data = Data;
})(typeof window !== 'undefined' ? window : globalThis);
