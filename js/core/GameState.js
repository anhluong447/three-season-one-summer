/* ============================================================================
 * GameState.js  —  the single source of truth for a playthrough (autoload #1)
 * Day, time slot, money, stats, flags, inventory, affection, journal, knowledge.
 * Everything here is plain JSON so SaveManager can persist it directly.
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;
  const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const SLOTS = ['morning', 'afternoon', 'evening', 'night'];
  const STATS = ['charm', 'intellect', 'fitness'];

  const GS = {
    events: new TS.Emitter(),
    WEEKDAYS, SLOTS, STATS,
    rng: new TS.RNG(1),

    // ---- persistent fields (see defaults() ) ----
    version: 1, playerName: 'Alex', day: 1, slot: 0, money: 0,
    stats: { charm: 0, intellect: 0, fitness: 0 },
    affection: {}, flags: {}, inventory: {}, journal: [],
    forecast: [], location: { map: 'home', x: 5, y: 6, dir: 'down' },
    seen: {}, eventLog: {}, talkCount: {}, talkedToday: {}, giftedToday: {}, outingLast: {}, friends: {}, npcChat: {}, collected: {}, photos: [],
    knowledge: { schedule: {}, bio: {}, gifts: {} }, ending: null, playSlots: 0,

    defaults() {
      const cfg = TS.Data.config || {};
      const aff = {}, rel = {}, riv = {};
      const initialAff = cfg.initialAffection !== undefined ? cfg.initialAffection : 0;
      (TS.Data.heroineIds || []).forEach((h) => {
        aff[h] = initialAff;
        rel[h] = {
          trust: 50, security: 50, resentment: 0, commitment: 'none',
          status: 'unmet', scars: [], lastMeaningfulContactDay: null,
          neglectDays: 0, lastRepairedDay: null
        };
        riv[h] = {
          phase: 'dormant', interest: 0, influence: 0, intel: [],
          strategy: 'none', lastActionDay: null, warningCount: 0,
          confrontationOutcome: null, daysInPhase: 0
        };
      });
      return {
        version: 2, playerName: 'Alex', day: cfg.startDay || 1, slot: 0,
        money: cfg.startMoney !== undefined ? cfg.startMoney : 60,
        stats: { charm: 0, intellect: 0, fitness: 0 },
        affection: aff, relationship: rel, rival: riv,
        promises: { byId: {}, history: [] },
        rumors: { active: [], knownByPlayer: [], history: [] },
        memories: { recorded: [], scars: { mira: {}, yuki: {}, rin: {} } },
        meaningfulContact: {},
        flags: {}, inventory: {}, journal: [], forecast: [],
        location: { map: cfg.startMap || 'home', x: 5, y: 6, dir: 'down' },
        seen: {}, eventLog: {}, talkCount: {}, talkedToday: {}, giftedToday: {}, outingLast: {}, friends: {}, npcChat: {}, collected: {}, photos: [],
        knowledge: { schedule: {}, bio: {}, gifts: {} }, ending: null, playSlots: 0, rngState: 1,
      };
    },

    newGame(name, seed) {
      const d = this.defaults();
      Object.assign(this, d);
      this.playerName = (name || 'Alex').trim().slice(0, 14) || 'Alex';
      seed = seed === undefined ? (Date.now() & 0x7fffffff) : seed;
      this.rng = new TS.RNG(seed);
      this.rngState = this.rng.s >>> 0;
      this._buildForecast();
      const start = (TS.Data.maps[d.location.map] || {}).spawns;
      if (start && start.start) { this.location.x = start.start[0]; this.location.y = start.start[1]; }
      this.events.emit('reset');
    },

    /** Weather for every day is rolled once (seeded) so loading a save never changes it. */
    _buildForecast() {
      const cfg = TS.Data.config;
      const days = cfg.days || 30;
      const forced = cfg.forcedWeather || {};
      this.forecast = [];
      for (let d = 1; d <= days + 1; d++) {
        this.forecast[d] = forced[d] || this.rng.weighted(cfg.weatherWeights || { sunny: 0.5, cloudy: 0.3, rain: 0.2 });
      }
      this.rngState = this.rng.s >>> 0;
    },

    /** Restore from a saved object, tolerating missing / extra fields (older saves, new heroines). */
    deserialize(obj) {
      const d = this.defaults();
      const src = obj || {};
      for (const k of Object.keys(d)) this[k] = src[k] !== undefined ? TS.util.deepClone(src[k]) : d[k];
      this.stats = Object.assign({ charm: 0, intellect: 0, fitness: 0 }, src.stats || {});
      this.affection = Object.assign(d.affection, src.affection || {});
      this.relationship = Object.assign(d.relationship, src.relationship || {});
      this.rival = Object.assign(d.rival, src.rival || {});
      this.promises = Object.assign(d.promises, src.promises || {});
      this.rumors = Object.assign(d.rumors, src.rumors || {});
      this.memories = Object.assign(d.memories, src.memories || {});
      this.meaningfulContact = Object.assign(d.meaningfulContact, src.meaningfulContact || {});
      this.knowledge = Object.assign({ schedule: {}, bio: {}, gifts: {} }, src.knowledge || {});
      this.location = Object.assign(d.location, src.location || {});
      this.rng = new TS.RNG(src.rngState || 1);
      if (!Array.isArray(this.forecast) || this.forecast.length < 2) this._buildForecast();
      this.slot = TS.util.clamp(Number(this.slot) || 0, 0, 3);
      this.day = Math.max(1, Number(this.day) || 1);
      this.events.emit('reset');
    },

    serialize() {
      this.rngState = this.rng.s >>> 0;
      const o = {};
      for (const k of Object.keys(this.defaults())) o[k] = TS.util.deepClone(this[k]);
      return o;
    },

    // ---------------------------------------------------------------- time
    slotName() { return SLOTS[this.slot]; },
    weekdayIndex() { const start = (TS.Data.config.startWeekday || 0); return (start + this.day - 1) % 7; },
    weekday() { return WEEKDAYS[this.weekdayIndex()]; },
    weather(day) { return this.forecast[day || this.day] || 'sunny'; },
    daysTotal() { return TS.Data.config.days || 30; },

    /** Move the clock one slot forward. Returns {newDay, over}. Pure state change: Flow does the rest. */
    stepSlot() {
      this.playSlots++;
      this.slot++;
      let newDay = false;
      if (this.slot > 3) {
        this.slot = 0; this.day++; newDay = true;
        this.talkedToday = {}; this.giftedToday = {};
        if (TS.WorldTick && typeof TS.WorldTick.onNewDay === 'function') {
          TS.WorldTick.onNewDay(this.day);
        }
      }
      const over = this.day > this.daysTotal();
      this.events.emit('slot', { newDay, over });
      return { newDay, over };
    },

    // ---------------------------------------------------------------- flags
    flag(name) { const v = this.flags[name]; return v === undefined ? false : v; },
    setFlag(name, v) {
      const val = v === undefined ? true : v;
      this.flags[name] = val;

      if (TS.RelationshipManager) {
        if (name.startsWith('romance_') && val) {
          const h = name.slice(8);
          if (this.flag('committed')) {
            TS.RelationshipManager.transition(h, 'dating', 'flag_romance_committed');
            TS.RelationshipManager.apply(h, { trust: 30, security: 30 }, 'confession');
          }
        } else if (name === 'committed' && val) {
          ['mira', 'yuki', 'rin'].forEach(h => {
            if (this.flag('romance_' + h)) {
              TS.RelationshipManager.transition(h, 'dating', 'flag_romance_committed');
              TS.RelationshipManager.apply(h, { trust: 30, security: 30 }, 'confession');
            }
          });
        } else if (name.startsWith('lost_') && val) {
          const h = name.slice(5);
          TS.RelationshipManager.transition(h, 'lost', 'flag_lost');
          if (TS.RivalManager) TS.RivalManager.setPhase(h, 'won', 'flag_lost');
        }
      }
    },
    clearFlag(name) { delete this.flags[name]; },
    incFlag(name, n) { this.flags[name] = (Number(this.flags[name]) || 0) + (n === undefined ? 1 : n); return this.flags[name]; },

    // ---------------------------------------------------------------- money / stats / items
    addMoney(n) {
      const before = this.money;
      this.money = Math.max(0, this.money + n);
      if (this.money !== before) this.events.emit('toast', { kind: 'money', amount: this.money - before });
    },
    addStat(name, n) {
      if (STATS.indexOf(name) < 0) { TS.warn('unknown stat ' + name); return; }
      const cap = TS.Data.config.statCap || 10;
      const before = this.stats[name] || 0;
      this.stats[name] = TS.util.clamp(before + n, 0, cap);
      if (this.stats[name] !== before) this.events.emit('toast', { kind: 'stat', stat: name, amount: this.stats[name] - before });
    },
    countItem(id) { return this.inventory[id] || 0; },
    addItem(id, n) {
      n = n === undefined ? 1 : n;
      if (!TS.Data.items[id]) { TS.warn('give: unknown item ' + id); return; }
      this.inventory[id] = (this.inventory[id] || 0) + n;
      if (this.inventory[id] <= 0) delete this.inventory[id];
      this.events.emit('toast', { kind: 'item', item: id, amount: n });
    },
    removeItem(id, n) {
      n = n === undefined ? 1 : n;
      if ((this.inventory[id] || 0) < n) return false;
      this.inventory[id] -= n;
      if (this.inventory[id] <= 0) delete this.inventory[id];
      return true;
    },

    // ---------------------------------------------------------------- journal
    addJournal(entry) {
      // entry: {key?, title, text, type?, day?, slot?} - duplicates (same key) are ignored
      if (entry.key && this.journal.some((j) => j.key === entry.key)) return;
      this.journal.push({
        key: entry.key || null,
        day: entry.day !== undefined ? entry.day : this.day,
        slot: entry.slot !== undefined ? entry.slot : this.slot,
        type: entry.type || null,
        title: entry.title,
        text: entry.text
      });
      this.events.emit('toast', { kind: 'journal', title: entry.title });
    },

    // ---------------------------------------------------------------- condition resolver
    resolve(path) {
      const p = path.split('.');
      const A = TS.Affection;
      switch (p[0]) {
        case 'day': return this.day;
        case 'slot': return SLOTS[this.slot];
        case 'slotIndex': return this.slot;
        case 'weekday': return this.weekday();
        case 'weather': return this.weather();
        case 'money': return this.money;
        case 'loc': return this.location.map;
        case 'aff': return this.affection[p[1]] || 0;
        case 'stage': return A.stage(p[1]);
        case 'hearts': return A.hearts(p[1]);
        case 'stat': return this.stats[p[1]] || 0;
        case 'flag': { const v = this.flags[p[1]]; return v === undefined ? false : v; }
        case 'item': return this.inventory[p[1]] || 0;
        case 'ev': return (this.eventLog[p[1]] && this.eventLog[p[1]].count) || 0;
        case 'seen': return this.seen[p[1]] || 0;
        case 'talks': return this.talkCount[p[1]] || 0;
        case 'present': return TS.Flow && TS.Flow.isPresent(p[1], this.location.map) ? 1 : 0;
        case 'affTotal': return TS.Data.heroineIds.reduce((a, h) => a + (this.affection[h] || 0), 0);
        case 'affMax': return TS.Data.heroineIds.reduce((a, h) => Math.max(a, this.affection[h] || 0), 0);
        case 'friendsCount': return TS.Data.heroineIds.filter((h) => A.stage(h) >= 2).length;
        case 'heartsTotal': return TS.Data.heroineIds.reduce((a, h) => a + A.hearts(h), 0);
        case 'rel': {
          const rm = TS.RelationshipManager;
          const h = p[1], field = p[2];
          if (!rm || !h || !field) return 0;
          if (field === 'status') return rm.get(h).status;
          if (field === 'has_scar') return rm.hasScar(h, p[3]);
          return rm.get(h)[field] !== undefined ? rm.get(h)[field] : 0;
        }
        case 'rival': {
          const rm = TS.RivalManager;
          const h = p[1], field = p[2];
          if (!rm || !h || !field) return 0;
          return rm.get(h)[field] !== undefined ? rm.get(h)[field] : 0;
        }
        case 'promise': {
          const pm = TS.PromiseManager;
          if (!pm) return 'none';
          if (p[1] === 'has_conflict') return pm.list('accepted').some(x => x.hasConflict);
          const pr = pm.get(p[1]);
          const field = p[2] || 'status';
          if (!pr) return field === 'status' ? 'none' : null;
          return pr[field] !== undefined ? pr[field] : null;
        }
        case 'rumor': {
          const rm = TS.RumorManager;
          if (!rm) return false;
          const rId = p[1], field = p[2];
          const r = rm.get().active.find(x => x.id === rId || x.templateId === rId);
          if (!r) {
            if (field === 'known_by_player') return rm.get().knownByPlayer.indexOf(rId) >= 0;
            return field === 'active' ? false : null;
          }
          if (field === 'active') return !r.resolved;
          if (field === 'heard_by') return r.heardBy.indexOf(p[3]) >= 0;
          if (field === 'believed_by') return r.believedBy.indexOf(p[3]) >= 0;
          if (field === 'known_by_player') {
            return rm.get().knownByPlayer.indexOf(r.id) >= 0 ||
                   rm.get().knownByPlayer.indexOf(r.templateId) >= 0 ||
                   rm.get().knownByPlayer.indexOf(rId) >= 0;
          }
          return r[field] !== undefined ? r[field] : null;
        }
        case 'memory': {
          const mm = TS.MemoryManager;
          if (!mm) return false;
          return mm.has(p[1]);
        }
        case 'scar': {
          const mm = TS.MemoryManager;
          if (!mm) return false;
          const h = p[1], scarId = p[2], field = p[3] || 'repaired';
          const sc = mm.getScar(h, scarId);
          if (!sc) return field === 'has' ? false : null;
          if (field === 'has') return !sc.repaired;
          if (field === 'repaired') return !!sc.repaired;
          if (field === 'step') return sc.repairStepIndex;
          return sc[field] !== undefined ? sc[field] : null;
        }
      }
      return undefined;
    },
  };

  TS.GameState = GS;
})(typeof window !== 'undefined' ? window : globalThis);
