'use strict';

/* Deterministic harness for the real MiniGames module.
 *
 * The module under test is the published source itself:
 *   currentV2     js/game/MiniGames.js, which is byte-identical (after line
 *                 endings) to script block 37 of index.html at b449855.
 *   historicalV1  the js/game/MiniGames.js block of
 *                 Three Seasons_ One Summer.html.pre_overhaul_bak.
 * The five data/minigames records are identical in both artifacts; the harness
 * loads each revision's own core util/Strings/DataStore/GameState and data
 * bundle, so stats, inventory rewards and string lookups are the real ones.
 *
 * Only presentation and I/O are shimmed: a DOM-like element tree, a recording
 * 2D canvas context, TS.Art/TS.Audio recorders, a virtual clock + timer queue,
 * and Math.random replaced by a scripted/seeded stream. Scoring and timing
 * arithmetic run untouched inside the module.
 */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const P = require('../../../tools/lib/project.js');

const V2_ARTIFACT = path.join(P.ROOT, 'index.html');
const V1_ARTIFACT = path.join(P.ROOT, 'Three Seasons_ One Summer.html.pre_overhaul_bak');
const CORE_MODULES = ['js/core/util.js', 'js/core/Strings.js', 'js/core/DataStore.js', 'js/core/GameState.js'];
const MINIGAMES_MODULE = 'js/game/MiniGames.js';
const GAME_RECORDS = ['minigames/race.json', 'minigames/quiz.json', 'minigames/piano.json', 'minigames/fishing.json', 'minigames/cooking.json'];

let extracted;
async function extractArtifact(filename) {
  if (!extracted) extracted = new Map();
  if (!extracted.has(filename)) {
    const { parseLegacy } = await import('../../../tools/migration/extract-legacy.mjs');
    extracted.set(filename, parseLegacy(fs.readFileSync(filename), filename));
  }
  return extracted.get(filename);
}

/** The real module text for a revision (V2 comes from the checkout, V1 from the artifact). */
async function moduleSource(revision) {
  if (revision === 'currentV2') return fs.readFileSync(path.join(P.ROOT, MINIGAMES_MODULE), 'utf8');
  const { scripts } = await extractArtifact(V1_ARTIFACT);
  const block = scripts.find((s) => s.path === MINIGAMES_MODULE);
  if (!block) throw new Error('historical V1 artifact lacks ' + MINIGAMES_MODULE);
  return block.code.replace(/\r\n/g, '\n');
}

async function revisionContent(revision) {
  if (revision === 'currentV2') {
    const data = P.readContentFiles();
    const modules = {};
    for (const name of CORE_MODULES) modules[name] = fs.readFileSync(path.join(P.ROOT, name), 'utf8');
    return { data, modules, source: 'data/ + js/ at HEAD b449855', html: null };
  }
  if (revision !== 'historicalV1') throw new Error('unknown revision ' + revision);
  const { data, scripts } = await extractArtifact(V1_ARTIFACT);
  const modules = {};
  for (const name of CORE_MODULES) {
    const block = scripts.find((s) => s.path === name);
    if (!block) throw new Error('historical V1 artifact lacks ' + name);
    modules[name] = block.code;
  }
  return { data, modules, source: path.basename(V1_ARTIFACT), html: P.sha256File(V1_ARTIFACT) };
}

function mulberry32(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class ClassList {
  constructor(el) { this.el = el; }
  add(...names) { for (const n of names) if (!this.el._classes.includes(n)) this.el._classes.push(n); }
  remove(...names) { this.el._classes = this.el._classes.filter((c) => !names.includes(c)); }
  contains(name) { return this.el._classes.includes(name); }
  toggle(name, force) {
    const on = force === undefined ? !this.contains(name) : !!force;
    if (on) this.add(name); else this.remove(name);
    return on;
  }
}

function makeContext2D() {
  const gradient = () => ({ addColorStop() {} });
  const ctx = {
    fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '', textAlign: 'left', textBaseline: 'alphabetic', globalAlpha: 1,
    save() {}, restore() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, arcTo() {},
    arc() {}, ellipse() {}, rect() {}, fill() {}, stroke() {}, clearRect() {}, fillRect() {}, strokeRect() {},
    fillText() {}, strokeText() {}, drawImage() {}, translate() {}, scale() {}, rotate() {}, setTransform() {},
    createLinearGradient: gradient, createRadialGradient: gradient, createPattern: () => ({}),
    measureText: (text) => ({ width: String(text).length * 6 }),
  };
  return ctx;
}

class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.width = 300;
    this.height = 150;
    this.onclick = null;
    this._text = '';
    this._classes = [];
    this._listeners = new Map();
    this._ctx = null;
    this.classList = new ClassList(this);
  }
  get className() { return this._classes.join(' '); }
  set className(value) { this._classes = String(value || '').split(/\s+/).filter(Boolean); }
  get textContent() {
    if (this.children.length) return this.children.map((c) => c.textContent).join('');
    return this._text;
  }
  set textContent(value) {
    for (const child of this.children.slice()) this.removeChild(child);
    this._text = value === undefined || value === null ? '' : String(value);
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i >= 0) this.children.splice(i, 1);
    child.parentNode = null;
    return child;
  }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }
  dispatch(type, event) {
    for (const fn of this._listeners.get(type) || []) fn(event || {});
  }
  getContext(kind) {
    if (kind !== '2d') throw new Error('unsupported context ' + kind);
    if (!this._ctx) this._ctx = makeContext2D();
    return this._ctx;
  }
  getBoundingClientRect() { return { left: 0, top: 0, width: this.width, height: this.height }; }
}

function createClock() {
  const timers = new Map();
  const clock = { now: 0, seq: 0 };
  clock.setTimeout = (fn, ms) => {
    const id = ++clock.seq;
    timers.set(id, { fn, due: clock.now + Math.max(0, Number(ms) || 0) });
    return id;
  };
  clock.clearTimeout = (id) => { timers.delete(id); };
  clock.advance = (ms) => {
    if (!(ms >= 0)) throw new Error('advance takes a non-negative duration');
    const target = clock.now + ms;
    let guard = 0;
    for (;;) {
      let dueId = null, due = null;
      for (const [id, timer] of timers) {
        if (timer.due > target) continue;
        if (!due || timer.due < due.due || (timer.due === due.due && id < dueId)) { due = timer; dueId = id; }
      }
      if (!due) break;
      timers.delete(dueId);
      clock.now = due.due;
      due.fn();
      if (++guard > 100000) throw new Error('timer loop did not settle');
    }
    clock.now = target;
  };
  clock.pending = () => timers.size;
  return clock;
}

function createSession({ revision = 'currentV2', seed = 42, moduleCode, data }) {
  const clock = createClock();
  const document = { readyState: 'loading', elements: [] };
  document.createElement = (tag) => { const el = new El(tag); document.elements.push(el); return el; };
  const ctx = vm.createContext({
    document,
    performance: { now: () => clock.now },
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    console: { warn() {}, error() {}, log() {} },
    localStorage: (() => {
      const mem = new Map();
      return {
        getItem: (k) => (mem.has(String(k)) ? mem.get(String(k)) : null),
        setItem: (k, v) => mem.set(String(k), String(v)),
        removeItem: (k) => mem.delete(String(k)),
      };
    })(),
    oracleRandom: () => randomState.next(),
  });
  vm.runInContext('window = globalThis;', ctx);

  const randomState = {
    draws: [],
    mode: 'seed',
    script: [],
    last: 0.5,
    seeded: mulberry32(seed),
    next() {
      let value;
      if (this.script.length) value = this.script.shift();
      else if (this.mode === 'script') value = this.last;
      else value = this.seeded();
      this.last = value;
      this.draws.push(value);
      return value;
    },
  };
  const MathProxy = vm.runInContext('Math', ctx);
  MathProxy.random = function random() { return randomState.next(); };

  for (const name of CORE_MODULES) new vm.Script(data.modules[name], { filename: name }).runInContext(ctx);
  ctx.TS.quiet = true;
  ctx.TS.warnings.length = 0;

  const content = JSON.stringify(data.data);
  ctx.__content = content;
  vm.runInContext('TS.Data.loadFiles(JSON.parse(__content)); delete __content;', ctx);

  const faces = [];
  const sfx = [];
  ctx.TS.Art = {
    drawPortrait: (c, who, expr) => { faces.push({ who, expr }); },
    roundRect(c, x, y, w, h, r) {
      const radius = Math.min(r, w / 2, h / 2);
      c.beginPath(); c.moveTo(x + radius, y);
      c.arcTo(x + w, y, x + w, y + h, radius);
      c.arcTo(x + w, y + h, x, y + h, radius);
      c.arcTo(x, y + h, x, y, radius);
      c.arcTo(x, y, x + w, y, radius);
      c.closePath();
    },
  };
  ctx.TS.Audio = { sfx: (key) => { sfx.push(key); } };
  ctx.TS.UI = {
    h(tag, cls, text) {
      const el = document.createElement(tag);
      if (cls) el.className = cls;
      if (text !== undefined && text !== null) el.textContent = text;
      return el;
    },
    T: (key, fallback, vars) => ctx.TS.util.fmt(ctx.TS.Strings.get('ui.' + key, fallback), vars),
  };

  new vm.Script(moduleCode, { filename: MINIGAMES_MODULE }).runInContext(ctx);

  const session = {
    revision,
    seed,
    TS: ctx.TS,
    document,
    clock,
    random: randomState,
    faces,
    sfx,
    advance: (ms) => clock.advance(ms),
    pending: () => clock.pending(),
    byClass(token) { return document.elements.filter((el) => el.classList.contains(token)); },
    byClassIn(root, token) {
      const out = [];
      (function walk(el) { if (el.classList.contains(token)) out.push(el); for (const c of el.children) walk(c); })(root);
      return out;
    },
    T(key, fallback, vars) { return ctx.TS.UI.T(key, fallback, vars); },
    /** Run a game through the real MG.run, recording delivered tiers. */
    start(game, params) {
      const parent = { el: document.createElement('div') };
      const tiers = [];
      const inst = ctx.TS.MiniGames.run(game, params || {}, (tier) => tiers.push(tier), parent);
      return { parent, inst, tiers };
    },
    resetWarnings() { ctx.TS.warnings.length = 0; },
    getWarnings() { return Array.from(ctx.TS.warnings); },
    gameConfig(name) { return ctx.TS.Data.minigames[name]; },
    dispose() { document.elements.length = 0; },
  };
  return session;
}

async function createMinigameSession(options = {}) {
  const revision = options.revision || 'currentV2';
  const content = await revisionContent(revision);
  const moduleCode = options.moduleCode || await moduleSource(revision);
  return createSession({ revision, seed: options.seed, moduleCode, data: content });
}

/** Scripted randomness: values are consumed in order, then the last one repeats. */
function scriptRandom(session, values) {
  session.random.mode = 'script';
  session.random.script = values.slice();
  session.random.last = values.length ? values[values.length - 1] : 0.5;
}

/** The rendered quiz option buttons for the current question, with their text. */
function quizOptions(session, run) {
  return session.byClassIn(run.parent.el, 'quiz-opt').map((el) => ({
    el,
    num: el.children[0] ? el.children[0].textContent : undefined,
    text: el.children[1] ? el.children[1].textContent : '',
  }));
}

module.exports = {
  createMinigameSession,
  scriptRandom,
  quizOptions,
  moduleSource,
  GAME_RECORDS,
  V1_ARTIFACT,
  V2_ARTIFACT,
};
