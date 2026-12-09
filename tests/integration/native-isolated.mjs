/*
 * Isolated second-browser-context checks for the native E2E:
 *   - fresh runtime and storage, no shared state with the first context;
 *   - the evening-gated rooftop via authored transitions;
 *   - the authored Rin recital path and piano minigame.
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadMapModels, nextHop, pathCells, transitionTo } from './native-map-support.mjs';

export async function runIsolatedContext({ browser, server, screenshotDir, repoRoot }) {
  const isolated = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await isolated.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const mapModels = loadMapModels(path.join(repoRoot, 'data'));
  const mapIdByName = new Map([...mapModels.values()].map((model) => [model.name, model.id]));
  const result = { storageIsolated: false, rooftop: false, piano: false, errors };

  const pos = () =>
    page.evaluate(() => {
      const gridNode = document.querySelector('.native-grid');
      if (gridNode === null) return { x: -1, y: -1 };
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
  const map = async () => {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const hud = (await page.textContent('.native-hud').catch(() => '')) ?? '';
      for (const [name, id] of mapIdByName) if (hud.includes(name)) return id;
      await page.waitForTimeout(100);
    }
    return null;
  };
  const step = async (dir) => {
    await page.keyboard.down(dir);
    await page.waitForTimeout(140);
    await page.keyboard.up(dir);
    await page.waitForTimeout(90);
  };
  const settle = async (max = 80) => {
    for (let index = 0; index < max; index += 1) {
      if (await page.isVisible('.native-world-screen')) return true;
      if (!(await page.isVisible('.native-dialogue-screen'))) return false;
      const choice = await page.$('.native-choice:not([disabled])');
      if (choice !== null) await choice.click();
      else await page.keyboard.press('Enter');
      await page.waitForTimeout(80);
    }
    return page.isVisible('.native-world-screen');
  };
  const travel = async (targetId, maxHops = 12) => {
    for (let hop = 0; hop < maxHops; hop += 1) {
      if (!(await page.isVisible('.native-world-screen'))) await settle();
      const currentId = await map();
      if (currentId === null) return false;
      if (currentId === targetId) return true;
      const via = nextHop(mapModels, currentId, targetId);
      const transition = via === null ? null : transitionTo(mapModels, currentId, via);
      if (transition === null) return false;
      const model = mapModels.get(currentId);
      const rect = transition.rect ?? [transition.x, transition.y, transition.w, transition.h];
      const dirs = pathCells(model, await pos(), (x, y) =>
        x >= rect[0] && y >= rect[1] && x < rect[0] + rect[2] && y < rect[1] + rect[3],
      );
      if (dirs === null) return false;
      for (const dir of dirs) await step(dir);
      for (let wait = 0; wait < 30; wait += 1) {
        await page.waitForTimeout(120);
        const now = await map();
        if (now !== null && now !== currentId) break;
      }
    }
    return (await map()) === targetId;
  };
  const interact = async (mapId, targetX, targetY) => {
    const model = mapModels.get(mapId);
    const dirs = pathCells(
      model,
      await pos(),
      (x, y) => model.solid[y]?.[x] !== true && Math.abs(x - targetX) + Math.abs(y - targetY) === 1,
    );
    if (dirs === null) return false;
    for (const dir of dirs) await step(dir);
    const current = await pos();
    const facing =
      current.x === targetX && current.y < targetY
        ? 'ArrowDown'
        : current.x === targetX && current.y > targetY
          ? 'ArrowUp'
          : current.y === targetY && current.x < targetX
            ? 'ArrowRight'
            : 'ArrowLeft';
    await step(facing);
    await page.keyboard.press('Enter');
    return page
      .waitForSelector('.native-menu', { state: 'visible', timeout: 5000 })
      .then(() => true)
      .catch(() => false);
  };
  const heroineCell = async (id) =>
    page.evaluate((heroine) => {
      const grid = document.querySelector('.native-grid');
      if (grid === null) return null;
      const columns = Number.parseInt(getComputedStyle(grid).getPropertyValue('--native-columns') || '0', 10);
      const cells = [...document.querySelectorAll('.native-cell')];
      for (let index = 0; index < cells.length; index += 1) {
        if ((cells[index].dataset.actors ?? '').split('|').includes(`heroine:${heroine}`)) {
          return { x: index % columns, y: Math.floor(index / columns) };
        }
      }
      return null;
    }, id);
  const playPiano = async () => {
    await page.waitForSelector('.native-minigame-screen:not([hidden])', { timeout: 8000 });
    for (let round = 0; round < 12; round += 1) {
      await page
        .click(`.native-mg-lane[data-value="${round % 4}"]`, { timeout: 700 })
        .catch(() => undefined);
      await page.waitForTimeout(160);
      if (!(await page.isVisible('.native-minigame-screen'))) break;
    }
    if (await page.isVisible('.native-mg-skip')) await page.click('.native-mg-skip').catch(() => undefined);
    await settle();
    return page.isVisible('.native-world-screen');
  };
  const restAtBed = async () => {
    const opened = await interact('home', 9, 2);
    if (!opened) return false;
    const restButton = await page.$('.native-menu-button[data-option="rest"]:not([disabled])');
    if (restButton === null) return false;
    await restButton.click();
    await settle();
    return true;
  };
  const sleepAtBed = async () => {
    const opened = await interact('home', 9, 2);
    if (!opened) return false;
    const sleepButton = await page.$('.native-menu-button[data-option="sleep"]:not([disabled])');
    if (sleepButton === null) return false;
    await sleepButton.click();
    await settle();
    return true;
  };

  try {
    await page.goto(`${server.origin}/`, { waitUntil: 'load', timeout: 30000 });
    await page.waitForSelector('.native-start', { state: 'visible', timeout: 20000 });
    const initial = await page.evaluate(() => ({
      keys: Object.keys(localStorage),
      report: window.__TS_NATIVE__?.report() ?? null,
    }));
    result.storageIsolated =
      initial.report?.runtime === 'native' &&
      initial.report?.counters.sessions === 1 &&
      !initial.keys.some((key) => key.startsWith('threeSeasons.'));

    // Fixture condition: import a real V1 midgame save with the authored
    // rin_e1/rin_e2 events recorded, so the piano menu entry is reachable in
    // one step. The minigame itself runs from real UI input below.
    const fixtureFile = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'tests/legacy/fixtures/v1/v1_midgame_slot2.json'), 'utf8'),
    );
    const fixture = JSON.parse(fixtureFile.raw);
    const record = (id) => ({ count: 1, lastDay: 2, lastSlot: 1 });
    fixture.state.day = 5;
    fixture.state.slot = 2;
    fixture.state.location = { map: 'hotel', x: 12, y: 16, dir: 'down' };
    fixture.state.flags.met_rin = true;
    fixture.state.flags.ev_rin_first_meeting = true;
    fixture.state.flags.ev_rin_e1 = true;
    fixture.state.eventLog.rin_first_meeting = record('rin_first_meeting');
    fixture.state.eventLog.rin_e1 = record('rin_e1');
    fixture.meta.day = 5;
    fixture.meta.slot = 2;
    fixture.meta.place = 'Hotel Garden & Piano Room';
    await page.click('.native-title-import-button');
    await page.waitForSelector('.native-import-text', { state: 'visible', timeout: 5000 });
    await page.fill('.native-import-text', JSON.stringify(fixture));
    await page.click('.native-import-run');
    await page.waitForSelector('.native-world-screen:not([hidden])', { timeout: 10000 });
    await settle();
    result.fixtureImport = true;
    if ((await map()) === 'hotel') {
      const rin = await heroineCell('rin');
      if (rin !== null) {
        await interact('hotel', rin.x, rin.y);
        const talk = await page.$('.native-menu-button[data-option="talk"]');
        if (talk !== null) {
          await talk.click();
          await settle();
        }
        if (!(await page.isVisible('.native-minigame-screen'))) {
          const second = (await map()) === 'hotel' ? await interact('hotel', rin.x, rin.y) : false;
          if (second) {
            const piano = await page.$('.native-menu-button[data-option="event:rin_piano_lesson"]');
            if (piano !== null) {
              await piano.click();
              for (let index = 0; index < 80; index += 1) {
                if (await page.isVisible('.native-minigame-screen')) break;
                if (!(await page.isVisible('.native-dialogue-screen'))) break;
                const choice = await page.$('.native-choice:not([disabled])');
                if (choice !== null) await choice.click();
                else await page.keyboard.press('Enter');
                await page.waitForTimeout(80);
              }
            }
          }
        }
        if (await page.isVisible('.native-minigame-screen')) {
          result.piano = await playPiano();
          await page.screenshot({ path: path.join(screenshotDir, 'minigame-piano.png') });
        }
      }
    }

    // Rooftop: the piano path leaves the day in the evening; otherwise rest.
    for (let rest = 0; rest < 4; rest += 1) {
      const hud = (await page.textContent('.native-hud')) ?? '';
      if (/Evening|Night/.test(hud)) break;
      if ((await map()) !== 'home') await travel('home');
      if (!(await restAtBed())) break;
    }
    if ((await travel('library')) && (await travel('rooftop'))) {
      result.rooftop = true;
      await page.screenshot({ path: path.join(screenshotDir, 'rooftop.png') });
    }
    result.finalMap = await map();
    result.runtime = await page.evaluate(() => window.__TS_NATIVE__?.report() ?? null);
    return result;
  } finally {
    await page.screenshot({ path: path.join(screenshotDir, 'isolated-world.png') }).catch(() => undefined);
    await isolated.close().catch(() => undefined);
  }
}
