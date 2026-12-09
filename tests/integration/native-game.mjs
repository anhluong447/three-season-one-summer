#!/usr/bin/env node
/*
 * native-game.mjs — real-browser native E2E for the Renaissance slice (A1-2).
 *
 * Drives the served production build through Playwright with real UI input only
 * (typing, clicks, held keys). No test hook dispatches a command; the only page
 * API read is the diagnostics object (`window.__TS_NATIVE__.report()`), which is
 * a read-only view of counters and the published session revision.
 *
 * Proves: native runtime identity, one session writer and one save path,
 * revisions advancing from real input, the native storage namespace, no legacy
 * artifact/script/iframe, no external requests, and zero active listeners,
 * timers or animation frames after dispose.
 *
 * Usage: npm --prefix foundation run test:e2e:native
 * Requires foundation/dist (npm --prefix foundation run build) and a local
 * Chrome/Edge; TS_BROWSER_EXE overrides discovery.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');
const FOUNDATION = path.join(REPO_ROOT, 'foundation');
const DIST = path.join(FOUNDATION, 'dist');
const EVIDENCE_DIR = path.join(REPO_ROOT, 'reports', 'phase-a1', 'browser');

const requireFromFoundation = createRequire(path.join(FOUNDATION, 'package.json'));
const requireHere = createRequire(import.meta.url);
const { chromium } = requireFromFoundation('playwright-core');
const { startStaticServer } = requireHere('./static-server.cjs');
const { findBrowser } = requireHere('../legacy/browser/cdp.js');

const checks = [];
const requests = [];
const consoleErrors = [];
const pageErrors = [];

function check(name, ok, detail) {
  checks.push({ name, status: ok ? 'PASS' : 'FAIL', detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) console.log(`      ${JSON.stringify(detail)}`);
  return ok;
}

function must(name, ok, detail) {
  check(name, ok, detail);
  if (!ok) throw new Error(`check failed: ${name}`);
}

function sameOrigin(url, origin) {
  if (url.startsWith('data:') || url.startsWith('about:') || url.startsWith('blob:')) return true;
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    throw new Error('foundation/dist is missing. Run: npm --prefix foundation run build');
  }
  const executablePath = process.env.TS_BROWSER_EXE || findBrowser();
  if (!executablePath) {
    throw new Error('no Chrome/Edge found; set TS_BROWSER_EXE to a browser executable');
  }
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

  const server = await startStaticServer(DIST);
  let browser = null;
  const evidence = { startedAt: new Date().toISOString(), executablePath, checks };
  try {
    browser = await chromium.launch({ executablePath, headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addInitScript(() => {
      const probe = { keys: [] };
      window.__nativeStorageProbe = probe;
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function setItem(key, value) {
        try {
          probe.keys.push(String(key));
        } catch {
          // probe must never break a write
        }
        return original.call(this, key, value);
      };
    });
    const page = await context.newPage();
    page.on('request', (request) => requests.push({ url: request.url(), type: request.resourceType() }));
    page.on('pageerror', (error) => pageErrors.push(String(error && error.stack ? error.stack : error)));
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });

    const readReport = () => page.evaluate(() => window.__TS_NATIVE__?.report() ?? null);

    await page.goto(`${server.origin}/`, { waitUntil: 'load', timeout: 30000 });
    await page.waitForSelector('.native-start', { state: 'visible', timeout: 20000 });

    const booted = await readReport();
    must('native runtime identity is reported', booted !== null && booted.runtime === 'native', booted);
    const legacySurface = await page.evaluate(() => ({
      ts: typeof window.TS,
      iframes: document.querySelectorAll('iframe').length,
      artifactLinks: [...document.querySelectorAll('[src],[href]')].filter((node) =>
        /legacy\/artifact/.test(node.getAttribute('src') ?? node.getAttribute('href') ?? ''),
      ).length,
    }));
    must(
      'no legacy gameplay script, global or iframe is loaded',
      legacySurface.ts === 'undefined' && legacySurface.iframes === 0 && legacySurface.artifactLinks === 0,
      legacySurface,
    );

    await page.fill('.native-name', 'Native QA');
    const titleShot = await page.screenshot({ path: path.join(EVIDENCE_DIR, 'native-title.png') });
    evidence.titleScreenshot = {
      path: path.relative(REPO_ROOT, path.join(EVIDENCE_DIR, 'native-title.png')).split(path.sep).join('/'),
      bytes: titleShot.length,
      sha256: crypto.createHash('sha256').update(titleShot).digest('hex'),
    };
    await page.click('.native-start');
    await page.waitForSelector('.native-dialogue-screen:not([hidden])', { timeout: 10000 });
    const started = await readReport();
    const lineText = (await page.textContent('.native-text')) ?? '';
    must(
      'a native start from real UI reaches the authored intro',
      started !== null && started.revision >= 1 && lineText.trim().length > 0,
      { started, lineText },
    );

    let presses = 0;
    while (presses < 16 && !(await page.isVisible('.native-world-screen'))) {
      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      presses += 1;
    }
    const introClosed = await page.isVisible('.native-world-screen');
    must('intro dialogue settles into Home exploration', introClosed && presses > 0, { presses });

    const beforeMove = await page.evaluate(() => ({
      report: window.__TS_NATIVE__.report(),
      player: [...document.querySelectorAll('.native-cell')].findIndex((cell) =>
        cell.classList.contains('is-player'),
      ),
      hud: document.querySelector('.native-hud')?.textContent ?? '',
      cells: document.querySelectorAll('.native-cell').length,
    }));
    must(
      'Home renders from authored map rows with a player marker',
      beforeMove.cells > 0 && beforeMove.player >= 0 && /Day 1/.test(beforeMove.hud),
      beforeMove,
    );

    await page.click('.native-grid-wrap');
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(450);
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(250);
    const afterMove = await page.evaluate(() => ({
      report: window.__TS_NATIVE__.report(),
      player: [...document.querySelectorAll('.native-cell')].findIndex((cell) =>
        cell.classList.contains('is-player'),
      ),
      hud: document.querySelector('.native-hud')?.textContent ?? '',
    }));
    must(
      'held arrow input moves the native player and advances the revision',
      afterMove.report.revision > beforeMove.report.revision &&
        afterMove.player !== beforeMove.player &&
        /Your Room/.test(afterMove.hud),
      { before: beforeMove, after: afterMove },
    );

    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(150);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.waitForTimeout(150);
    const paused = await readReport();
    must(
      'blur releases held movement and stops the frame loop',
      paused.counters.animationFrames === 0,
      paused.counters,
    );
    await page.keyboard.up('ArrowUp');

    await page.click('.native-save');
    await page.waitForFunction(
      () => /Saved to Slot 1/.test(document.querySelector('.native-notice')?.textContent ?? ''),
      null,
      { timeout: 5000 },
    );
    const saved = await page.evaluate(() => ({
      keys: Object.keys(localStorage),
      probe: window.__nativeStorageProbe?.keys ?? [],
      raw: localStorage.getItem('threeSeasons.renaissance.save.1'),
      report: window.__TS_NATIVE__.report(),
    }));
    const savedMeta = saved.raw === null ? null : JSON.parse(saved.raw).meta;
    must(
      'manual save writes only the native storage namespace',
      saved.keys.includes('threeSeasons.renaissance.save.1') &&
        !saved.keys.some((key) => key.startsWith('threeSeasons.save.')),
      saved.keys,
    );
    must(
      'every storage write comes from the one native save path',
      saved.probe.length > 0 && saved.probe.every((key) => key.startsWith('threeSeasons.renaissance.save.')),
      saved.probe,
    );
    must(
      'save metadata comes from the native snapshot',
      savedMeta !== null && savedMeta.name === 'Native QA' && savedMeta.day === 1,
      savedMeta,
    );
    const counters = saved.report.counters;
    must(
      'one writer, one save path and one listener set while live',
      counters.sessions === 1 &&
        counters.saveWriters === 1 &&
        counters.viewSubscriptions === 1 &&
        counters.inputListeners === 2 &&
        counters.lifecycleListeners === 4 &&
        counters.viewListeners === 8 &&
        counters.animationFrames === 0 &&
        counters.timers === 0,
      counters,
    );

    const shot = await page.screenshot({ path: path.join(EVIDENCE_DIR, 'native-exploration.png') });
    evidence.screenshot = {
      path: path.relative(REPO_ROOT, path.join(EVIDENCE_DIR, 'native-exploration.png')).split(path.sep).join('/'),
      bytes: shot.length,
      sha256: crypto.createHash('sha256').update(shot).digest('hex'),
    };

    await page.reload({ waitUntil: 'load', timeout: 30000 });
    await page.waitForSelector('.native-start', { state: 'visible', timeout: 20000 });
    must('continue is offered from the stored native save', await page.isEnabled('.native-continue'));
    await page.click('.native-continue');
    await page.waitForSelector('.native-world-screen:not([hidden])', { timeout: 10000 });
    const continuedHud = (await page.textContent('.native-hud')) ?? '';
    must(
      'continue restores the saved playthrough from the native namespace',
      continuedHud.includes(`Day ${savedMeta.day}`) && continuedHud.includes(savedMeta.place),
      { continuedHud, savedMeta },
    );

    const legacyRequests = requests.filter((request) => {
      const pathname = new URL(request.url).pathname;
      return /\/legacy\//.test(pathname) || /artifact\.html/.test(pathname) || /createShell-/.test(pathname);
    });
    const externalRequests = requests.filter((request) => !sameOrigin(request.url, server.origin));
    must(
      'no legacy artifact, shell bridge chunk or legacy script is requested in native mode',
      legacyRequests.length === 0,
      legacyRequests,
    );
    must('no external network requests', externalRequests.length === 0, externalRequests);

    const blockingErrors = [...pageErrors, ...consoleErrors];
    must('no page errors or console errors', blockingErrors.length === 0, blockingErrors);

    const live = await readReport();
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await page.waitForTimeout(250);
    const teardown = await page.evaluate(() => ({
      report: window.__TS_NATIVE__?.report() ?? null,
      surface: document.querySelector('.native-stage') !== null,
      children: document.getElementById('shell-root')?.children.length ?? -1,
    }));
    const after = teardown.report?.counters ?? {};
    must(
      'dispose removes the native surface and reports disposed',
      teardown.report?.disposed === true && teardown.surface === false && teardown.children === 0,
      teardown,
    );
    must(
      'zero active listeners, timers, frames and writers after dispose',
      teardown.report !== null && Object.values(after).every((value) => value === 0),
      after,
    );

    evidence.revisions = { title: booted.revision, started: started.revision, live: live.revision };
    evidence.counters = { live: counters, afterDispose: after };
    evidence.savedMeta = savedMeta;
    evidence.requests = requests.slice(0, 40);
    return 0;
  } finally {
    if (browser !== null) await browser.close().catch(() => undefined);
    await server.close().catch(() => undefined);
    evidence.finishedAt = new Date().toISOString();
    evidence.ok = checks.every((entry) => entry.status === 'PASS');
    evidence.requests = requests;
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    fs.writeFileSync(
      path.join(EVIDENCE_DIR, 'native-e2e.json'),
      `${JSON.stringify(evidence, null, 2)}\n`,
    );
    console.log(`\nNative E2E: ${evidence.ok ? 'PASS' : 'FAIL'} (${checks.length} checks)`);
  }
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(error && error.stack ? error.stack : String(error));
    process.exit(1);
  },
);
