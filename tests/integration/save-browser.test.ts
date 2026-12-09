/*
 * save-browser.test.ts — real-browser verification of SaveStore tombstone
 * deletion on the browser's own localStorage.
 *
 * The page runs the real SaveStore bundle built from src/ (no in-memory store,
 * no adapter standing in for storage). Each Playwright context uses a throwaway
 * profile, so no user profile and no production hook are involved. Reads always
 * come from the page's real localStorage; the quota/denied cases wrap that same
 * storage with a throwing setItem, as the production error path would see it.
 *
 * Run with: npm --prefix foundation run test:save:browser
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');
const FOUNDATION = path.join(REPO_ROOT, 'foundation');
const FIXTURES = path.join(REPO_ROOT, 'tests', 'legacy', 'fixtures');

const { startStaticServer } = require('./static-server.cjs') as {
  startStaticServer: (root: string) => Promise<{
    origin: string;
    requests: unknown[];
    close(): Promise<void>;
  }>;
};

const { chromium } = require(require.resolve('playwright-core', { paths: [FOUNDATION] })) as {
  chromium: {
    launch(options: { channel?: string; executablePath?: string; headless: boolean }): Promise<any>;
  };
};

interface HarnessGlobal {
  __saveBrowserHarness?: Record<string, (...values: unknown[]) => unknown>;
}

interface FixtureRecord {
  slot: number | 'auto';
  raw: string;
  rawSha256: string;
}

interface LoadSuccess {
  ok: true;
  state: Record<string, unknown>;
  meta: Record<string, unknown>;
  promoted: boolean;
  legacy: boolean;
}

type LoadResult = LoadSuccess | { ok: false; reason: string };

interface ListEntry {
  slot: number | 'auto';
  exists: boolean;
  meta?: Record<string, unknown>;
  corrupt?: boolean;
  legacy?: boolean;
}

type RemoveResult = { ok: true } | { ok: false; reason: string };
type WriteResult = { ok: true } | { ok: false; reason: string };

function readFixture(kind: 'v1' | 'v2', name: string): FixtureRecord {
  const file = path.join(FIXTURES, kind, `${name}.json`);
  const record = JSON.parse(fs.readFileSync(file, 'utf8')) as FixtureRecord;
  const digest = sha256(record.raw);
  if (digest !== record.rawSha256) {
    throw new Error(`fixture ${kind}/${name} rawSha256 mismatch: ${digest} !== ${record.rawSha256}`);
  }
  return record;
}

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

const V1 = readFixture('v1', 'v1_midgame_slot2');
const V2 = readFixture('v2', 'v2_midgame_slot2');
const V2_ENVELOPE = JSON.parse(V2.raw) as {
  state: Record<string, unknown>;
  meta: Record<string, unknown>;
};
const SLOT = 2;

let bundleDir: string;
let server: { origin: string; close(): Promise<void> };
let browser: any;
let context: any;
let page: any;
let nativeKey: string;
let legacyKey: string;
const PAGE_ERRORS: string[] = [];

async function api<T>(name: string, ...args: unknown[]): Promise<T> {
  return (await page.evaluate(
    ({ name, args }: { name: string; args: unknown[] }) =>
      (globalThis as HarnessGlobal).__saveBrowserHarness?.[name](...args),
    { name, args },
  )) as T;
}

async function open(): Promise<void> {
  await page.goto(server.origin + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => Boolean((globalThis as HarnessGlobal).__saveBrowserHarness), null, {
    timeout: 20_000,
  });
}

async function bundleHarness(outputDir: string): Promise<void> {
  const { build } = await import(
    pathToFileURL(require.resolve('vite', { paths: [FOUNDATION] })).href
  );
  await build({
    configFile: false,
    root: outputDir,
    logLevel: 'silent',
    build: {
      lib: {
        entry: path.join(HERE, 'support', 'save-browser-page.ts'),
        formats: ['es'],
        fileName: () => 'harness.js',
      },
      outDir: outputDir,
      emptyOutDir: false,
      minify: false,
      write: true,
    },
  });
  fs.writeFileSync(
    path.join(outputDir, 'index.html'),
    [
      '<!doctype html>',
      '<html lang="en">',
      '  <head><meta charset="utf-8"><title>save browser harness</title></head>',
      '  <body><script type="module" src="./harness.js"></script></body>',
      '</html>',
      '',
    ].join('\n'),
    'utf8',
  );
}

beforeAll(async () => {
  bundleDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-save-browser-'));
  await bundleHarness(bundleDir);
  server = await startStaticServer(bundleDir);
  browser = await chromium.launch(
    process.env.TS_BROWSER_EXE
      ? { executablePath: process.env.TS_BROWSER_EXE, headless: true }
      : { channel: 'msedge', headless: true },
  );
  // A fresh, isolated context: throwaway profile, separate from any real one.
  context = await browser.newContext();
  page = await context.newPage();
  page.on('pageerror', (error: Error) => PAGE_ERRORS.push(String(error)));
  await open();
  nativeKey = await api<string>('key', SLOT);
  legacyKey = await api<string>('legacyKey', SLOT);
  expect(nativeKey).toBe('threeSeasons.renaissance.save.2');
  expect(legacyKey).toBe('threeSeasons.save.2');
});

beforeEach(async () => {
  await open();
  await api('clear');
});

afterAll(async () => {
  await context?.close();
  await browser?.close();
  await server?.close();
  if (bundleDir !== undefined) {
    for (let attempt = 0; attempt < 25; attempt += 1) {
      try {
        fs.rmSync(bundleDir, { recursive: true, force: true });
        break;
      } catch (error) {
        if (!/EBUSY|EPERM|ENOTEMPTY/.test(String(error))) throw error;
        await new Promise((resolve) => setTimeout(resolve, 120));
      }
    }
  }
  expect(PAGE_ERRORS).toEqual([]);
});

function expectBytes(actual: string | null, expected: string, label: string): void {
  expect(actual, `${label}: bytes changed`).toBe(expected);
  expect(sha256(actual ?? ''), `${label}: sha256 changed`).toBe(sha256(expected));
}

describe('SaveStore tombstone on the browser localStorage', () => {
  it('hides a legacy-only slot on delete while preserving every legacy byte', async () => {
    await api('setRaw', legacyKey, V1.raw);
    expect(await api<string | null>('raw', nativeKey)).toBeNull();

    const loaded = await api<LoadResult>('load', SLOT);
    expect(loaded).toMatchObject({ ok: true, legacy: true, promoted: true });
    expect((loaded as LoadSuccess).state.version).toBe(2);
    expectBytes(await api<string | null>('exportPayload', SLOT), V1.raw, 'pre-delete export');
    expectBytes(await api<string | null>('exportLegacyPayload', SLOT), V1.raw, 'legacy before delete');

    expect(await api<RemoveResult>('remove', SLOT)).toEqual({ ok: true });
    expect(await api<string | null>('raw', nativeKey)).toBe('{"threeSeasonsDeleted":true}');
    expectBytes(await api<string | null>('raw', legacyKey), V1.raw, 'legacy after delete');
    expectBytes(
      await api<string | null>('exportLegacyPayload', SLOT),
      V1.raw,
      'legacy export after delete',
    );
    expect(await api<LoadResult>('load', SLOT)).toEqual({ ok: false, reason: 'empty' });
    expect(await api<string | null>('exportPayload', SLOT)).toBeNull();
    expect(await api<ListEntry[]>('list')).toContainEqual({ slot: SLOT, exists: false });
    expect(await api<boolean>('hasAny')).toBe(false);
  });

  it('prefers the native save over a legacy copy, then hides it with an idempotent tombstone', async () => {
    await api('setRaw', legacyKey, V1.raw);
    await api('setRaw', nativeKey, V2.raw);

    const loaded = await api<LoadResult>('load', SLOT);
    expect(loaded).toMatchObject({ ok: true, legacy: false, promoted: false });
    expectBytes(await api<string | null>('exportPayload', SLOT), V2.raw, 'native export');

    expect(await api<RemoveResult>('remove', SLOT)).toEqual({ ok: true });
    expect(await api<string | null>('raw', nativeKey)).toBe('{"threeSeasonsDeleted":true}');
    expectBytes(await api<string | null>('raw', legacyKey), V1.raw, 'legacy after first delete');
    expect(await api<LoadResult>('load', SLOT)).toEqual({ ok: false, reason: 'empty' });

    // Deleting repeatedly must stay a successful no-op for the hidden slot.
    expect(await api<RemoveResult>('remove', SLOT)).toEqual({ ok: true });
    expect(await api<string | null>('raw', nativeKey)).toBe('{"threeSeasonsDeleted":true}');
    expectBytes(await api<string | null>('raw', legacyKey), V1.raw, 'legacy after second delete');
    expect(await api<ListEntry[]>('list')).toContainEqual({ slot: SLOT, exists: false });
  });

  it('loads and deletes a native-only slot', async () => {
    await api('setRaw', nativeKey, V2.raw);

    expect(await api<LoadResult>('load', SLOT)).toMatchObject({
      ok: true,
      legacy: false,
      promoted: false,
    });
    expect(await api<RemoveResult>('remove', SLOT)).toEqual({ ok: true });
    expect(await api<string | null>('raw', nativeKey)).toBe('{"threeSeasonsDeleted":true}');
    expect(await api<string | null>('load', SLOT)).toEqual({ ok: false, reason: 'empty' });
    expect(await api<ListEntry[]>('list')).toContainEqual({ slot: SLOT, exists: false });
    expect(await api<string | null>('exportPayload', SLOT)).toBeNull();
  });

  it('reports a corrupt native payload as corrupt instead of falling back, then hides it', async () => {
    const corrupt = '{"meta":';
    await api('setRaw', legacyKey, V1.raw);
    await api('setRaw', nativeKey, corrupt);

    expect(await api<LoadResult>('load', SLOT)).toEqual({ ok: false, reason: 'invalid-json' });
    expect(await api<ListEntry[]>('list')).toContainEqual({
      slot: SLOT,
      exists: false,
      corrupt: true,
    });

    expect(await api<RemoveResult>('remove', SLOT)).toEqual({ ok: true });
    expect(await api<string | null>('raw', nativeKey)).toBe('{"threeSeasonsDeleted":true}');
    expectBytes(await api<string | null>('raw', legacyKey), V1.raw, 'legacy after corrupt delete');
    expect(await api<LoadResult>('load', SLOT)).toEqual({ ok: false, reason: 'empty' });
    expect(await api<ListEntry[]>('list')).toContainEqual({ slot: SLOT, exists: false });
  });

  it('keeps a deleted slot hidden across a real page reload and preserves legacy bytes', async () => {
    await api('setRaw', legacyKey, V1.raw);
    await api('setRaw', nativeKey, V2.raw);
    expect(await api<RemoveResult>('remove', SLOT)).toEqual({ ok: true });

    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => Boolean((globalThis as HarnessGlobal).__saveBrowserHarness), null, {
      timeout: 20_000,
    });

    expect(await api<string | null>('raw', nativeKey)).toBe('{"threeSeasonsDeleted":true}');
    expectBytes(await api<string | null>('raw', legacyKey), V1.raw, 'legacy after reload');
    expect(await api<LoadResult>('load', SLOT)).toEqual({ ok: false, reason: 'empty' });
    expect(await api<ListEntry[]>('list')).toContainEqual({ slot: SLOT, exists: false });
    expectBytes(
      await api<string | null>('exportLegacyPayload', SLOT),
      V1.raw,
      'legacy export after reload',
    );
  });

  it('recreates a deleted slot with a new native save and leaves legacy bytes alone', async () => {
    await api('setRaw', legacyKey, V1.raw);
    expect(await api<RemoveResult>('remove', SLOT)).toEqual({ ok: true });
    expect(await api<LoadResult>('load', SLOT)).toEqual({ ok: false, reason: 'empty' });

    const saved = await api<WriteResult>(
      'save',
      SLOT,
      JSON.stringify(V2_ENVELOPE.state),
      JSON.stringify(V2_ENVELOPE.meta),
    );
    expect(saved).toEqual({ ok: true });

    const loaded = await api<LoadResult>('load', SLOT);
    expect(loaded).toMatchObject({ ok: true, legacy: false });
    const recreated = loaded as LoadSuccess;
    expect(recreated.state).toEqual(V2_ENVELOPE.state);
    expect(recreated.meta).toMatchObject({
      name: V2_ENVELOPE.meta.name,
      slot: V2_ENVELOPE.meta.slot,
      day: V2_ENVELOPE.meta.day,
    });
    expect((await api<ListEntry[]>('list')).find((entry) => entry.slot === SLOT)).toMatchObject({
      exists: true,
      legacy: false,
    });
    expectBytes(await api<string | null>('raw', legacyKey), V1.raw, 'legacy after recreation');
    expect(await api<string | null>('raw', nativeKey)).not.toBe('{"threeSeasonsDeleted":true}');
  });

  it('survives quota and denied write failures without changing stored bytes', async () => {
    await api('setRaw', legacyKey, V1.raw);
    await api('setRaw', nativeKey, V2.raw);
    const baselineKeys = await api<string[]>('keys');
    expect(baselineKeys).toEqual([nativeKey, legacyKey].sort());

    expect(await api<RemoveResult>('remove', SLOT, 'quota')).toEqual({
      ok: false,
      reason: 'quota',
    });
    expectBytes(await api<string | null>('raw', nativeKey), V2.raw, 'native after quota delete');
    expectBytes(await api<string | null>('raw', legacyKey), V1.raw, 'legacy after quota delete');
    expect(await api<LoadResult>('load', SLOT)).toMatchObject({ ok: true, legacy: false });

    expect(await api<RemoveResult>('remove', SLOT, 'denied')).toEqual({
      ok: false,
      reason: 'storage-denied',
    });
    expectBytes(await api<string | null>('raw', nativeKey), V2.raw, 'native after denied delete');
    expectBytes(await api<string | null>('raw', legacyKey), V1.raw, 'legacy after denied delete');
    expect(await api<string[]>('keys')).toEqual(baselineKeys);

    const deniedSave = await api<WriteResult>(
      'save',
      SLOT,
      JSON.stringify(V2_ENVELOPE.state),
      JSON.stringify(V2_ENVELOPE.meta),
      'denied',
    );
    expect(deniedSave).toEqual({ ok: false, reason: 'storage-denied' });
    expectBytes(await api<string | null>('raw', nativeKey), V2.raw, 'native after denied save');

    const quotaSave = await api<WriteResult>(
      'save',
      SLOT,
      JSON.stringify(V2_ENVELOPE.state),
      JSON.stringify(V2_ENVELOPE.meta),
      'quota',
    );
    expect(quotaSave).toEqual({ ok: false, reason: 'quota' });
    expectBytes(await api<string | null>('raw', nativeKey), V2.raw, 'native after quota save');
    expect(await api<string[]>('keys')).toEqual(baselineKeys);

    // A denied delete of a legacy-only slot must not create or alter any key.
    await api('clear');
    await api('setRaw', legacyKey, V1.raw);
    expect(await api<RemoveResult>('remove', SLOT, 'denied')).toEqual({
      ok: false,
      reason: 'storage-denied',
    });
    expect(await api<string | null>('raw', nativeKey)).toBeNull();
    expect(await api<string[]>('keys')).toEqual([legacyKey]);
    expectBytes(await api<string | null>('raw', legacyKey), V1.raw, 'legacy-only denied delete');
  });
});
