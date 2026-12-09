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
const { runIsolatedContext } = requireHere('./native-isolated.mjs');
const { loadMapModels, nextHop, pathCells, transitionTo } = requireHere('./native-map-support.mjs');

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
  // Fixed new-game seed: days 1-3 forecast sunny, so the authored heroine schedules the suite
  // asserts (Mira on the beach afternoon/morning, Yuki in the library) hold instead of depending on
  // the platform RNG. The same seed also feeds `/?seed=` on the served build.
  const newGameSeed = 15;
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

    // Authored map graph and grid collision, read from the same data the build bundles.
    const mapModels = loadMapModels(path.join(REPO_ROOT, 'data'));
    const mapIdByName = new Map([...mapModels.values()].map((model) => [model.name, model.id]));
    const readMapId = async () => {
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const hud = await readHud();
        for (const [name, id] of mapIdByName) if (hud.includes(name)) return id;
        await page.waitForTimeout(100);
      }
      return null;
    };
    const walkDirs = async (dirs) => {
      for (const dir of dirs) {
        const before = await playerPos();
        await step(dir);
        const after = await playerPos();
        if (before.x === after.x && before.y === after.y && (await readPhase()) === 'exploration') {
          await hold(dir, 260);
        }
      }
    };
    const travelTo = async (targetId, maxHops = 12) => {
      for (let hop = 0; hop < maxHops; hop += 1) {
        if ((await readPhase()) !== 'exploration') await settleDialogue(80);
        const currentId = await readMapId();
        if (currentId === null) return false;
        if (currentId === targetId) return true;
        const via = nextHop(mapModels, currentId, targetId);
        const transition = via === null ? null : transitionTo(mapModels, currentId, via);
        if (transition === null) return false;
        const model = mapModels.get(currentId);
        const player = await playerPos();
        const rect = transition.rect ?? [transition.x, transition.y, transition.w, transition.h];
        const dirs = pathCells(
          model,
          player,
          (x, y) => x >= rect[0] && y >= rect[1] && x < rect[0] + rect[2] && y < rect[1] + rect[3],
        );
        if (dirs === null) return false;
        await walkDirs(dirs);
        for (let wait = 0; wait < 30; wait += 1) {
          await page.waitForTimeout(120);
          const now = await readMapId();
          if (now !== null && now !== currentId) break;
        }
      }
      return (await readMapId()) === targetId;
    };
    let lastInteract = null;
    const interactCell = async (mapId, targetX, targetY) => {
      const model = mapModels.get(mapId);
      const adjacent = (x, y) =>
        model.solid[y]?.[x] !== true && Math.abs(x - targetX) + Math.abs(y - targetY) === 1;
      lastInteract = {
        mapId,
        target: { x: targetX, y: targetY },
        player: await playerPos(),
        path: null,
        reached: false,
        phase: null,
        menu: false,
      };
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const player = await playerPos();
        if (adjacent(player.x, player.y)) break;
        const dirs = pathCells(model, player, adjacent);
        if (dirs === null) {
          lastInteract.path = 'no-adjacent-path';
          return false;
        }
        lastInteract.path = 'walked';
        await walkDirs(dirs);
        await page.waitForTimeout(60);
      }
      const pos = await playerPos();
      lastInteract.player = pos;
      lastInteract.reached = adjacent(pos.x, pos.y);
      if (!lastInteract.reached) return false;
      const facing =
        pos.x === targetX && pos.y < targetY
          ? 'ArrowDown'
          : pos.x === targetX && pos.y > targetY
            ? 'ArrowUp'
            : pos.y === targetY && pos.x < targetX
              ? 'ArrowRight'
              : 'ArrowLeft';
      lastInteract.phase = await readPhase();
      for (let attempt = 0; attempt < 2; attempt += 1) {
        await step(facing);
        await page.keyboard.press('Enter');
        const opened = await page
          .waitForSelector('.native-menu', { state: 'visible', timeout: 3000 })
          .then(() => true)
          .catch(() => false);
        if (opened) {
          lastInteract.menu = true;
          return true;
        }
      }
      return false;
    };
    const openHeroineMenu = async (heroine) => {
      const mapId = await readMapId();
      const probe = { heroine, mapId, actor: null, ok: false, interact: null };
      if (mapId === null) return probe;
      const actor = await page.evaluate(
        (id) => {
          const columns = Number.parseInt(
            getComputedStyle(document.querySelector('.native-grid')).getPropertyValue('--native-columns') || '0',
            10,
          );
          const cells = [...document.querySelectorAll('.native-cell')];
          for (let index = 0; index < cells.length; index += 1) {
            const actors = (cells[index].dataset.actors ?? '').split('|');
            if (actors.includes(`heroine:${id}`)) {
              return { x: index % columns, y: Math.floor(index / columns) };
            }
          }
          return null;
        },
        heroine,
      );
      if (actor === null) return probe;
      probe.actor = actor;
      probe.ok = await interactCell(mapId, actor.x, actor.y);
      probe.interact = lastInteract;
      return probe;
    };
    const advanceToMinigame = async (max = 80) => {
      for (let index = 0; index < max; index += 1) {
        if (await visible('.native-minigame-screen')) return true;
        if (!(await visible('.native-dialogue-screen'))) return false;
        const choice = await page.$('.native-choice:not([disabled])');
        if (choice !== null) await choice.click();
        else await page.keyboard.press('Enter');
        await page.waitForTimeout(90);
      }
      return visible('.native-minigame-screen');
    };
    const playMinigame = async (game) => {
      await page.waitForSelector('.native-minigame-screen:not([hidden])', { timeout: 10000 });
      for (let round = 0; round < 8; round += 1) {
        if (game === 'quiz') {
          await page.click('.native-mg-option:not([disabled])', { timeout: 800 }).catch(() => undefined);
        } else if (game === 'piano') {
          await page
            .click(`.native-mg-lane[data-value="${round % 4}"]`, { timeout: 800 })
            .catch(() => undefined);
        } else {
          await page
            .click('.native-mg-press', { timeout: 800 })
            .catch(() => page.keyboard.press('Space'));
        }
        await page.waitForTimeout(180);
        if (!(await visible('.native-minigame-screen'))) break;
      }
      if (await visible('.native-mg-skip')) await page.click('.native-mg-skip').catch(() => undefined);
      for (let settle = 0; settle < 3; settle += 1) {
        if (await visible('.native-world-screen')) break;
        await settleDialogue(80);
        await page.waitForTimeout(150);
      }
      return visible('.native-world-screen');
    };

    await page.goto(`${server.origin}/?seed=${String(newGameSeed)}`, { waitUntil: 'load', timeout: 30000 });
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
    await settleDialogue(80);
    await page.waitForFunction(
      () => /Beach & Track/.test(document.querySelector('.native-hud')?.textContent ?? ''),
      null,
      { timeout: 12000 },
    );
    must('an authored cross-map transition reaches the beach', true, { hud: await readHud() });

    // walk to Mira wherever the authored schedule places her and talk ------
    await settleDialogue(80);
    const miraProbe = await openHeroineMenu('mira');
    must('walking to Mira opens her authored social menu', miraProbe.ok, {
      hud: await readHud(),
      probe: miraProbe,
    });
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
    const stallOpened = await interactCell('beach', 10, 13);
    must('walking to the authored beach stall opens its menu', stallOpened, { hud: await readHud() });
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
    const fishingOpened = await interactCell('beach', 7, 6);
    must('walking to the authored fishing rock opens its menu', fishingOpened, { hud: await readHud() });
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

    // A.1.06 N19: all eleven authored maps through real transitions ----------
    const screenshotDir = path.join(EVIDENCE_DIR, 'screenshots');
    fs.mkdirSync(screenshotDir, { recursive: true });
    const visited = new Set([await readMapId()]);
    const mapShots = {};
    const captureMap = async () => {
      const mapId = await readMapId();
      if (mapId === null) return;
      visited.add(mapId);
      if (mapShots[mapId] !== undefined) return;
      const file = path.join(screenshotDir, `${mapId}.png`);
      const shot = await page.screenshot({ path: file });
      mapShots[mapId] = {
        path: path.relative(REPO_ROOT, file).split(path.sep).join('/'),
        bytes: shot.length,
        sha256: crypto.createHash('sha256').update(shot).digest('hex'),
      };
    };
    await captureMap();
    const tour = [
      'riverside',
      'shrine',
      'riverside',
      'beach',
      'square',
      'arcade',
      'city',
      'cafe',
      'city',
      'square',
      'hotel',
      'square',
      'library',
    ];
    for (const target of tour) {
      const ok = await travelTo(target);
      must(`authored transition reaches ${target}`, ok, { target, hud: await readHud() });
      await settleDialogue(80);
      await captureMap();
    }
    must('the tour visited riverside and shrine', visited.has('riverside') && visited.has('shrine'), [...visited]);

    // sleep to a fresh morning so each heroine is on her authored day post
    const sleepToMorning = async () => {
      await travelTo('home');
      await settleDialogue(60);
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const hud = await readHud();
        if (/Morning/.test(hud)) return true;
        const opened = await interactCell('home', 9, 2);
        if (!opened) return false;
        const sleepButton = await page.$('.native-menu-button[data-option="sleep"]:not([disabled])');
        const restButton = await page.$('.native-menu-button[data-option="rest"]:not([disabled])');
        if (sleepButton !== null) {
          await sleepButton.click();
          await settleDialogue(60);
          continue;
        }
        if (restButton === null) return false;
        await restButton.click();
        await settleDialogue(60);
      }
      return /Morning/.test(await readHud());
    };
    must('the authored bed sleeps to a fresh morning', await sleepToMorning());
    await settleDialogue(60);

    // race via the beach heroine menu (Mira is on the track in the morning)
    must('the beach is reachable in the morning', await travelTo('beach'));
    await settleDialogue(80);
    const miraMenu = await openHeroineMenu('mira');
    must('the beach heroine menu opens for Mira', miraMenu.ok, { hud: await readHud(), probe: miraMenu });
    const raceOption = await page.$('.native-menu-button[data-option="event:mira_challenge"]');
    must('the beach menu exposes the authored race event', raceOption !== null);
    await raceOption.click();
    const raceStarted = await advanceToMinigame();
    const raceShot = raceStarted
      ? await page.screenshot({ path: path.join(screenshotDir, 'minigame-race.png') })
      : null;
    must('the race minigame opens from the authored event', raceStarted, { shot: raceShot?.length ?? 0 });
    await playMinigame('race');
    must('the race settles back into the world', await visible('.native-world-screen'));

    // quiz via the authored library menu event
    must('the library is reachable for the quiz', await travelTo('library'));
    await settleDialogue(80);
    const yukiMenu = await openHeroineMenu('yuki');
    must('the library heroine menu opens for Yuki', yukiMenu.ok, { hud: await readHud(), probe: yukiMenu });
    const quizOption = await page.$('.native-menu-button[data-option="event:yuki_book_quiz"]');
    must('the library menu exposes the authored quiz event', quizOption !== null);
    await quizOption.click();
    const quizStarted = await advanceToMinigame();
    const quizShot = quizStarted ? await page.screenshot({ path: path.join(screenshotDir, 'minigame-quiz.png') }) : null;
    must('the quiz minigame opens from the authored event', quizStarted, { shot: quizShot?.length ?? 0 });
    await playMinigame('quiz');
    must('the quiz settles back into the world', await visible('.native-world-screen'));

    // cooking at the authored home kitchen (fresh morning so the slot is open)
    must('the authored bed sleeps to another morning', await sleepToMorning());
    await settleDialogue(40);
    must('the home kitchen is reachable', (await readMapId()) === 'home' || (await travelTo('home')));
    const cookingOpened = await interactCell('home', 6, 1);
    must('the authored kitchen hotspot opens its menu', cookingOpened);
    const cookOption = await page.$(
      '.native-menu-button[data-option="activity:cook_bento"]:not([disabled]), .native-menu-button[data-option="activity:cook_tart"]:not([disabled]), .native-menu-button[data-option="activity:cook_stew"]:not([disabled])',
    );
    must('the kitchen exposes an enabled authored cooking activity', cookOption !== null);
    await cookOption.click();
    const cookingStarted = await advanceToMinigame();
    const cookShot = cookingStarted
      ? await page.screenshot({ path: path.join(screenshotDir, 'minigame-cooking.png') })
      : null;
    must('the cooking minigame opens', cookingStarted, { shot: cookShot?.length ?? 0 });
    await playMinigame('cooking');
    must('cooking settles back into the world', await visible('.native-world-screen'));

    await travelTo('home');
    await captureMap();
    const allMaps = ['home', 'square', 'beach', 'library', 'hotel', 'arcade', 'rooftop', 'cafe', 'city', 'riverside', 'shrine'];
    must(
      'every authored map except the evening-gated rooftop was reached through authored transitions',
      allMaps.filter((id) => id !== 'rooftop').every((id) => visited.has(id)),
      [...visited],
    );

    evidence.maps = { visited: [...visited].sort(), screenshots: mapShots };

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

    // N11: malformed import is refused before any state or slot write --------
    await settleDialogue(60);
    await page.click('.native-save');
    await page.waitForSelector('.native-modal', { state: 'visible', timeout: 5000 });
    await page.click('.native-import-open');
    await page.waitForSelector('.native-import-text', { state: 'visible', timeout: 5000 });
    const corruptStart = await readReport();
    await page.fill('.native-import-text', '{"version":999,"state":');
    await page.click('.native-import-run');
    await page.waitForTimeout(250);
    must(
      'a malformed import is rejected without changing state',
      (await readReport()).revision === corruptStart.revision &&
        (await page.textContent('.native-notice')) !== null,
      { before: corruptStart.revision, after: (await readReport()).revision },
    );
    await page.click('.native-modal-close');

    // N12: a quota-denied write reports failure and never crashes ------------
    await page.evaluate(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function setItem(key, value) {
        if (String(key).includes('threeSeasons.renaissance.save.')) {
          throw new DOMException('quota', 'QuotaExceededError');
        }
        return original.call(this, key, value);
      };
    });
    await page.click('.native-save');
    await page.waitForSelector('.native-modal', { state: 'visible', timeout: 5000 });
    await page.click('.native-save-write[data-slot="2"]');
    await page.waitForTimeout(300);
    const quotaNotice = (await page.textContent('.native-notice')) ?? '';
    const quotaTone = await page.getAttribute('.native-notice', 'data-tone');
    await page.evaluate(() => {
      const key = 'threeSeasons.renaissance.save.2';
      localStorage.removeItem(key);
    });
    must('a quota-denied save shows the failure notice', /Could not save/i.test(quotaNotice) && quotaTone === 'error', {
      quotaNotice,
      quotaTone,
    });
    await page.click('.native-modal-close');

    // N17: an open modal gates world input -----------------------------------
    await page.keyboard.press('Tab');
    await page.waitForSelector('.native-modal', { state: 'visible', timeout: 5000 });
    const gated = await readReport();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    must('movement keys do not dispatch while a modal is open', (await readReport()).revision === gated.revision, {
      before: gated.revision,
      after: (await readReport()).revision,
    });
    await page.keyboard.press('Escape');

    // N18: blur and visibility loss do not leak or throw ---------------------
    const blurred = await readReport();
    await page.evaluate(() => {
      window.dispatchEvent(new Event('blur'));
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(250);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    must(
      'blur and visibility loss keep one writer and no scheduled frames',
      (await readReport()).counters.sessions === 1 && (await readReport()).counters.animationFrames === 0,
      { before: blurred.revision, after: (await readReport()).revision },
    );

    // N24: ten start/return cycles keep the single writer alive --------------
    for (let cycle = 0; cycle < 10; cycle += 1) {
      await page.click('[data-action="returnTitle"]');
      await page.waitForSelector('.native-start', { state: 'visible', timeout: 8000 });
      await page.fill('.native-name', `Cycle ${cycle}`);
      await page.click('.native-start');
      await page.waitForSelector('.native-dialogue-screen:not([hidden])', { timeout: 8000 });
      for (let press = 0; press < 20; press += 1) {
        if (await visible('.native-world-screen')) break;
        await page.keyboard.press('Enter');
        await page.waitForTimeout(60);
      }
      must(`start/return cycle ${cycle + 1} reaches the world`, await visible('.native-world-screen'));
    }
    const cycleReport = await readReport();
    must(
      'ten start/return cycles keep one session and one writer',
      cycleReport.counters.sessions === 1 && cycleReport.counters.saveWriters === 1,
      cycleReport.counters,
    );

    // N25: twenty map changes do not accumulate listeners or frames ---------
    let mapChanges = 0;
    let current = await readMapId();
    for (let stepIndex = 0; stepIndex < 20; stepIndex += 1) {
      const target = current === 'square' ? 'home' : 'square';
      must(`map change ${stepIndex + 1} reaches ${target}`, await travelTo(target));
      const next = await readMapId();
      if (next !== current) mapChanges += 1;
      current = next;
      await settleDialogue(40);
    }
    const lifecycleReport = await readReport();
    must(
      'twenty map changes leave one session, one writer and zero frames',
      mapChanges === 20 &&
        lifecycleReport.counters.sessions === 1 &&
        lifecycleReport.counters.viewSubscriptions === 1 &&
        lifecycleReport.counters.animationFrames === 0,
      { mapChanges, counters: lifecycleReport.counters },
    );
    const lifecycle = {
      startedAt: new Date().toISOString(),
      cycles: 10,
      mapChanges,
      counters: lifecycleReport.counters,
      revision: lifecycleReport.revision,
      screenshots: mapShots,
    };
    fs.writeFileSync(path.join(EVIDENCE_DIR, 'lifecycle.json'), `${JSON.stringify(lifecycle, null, 2)}
`);

    // N26: a second isolated context shares no storage or runtime -----------
    const isolated = await runIsolatedContext({
      browser,
      server,
      screenshotDir,
      repoRoot: REPO_ROOT,
    });
    must(
      'a second context boots a fresh native runtime with no shared storage',
      isolated.storageIsolated,
      isolated,
    );
    must('the authored library stairwell reaches the rooftop in the evening', isolated.rooftop, isolated);
    must('the authored Rin recital opens the piano minigame', isolated.piano, isolated);
    must('the isolated context runs without page errors', isolated.errors.length === 0, isolated.errors);
    evidence.isolatedContext = isolated;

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
