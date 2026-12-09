#!/usr/bin/env node
'use strict';

/*
 * browser-shell.cjs — real-browser verification for the R01 compatibility shell.
 *
 * What this proves, with the installed Chrome for Testing (no npm browser
 * dependency):
 *   - the shell loads the same-origin legacy artifact from its own route and the
 *     real legacy boot reaches the title screen;
 *   - the shell status mirror updates from the live legacy runtime;
 *   - keyboard input reaches the iframe only when it is focused, and shell chrome
 *     focus cannot trigger gameplay;
 *   - "Reload runtime" creates a fresh iframe, re-binds the bridge and returns
 *     focus to the game;
 *   - localStorage writes come only from the legacy Save API; shell actions do
 *     not write gameplay state;
 *   - the embedded artifact is the approved working source (Tanaka likes
 *     green_tea; no undefined `knee_pity` scar alternative) and its bytes match
 *     the generated manifest.
 *
 * Usage:
 *   npm --prefix foundation run build
 *   node tests/integration/browser-shell.cjs
 *
 * Requires foundation/dist (built shell) and the cached Chrome/Edge. Set
 * TS_BROWSER_EXE to override the browser executable. Writes evidence under
 * reports/phase-a/r01/bridge/.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { startStaticServer } = require('./static-server.cjs');
const { launchBrowser } = require('../legacy/browser/cdp.js');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const DIST = path.join(REPO_ROOT, 'foundation', 'dist');
const EVIDENCE_DIR = path.join(REPO_ROOT, 'reports', 'phase-a', 'r01', 'bridge');

const CHECKS = [];
const RESULTS = {};
const CONSOLE = [];
const PAGE_ERRORS = [];
const REQUESTS = [];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function rel(file) {
  return path.relative(REPO_ROOT, file).split(path.sep).join('/');
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function record(name, ok, detail) {
  CHECKS.push({ name, status: ok ? 'PASS' : 'FAIL', detail });
  if (!ok) throw new Error(`check failed: ${name} — ${JSON.stringify(detail)}`);
}

class Page {
  constructor(cdp) {
    this.cdp = cdp;
  }

  async eval(expression) {
    const result = await this.cdp.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: false,
    });
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails;
      throw new Error(
        'evaluate failed: ' +
          (detail.exception?.description || detail.text || 'unknown'),
      );
    }
    return result.result.value;
  }

  async waitFor(expression, timeoutMs, label) {
    const started = Date.now();
    let last;
    while (Date.now() - started < timeoutMs) {
      try {
        const value = await this.eval(expression);
        if (value) return value;
      } catch (error) {
        last = error;
      }
      await sleep(100);
    }
    throw new Error(`timeout waiting for ${label}${last ? `: ${last.message}` : ''}`);
  }

  async key(code, key, virtualKeyCode) {
    const base = {
      code,
      key,
      windowsVirtualKeyCode: virtualKeyCode,
      nativeVirtualKeyCode: virtualKeyCode,
    };
    await this.cdp.send('Input.dispatchKeyEvent', { ...base, type: 'keyDown' });
    await this.cdp.send('Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
    await sleep(120);
  }

  async clickAt(x, y) {
    const base = { x, y, button: 'left', clickCount: 1 };
    await this.cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x,
      y,
      button: 'none',
      clickCount: 0,
    });
    await this.cdp.send('Input.dispatchMouseEvent', { ...base, type: 'mousePressed', buttons: 1 });
    await this.cdp.send('Input.dispatchMouseEvent', { ...base, type: 'mouseReleased', buttons: 0 });
    await sleep(120);
  }

  async clickIframeCenter() {
    const rect = await this.eval(`(() => {
      const f = document.querySelector('iframe.shell-frame');
      if (!f) return null;
      const r = f.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!rect) throw new Error('iframe not found');
    await this.clickAt(rect.x, rect.y);
  }

  async screenshot(file) {
    const shot = await this.cdp.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    });
    ensureDir(path.dirname(file));
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    return { path: rel(file), bytes: fs.statSync(file).size };
  }
}

function frame(expression) {
  return `(() => {
    const f = document.querySelector('iframe.shell-frame');
    if (!f || !f.contentWindow) return null;
    const w = f.contentWindow;
    return (${expression});
  })()`;
}

function shellStatus() {
  return `(() => {
    const el = document.querySelector('.shell-status');
    return el ? { text: el.textContent.replace(/\\s+/g, ' ').trim(), phase: el.dataset.phase, tone: el.dataset.tone } : null;
  })()`;
}

async function waitStatus(page, match, label) {
  const started = Date.now();
  let status;
  while (Date.now() - started < 10000) {
    status = await page.eval(shellStatus());
    if (status && match(status.text)) return status;
    await sleep(150);
  }
  throw new Error(`timeout waiting for shell status ${label}; last=${JSON.stringify(status)}`);
}

async function advanceIntro(page) {
  for (let i = 0; i < 16; i += 1) {
    const hasDialogue = await page.eval(
      frame(`!!w.document.querySelector('.dlg')`),
    );
    if (!hasDialogue) return i;
    await page.key('Enter', 'Enter', 13);
    await sleep(220);
  }
  throw new Error('intro dialogue did not close after 16 presses');
}

async function run() {
  ensureDir(EVIDENCE_DIR);

  const artifact = path.join(DIST, 'legacy', 'artifact.html');
  const manifestFile = path.join(DIST, 'legacy', 'artifact.manifest.json');
  if (!fs.existsSync(path.join(DIST, 'index.html')) || !fs.existsSync(artifact)) {
    throw new Error(
      'foundation/dist is missing the built shell or artifact. Run: npm --prefix foundation run build',
    );
  }
  if (!fs.existsSync(manifestFile)) throw new Error('artifact manifest missing from dist');
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  const artifactSha = sha256File(artifact);
  record('artifact bytes match generated manifest', artifactSha === manifest.artifact.sha256, {
    sha256: artifactSha,
    expected: manifest.artifact.sha256,
    bytes: fs.statSync(artifact).size,
  });
  record('approved working data aggregate', manifest.sources.data.aggregateSha256 === 'e8a413a6778ac1a656a771b5f70b6f9d0da1d82f8a3969473ac889564d506f9e', {
    aggregate: manifest.sources.data.aggregateSha256,
  });

  const server = await startStaticServer(DIST);
  let browser = null;
  try {
    browser = await launchBrowser({ width: 1280, height: 900 });
    const cdp = browser.cdp;
    const page = new Page(cdp);

    cdp.on('Runtime.consoleAPICalled', (event) => {
      const text = (event.args || [])
        .map((arg) => (arg.value !== undefined ? String(arg.value) : arg.description || ''))
        .join(' ');
      CONSOLE.push({ type: event.type, text: text.slice(0, 500) });
    });
    cdp.on('Runtime.exceptionThrown', (event) => {
      PAGE_ERRORS.push({
        kind: 'exception',
        text: String(
          event.exceptionDetails?.exception?.description ||
            event.exceptionDetails?.text ||
            'unknown',
        ).slice(0, 800),
      });
    });
    cdp.on('Log.entryAdded', (event) => {
      const entry = event.entry || {};
      if (entry.level === 'error') {
        CONSOLE.push({ type: 'log-error', text: String(entry.text || '').slice(0, 500) });
      }
    });
    cdp.on('Network.requestWillBeSent', (event) => {
      REQUESTS.push({ url: event.request.url, type: event.type });
    });

    await Promise.all([
      cdp.send('Page.enable'),
      cdp.send('Runtime.enable'),
      cdp.send('Log.enable'),
      cdp.send('Network.enable'),
    ]);

    // Instrument storage before any document runs: only legacy Save should write.
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const probe = { setItem: 0, keys: [] };
        window.__shellStorageProbe = probe;
        const original = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          try { probe.setItem += 1; probe.keys.push(String(key)); } catch (e) {}
          return original.call(this, key, value);
        };
      })();`,
    });

    const loaded = cdp.waitForEvent('Page.loadEventFired', null, 30000).catch(() => null);
    // Legacy is an explicit, isolated route; `/` is the native build.
    await cdp.send('Page.navigate', { url: `${server.origin}/?mode=legacy` });
    await loaded;

    const ready = await page.waitFor(
      frame(`!!(w.TS && w.TS.Game && w.document.querySelector('.title-screen') && !w.document.getElementById('boot'))`),
      30000,
      'legacy title inside the shell',
    );
    record('legacy artifact boots inside the same-origin frame', ready === true, {});

    const shell = await page.eval(`(() => {
      const bar = document.querySelector('.shell-bar');
      const frame = document.querySelector('iframe.shell-frame');
      const overlay = document.querySelector('.shell-overlay');
      return {
        hasBar: !!bar,
        title: document.querySelector('.shell-title')?.textContent || null,
        overlayHidden: overlay ? overlay.hidden : null,
        frame: frame ? {
          src: frame.getAttribute('src'),
          origin: frame.contentWindow.location.origin,
          topOrigin: location.origin,
          focused: document.activeElement === frame,
        } : null,
      };
    })()`);
    record(
      'shell chrome renders and iframe is same-origin',
      shell.hasBar &&
        shell.title === 'Three Seasons: One Summer' &&
        shell.frame !== null &&
        shell.frame.origin === shell.frame.topOrigin,
      shell,
    );
    record('shell focuses the game frame after ready', shell.frame && shell.frame.focused === true, shell.frame);

    const approved = await page.eval(
      frame(`(() => ({
        tanaka: (w.TS.Data.villagers.tanaka || {}).likes || null,
        booth: JSON.stringify(w.TS.Data.villagers).includes('patron') ? w.TS.Data.villagers.patron.likes : null,
        endings: JSON.stringify(w.TS.Data.endings),
        records: Object.keys(w.TS.Data.raw || w.TS.Data || {}).length,
      }))()`),
    );
    record(
      'embedded data is the approved working source',
      Array.isArray(approved.tanaka) &&
        approved.tanaka.includes('green_tea') &&
        !approved.endings.includes('knee_pity') &&
        !approved.endings.includes('kaito_doubt'),
      approved,
    );

    let status = await waitStatus(page, (text) => /Title screen/i.test(text), 'title');
    record('shell status mirrors title screen', status.tone === 'ready', status);

    // New Game via real keyboard input in the focused iframe.
    await page.key('Enter', 'Enter', 13);
    await page.waitFor(frame(`!!w.document.querySelector('.name-screen')`), 8000, 'name screen');
    await page.key('Enter', 'Enter', 13);
    await page.waitFor(frame(`w.TS.UI.mode === 'game'`), 10000, 'game mode');
    await page.waitFor(frame(`!!w.document.querySelector('.dlg')`), 8000, 'intro dialogue');
    const introPresses = await advanceIntro(page);
    await page.waitFor(
      frame(`w.TS.UI.mode === 'game' && !w.document.querySelector('.dlg') && !!w.document.querySelector('.hud:not(.hidden)')`),
      10000,
      'intro closed and HUD visible',
    );
    const started = await page.eval(
      frame(`(() => ({
        playerName: w.TS.GameState.playerName,
        day: w.TS.GameState.day,
        slot: w.TS.GameState.slot,
        place: w.TS.GameState.location.map,
        playSlots: w.TS.GameState.playSlots,
        mode: w.TS.UI.mode,
      }))()`),
    );
    record(
      'new game is playable through the embedded artifact',
      started && started.mode === 'game' && started.day === 1 && started.place === 'home',
      { ...started, introPresses },
    );

    status = await waitStatus(page, (text) => /Exploring/i.test(text) && /Day 1/i.test(text), 'exploration mirror');
    record('shell status mirrors exploration state', status.tone === 'ready', status);

    // Input lifecycle: shell focus must not deliver gameplay keys to the frame.
    await page.eval(`document.querySelector('.shell-button:not(:disabled)').focus()`);
    const shellFocus = await page.eval(`document.activeElement?.className || ''`);
    await page.key('Escape', 'Escape', 27);
    await sleep(400);
    const phoneWhileShellFocused = await page.eval(frame(`!!w.document.querySelector('.phone-screen')`));
    record(
      'gameplay keys do not leak while shell chrome is focused',
      shellFocus.includes('shell-button') && phoneWhileShellFocused === false,
      { focused: shellFocus, phoneOpened: phoneWhileShellFocused },
    );

    await page.clickIframeCenter();
    const iframeFocused = await page.eval(`document.activeElement === document.querySelector('iframe.shell-frame')`);
    await page.key('Escape', 'Escape', 27);
    await page.waitFor(frame(`!!w.document.querySelector('.phone-screen')`), 5000, 'phone opened');
    record('gameplay keys reach the focused iframe', iframeFocused === true, { iframeFocused });
    await page.key('Escape', 'Escape', 27);
    await page.waitFor(frame(`!w.document.querySelector('.phone-screen')`), 5000, 'phone closed');

    // Storage baseline is taken after the legacy boot (which writes its own
    // settings keys). Shell actions must not add anything on top of it.
    const writesBaseline = await page.eval(frame(`w.__shellStorageProbe`));

    // Fullscreen is a visual shell action; state and storage must not change.
    const beforeFullscreen = await page.eval(
      frame(`JSON.stringify({ p: w.TS.GameState.playerName, d: w.TS.GameState.day, l: w.TS.GameState.location, r: w.TS.GameState.rng.s })`),
    );
    await page.eval(`document.querySelectorAll('.shell-button')[1].click()`);
    await sleep(600);
    if (await page.eval(`!!document.fullscreenElement`)) {
      await page.eval(`document.exitFullscreen().catch(() => {})`);
      await sleep(300);
    }
    const afterFullscreen = await page.eval(
      frame(`JSON.stringify({ p: w.TS.GameState.playerName, d: w.TS.GameState.day, l: w.TS.GameState.location, r: w.TS.GameState.rng.s })`),
    );
    record('fullscreen does not change gameplay state', beforeFullscreen === afterFullscreen, {
      beforeFullscreen,
      afterFullscreen,
    });

    const writesAfterShellActions = await page.eval(frame(`w.__shellStorageProbe`));
    record(
      'shell chrome actions write no storage',
      writesAfterShellActions &&
        writesBaseline &&
        writesAfterShellActions.setItem === writesBaseline.setItem,
      { writesBaseline, writesAfterShellActions },
    );

    // The legacy Save API is the only gameplay writer; it adds exactly one slot key.
    const saveResult = await page.eval(frame(`w.TS.Save.save(1)`));
    await sleep(300);
    const writesAfterSave = await page.eval(frame(`w.__shellStorageProbe`));
    const saveKey = writesAfterSave?.keys?.[writesAfterSave.keys.length - 1] || null;
    record(
      'legacy Save API is the only gameplay storage writer',
      saveResult === true &&
        writesAfterSave &&
        writesBaseline &&
        writesAfterSave.setItem === writesBaseline.setItem + 1 &&
        saveKey === 'threeSeasons.save.1',
      { writesBaseline, writesAfterSave, saveKey },
    );

    // Reload the runtime: fresh iframe, bridge re-binds, focus returns to the game,
    // save data survives and the title offers Continue.
    const artifactRequestsBefore = server.requests.filter((r) => r.path === '/legacy/artifact.html').length;
    await page.eval(`document.querySelector('.shell-button').click()`); // first action button = Reload runtime
    await page.waitFor(
      frame(`!!(w.TS && w.TS.Game && w.document.querySelector('.title-screen') && !w.document.getElementById('boot'))`),
      30000,
      'legacy title after reload',
    );
    const reloaded = await page.eval(`(() => {
      const f = document.querySelector('iframe.shell-frame');
      return {
        focused: document.activeElement === f,
        origin: f.contentWindow.location.origin,
        topOrigin: location.origin,
        titleRows: Array.from(f.contentDocument.querySelectorAll('.title-screen .row .rlabel')).map((e) => e.textContent),
        storage: f.contentWindow.__shellStorageProbe,
        day: f.contentWindow.TS.GameState.day,
        mode: f.contentWindow.TS.UI.mode,
      };
    })()`);
    const artifactRequestsAfter = server.requests.filter((r) => r.path === '/legacy/artifact.html').length;
    record(
      'reload boots a fresh same-origin runtime and refocuses it',
      reloaded.focused === true && reloaded.origin === reloaded.topOrigin && reloaded.mode !== 'game',
      reloaded,
    );
    record(
      'reload fetched the artifact again and did not duplicate saves',
      artifactRequestsAfter === artifactRequestsBefore + 1 &&
        reloaded.storage &&
        !reloaded.storage.keys.some((key) => key.startsWith('threeSeasons.save.')),
      { artifactRequestsBefore, artifactRequestsAfter, storage: reloaded.storage },
    );
    status = await waitStatus(page, (text) => /Title screen/i.test(text), 'title after reload');
    record('shell status mirrors reloaded title', status.tone === 'ready', status);

    // Continue through the save created by the legacy Save API.
    const hasContinue = reloaded.titleRows.some((label) => /continue|tiếp tục/i.test(label));
    if (hasContinue) {
      await page.eval(`document.querySelector('iframe.shell-frame').focus()`);
      await page.key('ArrowDown', 'ArrowDown', 40);
      await page.key('Enter', 'Enter', 13);
      await page.waitFor(frame(`w.TS.UI.mode === 'game'`), 10000, 'continued game');
      const continued = await page.eval(
        frame(`({ day: w.TS.GameState.day, place: w.TS.GameState.location.map, name: w.TS.GameState.playerName })`),
      );
      record(
        'continued playthrough survives the shell reload',
        continued && continued.day === 1 && continued.place === 'home',
        continued,
      );
    } else {
      record('title offers Continue after the legacy save', false, reloaded.titleRows);
    }

    const shot = await page.screenshot(path.join(EVIDENCE_DIR, 'shell-exploration.png'));
    RESULTS.screenshot = shot;

    const sameOriginRequests = REQUESTS.filter((request) => {
      try {
        const url = new URL(request.url);
        return url.origin === server.origin;
      } catch {
        return request.url.startsWith('data:');
      }
    });
    const externalRequests = REQUESTS.filter((request) => {
      if (request.url.startsWith('data:') || request.url.startsWith('about:')) return false;
      try {
        return new URL(request.url).origin !== server.origin;
      } catch {
        return false;
      }
    });
    record('no external runtime requests', externalRequests.length === 0, {
      externalRequests: externalRequests.slice(0, 10),
      sameOriginRequests: sameOriginRequests.length,
    });

    const blockingErrors = [...PAGE_ERRORS, ...CONSOLE.filter((entry) => entry.type === 'error' || entry.type === 'log-error')].filter(
      (entry) => !/AudioContext was not allowed to start/i.test(entry.text),
    );
    record('no page errors or console errors', blockingErrors.length === 0, {
      pageErrors: PAGE_ERRORS,
      consoleErrors: blockingErrors,
    });

    RESULTS.console = CONSOLE.slice(0, 50);
    RESULTS.requests = REQUESTS.slice(0, 80);
    RESULTS.approvedData = approved;
    RESULTS.finalStatus = await page.eval(shellStatus());
    RESULTS.browser = {
      executable: browser.executablePath,
      version: browser.browserVersion,
      protocolVersion: browser.protocolVersion,
    };

    return 0;
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {
        // ignore
      }
    }
    await server.close();
    const evidence = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      status: CHECKS.every((check) => check.status === 'PASS') ? 'PASS' : 'FAIL',
      shell: {
        dist: rel(DIST),
        artifactSha256: artifactSha,
        artifactBytes: fs.statSync(artifact).size,
      },
      checks: CHECKS,
      results: RESULTS,
      pageErrors: PAGE_ERRORS,
      console: CONSOLE.slice(0, 80),
      requests: REQUESTS.slice(0, 120),
      requestsServed: server.requests,
      note:
        'Checks are natural browser play through the compatibility shell. The artifact is a source composition generated by foundation/web/tools/build-legacy-artifact.mjs, not a hand-edited HTML file.',
    };
    ensureDir(EVIDENCE_DIR);
    fs.writeFileSync(path.join(EVIDENCE_DIR, 'browser-shell.json'), JSON.stringify(evidence, null, 2) + '\n', 'utf8');
    const phaseA1Dir = path.join(REPO_ROOT, 'reports', 'phase-a1', 'browser');
    ensureDir(phaseA1Dir);
    fs.writeFileSync(
      path.join(phaseA1Dir, 'legacy-e2e.json'),
      JSON.stringify(
        {
          schemaVersion: 1,
          milestone: 'A1.06',
          generatedAt: evidence.generatedAt,
          route: '/?mode=legacy',
          status: evidence.status,
          checks: CHECKS,
          pageErrors: PAGE_ERRORS,
          requestsServed: server.requests,
          source: 'reports/phase-a/r01/bridge/browser-shell.json',
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(EVIDENCE_DIR, 'browser-shell.md'),
      [
        '# Compatibility shell browser verification',
        '',
        `Generated: ${evidence.generatedAt}`,
        '',
        `Status: **${evidence.status}**`,
        '',
        '| Check | Result | Detail |',
        '| --- | --- | --- |',
        ...CHECKS.map(
          (check) =>
            `| ${check.name} | ${check.status} | \`${JSON.stringify(check.detail).replace(/\|/g, '\\|').slice(0, 300)}\` |`,
        ),
        '',
        'Screenshot: `shell-exploration.png` (if captured).',
        '',
      ].join('\n'),
      'utf8',
    );
  }
}

run().then(
  (code) => {
    console.log(
      CHECKS.map((check) => `${check.status} ${check.name}`).join('\n') +
        `\n\nEvidence: ${rel(path.join(EVIDENCE_DIR, 'browser-shell.json'))}`,
    );
    process.exitCode = code;
  },
  (error) => {
    console.error(error.stack || error.message);
    if (CHECKS.length > 0) {
      console.error(CHECKS.map((check) => `${check.status} ${check.name}`).join('\n'));
    }
    process.exitCode = 1;
  },
);
