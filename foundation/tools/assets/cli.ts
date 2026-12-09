#!/usr/bin/env node
/* ============================================================================
 * cli.ts — the R03 asset pipeline entry point.
 *
 *   assets:catalogue  inventory + counts
 *   assets:fetch      approved HTTPS acquisition into art/source
 *   assets:inspect    measure geometry, materials, bounds
 *   assets:validate   license gate + Khronos validation
 *   assets:normalize  ground-center pivot in quarantine
 *   assets:optimize   dedup/prune/WebP/meshopt and atomic promotion
 *   assets:preview    Playwright capture of the modern Three.js harness
 *   assets:report     deterministic Markdown/JSON evidence
 *   assets:verify     whole-pipeline gate, no network
 * ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import {
  DOWNLOAD_BUDGET_BYTES,
  PUBLIC_MODEL_DIR,
  PUBLIC_ROOT,
  REPORT_DIR,
  REPO_ROOT,
  SCENE_DIR,
  SOURCE_DIR,
  AssetError,
  directoryBytes,
  formatBytes,
  nowIso,
  readJson,
  relativeToRepo,
  safeJoin,
  sha256File,
  walkFiles,
} from './core.ts';
import { acquire, nodeHttp } from './fetch.ts';
import { OPTIMIZE_PROFILES, parseGlb, readDocument, validateGlb } from './gltf.ts';
import {
  SUPPORTED_EXTENSIONS,
  generateCredits,
  isPromoted,
  licenseGate,
  loadLicenseRegistry,
  validateAssetsManifest,
  validateScene,
  type AssetEntry,
  type AssetCategory,
  type AssetsManifest,
  type SceneDefinition,
} from './model.ts';
import {
  approveForPrototype,
  bundleBytes,
  configHash,
  inspectEntry,
  normalizeEntry,
  optimizeEntry,
  toolchainVersions,
  validateEntry,
} from './pipeline.ts';
import { runPreview, type PreviewSelection } from './preview.ts';
import { writeReports } from './report.ts';
import {
  appendProcessingLog,
  findAsset,
  loadAssets,
  loadCandidates,
  saveAssets,
  sourceDirectory,
  upsertAsset,
} from './store.ts';

interface Args {
  _: string[];
  flags: Record<string, string | true>;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { _: [], flags: {} };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === undefined) continue;
    if (!token.startsWith('--')) {
      args._.push(token);
      continue;
    }
    const [rawKey, inline] = token.slice(2).split('=', 2);
    if (rawKey === undefined) continue;
    if (inline !== undefined) {
      args.flags[rawKey] = inline;
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      args.flags[rawKey] = next;
      index += 1;
    } else {
      args.flags[rawKey] = true;
    }
  }
  return args;
}

function flagText(args: Args, key: string): string | null {
  const value = args.flags[key];
  return typeof value === 'string' ? value : null;
}

function flagTrue(args: Args, key: string): boolean {
  return args.flags[key] === true || args.flags[key] === 'true';
}

function fail(error: unknown): never {
  if (error instanceof AssetError) {
    process.stderr.write(`assets: ${error.code}: ${error.message}\n`);
    for (const detail of error.details) process.stderr.write(`  - ${detail}\n`);
  } else {
    process.stderr.write(`assets: ${(error as Error).stack ?? String(error)}\n`);
  }
  process.exit(1);
}

function selectEntries(manifest: AssetsManifest, args: Args): AssetEntry[] {
  const id = flagText(args, 'id');
  const category = flagText(args, 'category');
  if (id !== null) return [findAsset(manifest, id)];
  if (category !== null) {
    const entries = manifest.assets.filter((entry) => entry.category === (category as AssetCategory));
    if (entries.length === 0) throw new AssetError('NO_MATCH', `no assets in category ${category}`);
    return entries;
  }
  if (flagTrue(args, 'all') || manifest.assets.length === 0) return manifest.assets;
  throw new AssetError('USAGE', 'pass --id <asset>, --category <category> or --all');
}

function sourceBytesOnDisk(): number {
  return directoryBytes(SOURCE_DIR);
}

function logAsset(entry: AssetEntry, command: string, note: string, inputHash: string | null = null): void {
  appendProcessingLog({
    at: nowIso(),
    assetId: entry.id,
    command,
    status: entry.status,
    inputHash,
    outputHash: entry.runtime.sha256,
    bytes: entry.runtime.bytes,
    toolchain: entry.processing.toolchain,
    note,
  });
}

function loadScenes(knownIds: ReadonlySet<string>): SceneDefinition[] {
  if (!fs.existsSync(SCENE_DIR)) return [];
  return fs
    .readdirSync(SCENE_DIR)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => validateScene(readJson(path.join(SCENE_DIR, name)), knownIds));
}

async function commandCatalogue(args: Args): Promise<void> {
  const candidates = loadCandidates();
  const manifest = loadAssets();
  const registry = loadLicenseRegistry();
  const counts = new Map<string, number>();
  for (const candidate of candidates.candidates) counts.set(candidate.status, (counts.get(candidate.status) ?? 0) + 1);
  const report = {
    generatedAt: nowIso(),
    candidates: {
      total: candidates.candidates.length,
      byStatus: Object.fromEntries([...counts.entries()].sort()),
    },
    assets: manifest.assets.map((entry) => ({
      id: entry.id,
      category: entry.category,
      status: entry.status,
      licenseId: entry.source.licenseId,
      triangles: entry.metrics.triangles,
      sourceBytes: entry.metrics.sourceBytes ?? null,
      runtimeBytes: entry.runtime.bytes,
      gate: licenseGate(entry, registry).allowed,
    })),
    totals: {
      sourceBytes: sourceBytesOnDisk(),
      budgetBytes: DOWNLOAD_BUDGET_BYTES,
      assets: manifest.assets.length,
    },
  };
  if (flagTrue(args, 'json')) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }
  process.stdout.write(`Asset catalogue — ${manifest.assets.length} acquired of ${candidates.candidates.length} researched\n`);
  process.stdout.write(`Budget: ${formatBytes(report.totals.sourceBytes)} / ${formatBytes(DOWNLOAD_BUDGET_BYTES)}\n`);
  for (const [status, count] of Object.entries(report.candidates.byStatus)) {
    process.stdout.write(`  candidates ${status}: ${count}\n`);
  }
  for (const asset of report.assets) {
    process.stdout.write(
      `  ${asset.id.padEnd(22)} ${asset.status.padEnd(22)} ${asset.licenseId.padEnd(10)} ` +
        `${String(asset.triangles ?? '—').padStart(8)} tris  ${formatBytes(asset.sourceBytes ?? 0)}\n`,
    );
  }
}

async function commandFetch(args: Args): Promise<void> {
  const candidates = loadCandidates();
  const manifest = loadAssets();
  const registry = loadLicenseRegistry();
  const existing = new Map(manifest.assets.map((entry) => [entry.id, entry]));
  const wanted =
    flagText(args, 'id') !== null
      ? candidates.candidates.filter((candidate) => candidate.id === flagText(args, 'id'))
      : candidates.candidates.filter((candidate) => candidate.status === 'accepted');
  if (wanted.length === 0) throw new AssetError('USAGE', 'no accepted candidates matched');
  const toolchain = toolchainVersions();
  for (const candidate of wanted) {
    if (candidate.status !== 'accepted') throw new AssetError('NOT_ACCEPTED', `${candidate.id} is ${candidate.status}`);
    const remaining = DOWNLOAD_BUDGET_BYTES - sourceBytesOnDisk();
    const result = await acquire(candidate, {
      http: nodeHttp,
      budgetRemainingBytes: remaining,
      existingEntries: existing,
      toolchain,
      configHash: configHash({
        normalize: { scale: 1, rotationYDegrees: 0, ground: true },
        materialProfile: null,
        profile: candidate.category === 'architecture' ? 'architecture' : 'interior-prop',
      }),
      force: flagTrue(args, 'force'),
    });
    const entry = result.entry;
    upsertAsset(manifest, entry);
    existing.set(entry.id, entry);
    saveAssets(manifest);
    logAsset(entry, 'fetch', result.downloaded ? `downloaded ${result.sourceFiles.length} files` : 'cache hit');
    process.stdout.write(
      `${entry.id}: ${result.downloaded ? 'downloaded' : 'cached'} ${formatBytes(bundleBytes(entry))} -> ${relativeToRepo(sourceDirectory(entry.id))}\n`,
    );
    if (!licenseGate(entry, registry).allowed) {
      process.stdout.write(`  license gate: REVIEW REQUIRED (${licenseGate(entry, registry).reasons.join('; ')})\n`);
    }
  }
}

async function commandInspect(args: Args): Promise<void> {
  const manifest = loadAssets();
  for (const entry of selectEntries(manifest, args)) {
    const inputHash = entry.source.sha256;
    const result = await inspectEntry(entry);
    saveAssets(manifest);
    logAsset(entry, 'inspect', `${result.issues.length} structural issues`, inputHash);
    process.stdout.write(
      `${entry.id}: ${result.metrics.triangles ?? 0} tris, ${result.metrics.primitives ?? 0} primitives, ` +
        `${result.metrics.materials ?? 0} materials, ${result.metrics.textures ?? 0} textures, ` +
        `generator=${result.generator}, extensions=[${result.extensions.join(',')}]\n`,
    );
    for (const issue of result.issues) process.stdout.write(`  issue: ${issue}\n`);
  }
}

async function commandValidate(args: Args): Promise<void> {
  const manifest = loadAssets();
  const registry = loadLicenseRegistry();
  let failed = false;
  for (const entry of selectEntries(manifest, args)) {
    const result = await validateEntry(entry, registry);
    saveAssets(manifest);
    logAsset(entry, 'validate', result.reasons.join('; '));
    process.stdout.write(
      `${entry.id}: ${result.status} errors=${result.errors} warnings=${result.warnings}\n`,
    );
    for (const reason of result.reasons) {
      process.stdout.write(`  blocked: ${reason}\n`);
      failed = true;
    }
  }
  if (failed) process.exit(3);
}

async function commandNormalize(args: Args): Promise<void> {
  const manifest = loadAssets();
  for (const entry of selectEntries(manifest, args)) {
    const result = await normalizeEntry(entry);
    saveAssets(manifest);
    logAsset(entry, 'normalize', result.quarantinePath, entry.source.sha256);
    process.stdout.write(
      `${entry.id}: normalized ${result.quarantinePath} (${formatBytes(result.after.bytes ?? 0)})\n`,
    );
  }
}

async function commandOptimize(args: Args): Promise<void> {
  const manifest = loadAssets();
  const registry = loadLicenseRegistry();
  const promote = !flagTrue(args, 'no-promote');
  for (const entry of selectEntries(manifest, args)) {
    const profile = flagText(args, 'profile');
    if (profile !== null) {
      if (!(profile in OPTIMIZE_PROFILES)) throw new AssetError('BAD_PROFILE', `unknown profile ${profile}`);
      entry.processing.profile = profile as keyof typeof OPTIMIZE_PROFILES;
    }
    const before = bundleBytes(entry);
    const result = await optimizeEntry(entry, registry, { promote });
    saveAssets(manifest);
    logAsset(entry, 'optimize', `${result.changes.join(', ')}`, entry.source.sha256);
    process.stdout.write(
      `${entry.id}: ${before} -> ${entry.runtime.bytes ?? 0} bytes, ${result.after.triangles ?? 0} tris, ` +
        `extensions=[${result.requiredExtensions.join(',')}] ${promote ? `promoted ${result.outputPath ?? ''}` : 'quarantine only'}\n`,
    );
  }
}

async function commandPreview(args: Args): Promise<void> {
  const manifest = loadAssets();
  const registry = loadLicenseRegistry();
  const id = flagText(args, 'id');
  const category = flagText(args, 'category');
  const all = flagTrue(args, 'all');
  const sceneId = flagText(args, 'scene');
  const wantsAssets = all || id !== null || category !== null;
  const previewIds = new Set(
    wantsAssets
      ? manifest.assets
          .filter((entry) => (all || entry.id === id) && (category === null || entry.category === category))
          .map((entry) => entry.id)
      : [],
  );
  if (previewIds.size === 0 && sceneId === null) throw new AssetError('USAGE', 'no previewable assets matched');
  const assets = manifest.assets.filter((entry) => previewIds.has(entry.id));
  const allScenes = all || sceneId !== null ? loadScenes(new Set(manifest.assets.map((entry) => entry.id))) : [];
  const scenes = sceneId === null ? (all ? allScenes : []) : allScenes.filter((scene) => scene.id === sceneId);
  if (sceneId !== null && scenes.length === 0) throw new AssetError('NO_SCENE', `unknown scene ${sceneId}`);
  const variant = flagText(args, 'variant') ?? 'optimized';
  const views = (flagText(args, 'views') ?? 'study-three-quarter').split(',').filter((value): value is 'study-wide' | 'study-three-quarter' | 'study-front' | 'detail' =>
    ['study-wide', 'study-three-quarter', 'study-front', 'detail'].includes(value),
  );
  const selection: PreviewSelection = {
    assets,
    scenes,
    views: views.length > 0 ? views : ['study-three-quarter'],
    variants: variant === 'both' ? ['optimized', 'source'] : variant === 'source' ? ['source'] : ['optimized'],
    lighting: ['neutral-studio'],
    width: Number(flagText(args, 'width') ?? 960),
    height: Number(flagText(args, 'height') ?? 720),
    build: !flagTrue(args, 'no-build'),
    contactSheet: flagTrue(args, 'contact-sheet') || all,
    timeoutMs: Number(flagText(args, 'timeout') ?? 120_000),
  };
  for (const asset of assets) {
    const gate = licenseGate(asset, registry);
    if (!gate.allowed) throw new AssetError('PREVIEW_REFUSED', `${asset.id} failed the license gate`, gate.reasons);
    if (asset.runtime.path === null) throw new AssetError('NOT_PROCESSED', `${asset.id} has no runtime GLB`);
  }
  const result = await runPreview(manifest, selection);
  for (const asset of assets) {
    if (asset.preview.status === 'captured') {
      const reasons = approveForPrototype(asset, registry);
      for (const reason of reasons) process.stdout.write(`${asset.id}: not approved for prototype: ${reason}\n`);
    }
    logAsset(asset, 'preview', `${asset.preview.files.length} captures`);
  }
  saveAssets(manifest);
  process.stdout.write(
    `preview: ${result.status}${result.blockedReason === null ? '' : ` — ${result.blockedReason}`}\n` +
      `  browser: ${result.browserVersion ?? 'none'}\n  captures: ${result.captures.length}\n` +
      `  contact sheets: ${result.contactSheets.length}\n`,
  );
  if (result.status === 'BLOCKED') process.exit(4);
}

async function commandReport(): Promise<void> {
  const manifest = loadAssets();
  const candidates = loadCandidates();
  const registry = loadLicenseRegistry();
  const scenes = loadScenes(new Set(manifest.assets.map((entry) => entry.id))).map((scene) => ({
    id: scene.id,
    instances: scene.instances.length,
    ...(scene.description === undefined ? {} : { description: scene.description }),
  }));
  const files = writeReports({ manifest, candidates, registry, scenes });
  process.stdout.write(`reports: ${files.length}\n`);
  for (const file of files) process.stdout.write(`  ${file}\n`);
}

async function commandVerify(): Promise<void> {
  const failures: string[] = [];
  const notes: string[] = [];
  const manifest = loadAssets();
  const candidates = loadCandidates();
  const registry = loadLicenseRegistry();
  try {
    validateAssetsManifest(manifest, registry, { checkFiles: true });
    notes.push(`manifest: ${manifest.assets.length} entries, hashes and paths verified`);
  } catch (error) {
    const assetError = error as AssetError;
    failures.push(...(assetError.details.length > 0 ? assetError.details : [assetError.message]));
  }
  const scenes = loadScenes(new Set(manifest.assets.map((entry) => entry.id)));
  notes.push(`scenes: ${scenes.length} validated`);
  const sourceTotal = sourceBytesOnDisk();
  if (sourceTotal > DOWNLOAD_BUDGET_BYTES) failures.push(`source budget exceeded: ${sourceTotal} > ${DOWNLOAD_BUDGET_BYTES}`);
  else notes.push(`source budget: ${formatBytes(sourceTotal)} / ${formatBytes(DOWNLOAD_BUDGET_BYTES)}`);
  for (const entry of manifest.assets) {
    const gate = licenseGate(entry, registry);
    if (isPromoted(entry.status) && !gate.allowed) {
      failures.push(`${entry.id}: promoted without a passing license gate (${gate.reasons.join('; ')})`);
    }
    if (entry.preview.status === 'captured') {
      if (entry.preview.files.length === 0) failures.push(`${entry.id}: captured preview has no files`);
      for (const file of entry.preview.files) {
        const absolute = path.join(REPO_ROOT, file);
        if (!fs.existsSync(absolute) || fs.statSync(absolute).size === 0) failures.push(`${entry.id}: missing preview ${file}`);
      }
    }
    if (isPromoted(entry.status) && entry.runtime.path !== null) {
      const absolute = safeJoin(PUBLIC_ROOT, entry.runtime.path);
      if (!fs.existsSync(absolute)) failures.push(`${entry.id}: runtime GLB missing: ${entry.runtime.path}`);
      else if (entry.runtime.sha256 !== null && sha256File(absolute) !== entry.runtime.sha256) {
        failures.push(`${entry.id}: runtime hash mismatch`);
      }
    }
  }
  const allowedRuntime = new Set(
    manifest.assets.filter((entry) => isPromoted(entry.status) && entry.runtime.path !== null).map((entry) => entry.runtime.path),
  );
  for (const file of walkFiles(PUBLIC_MODEL_DIR)) {
    if (!file.endsWith('.glb')) {
      failures.push(`unexpected non-GLB file in the public model root: ${relativeToRepo(file)}`);
      continue;
    }
    const runtimePath = relativeToRepo(file).replace(/^foundation\/web\/public\//, '');
    if (!allowedRuntime.has(runtimePath)) failures.push(`unapproved public model: ${runtimePath}`);
  }
  const creditsPath = path.join(REPO_ROOT, 'docs', 'CREDITS.md');
  if (fs.existsSync(creditsPath)) {
    if (fs.readFileSync(creditsPath, 'utf8') !== generateCredits(manifest, registry)) {
      failures.push('docs/CREDITS.md is stale; run assets:report');
    } else notes.push('credits: reproducible');
  } else failures.push('docs/CREDITS.md missing; run assets:report');
  for (const report of ['asset-catalogue.md', 'asset-metrics.json', 'license-audit.md', 'rejected-assets.md', 'phase-b-asset-gaps.md']) {
    if (!fs.existsSync(path.join(REPORT_DIR, report))) failures.push(`missing report ${report}; run assets:report`);
  }
  const previewRun = path.join(REPORT_DIR, 'preview-run.json');
  if (fs.existsSync(previewRun)) {
    const raw = readJson(previewRun) as {
      status?: string;
      blockedReason?: string | null;
      stability?: { meanAbsDiff?: number; identical?: boolean };
    };
    if (raw.status === 'BLOCKED') failures.push(`preview run blocked: ${raw.blockedReason ?? 'unknown'}`);
    else notes.push('preview run: captured');
    if (raw.stability !== undefined && (raw.stability.meanAbsDiff ?? 255) > 2) {
      failures.push(`preview frames are not stable: mean abs diff ${raw.stability.meanAbsDiff ?? 'unknown'}`);
    } else if (raw.stability !== undefined) {
      notes.push('preview repeat capture: stable');
    }
  } else failures.push('preview-run.json missing; run assets:preview');
  let deepChecked = 0;
  for (const entry of manifest.assets) {
    if (!isPromoted(entry.status) || entry.runtime.path === null) continue;
    const absolute = safeJoin(PUBLIC_ROOT, entry.runtime.path);
    if (!fs.existsSync(absolute)) continue;
    try {
      const bytes = fs.readFileSync(absolute);
      const parsed = parseGlb(bytes);
      for (const extension of parsed.json.extensionsRequired ?? []) {
        if (!(SUPPORTED_EXTENSIONS as readonly string[]).includes(extension)) {
          failures.push(`${entry.id}: unsupported required extension ${extension}`);
        }
      }
      const validation = await validateGlb(bytes, entry.runtime.path);
      if (validation.errors > 0) failures.push(`${entry.id}: ${validation.errors} validator errors in the promoted GLB`);
      await readDocument(bytes);
      deepChecked += 1;
    } catch (error) {
      failures.push(`${entry.id}: ${(error as Error).message}`);
    }
  }
  notes.push(`promoted GLBs re-read and validated: ${deepChecked}`);
  notes.push(`candidates: ${candidates.candidates.length}`);
  for (const note of notes) process.stdout.write(`PASS ${note}\n`);
  if (failures.length > 0) {
    for (const failure of failures) process.stderr.write(`FAIL ${failure}\n`);
    process.exit(1);
  }
  process.stdout.write('assets:verify PASS\n');
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const command = argv[0] ?? 'help';
  const args = parseArgs(argv.slice(1));
  try {
    switch (command) {
      case 'catalogue':
        await commandCatalogue(args);
        break;
      case 'fetch':
        await commandFetch(args);
        break;
      case 'inspect':
        await commandInspect(args);
        break;
      case 'validate':
        await commandValidate(args);
        break;
      case 'normalize':
        await commandNormalize(args);
        break;
      case 'optimize':
        await commandOptimize(args);
        break;
      case 'preview':
        await commandPreview(args);
        break;
      case 'report':
        await commandReport();
        break;
      case 'verify':
        await commandVerify();
        break;
      default:
        process.stdout.write(
          'usage: assets <catalogue|fetch|inspect|validate|normalize|optimize|preview|report|verify> [--id ID] [--all]\n',
        );
        if (command !== 'help') process.exit(2);
    }
  } catch (error) {
    fail(error);
  }
}

void main();
