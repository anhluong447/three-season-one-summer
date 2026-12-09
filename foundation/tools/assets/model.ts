/* ============================================================================
 * model.ts — typed asset manifest contract, JSON-schema + semantic validation,
 * the license promotion gate and deterministic credits generation.
 *
 * Schema validation catches shape errors. The semantic pass is the actual gate:
 * duplicate IDs, unsafe or missing runtime paths, hash mismatches, unknown
 * licenses, attribution gaps and production entries without a redistribution
 * decision are rejected. Tests exercise every one of those branches.
 * ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import Ajv from 'ajv';
import type { ValidateFunction } from 'ajv';
import {
  AssetError,
  LICENSES_FILE,
  PUBLIC_ROOT,
  SCHEMA_DIR,
  SOURCE_DIR,
  bundleHash,
  readJson,
  safeJoin,
  sha256File,
} from './core.ts';

export const ASSET_ID_PATTERN = /^[a-z][a-z0-9]*\.[a-z0-9-]+\.[0-9]{3}$/;
export const SUPPORTED_EXTENSIONS = [
  'KHR_mesh_quantization',
  'EXT_meshopt_compression',
  'EXT_texture_webp',
  'KHR_materials_sheen',
  'KHR_materials_specular',
  'KHR_materials_ior',
  'KHR_texture_transform',
  'KHR_materials_variants',
  'KHR_materials_emissive_strength',
  'KHR_materials_unlit',
  'KHR_materials_clearcoat',
  'KHR_materials_transmission',
  'KHR_materials_volume',
  'KHR_materials_specular',
  'KHR_lights_punctual',
] as const;

export type AssetStatus =
  | 'candidate'
  | 'rejected-license'
  | 'rejected-style'
  | 'downloaded-quarantine'
  | 'validated'
  | 'processed'
  | 'previewed'
  | 'approved-for-prototype'
  | 'approved-for-production'
  | 'needs-human-review';

export type AssetCategory =
  | 'interior'
  | 'architecture'
  | 'street'
  | 'nature'
  | 'coastal'
  | 'material'
  | 'character';

export interface SourceFileRecord {
  path: string;
  url: string;
  sha256: string;
  bytes: number;
}

export interface AssetSource {
  provider: string;
  pageUrl: string;
  downloadUrl: string;
  author: string;
  licenseId: string;
  licenseUrl: string;
  acquiredAt: string;
  sha256: string;
  attribution: string;
  browserDistribution: 'allowed' | 'review-required' | 'prohibited';
  distributionRationale: string;
  sourceFiles: SourceFileRecord[];
}

export interface NormalizeConfig {
  scale: number;
  rotationYDegrees: number;
  ground: boolean;
}

export interface AssetProcessing {
  profile: 'interior-prop' | 'architecture' | 'nature' | 'coastal' | 'source-only';
  toolchain: Record<string, string>;
  configHash: string;
  changes: string[];
  normalize?: NormalizeConfig;
  materialProfile?: string;
}

export interface AssetRuntime {
  path: string | null;
  sha256: string | null;
  bytes: number | null;
  units: 'meters';
  scale: [number, number, number];
  rotationDegrees: [number, number, number];
  pivot: 'ground-center' | 'authored';
  castShadow: boolean;
  receiveShadow: boolean;
  requiredExtensions: string[];
}

export interface AssetBounds {
  min: [number, number, number];
  max: [number, number, number];
  size: [number, number, number];
}

export interface AssetMetrics {
  triangles: number | null;
  primitives: number | null;
  materials: number | null;
  textures: number | null;
  animations: number | null;
  bytes: number | null;
  sourceBytes?: number | null;
  bounds: AssetBounds | null;
  gpuMemoryEstimateBytes: number | null;
}

export interface AssetValidationMessage {
  code: string;
  severity: number;
  message: string;
}

export interface AssetValidation {
  validator: string;
  errors: number;
  warnings: number;
  infos: number;
  messages: AssetValidationMessage[];
}

export interface AssetEntry {
  id: string;
  category: AssetCategory;
  status: AssetStatus;
  source: AssetSource;
  processing: AssetProcessing;
  runtime: AssetRuntime;
  metrics: AssetMetrics;
  collision: { type: 'box' | 'none' | 'mesh-review'; reviewRequired: boolean };
  style: { collection: string; materialProfile: string; reviewStatus: 'needs-human-review' | 'approved' | 'rejected' };
  preview: { status: 'not-run' | 'captured' | 'blocked'; files: string[] };
  validation?: AssetValidation;
}

export interface AssetsManifest {
  schemaVersion: 1;
  assets: AssetEntry[];
}

export interface LicenseRecord {
  name: string;
  spdx: string;
  url: string;
  requiresAttribution: boolean;
  redistribution: {
    browserEmbedding: 'allowed' | 'review-required' | 'prohibited';
    standaloneRedistribution: 'allowed' | 'review-required' | 'prohibited';
    modification: 'allowed' | 'review-required' | 'prohibited';
  };
  notes: string;
}

export interface LicenseRegistry {
  schemaVersion: 1;
  licenses: Record<string, LicenseRecord>;
}

export interface CandidateEntry {
  id: string;
  title: string;
  category: AssetCategory;
  sourcePage: string;
  format: string;
  licenseExpected: string;
  status:
    | 'candidate'
    | 'accepted'
    | 'rejected-license'
    | 'rejected-style'
    | 'rejected-format'
    | 'blocked-source'
    | 'over-budget';
  notes: string;
  acquire?: {
    provider: 'polyhaven' | 'github-raw';
    slug: string;
    variant: string;
    author?: string;
    pageUrl?: string;
    licenseId?: string;
    licenseUrl?: string;
    downloadUrl?: string;
    attribution?: string;
  };
}

export interface CandidateRegister {
  schemaVersion: 1;
  researchedAt: string;
  candidates: CandidateEntry[];
}

export interface SceneInstance {
  id: string;
  assetId?: string;
  blockout?: { size: [number, number, number]; reviewRequired: true };
  position: [number, number, number];
  rotationYDegrees: number;
  scale?: [number, number, number];
}

export interface SceneDefinition {
  schemaVersion: 1;
  id: string;
  units: 'meters';
  description?: string;
  instances: SceneInstance[];
  cameraPreset: 'study-three-quarter' | 'study-wide' | 'study-front';
  lightingPreset: 'neutral-studio' | 'summer-afternoon';
  captures?: { id: string; view: 'study-wide' | 'study-three-quarter' | 'study-front' | 'detail'; lightingPreset: 'neutral-studio' | 'summer-afternoon' }[];
}

export interface Issue {
  code: string;
  path: string;
  message: string;
}

const ajv = new Ajv({ allErrors: true, strict: false });
const compiled = new Map<string, ValidateFunction>();

function schemaValidator(name: string): ValidateFunction {
  const existing = compiled.get(name);
  if (existing !== undefined) return existing;
  const schema = readJson(path.join(SCHEMA_DIR, `${name}.schema.json`));
  const validate = ajv.compile(schema as Record<string, unknown>);
  compiled.set(name, validate);
  return validate;
}

function errorsOf(name: string, validate: ValidateFunction): Issue[] {
  if (validate.errors === null || validate.errors === undefined) return [];
  return validate.errors.map((error) => ({
    code: `SCHEMA_${name.toUpperCase()}`,
    path: error.instancePath.length > 0 ? error.instancePath : '/',
    message: `${error.keyword}: ${error.message ?? 'invalid'}`,
  }));
}

function schemaCheck(name: string, data: unknown): Issue[] {
  const validate = schemaValidator(name);
  if (validate(data)) return [];
  return errorsOf(name, validate);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function finiteTriple(value: unknown): value is [number, number, number] {
  return Array.isArray(value) && value.length === 3 && value.every(isFiniteNumber);
}

function pathIsSafe(relative: string, root: string = PUBLIC_ROOT): boolean {
  try {
    safeJoin(root, relative);
    return true;
  } catch {
    return false;
  }
}

export function loadLicenseRegistry(file: string = LICENSES_FILE): LicenseRegistry {
  const raw = readJson(file);
  const issues = schemaCheck('licenses', raw);
  if (issues.length > 0 || !isRecord(raw) || !isRecord(raw['licenses'])) {
    throw new AssetError('LICENSE_REGISTRY_INVALID', 'license registry failed schema validation', issueDetails(issues));
  }
  return raw as unknown as LicenseRegistry;
}

export function loadCandidateRegister(file: string): CandidateRegister {
  const raw = readJson(file);
  const issues = schemaCheck('candidates', raw);
  if (issues.length > 0) {
    throw new AssetError('CANDIDATES_INVALID', 'candidate register failed schema validation', issueDetails(issues));
  }
  return raw as unknown as CandidateRegister;
}

export function loadAssetsManifest(file: string): AssetsManifest {
  const raw = readJson(file);
  return validateAssetsManifest(raw, loadLicenseRegistry(), { checkFiles: false });
}

export interface ValidateOptions {
  /** Verify referenced files exist and their hashes match. Default true. */
  checkFiles?: boolean;
  /** Override the served model root (tests). */
  publicRoot?: string;
  /** Override the source bundle root (tests). */
  sourceRoot?: string;
}

export function validateAssetsManifest(
  raw: unknown,
  registry: LicenseRegistry,
  options: ValidateOptions = {},
): AssetsManifest {
  const checkFiles = options.checkFiles ?? true;
  const publicRoot = options.publicRoot ?? PUBLIC_ROOT;
  const sourceRootBase = options.sourceRoot ?? SOURCE_DIR;
  const issues: Issue[] = schemaCheck('assets', raw);
  if (issues.length > 0) {
    throw new AssetError('ASSET_MANIFEST_INVALID', 'asset manifest failed schema validation', issueDetails(issues));
  }
  const manifest = raw as AssetsManifest;
  const semantic: Issue[] = [];
  const seen = new Set<string>();
  for (const entry of manifest.assets) {
    const prefix = `/assets/${entry.id}`;
    if (seen.has(entry.id)) semantic.push({ code: 'DUPLICATE_ID', path: prefix, message: 'duplicate asset id' });
    seen.add(entry.id);
    if (!ASSET_ID_PATTERN.test(entry.id)) {
      semantic.push({ code: 'BAD_ID', path: prefix, message: 'asset id does not match the required pattern' });
    }
    const license = registry.licenses[entry.source.licenseId];
    if (license === undefined) {
      semantic.push({
        code: 'UNKNOWN_LICENSE',
        path: `${prefix}/source/licenseId`,
        message: `license ${entry.source.licenseId} is not in the registry`,
      });
    } else if (entry.source.browserDistribution === 'allowed' && license.redistribution.browserEmbedding !== 'allowed') {
      semantic.push({
        code: 'DISTRIBUTION_CONFLICT',
        path: `${prefix}/source/browserDistribution`,
        message: `browser distribution claims allowed but ${license.spdx} forbids or defers browser embedding`,
      });
    }
    if (license !== undefined && license.requiresAttribution && entry.source.attribution.trim().length === 0) {
      semantic.push({
        code: 'ATTRIBUTION_MISSING',
        path: `${prefix}/source/attribution`,
        message: `${license.spdx} requires attribution text`,
      });
    }
    if (!finiteTriple(entry.runtime.scale) || entry.runtime.scale.some((value) => value <= 0)) {
      semantic.push({ code: 'BAD_SCALE', path: `${prefix}/runtime/scale`, message: 'scale must be three finite positive numbers' });
    }
    if (!finiteTriple(entry.runtime.rotationDegrees)) {
      semantic.push({
        code: 'BAD_ROTATION',
        path: `${prefix}/runtime/rotationDegrees`,
        message: 'rotation must be three finite numbers',
      });
    }
    for (const extension of entry.runtime.requiredExtensions) {
      if (!(SUPPORTED_EXTENSIONS as readonly string[]).includes(extension)) {
        semantic.push({
          code: 'UNSUPPORTED_EXTENSION',
          path: `${prefix}/runtime/requiredExtensions`,
          message: `${extension} is not on the preview loader allowlist`,
        });
      }
    }
    const promoted = isPromoted(entry.status);
    if (promoted) {
      if (entry.runtime.path === null || entry.runtime.sha256 === null || entry.runtime.bytes === null) {
        semantic.push({
          code: 'RUNTIME_METADATA_MISSING',
          path: prefix,
          message: `${entry.status} requires runtime path, hash and bytes`,
        });
      } else {
        const runtimeSafe = pathIsSafe(entry.runtime.path, publicRoot);
        if (!runtimeSafe) {
          semantic.push({ code: 'PATH_UNSAFE', path: `${prefix}/runtime/path`, message: 'runtime path escapes the public root' });
        } else if (!entry.runtime.path.startsWith('assets/models/')) {
          semantic.push({
            code: 'PATH_UNPUBLISHED',
            path: `${prefix}/runtime/path`,
            message: 'runtime path must live under assets/models/',
          });
        }
        if (entry.metrics.triangles === null || entry.metrics.bounds === null) {
          semantic.push({
            code: 'METRICS_MISSING',
            path: prefix,
            message: `${entry.status} requires measured triangles and bounds`,
          });
        }
        if (checkFiles && runtimeSafe) {
          const absolute = safeJoin(publicRoot, entry.runtime.path);
          if (!fs.existsSync(absolute)) {
            semantic.push({ code: 'RUNTIME_MISSING', path: `${prefix}/runtime/path`, message: 'runtime file is missing' });
          } else {
            if (sha256File(absolute) !== entry.runtime.sha256) {
              semantic.push({ code: 'RUNTIME_HASH_MISMATCH', path: `${prefix}/runtime/sha256`, message: 'runtime hash mismatch' });
            }
            if (fs.statSync(absolute).size !== entry.runtime.bytes) {
              semantic.push({ code: 'RUNTIME_BYTES_MISMATCH', path: `${prefix}/runtime/bytes`, message: 'runtime size mismatch' });
            }
          }
        }
      }
      if (entry.source.browserDistribution !== 'allowed') {
        semantic.push({
          code: 'DISTRIBUTION_NOT_ALLOWED',
          path: `${prefix}/source/browserDistribution`,
          message: 'a promoted asset needs browserDistribution: allowed',
        });
      }
      if (entry.status === 'approved-for-production' && entry.style.reviewStatus !== 'approved') {
        semantic.push({
          code: 'STYLE_NOT_APPROVED',
          path: `${prefix}/style/reviewStatus`,
          message: 'production approval requires a recorded visual approval',
        });
      }
      if (checkFiles) {
        const sourceRoot = safeJoin(sourceRootBase, entry.id);
        const actual = bundleHash(entry.source.sourceFiles);
        if (actual !== entry.source.sha256) {
          semantic.push({
            code: 'SOURCE_BUNDLE_MISMATCH',
            path: `${prefix}/source/sha256`,
            message: 'source bundle hash does not match the recorded file list',
          });
        }
        for (const file of entry.source.sourceFiles) {
          const absolute = safeJoin(sourceRoot, file.path);
          if (!fs.existsSync(absolute)) {
            semantic.push({ code: 'SOURCE_MISSING', path: `${prefix}/source/sourceFiles`, message: `missing source ${file.path}` });
          } else if (sha256File(absolute) !== file.sha256) {
            semantic.push({ code: 'SOURCE_HASH_MISMATCH', path: `${prefix}/source/sourceFiles`, message: `hash mismatch ${file.path}` });
          }
        }
      }
    } else if (entry.runtime.path !== null && !pathIsSafe(entry.runtime.path, publicRoot)) {
      semantic.push({ code: 'PATH_UNSAFE', path: `${prefix}/runtime/path`, message: 'runtime path escapes the public root' });
    }
  }
  if (semantic.length > 0) {
    throw new AssetError('ASSET_MANIFEST_SEMANTIC', 'asset manifest failed semantic validation', issueDetails(semantic));
  }
  return manifest;
}

function issueDetails(issues: Issue[]): string[] {
  return issues.map((issue) => `${issue.code} ${issue.path}: ${issue.message}`);
}

export function isPromoted(status: AssetStatus): boolean {
  return (
    status === 'processed' ||
    status === 'previewed' ||
    status === 'approved-for-prototype' ||
    status === 'approved-for-production'
  );
}

export function licenseGate(entry: AssetEntry, registry: LicenseRegistry): { allowed: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const license = registry.licenses[entry.source.licenseId];
  if (license === undefined) reasons.push(`unknown license ${entry.source.licenseId}`);
  if (entry.source.browserDistribution !== 'allowed') {
    reasons.push(`browser distribution is ${entry.source.browserDistribution}`);
  }
  if (license !== undefined) {
    if (license.redistribution.browserEmbedding !== 'allowed') {
      reasons.push(`${license.spdx} browser embedding is ${license.redistribution.browserEmbedding}`);
    }
    if (license.requiresAttribution && entry.source.attribution.trim().length === 0) {
      reasons.push(`${license.spdx} requires attribution text`);
    }
  }
  return { allowed: reasons.length === 0, reasons };
}

export function validateScene(raw: unknown, knownAssetIds: ReadonlySet<string>): SceneDefinition {
  const issues = schemaCheck('scene', raw);
  if (issues.length > 0) {
    throw new AssetError('SCENE_INVALID', 'scene definition failed schema validation', issueDetails(issues));
  }
  const scene = raw as SceneDefinition;
  const semantic: Issue[] = [];
  const ids = new Set<string>();
  for (const instance of scene.instances) {
    if (ids.has(instance.id)) semantic.push({ code: 'DUPLICATE_INSTANCE', path: `/instances/${instance.id}`, message: 'duplicate instance id' });
    ids.add(instance.id);
    if (!finiteTriple(instance.position)) {
      semantic.push({ code: 'BAD_POSITION', path: `/instances/${instance.id}/position`, message: 'position must be finite' });
    }
    if (!Number.isFinite(instance.rotationYDegrees)) {
      semantic.push({ code: 'BAD_ROTATION', path: `/instances/${instance.id}`, message: 'rotation must be finite' });
    }
    if (instance.scale !== undefined && (!finiteTriple(instance.scale) || instance.scale.some((value) => value <= 0))) {
      semantic.push({ code: 'BAD_SCALE', path: `/instances/${instance.id}/scale`, message: 'scale must be finite and positive' });
    }
    if (instance.assetId !== undefined && !knownAssetIds.has(instance.assetId)) {
      semantic.push({
        code: 'MISSING_ASSET',
        path: `/instances/${instance.id}/assetId`,
        message: `${instance.assetId} is not in the asset manifest`,
      });
    }
  }
  if (semantic.length > 0) {
    throw new AssetError('SCENE_SEMANTIC', 'scene definition failed semantic validation', issueDetails(semantic));
  }
  return scene;
}

export function generateCredits(manifest: AssetsManifest, registry: LicenseRegistry): string {
  const lines: string[] = [
    '# Third-party asset credits',
    '',
    'Generated by `npm run assets:report` from promoted entries in `art/manifests/assets.json`.',
    'Do not edit by hand. Aesthetic review is separate from the license gate.',
    '',
  ];
  const entries = manifest.assets
    .filter((entry) => isPromoted(entry.status))
    .sort((left, right) => left.id.localeCompare(right.id));
  if (entries.length === 0) lines.push('_No third-party assets are currently promoted._');
  for (const entry of entries) {
    const license = registry.licenses[entry.source.licenseId];
    lines.push(`## ${entry.id}`, '');
    lines.push(`- Author: ${entry.source.author}`);
    lines.push(`- Source: ${entry.source.pageUrl}`);
    lines.push(`- License: ${license?.name ?? entry.source.licenseId} (${license?.spdx ?? 'unverified'})`);
    lines.push(`- License URL: ${entry.source.licenseUrl}`);
    lines.push(`- Modifications: ${entry.processing.changes.length > 0 ? entry.processing.changes.join(', ') : 'none'}`);
    lines.push(`- Required attribution: ${entry.source.attribution.length > 0 ? entry.source.attribution : 'not required'}`);
    lines.push('');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}
