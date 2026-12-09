/* tools/lib/project.js — shared, dependency-free helpers for the Phase A tools.
 *
 * The project root is resolved from this file, so every tool behaves the same
 * no matter which directory it was started from.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..');

/** Every file under `dir`, depth-first, sorted for deterministic output. */
function walk(dir) {
  const out = [];
  const visit = (current) => {
    let entries;
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch (e) { return; }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) visit(full);
      else out.push(full);
    }
  };
  visit(dir);
  return out;
}

function rel(p) {
  return path.relative(ROOT, p).split(path.sep).join('/');
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(p) {
  return sha256(fs.readFileSync(p));
}

/** {path, size, sha256} for every file under each given project-relative dir/file. */
function fingerprint(targets) {
  const seen = new Set();
  const files = [];
  for (const target of targets) {
    const full = path.join(ROOT, target);
    let stat;
    try { stat = fs.statSync(full); } catch (e) { continue; }
    const list = stat.isDirectory() ? walk(full) : [full];
    for (const p of list) {
      const name = rel(p);
      if (seen.has(name)) continue;
      seen.add(name);
      files.push({ path: name, size: fs.statSync(p).size, sha256: sha256File(p) });
    }
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return files;
}

/** Stable aggregate hash of a fingerprint list. */
function aggregateHash(files) {
  return sha256(files.map((f) => f.path + ':' + f.sha256).join('\n'));
}

/** JSON with object keys sorted, so equal values always serialise identically. */
function stableStringify(value) {
  const norm = (v) => {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(norm);
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = norm(v[k]);
    return out;
  };
  return JSON.stringify(norm(value));
}

function stableHash(value) {
  return sha256(stableStringify(value));
}

function readJson(p) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
}

/** Every JSON file under data/, as the flat {relativePath: value} map used by TS.Data.loadFiles. */
function readContentFiles() {
  const dataDir = path.join(ROOT, 'data');
  const files = {};
  for (const p of walk(dataDir)) {
    if (!p.endsWith('.json')) continue;
    files[rel(p).slice('data/'.length)] = JSON.parse(fs.readFileSync(p, 'utf8'));
  }
  return files;
}

/** Module load order declared by the build (tools/modules.json). */
function moduleOrder() {
  return readJson('tools/modules.json');
}

/** Core modules only, in declared order. This is the DOM-free set the oracle boots. */
function coreModuleOrder() {
  return moduleOrder().filter((m) => m.startsWith('js/core/'));
}

function ensureDir(dir) {
  fs.mkdirSync(path.join(ROOT, dir), { recursive: true });
}

function writeJson(relPath, value) {
  const full = path.join(ROOT, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, JSON.stringify(value, null, 2) + '\n', 'utf8');
  return relPath;
}

function writeText(relPath, text) {
  const full = path.join(ROOT, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text, 'utf8');
  return relPath;
}

function git(args) {
  try {
    const { execFileSync } = require('child_process');
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch (e) {
    return null;
  }
}

module.exports = {
  ROOT,
  walk,
  rel,
  sha256,
  sha256File,
  fingerprint,
  aggregateHash,
  stableStringify,
  stableHash,
  readJson,
  readContentFiles,
  moduleOrder,
  coreModuleOrder,
  ensureDir,
  writeJson,
  writeText,
  git,
};
