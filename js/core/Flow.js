/* ============================================================================
 * Flow.js  —  game-flow orchestration (DOM-free, so tools can play the game)
 *
 * Owns: where each heroine is (from schedules), what a player action costs,
 * talk / gift / outing / activity / shop logic, forced + "enter" events, and what
 * happens when a dialogue ends (spend time slots, roll over days, autosave, ending).
 *
 * The UI calls Flow.* to act, and reacts to Flow.events:
 *   'settled' (steps[])   steps: {type:'slot'|'forced'|'teleport'|'ending'|'autosave', ...}
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;
  const GS = () => TS.GameState;

  const Flow = {
    events: new TS.Emitter(),
    pending: { slots: 0, goto: null, ending: null },
    loc: {},                 // heroine id -> {map, anchor, x, y}
    lastSettle: [],

    init() {
      if (this._inited) return;
      this._inited = true;
      TS.DM.events.on('end', (info) => this._onEnd(info));
    },

    resetPending() { this.pending = { slots: 0, goto: null, ending: null }; },

    newGame(name, seed) {
      GS().newGame(name, seed);
      this.resetPending(); this.lastSettle = [];
      this.refreshNPCs();
      return this;
    },
    snapshot() { return null; },
    afterLoad() { this.resetPending(); this.lastSettle = []; if (TS.DM.active) TS.DM.abort(); this.refreshNPCs(); },

    // ------------------------------------------------------------------ schedules / presence
    resolvePlace(h) {
      if (TS.PromiseManager) {
        const g = GS();
        const active = TS.PromiseManager.list('accepted').find(p => p.owner === h && p.dueDay === g.day && p.slots.indexOf(g.slotName()) >= 0);
        if (active && active.place) {
          const m = TS.Data.maps[active.place];
          if (m) {
            const anchor = (m.anchors && Object.keys(m.anchors)[0]) || null;
            if (anchor && m.anchors[anchor]) return active.place + '/' + anchor;
          }
        }
      }
      const sched = TS.Data.schedules[h];
      if (!sched) return null;
      for (const r of sched.rules || []) if (TS.Conditions.check(r.when)) return r.place || null;
      return (sched.default && sched.default[GS().slotName()]) || null;
    },

    refreshNPCs() {
      this.loc = {};
      const taken = {};
      for (const h of TS.Data.heroineIds) {
        const place = this.resolvePlace(h);
        if (!place) continue;
        const [mapId, anchor] = place.split('/');
        const m = TS.Data.maps[mapId];
        if (!m || !m.anchors || !m.anchors[anchor]) { TS.warn('schedule: bad place ' + place + ' for ' + h); continue; }
        let [x, y] = m.anchors[anchor];
        const key = (xx, yy) => mapId + ':' + xx + ',' + yy;
        if (taken[key(x, y)]) {
          const nb = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]].map((d) => [x + d[0], y + d[1]])
            .find((p) => m.solid[p[1]] && m.solid[p[1]][p[0]] === false && !taken[key(p[0], p[1])]);
          if (nb) { x = nb[0]; y = nb[1]; }
        }
        taken[key(x, y)] = true;
        this.loc[h] = { map: mapId, anchor, x, y };
      }
      this.recordSightings();
    },

    isPresent(h, map) { return !!(this.loc[h] && this.loc[h].map === (map || GS().location.map)); },
    presentHeroines(map) { return TS.Data.heroineIds.filter((h) => this.isPresent(h, map || GS().location.map)); },

    /** The player learns schedules by seeing people: remembered for the relationship page. */
    recordSightings() {
      const g = GS(), here = g.location.map;
      for (const h of this.presentHeroines(here)) {
        const k = g.weekday() + '.' + g.slotName();
        g.knowledge.schedule[h] = g.knowledge.schedule[h] || {};
        g.knowledge.schedule[h][k] = { map: this.loc[h].map, anchor: this.loc[h].anchor, weather: g.weather() };
      }
    },

    // ------------------------------------------------------------------ location
    spawnPos(map, spawn) {
      const m = TS.Data.maps[map];
      if (!m || !m.spawns) return { x: 1, y: 1 };
      const p = m.spawns[spawn] || m.spawns.default || m.spawns.start || m.spawns.from_square || m.spawns.from_library || Object.values(m.spawns)[0];
      return p ? { x: p[0], y: p[1] } : { x: 1, y: 1 };
    },
    setLocation(map, x, y, dir) {
      // When a world is actively running, all map changes must pass via World.enter.
      // Same-map lightweight moves are harmless but still sync the renderer.
      if (TS.World && TS.World.canvas && TS.World.mapId && this !== null) {
        if (map !== TS.World.mapId) TS.World.enter(map, x, y, dir || 'down');
        else TS.World.teleport(x, y, dir);
      } else {
        const l = GS().location;
        l.map = map; l.x = x; l.y = y; if (dir) l.dir = dir;
      }
      this.recordSightings();
    },
    placeAt(map, spawn) { const p = this.spawnPos(map, spawn); this.setLocation(map, p.x, p.y, 'down'); },

    // ------------------------------------------------------------------ talk / events
    hasMarker(h) { return this.isPresent(h) && !!TS.Events.first('meet', [h], h); },
    /** Event waiting to start by itself in the current map (first meetings etc). */
    autoEvent() {
      const present = this.presentHeroines(GS().location.map);
      return TS.Events.first('enter', present);
    },

    startEvent(ev) {
      if (!TS.Data.dialogues[ev.dialogue]) { TS.warn('event ' + ev.id + ' has no dialogue ' + ev.dialogue); TS.Events.markRun(ev); return false; }
      TS.Events.markRun(ev);
      const slotCost = ev.slotCost === undefined ? 1 : ev.slotCost;
      return !!TS.DM.start(ev.dialogue, { heroine: ev.heroine || null, kind: 'event', slotCost, eventId: ev.id });
    },

    recordMeaningfulContact(h, kind, day, slot) {
      if (!h) return;
      day = day !== undefined ? day : GS().day;
      slot = slot !== undefined ? slot : GS().slot;
      if (TS.RivalManager && typeof TS.RivalManager.recordMeaningfulContact === 'function') {
        TS.RivalManager.recordMeaningfulContact(h, kind, day, slot);
      }
      if (TS.RelationshipManager && typeof TS.RelationshipManager.recordContact === 'function') {
        TS.RelationshipManager.recordContact(h, { kind, day, slot });
      }
    },

    pickTalk(h) {
      const c = TS.Data.characters[h], st = TS.Affection.stage(h);
      for (let s = st; s >= 1; s--) {
        const ids = ((c.talkPools || {})[s] || []).filter((id) => {
          const d = TS.Data.dialogues[id];
          return d && TS.Conditions.check(d.cond) && !(GS().seen[id] > 0);
        });
        if (ids.length) return GS().rng.pick(ids);
      }
      return null;
    },

    idleLine(h) {
      const c = TS.Data.characters[h], st = TS.Affection.stage(h);
      const arr = (c.idleLines && (c.idleLines[st] || c.idleLines[1])) || [];
      if (!arr.length) return '...';
      const i = GS().rng.int(arr.length);
      const key = c._k + '.idle.' + (c.idleLines[st] ? st : 1) + '.' + i;
      return TS.Strings.get(key, arr[i]);
    },

    startTalk(h) {
      if (TS.PromiseManager) {
        const g = GS();
        const active = TS.PromiseManager.list('accepted').find(p => p.owner === h && p.dueDay === g.day && p.slots.indexOf(g.slotName()) >= 0);
        if (active && active.targetEvent && TS.Data.eventsById && TS.Data.eventsById[active.targetEvent]) {
          const ev = TS.Data.eventsById[active.targetEvent];
          if (TS.Events.canRun(ev, [h])) {
            return this.startEvent(ev);
          }
        }
      }
      const ev = TS.Events.first('meet', [h], h);
      if (ev) return this.startEvent(ev);
      const g = GS();
      const repeat = (g.talkedToday[h] || 0) > 0;
      g.talkCount[h] = (g.talkCount[h] || 0) + 1;
      g.talkedToday[h] = (g.talkedToday[h] || 0) + 1;
      this.recordMeaningfulContact(h, 'talk', g.day, g.slot);
      const id = this.pickTalk(h);
      const opts = { heroine: h, kind: 'talk', slotCost: 1, repeat };
      if (id) return !!TS.DM.start(id, opts);
      TS.Affection.add(h, repeat ? 0 : 1, { kind: 'talk', repeat });
      return !!TS.DM.startInline([{ speaker: h, expr: 'neutral', text: TS.DM._tokens(this.idleLine(h), h) }], opts);
    },

    specials(h) { return TS.Events.available('menu', [h], h); },

    // ------------------------------------------------------------------ gifts
    giftableItems() {
      return Object.keys(GS().inventory).filter((id) => TS.Data.items[id] && GS().inventory[id] > 0);
    },
    canGift(h) { return !GS().giftedToday[h]; },

    giveGift(h, itemId) {
      const g = GS(), c = TS.Data.characters[h];
      if (!c || !TS.Data.items[itemId]) return { ok: false, reason: 'unknown' };
      if (g.giftedToday[h]) return { ok: false, reason: 'already' };
      if (!g.removeItem(itemId, 1)) return { ok: false, reason: 'none' };
      g.giftedToday[h] = true;
      g.incFlag('gifts_' + h, 1);
      this.recordMeaningfulContact(h, 'gift', g.day, g.slot);
      const level = TS.Affection.giftLevel(h, itemId);
      const delta = TS.Affection.giftDelta(level);
      const applied = TS.Affection.add(h, delta, { kind: 'gift' });
      g.knowledge.gifts = g.knowledge.gifts || {};
      (g.knowledge.gifts[h] = g.knowledge.gifts[h] || {})[itemId] = level;   // shown on the relationship page
      let line;
      const special = c.itemLines && c.itemLines[itemId];
      if (special && (level === 'love' || level === 'dislike')) line = TS.Strings.get(c._k + '.itemline.' + itemId, special);
      else {
        const arr = (c.giftReactions && c.giftReactions[level]) || [];
        const i = arr.length ? g.rng.int(arr.length) : -1;
        line = i >= 0 ? TS.Strings.get(c._k + '.gift.' + level + '.' + i, arr[i]) : '...';
      }
      const expr = level === 'dislike' ? 'sad' : level === 'neutral' ? 'neutral' : 'happy';
      TS.DM.startInline([{ speaker: h, expr, text: TS.DM._tokens(line, h) }], { heroine: h, kind: 'gift', slotCost: 0 });
      return { ok: true, level, delta: applied };
    },

    // ------------------------------------------------------------------ outings
    outings(h) {
      const c = TS.Data.characters[h], g = GS();
      return (c.outings || []).map((o) => {
        let reason = null;
        if (o.slots && o.slots.indexOf(g.slotName()) < 0) reason = 'ui.reasonTime';
        else if (!TS.Conditions.check(o.cond)) reason = 'ui.reasonLocked';
        else if (g.money < (o.cost || 0)) reason = 'ui.reasonMoney';
        else if (g.day - (g.outingLast[o.id] === undefined ? -99 : g.outingLast[o.id]) < (o.cooldown === undefined ? 2 : o.cooldown)) reason = 'ui.reasonCooldown';
        return { outing: o, enabled: !reason, reason };
      });
    },
    startOuting(h, o) {
      const g = GS();
      if (!TS.Data.dialogues[o.dialogue]) { TS.warn('outing dialogue missing: ' + o.dialogue); return false; }
      g.addMoney(-(o.cost || 0));
      g.outingLast[o.id] = g.day;
      g.talkCount[h] = (g.talkCount[h] || 0) + 1;
      this.recordMeaningfulContact(h, 'outing', g.day, g.slot);
      return !!TS.DM.start(o.dialogue, { heroine: h, kind: 'outing', slotCost: 1 });
    },

    // ------------------------------------------------------------------ activities / shops / rest
    activityState(id) {
      const a = TS.Data.activities[id], g = GS();
      if (!a) return { enabled: false, reason: 'ui.reasonLocked' };
      if (a.slots && a.slots.indexOf(g.slotName()) < 0) return { a, enabled: false, reason: 'ui.reasonTime' };
      if (!TS.Conditions.check(a.cond)) return { a, enabled: false, reason: 'ui.reasonWeather' };
      if (g.money < (a.price || 0)) return { a, enabled: false, reason: 'ui.reasonMoney' };
      return { a, enabled: true };
    },
    doActivity(id) {
      const st = this.activityState(id);
      if (!st.enabled) return false;
      const a = st.a, g = GS();
      if (a.price) g.addMoney(-a.price);
      if (a.earn) g.addMoney(a.earn);
      for (const s of Object.keys(a.stat || {})) g.addStat(s, a.stat[s]);
      if (a.flag) g.setFlag(a.flag);
      for (const it of Object.keys(a.consume || {})) g.removeItem(it, a.consume[it]);
      const cost = a.slots_cost === undefined ? 1 : a.slots_cost;
      if (a.minigame) {                      // play a mini-game, then show the tier's result (data: a.results[0|1|2])
        const nodes = { mg: { minigame: a.minigame.game, params: a.minigame.params || {}, next: { 0: 'r0', 1: 'r1', 2: 'r2' } } };
        [0, 1, 2].forEach((t) => {
          const r = (a.results || {})[t] || (a.results || {})[1] || { text: TS.Data.t(a, 'label') };
          nodes['r' + t] = { speaker: 'narrator', raw: true, text: TS.Strings.get(a._k + '.res.' + t + '.text', r.text), effects: r.effects };
        });
        return !!TS.DM.startNodes(nodes, 'mg', { kind: 'activity', slotCost: cost });
      }
      const fl = a.flavor || [];
      const i = fl.length ? g.rng.int(fl.length) : -1;
      const text = i >= 0 ? TS.Strings.get(a._k + '.flavor.' + i, fl[i]) : TS.Data.t(a, 'label');
      return !!TS.DM.startInline([{ speaker: 'narrator', text }], { kind: 'activity', slotCost: cost });
    },

    buy(shopId, itemId) {
      const shop = TS.Data.shops[shopId], it = TS.Data.items[itemId], g = GS();
      if (!shop || !it || shop.stock.indexOf(itemId) < 0) return { ok: false, reason: 'unknown' };
      if (g.money < it.price) return { ok: false, reason: 'money' };
      g.addMoney(-it.price);
      g.addItem(itemId, 1);
      return { ok: true };
    },

    rest() { return !!TS.DM.startInline([{ speaker: 'narrator', text: TS.T('ui.restText') }], { kind: 'rest', slotCost: 1 }); },
    canSleep() { return GS().slot >= 2; },
    sleep() {
      const n = 4 - GS().slot;
      return !!TS.DM.startInline([{ speaker: 'narrator', text: TS.T('ui.sleepText') }], { kind: 'rest', slotCost: n });
    },

    // ------------------------------------------------------------------ ambient villagers & hotspots
    ambientLine(npc) {
      const lines = (npc.lines || []).map((l, i) => ({ l, i })).filter((o) => typeof o.l === 'string' || TS.Conditions.check(o.l.cond));
      if (!lines.length) return '...';
      const pickd = GS().rng.pick(lines);
      if (typeof pickd.l === 'object') TS.Effects.run(pickd.l.effects);
      return TS.Strings.get(npc._k + '.line.' + pickd.i, typeof pickd.l === 'string' ? pickd.l : pickd.l.text);
    },
    // ---- villager friendship: chat / gift / favor / gossip (data/villagers.json)
    villager(id) { return (TS.Data.villagers || {})[id] || {}; },
    friendPts(id) { return GS().friends[id] || 0; },
    friendLevel(id) {
      const th = (TS.Data.villagers && TS.Data.villagers.levels) || [0, 2, 5, 9], p = this.friendPts(id);
      let lv = 0; th.forEach((t, i) => { if (p >= t) lv = i; }); return lv;
    },
    friendName(id) { const n = (TS.Data.villagers && TS.Data.villagers.levelNames) || []; const lv = this.friendLevel(id); return TS.T('friend.' + lv, n[lv] || ('Lv ' + lv)); },
    /** +n friendship; returns an array of extra lines/toasts when a level is reached */
    addFriend(id, n) {
      const before = this.friendLevel(id); GS().friends[id] = this.friendPts(id) + n;
      const after = this.friendLevel(id), out = [];
      if (after > before) {
        out.push(TS.T('friend.up', '{name} is now: {lvl}').replace('{name}', this._npcName(id)).replace('{lvl}', this.friendName(id)));
        const v = this.villager(id), g = GS();
        if (after >= 3 && v.bond && !g.flags['bond_' + id]) { g.setFlag('bond_' + id, true); TS.Effects.run(v.bond.effects); out.bond = TS.Strings.get('villager.' + id + '.bond', v.bond.text); }
      }
      return out;
    },
    _npcName(id) { for (const m of Object.values(TS.Data.maps)) for (const a of m.ambient || []) if (a.id === id) return TS.Strings.get(a._k + '.name', a.name); return id; },
    /** one chat: returns {text, notes[]} -- friendship +1 once per time slot */
    npcChat(npc) {
      const g = GS(), id = npc.id, v = this.villager(id), lv = this.friendLevel(id);
      const pool = [];
      (npc.lines || []).forEach((l, i) => { if (typeof l === 'string' || TS.Conditions.check(l.cond)) pool.push({ i, l }); });
      const extra = (v.chat || []).map((c, i) => ({ c, i })).filter((o) => o.c.level <= lv);
      let text, bonus = null;
      const slotKey = g.day * 4 + g.slot, first = g.npcChat[id] !== slotKey;
      // new rapport lines are shown first, once; later chats fall back to the mix
      const unseen = extra.filter((o) => !g.flags['villc_' + id + '_' + o.i]);
      if (unseen.length && (first || !pool.length)) { const o = unseen[0]; g.setFlag('villc_' + id + '_' + o.i, true); text = TS.Strings.get('villager.' + id + '.chat.' + o.i, o.c.text); }
      else {
        const all = pool.map((o) => ({ k: 'a', o })).concat(extra.map((o) => ({ k: 'b', o })));
        const p = all.length ? g.rng.pick(all) : null;
        if (!p) text = '...';
        else if (p.k === 'a') { if (typeof p.o.l === 'object') TS.Effects.run(p.o.l.effects); text = TS.Strings.get(npc._k + '.line.' + p.o.i, typeof p.o.l === 'string' ? p.o.l : p.o.l.text); }
        else text = TS.Strings.get('villager.' + id + '.chat.' + p.o.i, p.o.c.text);
      }
      const notes = [];
      if (first) { g.npcChat[id] = slotKey; this.addFriend(id, 1).forEach((n) => notes.push(n)); }
      return { text, notes, bond: notes.length && this.friendLevel(id) >= 3 && g.flags['bond_' + id] && !g.flags['bondshown_' + id] ? (g.setFlag('bondshown_' + id, true), TS.Strings.get('villager.' + id + '.bond', (v.bond || {}).text || '')) : null };
    },
    npcCanGift(id) { return !GS().giftedToday['npc_' + id]; },
    npcGift(npc, itemId) {
      const g = GS(), id = npc.id, v = this.villager(id);
      if (!g.removeItem(itemId, 1)) return null;
      g.giftedToday['npc_' + id] = true;
      const liked = (v.likes || []).indexOf(itemId) >= 0;
      const notes = this.addFriend(id, liked ? 3 : 1);
      if (liked) g.addMoney(3);
      return { liked, notes };
    },
    npcFavor(id) {
      const f = this.villager(id).favor, g = GS();
      if (!f || g.flags['favor_' + id + '_done']) return null;
      return { f, asked: !!g.flags['favor_' + id + '_asked'], has: (g.inventory[f.item] || 0) > 0 };
    },
    npcFavorAsk(id) { const f = this.villager(id).favor; GS().setFlag('favor_' + id + '_asked', true); return TS.Strings.get('villager.' + id + '.favor.ask', f.ask); },
    npcFavorDone(id) {
      const f = this.villager(id).favor, g = GS();
      if (!g.removeItem(f.item, 1)) return null;
      g.setFlag('favor_' + id + '_done', true); TS.Effects.run(f.effects);
      return { text: TS.Strings.get('villager.' + id + '.favor.done', f.done), notes: this.addFriend(id, 3) };
    },
    npcGossip(id) {
      const g = GS(), lv = this.friendLevel(id), list = this.villager(id).gossip || [];
      const i = list.findIndex((x, k) => x.level <= lv && !g.flags['goss_' + id + '_' + k]);
      return i < 0 ? null : { i, g: list[i], pending: list.some((x, k) => x.level > lv && !g.flags['goss_' + id + '_' + k]) };
    },
    npcGossipTake(id) {
      const r = this.npcGossip(id); if (!r) return null;
      GS().setFlag('goss_' + id + '_' + r.i, true); TS.Effects.run(r.g.effects);
      return TS.Strings.get('villager.' + id + '.gossip.' + r.i, r.g.text);
    },
    hotspotVisible(hs) {
      return TS.Conditions.check(hs.cond) && (!hs.slots || hs.slots.indexOf(GS().slotName()) >= 0 || hs.alwaysShow);
    },

    /** Known schedule grid for the phone: {mon:{morning:{...}|null,...},...} */
    knownSchedule(h) {
      const k = (GS().knowledge.schedule || {})[h] || {};
      return k;
    },

    // ------------------------------------------------------------------ time
    _advance(n, steps) {
      const g = GS();
      for (let i = 0; i < n; i++) {
        const r = g.stepSlot();
        if (r.over) {
          const id = TS.Endings.evaluate(); g.ending = id;
          steps.push({ type: 'ending', id });
          return;
        }
        this.refreshNPCs();
        steps.push({ type: 'slot', day: g.day, slot: g.slot, weather: g.weather(), newDay: r.newDay });
        if (r.newDay) { TS.Save.autosave(); steps.push({ type: 'autosave' }); }
        const forced = TS.Events.first('forced', []);
        if (forced) { steps.push({ type: 'forced', event: forced, teleport: forced.place || null }); return; }
      }
    },

    /** Dialogue finished: apply costs and compute what the UI must show next. */
    _onEnd(info) {
      const o = info.opts || {}, g = GS();
      const steps = [];
      let finale = false;
      if (o.eventId) {
        const ev = TS.Data.eventsById[o.eventId];
        if (ev) { TS.Events.complete(ev); finale = !!ev.finale; }
      }
      if (o.heroine) {
        this.recordMeaningfulContact(o.heroine, o.kind || 'talk', g.day, g.slot);
        if (TS.PromiseManager) {
          const accepted = TS.PromiseManager.list('accepted').filter(pr => pr.owner === o.heroine);
          const currentSlot = g.slotName();
          const currentLoc = g.location && g.location.map;
          accepted.forEach(pr => {
            const isAttendance = o.kind === 'promise_attendance' ||
                                 (o.promiseId && o.promiseId === pr.id) ||
                                 (pr.targetEvent && o.eventId === pr.targetEvent) ||
                                 (o.eventId && o.eventId === ('event_' + pr.id)) ||
                                 o.isPromiseEvent === true;
            if (isAttendance && pr.dueDay === g.day && pr.slots && pr.slots.indexOf(currentSlot) >= 0 && (!pr.place || pr.place === currentLoc)) {
              TS.PromiseManager.complete(pr.id, {
                day: g.day,
                slot: currentSlot,
                location: currentLoc,
                attendedPromise: pr.id,
                sourceAction: 'promise_attendance'
              });
            }
          });
        }
      }
      const slots = (o.slotCost || 0) + this.pending.slots;
      const goto = this.pending.goto, ending = this.pending.ending;
      this.resetPending();
      if (goto) {
        const p = this.spawnPos(goto.map, goto.spawn);
        this.setLocation(goto.map, p.x, p.y, 'down');
        steps.push({ type: 'teleport', map: goto.map, x: p.x, y: p.y });
      }
      if (ending || finale) {
        const id = ending || TS.Endings.evaluate();
        g.ending = id;
        steps.push({ type: 'ending', id });
      } else if (slots > 0) this._advance(slots, steps);
      this.lastSettle = steps;
      this.events.emit('settled', steps, info);
    },

    /** Called by the UI when it begins handling a forced step. */
    beginForced(step) {
      if (step.teleport) {
        const p = this.spawnPos(step.teleport.map, step.teleport.spawn);
        this.setLocation(step.teleport.map, p.x, p.y, 'down');
      }
      return this.startEvent(step.event);
    },

    /** Start attendance interaction for an accepted promise due right now */
    startPromiseAttendance(promiseId) {
      if (!TS.PromiseManager) return false;
      const p = TS.PromiseManager.get(promiseId);
      if (!p || p.status !== 'accepted') return false;
      const g = GS();
      const currentSlot = g.slotName();
      if (p.dueDay !== g.day || p.slots.indexOf(currentSlot) < 0) {
        TS.warn(`Flow.startPromiseAttendance: promise '${promiseId}' is not due right now (due day ${p.dueDay}, slot ${p.slots.join('/')}; current day ${g.day}, slot ${currentSlot})`);
        return false;
      }
      // VALIDATE before changing either the world or GameState. The authored
      // appointment event is the sole source of attendance completion.
      const ev = p.targetEvent && TS.Data.eventsById && TS.Data.eventsById[p.targetEvent];
      if (!ev || !TS.Data.dialogues[ev.dialogue] || !TS.Data.maps[p.place]) return false;
      // Attendance events have a 'loc == destination' condition; preflight
      // them against the *planned* destination, then restore current state.
      const oldLocMap = g.location.map;
      g.location.map = p.place;
      const eventReady = !TS.Events || TS.Events.canRun(ev, [p.owner]);
      g.location.map = oldLocMap;
      if (!eventReady) return false;
      if (TS.DM && TS.DM.active) return false;
      if (TS.World && TS.World.canvas) {
        if (TS.World.mapId !== p.place || g.location.map !== p.place) {
          const spawn = this.spawnPos(p.place, 'default');
          TS.World.enter(p.place, spawn.x, spawn.y, 'down');
        }
      } else {
        const spawn = this.spawnPos(p.place, 'default') || { x: 5, y: 5 };
        this.setLocation(p.place, spawn.x, spawn.y, 'down');
      }
      // World.enter synchronizes the canonical location, camera, entities,
      // ambience and collision map. No orphaned Flow.setLocation writes.
      return this.startEvent(ev);
    },

    /** Resume point after loading mid-day (a forced event may be due right now). */
    dueForced() { return TS.Events.first('forced', []); },
  };

  TS.Flow = Flow;
})(typeof window !== 'undefined' ? window : globalThis);
