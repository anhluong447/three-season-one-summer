/* ============================================================================
 * SaveManager.js  —  3 manual slots + 1 autosave, JSON in localStorage
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;
  const PREFIX = 'threeSeasons.save.';
  const VERSION = 2;

  const Save = {
    SLOTS: [1, 2, 3],
    AUTO: 'auto',

    _key(slot) { return PREFIX + slot; },

    migrateSave(state) {
      if (!state) return state;

      // 1. Sanitize top-level primitives & corrupted fields
      state.day = Math.max(1, Number(state.day) || 1);
      state.slot = Math.max(0, Math.min(3, Number(state.slot) || 0));
      state.money = Math.max(0, Number(state.money) || 0);
      state.flags = state.flags || {};
      state.inventory = state.inventory || {};
      state.journal = state.journal || [];
      state.stats = state.stats || { charm: 0, intellect: 0, fitness: 0 };
      ['charm', 'intellect', 'fitness'].forEach(st => {
        state.stats[st] = Math.max(0, Math.min(10, Number(state.stats[st]) || 0));
      });
      state.affection = state.affection || {};

      const v = state.version || 1;
      if (v < 2) {
        state.version = 2;
        state.relationship = state.relationship || {};
        state.rival = state.rival || {};
        state.promises = state.promises || { byId: {}, history: [] };
        state.rumors = state.rumors || { active: [], knownByPlayer: [], history: [] };
        state.memories = state.memories || { recorded: [], scars: { mira: {}, yuki: {}, rin: {} } };
        state.meaningfulContact = state.meaningfulContact || {};

        const heroines = TS.Data.heroineIds || ['mira', 'yuki', 'rin'];
        heroines.forEach(h => {
          const flags = state.flags;
          let status = 'unmet';
          let rivalPhase = 'dormant';
          let initialTrust = 50;
          let initialSecurity = 50;
          let initialResentment = 0;

          // Resolve contradictory legacy flags & map states
          if (flags['lost_' + h]) {
            status = 'lost';
            rivalPhase = 'won';
            delete flags['romance_' + h]; // Contradiction resolved: cannot be lost AND romancing!
            flags['near_' + h] = true;
            flags['rival_' + h] = true;
            initialTrust = 20;
            initialSecurity = 10;
            initialResentment = 40;
          } else if (flags['committed'] && flags['romance_' + h]) {
            status = 'dating';
            rivalPhase = 'withdrawn';
            flags['met_' + h] = true;
            flags['near_' + h] = false;
            flags['rival_' + h] = false;
            initialTrust = 75;
            initialSecurity = 80;
            initialResentment = 0;
          } else if (flags['romance_' + h]) {
            status = 'close';
            rivalPhase = 'courting';
            flags['met_' + h] = true;
            initialTrust = 65;
            initialSecurity = 65;
          } else if (flags['rival_' + h]) {
            status = 'strained';
            rivalPhase = 'threatening';
            flags['met_' + h] = true;
            flags['near_' + h] = true;
            flags['rival_' + h] = true;
            initialTrust = 35;
            initialSecurity = 30;
            initialResentment = 30;
          } else if (flags['near_' + h]) {
            status = 'close';
            rivalPhase = 'courting';
            flags['met_' + h] = true;
            flags['rival_' + h] = false;
            initialTrust = 50;
            initialSecurity = 45;
          } else if (flags['met_' + h]) {
            status = 'acquaintance';
            rivalPhase = 'dormant';
          } else {
            // Unmet: regardless of legacy affection value, stays unmet & dormant
            status = 'unmet';
            rivalPhase = 'dormant';
            flags['near_' + h] = false;
            flags['rival_' + h] = false;
            flags['lost_' + h] = false;
            flags['romance_' + h] = false;
          }

          if (!state.relationship[h]) {
            state.relationship[h] = {
              trust: initialTrust,
              security: initialSecurity,
              resentment: initialResentment,
              commitment: status === 'dating' ? 'exclusive' : 'none',
              status,
              scars: [],
              lastMeaningfulContactDay: null,
              neglectDays: 0,
              lastRepairedDay: null
            };
          }
          if (!state.rival[h]) {
            state.rival[h] = {
              phase: rivalPhase,
              interest: rivalPhase === 'won' ? 100 : (rivalPhase === 'threatening' ? 60 : (rivalPhase === 'courting' ? 35 : (rivalPhase === 'withdrawn' ? 0 : 0))),
              influence: rivalPhase === 'won' ? 100 : (rivalPhase === 'threatening' ? 65 : (rivalPhase === 'courting' ? 35 : (rivalPhase === 'withdrawn' ? 0 : 0))),
              intel: [],
              strategy: 'none',
              lastActionDay: null,
              warningCount: rivalPhase === 'threatening' || rivalPhase === 'won' ? 1 : 0,
              warningDay: rivalPhase === 'threatening' ? state.day : null,
              confrontationOutcome: null,
              daysInPhase: 0
            };
          }
        });
      }
      return state;
    },

    /** Metadata for the Save/Load screens (never throws on corrupt data). */
    list() {
      return ['auto', 1, 2, 3].map((slot) => {
        const info = { slot, exists: false };
        try {
          const raw = TS.Platform.storage.getItem(this._key(slot));
          if (raw) {
            const o = JSON.parse(raw);
            if (o && o.state && o.meta) { info.exists = true; info.meta = o.meta; }
          }
        } catch (e) { info.corrupt = true; }
        return info;
      });
    },

    _meta() {
      const GS = TS.GameState;
      const map = TS.Data.maps[GS.location.map];
      return {
        version: VERSION, savedAt: Date.now(), name: GS.playerName, day: GS.day, slot: GS.slot,
        place: map ? TS.Data.t(map, 'name') : GS.location.map,
        hearts: TS.Data.heroineIds.map((h) => TS.Affection.hearts(h)),
      };
    },

    save(slot) {
      try {
        const payload = { meta: this._meta(), state: TS.GameState.serialize(), flowLocation: TS.Flow ? TS.Flow.snapshot() : null };
        TS.Platform.storage.setItem(this._key(slot), JSON.stringify(payload));
        return true;
      } catch (e) { TS.warn('save failed: ' + e.message); return false; }
    },

    autosave() { return this.save('auto'); },

    load(slot) {
      try {
        const raw = TS.Platform.storage.getItem(this._key(slot));
        if (!raw) return false;
        const o = JSON.parse(raw);
        if (!o || !o.state) return false;
        const migrated = this.migrateSave(o.state);
        TS.GameState.deserialize(migrated);
        if (TS.Flow) TS.Flow.afterLoad(o.flowLocation);
        return true;
      } catch (e) { TS.warn('load failed: ' + e.message); return false; }
    },

    remove(slot) { try { TS.Platform.storage.removeItem(this._key(slot)); } catch (e) { /* ignore */ } },
    hasAny() { return this.list().some((s) => s.exists); },
  };

  TS.Save = Save;
  TS.SaveManager = Save;
})(typeof window !== 'undefined' ? window : globalThis);
