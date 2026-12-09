#!/usr/bin/env node
/*
 * build-legacy-artifact.mjs — compose the playable legacy single-file build for the
 * compatibility shell without touching the repository's legacy builders or artifacts.
 *
 * The composition mirrors the documented legacy build order:
 *   header + EmbeddedArt + window.TS_DATA bundle + modules (tools/modules.json) + footer
 * It reads the current approved source (data/ + js/ + vendor/ + tools/header.html,
 * tools/footer.html, tools/modules.json) and writes only under foundation/web/public/legacy/.
 * The legacy root index.html and named HTML artifacts are never read or written.
 *
 * Commands:
 *   node foundation/web/tools/build-legacy-artifact.mjs            # write artifact + manifest
 *   node foundation/web/tools/build-legacy-artifact.mjs --check    # verify existing output
 *   node foundation/web/tools/build-legacy-artifact.mjs --out DIR  # write to DIR
 *   node foundation/web/tools/build-legacy-artifact.mjs --json     # print manifest only
 */
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '..', '..', '..');
export const DEFAULT_OUT_DIR = path.resolve(HERE, '..', 'public', 'legacy');
export const ARTIFACT_NAME = 'artifact.html';
export const MANIFEST_NAME = 'artifact.manifest.json';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/** Depth-first, sorted file list; matches the project-wide deterministic walker. */
function walk(dir) {
  const out = [];
  const visit = (current) => {
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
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

const repoPath = (p) => path.relative(REPO_ROOT, p).split(path.sep).join('/');

/**
 * Compose the legacy artifact and its provenance manifest from source.
 * Pure read: returns bytes and hashes, does not write.
 */
export async function composeLegacyArtifact({ root = REPO_ROOT } = {}) {
  const read = (rel) => readFile(path.join(root, rel), 'utf8');

  let header;
  let footer;
  let modulesJson;
  try {
    [header, footer, modulesJson] = await Promise.all([
      read('tools/header.html'),
      read('tools/footer.html'),
      read('tools/modules.json'),
    ]);
  } catch (error) {
    throw new Error(`Legacy build inputs are missing: ${error.message}`);
  }

  const modules = JSON.parse(modulesJson);
  if (!Array.isArray(modules) || modules.length === 0) {
    throw new Error('tools/modules.json must list at least one module');
  }

  let artScript = '';
  const artPath = path.join(root, 'js/game/EmbeddedArt.js');
  let artSource = null;
  try {
    artSource = await readFile(artPath, 'utf8');
    artScript = `<script>\n${artSource.trim()}\n</script>\n`;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    // Embedded art is optional in the legacy composer.
  }

  const dataDir = path.join(root, 'data');
  const dataFiles = walk(dataDir).filter((file) => file.endsWith('.json'));
  if (dataFiles.length === 0) throw new Error('data/ contains no JSON files');

  const dataEntries = [];
  const tsData = {};
  for (const file of dataFiles) {
    const rel = path.relative(dataDir, file).split(path.sep).join('/');
    const text = await readFile(file, 'utf8');
    let value;
    try {
      value = JSON.parse(text);
    } catch (error) {
      throw new Error(`Invalid JSON in data/${rel}: ${error.message}`);
    }
    tsData[rel] = value;
    dataEntries.push({
      path: `data/${rel}`,
      bytes: Buffer.byteLength(text, 'utf8'),
      sha256: sha256(text),
    });
  }

  const jsonStr = JSON.stringify(tsData);
  const dataScript = `<script>\n/* data.bundle.js */\nwindow.TS_DATA = ${jsonStr};\n</script>\n`;

  const moduleEntries = [];
  const moduleScripts = [];
  let hasCore = false;
  let hasGame = false;
  for (const mod of modules) {
    if (typeof mod !== 'string' || /(^|[/\\])\.\.([/\\]|$)/.test(mod)) {
      throw new Error(`Unsafe module path in tools/modules.json: ${String(mod)}`);
    }
    if (mod.startsWith('js/core/') && !hasCore) {
      moduleScripts.push('<!-- core (DOM-free) -->\n');
      hasCore = true;
    } else if ((mod.startsWith('js/game/') || mod.startsWith('vendor/')) && !hasGame) {
      moduleScripts.push('<!-- game (browser) -->\n');
      hasGame = true;
    }
    const code = await readFile(path.join(root, mod), 'utf8');
    moduleEntries.push({ path: mod, bytes: Buffer.byteLength(code, 'utf8'), sha256: sha256(code) });
    moduleScripts.push(`<script>\n/* ${mod} */\n${code.trim()}\n</script>\n`);
  }

  const html = header + artScript + dataScript + moduleScripts.join('') + footer;
  const bytes = Buffer.from(html, 'utf8');

  // Aggregate matches the R00 project fingerprint convention: sha256 over
  // sorted "path:sha256" lines. It identifies the exact content set used here.
  const aggregateSha256 = sha256(dataEntries.map((entry) => `${entry.path}:${entry.sha256}`).join('\n'));

  const manifest = {
    schemaVersion: 1,
    name: 'three-seasons-legacy-artifact',
    composer: 'foundation/web/tools/build-legacy-artifact.mjs',
    composition: {
      order: ['tools/header.html', 'js/game/EmbeddedArt.js', 'data bundle', 'tools/modules.json modules', 'tools/footer.html'],
      embeddedArt: artSource !== null,
      dataRecords: dataEntries.length,
      modules: moduleEntries.length,
    },
    artifact: {
      path: ARTIFACT_NAME,
      bytes: bytes.length,
      sha256: sha256(bytes),
    },
    sources: {
      header: { path: 'tools/header.html', sha256: sha256(header) },
      footer: { path: 'tools/footer.html', sha256: sha256(footer) },
      embeddedArt: artSource === null ? null : { path: 'js/game/EmbeddedArt.js', sha256: sha256(artSource) },
      modules: moduleEntries,
      data: {
        count: dataEntries.length,
        aggregateSha256,
        files: dataEntries,
      },
    },
  };

  return { html, bytes, manifest };
}

/** Write artifact.html and artifact.manifest.json into outDir. */
export async function writeLegacyArtifact({ root = REPO_ROOT, outDir = DEFAULT_OUT_DIR } = {}) {
  const composed = await composeLegacyArtifact({ root });
  await mkdir(outDir, { recursive: true });
  const artifactPath = path.join(outDir, ARTIFACT_NAME);
  const manifestPath = path.join(outDir, MANIFEST_NAME);
  await writeFile(artifactPath, composed.bytes);
  await writeFile(manifestPath, `${JSON.stringify(composed.manifest, null, 2)}\n`, 'utf8');
  return { artifactPath, manifestPath, ...composed };
}

/** Compare freshly composed bytes/manifest with files on disk. */
export async function checkLegacyArtifact({ root = REPO_ROOT, outDir = DEFAULT_OUT_DIR } = {}) {
  const composed = await composeLegacyArtifact({ root });
  const artifactPath = path.join(outDir, ARTIFACT_NAME);
  const manifestPath = path.join(outDir, MANIFEST_NAME);
  const problems = [];

  let actualBytes;
  try {
    actualBytes = await readFile(artifactPath);
  } catch {
    problems.push(`missing ${repoPath(artifactPath)}`);
  }
  if (actualBytes && sha256(actualBytes) !== composed.manifest.artifact.sha256) {
    problems.push(`artifact sha256 mismatch: on disk ${sha256(actualBytes)}, source ${composed.manifest.artifact.sha256}`);
  }

  let actualManifest;
  try {
    actualManifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  } catch {
    problems.push(`missing or unreadable ${repoPath(manifestPath)}`);
  }
  if (actualManifest) {
    const expected = composed.manifest;
    if (actualManifest.artifact?.sha256 !== expected.artifact.sha256) {
      problems.push('manifest artifact sha256 does not match the composed artifact');
    }
    if (actualManifest.sources?.data?.aggregateSha256 !== expected.sources.data.aggregateSha256) {
      problems.push('manifest data aggregate does not match the current data/ set');
    }
  }

  return {
    ok: problems.length === 0,
    problems,
    artifactPath,
    manifest: composed.manifest,
  };
}

function parseArgs(argv) {
  const args = { check: false, json: false, outDir: DEFAULT_OUT_DIR };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check') args.check = true;
    else if (arg === '--json') args.json = true;
    else if (arg === '--out') {
      const next = argv[i + 1];
      if (!next) throw new Error('--out requires a directory');
      args.outDir = path.resolve(next);
      i += 1;
    } else if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: node foundation/web/tools/build-legacy-artifact.mjs [--check] [--json] [--out DIR]');
    return 0;
  }

  if (args.json) {
    const { manifest } = await composeLegacyArtifact();
    console.log(JSON.stringify(manifest, null, 2));
    return 0;
  }

  if (args.check) {
    const result = await checkLegacyArtifact({ outDir: args.outDir });
    if (!result.ok) {
      for (const problem of result.problems) console.error(`- ${problem}`);
      console.error('Legacy artifact is stale. Re-run without --check.');
      return 1;
    }
    console.log(`Legacy artifact OK: ${repoPath(result.artifactPath)} (${result.manifest.artifact.bytes} bytes, ${result.manifest.sources.data.count} data records, ${result.manifest.sources.modules.length} modules)`);
    return 0;
  }

  const result = await writeLegacyArtifact({ outDir: args.outDir });
  console.log(`Wrote ${repoPath(result.artifactPath)} (${result.manifest.artifact.bytes} bytes)`);
  console.log(`Data aggregate: ${result.manifest.sources.data.aggregateSha256}`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error.stack || error.message);
      process.exitCode = 1;
    },
  );
}
