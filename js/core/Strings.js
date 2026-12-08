/* ============================================================================
 * Strings.js  —  localisation layer
 *
 * Every player-facing string has a KEY. The English text written inline in the
 * JSON files is registered as the default for its key; a language file such as
 * data/strings/vi.json ({ "key": "translated text" }) overrides it.
 *
 * Key patterns (auto-generated when data loads, list them with tools/extract-strings.js):
 *   dialogue lines   <dialogueId>.<nodeId>.text
 *   choices          <dialogueId>.<nodeId>.c<index>.text
 *   characters       char.<id>.name / .title / .bio.<i>.text / .gift.<level>.<i> ...
 *   items            item.<id>.name / .desc
 *   UI labels        ui.*   (data/strings/ui.json)
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;

  const Strings = {
    lang: 'en',
    defaults: Object.create(null),
    tables: Object.create(null),

    register(key, text) { this.defaults[key] = text; },
    loadTable(lang, obj) { this.tables[lang] = Object.assign(this.tables[lang] || {}, obj); },
    languages() { return ['en'].concat(Object.keys(this.tables).filter((l) => l !== 'en')); },
    setLang(l) { this.lang = l; },
    has(key) { return key in this.defaults; },

    /** Look a key up. `fallback` is used when the key is unknown (never throws). */
    get(key, fallback) {
      const t = this.tables[this.lang];
      if (t && t[key] !== undefined) return t[key];
      if (this.defaults[key] !== undefined) return this.defaults[key];
      return fallback !== undefined ? fallback : '[' + key + ']';
    },
    reset() { this.defaults = Object.create(null); this.tables = Object.create(null); this.lang = 'en'; },
  };

  TS.Strings = Strings;
  TS.T = (key, fallback) => Strings.get(key, fallback);
})(typeof window !== 'undefined' ? window : globalThis);
