/* tools/content/lib.js  —  shared content-audit helpers (R00.03)
 *
 * Loads data/*.json twice, on purpose:
 *   - `raw` keeps the parsed source tree exactly as shipped (no derived fields),
 *   - `TS.Data` is built by the real data layer (util/Strings/Conditions/
 *     DataStore/GameState/Effects/... in tools/modules.json order), so `_k` /
 *     `_file` metadata, string registration and the condition/effect grammar
 *     are the ones the game actually uses.
 *
 * The data layer is executed in a vm context with no DOM, storage or network.
 * That context is a convenience isolation for the data layer, not a security
 * boundary: `vm` runs the checkout's own js/core modules with full host
 * privileges, so audit only a trusted checkout. This is NOT the R00.04 runtime
 * oracle: no Flow/EventManager session is simulated and no gameplay state is
 * advanced.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const project = require('../lib/project');

const ROOT = project.ROOT;
const REPORT_DIR = 'reports/phase-a/r00';

// ---------------------------------------------------------------- generic helpers
function count(obj) { return obj ? Object.keys(obj).length : 0; }

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function sortById(list) {
  return list.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function sourceExists(relPath) {
  try { return fs.statSync(path.join(ROOT, relPath)).isFile(); } catch (e) { return false; }
}

function readSource(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

// ---------------------------------------------------------------- JSON duplicate keys
/**
 * JSON.parse silently keeps the last of duplicate object keys. Walk the raw
 * text and record every repeated key inside the same object scope.
 * String-aware; returns [{key, line}].
 */
function scanDuplicateKeys(text) {
  const out = [];
  const stack = [];
  let i = 0;
  let line = 1;
  const n = text.length;

  while (i < n) {
    const c = text[i];

    if (c === '"') {
      const startLine = line;
      let j = i + 1;
      let value = '';
      while (j < n) {
        const ch = text[j];
        if (ch === '\\') {
          value += text[j + 1] || '';
          if (text[j + 1] === '\n') line++;
          j += 2;
          continue;
        }
        if (ch === '"') break;
        if (ch === '\n') line++;
        value += ch;
        j++;
      }
      let k = j + 1;
      while (k < n && /\s/.test(text[k])) k++;
      if (text[k] === ':') {
        const frame = stack[stack.length - 1];
        if (frame && frame.type === 'object') {
          if (frame.keys.has(value)) out.push({ key: value, line: startLine });
          frame.keys.add(value);
        }
      }
      i = j + 1;
      continue;
    }

    if (c === '{') { stack.push({ type: 'object', keys: new Set() }); i++; continue; }
    if (c === '}') { stack.pop(); i++; continue; }
    if (c === '[') { stack.push({ type: 'array' }); i++; continue; }
    if (c === ']') { stack.pop(); i++; continue; }
    if (c === '\n') line++;
    i++;
  }
  return out;
}

// ---------------------------------------------------------------- source inspection
/** Body of the first `marker { ... }` literal, brace-matched and string-aware. */
function objectBodyAfter(text, marker) {
  const at = text.indexOf(marker);
  if (at < 0) return null;
  const open = text.indexOf('{', at);
  if (open < 0) return null;
  let depth = 0;
  let quote = false;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === '"') quote = false;
      continue;
    }
    if (c === '"') { quote = true; continue; }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return null;
}

/** Keys of a JS object literal body at nesting depth 0 (best effort, read-only). */
function topLevelKeys(body) {
  if (body == null) return [];
  const keys = [];
  let depth = 0;
  let quote = false;
  let start = 0;
  const push = (seg) => {
    const m = /^\s*(?:['"]([^'"]+)['"]|([A-Za-z_$][\w$]*))\s*:/.exec(seg);
    if (m) keys.push(m[1] || m[2]);
  };
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === '"') quote = false;
      continue;
    }
    if (c === '"') { quote = true; continue; }
    if (c === '{' || c === '[' || c === '(') depth++;
    else if (c === '}' || c === ']' || c === ')') depth--;
    else if (c === ',' && depth === 0) { push(body.slice(start, i)); start = i + 1; }
  }
  push(body.slice(start));
  return keys;
}

/** Method names of `const FX = { ... }` in js/game/FX.js. */
function fxNames() {
  const body = objectBodyAfter(readSource('js/game/FX.js'), 'const FX = {');
  if (!body) return [];
  const out = [];
  const re = /^\s{4}([A-Za-z_$][\w$]*)\s*\(/gm;
  let m;
  while ((m = re.exec(body))) out.push(m[1]);
  return out;
}

/** Literal flags the runtime writes, plus template prefixes for dynamic names. */
function runtimeFlagWrites() {
  const literal = new Set();
  const prefixes = new Set();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!entry.name.endsWith('.js')) continue;
      const text = fs.readFileSync(full, 'utf8');
      const addRe = (re, target) => {
        let m;
        while ((m = re.exec(text))) target.add(m[1]);
      };
      addRe(/\.(?:setFlag|clearFlag|incFlag|flag)\(\s*['"]([^'"]+)['"]/g, literal);
      addRe(/flags\[\s*['"]([^'"]+)['"]\s*\]/g, literal);
      addRe(/flags\.([A-Za-z_$][\w$]*)\s*=/g, literal);
      addRe(/\.(?:setFlag|incFlag)\(\s*['"]([^'"]*_)['"]\s*\+/g, prefixes);
      addRe(/flags\[\s*['"]([^'"]*_)['"]\s*\+/g, prefixes);
    }
  };
  try { walk(path.join(ROOT, 'js')); } catch (e) { /* ignore */ }
  return { literal: [...literal].sort(), prefixes: [...prefixes].sort() };
}

/** Synthesized music track keys declared in js/core/AudioManager.js (TRACKS). */
function proceduralTracks() {
  try {
    const body = objectBodyAfter(readSource('js/core/AudioManager.js'), 'const TRACKS = {');
    return topLevelKeys(body).sort();
  } catch (e) { return []; }
}

/** String keys built by code as prefix + variable + suffix (e.g. map.<id>.kicker). */
function dynamicStringPatterns() {
  const out = [];
  const seen = new Set();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!entry.name.endsWith('.js')) continue;
      const text = fs.readFileSync(full, 'utf8');
      const re = /['"]([\w.]+)['"]\s*\+\s*[\w.$]+(?:\[[^\]]+\])?\s*\+\s*['"]([^'"]*)['"]/g;
      let match;
      while ((match = re.exec(text))) {
        const prefix = match[1], suffix = match[2];
        if (!prefix || !suffix) continue;
        const key = prefix + '\u0000' + suffix;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ prefix, suffix });
      }
    }
  };
  try { walk(path.join(ROOT, 'js')); } catch (e) { /* ignore */ }
  return out.sort((a, b) => (a.prefix + a.suffix < b.prefix + b.suffix ? -1 : 1));
}

function maxPhotos() {
  try {
    const m = /MAX_PHOTOS\s*=\s*(\d+)/.exec(readSource('js/game/Collect.js'));
    return m ? Number(m[1]) : null;
  } catch (e) { return null; }
}

// ---------------------------------------------------------------- data layer
function coreModules() {
  return project.moduleOrder().filter((m) => m.startsWith('js/core/'));
}

// `Conditions.leaves` assumes `any`/`all` are arrays and throws on malformed
// trees; the audit walks the same shape but skips nodes the runtime cannot read
// so the validator can report the shape error instead of crashing.
function conditionLeaves(cond, out) {
  out = out || [];
  if (cond === undefined || cond === null || typeof cond === 'boolean') return out;
  if (typeof cond === 'string') { out.push(cond); return out; }
  if (Array.isArray(cond)) { cond.forEach((item) => conditionLeaves(item, out)); return out; }
  if (typeof cond !== 'object') return out;
  if (Array.isArray(cond.any)) cond.any.forEach((item) => conditionLeaves(item, out));
  else if (Array.isArray(cond.all)) cond.all.forEach((item) => conditionLeaves(item, out));
  else if (cond.not !== undefined) conditionLeaves(cond.not, out);
  return out;
}

// Executes the checkout's own js/core modules. `vm` is not a security sandbox:
// the code runs with full host privileges, so only trust this checkout.
function createDataSandbox() {
  const silence = () => {};
  const sandbox = {
    console: { log: silence, warn: silence, error: silence, info: silence, debug: silence },
    Date, Math, JSON, Set, Map, parseInt, parseFloat, isNaN, isFinite,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const loaded = [];
  for (const mod of coreModules()) {
    const code = readSource(mod);
    vm.runInContext(code, sandbox, { filename: mod });
    loaded.push(mod);
  }
  sandbox.TS.quiet = true;
  return { sandbox, loaded };
}

function saveSchema(TS) {
  const defaults = TS.GameState.defaults();
  const stateFields = Object.keys(defaults).map((name) => {
    const value = defaults[name];
    return {
      name,
      type: typeOf(value),
      sampleKeys: value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value).slice(0, 8) : undefined,
    };
  });
  let metaFields = [];
  try { metaFields = Object.keys(TS.Save._meta()); } catch (e) { metaFields = []; }

  let migrationTarget = null;
  try { migrationTarget = TS.Save.migrateSave({ version: 1 }).version; } catch (e) { migrationTarget = null; }

  const saveSrc = readSource('js/core/SaveManager.js');
  const payloadBody = objectBodyAfter(saveSrc, 'const payload = {');
  const payloadFields = topLevelKeys(payloadBody);
  const migrateBody = (() => {
    const at = saveSrc.indexOf('migrateSave(state)');
    if (at < 0) return '';
    const end = saveSrc.indexOf('list() {', at);
    return end > at ? saveSrc.slice(at, end) : saveSrc.slice(at);
  })();
  const migrateFields = [...new Set((migrateBody.match(/\bstate\.[A-Za-z_$][\w$]*/g) || []).map((s) => s.slice(6)))].sort();

  const versionMatch = /const\s+VERSION\s*=\s*(\d+)/.exec(saveSrc);
  return {
    stateVersion: defaults.version,
    migration: {
      fromVersion: 1,
      toVersion: migrationTarget,
      sourceDeclaredVersion: versionMatch ? Number(versionMatch[1]) : null,
      fieldsReadByMigrate: migrateFields,
      source: 'js/core/SaveManager.js#migrateSave',
    },
    payload: {
      fields: payloadFields.length ? payloadFields : ['meta', 'state', 'flowLocation'],
      source: 'js/core/SaveManager.js#save',
    },
    slots: { manual: TS.Save.SLOTS.slice(), auto: TS.Save.AUTO, keys: ['auto', 1, 2, 3] },
    stateFields,
    metaFields,
    metaSource: 'js/core/SaveManager.js#_meta',
    defaultsSource: 'js/core/GameState.js#defaults',
  };
}

/**
 * Load the content: source fingerprints, raw JSON, data-layer runtime and the
 * warnings it raised while loading.
 */
function loadContent() {
  const dataFiles = project.fingerprint(['data']);
  const files = dataFiles.filter((f) => f.path.endsWith('.json'));

  const texts = new Map();
  const raw = {};
  const parseErrors = [];
  const duplicateKeys = [];

  for (const file of files) {
    const abs = path.join(ROOT, file.path);
    const text = fs.readFileSync(abs, 'utf8');
    texts.set(file.path, text);
    try { raw[file.path.slice('data/'.length)] = JSON.parse(text); }
    catch (e) { parseErrors.push({ path: file.path, message: e.message }); }
    for (const dup of scanDuplicateKeys(text)) duplicateKeys.push({ path: file.path, key: dup.key, line: dup.line });
  }

  const contentHash = project.aggregateHash(files);
  const bundle = {};
  for (const [key, value] of Object.entries(raw)) bundle[key] = JSON.parse(JSON.stringify(value));

  let loadedModules = [];
  let TS = null;
  let loadError = null;
  const warnings = [];
  try {
    const { sandbox, loaded } = createDataSandbox();
    loadedModules = loaded;
    TS = sandbox.TS;
    TS.Data.loadFiles(bundle);
    warnings.push(...TS.warnings);
  } catch (e) {
    loadError = { message: e.message, stack: String(e.stack || '') };
  }

  return {
    dataFiles,
    files,
    fileCount: files.length,
    bytes: files.reduce((sum, f) => sum + f.size, 0),
    contentHash,
    texts,
    raw,
    parseErrors,
    duplicateKeys,
    TS,
    loadedModules,
    loadError,
    loadWarnings: [...new Set(warnings)],
    saveSchema: TS ? saveSchema(TS) : null,
  };
}

// ---------------------------------------------------------------- report helpers
function sourceManifest() {
  const relPath = `${REPORT_DIR}/source-manifest.json`;
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8')); } catch (e) { return null; }
}

function repositoryRevision() {
  return {
    head: project.git(['rev-parse', 'HEAD']),
    branch: project.git(['rev-parse', '--abbrev-ref', 'HEAD']),
    describe: project.git(['describe', '--tags', '--always', '--dirty']),
    dataDirty: project.git(['status', '--porcelain', '--', 'data']) || '',
  };
}

function historicalArtifacts() {
  const roles = {
    'Three_Seasons_One_Summer.html': {
      role: 'current single-file build output (untracked working tree artifact)',
      authoritative: false,
      note: 'Generated distribution of data/ + js/; hashed here, never regenerated or parsed by R00.03.',
    },
    'Three Seasons_ One Summer.html': {
      role: 'legacy-named copy of the current build output (untracked)',
      authoritative: false,
      note: 'Byte-identical naming alias kept for legacy tests; not the source of truth.',
    },
    'Three Seasons_ One Summer.html.bak': {
      role: 'older pre-Renaissance snapshot (untracked)',
      authoritative: false,
      note: 'Historical artifact; not parsed by R00.03.',
    },
    'Three Seasons_ One Summer.html.pre_overhaul_bak': {
      role: 'historical pre-overhaul V1 artifact (48 dialogue records; untracked)',
      authoritative: false,
      note: 'Earlier revision preserved read-only. Its recovery/extraction belongs to Provenance (R00.01/R00.02); it must not be treated as current content.',
    },
  };
  const out = [];
  for (const [name, meta] of Object.entries(roles)) {
    const abs = path.join(ROOT, name);
    try {
      const stat = fs.statSync(abs);
      out.push({ path: name, bytes: stat.size, sha256: project.sha256File(abs), ...meta });
    } catch (e) { /* absent */ }
  }
  return out;
}

function writeJson(relPath, value) {
  project.writeJson(relPath, value);
  return relPath;
}

function writeText(relPath, text) {
  project.writeText(relPath, text);
  return relPath;
}

module.exports = {
  ROOT,
  REPORT_DIR,
  count,
  typeOf,
  sortById,
  sourceExists,
  readSource,
  scanDuplicateKeys,
  conditionLeaves,
  objectBodyAfter,
  topLevelKeys,
  fxNames,
  runtimeFlagWrites,
  maxPhotos,
  dynamicStringPatterns,
  proceduralTracks,
  coreModules,
  saveSchema,
  loadContent,
  sourceManifest,
  repositoryRevision,
  historicalArtifacts,
  writeJson,
  writeText,
};
