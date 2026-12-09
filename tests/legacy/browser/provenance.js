'use strict';

/*
 * Artifact provenance for the R00.04 browser oracle.
 *
 * The oracle used to compare the bytes it fetched from its own loopback server
 * with a hash the same server computed from the same file. That proves the
 * transport copied the file exactly; it does not prove the file is the artifact
 * recorded before the run. This module reads the pre-existing identity records
 * and verifies the artifact against them before any browser is launched.
 *
 * Sources, in order of authority:
 *   legacy/original/pointers.json                          preservation pointers (pinned)
 *   tests/legacy/browser/artifacts.provenance.json         committed oracle pin
 *   reports/phase-a/r00/source-manifest.provenance.json    Git-pinned source manifest
 *   reports/phase-a/r00/baseline.json                      recorded R00 artifact identity
 *
 * Every source that names a path must agree with every other source and with
 * the bytes on disk. An unpinned artifact or a source conflict blocks the run:
 * a rebuild or a substituted file must surface as a mismatch, not silently
 * relabel the evidence.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SOURCE_FILES = {
  pointers: 'legacy/original/pointers.json',
  pin: 'tests/legacy/browser/artifacts.provenance.json',
  sourceManifest: 'reports/phase-a/r00/source-manifest.provenance.json',
  baseline: 'reports/phase-a/r00/baseline.json',
};

function relPath(p) {
  return String(p).split('\\').join('/');
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function readJson(file) {
  try {
    return { json: JSON.parse(fs.readFileSync(file, 'utf8')), error: null };
  } catch (e) {
    return { json: null, error: e.message };
  }
}

function addEntry(out, entry) {
  if (!entry || !entry.path || typeof entry.sha256 !== 'string' || typeof entry.bytes !== 'number') return;
  out.push({
    path: relPath(entry.path),
    bytes: entry.bytes,
    sha256: entry.sha256,
    source: entry.source,
  });
}

function pointersEntries(root, out) {
  const file = path.join(root, SOURCE_FILES.pointers);
  const { json, error } = readJson(file);
  if (!json) return error ? 'unreadable: ' + error : 'missing';
  if (json.published) {
    addEntry(out, Object.assign({ source: 'legacy/original/pointers.json#published' }, json.published));
  }
  (json.historicalCandidates || []).forEach((candidate, i) => {
    addEntry(out, Object.assign({ source: 'legacy/original/pointers.json#historicalCandidates[' + i + ']' }, candidate));
  });
  return null;
}

function pinEntries(root, out) {
  const file = path.join(root, SOURCE_FILES.pin);
  const { json, error } = readJson(file);
  if (!json) return error ? 'unreadable: ' + error : 'missing';
  (json.artifacts || []).forEach((artifact, i) => {
    addEntry(out, Object.assign({ source: 'tests/legacy/browser/artifacts.provenance.json#artifacts[' + i + ']' }, artifact));
  });
  return null;
}

function sourceManifestEntries(root, out) {
  const file = path.join(root, SOURCE_FILES.sourceManifest);
  const { json, error } = readJson(file);
  if (!json) return error ? 'unreadable: ' + error : 'missing';
  const files = (json.sourceTree && json.sourceTree.files) || [];
  for (const entry of files) {
    // Git blob bytes only equal checkout bytes when the report says so; CRLF
    // checkouts would otherwise produce a false mismatch for text files.
    if (!entry.checkout || entry.checkout.comparison !== 'exact') continue;
    addEntry(out, Object.assign({ source: 'reports/phase-a/r00/source-manifest.provenance.json#sourceTree' }, entry));
  }
  return null;
}

function baselineEntries(root, out) {
  const file = path.join(root, SOURCE_FILES.baseline);
  const { json, error } = readJson(file);
  if (!json) return error ? 'unreadable: ' + error : 'missing';
  (json.artifacts || []).forEach((artifact, i) => {
    addEntry(out, Object.assign({ source: 'reports/phase-a/r00/baseline.json#artifacts[' + i + ']' }, artifact));
  });
  return null;
}

/**
 * Read every provenance source under `root` and group expectations per path.
 * A path is a conflict when its sources disagree on size or SHA-256.
 */
function loadProvenance(root) {
  const base = path.resolve(root);
  const raw = [];
  const sources = [
    { name: 'pointers', file: SOURCE_FILES.pointers, read: pointersEntries },
    { name: 'pin', file: SOURCE_FILES.pin, read: pinEntries },
    { name: 'sourceManifest', file: SOURCE_FILES.sourceManifest, read: sourceManifestEntries },
    { name: 'baseline', file: SOURCE_FILES.baseline, read: baselineEntries },
  ].map((source) => {
    const before = raw.length;
    const error = source.read(base, raw);
    return { name: source.name, file: source.file, exists: fs.existsSync(path.join(base, source.file)), entries: raw.length - before, error };
  });

  const byPath = new Map();
  for (const entry of raw) {
    if (!byPath.has(entry.path)) byPath.set(entry.path, []);
    byPath.get(entry.path).push(entry);
  }

  const records = [];
  const conflicts = [];
  for (const [p, entries] of byPath) {
    const sizes = Array.from(new Set(entries.map((e) => e.bytes))).sort((a, b) => a - b);
    const hashes = Array.from(new Set(entries.map((e) => e.sha256))).sort();
    const conflict = sizes.length > 1 || hashes.length > 1;
    const record = {
      path: p,
      bytes: entries[0].bytes,
      sha256: entries[0].sha256,
      sources: entries.map((e) => e.source),
      values: entries.map((e) => ({ source: e.source, bytes: e.bytes, sha256: e.sha256 })),
      conflict,
    };
    records.push(record);
    if (conflict) conflicts.push(record);
  }
  records.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  return { root: base, files: sources, records, conflicts };
}

/**
 * Verify one artifact file against the provenance record for its repo path.
 * Returns status 'match' | 'mismatch' | 'conflict' | 'unpinned'. The caller
 * must not launch a browser for any status other than 'match'.
 */
function verifyArtifact(options) {
  const { root, relPath: artifactRel, filePath, provenance } = options;
  const recordPath = relPath(artifactRel);
  const prov = provenance || loadProvenance(root);
  const record = prov.records.find((r) => r.path === recordPath);

  const stat = fs.statSync(filePath);
  const actual = { bytes: stat.size, sha256: sha256File(filePath), mtime: stat.mtime.toISOString() };

  if (!record) {
    return {
      status: 'unpinned',
      path: recordPath,
      actual,
      expected: null,
      sources: [],
      values: [],
      reason: 'no immutable provenance record names ' + recordPath,
    };
  }

  if (record.conflict) {
    return {
      status: 'conflict',
      path: recordPath,
      actual,
      expected: { bytes: record.bytes, sha256: record.sha256 },
      sources: record.sources,
      values: record.values,
      reason: 'provenance sources disagree for ' + recordPath,
    };
  }

  const matched = actual.bytes === record.bytes && actual.sha256 === record.sha256;
  return {
    status: matched ? 'match' : 'mismatch',
    path: recordPath,
    actual,
    expected: { bytes: record.bytes, sha256: record.sha256 },
    sources: record.sources,
    values: record.values,
    reason: matched
      ? undefined
      : 'artifact bytes do not match pinned provenance: expected ' + record.bytes + ' bytes / ' + record.sha256
        + ', found ' + actual.bytes + ' bytes / ' + actual.sha256,
  };
}

module.exports = { SOURCE_FILES, loadProvenance, verifyArtifact, sha256File, relPath };
