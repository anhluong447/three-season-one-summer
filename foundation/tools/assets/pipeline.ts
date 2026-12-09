/* ============================================================================
 * pipeline.ts — inspect → validate → normalize → optimize → promote for one
 * manifest entry. Each step is idempotent and records its input/output hashes,
 * so re-running the pipeline yields the same manifest and bytes.
 * ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import type { Document } from '@gltf-transform/core';
import {
  AssetError,
  FOUNDATION_DIR,
  PUBLIC_ROOT,
  ensureDir,
  readJson,
  relativeToRepo,
  safeJoin,
  sha256,
  stableJson,
  writeBytesAtomic,
} from './core.ts';
import {
  OPTIMIZE_PROFILES,
  createIO,
  measureDocument,
  normalizeDocument,
  optimizeDocument,
  parseGlb,
  readDocument,
  requiredExtensionsOf,
  structuralIssues,
  validateGlb,
  writeGlb,
} from './gltf.ts';
import { licenseGate, type AssetEntry, type AssetMetrics, type LicenseRegistry } from './model.ts';
import { primarySource, quarantineDirectory, sourceDirectory } from './store.ts';

export function toolchainVersions(): Record<string, string> {
  const packageFile = path.join(FOUNDATION_DIR, 'package.json');
  const pkg = readJson(packageFile) as { devDependencies?: Record<string, string> };
  const deps = pkg.devDependencies ?? {};
  return {
    node: process.versions.node,
    gltfTransform: deps['@gltf-transform/core'] ?? 'unknown',
    sharp: deps['sharp'] ?? 'unknown',
    meshoptimizer: deps['meshoptimizer'] ?? 'unknown',
    three: deps['three'] ?? 'unknown',
  };
}

export function bundleBytes(entry: AssetEntry): number {
  return entry.source.sourceFiles.reduce((total, file) => total + file.bytes, 0);
}

export interface ProcessingConfigInput {
  normalize: AssetEntry['processing']['normalize'] | null;
  materialProfile: string | null;
  profile: string;
}

export function configHash(input: ProcessingConfigInput): string {
  const toolchain = toolchainVersions();
  return sha256(
    Buffer.from(
      stableJson({
        normalize: input.normalize,
        profile: input.profile,
        // Host Node versions are recorded per entry but excluded here: the
        // byte-determining tools are glTF Transform, sharp and meshoptimizer.
        toolchain: {
          gltfTransform: toolchain['gltfTransform'] ?? 'unknown',
          sharp: toolchain['sharp'] ?? 'unknown',
          meshoptimizer: toolchain['meshoptimizer'] ?? 'unknown',
          three: toolchain['three'] ?? 'unknown',
        },
        materialProfile: input.materialProfile,
      }),
      'utf8',
    ),
  );
}

function sourceAbsolute(entry: AssetEntry, relative: string): string {
  return safeJoin(sourceDirectory(entry.id), relative);
}

export async function readEntryDocument(entry: AssetEntry): Promise<Document> {
  const primary = primarySource(entry);
  const absolute = sourceAbsolute(entry, primary.path);
  if (primary.isGlb) return readDocument(fs.readFileSync(absolute));
  const io = createIO();
  try {
    return await io.read(absolute);
  } catch (error) {
    throw new AssetError('GLTF_DECODE', `${entry.id}: ${(error as Error).message}`);
  }
}

export interface InspectResult {
  metrics: AssetMetrics;
  issues: string[];
  generator: string;
  extensions: string[];
}

export async function inspectEntry(entry: AssetEntry): Promise<InspectResult> {
  const doc = await readEntryDocument(entry);
  const measured = measureDocument(doc);
  const issues = structuralIssues(doc);
  const bytes = bundleBytes(entry);
  entry.metrics = {
    ...measured.metrics,
    bytes: null,
    sourceBytes: bytes,
  };
  return {
    metrics: entry.metrics,
    issues,
    generator: doc.getRoot().getAsset()?.generator ?? 'unknown',
    extensions: doc
      .getRoot()
      .listExtensionsUsed()
      .map((extension) => extension.extensionName)
      .sort(),
  };
}

export interface ValidateResult {
  status: 'validated' | 'needs-human-review';
  reasons: string[];
  errors: number;
  warnings: number;
  structural: string[];
}

export async function validateEntry(entry: AssetEntry, registry: LicenseRegistry): Promise<ValidateResult> {
  const gate = licenseGate(entry, registry);
  const doc = await readEntryDocument(entry);
  const glb = await writeGlb(doc);
  const validation = await validateGlb(glb, `${entry.id}.glb`);
  const structural = structuralIssues(doc);
  entry.validation = validation;
  entry.runtime.requiredExtensions = requiredExtensionsOf(doc);
  if (gate.allowed && validation.errors === 0 && structural.length === 0) {
    entry.status = 'validated';
    return { status: 'validated', reasons: [], errors: 0, warnings: validation.warnings, structural };
  }
  entry.status = 'needs-human-review';
  return {
    status: 'needs-human-review',
    reasons: [...gate.reasons, ...structural, ...(validation.errors > 0 ? [`${validation.errors} validator errors`] : [])],
    errors: validation.errors,
    warnings: validation.warnings,
    structural,
  };
}

export interface NormalizeResult {
  before: AssetMetrics;
  after: AssetMetrics;
  quarantinePath: string;
  hash: string;
}

export async function normalizeEntry(entry: AssetEntry): Promise<NormalizeResult> {
  const doc = await readEntryDocument(entry);
  const config = entry.processing.normalize ?? { scale: 1, rotationYDegrees: 0, ground: true };
  const beforeMetrics = measureDocument(doc).metrics;
  normalizeDocument(doc, config);
  const bytes = await writeGlb(doc);
  const target = path.join(quarantineDirectory(entry.id), 'normalized.glb');
  writeBytesAtomic(target, bytes);
  entry.processing.changes = Array.from(new Set([...entry.processing.changes, 'normalize:ground-center']));
  entry.processing.normalize = config;
  const afterMetrics = {
    ...measureDocument(await readDocument(bytes)).metrics,
    bytes: bytes.byteLength,
    sourceBytes: bundleBytes(entry),
  };
  entry.metrics = afterMetrics;
  return {
    before: { ...beforeMetrics, bytes: bundleBytes(entry) },
    after: afterMetrics,
    quarantinePath: relativeToRepo(target),
    hash: sha256(bytes),
  };
}

export interface OptimizeResult {
  before: AssetMetrics;
  after: AssetMetrics;
  changes: string[];
  outputHash: string;
  outputPath: string | null;
  promoted: boolean;
  validationErrors: number;
  requiredExtensions: string[];
}

export async function optimizeEntry(
  entry: AssetEntry,
  registry: LicenseRegistry,
  options: { promote: boolean },
): Promise<OptimizeResult> {
  const profileName = entry.processing.profile;
  if (profileName === 'source-only') throw new AssetError('NO_PROFILE', `${entry.id} uses source-only and cannot be optimized`);
  const profile = OPTIMIZE_PROFILES[profileName];
  const doc = await readEntryDocument(entry);
  const normalizedPath = path.join(quarantineDirectory(entry.id), 'normalized.glb');
  const working = fs.existsSync(normalizedPath)
    ? await readDocument(fs.readFileSync(normalizedPath))
    : doc;
  const beforeMetrics = measureDocument(working).metrics;
  const changes = await optimizeDocument(working, profile);
  const bytes = await writeGlb(working);
  const parsed = parseGlb(bytes);
  const validation = await validateGlb(bytes, `${entry.id}.optimized.glb`);
  if (validation.errors > 0) {
    entry.validation = validation;
    throw new AssetError('OPTIMIZED_INVALID', `${entry.id}: optimized GLB has ${validation.errors} validator errors`);
  }
  const extensions = [...(parsed.json.extensionsRequired ?? [])].sort();
  const afterMetrics: AssetMetrics = {
    ...measureDocument(working).metrics,
    bytes: bytes.byteLength,
    sourceBytes: bundleBytes(entry),
  };
  entry.metrics = afterMetrics;
  entry.validation = validation;
  entry.runtime.sha256 = sha256(bytes);
  entry.runtime.bytes = bytes.byteLength;
  entry.runtime.requiredExtensions = extensions;
  entry.processing.changes = Array.from(new Set([...entry.processing.changes, ...changes]));
  entry.processing.configHash = configHash({
    normalize: entry.processing.normalize ?? null,
    materialProfile: entry.processing.materialProfile ?? null,
    profile: profile.name,
  });
  entry.processing.toolchain = { ...toolchainVersions() };

  let promoted = false;
  let outputPath: string | null = null;
  if (options.promote) {
    const gate = licenseGate(entry, registry);
    if (!gate.allowed) {
      entry.status = 'needs-human-review';
      throw new AssetError('PROMOTION_REFUSED', `${entry.id} cannot be promoted`, gate.reasons);
    }
    if (entry.runtime.path === null) throw new AssetError('NO_RUNTIME_PATH', `${entry.id} has no runtime path`);
    const target = safeJoin(PUBLIC_ROOT, entry.runtime.path);
    ensureDir(path.dirname(target));
    writeBytesAtomic(target, bytes);
    promoted = true;
    outputPath = relativeToRepo(target);
    entry.status = 'processed';
  }
  return {
    before: beforeMetrics,
    after: afterMetrics,
    changes,
    outputHash: entry.runtime.sha256 ?? '',
    outputPath,
    promoted,
    validationErrors: validation.errors,
    requiredExtensions: extensions,
  };
}

export function approveForPrototype(entry: AssetEntry, registry: LicenseRegistry): string[] {
  const reasons: string[] = [];
  const gate = licenseGate(entry, registry);
  reasons.push(...gate.reasons);
  if (entry.status !== 'previewed') reasons.push(`status ${entry.status} is not previewed`);
  if (entry.validation === undefined) reasons.push('no glTF validation evidence');
  else if (entry.validation.errors > 0) reasons.push(`${entry.validation.errors} validator errors`);
  if (entry.style.reviewStatus === 'rejected') reasons.push('style review rejected');
  if (reasons.length === 0) entry.status = 'approved-for-prototype';
  return reasons;
}
