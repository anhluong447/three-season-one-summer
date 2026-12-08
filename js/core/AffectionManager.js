/* ============================================================================
 * AffectionManager.js  —  hidden 0-100 affection per heroine, shown as hearts/stage
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;

  const Affection = {
    thresholds() { return TS.Data.config.stageThresholds || [0, 30, 65]; },

    value(h) { return TS.GameState.affection[h] || 0; },
    stage(h) {
      const v = this.value(h), t = this.thresholds();
      return v >= t[2] ? 3 : v >= t[1] ? 2 : 1;
    },
    /** 0..5 in half-heart steps (e.g. 3.5) */
    hearts(h) { return Math.floor((this.value(h) / 20) * 2) / 2; },
    stageName(h) {
      const c = TS.Data.characters[h];
      const i = this.stage(h) - 1;
      return TS.Strings.get(c._k + '.stage.' + i, (c.stageNames || [])[i] || 'Stage ' + (i + 1));
    },
    /** nickname the heroine uses for the player at her current stage */
    nickname(h) {
      const c = TS.Data.characters[h];
      if (!c || !c.nicknames) return TS.GameState.playerName;
      const i = this.stage(h) - 1;
      const raw = TS.Strings.get(c._k + '.nick.' + i, c.nicknames[i] || TS.GameState.playerName);
      return TS.util.fmt(raw, { player: TS.GameState.playerName });
    },

    /**
     * Change affection. ctx.kind==='talk' && ctx.repeat halves positive gains
     * (talking to the same girl twice in one day has diminishing returns).
     */
    add(h, delta, ctx) {
      const GS = TS.GameState;
      if (!TS.Data.characters[h]) { TS.warn('aff: unknown heroine ' + h); return 0; }
      delta = Number(delta) || 0;
      if (ctx && ctx.kind === 'talk' && ctx.repeat && delta > 0) delta = Math.floor(delta * 0.5);
      const before = this.value(h), stageBefore = this.stage(h);
      GS.affection[h] = TS.util.clamp(before + delta, 0, 100);
      const applied = GS.affection[h] - before;
      if (applied !== 0) GS.events.emit('affection', { heroine: h, delta: applied, before, after: GS.affection[h], stageBefore, stageAfter: this.stage(h) });
      return applied;
    },

    /** Tag-weighted change: the same choice lands differently on each heroine. */
    addTag(h, tag, base, ctx) {
      const c = TS.Data.characters[h];
      if (!c) { TS.warn('tag: unknown heroine ' + h); return 0; }
      const w = c.tagWeights && c.tagWeights[tag] !== undefined ? c.tagWeights[tag] : 1;
      base = Number(base) || 0;
      let d = Math.round(base * w);
      if (d === 0 && base !== 0 && w !== 0) d = Math.sign(base * w);
      return this.add(h, d, ctx);
    },

    /** How does `h` feel about item `id`?  -> 'love' | 'like' | 'neutral' | 'dislike' */
    giftLevel(h, id) {
      const c = TS.Data.characters[h], it = TS.Data.items[id];
      if (!c || !it) return 'neutral';
      if ((c.likes || []).indexOf(id) >= 0) return 'love';
      if ((c.dislikes || []).indexOf(id) >= 0) return 'dislike';
      const tags = it.tags || [];
      if ((c.dislikeTags || []).some((t) => tags.indexOf(t) >= 0)) return 'dislike';
      if ((c.likeTags || []).some((t) => tags.indexOf(t) >= 0)) return 'like';
      return 'neutral';
    },
    giftDelta(level) { return (TS.Data.config.giftDeltas || { love: 8, like: 4, neutral: 1, dislike: -4 })[level] || 0; },
  };

  TS.Affection = Affection;
})(typeof window !== 'undefined' ? window : globalThis);
