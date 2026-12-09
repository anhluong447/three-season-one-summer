import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual as equal, parseArgs } from 'node:util';
import {
  byteSpans, decodeUtf8, lf, parseLegacy, parseStrictJson, portablePath, sha256, verifyRecordRoundTrip,
} from './extract-legacy.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const byteLimit = 64 * 1024 * 1024;
const localPaths = [
  'Three Seasons_ One Summer.html',
  'Three_Seasons_One_Summer.html',
  'Three Seasons_ One Summer.html.bak',
  'Three Seasons_ One Summer.html.pre_overhaul_bak',
];
const sourcePaths = ['index.html', 'js', 'data', 'vendor', 'tools', 'tests', 'README.md', 'LICENSE'];
const template = 'tools/header.html';
const footer = 'tools/footer.html';
const moduleManifest = 'tools/modules.json';
const embeddedArt = 'js/game/EmbeddedArt.js';
const liveManifest = 'data.manifest.json';
const git = (args, input) => execFileSync('git', args, { cwd: root, maxBuffer: byteLimit, input });
const gitText = args => decodeUtf8(git(args), 'git').trim();
const fingerprints = bytes => ({ bytes: bytes.length, sha256: sha256(bytes) });
const fromRoot = path => join(root, path);
const sourceText = (files, path) => {
  const bytes = files.get(path);
  if (!bytes) throw new Error(`Source missing ${path}`);
  return decodeUtf8(bytes, path);
};

function gitTree(revision) {
  const tree = decodeUtf8(git(['ls-tree', '-r', '-z', revision, '--', ...sourcePaths]), 'git ls-tree').split('\0').filter(Boolean);
  const entries = tree.map(line => {
    const tab = line.indexOf('\t');
    const [mode, type, object] = line.slice(0, tab).split(' ');
    const path = line.slice(tab + 1);
    if (!['100644', '100755'].includes(mode) || type !== 'blob') throw new Error(`Expected regular source file: ${path}`);
    return { path, mode, object };
  });
  const batch = git(['cat-file', '--batch'], entries.map(({ object }) => object + '\n').join(''));
  const files = new Map();
  let at = 0;
  for (const { path, object } of entries) {
    const end = batch.indexOf(10, at);
    const [oid, type, size] = batch.subarray(at, end).toString('ascii').split(' ');
    const next = end + 1 + Number(size);
    if (oid !== object || type !== 'blob' || batch[next] !== 10) throw new Error(`Invalid Git blob response: ${path}`);
    files.set(path, batch.subarray(end + 1, next));
    at = next + 1;
  }
  if (at !== batch.length) throw new Error('Unexpected extra Git blob bytes');
  return { entries, files };
}

function workingFile(path) {
  const stat = lstatSync(fromRoot(path), { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.size > byteLimit) throw new Error(`Expected bounded regular checkout file: ${path}`);
  return readFileSync(fromRoot(path));
}

function jsonPaths(dir) {
  const dirents = readdirSync(fromRoot(dir), { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  return dirents.flatMap(entry => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return jsonPaths(path);
    if (!entry.isFile()) throw new Error(`Unexpected nonregular entry: ${path}`);
    return entry.name.endsWith('.json') ? [path] : [];
  });
}

// Match the builder's recursive sorted directory entries for an immutable Git tree.
function sourcePathOrder(a, b) {
  const left = a.split('/'), right = b.split('/');
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
  }
  return left.length - right.length;
}

function readContent(files, paths) {
  const keys = new Set();
  return Object.fromEntries(paths.map(path => {
    const key = path.slice('data/'.length);
    portablePath(key, '.json', keys, 'data/');
    return [key, parseStrictJson(sourceText(files, path), path).value];
  }));
}

function readModuleOrder(files) {
  const order = parseStrictJson(sourceText(files, moduleManifest), moduleManifest).value;
  if (!Array.isArray(order)) throw new Error(`${moduleManifest}: expected array`);
  const seen = new Set();
  for (const path of order) {
    portablePath(path, '.js', seen, moduleManifest);
    if (!/^(?:js|vendor)\//.test(path)) throw new Error(`${moduleManifest}: invalid module root: ${path}`);
  }
  return order;
}

// Model the existing Node builder without importing it (it writes two HTML files).
function renderFromSource(files, data, order) {
  const pieces = [sourceText(files, template)];
  if (files.has(embeddedArt)) pieces.push(`<script>\n${sourceText(files, embeddedArt).trim()}\n</script>\n`);
  pieces.push(`<script>\n/* data.bundle.js */\nwindow.TS_DATA = ${JSON.stringify(data)};\n</script>\n`);
  let core = false;
  let game = false;
  for (const path of order) {
    if (!core && path.startsWith('js/core/')) {
      pieces.push('<!-- core (DOM-free) -->\n');
      core = true;
    } else if (!game && /^(?:js\/game|vendor)\//.test(path)) {
      pieces.push('<!-- game (browser) -->\n');
      game = true;
    }
    pieces.push(`<script>\n/* ${path} */\n${sourceText(files, path).trim()}\n</script>\n`);
  }
  pieces.push(sourceText(files, footer));
  return pieces.join('');
}

const pointerPart = key => key.replaceAll('~', '~0').replaceAll('/', '~1');
function firstDifference(expected, actual, pointer = '') {
  if (Object.is(expected, actual)) return null;
  if (!expected || !actual || typeof expected !== 'object' || typeof actual !== 'object' ||
      Array.isArray(expected) !== Array.isArray(actual)) return { pointer, kind: 'value' };
  for (const key of Object.keys(expected)) {
    const next = `${pointer}/${pointerPart(key)}`;
    if (!Object.hasOwn(actual, key)) return { pointer: next, kind: 'missing-in-bundle' };
    const difference = firstDifference(expected[key], actual[key], next);
    if (difference) return difference;
  }
  for (const key of Object.keys(actual)) {
    if (!Object.hasOwn(expected, key)) return { pointer: `${pointer}/${pointerPart(key)}`, kind: 'bundle-only' };
  }
  return null;
}

function samePropertyOrder(a, b) {
  if (!a || typeof a !== 'object') return true; // only used after value equality
  const order = Object.keys(a);
  return equal(order, Object.keys(b)) && order.every(key => samePropertyOrder(a[key], b[key]));
}

function compareData(source, data) {
  const sourceOrder = Object.keys(source);
  const bundleOrder = Object.keys(data);
  const sourceOnly = sourceOrder.filter(path => !Object.hasOwn(data, path));
  const bundleOnly = bundleOrder.filter(path => !Object.hasOwn(source, path));
  const changed = [];
  const propertyOrderOnly = [];
  for (const path of bundleOrder) {
    if (!Object.hasOwn(source, path)) continue;
    if (!equal(source[path], data[path])) changed.push({ path, ...firstDifference(source[path], data[path]) });
    else if (!samePropertyOrder(source[path], data[path])) propertyOrderOnly.push(path);
  }
  return {
    exactRecordsAndNestedOrder: bundleOrder.length - bundleOnly.length - changed.length - propertyOrderOnly.length,
    changed, sourceOnly, bundleOnly, propertyOrderOnly,
    bundleOrderMatchesSourceBuild: equal(bundleOrder, sourceOrder),
    loaderOrderMatchesSource: equal(bundleOrder.toSorted(), sourceOrder.toSorted()),
  };
}

function textComparison(expected, actual, trim = false) {
  if (expected === null) return 'not-in-source';
  if (trim) [expected, actual] = [expected.trim(), actual.trim()];
  return actual === expected ? 'exact' : lf(actual) === lf(expected) ? 'line-endings-only' : 'different';
}

function cssReferences(styles) {
  // This inventory lists recognizable URL tokens, not a proof about arbitrary executable JS/CSS.
  return styles.flatMap(({ raw, line }) => Array.from(raw.matchAll(/\burl\s*\(\s*([^)]*?)\s*\)|@import\s+(['"])(.*?)\2/gi), match => ({
    blockLine: line, value: (match[1] ?? match[3]).replace(/^(['"])(.*)\1$/, '$2'),
  })));
}

function auditHtml(parsed, source, data, order, built) {
  const { html, scripts, styles, comments, records, jsonStart, jsonEnd } = parsed;
  const range = { start: jsonStart, end: jsonEnd };
  const span = byteSpans(html, [...scripts, ...styles, ...comments, ...records, range]);
  const named = scripts.filter(script => script.role === 'module').map(script => script.path);
  const hasArt = source.has(embeddedArt);
  const artCode = hasArt ? sourceText(source, embeddedArt) : null;
  const matchingArt = hasArt ? scripts.filter(script => script.role === 'inline' && textComparison(artCode, script.code, true) !== 'different') : [];
  const expectedFull = [...(hasArt ? [embeddedArt] : []), 'data.bundle.js', ...order];
  const observedFull = scripts.map((script, i) => script.path ?? (matchingArt.includes(script) ? embeddedArt : `#${i + 1}:${script.role}`));
  const block = value => ({ line: value.line, span: span(value), sha256: sha256(html.slice(value.start, value.end)) });
  const first = scripts[0], last = scripts.at(-1);
  const header = html.slice(0, first.start);
  const tail = html.slice(last.end).replace(/^(?:\r\n|\n|\r)/, '');
  verifyRecordRoundTrip(parsed);
  return {
    htmlParseErrors: parsed.errors,
    scriptCount: scripts.length,
    scripts: scripts.map((script, i) => {
      const path = observedFull[i];
      const sourceCode = source.has(path) ? sourceText(source, path) : null;
      return {
        ...block(script),
        bodySpan: span({ start: script.bodyStart, end: script.bodyEnd }),
        rawBodySha256: sha256(script.raw),
        codeTrimmedLfSha256: sha256(lf(script.code.trim())),
        role: matchingArt.includes(script) ? 'embedded-art' : script.role,
        path: script.path ?? (matchingArt.includes(script) ? embeddedArt : null),
        attributes: script.attributes,
        sourceComparisonAfterBuildTrim: script.role === 'data' || !sourceCode ? null : textComparison(sourceCode, script.code, true),
      };
    }),
    comments: comments.map(comment => ({ ...block(comment), text: comment.text })),
    styles: styles.map(style => ({ ...block(style), bodySpan: span({ start: style.bodyStart, end: style.bodyEnd }), attributes: style.attributes })),
    templates: {
      header: { ...fingerprints(Buffer.from(header)), sourceComparison: textComparison(sourceText(source, template), header) },
      footer: { ...fingerprints(Buffer.from(tail)), sourceComparison: textComparison(sourceText(source, footer), tail) },
    },
    moduleOrderMatches: equal(order, named),
    sourceOnlyModules: order.filter(path => !named.includes(path)),
    bundleOnlyModules: named.filter(path => !order.includes(path)),
    fullScriptOrderMatches: equal(expectedFull, observedFull),
    standaloneBuildComparison: textComparison(built, html),
    data: {
      recordCount: records.length,
      rawJsonSpan: span(range),
      rawJsonSha256: sha256(html.slice(jsonStart, jsonEnd)),
      roundTrip: 'PASS',
      records: records.map(({ path, start, end }) => ({ path, valueSpan: span({ start, end }), valueSha256: sha256(html.slice(start, end)) })),
      effectiveLoaderOrder: Object.keys(parsed.data).sort(),
      sourceComparison: compareData(data, parsed.data),
    },
    assets: {
      markupReferences: parsed.markupReferences,
      cssReferences: cssReferences(styles),
      embeddedArtPath: matchingArt.length === 1 ? embeddedArt : null,
      inlineImageDataUrisByScript: scripts.flatMap((script, i) => {
        const occurrences = script.code.match(/data:image\/[\w.+-]+;base64,/g)?.length ?? 0;
        return occurrences ? [{ script: observedFull[i], occurrences }] : [];
      }),
      localVendorScripts: named.filter(path => path.startsWith('vendor/')),
      nonNullAudioKeys: Object.entries(parsed.data['art.json']?.audio ?? {}).filter(([key, value]) => !key.startsWith('_') && value !== null).map(([key]) => key),
    },
  };
}

function main() {
  const { values } = parseArgs({ options: {
    revision: { type: 'string', default: 'HEAD' },
    out: { type: 'string' },
    'require-clean-source': { type: 'boolean' },
  } });
  const revision = gitText(['rev-parse', '--verify', '--end-of-options', `${values.revision}^{commit}`]);
  const { entries, files } = gitTree(revision);
  const checkout = new Map();
  const inventory = entries.map(entry => {
    const baseline = files.get(entry.path);
    const working = workingFile(entry.path);
    if (working) checkout.set(entry.path, working);
    let comparison = 'missing';
    if (working) {
      comparison = working.equals(baseline) ? 'exact' : textComparison(decodeUtf8(baseline, entry.path), decodeUtf8(working, entry.path));
    }
    return { ...entry, ...fingerprints(baseline), checkout: working ? { ...fingerprints(working), comparison } : { comparison } };
  });
  const buildOrder = jsonPaths('data');
  const baselinePaths = entries.map(entry => entry.path).filter(path => path.startsWith('data/') && path.endsWith('.json')).sort(sourcePathOrder);
  const checkoutExtraJson = buildOrder.filter(path => !files.has(path));
  for (const path of checkoutExtraJson) checkout.set(path, workingFile(path));
  const data = readContent(files, baselinePaths);
  const checkoutData = readContent(checkout, buildOrder);
  const order = readModuleOrder(files);
  const built = renderFromSource(files, data, order);
  const checkoutBuilt = renderFromSource(checkout, checkoutData, readModuleOrder(checkout));
  const revisions = gitText(['log', '--format=%H', revision, '--', 'index.html']).split('\n').filter(Boolean);
  const analyzed = new Map();
  const artifacts = [];
  function analyze(id, origin, bytes) {
    const metadata = fingerprints(bytes);
    const existing = analyzed.get(metadata.sha256);
    const artifact = { id, ...origin, ...metadata };
    if (existing) artifact.byteIdenticalTo = existing.artifact.id;
    else {
      const parsed = parseLegacy(bytes, id);
      artifact.lfSha256 = sha256(lf(parsed.html));
      artifact.newlineCount = parsed.html.match(/\n/g)?.length ?? 0;
      artifact.audit = auditHtml(parsed, files, data, order, built);
      analyzed.set(metadata.sha256, { artifact, parsed });
    }
    artifacts.push(artifact);
    return analyzed.get(metadata.sha256);
  }

  const oracle = analyze('git-baseline:index.html', { kind: 'git', revision, path: 'index.html' }, files.get('index.html'));
  for (const older of revisions.slice(1)) {
    analyze(`${older.slice(0, 12)}:index.html`, { kind: 'git', revision: older, path: 'index.html' }, git(['show', `${older}:index.html`]));
  }
  analyze('checkout:index.html', { kind: 'checkout', path: 'index.html' }, checkout.get('index.html'));
  const snapshots = new Map();
  for (const path of localPaths) {
    const bytes = workingFile(path);
    if (!bytes) artifacts.push({ id: path, path, kind: 'local-snapshot', status: 'absent' });
    else snapshots.set(path, analyze(path, { kind: 'local-snapshot', path }, bytes));
  }
  const earlier = snapshots.get(localPaths[2]);
  const historic = snapshots.get(localPaths[3]);
  let backupComparison = null;
  if (earlier && historic) {
    backupComparison = {
      expected: earlier.artifact.id,
      compared: historic.artifact.id,
      data: compareData(earlier.parsed.data, historic.parsed.data),
      changedModuleBodies: historic.artifact.audit.scripts.filter(script => script.role === 'module' &&
        script.codeTrimmedLfSha256 !== earlier.artifact.audit.scripts.find(other => other.path === script.path)?.codeTrimmedLfSha256).map(script => script.path),
    };
  }
  const checkoutChangedFiles = inventory.filter(({ checkout }) => !['exact', 'line-endings-only'].includes(checkout.comparison)).map(({ path }) => path);
  const sourceWorks = checkoutChangedFiles.length === 0 && checkoutExtraJson.length === 0;
  const equivalent = ['exact', 'line-endings-only'];
  const audit = oracle.artifact.audit;
  const bundleCheck = audit.data.sourceComparison;
  const staticParity = audit.htmlParseErrors.length === 0 && audit.fullScriptOrderMatches &&
    audit.data.roundTrip === 'PASS' && bundleCheck.exactRecordsAndNestedOrder === baselinePaths.length &&
    bundleCheck.bundleOrderMatchesSourceBuild && bundleCheck.loaderOrderMatchesSource &&
    equivalent.includes(audit.standaloneBuildComparison);
  const checkoutBuildComparison = textComparison(oracle.parsed.html, checkoutBuilt);
  const checkoutStatus = sourceWorks && equivalent.includes(checkoutBuildComparison) ? 'PASS' : 'NEEDS_REVIEW';
  const sourceManifest = {
    version: 1,
    revision,
    sourceTree: {
      scope: sourcePaths,
      sha256: sha256(inventory.map(entry => `${entry.mode} ${entry.sha256} ${entry.path}\n`).join('')),
      algorithm: 'SHA-256 over Git-tree-order lines: <mode> <blob SHA-256> <path> LF; sizes/hashes are raw bytes',
      checkoutMatchesPinnedSource: sourceWorks,
      checkoutChangedFiles,
      checkoutExtraJson,
      files: inventory,
    },
    provenance: {
      indexRevisionHistory: revisions,
      sourceLastChanged: gitText(['log', '-1', '--format=%H', revision, '--', 'data', 'js', 'vendor', 'tools/build.js', template, footer, moduleManifest]),
      observedWorkflow: {
        builder: 'tools/build.js',
        builderWrites: ['target path', 'Three Seasons_ One Summer.html'],
        moduleManifest,
        dataRecordCount: baselinePaths.length,
        dataSourceOrder: Object.keys(data),
        namedModuleOrder: order,
        standaloneScriptOrder: audit.scripts.map(script => script.path),
        liveManifest: { path: liveManifest, checkoutExists: existsSync(fromRoot(liveManifest)), revisionHistory: gitText(['log', '--format=%H', revision, '--', liveManifest]).split('\n').filter(Boolean) },
        tests: ['tests/harness.js', 'tests/run_all.js', 'tests/validator.js', 'tests/legacy_migration_fixtures.test.js'],
      },
    },
    preservation: {
      publishedOracle: { revision, path: 'index.html', ...fingerprints(files.get('index.html')) },
      historicalCandidate: localPaths[3],
      gameplayMigrationAuthority: 'NEEDS_REVIEW',
      reason: 'The immutable published/source revision and the local historical V1 candidate have materially different data and rules. Do not substitute one for the other.',
    },
    assets: audit.assets,
  };
  const extraction = {
    version: 1,
    revision,
    status: staticParity ? 'PASS' : 'FAIL',
    scope: 'Nonexecuting source/HTML audit only; not gameplay parity or migration-authority approval.',
    recovery: 'NOT_REQUIRED: modular source exists. No extracted files written to production or legacy/recovered.',
    offsets: 'Zero-based UTF-8 byte offsets, start-inclusive/end-exclusive; line numbers are one-based.',
    inputEncoding: 'UTF-8, decoded strictly; record values and hash spans are unnormalized.',
    roundTrip: 'Parse each raw value slice individually; reassemble exact value bytes and check deep equality and order, including DataStore.loadFiles sorted paths. No application scripts run.',
    checkoutStatus,
    checkoutBuildComparison,
    artifacts,
    backupComparison,
  };
  const output = values.out ? resolve(values.out) : mkdtempSync(join(tmpdir(), 'three-seasons-r00-'));
  if (values.out) mkdirSync(output); // never reuse an existing directory or overwrite existing files
  for (const [path, report] of [['source-manifest.json', sourceManifest], ['extraction.json', extraction]]) {
    writeFileSync(join(output, path), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  }
  console.log(`${extraction.status}: pinned source, ${audit.data.recordCount} records, ${audit.scriptCount} scripts; checkout ${checkoutStatus}; reports in ${output}`);
  if (!staticParity || values['require-clean-source'] && checkoutStatus !== 'PASS') process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
