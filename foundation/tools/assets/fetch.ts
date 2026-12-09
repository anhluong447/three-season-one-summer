/* ============================================================================
 * fetch.ts — bounded, allowlisted HTTPS acquisition with checksum and magic
 * byte verification. The network lives behind an injected HttpPort so tests can
 * prove retry bounds, hash mismatches and archive/path rejection offline.
 * ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import {
  AssetError,
  MAX_FILE_BYTES,
  SOURCE_DIR,
  bundleHash,
  md5,
  nowIso,
  safeJoin,
  sha256,
  walkFiles,
  writeBytesAtomic,
} from './core.ts';
import type { AssetEntry, CandidateEntry, SourceFileRecord } from './model.ts';

export interface HttpResponse {
  status: number;
  contentType: string;
  bytes: Uint8Array;
}

export interface HttpPort {
  get(url: string): Promise<HttpResponse>;
}

export const ALLOWED_HOSTS = new Set(['api.polyhaven.com', 'dl.polyhaven.org', 'raw.githubusercontent.com']);

const sleep = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });

export const nodeHttp: HttpPort = {
  async get(url: string): Promise<HttpResponse> {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') throw new AssetError('URL_PROTOCOL', `HTTPS required: ${url}`);
    if (!ALLOWED_HOSTS.has(parsed.hostname)) throw new AssetError('URL_HOST', `host not allowlisted: ${parsed.hostname}`);
    const response = await fetch(parsed, { redirect: 'error', signal: AbortSignal.timeout(60_000) });
    const bytes = new Uint8Array(await response.arrayBuffer());
    return { status: response.status, contentType: response.headers.get('content-type') ?? '', bytes };
  },
};

export interface DownloadPlanFile {
  path: string;
  url: string;
  expectedBytes: number | null;
  expectedMd5: string | null;
}

export interface DownloadPlan {
  provider: string;
  pageUrl: string;
  downloadUrl: string;
  author: string;
  licenseId: string;
  licenseUrl: string;
  attribution: string;
  files: DownloadPlanFile[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function textOf(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === 'string' ? value : null;
}

function numberOf(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseJsonBody(body: Uint8Array, label: string): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(body)) as unknown;
  } catch {
    throw new AssetError('HTTP_BODY', `${label} did not return JSON`);
  }
}

function ensureOk(response: HttpResponse, url: string): void {
  if (response.status < 200 || response.status >= 300) {
    throw new AssetError('HTTP_STATUS', `${url} returned HTTP ${response.status}`);
  }
}

/** Resolve a candidate into an explicit file list. No bytes are written here. */
export async function planAcquisition(candidate: CandidateEntry, http: HttpPort): Promise<DownloadPlan> {
  const acquire = candidate.acquire;
  if (acquire === undefined) throw new AssetError('NO_ACQUIRE_SPEC', `${candidate.id} has no acquire block`);
  if (acquire.provider === 'polyhaven') {
    return planPolyhaven(candidate, acquire.slug, acquire.variant, http);
  }
  if (acquire.provider === 'github-raw') {
    if (acquire.downloadUrl === undefined || acquire.licenseId === undefined || acquire.licenseUrl === undefined) {
      throw new AssetError('NO_ACQUIRE_SPEC', `${candidate.id} needs downloadUrl, licenseId and licenseUrl`);
    }
    return {
      provider: acquire.provider,
      pageUrl: acquire.pageUrl ?? candidate.sourcePage,
      downloadUrl: acquire.downloadUrl,
      author: acquire.author ?? 'unknown',
      licenseId: acquire.licenseId,
      licenseUrl: acquire.licenseUrl,
      attribution: acquire.attribution ?? `${acquire.author ?? 'unknown'} (${acquire.licenseId})`,
      files: [
        {
          path: path.posix.basename(new URL(acquire.downloadUrl).pathname),
          url: acquire.downloadUrl,
          expectedBytes: null,
          expectedMd5: null,
        },
      ],
    };
  }
  throw new AssetError('NO_ACQUIRE_SPEC', `unknown provider for ${candidate.id}`);
}

async function planPolyhaven(
  candidate: CandidateEntry,
  slug: string,
  variant: string,
  http: HttpPort,
): Promise<DownloadPlan> {
  const filesUrl = `https://api.polyhaven.com/files/${encodeURIComponent(slug)}`;
  const infoUrl = `https://api.polyhaven.com/info/${encodeURIComponent(slug)}`;
  const filesResponse = await http.get(filesUrl);
  ensureOk(filesResponse, filesUrl);
  const infoResponse = await http.get(infoUrl);
  ensureOk(infoResponse, infoUrl);
  const files = parseJsonBody(filesResponse.bytes, filesUrl);
  const info = parseJsonBody(infoResponse.bytes, infoUrl);
  if (!isRecord(files) || !isRecord(info)) throw new AssetError('PH_BODY', `${slug} metadata is not an object`);
  const variants = files['gltf'];
  if (!isRecord(variants)) throw new AssetError('PH_FORMAT', `${slug} has no glTF bundle`);
  const selected = variants[variant];
  if (!isRecord(selected) || !isRecord(selected['gltf'])) throw new AssetError('PH_VARIANT', `${slug} has no ${variant} glTF`);
  const primary = selected['gltf'];
  const includes = primary['include'];
  const primaryUrl = textOf(primary, 'url');
  if (primaryUrl === null) throw new AssetError('PH_BODY', `${slug} primary glTF has no URL`);
  const planFiles: DownloadPlanFile[] = [
    {
      path: path.posix.basename(new URL(primaryUrl).pathname),
      url: primaryUrl,
      expectedBytes: numberOf(primary, 'size'),
      expectedMd5: textOf(primary, 'md5'),
    },
  ];
  if (includes !== undefined) {
    if (!isRecord(includes)) throw new AssetError('PH_BODY', `${slug} include block is not an object`);
    for (const [relative, record] of Object.entries(includes)) {
      if (!isRecord(record)) throw new AssetError('PH_BODY', `${slug} include ${relative} is not an object`);
      const url = textOf(record, 'url');
      if (url === null) throw new AssetError('PH_BODY', `${slug} include ${relative} has no URL`);
      planFiles.push({ path: relative, url, expectedBytes: numberOf(record, 'size'), expectedMd5: textOf(record, 'md5') });
    }
  }
  const authors = info['authors'];
  const author =
    isRecord(authors) && Object.keys(authors).length > 0
      ? Object.keys(authors).sort().join(', ')
      : candidate.acquire?.author ?? 'unknown';
  const title = textOf(info, 'name') ?? candidate.title;
  return {
    provider: 'polyhaven',
    pageUrl: candidate.acquire?.pageUrl ?? `https://polyhaven.com/a/${slug}`,
    downloadUrl: primaryUrl,
    author,
    licenseId: candidate.acquire?.licenseId ?? 'CC0-1.0',
    licenseUrl: 'https://polyhaven.com/license',
    attribution: `${title} by ${author}, Poly Haven (CC0 1.0)`,
    files: planFiles,
  };
}

function assertMagic(filePath: string, bytes: Uint8Array): void {
  const extension = path.posix.extname(filePath).toLowerCase();
  const startsWith = (signature: number[]): boolean => signature.every((value, index) => bytes[index] === value);
  if (extension === '.glb' && !startsWith([0x67, 0x6c, 0x54, 0x46])) {
    throw new AssetError('MAGIC_MISMATCH', `${filePath} is not a GLB`);
  }
  if ((extension === '.jpg' || extension === '.jpeg') && !startsWith([0xff, 0xd8, 0xff])) {
    throw new AssetError('MAGIC_MISMATCH', `${filePath} is not a JPEG`);
  }
  if (extension === '.png' && !startsWith([0x89, 0x50, 0x4e, 0x47])) {
    throw new AssetError('MAGIC_MISMATCH', `${filePath} is not a PNG`);
  }
  if ((extension === '.gltf' || extension === '.json') && !new TextDecoder().decode(bytes.subarray(0, 32)).trimStart().startsWith('{')) {
    throw new AssetError('MAGIC_MISMATCH', `${filePath} is not JSON`);
  }
  if (extension === '.webp') {
    const header = new TextDecoder().decode(bytes.subarray(0, 12));
    if (!header.startsWith('RIFF') || !header.endsWith('WEBP')) throw new AssetError('MAGIC_MISMATCH', `${filePath} is not WebP`);
  }
}

export interface DownloadOptions {
  http: HttpPort;
  sourceRoot: string;
  budgetRemainingBytes: number;
  maxFileBytes?: number;
  retries?: number;
  /** Test seam: skip the inter-retry delay. */
  retryDelayMs?: number;
}

export async function downloadPlan(plan: DownloadPlan, options: DownloadOptions): Promise<SourceFileRecord[]> {
  const maxFileBytes = options.maxFileBytes ?? MAX_FILE_BYTES;
  const retries = options.retries ?? 3;
  const retryDelayMs = options.retryDelayMs ?? 300;
  const planned = plan.files.reduce((total, file) => total + (file.expectedBytes ?? 0), 0);
  if (planned > options.budgetRemainingBytes) {
    throw new AssetError('BUDGET_EXCEEDED', `plan needs ${planned} bytes, only ${options.budgetRemainingBytes} remain`);
  }
  const seen = new Set<string>();
  const records: SourceFileRecord[] = [];
  let downloadedBytes = 0;
  for (const file of plan.files) {
    const target = safeJoin(options.sourceRoot, file.path);
    if (seen.has(target)) throw new AssetError('DUPLICATE_FILE', `duplicate plan entry ${file.path}`);
    seen.add(target);
    let bytes: Uint8Array | null = null;
    let lastError: Error | null = null;
    for (let attempt = 1; attempt <= retries; attempt += 1) {
      let response: HttpResponse;
      try {
        response = await options.http.get(file.url);
      } catch (error) {
        lastError = error as Error;
        if (error instanceof AssetError && error.code !== 'HTTP_STATUS') throw error;
        if (attempt < retries) await sleep(retryDelayMs * attempt);
        continue;
      }
      if (response.status >= 500) {
        lastError = new AssetError('HTTP_STATUS', `${file.url} returned ${response.status}`);
        if (attempt < retries) await sleep(retryDelayMs * attempt);
        continue;
      }
      ensureOk(response, file.url);
      bytes = response.bytes;
      break;
    }
    if (bytes === null) throw lastError ?? new AssetError('DOWNLOAD_FAILED', file.url);
    if (bytes.byteLength > maxFileBytes) {
      throw new AssetError('FILE_TOO_LARGE', `${file.path} is ${bytes.byteLength} bytes (limit ${maxFileBytes})`);
    }
    if (file.expectedBytes !== null && bytes.byteLength !== file.expectedBytes) {
      throw new AssetError('SIZE_MISMATCH', `${file.path}: expected ${file.expectedBytes}, got ${bytes.byteLength}`);
    }
    if (file.expectedMd5 !== null && md5(bytes) !== file.expectedMd5) {
      throw new AssetError('CHECKSUM_MISMATCH', `${file.path}: published md5 does not match the bytes`);
    }
    downloadedBytes += bytes.byteLength;
    if (downloadedBytes > options.budgetRemainingBytes) {
      throw new AssetError('BUDGET_EXCEEDED', `bundle exceeds the remaining ${options.budgetRemainingBytes} bytes`);
    }
    assertMagic(file.path, bytes);
    writeBytesAtomic(target, bytes);
    records.push({ path: file.path, url: file.url, sha256: sha256(bytes), bytes: bytes.byteLength });
  }
  return records;
}

export interface AcquireDeps {
  http: HttpPort;
  budgetRemainingBytes: number;
  existingEntries: Map<string, AssetEntry>;
  toolchain: Record<string, string>;
  configHash: string;
  force?: boolean;
  retries?: number;
  retryDelayMs?: number;
}

export interface AcquireResult {
  entry: AssetEntry;
  downloaded: boolean;
  sourceFiles: SourceFileRecord[];
}

export function runtimePathFor(id: string, category: string): string {
  return `assets/models/${category}/${id.replace(/\./g, '-')}.glb`;
}

function countSourceFiles(directory: string): number {
  return walkFiles(directory).filter((file) => !file.endsWith('acquisition.json')).length;
}

export async function acquire(candidate: CandidateEntry, deps: AcquireDeps): Promise<AcquireResult> {
  if (candidate.status !== 'accepted') {
    throw new AssetError('CANDIDATE_NOT_ACCEPTED', `${candidate.id} is ${candidate.status}, not accepted`);
  }
  const sourceRoot = safeJoin(SOURCE_DIR, candidate.id);
  const existing = deps.existingEntries.get(candidate.id);
  if (existing !== undefined && !deps.force && countSourceFiles(sourceRoot) > 0 && existing.source.sourceFiles.length > 0) {
    return { entry: existing, downloaded: false, sourceFiles: existing.source.sourceFiles };
  }
  const plan = await planAcquisition(candidate, deps.http);
  if (deps.force && fs.existsSync(sourceRoot)) {
    fs.rmSync(sourceRoot, { recursive: true, force: true });
  }
  const sourceFiles = await downloadPlan(plan, {
    http: deps.http,
    sourceRoot,
    budgetRemainingBytes: deps.budgetRemainingBytes,
    ...(deps.retries === undefined ? {} : { retries: deps.retries }),
    ...(deps.retryDelayMs === undefined ? {} : { retryDelayMs: deps.retryDelayMs }),
  });
  const entry: AssetEntry = {
    id: candidate.id,
    category: candidate.category,
    status: 'downloaded-quarantine',
    source: {
      provider: plan.provider,
      pageUrl: plan.pageUrl,
      downloadUrl: plan.downloadUrl,
      author: plan.author,
      licenseId: plan.licenseId,
      licenseUrl: plan.licenseUrl,
      acquiredAt: nowIso(),
      sha256: bundleHash(sourceFiles),
      attribution: plan.attribution,
      browserDistribution: plan.licenseId === 'CC0-1.0' || plan.licenseId === 'CC-BY-4.0' ? 'allowed' : 'review-required',
      distributionRationale:
        plan.licenseId === 'CC0-1.0'
          ? 'CC0 1.0 permits embedding and redistribution without attribution.'
          : plan.licenseId === 'CC-BY-4.0'
            ? 'CC BY 4.0 permits embedding and redistribution with attribution and modification notice.'
            : 'License requires review before any browser distribution.',
      sourceFiles,
    },
    processing: {
      profile: candidate.category === 'architecture' ? 'architecture' : candidate.category === 'nature' ? 'nature' : candidate.category === 'coastal' ? 'coastal' : 'interior-prop',
      toolchain: deps.toolchain,
      configHash: deps.configHash,
      changes: [],
      normalize: { scale: 1, rotationYDegrees: 0, ground: true },
    },
    runtime: {
      path: runtimePathFor(candidate.id, candidate.category),
      sha256: null,
      bytes: null,
      units: 'meters',
      scale: [1, 1, 1],
      rotationDegrees: [0, 0, 0],
      pivot: 'ground-center',
      castShadow: true,
      receiveShadow: true,
      requiredExtensions: [],
    },
    metrics: {
      triangles: null,
      primitives: null,
      materials: null,
      textures: null,
      animations: null,
      bytes: null,
      bounds: null,
      gpuMemoryEstimateBytes: null,
    },
    collision: { type: 'box', reviewRequired: true },
    style: {
      collection: 'nostalgic-summer',
      materialProfile: candidate.category === 'architecture' ? 'architecture-plaster-wood' : `${candidate.category}-default`,
      reviewStatus: 'needs-human-review',
    },
    preview: { status: 'not-run', files: [] },
  };
  return { entry, downloaded: true, sourceFiles };
}
