/* ============================================================================
 * util.js  —  tiny shared helpers (event emitter, seeded RNG, misc)
 * Everything in the game hangs off the global `TS` namespace so the same files
 * run in the browser (plain <script> tags) and in Node (tools/ use vm).
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = (root.TS = root.TS || {});

  /** Minimal event emitter. */
  class Emitter {
    constructor() { this.h = Object.create(null); }
    on(ev, fn) { (this.h[ev] = this.h[ev] || []).push(fn); return () => this.off(ev, fn); }
    off(ev, fn) { this.h[ev] = (this.h[ev] || []).filter((f) => f !== fn); }
    emit(ev, ...args) { (this.h[ev] || []).slice().forEach((f) => { try { f(...args); } catch (e) { TS.warn('listener for "' + ev + '" threw: ' + (e && e.stack || e)); } }); }
  }

  /** Seeded RNG (mulberry32). The state is a single int so it can live in save files. */
  class RNG {
    constructor(seed) { this.s = (seed >>> 0) || 1; }
    next() {
      this.s = (this.s + 0x6d2b79f5) | 0;
      let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    int(n) { return Math.floor(this.next() * n); }
    pick(arr) { return arr.length ? arr[this.int(arr.length)] : undefined; }
    weighted(map) {
      const keys = Object.keys(map);
      const total = keys.reduce((a, k) => a + map[k], 0);
      let r = this.next() * total;
      for (const k of keys) { r -= map[k]; if (r <= 0) return k; }
      return keys[keys.length - 1];
    }
  }

  const util = {
    clamp: (v, a, b) => Math.max(a, Math.min(b, v)),
    deepClone: (o) => JSON.parse(JSON.stringify(o)),
    isObj: (o) => o !== null && typeof o === 'object' && !Array.isArray(o),
    /** Replace {token} placeholders. Unknown tokens are left untouched. */
    fmt(str, vars) {
      return String(str).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] !== undefined ? vars[k] : m));
    },
    cap: (s) => (s ? s[0].toUpperCase() + s.slice(1) : s),
  };

  /** Soft warnings: collected so tests can assert "no runtime warnings". */
  TS.warnings = [];
  TS.warn = function (msg) {
    TS.warnings.push(String(msg));
    if (typeof console !== 'undefined' && !TS.quiet) console.warn('[TS] ' + msg);
  };

  TS.Emitter = Emitter;
  TS.RNG = RNG;
  TS.util = util;

  /** Storage abstraction: localStorage when allowed, in-memory otherwise (tests, blocked iframes). */
  const mem = {};
  const memoryStorage = {
    getItem: (k) => (k in mem ? mem[k] : null),
    setItem: (k, v) => { mem[k] = String(v); },
    removeItem: (k) => { delete mem[k]; },
  };
  let storage = memoryStorage;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('__ts_probe', '1');
      localStorage.removeItem('__ts_probe');
      storage = localStorage;
    }
  } catch (e) { storage = memoryStorage; }
  TS.Platform = { storage, memoryStorage, isBrowser: typeof window !== 'undefined' && typeof document !== 'undefined' };
})(typeof window !== 'undefined' ? window : globalThis);
