/* ============================================================================
 * core.ts — shared paths, hashing, safe path joins and atomic file writes for
 * the R03 asset pipeline. No network, no process spawning: those live in
 * fetch.ts and preview.ts so that the rest stays unit-testable.
 * ========================================================================== */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
export const FOUNDATION_DIR = path.join(REPO_ROOT, 'foundation');
export const ART_DIR = path.join(REPO_ROOT, 'art');
export const MANIFEST_DIR = path.join(ART_DIR, 'manifests');
export const SCHEMA_DIR = path.join(MANIFEST_DIR, 'schema');
export const SOURCE_DIR = path.join(ART_DIR, 'source');
export const QUARANTINE_DIR = path.join(ART_DIR, 'quarantine');
export const SCENE_DIR = path.join(ART_DIR, 'scene-definitions');
export const PUBLIC_ROOT = path.join(FOUNDATION_DIR, 'web', 'public');
export const PUBLIC_MODEL_DIR = path.join(PUBLIC_ROOT, 'assets', 'models');
export const DIST_DIR = path.join(FOUNDATION_DIR, 'dist');
export const REPORT_DIR = path.join(REPO_ROOT, 'reports', 'phase-a', 'r03');
export const PREVIEW_PUBLIC_DIR = path.join(PUBLIC_ROOT, 'asset-preview');

export const ASSETS_FILE = path.join(MANIFEST_DIR, 'assets.json');
export const LICENSES_FILE = path.join(MANIFEST_DIR, 'licenses.json');
export const CANDIDATES_FILE = path.join(MANIFEST_DIR, 'candidates.json');
export const PROCESSING_LOG = path.join(REPORT_DIR, 'processing-log.jsonl');

/** Hard ceiling for everything fetched from the network in this milestone. */
export const DOWNLOAD_BUDGET_BYTES = 300 * 1024 * 1024;
/** Per-file ceiling; any single Poly Haven bundle member above this is refused. */
export const MAX_FILE_BYTES = 64 * 1024 * 1024;

export class AssetError extends Error {
  readonly code: string;
  readonly details: string[];

  constructor(code: string, message: string, details: string[] = []) {
    super(message);
    this.name = 'AssetError';
    this.code = code;
    this.details = details;
  }
}

export function ensureDir(directory: string): void {
  fs.mkdirSync(directory, { recursive: true });
}

export function sha256(bytes: Uint8Array): string {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

/** Integrity checksum published by Poly Haven; not used as a security primitive. */
export function md5(bytes: Uint8Array): string {
  return crypto.createHash('md5').update(bytes).digest('hex');
}

export function sha256File(file: string): string {
  return sha256(fs.readFileSync(file));
}

export function stableJson(value: unknown): string {
  const sort = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(sort);
    if (input !== null && typeof input === 'object') {
      const record = input as Record<string, unknown>;
      const output: Record<string, unknown> = {};
      for (const key of Object.keys(record).sort()) output[key] = sort(record[key]);
      return output;
    }
    return input;
  };
  return JSON.stringify(sort(value), null, 2);
}

export function readJson(file: string): unknown {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    throw new AssetError('MANIFEST_MISSING', `cannot read ${path.relative(REPO_ROOT, file)}`);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new AssetError(
      'MANIFEST_INVALID_JSON',
      `${path.relative(REPO_ROOT, file)} is not valid JSON: ${(error as Error).message}`,
    );
  }
}

export function writeTextAtomic(file: string, text: string): void {
  ensureDir(path.dirname(file));
  const temporary = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(temporary, text, 'utf8');
  fs.renameSync(temporary, file);
}

export function writeJsonAtomic(file: string, value: unknown): void {
  writeTextAtomic(file, `${stableJson(value)}\n`);
}

export function writeBytesAtomic(file: string, bytes: Uint8Array): void {
  ensureDir(path.dirname(file));
  const temporary = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(temporary, bytes);
  fs.renameSync(temporary, file);
}

/**
 * Resolve an untrusted relative path inside `root`. Rejects absolute paths,
 * drive letters, parent traversal, NUL bytes and the root itself. Used for
 * downloads, manifest runtime paths and scene asset lookups.
 */
export function safeJoin(root: string, relative: string): string {
  if (relative.length === 0) throw new AssetError('PATH_UNSAFE', 'empty relative path');
  if (relative.includes('\0')) throw new AssetError('PATH_UNSAFE', 'NUL byte in path');
  const uniform = relative.replace(/\\/g, '/');
  if (uniform.startsWith('/')) throw new AssetError('PATH_UNSAFE', `absolute path refused: ${relative}`);
  if (/^[A-Za-z]:/.test(uniform)) throw new AssetError('PATH_UNSAFE', `drive path refused: ${relative}`);
  const base = path.resolve(root);
  const resolved = path.resolve(base, uniform);
  const rel = path.relative(base, resolved);
  if (rel.length === 0) throw new AssetError('PATH_UNSAFE', `path resolves to the root: ${relative}`);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new AssetError('PATH_UNSAFE', `path escapes root: ${relative}`);
  }
  return resolved;
}

export function bundleHash(files: { path: string; sha256: string }[]): string {
  const lines = files
    .map((file) => `${file.path.replace(/\\/g, '/')}:${file.sha256}`)
    .sort()
    .join('\n');
  return sha256(Buffer.from(`${lines}\n`, 'utf8'));
}

export function walkFiles(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  const found: string[] = [];
  const stack: string[] = [directory];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) found.push(full);
    }
  }
  return found.sort();
}

export function directoryBytes(directory: string): number {
  return walkFiles(directory).reduce((total, file) => total + fs.statSync(file).size, 0);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KiB', 'MiB', 'GiB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit] ?? 'B'}`;
}

export function relativeToRepo(file: string): string {
  return path.relative(REPO_ROOT, file).replace(/\\/g, '/');
}

export function nowIso(): string {
  return new Date().toISOString();
}
