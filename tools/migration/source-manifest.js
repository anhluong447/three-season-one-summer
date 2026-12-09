/* tools/migration/source-manifest.js — R00.01 provenance record.
 *
 * Answers "what exactly are we migrating, and is the original untouched?".
 * Hashes every source tree and every HTML artifact, records the module load
 * order from tools/modules.json, and names the authoritative source.
 *
 * Usage:
 *   node tools/migration/source-manifest.js           # write reports/phase-a/r00/source-manifest.json
 *   node tools/migration/source-manifest.js --check   # exit 1 if the recorded hashes no longer match
 */
'use strict';

const path = require('path');
const P = require('../lib/project');

const REPORT = 'reports/phase-a/r00/source-manifest.json';

// Source of truth: data/ + js/ + tools/{header,footer}.html assembled by tools/build.js.
const SOURCE_TREES = ['data', 'js', 'vendor', 'tools'];

// Shipped / historical artifacts. index.html and the two named HTML files are
// tracked by git; the .bak / .pre_overhaul_bak files are untracked local
// snapshots of earlier revisions and are hashed so they can be identified.
const HTML_ARTIFACTS = [
  'index.html',
  'Three_Seasons_One_Summer.html',
  'Three Seasons_ One Summer.html',
  'Three Seasons_ One Summer.html.bak',
  'Three Seasons_ One Summer.html.pre_overhaul_bak',
];

function build() {
  const trees = {};
  for (const tree of SOURCE_TREES) {
    const files = P.fingerprint([tree]);
    trees[tree] = { fileCount: files.length, bytes: files.reduce((a, f) => a + f.size, 0), hash: P.aggregateHash(files), files };
  }

  const artifacts = [];
  for (const file of HTML_ARTIFACTS) {
    const full = path.join(P.ROOT, file);
    let stat;
    try { stat = require('fs').statSync(full); } catch (e) { continue; }
    artifacts.push({
      path: file,
      bytes: stat.size,
      sha256: P.sha256File(full),
      modified: stat.mtime.toISOString(),
      tracked: P.git(['ls-files', '--error-unmatch', file]) !== null,
    });
  }

  const dataFiles = P.fingerprint(['data']);
  const moduleLoadOrder = P.moduleOrder();

  return {
    schemaVersion: 1,
    milestone: 'R00',
    task: 'R00.01 — locate original source and establish provenance',
    generatedAt: new Date().toISOString(),
    revision: {
      head: P.git(['rev-parse', 'HEAD']),
      branch: P.git(['rev-parse', '--abbrev-ref', 'HEAD']),
      describe: P.git(['describe', '--always', '--dirty']),
      dirty: (P.git(['status', '--porcelain']) || '').split('\n').filter(Boolean),
    },
    authoritativeSource: {
      kind: 'source-modules',
      path: ['data/', 'js/', 'vendor/', 'tools/modules.json', 'tools/header.html', 'tools/footer.html'],
      builder: 'tools/build.js',
      rationale:
        'The repository keeps data/*.json and js/**/*.js as the working source and assembles the single-file ' +
        'distribution with tools/build.js. The HTML artifacts are build output, not the source of truth. ' +
        'The .pre_overhaul_bak file is a snapshot of the earlier revision described in the Phase A plan §1 ' +
        'and is preserved read-only as a secondary oracle.',
      htmlArtifactNote: 'HTML artifacts are hashed, never rewritten by any R00 tool.',
    },
    content: {
      fileCount: dataFiles.length,
      bytes: dataFiles.reduce((a, f) => a + f.size, 0),
      hash: P.aggregateHash(dataFiles),
    },
    sourceTrees: trees,
    moduleLoadOrder,
    coreModules: P.coreModuleOrder(),
    htmlArtifacts: artifacts,
    provenance: [
      { asset: 'vendor/three.min.js', origin: 'three.js r128 build bundled in the repository', license: 'MIT (three.js)' },
      { asset: 'js/game/EmbeddedArt.js', origin: 'generated embedded art bundled by tools/build.js', license: 'project-owned' },
      { asset: 'data/**', origin: 'authored project content', license: 'MIT (see LICENSE)' },
      { asset: 'screenshots/**', origin: 'captured from the game itself', license: 'project-owned' },
    ],
  };
}

function main() {
  const manifest = build();
  if (process.argv.includes('--check')) {
    let previous;
    try { previous = P.readJson(REPORT); } catch (e) {
      console.error(`FAIL  ${REPORT} is missing — run without --check first`);
      process.exit(1);
    }
    const drift = [];
    if (previous.content.hash !== manifest.content.hash) drift.push('data/ content hash changed');
    for (const tree of Object.keys(manifest.sourceTrees)) {
      const before = previous.sourceTrees && previous.sourceTrees[tree];
      if (!before || before.hash !== manifest.sourceTrees[tree].hash) drift.push(`${tree}/ hash changed`);
    }
    if (drift.length) {
      console.error('FAIL  source drift since the recorded manifest:\n  - ' + drift.join('\n  - '));
      process.exit(1);
    }
    console.log(`PASS  source matches ${REPORT} (revision ${previous.revision.head})`);
    return;
  }

  P.writeJson(REPORT, manifest);
  console.log(`wrote ${REPORT}`);
  console.log(`  revision        ${manifest.revision.head} (${manifest.revision.branch})`);
  console.log(`  data/           ${manifest.content.fileCount} files, ${manifest.content.bytes} bytes, ${manifest.content.hash.slice(0, 16)}…`);
  console.log(`  modules         ${manifest.moduleLoadOrder.length} total, ${manifest.coreModules.length} core`);
  console.log(`  html artifacts  ${manifest.htmlArtifacts.length}`);
}

if (require.main === module) main();

module.exports = { build, REPORT, HTML_ARTIFACTS, SOURCE_TREES };
