#!/usr/bin/env node
/*
 * native-lifecycle.mjs — focused A.1.06 lifecycle run:
 * ten start/return cycles, twenty authored map changes, counter resets.
 * Requires foundation/dist (npm --prefix foundation run build).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');
const FOUNDATION = path.join(REPO_ROOT, 'foundation');
const DIST = path.join(FOUNDATION, 'dist');
const EVIDENCE = path.join(REPO_ROOT, 'reports', 'phase-a1', 'browser', 'lifecycle.json');
const requireFoundation = createRequire(path.join(FOUNDATION, 'package.json'));
const requireHere = createRequire(import.meta.url);
const { chromium } = requireFoundation('playwright-core');
const { startStaticServer } = requireHere('./static-server.cjs');
const { findBrowser } = requireHere('../legacy/browser/cdp.js');

const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, status: ok ? 'PASS' : 'FAIL', detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  return ok;
};

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error('foundation/dist is missing; run npm --prefix foundation run build');
  const executablePath = process.env.TS_BROWSER_EXE || findBrowser();
  if (!executablePath) throw new Error('no Chrome/Edge found; set TS_BROWSER_EXE');
  const server = await startStaticServer(DIST);
  const browser = await chromium.launch({ executablePath, headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const report = () => page.evaluate(() => window.__TS_NATIVE__?.report() ?? null);
  const world = () => page.isVisible('.native-world-screen');
  const key = async (name) => {
    await page.keyboard.down(name);
    await page.waitForTimeout(175);
    await page.keyboard.up(name);
    await page.waitForTimeout(140);
  };
  const settle = async () => {
    for (let index = 0; index < 30; index += 1) {
      if (await world()) return true;
      if (!(await page.isVisible('.native-dialogue-screen'))) return false;
      await page.keyboard.press('Enter');
      await page.waitForTimeout(70);
    }
    return world();
  };
  const hud = () => page.textContent('.native-hud');
  try {
    await page.goto(`${server.origin}/`, { waitUntil: 'load', timeout: 30000 });
    await page.waitForSelector('.native-start', { state: 'visible', timeout: 20000 });
    const startOnce = async (name) => {
      await page.waitForSelector('.native-start', { state: 'visible', timeout: 8000 });
      await page.fill('.native-name', name);
      await page.click('.native-start');
      await page.waitForSelector('.native-dialogue-screen:not([hidden])', { timeout: 8000 });
      return settle();
    };
    check('first start reaches Home', await startOnce('Lifecycle 0'));

    let cycles = 1;
    for (let cycle = 1; cycle < 10; cycle += 1) {
      await page.click('[data-action="returnTitle"]');
      const ok = await startOnce(`Lifecycle ${cycle}`);
      if (!ok) break;
      cycles += 1;
    }
    check('ten start/return cycles reach a playable world', cycles === 10, { cycles });
    const afterCycles = await report();
    check(
      'cycles keep one session, one writer and one subscription',
      afterCycles.counters.sessions === 1 &&
        afterCycles.counters.saveWriters === 1 &&
        afterCycles.counters.viewSubscriptions === 1,
      afterCycles.counters,
    );

    let mapChanges = 0;
    let atHome = true;
    for (let index = 0; index < 20; index += 1) {
      const wantHome = !atHome;
      const pattern = wantHome ? /Your Room/ : /Town Square/;
      for (let tries = 0; tries < 4; tries += 1) {
        const text = (await hud()) ?? '';
        if (pattern.test(text)) break;
        await key(wantHome ? 'ArrowUp' : 'ArrowDown');
      }
      const arrived = pattern.test((await hud()) ?? '');
      if (arrived) {
        mapChanges += 1;
        atHome = wantHome;
      }
    }
    check('twenty authored Home/Town Square changes land on the target map', mapChanges === 20, { mapChanges });
    const final = await report();
    check(
      'map changes leave one session, one writer, one frame loop and zero timers',
      final.counters.sessions === 1 &&
        final.counters.saveWriters === 1 &&
        final.counters.viewSubscriptions === 1 &&
        final.counters.animationFrames <= 1 &&
        final.counters.timers === 0,
      final.counters,
    );
    check('the lifecycle run has no page errors', errors.length === 0, errors);
    const evidence = {
      schemaVersion: 1,
      milestone: 'A1.06',
      generatedAt: new Date().toISOString(),
      cycles,
      mapChanges,
      counters: final.counters,
      revision: final.revision,
      checks,
      errors,
    };
    fs.mkdirSync(path.dirname(EVIDENCE), { recursive: true });
    fs.writeFileSync(EVIDENCE, `${JSON.stringify(evidence, null, 2)}\n`);
    const ok = checks.every((entry) => entry.status === 'PASS');
    console.log(`\nLifecycle: ${ok ? 'PASS' : 'FAIL'} (${checks.length} checks)`);
    return ok ? 0 : 1;
  } finally {
    await browser.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(error && error.stack ? error.stack : String(error));
    process.exit(1);
  },
);
