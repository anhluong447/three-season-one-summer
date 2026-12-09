'use strict';

/*
 * Targeted checks for the browser oracle's two reproducibility fixes:
 *   1. artifacts are verified against pinned provenance before launch;
 *   2. the effective render path is the observed one, not a config inference.
 *
 * No browser is launched and no artifact is served here.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const { ARTIFACTS } = require('./run');
const { loadProvenance, verifyArtifact, sha256File } = require('./provenance');
const { installDrawProbe, summarizeDrawProbe, summarizeRenderer, mergeDrawProbes } = require('./draw-path');

const ARTIFACT_KEYS = ['index', 'supplied', 'pre_overhaul'];

test('every oracle artifact matches its immutable provenance record', () => {
  const provenance = loadProvenance(REPO_ROOT);
  assert.deepStrictEqual(provenance.conflicts.map((r) => r.path), [], 'provenance sources must agree');
  assert.ok(provenance.files.some((f) => f.name === 'pointers' && f.exists && !f.error), 'preservation pointers are readable');

  for (const key of ARTIFACT_KEYS) {
    const meta = ARTIFACTS[key];
    const file = path.join(REPO_ROOT, meta.path);
    const pin = verifyArtifact({ root: REPO_ROOT, relPath: meta.path, filePath: file, provenance });
    assert.strictEqual(pin.status, 'match', key + ': ' + (pin.reason || 'expected match'));
    assert.ok(pin.sources.length > 0, key + ' must be named by at least one provenance source');
    assert.ok(pin.sources.some((s) => s.startsWith('tests/legacy/browser/artifacts.provenance.json#')), key + ' must be in the committed oracle pin');
    assert.strictEqual(pin.actual.bytes, pin.expected.bytes);
    assert.strictEqual(pin.actual.sha256, pin.expected.sha256);
  }
});

test('the published artifact is pinned by all three provenance sources', () => {
  const provenance = loadProvenance(REPO_ROOT);
  const record = provenance.records.find((r) => r.path === 'index.html');
  const names = record.sources.map((s) => s.split('#')[0]);
  assert.ok(names.includes('legacy/original/pointers.json'));
  assert.ok(names.includes('tests/legacy/browser/artifacts.provenance.json'));
  assert.ok(names.includes('reports/phase-a/r00/source-manifest.provenance.json'));
  assert.ok(names.includes('reports/phase-a/r00/baseline.json'));
  assert.strictEqual(record.conflict, false);
});

test('a rebuilt artifact fails verification instead of relabelling evidence', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-browser-provenance-'));
  try {
    const artifact = path.join(root, 'artifact.html');
    const body = Buffer.from('<html>recorded</html>\n');
    fs.writeFileSync(artifact, body);
    const sha256 = sha256File(artifact);

    fs.mkdirSync(path.join(root, 'legacy', 'original'), { recursive: true });
    fs.writeFileSync(path.join(root, 'legacy', 'original', 'pointers.json'), JSON.stringify({
      version: 1,
      published: { path: 'artifact.html', bytes: body.length, sha256 },
      historicalCandidates: [],
    }));

    const provenance = loadProvenance(root);
    const match = verifyArtifact({ root, relPath: 'artifact.html', filePath: artifact, provenance });
    assert.strictEqual(match.status, 'match');
    assert.deepStrictEqual(match.sources, ['legacy/original/pointers.json#published']);

    fs.appendFileSync(artifact, '<!-- rebuilt -->\n');
    const mismatch = verifyArtifact({ root, relPath: 'artifact.html', filePath: artifact, provenance });
    assert.strictEqual(mismatch.status, 'mismatch');
    assert.notStrictEqual(mismatch.actual.sha256, mismatch.expected.sha256);
    assert.match(mismatch.reason, /do not match pinned provenance/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('an artifact with no provenance record is refused', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-browser-unpinned-'));
  try {
    const artifact = path.join(root, 'artifact.html');
    fs.writeFileSync(artifact, 'x');
    const provenance = loadProvenance(root);
    const pin = verifyArtifact({ root, relPath: 'artifact.html', filePath: artifact, provenance });
    assert.strictEqual(pin.status, 'unpinned');
    assert.match(pin.reason, /no immutable provenance record/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('disagreeing provenance sources are a conflict, not a match', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-browser-conflict-'));
  try {
    const artifact = path.join(root, 'artifact.html');
    const body = Buffer.from('artifact');
    fs.writeFileSync(artifact, body);
    const sha256 = sha256File(artifact);
    const other = '0'.repeat(64);

    fs.mkdirSync(path.join(root, 'legacy', 'original'), { recursive: true });
    fs.mkdirSync(path.join(root, 'reports', 'phase-a', 'r00'), { recursive: true });
    fs.writeFileSync(path.join(root, 'legacy', 'original', 'pointers.json'), JSON.stringify({
      published: { path: 'artifact.html', bytes: body.length, sha256 },
      historicalCandidates: [],
    }));
    fs.writeFileSync(path.join(root, 'reports', 'phase-a', 'r00', 'baseline.json'), JSON.stringify({
      artifacts: [{ path: 'artifact.html', bytes: body.length, sha256: other }],
    }));

    const provenance = loadProvenance(root);
    const record = provenance.records.find((r) => r.path === 'artifact.html');
    assert.strictEqual(record.conflict, true);
    assert.strictEqual(record.sources.length, 2);
    const pin = verifyArtifact({ root, relPath: 'artifact.html', filePath: artifact, provenance });
    assert.strictEqual(pin.status, 'conflict');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('runArtifact blocks before a server or browser when the pinned identity differs', async () => {
  const { runArtifact } = require('./run');
  const provenance = loadProvenance(REPO_ROOT);
  const fake = {
    root: provenance.root,
    files: provenance.files,
    conflicts: [],
    records: provenance.records.map((r) => (r.path === 'index.html' ? Object.assign({}, r, { sha256: '0'.repeat(64) }) : r)),
  };
  const result = await runArtifact('index', { screenshotDir: path.join(os.tmpdir(), 'ts-browser-never-used'), timeoutMs: 1000, provenance: fake });
  assert.strictEqual(result.status, 'BLOCKED');
  assert.strictEqual(result.artifact.provenance.status, 'mismatch');
  assert.strictEqual(result.artifact.servedUrl, null);
  assert.strictEqual(result.artifact.servedBytesExact, false);
  assert.deepStrictEqual(result.requests.server, []);
  assert.match(result.errors[0].message, /Browser was not launched/);
});

/* A stand-in for the production World.draw branch that is being observed. */
function fakeRoot(options) {
  const settings = { gfx: options.gfx || '3d', view: options.view || 'fp', hd2d: options.hd2d !== false };
  const TS = {
    Audio: { settings },
    FP: { active: () => options.fpActive !== false },
    World: {
      map: options.map === false ? null : { id: 'home' },
      draw: function draw() {
        const gfx = settings.gfx;
        if (this.map && gfx === '3d' && TS.R3D) {
          try { return TS.R3D.draw(this); } catch (e) { /* production logs and falls through */ }
          if (TS.RFP && TS.FP && TS.FP.active()) return TS.RFP.draw(this);
        }
        if (this.map && TS.R25 && gfx !== 'flat' && settings.hd2d !== false) {
          try { return TS.R25.draw(this); } catch (e) { settings.hd2d = false; }
        }
        this.flatFrames = (this.flatFrames || 0) + 1;
      },
    },
  };
  TS.R3D = { available: () => true, draw: options.draw3d || (() => '3d') };
  TS.R25 = { draw: options.draw25 || (() => 'hd-2d') };
  TS.RFP = options.rfp === false ? null : { draw: options.drawFP || (() => 'fp') };
  return { TS };
}

test('a successful 3D draw is recorded as the 3D path', () => {
  const root = fakeRoot({});
  assert.strictEqual(installDrawProbe(root).ok, true);
  for (let i = 0; i < 4; i++) root.TS.World.draw();
  const summary = summarizeDrawProbe(root.__tsDrawProbe);
  assert.strictEqual(summary.observed, true);
  assert.strictEqual(summary.frames, 4);
  assert.deepStrictEqual(summary.paths, { '3d': 4 });
  assert.strictEqual(summary.primary, '3d');
  assert.strictEqual(summary.fellBack, false);
});

test('a 3D draw exception that falls back to the first-person canvas is observed', () => {
  const root = fakeRoot({ draw3d: () => { throw new Error('WebGL context lost'); } });
  installDrawProbe(root);
  root.TS.World.draw();
  const summary = summarizeDrawProbe(root.__tsDrawProbe);
  assert.deepStrictEqual(summary.paths, { 'first-person-canvas': 1 });
  assert.strictEqual(summary.primary, 'first-person-canvas');
  assert.strictEqual(summary.fellBack, true);
  assert.strictEqual(summary.rendererErrors['3d'].errors, 1);
  assert.match(summary.rendererErrors['3d'].lastError, /WebGL context lost/);
  assert.deepStrictEqual(summary.transitions, [{ frame: 1, from: null, to: 'first-person-canvas', via: 'renderer-completed', errored: ['3d'] }]);
});

test('a 3D exception that reaches the flat canvas is observed, not inferred', () => {
  const root = fakeRoot({
    fpActive: false,
    draw3d: () => { throw new Error('3D failed'); },
    draw25: () => { throw new Error('HD-2D failed'); },
  });
  installDrawProbe(root);
  root.TS.World.draw();
  root.TS.World.draw();
  const summary = summarizeDrawProbe(root.__tsDrawProbe);
  assert.deepStrictEqual(summary.paths, { 'flat-canvas': 2 });
  assert.strictEqual(summary.primary, 'flat-canvas');
  assert.strictEqual(summary.fellBack, true);
  assert.deepStrictEqual(Object.keys(summary.rendererErrors).filter((n) => summary.rendererErrors[n].errors).sort(), ['3d', 'hd-2d']);
  assert.strictEqual(root.TS.World.flatFrames, 2);
});

test('an explicit flat setting records the flat path without claiming a fallback', () => {
  const root = fakeRoot({ gfx: 'flat' });
  installDrawProbe(root);
  root.TS.World.draw();
  const summary = summarizeDrawProbe(root.__tsDrawProbe);
  assert.deepStrictEqual(summary.paths, { 'flat-canvas': 1 });
  assert.strictEqual(summary.fellBack, false);
});

test('a frame without a map is not reported as a renderer path', () => {
  const root = fakeRoot({ map: false });
  installDrawProbe(root);
  root.TS.World.draw();
  const summary = summarizeDrawProbe(root.__tsDrawProbe);
  assert.deepStrictEqual(summary.paths, { blank: 1 });
});

test('renderer summary reports the observed path, never the configured prediction', () => {
  const env = { settings: { gfx: '3d', view: 'fp' }, webgl: true, webgl2: true, threeAvailable: true };
  const observed = summarizeRenderer(env, {
    observed: true, primary: 'first-person-canvas', frames: 12,
    paths: { 'first-person-canvas': 12 }, fellBack: true, rendererErrors: {}, transitions: [],
  });
  assert.strictEqual(observed.effective, 'first-person-canvas');
  assert.strictEqual(observed.actualPath, 'first-person-canvas');
  assert.strictEqual(observed.evidence, 'observed');
  assert.strictEqual(observed.configured, '3d/fp');
  assert.strictEqual(observed.fellBack, true);

  const unobserved = summarizeRenderer(env, { observed: false, frames: 0, paths: {}, primary: null, fellBack: false, rendererErrors: {} });
  assert.strictEqual(unobserved.effective, 'unobserved');
  assert.strictEqual(unobserved.evidence, 'unobserved');
  assert.strictEqual(unobserved.actualPath, null);
});

test('probes from before and after a page reload are merged, not discarded', () => {
  const before = {
    observed: true, frames: 2, paths: { '3d': 2 }, installedAt: 1,
    transitions: [{ frame: 1, from: null, to: '3d', via: 'renderer-completed', errored: [] }],
    fallbackEvents: [], frameErrors: [], last: { frame: 2, path: '3d' },
    rendererErrors: { '3d': { present: true, calls: 2, errors: 0, lastError: null } },
  };
  const after = {
    observed: true, frames: 1, paths: { 'first-person-canvas': 1 }, installedAt: 2,
    transitions: [{ frame: 1, from: null, to: 'first-person-canvas', via: 'renderer-completed', errored: ['3d'] }],
    fallbackEvents: [{ frame: 1, renderer: '3d', error: 'lost' }], frameErrors: [], last: { frame: 1, path: 'first-person-canvas' },
    rendererErrors: {
      '3d': { present: true, calls: 1, errors: 1, lastError: 'lost' },
      'first-person-canvas': { present: true, calls: 1, errors: 0, lastError: null },
    },
  };
  const merged = mergeDrawProbes(before, after);
  assert.strictEqual(merged.frames, 3);
  assert.deepStrictEqual(merged.paths, { '3d': 2, 'first-person-canvas': 1 });
  assert.strictEqual(merged.primary, '3d');
  assert.strictEqual(merged.fellBack, true);
  assert.strictEqual(merged.transitions[1].frame, 3);
  assert.strictEqual(merged.rendererErrors['3d'].errors, 1);
  assert.strictEqual(merged.rendererErrors['first-person-canvas'].calls, 1);
});

test('the page probe source is self-contained and refuses without TS.World', () => {
  const fn = installDrawProbe.toString();
  assert.ok(!/require\(|module\.exports/.test(fn), 'probe must serialise into the page');
  const refused = installDrawProbe({ TS: {} });
  assert.strictEqual(refused.ok, false);
});
