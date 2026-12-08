/* ============================================================================
 * EventManager.js  —  decides which scripted events can fire right now
 *
 * Event JSON (data/events/*.json):
 *   { id, heroine?, trigger: "meet"|"menu"|"enter"|"forced", dialogue, cond:[...],
 *     once:true (default) | repeatable:true + cooldown (days, default 1),
 *     priority:0, slotCost:1, menuLabel?, journal?:{title,text}, goto? }
 *
 *   meet   replaces the normal "Talk" when you speak to the heroine ("!" marker)
 *   menu   extra entry in the heroine's menu (confession, mini-game challenges)
 *   enter  starts by itself when you walk into the map where she is
 *   forced starts by itself at the beginning of a time slot (group events)
 *   random:true + chance:0..1 on a forced event = surprise event: rolled once per slot (deterministic),
 *          at most one per day, and only where its cond matches (e.g. "loc == square")
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;

  const Events = {
    record(id) { return TS.GameState.eventLog[id] || null; },

    /** Has the cooldown / once rule been satisfied? */
    ready(ev) {
      const GS = TS.GameState, rec = this.record(ev.id);
      if (!rec) return true;
      if (!ev.repeatable) return false;
      const cd = ev.cooldown === undefined ? 1 : ev.cooldown;
      if (rec.lastDay === GS.day && cd > 0) return false;        // never twice on the same day
      return GS.day - rec.lastDay >= cd;
    },

    /** Deterministic "dice": the same event gets the same roll in the same slot, so reloading a save never changes it. */
    roll(ev) {
      const GS = TS.GameState, k = ev.id + ':' + GS.day + ':' + GS.slot; let h = 2166136261;
      for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619); }
      return ((h >>> 0) % 10000) / 10000;
    },

    canRun(ev, presentHeroines) {
      if (!this.ready(ev)) return false;
      if (ev.random && TS.GameState.flags.rnd_day === TS.GameState.day && !(this.record(ev.id) && this.record(ev.id).lastDay === TS.GameState.day && this.record(ev.id).lastSlot === TS.GameState.slot)) return false;  // one random event per day
      if (ev.chance !== undefined && this.roll(ev) >= ev.chance) return false;
      if (ev.heroine && ev.trigger !== 'forced' && (presentHeroines || []).indexOf(ev.heroine) < 0) return false;
      return TS.Conditions.check(ev.cond);
    },

    /** All runnable events of a trigger type, best priority first. */
    available(trigger, presentHeroines, heroine) {
      return TS.Data.events
        .filter((e) => e.trigger === trigger && (!heroine || e.heroine === heroine) && this.canRun(e, presentHeroines))
        .sort((a, b) => (b.priority || 0) - (a.priority || 0));
    },

    first(trigger, presentHeroines, heroine) { return this.available(trigger, presentHeroines, heroine)[0] || null; },

    /** Mark an event as played (called when it starts, so a crash can't loop it). */
    markRun(ev) {
      const GS = TS.GameState;
      const rec = GS.eventLog[ev.id] || { count: 0 };
      rec.count++; rec.lastDay = GS.day; rec.lastSlot = GS.slot;
      GS.eventLog[ev.id] = rec;
      GS.setFlag('ev_' + ev.id, true);
      if (ev.random) GS.setFlag('rnd_day', GS.day);
    },

    complete(ev) {
      if (ev.journal) {
        const j = typeof ev.journal === 'object'
          ? { key: ev.id, title: TS.Strings.get(ev._k + '.jtitle', ev.journal.title), text: TS.Strings.get(ev._k + '.jtext', ev.journal.text) }
          : null;
        if (j) TS.GameState.addJournal(j);
        else if (TS.Data.journal[ev.journal]) TS.Effects.run('journal ' + ev.journal);
      }
    },
  };

  TS.Events = Events;
})(typeof window !== 'undefined' ? window : globalThis);
