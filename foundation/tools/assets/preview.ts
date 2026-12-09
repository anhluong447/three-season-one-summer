/* ============================================================================
 * preview.ts — Playwright capture of the isolated Three.js preview page.
 *
 * Every success claim comes from the page's own ready state plus a real PNG
 * whose pixel statistics are measured. WebGL failure is reported as blocked;
 * no image is fabricated and no screenshot is claimed without a file.
 * ========================================================================== */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import sharp from 'sharp';
import type { OverlayOptions } from 'sharp';
import {
  DIST_DIR,
  FOUNDATION_DIR,
  PREVIEW_PUBLIC_DIR,
  QUARANTINE_DIR,
  REPORT_DIR,
  REPO_ROOT,
  ensureDir,
  relativeToRepo,
  writeJsonAtomic,
} from './core.ts';
import { writeGlb } from './gltf.ts';
import type { AssetEntry, AssetsManifest, SceneDefinition } from './model.ts';
import { readEntryDocument } from './pipeline.ts';
import { startStaticServer } from './server.ts';

type PreviewView = 'study-wide' | 'study-three-quarter' | 'study-front' | 'detail';
type PreviewLighting = 'neutral-studio' | 'summer-afternoon';

interface PreviewAssetEntry {
  id: string;
  category: string;
  runtimePath: string;
  castShadow: boolean;
  receiveShadow: boolean;
  requiredExtensions: string[];
  bounds: AssetEntry['metrics']['bounds'];
  materialProfile: string;
}

export interface PreviewManifestFile {
  generatedAt: string;
  assets: PreviewAssetEntry[];
  scenes: SceneDefinition[];
}

export interface PreviewSelection {
  assets: AssetEntry[];
  scenes: SceneDefinition[];
  views: PreviewView[];
  variants: ('optimized' | 'source')[];
  lighting: PreviewLighting[];
  width: number;
  height: number;
  build: boolean;
  contactSheet: boolean;
  timeoutMs: number;
}

export interface CaptureRecord {
  id: string;
  kind: 'asset' | 'scene';
  variant: string;
  view: PreviewView;
  lighting: PreviewLighting;
  file: string;
  width: number;
  height: number;
  bytes: number;
  stdev: number;
  mean: number;
  blank: boolean;
  backend: string;
  metadata: Record<string, unknown> | null;
  consoleErrors: string[];
  pageErrors: string[];
  requestFailures: string[];
}

export interface StabilityCheck {
  assetId: string;
  view: PreviewView;
  first: string;
  second: string;
  meanAbsDiff: number;
  maxAbsDiff: number;
  identical: boolean;
}

export interface PreviewRunResult {
  status: 'CAPTURED' | 'BLOCKED';
  blockedReason: string | null;
  captures: CaptureRecord[];
  contactSheets: string[];
  browserVersion: string | null;
  stability?: StabilityCheck;
}

function previewableAssets(manifest: AssetsManifest): PreviewAssetEntry[] {
  const statuses = new Set(['processed', 'previewed', 'approved-for-prototype', 'approved-for-production']);
  return manifest.assets
    .filter((entry) => statuses.has(entry.status) && entry.runtime.path !== null)
    .map((entry) => ({
      id: entry.id,
      category: entry.category,
      runtimePath: entry.runtime.path as string,
      castShadow: entry.runtime.castShadow,
      receiveShadow: entry.runtime.receiveShadow,
      requiredExtensions: entry.runtime.requiredExtensions,
      bounds: entry.metrics.bounds,
      materialProfile: entry.style.materialProfile,
    }))
    .sort((left, right) => left.id.localeCompare(right.id));
}

export function writePreviewManifest(manifest: AssetsManifest, scenes: SceneDefinition[]): string {
  ensureDir(PREVIEW_PUBLIC_DIR);
  const file = path.join(PREVIEW_PUBLIC_DIR, 'manifest.json');
  const payload: PreviewManifestFile = {
    generatedAt: new Date().toISOString(),
    assets: previewableAssets(manifest),
    scenes,
  };
  writeJsonAtomic(file, payload);
  return file;
}

async function writeSourceVariant(entry: AssetEntry): Promise<string> {
  const doc = await readEntryDocument(entry);
  const bytes = await writeGlb(doc);
  const target = path.join(QUARANTINE_DIR, 'preview-source', `${entry.id}.glb`);
  ensureDir(path.dirname(target));
  fs.writeFileSync(target, bytes);
  return target;
}

export function ensureDist(manifestFile: string, build: boolean): void {
  const previewHtml = path.join(DIST_DIR, 'assets', 'preview.html');
  const manifestMtime = fs.existsSync(manifestFile) ? fs.statSync(manifestFile).mtimeMs : 0;
  const needsBuild =
    build || !fs.existsSync(previewHtml) || (fs.existsSync(previewHtml) && fs.statSync(previewHtml).mtimeMs < manifestMtime);
  if (!needsBuild) return;
  const result = spawnSync('npm', ['run', 'build'], { cwd: FOUNDATION_DIR, stdio: 'inherit', shell: true });
  if (result.status !== 0) throw new Error('vite build failed for the preview harness');
}

function imageUrl(origin: string, mode: 'asset' | 'scene', id: string, variant: string, view: PreviewView, lighting: PreviewLighting): string {
  const params = new URLSearchParams({ view, preset: lighting });
  if (mode === 'scene') params.set('scene', id);
  else {
    params.set('asset', id);
    params.set('variant', variant);
  }
  return `${origin}/assets/preview.html?${params.toString()}`;
}

async function pixelDifference(first: string, second: string): Promise<Omit<StabilityCheck, 'assetId' | 'view' | 'first' | 'second'>> {
  const [left, right] = await Promise.all([sharp(first).raw().toBuffer(), sharp(second).raw().toBuffer()]);
  if (left.length !== right.length) return { meanAbsDiff: 255, maxAbsDiff: 255, identical: false };
  let total = 0;
  let max = 0;
  for (let index = 0; index < left.length; index += 1) {
    const delta = Math.abs((left[index] ?? 0) - (right[index] ?? 0));
    total += delta;
    if (delta > max) max = delta;
  }
  return { meanAbsDiff: total / Math.max(1, left.length), maxAbsDiff: max, identical: max === 0 };
}

async function measureImage(file: string): Promise<{ width: number; height: number; bytes: number; stdev: number; mean: number; blank: boolean }> {
  const [metadata, stats] = await Promise.all([sharp(file).metadata(), sharp(file).stats()]);
  const stdevs = stats.channels.map((channel) => channel.stdev);
  const means = stats.channels.map((channel) => channel.mean);
  const stdev = Math.min(...stdevs);
  const mean = means.reduce((total, value) => total + value, 0) / Math.max(1, means.length);
  return {
    width: metadata.width ?? 0,
    height: metadata.height ?? 0,
    bytes: fs.statSync(file).size,
    stdev,
    mean,
    blank: stdev < 2,
  };
}

export async function captureOne(
  page: Page,
  options: {
    origin: string;
    id: string;
    kind: 'asset' | 'scene';
    variant: string;
    view: PreviewView;
    lighting: PreviewLighting;
    file: string;
    timeoutMs: number;
    width: number;
    height: number;
  },
): Promise<CaptureRecord> {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const requestFailures: string[] = [];
  const onConsole = (message: { type: () => string; text: () => string }): void => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  };
  const onPageError = (error: Error): void => {
    pageErrors.push(error.message);
  };
  const onRequestFailed = (request: { url: () => string; failure: () => { errorText: string } | null }): void => {
    const failure = request.failure();
    requestFailures.push(`${request.url()} ${failure?.errorText ?? 'failed'}`);
  };
  page.on('console', onConsole);
  page.on('pageerror', onPageError);
  page.on('requestfailed', onRequestFailed);
  try {
    await page.setViewportSize({ width: options.width, height: options.height });
    await page.goto(imageUrl(options.origin, options.kind, options.id, options.variant, options.view, options.lighting), {
      waitUntil: 'load',
      timeout: options.timeoutMs,
    });
    await page.waitForFunction(
      () => {
        const scope = globalThis as unknown as {
          __ASSET_PREVIEW_STATUS__?: { status: string };
        };
        const snapshot = scope.__ASSET_PREVIEW_STATUS__;
        return snapshot !== undefined && (snapshot.status === 'ready' || snapshot.status === 'error');
      },
      undefined,
      { timeout: options.timeoutMs, polling: 100 },
    );
    const status = await page.evaluate(() => {
      const scope = globalThis as unknown as {
        __ASSET_PREVIEW_STATUS__?: { status: string; error?: string; metadata?: Record<string, unknown> };
      };
      return scope.__ASSET_PREVIEW_STATUS__;
    });
    if (status === undefined) throw new Error('preview page did not expose a status');
    if (status.status !== 'ready') throw new Error(status.error ?? 'preview reported error');
    ensureDir(path.dirname(options.file));
    await page.screenshot({ path: options.file, type: 'png', animations: 'disabled' });
    const measured = await measureImage(options.file);
    return {
      id: options.id,
      kind: options.kind,
      variant: options.variant,
      view: options.view,
      lighting: options.lighting,
      file: relativeToRepo(options.file),
      width: measured.width,
      height: measured.height,
      bytes: measured.bytes,
      stdev: measured.stdev,
      mean: measured.mean,
      blank: measured.blank,
      backend:
        (await page.evaluate(() => {
          const scope = globalThis as unknown as { __ASSET_PREVIEW_RENDERER__?: string };
          return scope.__ASSET_PREVIEW_RENDERER__;
        })) ?? 'unknown',
      metadata: status.metadata ?? null,
      consoleErrors,
      pageErrors,
      requestFailures,
    };
  } finally {
    page.off('console', onConsole);
    page.off('pageerror', onPageError);
    page.off('requestfailed', onRequestFailed);
  }
}

export async function renderContactSheet(files: { file: string; label: string }[], output: string, columns = 4): Promise<void> {
  ensureDir(path.dirname(output));
  const tileWidth = 360;
  const tileHeight = 270;
  const labelHeight = 24;
  const rows = Math.ceil(files.length / columns);
  const width = columns * tileWidth;
  const height = rows * (tileHeight + labelHeight);
  const tiles: OverlayOptions[] = [];
  for (let index = 0; index < files.length; index += 1) {
    const item = files[index];
    if (item === undefined) continue;
    const left = (index % columns) * tileWidth;
    const top = Math.floor(index / columns) * (tileHeight + labelHeight);
    const image = await sharp(item.file)
      .resize({ width: tileWidth, height: tileHeight, fit: 'contain', background: '#2b2b2b' })
      .toBuffer();
    tiles.push({ input: image, left, top });
    const safeLabel = item.label.replace(/[<>&]/g, '');
    const label = Buffer.from(
      `<svg width="${tileWidth}" height="${labelHeight}" xmlns="http://www.w3.org/2000/svg">` +
        `<rect width="100%" height="100%" fill="#1f1f1f"/>` +
        `<text x="8" y="16" font-family="monospace" font-size="12" fill="#e8e2d4">${safeLabel}</text></svg>`,
    );
    tiles.push({ input: label, left, top: top + tileHeight });
  }
  await sharp({ create: { width, height, channels: 3, background: '#1f1f1f' } })
    .composite(tiles)
    .png()
    .toFile(output);
}

export async function runPreview(manifest: AssetsManifest, selection: PreviewSelection): Promise<PreviewRunResult> {
  const manifestFile = writePreviewManifest(manifest, selection.scenes);
  ensureDist(manifestFile, selection.build);
  const captureRoot = path.join(REPORT_DIR, 'previews');
  ensureDir(captureRoot);
  const server = await startStaticServer({
    root: DIST_DIR,
    mounts: [{ prefix: '/preview-source/', root: path.join(QUARANTINE_DIR, 'preview-source') }],
  });
  let browser: Browser | null = null;
  const captures: CaptureRecord[] = [];
  const contactSheets: string[] = [];
  const assetSheets = new Map<string, { file: string; label: string }[]>();
  try {
    browser = await chromium.launch({
      channel: 'msedge',
      headless: true,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox'],
    });
    const page = await browser.newPage();
    for (const entry of selection.assets) {
      for (const variant of selection.variants) {
        if (variant === 'source') await writeSourceVariant(entry);
        for (const view of selection.views) {
          const output = path.join(captureRoot, entry.id, `${variant}-${view}.png`);
          const record = await captureOne(page, {
            origin: server.origin,
            id: entry.id,
            kind: 'asset',
            variant,
            view,
            lighting: selection.lighting[0] ?? 'neutral-studio',
            file: output,
            timeoutMs: selection.timeoutMs,
            width: selection.width,
            height: selection.height,
          });
          captures.push(record);
          const list = assetSheets.get(entry.category) ?? [];
          list.push({ file: output, label: `${entry.id} ${variant} ${view}` });
          assetSheets.set(entry.category, list);
          entry.preview.files = Array.from(new Set([...entry.preview.files, relativeToRepo(output)]));
        }
      }
      entry.preview.status = 'captured';
      entry.status = 'previewed';
      const metaFile = path.join(captureRoot, entry.id, 'metadata.json');
      writeJsonAtomic(metaFile, {
        id: entry.id,
        captures: captures.filter((record) => record.id === entry.id),
      });
    }
    for (const scene of selection.scenes) {
      const sceneCaptures = scene.captures ?? [
        { id: 'wide-neutral', view: 'study-wide' as const, lightingPreset: 'neutral-studio' as const },
        { id: 'three-quarter-neutral', view: 'study-three-quarter' as const, lightingPreset: 'neutral-studio' as const },
        { id: 'three-quarter-afternoon', view: 'study-three-quarter' as const, lightingPreset: 'summer-afternoon' as const },
      ];
      const files: { file: string; label: string }[] = [];
      for (const capture of sceneCaptures) {
        const output = path.join(REPORT_DIR, 'coherence-scenes', scene.id, `${capture.id}.png`);
        const record = await captureOne(page, {
          origin: server.origin,
          id: scene.id,
          kind: 'scene',
          variant: 'optimized',
          view: capture.view,
          lighting: capture.lightingPreset,
          file: output,
          timeoutMs: selection.timeoutMs,
          width: selection.width,
          height: selection.height,
        });
        captures.push(record);
        files.push({ file: output, label: `${scene.id} ${capture.id}` });
      }
      if (selection.contactSheet) {
        const sheet = path.join(REPORT_DIR, 'contact-sheets', `${scene.id}.png`);
        await renderContactSheet(files, sheet);
        contactSheets.push(relativeToRepo(sheet));
      }
    }
    let stability: StabilityCheck | undefined;
    const firstCapture = captures.find((record) => record.kind === 'asset' && record.variant === 'optimized');
    if (firstCapture !== undefined) {
      const second = path.join(captureRoot, firstCapture.id, 'stability-repeat.png');
      try {
        await captureOne(page, {
          origin: server.origin,
          id: firstCapture.id,
          kind: 'asset',
          variant: firstCapture.variant,
          view: firstCapture.view,
          lighting: firstCapture.lighting,
          file: second,
          timeoutMs: selection.timeoutMs,
          width: selection.width,
          height: selection.height,
        });
        const firstFile = path.join(REPO_ROOT, firstCapture.file);
        const diff = await pixelDifference(firstFile, second);
        stability = {
          assetId: firstCapture.id,
          view: firstCapture.view,
          first: firstCapture.file,
          second: relativeToRepo(second),
          ...diff,
        };
        process.stdout.write(
          `preview stability: ${firstCapture.id} mean=${stability.meanAbsDiff.toFixed(3)} max=${stability.maxAbsDiff} identical=${stability.identical}
`,
        );
      } catch (error) {
        process.stdout.write(`preview stability check failed: ${(error as Error).message}
`);
      }
    }
    if (selection.contactSheet) {
      for (const [category, files] of assetSheets) {
        const sheet = path.join(REPORT_DIR, 'contact-sheets', `${category}.png`);
        await renderContactSheet(files, sheet);
        contactSheets.push(relativeToRepo(sheet));
      }
    }
    const result: PreviewRunResult = {
      status: captures.some((record) => record.blank) ? 'BLOCKED' : 'CAPTURED',
      blockedReason: captures.some((record) => record.blank) ? 'at least one capture is blank' : null,
      captures,
      contactSheets,
      browserVersion: browser.version(),
      ...(stability === undefined ? {} : { stability }),
    };
    writeJsonAtomic(path.join(REPORT_DIR, 'preview-run.json'), result);
    return result;
  } catch (error) {
    const result: PreviewRunResult = {
      status: 'BLOCKED',
      blockedReason: (error as Error).message,
      captures,
      contactSheets,
      browserVersion: browser?.version() ?? null,
    };
    writeJsonAtomic(path.join(REPORT_DIR, 'preview-run.json'), result);
    return result;
  } finally {
    if (browser !== null) await browser.close();
    await server.close();
  }
}
