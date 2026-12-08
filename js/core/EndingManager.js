/* ============================================================================
 * EndingManager.js  —  picks the ending from data/endings/*.json
 *   { id, title, cond, priority, bg, epilogue:[paragraphs] }   highest priority match wins
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;

  const Endings = {
    evaluate() {
      for (const e of TS.Data.endings) if (TS.Conditions.check(e.cond)) return e.id;
      return (TS.Data.endings[TS.Data.endings.length - 1] || {}).id || null;
    },
    get(id) { return TS.Data.endings.find((e) => e.id === id) || null; },
    paragraphs(e) { return (e.epilogue || []).map((p, i) => TS.Strings.get(e._k + '.epilogue.' + i, p).replace(/\{player\}/g, TS.GameState.playerName)); },
  };

  TS.Endings = Endings;
})(typeof window !== 'undefined' ? window : globalThis);
