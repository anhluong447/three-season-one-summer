#!/usr/bin/env node
/* tests/legacy/save.test.cjs — R00.06 save compatibility assertions.
 *
 * Run: node tests/legacy/save.test.cjs
 *
 * The assertions are the committed fixtures' contract:
 *   1. every fixture payload is the exact string the recorded writer stored
 *      (sha256 of `raw`, stable hash of the parsed payload);
 *   2. the historical V1 reader restores it to the recorded state, and re-saving
 *      that state reproduces the same bytes;
 *   3. the current V2 `SaveManager.load()` reads every V1 payload and reaches the
 *      recorded V2 state (this is the V1 -> V2 read-compatibility gate);
 *   4. the damage variants behave as recorded instead of being silently normalised;
 *   5. the historical baseline is the same bytes the provenance record and the browser
 *      oracle saw, the evaluated block set is pinned, and the sandbox exposes no host API.
 *
 * Warning text is compared by prefix and count: the V1 artifact is frozen, but the
 * text of a JSON.parse / TypeError message belongs to the host engine and must not
 * turn a compatibility fixture into a Node-version pin.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const P = require('../../tools/lib/project.js');
const G = require('./generate-fixtures.cjs');

const failures = [];
let checks = 0;

function check(name, fn) {
  checks += 1;
  try {
    fn();
    console.log('  ok   ' + name);
  } catch (e) {
    failures.push({ name, error: e });
    console.log('  FAIL ' + name + ': ' + (e && e.message ? e.message : e));
  }
}

function fixtureRows(dirRel) {
  return P.walk(path.join(P.ROOT, dirRel))
    .filter((p) => p.endsWith('.json'))
    .map((p) => {
      const rel = path.relative(P.ROOT, p).split(path.sep).join('/');
      return { rel, fixture: JSON.parse(fs.readFileSync(p, 'utf8')) };
    });
}

function assertRestore(label, actual, expected) {
  assert.strictEqual(actual.loadOk, expected.loadOk, label + ': loadOk');
  assert.deepStrictEqual(actual.warningPrefixes, expected.warningPrefixes, label + ': warning prefixes');
  assert.deepStrictEqual(actual.list, expected.list, label + ': Save.list entry');
  assert.strictEqual(actual.stateSha256, expected.stateSha256, label + ': state hash');
  // Forecast day 0 is a hole in the live array and null after JSON; compare the
  // serialised form so the fixture (JSON) and the engine agree on that detail.
  assert.deepStrictEqual(JSON.parse(JSON.stringify(actual.state)), expected.state, label + ': state');
  if (expected.serializeError) assert.ok(actual.serializeError, label + ': serializeError expected');
  else assert.strictEqual(actual.serializeError, null, label + ': unexpected serializeError');
}

function assertResave(label, actual, expected) {
  assert.strictEqual(actual.resavedRawSha256, expected.rawSha256, label + ': re-saved payload hash');
  assert.strictEqual(actual.resaveMatchesRaw, expected.matchesRaw, label + ': re-saved bytes identical');
}

(async function run() {
await G.loadLegacyArtifact();

const manifest = JSON.parse(fs.readFileSync(path.join(P.ROOT, 'reports/phase-a/r00/fixture-manifest.json'), 'utf8'));
const v1Rows = fixtureRows(G.V1_FIXTURES);
const v2Rows = fixtureRows(G.V2_FIXTURES);
const byId = new Map();
for (const row of v1Rows.concat(v2Rows)) byId.set(row.fixture.id, row);

console.log('=== R00.06 save fixtures ===');
console.log('V1 fixtures: ' + v1Rows.length + '  V2 fixtures: ' + v2Rows.length);

/* -------------------------------------------------------------------------
 * 1. Fixture envelope
 * ---------------------------------------------------------------------- */

check('manifest and fixture files agree', () => {
  const rows = manifest.fixtures.concat(manifest.v2Fixtures);
  assert.strictEqual(rows.length, v1Rows.length + v2Rows.length, 'row count');
  for (const row of rows) {
    const found = byId.get(row.id);
    assert.ok(found, 'manifest row without file: ' + row.id);
    assert.strictEqual(found.rel, row.file, row.id + ': file path');
    assert.strictEqual(P.sha256(found.fixture.raw), row.rawSha256, row.id + ': rawSha256');
    assert.strictEqual(found.fixture.slot, row.slot, row.id + ': slot');
    assert.deepStrictEqual(found.fixture.covers, row.covers, row.id + ': covers');
  }
  const files = new Set(v1Rows.concat(v2Rows).map((r) => r.rel));
  assert.strictEqual(files.size, rows.length, 'no fixture file is absent from the manifest');
});

check('every fixture is deterministic and carries no user data', () => {
  for (const { fixture } of v1Rows.concat(v2Rows)) {
    assert.strictEqual(fixture.schema, G.FIXTURE_SCHEMA, fixture.id + ': schema');
    assert.strictEqual(fixture.clock, G.CLOCK_ISO, fixture.id + ': clock');
    assert.strictEqual(fixture.playerName, G.PLAYER, fixture.id + ': player name');
    assert.strictEqual(fixture.storageKey, G.STORAGE_PREFIX + fixture.slot, fixture.id + ': storage key');
    assert.strictEqual(P.sha256(fixture.raw), fixture.rawSha256, fixture.id + ': raw hash');
    assert.ok(typeof fixture.seed === 'number', fixture.id + ': seed');
    let payload = null;
    try { payload = JSON.parse(fixture.raw); } catch (e) { payload = null; }
    if (payload) {
      assert.strictEqual(P.stableHash(payload), fixture.payloadSha256, fixture.id + ': payload hash');
      assert.ok(fixture.raw.includes(G.PLAYER), fixture.id + ': payload names the fake player');
    }
    assert.ok(!fixture.raw.includes('data:image'), fixture.id + ': no invented photo data URL');
    const state = (fixture.expected.v1 && fixture.expected.v1.state) || (fixture.expected.v2 && fixture.expected.v2.state);
    if (state) {
      assert.deepStrictEqual(state.photos, [], fixture.id + ': photos stay empty (capture is browser-only)');
    }
  }
});

check('writer fixtures cover manual slots 1-3 and the auto slot', () => {
  const slots = new Set(v1Rows.concat(v2Rows)
    .filter(({ fixture }) => fixture.kind === 'writer')
    .map(({ fixture }) => String(fixture.slot)));
  for (const slot of ['1', '2', '3', 'auto']) assert.ok(slots.has(slot), 'no writer fixture for slot ' + slot);
  const seeds = new Set(v1Rows.filter(({ fixture }) => fixture.kind === 'writer').map(({ fixture }) => fixture.seed));
  assert.ok(seeds.size >= 3, 'writer fixtures reuse a single seed');
});

/* -------------------------------------------------------------------------
 * 2. V1 reader / writer
 * ---------------------------------------------------------------------- */

for (const { rel, fixture } of v1Rows) {
  check('V1 restore ' + fixture.id, () => {
    assert.strictEqual(fixture.saveVersion, 1, 'saveVersion');
    assert.strictEqual(fixture.sourceSha256, G.HTML_SHA256, 'historical artifact hash');
    const actual = G.restoreV1(fixture.raw, fixture.slot);
    assertRestore(fixture.id + ' v1', actual, fixture.expected.v1);
  });
  check('V2 reads V1 ' + fixture.id, () => {
    const actual = G.restoreV2(fixture.raw, fixture.slot);
    assertRestore(fixture.id + ' v2FromV1', actual, fixture.expected.v2FromV1);
    if (fixture.expected.v2FromV1.loadOk) {
      assert.strictEqual(actual.state.version, 2, fixture.id + ': migrated state is version 2');
      assert.ok(actual.state.relationship && actual.state.rival, fixture.id + ': relationship/rival created');
    }
  });
  if (fixture.kind === 'writer') {
    check('V1 round trip ' + fixture.id, () => {
      assertResave(fixture.id, G.restoreV1(fixture.raw, fixture.slot), {
        rawSha256: fixture.rawSha256,
        matchesRaw: fixture.expected.v1Resave.matchesRaw,
      });
      assert.strictEqual(fixture.expected.v1Resave.matchesRaw, true, 'a writer payload must round-trip byte-identically');
    });
  }
}

/* -------------------------------------------------------------------------
 * 3. V2 writer / migration
 * ---------------------------------------------------------------------- */

for (const { fixture } of v2Rows) {
  check('V2 restore ' + fixture.id, () => {
    assert.strictEqual(fixture.saveVersion, 2, 'saveVersion');
    assert.strictEqual(fixture.storageKey, G.STORAGE_PREFIX + fixture.slot, 'storage key');
    const actual = G.restoreV2(fixture.raw, fixture.slot);
    assertRestore(fixture.id + ' v2', actual, fixture.expected.v2);
    assert.strictEqual(actual.state.version, 2, fixture.id + ': state version');
  });
  if (fixture.kind === 'writer') {
    check('V2 round trip ' + fixture.id, () => {
      assertResave(fixture.id, G.restoreV2(fixture.raw, fixture.slot), {
        rawSha256: fixture.rawSha256,
        matchesRaw: fixture.expected.v2Resave.matchesRaw,
      });
      assert.strictEqual(fixture.expected.v2Resave.matchesRaw, true, 'a V2 payload must round-trip byte-identically');
    });
  } else if (fixture.kind === 'migration') {
    check('migration source ' + fixture.id, () => {
      const source = byId.get(fixture.sourceFixture);
      assert.ok(source, 'source fixture missing: ' + fixture.sourceFixture);
      assert.strictEqual(fixture.raw, source.fixture.raw, 'migration fixture copies the V1 payload verbatim');
      assert.strictEqual(fixture.sourceRawSha256, source.fixture.rawSha256, 'source payload hash');
      assert.strictEqual(fixture.expected.v2.loadOk, true, 'V1 payload must load in V2');
    });
  }
}

/* -------------------------------------------------------------------------
 * 4. Slot removal
 * ---------------------------------------------------------------------- */

check('slot removal clears only the removed slot', () => {
  const rows = v1Rows.concat(v2Rows).filter(({ fixture }) => fixture.kind === 'removal');
  assert.ok(rows.length >= 2, 'no slot-removal fixtures');
  for (const { fixture } of rows) {
    const removal = fixture.removal;
    assert.ok(removal, fixture.id + ': removal transcript');
    assert.strictEqual(removal.storageAfter, null, fixture.id + ': removal transcript records no payload');
    assert.strictEqual(removal.loadAfter, false, fixture.id + ': removal transcript records a failed load');
    assert.deepStrictEqual(removal.warningsAfterRemove, [], fixture.id + ': removal is silent');
    assert.strictEqual(removal.listAfter.exists, false, fixture.id + ': removal transcript drops the list entry');
    assert.strictEqual(removal.survivorAfter.exists, true, fixture.id + ': surviving slot stays listed');
    assert.strictEqual(removal.absentSlotListAfter.exists, false, fixture.id + ': removing an absent slot is a no-op');
    assert.strictEqual(removal.survivorUnchanged, true, fixture.id + ': removal transcript keeps the survivor');

    const session = fixture.saveVersion === 1 ? G.createLegacyV1Session() : G.createV2Session();
    // list() entries are created inside the vm realm; clone into this realm before deep equality.
    const entryFor = (slot) => {
      const entry = session.list().find((x) => String(x.slot) === String(slot));
      return entry === undefined ? undefined : JSON.parse(JSON.stringify(entry));
    };
    try {
      session.TS.Flow.newGame(G.PLAYER, fixture.seed);
      assert.strictEqual(session.TS.Save.save(removal.removedSlot), true, fixture.id + ': save target');
      assert.strictEqual(session.TS.Save.save(removal.survivorBefore.slot), true, fixture.id + ': save survivor');
      assert.strictEqual(session.read(removal.removedSlot), fixture.raw,
        fixture.id + ': fixture is the exact payload this writer stores');
      assert.deepStrictEqual(entryFor(removal.removedSlot), removal.listBefore, fixture.id + ': list before removal');
      assert.deepStrictEqual(entryFor(removal.survivorBefore.slot), removal.survivorBefore, fixture.id + ': survivor listed before removal');
      const survivorRaw = session.read(removal.survivorBefore.slot);

      session.TS.Save.remove(removal.removedSlot);
      assert.strictEqual(session.read(removal.removedSlot), null, fixture.id + ': storage cleared');
      assert.deepStrictEqual(entryFor(removal.removedSlot), removal.listAfter, fixture.id + ': list entry removed');
      assert.strictEqual(session.TS.Save.load(removal.removedSlot), false, fixture.id + ': load fails after removal');
      assert.deepStrictEqual(entryFor(removal.survivorBefore.slot), removal.survivorAfter, fixture.id + ': survivor list entry unchanged');
      assert.strictEqual(session.read(removal.survivorBefore.slot), survivorRaw, fixture.id + ': survivor payload unchanged');
      assert.strictEqual(P.sha256(survivorRaw), removal.survivorRawSha256, fixture.id + ': survivor hash');

      session.TS.Save.remove(removal.absentSlot);
      assert.deepStrictEqual(entryFor(removal.absentSlot), removal.absentSlotListAfter, fixture.id + ': absent-slot removal is a no-op');
      assert.strictEqual(session.TS.Save.hasAny(), true, fixture.id + ': survivor still present');
    } finally {
      session.dispose();
    }
  }
});

/* -------------------------------------------------------------------------
 * 5. Pinned compat decisions (documented in docs/SAVE_COMPATIBILITY.md)
 * ---------------------------------------------------------------------- */

check('damaged payloads stay rejected instead of silently normalised', () => {
  const corrupt = byId.get('v1_variant_corrupt_json').fixture;
  assert.strictEqual(corrupt.expected.v1.loadOk, false, 'V1 refuses unparseable JSON');
  assert.strictEqual(corrupt.expected.v1.list.corrupt, true, 'V1 flags the slot as corrupt');
  assert.strictEqual(corrupt.expected.v2FromV1.loadOk, false, 'V2 refuses unparseable JSON');

  const noState = byId.get('v1_variant_missing_state').fixture;
  assert.strictEqual(noState.expected.v1.loadOk, false, 'V1 refuses a payload without state');
  assert.strictEqual(noState.expected.v1.warningPrefixes.length, 0, 'V1 refusal is silent');
  assert.strictEqual(noState.expected.v2FromV1.loadOk, false, 'V2 refuses a payload without state');
});

check('tolerated-legacy and rejected-modern shapes are both pinned', () => {
  const shape = byId.get('v1_variant_invalid_shape').fixture;
  assert.strictEqual(shape.expected.v1.loadOk, true, 'V1 tolerates a non-object state');
  assert.strictEqual(shape.expected.v2FromV1.loadOk, false, 'V2 migrateSave rejects a non-object state');
  assert.strictEqual(shape.expected.v1.state.day, 1, 'V1 fell back to defaults');
  assert.strictEqual(shape.expected.v1.state.affection.mira, 0, 'V1 defaults affection');

  const meta = byId.get('v1_variant_missing_meta').fixture;
  assert.strictEqual(meta.expected.v1.loadOk, true, 'missing meta still loads');
  assert.strictEqual(meta.expected.v1.list.exists, false, 'missing meta is not listed as a slot');

  const unknown = byId.get('v1_variant_unknown_fields').fixture;
  assert.strictEqual(unknown.expected.v1.loadOk, true, 'unknown top-level fields are ignored');
  assert.strictEqual(unknown.expected.v1.state.affection.ghost, 42, 'unknown nested affection key survives serialize');
  assert.strictEqual(unknown.expected.v1.state.futureField, undefined, 'unknown top-level field is dropped');

  const forecast = byId.get('v1_variant_no_forecast').fixture;
  assert.ok(Array.isArray(forecast.expected.v1.state.forecast) && forecast.expected.v1.state.forecast.length > 2,
    'missing forecast is rebuilt on load');

  const nested = byId.get('v1_variant_partial_nested').fixture;
  assert.strictEqual(nested.expected.v1.loadOk, true, 'nested partial state loads');
  assert.deepStrictEqual(nested.expected.v1.state.stats, { charm: 4, intellect: 0, fitness: 0 },
    'present stats object is merged with the missing nested keys');
  assert.deepStrictEqual(nested.expected.v1.state.location, { map: 'home', x: 9, y: 6, dir: 'down' },
    'present location keeps supplied x and fills the missing map/y/dir');
  assert.deepStrictEqual(nested.expected.v1.state.knowledge, { schedule: {}, bio: {}, gifts: { mira: 2 } },
    'present knowledge keeps gifts and fills the missing maps');
  assert.deepStrictEqual(nested.expected.v1.state.affection, { mira: 42, yuki: 0, rin: 0 },
    'present affection keeps the supplied heroine and defaults the rest');
});

/* -------------------------------------------------------------------------
 * 6. Baseline access: hash gate, block pinning, sandbox isolation
 * ---------------------------------------------------------------------- */

check('historical baseline is the same bytes every independent record saw', () => {
  const art = G.baseline();
  assert.strictEqual(art.sha256, G.HTML_SHA256, 'pinned hash');
  assert.strictEqual(art.bytes, G.HTML_BYTES, 'pinned size');
  const bySource = new Map(art.crossChecks.map((c) => [c.source, c]));
  for (const source of [G.SOURCE_MANIFEST, G.BROWSER_EVIDENCE]) {
    const c = bySource.get(source);
    assert.ok(c, 'no cross-check for ' + source);
    assert.strictEqual(c.status, 'match', source + ': ' + c.status);
    assert.strictEqual(c.recordedSha256, art.sha256, source + ': recorded hash');
  }
  const browser = bySource.get(G.BROWSER_EVIDENCE);
  assert.strictEqual(browser.servedSha256, art.sha256, 'browser oracle served the same bytes');
  assert.strictEqual(browser.servedBytesExact, true, 'browser oracle served byte-exact');
  assert.deepStrictEqual(manifest.sources.v1.baseline.coordination, art.crossChecks, 'manifest records the cross-checks');
});

check('oracle boot blocks are pinned and agree with the shared harness', () => {
  const art = G.baseline();
  const boot = G.oracleBootBlocks(art);
  const adapter = G.collectAdapterBlock(art);
  assert.deepStrictEqual(manifest.sources.v1.baseline.oracleBootBlocks, boot, 'manifest pins the oracle boot set');
  assert.deepStrictEqual(manifest.sources.v1.baseline.collectAdapterBlock, adapter, 'manifest pins the injected adapter separately');
  assert.deepStrictEqual(manifest.sources.v1.baseline.executedBlocks, G.executedBlocks(art), 'manifest pins the combined evaluation order');
  assert.ok(boot.length > 0, 'oracle boot set is empty');
  for (const block of boot) {
    assert.ok(block.marker.startsWith('js/core/') || block.marker === 'js/main.js',
      'unexpected oracle boot block ' + block.marker);
    assert.strictEqual(block.sha256.length, 64, block.marker + ': block hash length');
  }
  assert.ok(!boot.some((b) => b.marker === 'js/core/AudioManager.js'),
    'AudioManager.js stays out of the boot: it needs Web Audio and carries no save logic');
  assert.ok(!boot.some((b) => b.marker === G.COLLECT_BLOCK),
    'Collect.js is injected, not part of the oracle boot selection');
  assert.strictEqual(adapter.marker, G.COLLECT_BLOCK, 'adapter block marker');
  assert.strictEqual(adapter.sha256, G.COLLECT_SHA256, 'adapter block hash');
  assert.strictEqual(P.stableHash(boot.map((b) => [b.marker, b.sha256])), art.revision.oracleModulesSha256,
    'the published boot set is exactly the module set the oracle hashed');
  assert.strictEqual(art.contentSha256, G.LEGACY_CONTENT_SHA256, 'provenance content hash');
  assert.strictEqual(art.modulesSha256, G.LEGACY_MODULES_SHA256, 'provenance module-set hash');
  assert.strictEqual(art.revision.htmlSha256, art.sha256, 'oracle loaded the pinned bytes');
  assert.strictEqual(art.revision.contentSha256, art.contentSha256, 'oracle content matches the provenance extractor');
  assert.strictEqual(art.revision.oracleModulesSha256, art.modulesSha256, 'oracle module set matches the provenance extractor');
  assert.strictEqual(manifest.sources.v1.harness.oracle.sha256, G.baseline().oracleSha256, 'manifest records the oracle build');
});

check('photo capture is still impossible in the Node harness', () => {
  const probe = G.probePhotoFeasibility();
  assert.strictEqual(probe.installed, true, 'the artifact photo writer is installed');
  assert.strictEqual(probe.canSnap, false, 'the oracle has no live game UI/world to snap');
  assert.strictEqual(probe.snapReturned, false, 'a snap without a canvas cannot write a photo');
  assert.strictEqual(probe.photosAfter, 0, 'no photo payload is invented');
  assert.strictEqual(probe.hasWorldCanvas, false, 'no canvas exists in the fixture realm');
});

check('collectibles writer is the pinned artifact block in the session realm', () => {
  const art = G.baseline();
  assert.strictEqual(art.collect.sha256, G.COLLECT_SHA256, 'Collect.js block hash');
  const session = G.createLegacyV1Session();
  try {
    assert.strictEqual(typeof session.TS.Collect.pickup, 'function', 'collectibles writer installed');
    assert.ok(session.TS.Collect.total() > 0, 'collectibles data reached the writer');
  } finally {
    session.dispose();
  }
});

check('no host API is reachable from the fixture session', () => {
  const session = G.createV2Session();
  try {
    const audit = G.auditSession(session.oracle);
    assert.deepStrictEqual(audit.reachable, [], 'session exposes: ' + audit.reachable.join(', '));
    for (const name of G.SANDBOX_PROBE) {
      assert.strictEqual(audit.types[name], 'undefined', name + ' is defined in the session');
    }
    for (const name of G.SANDBOX_ADAPTERS) {
      assert.strictEqual(audit.types[name], 'object', name + ' adapter is missing');
    }
  } finally {
    session.dispose();
  }
});

check('the pre-execution token scan rejects host API use in a pinned block', () => {
  assert.throws(() => G.assertBlockTokens([{ marker: 'js/core/Fake.js', text: 'const fs = require("fs");' }]), /require\(/);
  assert.throws(() => G.assertBlockTokens([{ marker: 'js/core/Fake.js', text: 'fetch("/x")' }]), /fetch\(/);
  const art = G.baseline();
  G.assertBlockTokens(art.core.concat([art.collect]));
});

check('determinism evidence matches the committed fixtures', () => {
  const repeat = JSON.parse(fs.readFileSync(path.join(P.ROOT, 'evidence/save/repeatability.json'), 'utf8'));
  assert.strictEqual(repeat.result, 'identical', 'the last write run reproduced itself');
  assert.strictEqual(repeat.runs, 2, 'the write run generated the artifact set twice');
  assert.strictEqual(repeat.changed.length, 0, 'no artifact differed between the two runs');
  assert.strictEqual(repeat.artifacts.length, v1Rows.length + v2Rows.length + 1, 'evidence covers every artifact');
  for (const artifact of repeat.artifacts) {
    const full = path.join(P.ROOT, artifact.file);
    assert.ok(fs.existsSync(full), artifact.file + ': artifact exists');
    assert.strictEqual(P.sha256(fs.readFileSync(full)), artifact.sha256, artifact.file + ': evidence hash');
  }
});

check('fixtures pin the current V2 source they were generated from', () => {
  assert.strictEqual(P.sha256File(path.join(P.ROOT, 'js/core/SaveManager.js')), manifest.sources.v2.saveManagerSha256,
    'SaveManager.js matches the manifest');
  const content = P.fingerprint(['data']);
  assert.strictEqual(content.length, manifest.sources.v2.contentFiles, 'content file count');
  assert.strictEqual(P.aggregateHash(content), manifest.sources.v2.contentSha256, 'content hash');
  assert.deepStrictEqual(manifest.sources.v2.oracleBootModules,
    P.coreModuleOrder().filter((m) => m !== 'js/core/AudioManager.js'),
    'manifest records the modules the V2 oracle actually boots');
  assert.ok(!manifest.sources.v2.oracleBootModules.includes('js/core/AudioManager.js'),
    'AudioManager.js is not booted in the V2 oracle either');
});

/* -------------------------------------------------------------------------
 * Summary
 * ---------------------------------------------------------------------- */

console.log('');
if (failures.length) {
  console.error(failures.length + ' of ' + checks + ' checks failed');
  for (const f of failures) console.error('\n' + f.name + '\n' + (f.error && f.error.stack ? f.error.stack : f.error));
  process.exitCode = 1;
} else {
  console.log('all ' + checks + ' save-compatibility checks passed');
}
})().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exitCode = 1;
});
