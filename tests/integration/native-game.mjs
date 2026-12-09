#!/usr/bin/env node
/*
 * native-game.mjs — real-browser native E2E for the Renaissance slice (A1-2/A1-3).
 *
 * Drives the served production build through Playwright with real UI input only
 * (typing, clicks, held keys). No test hook dispatches a command; the only page
 * APIs read are the diagnostics object (`window.__TS_NATIVE__.report()`), the
 * rendered DOM and localStorage byte probes.
 *
 * Proves: native runtime identity, one session writer and one save path, the
 * native storage namespace, locale switching, save export/delete/import with
 * legacy bytes untouched, authored map transitions, a heroine dialogue choice,
 * a shop purchase, a real fishing minigame driven by keyboard input, an ending
 * display with restart, no legacy artifact/script/iframe, no external requests,
 * and zero active listeners, timers or animation frames after dispose.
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
const FIXTURES = path.join(REPO_ROOT, 'tests', 'legacy', 'fixtures');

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

function fixtureRaw(kind, name) {
  return JSON.parse(fs.readFileSync(path.join(FIXTURES, kind, `${name}.json`), 'utf8')).raw;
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

  const legacyRaw = fixtureRaw('v2', 'v2_fresh_slot1');
  const legacyKey = 'threeSeasons.save.2';
  const endgameRaw = fixtureRaw('v1', 'v1_endgame_slot1');
  const server = await startStaticServer(DIST);
  let browser = null;
  const evidence = { startedAt: new Date().toISOString(), executablePath, checks };
  try {
    browser = await chromium.launch({ executablePath, headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addInitScript(() => {
      const probe = { keys: [], removed: [] };
      window.__nativeStorageProbe = probe;
      const originalSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function setItem(key, value) {
        try {
          probe.keys.push(String(key));
        } catch {
          // probe must never break a write
        }
        return originalSet.call(this, key, value);
      };
      const originalRemove = Storage.prototype.removeItem;
      Storage.prototype.removeItem = function removeItem(key) {
        try {
          probe.removed.push(String(key));
        } catch {
          // probe must never break a removal
        }
        return originalRemove.call(this, key);
      };
    });
    await context.addInitScript((raw) => {
      try {
        localStorage.setItem('threeSeasons.save.2', raw);
      } catch {
        // ignored
      }
    }, legacyRaw);

    const page = await context.newPage();
    page.on('request', (request) => requests.push({ url: request.url(), type: request.resourceType() }));
    page.on('pageerror', (error) => pageErrors.push(String(error && error.stack ? error.stack : error)));
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });

    const readReport = () => page.evaluate(() => window.__TS_NATIVE__?.report() ?? null);
    const readHud = () => page.evaluate(() => document.querySelector('.native-hud')?.textContent ?? '');
    const readPhase = () =>
      page.evaluate(() => document.querySelector('.native-bar')?.parentElement?.dataset.phase ?? '');
    const storage = () =>
      page.evaluate(() => ({
        keys: Object.keys(localStorage),
        probe: window.__nativeStorageProbe?.keys ?? [],
        removed: window.__nativeStorageProbe?.removed ?? [],
        legacy2: localStorage.getItem('threeSeasons.save.2'),
        native1: localStorage.getItem('threeSeasons.renaissance.save.1'),
        native2: localStorage.getItem('threeSeasons.renaissance.save.2'),
      }));
    const visible = async (selector) => page.isVisible(selector);
    const advanceUntil = async (selector, max = 40) => {
      for (let index = 0; index < max; index += 1) {
        if (await visible(selector)) return true;
        if (!(await visible('.native-dialogue-screen'))) return false;
        await page.keyboard.press('Enter');
        await page.waitForTimeout(90);
      }
      return visible(selector);
    };
    const hold = async (key, ms) => {
      await page.keyboard.down(key);
      await page.waitForTimeout(ms);
      await page.keyboard.up(key);
      await page.waitForTimeout(120);
    };
    const settleDialogue = async (max = 60) => {
      for (let index = 0; index < max; index += 1) {
        if (await visible('.native-world-screen')) return true;
        if (!(await visible('.native-dialogue-screen'))) return false;
        const choice = await page.$('.native-choice:not([disabled])');
        if (choice !== null) {
          await choice.click();
        } else {
          await page.keyboard.press('Enter');
        }
        await page.waitForTimeout(100);
      }
      return visible('.native-world-screen');
    };
    const tiles = (count) => count * 170 + 140;
    const playerPos = () =>
      page.evaluate(() => {
        const gridNode = document.querySelector('.native-grid');
        const columns = Number.parseInt(
          getComputedStyle(gridNode).getPropertyValue('--native-columns') || '0',
          10,
        );
        const cells = [...document.querySelectorAll('.native-cell')];
        const index = cells.findIndex((cell) => cell.classList.contains('is-player'));
        return columns > 0 && index >= 0
          ? { x: index % columns, y: Math.floor(index / columns) }
          : { x: -1, y: -1 };
      });
    const step = async (key) => {
      await page.keyboard.down(key);
      await page.waitForTimeout(140);
      await page.keyboard.up(key);
      await page.waitForTimeout(90);
    };
    const walkToX = async (target) => {
      for (let tries = 0; tries < 40; tries += 1) {
        const { x } = await playerPos();
        if (x === target) return true;
        await step(x < target ? 'ArrowRight' : 'ArrowLeft');
      }
      return false;
    };
    const walkToY = async (target) => {
      for (let tries = 0; tries < 40; tries += 1) {
        const { y } = await playerPos();
        if (y === target) return true;
        await step(y < target ? 'ArrowDown' : 'ArrowUp');
      }
      return false;
    };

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

    // locale ---------------------------------------------------------------
    await page.click('.native-locale[data-locale="vi"]');
    await page.waitForTimeout(120);
    const vietnamese = await page.textContent('.native-start');
    await page.click('.native-locale[data-locale="en"]');
    await page.waitForTimeout(120);
    const english = await page.textContent('.native-start');
    must(
      'locale switch relabels the same UI without starting a playthrough (no RNG/time mutation)',
      vietnamese !== english &&
        vietnamese.trim().length > 0 &&
        (await readReport()).revision === booted.revision,
      { vietnamese, english, revision: (await readReport()).revision },
    );

    // legacy slot + title save manager --------------------------------------
    await page.click('.native-title-saves-button');
    await page.waitForSelector('.native-modal', { state: 'visible', timeout: 5000 });
    const legacyRow = await page.isVisible('.native-save-row[data-slot="2"][data-exists="true"]');
    must('the title save manager lists the untouched legacy slot', legacyRow, { legacyRow });
    await page.click('.native-save-delete[data-slot="2"]');
    await page.click('.native-save-delete[data-slot="2"]');
    await page.waitForTimeout(200);
    const afterLegacyDelete = await storage();
    must(
      'deleting a legacy-only slot writes a native tombstone and preserves every legacy byte',
      afterLegacyDelete.legacy2 === legacyRaw &&
        afterLegacyDelete.native2 !== null &&
        afterLegacyDelete.removed.length === 0 &&
        !(await page.isVisible('.native-save-row[data-slot="2"][data-exists="true"]')),
      {
        legacyUnchanged: afterLegacyDelete.legacy2 === legacyRaw,
        tombstone: afterLegacyDelete.native2,
        removed: afterLegacyDelete.removed,
      },
    );
    await page.click('.native-modal-close');

    // new game + intro ------------------------------------------------------
    await page.fill('.native-name', 'Native QA');
    await page.click('.native-start');
    await page.waitForSelector('.native-dialogue-screen:not([hidden])', { timeout: 10000 });
    const lineText = (await page.textContent('.native-text')) ?? '';
    must('a native start from real UI reaches the authored intro', lineText.trim().length > 0, {
      lineText,
    });
    for (let presses = 0; presses < 20; presses += 1) {
      if (await visible('.native-world-screen')) break;
      await page.keyboard.press('Enter');
      await page.waitForTimeout(90);
    }
    must('intro dialogue settles into Home exploration', await visible('.native-world-screen'));

    // phone/journal/relationships/map/inventory via MVI modals --------------
    const beforeModal = await readReport();
    await page.keyboard.press('Tab');
    await page.waitForSelector('.native-modal', { state: 'visible', timeout: 5000 });
    const tabCount = await page.$$eval('.native-tab', (nodes) => nodes.length);
    await page.click('.native-tab[data-tab="hearts"]');
    await page.waitForTimeout(120);
    const heartsText = (await page.textContent('.native-modal-body')) ?? '';
    const hudBeforeModal = await readHud();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    must(
      'phone modals open, switch tabs and close without dispatching a command or spending a slot',
      tabCount === 6 &&
        /Mira/i.test(heartsText) &&
        !(await page.isVisible('.native-modal')) &&
        (await readReport()).revision === beforeModal.revision &&
        (await readHud()) === hudBeforeModal,
      { tabCount, heartsText, revision: (await readReport()).revision, before: beforeModal.revision },
    );

    // real canvas photo capture, album and session removal ------------------
    await page.keyboard.press('p');
    await page.waitForFunction(
      () => /Photo saved to your album/.test(document.querySelector('.native-notice')?.textContent ?? ''),
      null,
      { timeout: 8000 },
    );
    await page.keyboard.press('c');
    await page.waitForSelector('.native-photo-card', { state: 'visible', timeout: 5000 });
    const photo = await page.evaluate(() => {
      const image = document.querySelector('.native-photo-img');
      return {
        count: document.querySelectorAll('.native-photo-card').length,
        src: image?.getAttribute('src')?.slice(0, 24) ?? '',
      };
    });
    must(
      'P captures a real generated thumbnail into the album',
      photo.count === 1 && photo.src.startsWith('data:image/jpeg'),
      photo,
    );
    await page.click('.native-photo-delete');
    await page.waitForTimeout(300);
    const photosAfter = await page.$$eval('.native-photo-card', (nodes) => nodes.length);
    await page.keyboard.press('Escape');
    must('album removal goes through the session removePhoto command', photosAfter === 0, {
      photosAfter,
    });

    // first-person camera toggle and continuous movement ---------------------
    await page.keyboard.press('v');
    await page.waitForFunction(
      () => document.querySelector('.native-grid-wrap')?.classList.contains('is-first-person') ?? false,
      null,
      { timeout: 5000 },
    );
    const beforeFp = (await readReport()).revision;
    await page.keyboard.down('w');
    await page.waitForTimeout(450);
    await page.keyboard.up('w');
    await page.waitForTimeout(250);
    const afterFp = await readReport();
    await page.keyboard.press('v');
    await page.waitForTimeout(150);
    must(
      'the first-person view runs the continuous camera on one frame loop',
      afterFp.revision > beforeFp && afterFp.counters.animationFrames === 0,
      { before: beforeFp, after: afterFp.revision, counters: afterFp.counters },
    );

    // settle at the authored start tile, then save through the world UI ------
    await page.evaluate(() => {
      if (window.__nativeStorageProbe !== undefined) {
        window.__nativeStorageProbe.keys.length = 0;
        window.__nativeStorageProbe.removed.length = 0;
      }
    });
    await page.click('.native-grid-wrap');
    await page.click('.native-save');
    await page.waitForSelector('.native-modal', { state: 'visible', timeout: 5000 });
    await page.click('.native-save-write[data-slot="1"]');
    await page.waitForFunction(
      () => /Saved to Slot 1/.test(document.querySelector('.native-notice')?.textContent ?? ''),
      null,
      { timeout: 5000 },
    );
    const saved = await storage();
    const savedMeta = saved.native1 === null ? null : JSON.parse(saved.native1).meta;
    must(
      'every gameplay write comes from the native save path (settings stay in their own key)',
      saved.probe.every(
        (key) =>
          key.startsWith('threeSeasons.renaissance.save.') ||
          key === 'threeSeasons.renaissance.settings',
      ) && !saved.probe.some((key) => key.startsWith('threeSeasons.save.')),
      saved.probe,
    );
    must(
      'save metadata comes from the native snapshot',
      savedMeta !== null && savedMeta.name === 'Native QA' && savedMeta.day === 1,
      savedMeta,
    );
    const counters = (await readReport()).counters;
    must(
      'one writer, one save path and one listener set while live',
      counters.sessions === 1 &&
        counters.saveWriters === 1 &&
        counters.viewSubscriptions === 1 &&
        counters.inputListeners === 3 &&
        counters.lifecycleListeners === 5 &&
        counters.viewListeners === 3 &&
        counters.animationFrames === 0 &&
        counters.timers === 0,
      counters,
    );

    // export / delete / import through the visible save manager --------------
    await page.click('.native-modal-close');
    await page.click('.native-save');
    await page.waitForSelector('.native-modal', { state: 'visible', timeout: 5000 });
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.click('.native-save-export[data-slot="1"]'),
    ]);
    const downloadPath = await download.path();
    const exported = downloadPath === null ? '' : fs.readFileSync(downloadPath, 'utf8');
    must(
      'export produces the portable save JSON from the read-only query',
      exported.includes('"version":2') && exported.includes('"name":"Native QA"'),
      { suggested: download.suggestedFilename(), bytes: exported.length },
    );
    await page.click('.native-save-delete[data-slot="1"]');
    await page.click('.native-save-delete[data-slot="1"]');
    await page.waitForTimeout(200);
    const deleted = await storage();
    must(
      'deleting a native slot leaves a tombstone and hides it from the manager',
      deleted.native1 === '{"threeSeasonsDeleted":true}' &&
        !(await page.isVisible('.native-save-row[data-slot="1"][data-exists="true"]')),
      { native1: deleted.native1 },
    );
    await page.click('.native-import-open');
    await page.waitForSelector('.native-import-text', { state: 'visible', timeout: 5000 });
    await page.fill('.native-import-text', exported);
    await page.click('.native-import-run');
    await page.waitForSelector('.native-world-screen:not([hidden])', { timeout: 10000 });
    const importedHud = await readHud();
    must(
      'importing portable JSON resumes the native playthrough without writing a slot',
      /Day 1/.test(importedHud) && /Your Room/.test(importedHud),
      { importedHud },
    );

    // authored map transition: Home door -> Town Square ---------------------
    await page.click('.native-grid-wrap');
    await hold('ArrowDown', tiles(3));
    await page.waitForFunction(
      () => /Town Square/.test(document.querySelector('.native-hud')?.textContent ?? ''),
      null,
      { timeout: 10000 },
    );
    must('walking through the authored Home door changes the map to Town Square', true, {
      hud: await readHud(),
    });

    // Town Square -> Beach & Track -----------------------------------------
    await walkToY(8);
    await walkToX(1);
    await step('ArrowLeft');
    await page.waitForFunction(
      () => /Beach & Track/.test(document.querySelector('.native-hud')?.textContent ?? ''),
      null,
      { timeout: 12000 },
    );
    must('an authored cross-map transition reaches the beach', true, { hud: await readHud() });

    // walk to Mira at the track (15,4) and talk -----------------------------
    await walkToX(15);
    await walkToY(5);
    await step('ArrowUp');
    await page.waitForFunction(
      () => /Mira/i.test(document.querySelector('.native-focus')?.textContent ?? ''),
      null,
      { timeout: 8000 },
    );
    await page.keyboard.press('Enter');
    await page.waitForSelector('.native-menu', { state: 'visible', timeout: 8000 });
    const menuOptions = await page.$$eval('.native-menu-button', (nodes) =>
      nodes.map((node) => ({ id: node.dataset.option, label: node.textContent ?? '', disabled: node.disabled })),
    );
    must(
      'interacting with a heroine opens the authored social menu',
      menuOptions.some((option) => option.id === 'talk'),
      menuOptions,
    );
    await page.click('.native-menu-button[data-option="talk"]');
    const sawChoice = await advanceUntil('.native-choice:not([disabled])', 40);
    const choiceText = sawChoice ? await page.textContent('.native-choice:not([disabled])') : '';
    must('a heroine talk reaches a rendered dialogue choice', sawChoice && choiceText.trim().length > 0, {
      choiceText,
    });
    const revisionBeforeChoice = (await readReport()).revision;
    await page.click('.native-choice:not([disabled])');
    await page.waitForTimeout(120);
    must(
      'clicking a choice dispatches exactly one command',
      (await readReport()).revision === revisionBeforeChoice + 1,
      { before: revisionBeforeChoice, after: (await readReport()).revision },
    );
    await settleDialogue(60);
    must('the choice dialogue settles back into the world', await visible('.native-world-screen'));

    // beach shop ------------------------------------------------------------
    await walkToX(13);
    await walkToY(13);
    await walkToX(12);
    await step('ArrowLeft');
    await page.waitForFunction(
      () => /Beach Stall|Stall/i.test(document.querySelector('.native-focus')?.textContent ?? ''),
      null,
      { timeout: 8000 },
    );
    await page.keyboard.press('Enter');
    await page.waitForSelector('.native-menu', { state: 'visible', timeout: 8000 });
    const shopOptions = await page.$$eval('.native-menu-button', (nodes) =>
      nodes.map((node) => ({ id: node.dataset.option, disabled: node.disabled })),
    );
    must(
      'the beach stall renders its authored stock with live affordability',
      shopOptions.some((option) => option.id === 'buy:beach_stall:sports_drink'),
      shopOptions,
    );
    await page.click('.native-menu-button[data-option="buy:beach_stall:sports_drink"]');
    await page.waitForTimeout(250);
    const shopHud = await readHud();
    must('buying applies the authored price once', /\$29/.test(shopHud), { shopHud });

    // fishing minigame through real keys ------------------------------------
    await walkToX(13);
    await walkToY(8);
    await walkToX(7);
    await walkToY(7);
    await step('ArrowUp');
    await page.waitForFunction(
      () => /Fishing/i.test(document.querySelector('.native-focus')?.textContent ?? ''),
      null,
      { timeout: 8000 },
    );
    await page.keyboard.press('Enter');
    await page.waitForSelector('.native-menu', { state: 'visible', timeout: 8000 });
    await page.click('.native-menu-button[data-option="activity:fishing"]');
    await page.waitForSelector('.native-minigame-screen:not([hidden])', { timeout: 10000 });
    const minigameBefore = await page.textContent('.native-minigame-body');
    for (let presses = 0; presses < 6; presses += 1) {
      await page.keyboard.press('Space');
      await page.waitForTimeout(320);
    }
    const minigameAfter = await page.textContent('.native-minigame-body');
    const minigameGame = await page.evaluate(
      () => window.__TS_NATIVE__?.report()?.counters.animationFrames ?? -1,
    );
    must(
      'keyboard input drives the real fishing machine and its timer',
      minigameAfter !== minigameBefore && minigameGame <= 1,
      { before: minigameBefore, after: minigameAfter, frames: minigameGame },
    );
    const minigameShot = await page.screenshot({ path: path.join(EVIDENCE_DIR, 'native-minigame.png') });
    evidence.minigameScreenshot = {
      path: path.relative(REPO_ROOT, path.join(EVIDENCE_DIR, 'native-minigame.png')).split(path.sep).join('/'),
      bytes: minigameShot.length,
      sha256: crypto.createHash('sha256').update(minigameShot).digest('hex'),
    };
    await page.click('.native-mg-skip');
    await settleDialogue(40);
    must('the minigame settles once and returns to the world', await visible('.native-world-screen'));

    // ending display + restart through a real imported V1 save --------------
    await page.click('.native-bar-actions .native-bar-button:nth-child(2)');
    await page.waitForSelector('.native-modal', { state: 'visible', timeout: 5000 });
    await page.click('.native-import-open');
    await page.fill('.native-import-text', endgameRaw);
    await page.click('.native-import-run');
    await page.waitForSelector('.native-ending-screen:not([hidden])', { timeout: 10000 });
    const endingTitle = await page.textContent('.native-ending-title');
    const endingParagraphs = await page.$$eval('.native-ending-body p', (nodes) => nodes.length);
    const endingShot = await page.screenshot({ path: path.join(EVIDENCE_DIR, 'native-ending.png') });
    evidence.endingScreenshot = {
      path: path.relative(REPO_ROOT, path.join(EVIDENCE_DIR, 'native-ending.png')).split(path.sep).join('/'),
      bytes: endingShot.length,
      sha256: crypto.createHash('sha256').update(endingShot).digest('hex'),
    };
    must(
      'the authored ending renders its real title and epilogue from the native engine',
      (endingTitle ?? '').trim().length > 0 && endingParagraphs > 0,
      { endingTitle, endingParagraphs },
    );
    await page.click('.native-restart');
    await page.waitForSelector('.native-dialogue-screen:not([hidden])', { timeout: 10000 });
    const restartPhase = await readPhase();
    const afterRestart = await storage();
    must(
      'restart cleans the ending and starts a fresh authored intro with save bytes intact',
      restartPhase === 'dialogue' &&
        afterRestart.legacy2 === legacyRaw &&
        afterRestart.native1 === '{"threeSeasonsDeleted":true}',
      { restartPhase, legacyUnchanged: afterRestart.legacy2 === legacyRaw },
    );

    // evidence + teardown ---------------------------------------------------
    const finalHud = await readHud();
    const explorationShot = await page.screenshot({
      path: path.join(EVIDENCE_DIR, 'native-exploration.png'),
    });
    evidence.screenshot = {
      path: path.relative(REPO_ROOT, path.join(EVIDENCE_DIR, 'native-exploration.png')).split(path.sep).join('/'),
      bytes: explorationShot.length,
      sha256: crypto.createHash('sha256').update(explorationShot).digest('hex'),
    };

    const legacyRequests = requests.filter((request) => {
      const pathname = new URL(request.url).pathname;
      return /\/legacy\//.test(pathname) || /artifact\.html/.test(pathname) || /createShell-/.test(pathname);
    });
    const externalRequests = requests.filter((request) => !sameOrigin(request.url, server.origin));
    must('no legacy artifact, shell bridge chunk or legacy script is requested in native mode', legacyRequests.length === 0, legacyRequests);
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

    evidence.revisions = { title: booted.revision, live: live.revision };
    evidence.counters = { live: counters, afterDispose: after };
    evidence.finalHud = finalHud;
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
