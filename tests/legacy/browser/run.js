'use strict';

/*
 * R00.04 browser oracle for the legacy single-file build.
 *
 * Command:
 *   node tests/legacy/browser/run.js --artifact=all
 *
 * It first verifies the artifact file's size and SHA-256 against the committed
 * oracle pin (tests/legacy/browser/artifacts.provenance.json) and the R00
 * provenance records, and refuses to launch a browser on a mismatch. It then
 * serves the artifact byte-for-byte over 127.0.0.1, launches the installed
 * Chrome/Edge headless (no GUI, no downloaded engine), then drives the real UI:
 * title -> New Game -> name entry -> intro -> HUD -> keyboard movement -> hotspot
 * interaction -> cooking minigame (opened, skipped, result observed) -> save ->
 * reload -> Continue.
 *
 * A draw probe counts which renderer actually completed each world frame, so a
 * run-time 3D failure that falls back to the first-person or flat canvas is
 * recorded as observed, not inferred from settings.
 *
 * A minigame check only passes when the overlay opened, the in-game Skip control
 * resolved it, the result line was observed, and the run returned to the world.
 *
 * Console, page errors, network requests, renderer state, resolution and
 * screenshots are captured. Every check states whether it was exercised through
 * natural play, fixture/setup, or left unsupported.
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startArtifactServer } = require('./server');
const { launchBrowser } = require('./cdp');
const { loadProvenance, verifyArtifact } = require('./provenance');
const { installDrawProbe, summarizeDrawProbe, summarizeRenderer, mergeDrawProbes } = require('./draw-path');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const DEFAULT_EVIDENCE_DIR = path.join(REPO_ROOT, 'reports', 'phase-a', 'r00', 'evidence', 'browser');
const DEFAULT_SCREENSHOT_DIR = path.join(REPO_ROOT, 'screenshots', 'browser');

const ARTIFACTS = {
  index: {
    id: 'index-v2',
    label: 'Current source-build artifact (V2, 69-record bundle)',
    path: 'index.html',
    records: 69,
  },
  supplied: {
    id: 'supplied-v2',
    label: 'Supplied single-file artifact, older build (V2, 69-record bundle)',
    path: 'Three Seasons_ One Summer.html',
    records: 69,
  },
  pre_overhaul: {
    id: 'pre-overhaul-v1',
    label: 'Historical pre-overhaul snapshot (V1, 48-record bundle)',
    path: 'Three Seasons_ One Summer.html.pre_overhaul_bak',
    records: 48,
  },
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseArgs(argv) {
  const out = { artifact: 'all' };
  for (const arg of argv.slice(2)) {
    const m = /^--([^=]+)=(.*)$/.exec(arg);
    if (m) out[m[1]] = m[2];
    else if (arg.startsWith('--')) out[arg.slice(2)] = true;
  }
  return out;
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function rel(file) {
  return path.relative(REPO_ROOT, file).split(path.sep).join('/');
}

function redactPath(value) {
  const home = os.homedir();
  return String(value || '').split(home).join('~').split(home.replace(/\\/g, '/')).join('~');
}

function cleanUrl(url) {
  if (/^data:/.test(url)) {
    const comma = url.indexOf(',');
    return url.slice(0, Math.min(comma + 1, 80)) + '...[data URL, ' + url.length + ' chars]';
  }
  return url.length > 400 ? url.slice(0, 400) + '...[truncated ' + url.length + ' chars]' : url;
}

function isExternalHttp(url) {
  try {
    const u = new URL(url);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname !== '127.0.0.1' && u.hostname !== 'localhost';
  } catch (e) { return false; }
}

function argText(a) {
  if (!a) return '';
  if (Object.prototype.hasOwnProperty.call(a, 'value')) {
    if (typeof a.value === 'string') return a.value;
    try { return JSON.stringify(a.value); } catch (e) { return String(a.value); }
  }
  if (a.unserializableValue) return String(a.unserializableValue);
  if (a.description) return a.description;
  return a.type || '';
}

class UI {
  constructor(cdp) {
    this.cdp = cdp;
    this.pageErrors = [];
    this.console = [];
    this.logEntries = [];
    this.network = [];
    this.networkById = new Map();
    this.phase = 'boot';
    this.installed = false;
    this.inputEvents = [];
  }

  async enableCapture() {
    if (this.installed) return;
    this.installed = true;
    const { cdp } = this;
    cdp.on('Runtime.exceptionThrown', (p) => {
      const d = p.exceptionDetails || {};
      this.pageErrors.push({
        phase: this.phase,
        text: d.text || '',
        url: d.url || '',
        lineNumber: d.lineNumber,
        columnNumber: d.columnNumber,
        exception: d.exception ? (d.exception.description || argText(d.exception)) : '',
        stack: (d.stackTrace && d.stackTrace.callFrames || []).slice(0, 8).map((f) => ({
          functionName: f.functionName,
          url: f.url,
          lineNumber: f.lineNumber,
          columnNumber: f.columnNumber,
        })),
      });
    });
    cdp.on('Runtime.consoleAPICalled', (p) => {
      this.console.push({
        phase: this.phase,
        type: p.type,
        text: (p.args || []).map(argText).join(' '),
        url: p.stackTrace && p.stackTrace.callFrames && p.stackTrace.callFrames[0] ? p.stackTrace.callFrames[0].url : '',
        lineNumber: p.stackTrace && p.stackTrace.callFrames && p.stackTrace.callFrames[0] ? p.stackTrace.callFrames[0].lineNumber : undefined,
      });
    });
    cdp.on('Log.entryAdded', (p) => {
      const e = p.entry || {};
      this.logEntries.push({
        phase: this.phase,
        source: e.source,
        level: e.level,
        text: e.text,
        url: e.url,
        lineNumber: e.lineNumber,
      });
    });
    cdp.on('Network.requestWillBeSent', (p) => {
      const rec = {
        phase: this.phase,
        requestId: p.requestId,
        url: cleanUrl(p.request.url),
        urlScheme: /^data:/.test(p.request.url) ? 'data' : (() => { try { return new URL(p.request.url).protocol; } catch (e) { return 'unknown'; } })(),
        urlChars: p.request.url.length,
        method: p.request.method,
        type: p.type,
        at: new Date().toISOString(),
        status: null,
        mimeType: null,
        fromCache: null,
        failure: null,
      };
      this.network.push(rec);
      this.networkById.set(p.requestId, rec);
    });
    cdp.on('Network.responseReceived', (p) => {
      const rec = this.networkById.get(p.requestId);
      if (!rec) return;
      rec.status = p.response.status;
      rec.mimeType = p.response.mimeType;
      rec.fromCache = p.response.fromDiskCache || p.response.fromServiceWorker || false;
    });
    cdp.on('Network.loadingFailed', (p) => {
      const rec = this.networkById.get(p.requestId);
      if (!rec) return;
      rec.failure = p.errorText || 'loadingFailed';
      rec.canceled = !!p.canceled;
    });

    await Promise.all([
      cdp.send('Page.enable'),
      cdp.send('Runtime.enable'),
      cdp.send('Log.enable'),
      cdp.send('Network.enable'),
    ]);
  }

  async eval(expression, awaitPromise = false) {
    const r = await this.cdp.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
      userGesture: false,
    });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error('evaluate failed: ' + (d.exception && d.exception.description || d.text || 'unknown'));
    }
    return r.result.value;
  }

  async waitFor(expression, timeoutMs = 15000, label = expression) {
    const started = Date.now();
    let lastError = null;
    while (Date.now() - started < timeoutMs) {
      try {
        if (await this.eval(expression)) return true;
      } catch (e) { lastError = e; }
      await sleep(100);
    }
    throw new Error('timeout waiting for ' + label + (lastError ? ': ' + lastError.message : ''));
  }

  async rect(selector, index = 0) {
    const expr = `(() => {
      const els = document.querySelectorAll(${JSON.stringify(selector)});
      const el = els[${index < 0 ? 'els.length + ' + index : index}];
      if (!el) return null;
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        x: r.x + r.width / 2, y: r.y + r.height / 2,
        left: r.left, top: r.top, width: r.width, height: r.height,
        visible: r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden',
        text: String(el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 500),
      };
    })()`;
    return this.eval(expr);
  }

  async click(selector, index = 0) {
    const r = await this.rect(selector, index);
    if (!r) throw new Error('click target not found: ' + selector + '[' + index + ']');
    if (!r.visible) throw new Error('click target not visible: ' + selector + '[' + index + '] "' + r.text + '"');
    this.inputEvents.push({ kind: 'click', selector, index, x: r.x, y: r.y, text: r.text });
    await this.clickAt(r.x, r.y);
    return r;
  }

  async clickAt(x, y) {
    const base = { x, y, button: 'left', clickCount: 1 };
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 });
    await this.cdp.send('Input.dispatchMouseEvent', Object.assign({ type: 'mousePressed', buttons: 1 }, base));
    await this.cdp.send('Input.dispatchMouseEvent', Object.assign({ type: 'mouseReleased', buttons: 0 }, base));
  }

  async key(code, key, windowsVirtualKeyCode, options = {}) {
    this.inputEvents.push({ kind: 'key', code, key, modifiers: options.modifiers || 0 });
    const base = {
      code,
      key,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode,
      modifiers: options.modifiers || 0,
      autoRepeat: false,
    };
    if (options.text !== undefined) base.text = options.text;
    base.type = 'keyDown';
    await this.cdp.send('Input.dispatchKeyEvent', base);
    base.type = 'keyUp';
    delete base.text;
    await this.cdp.send('Input.dispatchKeyEvent', base);
  }

  async holdKey(code, key, windowsVirtualKeyCode, ms) {
    this.inputEvents.push({ kind: 'hold', code, key, ms });
    const base = { code, key, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode };
    await this.cdp.send('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown' }, base));
    await sleep(ms);
    await this.cdp.send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, base));
    await sleep(250);
  }

  async insertText(text) {
    this.inputEvents.push({ kind: 'insertText', text, chars: text.length });
    await this.cdp.send('Input.insertText', { text });
  }

  async screenshot(file) {
    const shot = await this.cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    ensureDir(path.dirname(file));
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    return { path: rel(file), bytes: fs.statSync(file).size };
  }
}

async function navigate(ui, url, timeoutMs) {
  const loaded = ui.cdp.waitForEvent('Page.loadEventFired', null, timeoutMs).catch(() => null);
  await ui.cdp.send('Page.navigate', { url });
  await loaded;
  await ui.waitFor('document.readyState === "complete"', timeoutMs, 'document complete');
}

async function state(ui) {
  return ui.eval(`(() => {
    if (!window.TS || !window.TS.GameState) return null;
    const g = TS.GameState;
    const f = TS.World && TS.World.focus;
    return {
      mode: TS.UI && TS.UI.mode,
      stack: TS.UI ? TS.UI.stack.map((s) => s.isDialogue ? 'dialogue' : s.isPhone ? 'phone' : s.isTitle ? 'title' : (s.el && s.el.className) || 'screen') : [],
      playerName: g.playerName, day: g.day, slot: g.slot, money: g.money,
      stats: Object.assign({}, g.stats),
      location: Object.assign({}, g.location),
      inventory: Object.assign({}, g.inventory),
      flags: Object.keys(g.flags || {}).length,
      journal: (g.journal || []).length,
      photos: (g.photos || []).length,
      collected: Object.keys(g.collected || {}).length,
      playSlots: g.playSlots,
      focus: f ? {
        type: f.type,
        id: f.type === 'hotspot' ? f.hs && f.hs.id : f.id,
        label: TS.World.focusLabel(f),
      } : null,
      worldActive: TS.UI ? TS.UI.isWorldActive() : null,
    };
  })()`);
}

async function photoState(ui) {
  return ui.eval(`(() => {
    if (!window.TS || !TS.GameState) return null;
    const g = TS.GameState;
    const list = Array.isArray(g.photos) ? g.photos : [];
    const last = list.length ? list[list.length - 1] : null;
    return {
      hasPhotoApi: !!(TS.Photo && typeof TS.Photo.snap === 'function'),
      canSnap: !!(TS.Photo && TS.Photo.canSnap && TS.Photo.canSnap()),
      count: list.length,
      last: last ? {
        id: last.id, day: last.day, slot: last.slot, map: last.map, place: last.place, who: last.who || null,
        imgPrefix: String(last.img || '').slice(0, 24), imgChars: String(last.img || '').length,
      } : null,
    };
  })()`);
}

/** Decode a stored album thumbnail in the page and characterise its pixels. */
async function photoImageStats(ui, id) {
  return ui.eval(`(async () => {
    const ph = ((TS.GameState && TS.GameState.photos) || []).find((p) => p.id === ${JSON.stringify(id)});
    if (!ph) return { ok: false, error: 'photo missing from GameState' };
    const src = String(ph.img || '');
    const mime = src.slice(5, src.indexOf(';'));
    const img = new Image();
    const decoded = await new Promise((resolve) => {
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
      img.src = src;
    });
    if (!decoded) return { ok: false, error: 'data URL did not decode', imgChars: src.length, mime };
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, c.width, c.height).data;
    const buckets = new Set();
    let luma = 0, dark = 0, n = 0;
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i], g2 = px[i + 1], b = px[i + 2];
      luma += (r + g2 + b) / 3;
      if ((r + g2 + b) / 3 < 8) dark++;
      if (buckets.size < 4096) buckets.add((r >> 3) + '/' + (g2 >> 3) + '/' + (b >> 3));
      n++;
    }
    return {
      ok: true, mime, width: c.width, height: c.height, imgChars: src.length,
      uniqueColorBuckets: buckets.size, meanLuma: +(luma / n).toFixed(2), darkRatio: +(dark / n).toFixed(4),
      uniform: buckets.size <= 2,
    };
  })()`, true);
}

/** SHA-256 of the stored data URL, so a restore can be compared byte for byte. */
async function photoSignature(ui, id) {
  return ui.eval(`(async () => {
    const ph = ((TS.GameState && TS.GameState.photos) || []).find((p) => p.id === ${JSON.stringify(id)});
    if (!ph) return null;
    const src = String(ph.img || '');
    let sha256 = null;
    try {
      if (window.crypto && crypto.subtle && window.TextEncoder) {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(src));
        sha256 = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (e) { sha256 = null; }
    return { id: ph.id, imgChars: src.length, imgPrefix: src.slice(0, 24), sha256 };
  })()`, true);
}

async function albumSnapshot(ui) {
  return ui.eval(`(() => {
    const screen = TS.UI && TS.UI.top && TS.UI.top();
    const cards = Array.from(document.querySelectorAll('.phone-screen .agrid .acard'));
    const img = cards[0] ? cards[0].querySelector('img') : null;
    return {
      tabIndex: screen && screen.tabs ? screen.tabs.indexOf('album') : -1,
      title: String((document.querySelector('.phone-screen .phone-body .big') || {}).textContent || ''),
      cards: cards.length,
      captions: cards.slice(0, 3).map((c) => String((c.querySelector('.acap') || {}).textContent || '')),
      firstImage: img ? { srcPrefix: String(img.src).slice(0, 24), complete: img.complete, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight } : null,
    };
  })()`);
}

async function installInputProbe(ui) {
  await ui.eval(`(() => {
    if (window.__tsInputProbe) return true;
    const log = (window.__tsInputProbe = []);
    const record = (e) => {
      if (log.length >= 800) return;
      const t = e.target || {};
      log.push({
        type: e.type,
        key: e.key === undefined ? null : String(e.key),
        code: e.code === undefined ? null : String(e.code),
        isTrusted: e.isTrusted === true,
        target: String(t.className || t.tagName || '').slice(0, 60),
        at: Date.now(),
      });
    };
    // Keyboard, pointer, click and text-entry events: the probe only listens,
    // it never dispatches anything itself.
    ['keydown', 'keyup', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'beforeinput', 'input']
      .forEach((type) => window.addEventListener(type, record, true));
    return true;
  })()`);
}

/** What the page itself saw: trusted or scripted, and which key. */
async function inputProbe(ui) {
  return ui.eval(`(() => {
    const log = window.__tsInputProbe || [];
    const keys = log.filter((e) => e.type === 'keydown');
    const pointers = log.filter((e) => e.type === 'pointerdown' || e.type === 'mousedown');
    const trusted = log.filter((e) => e.isTrusted).length;
    const byType = {};
    const untrusted = [];
    for (const e of log) {
      const row = byType[e.type] || (byType[e.type] = { total: 0, trusted: 0 });
      row.total++;
      if (e.isTrusted) row.trusted++;
      else if (untrusted.length < 10) untrusted.push(e);
    }
    return {
      total: log.length,
      keydowns: keys.length,
      pointerdowns: pointers.length,
      trusted,
      untrusted: log.length - trusted,
      byType,
      untrustedSamples: untrusted,
      keyP: keys.slice().reverse().find((e) => e.code === 'KeyP') || null,
      recentKeys: keys.slice(-6),
    };
  })()`);
}

async function installPageDrawProbe(ui) {
  return ui.eval('(' + installDrawProbe.toString() + ')(window)');
}

async function readPageDrawProbe(ui) {
  const raw = await ui.eval('window.__tsDrawProbe || null');
  return summarizeDrawProbe(raw);
}

async function titleInfo(ui) {
  return ui.eval(`(() => {
    const menu = document.querySelector('.title-screen');
    return {
      title: (document.querySelector('.title-main') || {}).textContent || '',
      sub: (document.querySelector('.title-sub') || {}).textContent || '',
      labels: menu ? Array.from(menu.querySelectorAll('.row .rlabel')).map((e) => e.textContent.trim()) : [],
      rowCount: menu ? menu.querySelectorAll('.row').length : 0,
      bootText: (document.getElementById('boot') || {}).textContent || '',
      bodyClasses: document.body.className,
    };
  })()`);
}

async function environmentInfo(ui) {
  return ui.eval(`(() => {
    const s = (window.TS && TS.Audio && TS.Audio.settings) || {};
    const canvas = document.querySelector('canvas#game') || document.querySelector('canvas');
    const probeGl = (kind) => {
      try {
        const c = document.createElement('canvas');
        const gl = c.getContext(kind);
        if (!gl) return { ok: false };
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        const vendor = dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
        const version = gl.getParameter(gl.VERSION);
        const backend = /swiftshader|software/i.test(String(renderer)) ? 'swiftshader' : /llvmpipe|mesa/i.test(String(renderer)) ? 'mesa-software' : 'hardware-or-os';
        return { ok: true, renderer: String(renderer), vendor: String(vendor), version: String(version), backend };
      } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
    };
    const webglInfo = probeGl('webgl');
    const webgl2Info = probeGl('webgl2');
    const webgl = webglInfo.ok, webgl2 = webgl2Info.ok;
    return {
      href: location.href,
      title: document.title,
      lang: window.TS && TS.Strings ? TS.Strings.lang : null,
      viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
      canvas: canvas ? { width: canvas.width, height: canvas.height, cssWidth: canvas.clientWidth, cssHeight: canvas.clientHeight } : null,
      visualEdition: window.TS && TS.VisualEdition ? Object.assign({}, TS.VisualEdition) : null,
      settings: { gfx: s.gfx || null, view: s.view || null, hd2d: s.hd2d, textSpeed: s.textSpeed, lang: s.lang || null },
      webgl, webgl2, webglInfo, webgl2Info,
      threeAvailable: !!(window.TS && TS.R3D && TS.R3D.available && TS.R3D.available()),
      data: window.TS && TS.Data ? {
        characters: Object.keys(TS.Data.characters || {}).length,
        maps: Object.keys(TS.Data.maps || {}).length,
        dialogues: Object.keys(TS.Data.dialogues || {}).length,
        endings: Object.keys(TS.Data.endings || {}).length,
        items: Object.keys(TS.Data.items || {}).length,
        strings: window.TS.Strings ? TS.Strings.languages() : [],
      } : null,
      warnings: window.TS && Array.isArray(TS.warnings) ? TS.warnings.slice(0, 100) : [],
    };
  })()`);
}

async function advanceDialogue(ui, options = {}) {
  const maxPresses = options.maxPresses || 60;
  const seen = [];
  let presses = 0;
  for (let i = 0; i < maxPresses; i++) {
    const d = await ui.eval(`(() => {
      const dlg = document.querySelector('.dlg');
      const mg = document.querySelector('.mg');
      return {
        dlg: !!dlg,
        mg: !!mg,
        text: dlg ? String((dlg.querySelector('.dlg-text') || {}).textContent || '') : '',
        name: dlg ? String((dlg.querySelector('.dlg-name') || {}).textContent || '') : '',
        choices: dlg ? dlg.querySelectorAll('.dlg-choices .choice').length : 0,
        complete: dlg ? !!(dlg.querySelector('.dlg-next') && getComputedStyle(dlg.querySelector('.dlg-next')).visibility !== 'hidden') : false,
      };
    })()`);
    if (d.mg) return { stopped: 'minigame', presses, lines: seen };
    if (!d.dlg) return { stopped: 'closed', presses, lines: seen };
    if (seen.length === 0 || seen[seen.length - 1].text !== d.text) seen.push({ name: d.name, text: d.text.slice(0, 400) });
    await ui.key('KeyE', 'e', 69);
    presses++;
    await sleep(options.delayMs || 110);
  }
  return { stopped: 'max-presses', presses, lines: seen };
}

async function runFlow(ui, options) {
  const checks = options.checks || {};
  const evidence = options.evidence || {};
  const { screenshotDir } = options;
  ui.phase = 'navigate';

  await navigate(ui, options.url, options.timeoutMs);
  await ui.waitFor('!!document.querySelector(".title-screen")', options.timeoutMs, 'title screen');
  await installInputProbe(ui);
  const drawProbeInstall = await installPageDrawProbe(ui);
  evidence.drawProbeInstall = drawProbeInstall;

  ui.phase = 'title';
  const title = await titleInfo(ui);
  evidence.title = title;
  evidence.screenshots = [];
  evidence.screenshots.push(Object.assign({ name: '01-title' }, await ui.screenshot(path.join(screenshotDir, '01-title.png'))));
  checks.title = {
    status: title.rowCount > 0 ? 'PASS' : 'FAIL',
    via: 'natural-play',
    detail: { title: title.title, rows: title.labels },
  };

  ui.phase = 'new-game';
  await ui.click('.title-screen .row', 0);
  await ui.waitFor('!!document.querySelector(".name-screen")', 5000, 'name screen');
  evidence.nameScreen = await ui.eval(`(() => ({
    title: (document.querySelector('.name-screen .panel-title') || {}).textContent || '',
    value: (document.querySelector('.name-input') || {}).value || '',
    maxLength: (document.querySelector('.name-input') || {}).maxLength || null
  }))()`);
  const inputRect = await ui.rect('.name-input');
  if (!inputRect) throw new Error('name input not found');
  await ui.click('.name-input');
  await ui.key('KeyA', 'a', 65, { modifiers: 2 }); // Ctrl+A selects the prefilled name
  await ui.insertText('BrowserQA');
  await ui.key('Enter', 'Enter', 13);
  await ui.waitFor('window.TS && TS.UI.mode === "game"', 8000, 'game mode after name entry');
  await ui.waitFor('!!document.querySelector(".dlg")', 8000, 'intro dialogue');

  ui.phase = 'intro';
  const intro = await advanceDialogue(ui, { maxPresses: 20 });
  await ui.waitFor('window.TS && TS.UI.mode === "game" && !document.querySelector(".dlg")', 8000, 'intro closed');
  evidence.intro = intro;
  const afterIntro = await state(ui);
  evidence.afterIntro = afterIntro;
  checks.newGame = {
    status: afterIntro && afterIntro.playerName === 'BrowserQA' && afterIntro.day === 1 && afterIntro.location.map === 'home' ? 'PASS' : 'FAIL',
    via: 'natural-play',
    detail: { playerName: afterIntro && afterIntro.playerName, day: afterIntro && afterIntro.day, location: afterIntro && afterIntro.location, introPresses: intro.presses },
  };

  ui.phase = 'hud';
  await ui.waitFor('!!document.querySelector(".hud:not(.hidden)")', 5000, 'HUD visible');
  evidence.hud = await ui.eval(`(() => {
    const q = (s) => { const e = document.querySelector(s); return e ? String(e.textContent || '').replace(/\\s+/g, ' ').trim() : null; };
    return {
      day: q('.hud-day'), slot: q('.hud-slot'), weather: q('.hud-weather'),
      money: q('.hud-money'), place: q('.hud-place'),
      stats: Array.from(document.querySelectorAll('.hud-stats .stat')).map((e) => e.textContent.replace(/\\s+/g, ' ').trim()),
      hidden: document.querySelector('.hud').classList.contains('hidden'),
      hint: q('.hint'),
    };
  })()`);
  evidence.screenshots.push(Object.assign({ name: '02-game-hud' }, await ui.screenshot(path.join(screenshotDir, '02-game-hud.png'))));
  checks.hud = {
    status: evidence.hud.hidden === false && evidence.hud.place ? 'PASS' : 'FAIL',
    via: 'natural-play',
    detail: evidence.hud,
  };

  ui.phase = 'movement';
  const beforeMove = await state(ui);
  await ui.holdKey('ArrowUp', 'ArrowUp', 38, 900);
  const afterUp = await state(ui);
  evidence.movement = { before: beforeMove && beforeMove.location, afterUp: afterUp && afterUp.location, focus: afterUp && afterUp.focus };
  const moved = !!(beforeMove && afterUp && (beforeMove.location.x !== afterUp.location.x || beforeMove.location.y !== afterUp.location.y));
  checks.movement = {
    status: moved ? 'PASS' : 'FAIL',
    via: 'natural-play',
    detail: evidence.movement,
  };

  ui.phase = 'interaction';
  let focus = afterUp && afterUp.focus;
  if (!focus) {
    // Natural re-aim: rotate in place until the crosshair reports a hotspot.
    for (const key of [['ArrowLeft', 'ArrowLeft', 37], ['ArrowRight', 'ArrowRight', 39], ['ArrowRight', 'ArrowRight', 39], ['ArrowLeft', 'ArrowLeft', 37]]) {
      await ui.holdKey(key[0], key[1], key[2], 180);
      const s = await state(ui);
      if (s && s.focus) { focus = s.focus; break; }
    }
  }
  evidence.focusBeforeInteract = focus;
  let interactionMenu = null;
  if (focus && focus.type === 'hotspot') {
    await ui.key('KeyE', 'e', 69);
    await ui.waitFor('!!document.querySelector(".menu-screen")', 5000, 'hotspot menu');
    interactionMenu = await ui.eval(`(() => ({
      title: (document.querySelector('.menu-screen .panel-title') || {}).textContent || '',
      rows: Array.from(document.querySelectorAll('.menu-screen .row')).map((r) => ({
        label: (r.querySelector('.rlabel') || {}).textContent || '',
        disabled: r.classList.contains('disabled'),
        right: (r.querySelector('.rright') || {}).textContent || ''
      }))
    }))()`);
    evidence.interactionMenu = interactionMenu;
    evidence.screenshots.push(Object.assign({ name: '03-hotspot-menu' }, await ui.screenshot(path.join(screenshotDir, '03-hotspot-menu.png'))));
  }
  checks.interaction = {
    status: interactionMenu && interactionMenu.rows.length ? 'PASS' : 'BLOCKED',
    via: 'natural-play',
    detail: { focus, menu: interactionMenu },
    reason: interactionMenu ? undefined : 'No hotspot focus reached by natural movement to the kitchenette.',
  };

  ui.phase = 'minigame';
  const inventoryBeforeMinigame = await ui.eval('window.TS && TS.GameState ? Object.assign({}, TS.GameState.inventory) : null');
  const minigame = { opened: false, skipped: false, resultObserved: false, returnedToWorld: false, error: null };
  if (interactionMenu && interactionMenu.rows.length) {
    await ui.click('.menu-screen .row', 0);
    try {
      await ui.waitFor('!!document.querySelector(".mg")', 6000, 'cooking minigame overlay opened');
      minigame.opened = true;
      evidence.minigame = await ui.eval(`(() => {
        const mg = document.querySelector('.mg');
        return {
          title: mg ? String((mg.querySelector('.mg-title') || {}).textContent || '') : null,
          body: mg ? String((mg.querySelector('.mg-body') || {}).textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 500) : null,
          hasSkip: !!document.querySelector('.mg-skip'),
        };
      })()`);
      evidence.screenshots.push(Object.assign({ name: '04-minigame' }, await ui.screenshot(path.join(screenshotDir, '04-minigame.png'))));

      // Opening the overlay is not completion: drive the in-game Skip control,
      // then require the resolved outcome (result line and/or world return).
      await ui.click('.mg-skip');
      minigame.skipped = true;
      await ui.waitFor('!document.querySelector(".mg")', 5000, 'minigame overlay closed');
      await ui.waitFor(`(() => {
        const dlg = !!document.querySelector('.dlg');
        const idle = window.TS && TS.UI.mode === 'game' && !TS.UI.busy && !TS.UI.stack.length;
        return dlg || idle;
      })()`, 8000, 'minigame resolution (result dialogue or returned world)');
      const resolution = await ui.eval(`(() => {
        const top = window.TS && TS.UI.top && TS.UI.top();
        const flags = (window.TS && TS.GameState && TS.GameState.flags) || {};
        return {
          dialogueOpen: !!document.querySelector('.dlg'),
          text: String((document.querySelector('.dlg-text') || {}).textContent || '').trim(),
          fullText: top && top.view ? String(top.view.text || '').trim() : '',
          name: String((document.querySelector('.dlg-name') || {}).textContent || ''),
          tier: flags.last_minigame_tier === undefined ? null : Number(flags.last_minigame_tier),
          idleInWorld: !!(window.TS && TS.UI.mode === 'game' && !TS.UI.busy && !TS.UI.stack.length),
          inventory: window.TS && TS.GameState ? Object.assign({}, TS.GameState.inventory) : null,
        };
      })()`);
      evidence.minigameResult = resolution;
      evidence.screenshots.push(Object.assign({ name: '04-minigame-result' }, await ui.screenshot(path.join(screenshotDir, '04-minigame-result.png'))));
      if (resolution.dialogueOpen) evidence.minigameDialogue = await advanceDialogue(ui, { maxPresses: 10 });
      await ui.waitFor('window.TS && TS.UI.mode === "game" && !document.querySelector(".dlg") && !TS.UI.busy', 12000, 'world after minigame');
      minigame.returnedToWorld = true;
      const resultText = resolution.fullText || resolution.text || '';
      minigame.resultObserved = resultText.length > 0;
      evidence.minigameOutcome = {
        text: resultText,
        tier: resolution.tier,
        inventoryDelta: inventoryBeforeMinigame && resolution.inventory ? Object.keys(resolution.inventory).filter((k) => Number(resolution.inventory[k]) > Number(inventoryBeforeMinigame[k] || 0)) : null,
        returnedToWorld: minigame.returnedToWorld,
      };
    } catch (e) {
      minigame.error = e.message;
      evidence.minigameError = e.message;
    }
  }
  const afterMinigame = await state(ui);
  evidence.afterMinigame = afterMinigame;
  const minigamePassed = minigame.opened && minigame.skipped && minigame.resultObserved && minigame.returnedToWorld && !minigame.error;
  checks.minigame = {
    status: !minigame.opened ? 'BLOCKED' : (minigamePassed ? 'PASS' : 'FAIL'),
    via: 'natural-play',
    detail: {
      opened: minigame.opened,
      overlay: evidence.minigame || null,
      skipped: minigame.skipped,
      resultObserved: minigame.resultObserved,
      returnedToWorld: minigame.returnedToWorld,
      outcome: evidence.minigameOutcome || null,
      error: minigame.error,
      slot: afterMinigame && afterMinigame.slot,
      method: 'Opened through the natural kitchen hotspot UI, then completed through the in-game Skip control (neutral tier). PASS requires the resolved result line and return to the world, not merely the overlay opening.',
    },
    reason: minigame.opened ? (minigamePassed ? undefined : 'Minigame overlay opened but no resolved outcome was observed (' + (minigame.error || 'missing result line or world return') + ').') : (interactionMenu ? 'Activity row did not open a minigame in this run.' : 'No hotspot activity menu was reached, so no minigame could be opened.'),
  };

  ui.phase = 'photo';
  await ui.waitFor('window.TS && TS.UI.mode === "game" && !TS.UI.busy && !TS.UI.stack.length', 8000, 'idle world before photo').catch(() => null);
  const photoBefore = await photoState(ui);
  evidence.photoBefore = photoBefore;
  const photo = {
    supported: !!(photoBefore && photoBefore.hasPhotoApi),
    input: null, captured: false, thumbnail: null, album: null, viewer: null, probe: null, error: null,
  };
  let photoId = null;
  let photoSignatureBeforeSave = null;
  if (!photo.supported) {
    photo.error = 'This build has no TS.Photo.snap(); photo mode is absent.';
  } else {
    try {
      if (!(await ui.eval('TS.Photo.canSnap()'))) throw new Error('TS.Photo.canSnap() was false in the idle world');
      // Real keyboard input: P is bound to 'photo' in the UI input map.
      await ui.key('KeyP', 'p', 80);
      await ui.waitFor(`((window.TS && TS.GameState) ? TS.GameState.photos.length : 0) > ${Number(photoBefore.count) || 0}`, 4000, 'photo appended to GameState by the P key');
      photo.captured = true;
      photo.input = 'CDP Input.dispatchKeyEvent KeyP';
      const afterSnap = await photoState(ui);
      evidence.photoAfterSnap = afterSnap;
      photoId = afterSnap.last.id;
      photo.thumbnail = await photoImageStats(ui, photoId);
      photoSignatureBeforeSave = await photoSignature(ui, photoId);
      photo.probe = await inputProbe(ui);
      evidence.photoThumbnail = photo.thumbnail;
      evidence.photoSignatureBeforeSave = photoSignatureBeforeSave;
      evidence.photoInputProbe = photo.probe;
      evidence.screenshots.push(Object.assign({ name: '05a-photo-taken' }, await ui.screenshot(path.join(screenshotDir, '05a-photo-taken.png'))));

      // Album through the real phone UI: Escape -> phone -> Album tab.
      await ui.key('Escape', 'Escape', 27);
      await ui.waitFor('!!document.querySelector(".phone-screen")', 5000, 'phone screen for the album');
      const albumTab = await ui.eval('(() => { const t = TS.UI.top(); return t && t.tabs ? t.tabs.indexOf("album") : -1; })()');
      if (albumTab < 0) throw new Error('album tab missing from the phone');
      await ui.click('.phone-screen .tabs .tab', albumTab);
      await ui.waitFor('!!document.querySelector(".phone-screen .agrid .acard")', 5000, 'album grid with the captured photo');
      photo.album = await albumSnapshot(ui);
      evidence.album = photo.album;
      evidence.screenshots.push(Object.assign({ name: '05b-album' }, await ui.screenshot(path.join(screenshotDir, '05b-album.png'))));
      // P is documented as a world-only action: with a screen open the canSnap
      // guard must reject it, so the album keeps exactly one photo.
      const guardBefore = await photoState(ui);
      await ui.key('KeyP', 'p', 80);
      await sleep(400);
      const guardAfter = await photoState(ui);
      photo.guard = { canSnapWhilePhoneOpen: guardBefore.canSnap, photosBefore: guardBefore.count, photosAfter: guardAfter.count };
      evidence.photoGuard = photo.guard;
      await ui.click('.phone-screen .agrid .acard', 0);
      await ui.waitFor('!!document.querySelector(".photo-view .photo-box img")', 5000, 'photo viewer');
      photo.viewer = await ui.eval(`(() => {
        const img = document.querySelector('.photo-view .photo-box img');
        return {
          srcPrefix: img ? String(img.src).slice(0, 24) : null,
          naturalWidth: img ? img.naturalWidth : null,
          naturalHeight: img ? img.naturalHeight : null,
          caption: String((document.querySelector('.photo-view .acap') || {}).textContent || ''),
        };
      })()`);
      evidence.photoViewer = photo.viewer;
      evidence.screenshots.push(Object.assign({ name: '05c-photo-viewer' }, await ui.screenshot(path.join(screenshotDir, '05c-photo-viewer.png'))));
      await ui.click('.photo-view .photo-actions .big-btn');
      await ui.waitFor('!document.querySelector(".photo-view")', 5000, 'photo viewer closed');
      await ui.key('Escape', 'Escape', 27);
      await ui.waitFor('!document.querySelector(".phone-screen")', 5000, 'phone closed after the album');
    } catch (e) {
      photo.error = e.message;
      evidence.photoError = e.message;
    }
  }
  await ui.waitFor('window.TS && TS.UI.mode === "game" && !TS.UI.busy && !TS.UI.stack.length', 8000, 'idle world after the album').catch(() => null);
  const thumbnailOk = !!(photo.thumbnail && photo.thumbnail.ok && photo.thumbnail.width === 240 && photo.thumbnail.height === 172 && photo.thumbnail.mime === 'image/jpeg' && !photo.thumbnail.uniform);
  const albumOk = !!(photo.album && photo.album.cards > 0 && photo.album.firstImage && photo.album.firstImage.naturalWidth > 0 && photo.album.firstImage.srcPrefix === (evidence.photoAfterSnap && evidence.photoAfterSnap.last ? evidence.photoAfterSnap.last.imgPrefix : null) && photo.viewer && photo.viewer.naturalWidth > 0);
  // The page's own listeners must have seen a trusted KeyP keydown, not a scripted event.
  const keyTrusted = !!(photo.probe && photo.probe.keyP && photo.probe.keyP.isTrusted === true && photo.probe.keyP.code === 'KeyP' && photo.probe.keyP.key === 'p');
  // P with a screen open must be inert: canSnap() is false and no photo is added.
  const guardOk = !!(photo.guard && photo.guard.canSnapWhilePhoneOpen === false && photo.guard.photosAfter === photo.guard.photosBefore);
  checks.photoCapture = {
    status: !photo.supported ? 'BLOCKED' : (photo.captured && thumbnailOk && albumOk && keyTrusted && guardOk && !photo.error ? 'PASS' : 'FAIL'),
    via: 'natural-play',
    detail: {
      input: photo.input,
      captured: photo.captured,
      record: evidence.photoAfterSnap && evidence.photoAfterSnap.last,
      thumbnail: photo.thumbnail,
      album: photo.album,
      viewer: photo.viewer,
      signature: photoSignatureBeforeSave,
      inputProbe: photo.probe,
      guardWhilePhoneOpen: photo.guard,
      error: photo.error,
      method: 'Real CDP key event P in the idle world; the page-side probe confirms the keydown was isTrusted, the stored data URL is decoded in-page (dimensions, MIME, colour spread) and the album plus viewer are opened through the phone UI. A second P with the album open must be rejected by the canSnap guard.',
    },
    reason: !photo.supported ? photo.error : (photo.captured && thumbnailOk && albumOk && keyTrusted && guardOk ? undefined : 'Photo capture or album display did not produce a trusted KeyP capture and a decodable 240x172 JPEG thumbnail the album can render, or P was not inert with a screen open (' + (photo.error || 'input, thumbnail, album or guard check failed') + ').'),
  };

  ui.phase = 'save';
  await ui.waitFor('window.TS && TS.UI.mode === "game" && !TS.UI.busy && !TS.UI.stack.length', 8000, 'idle world before menu').catch(() => null);
  await ui.key('Escape', 'Escape', 27);
  await ui.waitFor('!!document.querySelector(".phone-screen")', 5000, 'phone screen');
  const tabCount = await ui.eval('document.querySelectorAll(".phone-screen .tabs .tab").length');
  await ui.click('.phone-screen .tabs .tab', Math.max(0, tabCount - 1));
  await ui.waitFor('!!document.querySelector(".sys-btn")', 5000, 'system tab');
  evidence.phoneSystemRows = await ui.eval('Array.from(document.querySelectorAll(".sys-btn")).map((b) => b.textContent.trim())');
  await ui.click('.sys-btn', 0);
  await ui.waitFor('!!document.querySelector(".save-menu")', 5000, 'save menu');
  evidence.saveMenu = await ui.eval(`(() => ({
    title: (document.querySelector('.save-menu .panel-title') || {}).textContent || '',
    rows: Array.from(document.querySelectorAll('.save-menu .row')).map((r) => ({
      label: (r.querySelector('.rlabel') || {}).textContent || '',
      right: (r.querySelector('.rright') || {}).textContent || ''
    }))
  }))()`);
  evidence.screenshots.push(Object.assign({ name: '05-save-menu' }, await ui.screenshot(path.join(screenshotDir, '05-save-menu.png'))));
  const beforeSave = await state(ui);
  await ui.click('.save-menu .row', 0);
  await ui.waitFor(`(() => {
    try {
      return Object.keys(localStorage).some((k) => /^threeSeasons\.save\./.test(k) && String(localStorage.getItem(k)).indexOf('BrowserQA') >= 0);
    } catch (e) { return false; }
  })()`, 5000, 'save written to localStorage').catch(() => null);
  evidence.saveStorage = await ui.eval(`(() => {
    try {
      const keys = Object.keys(localStorage).filter((k) => /threeSeasons/i.test(k));
      return { keys, raw: keys.map((k) => localStorage.getItem(k)).join('\\n').slice(0, 4000) };
    } catch (e) { return { error: e.message }; }
  })()`);
  const savedState = await state(ui);
  const hasSaveKey = !!(evidence.saveStorage && Array.isArray(evidence.saveStorage.keys) && evidence.saveStorage.keys.some((k) => /^threeSeasons\.save\./.test(k)));
  checks.save = {
    status: hasSaveKey ? 'PASS' : 'BLOCKED',
    via: 'natural-play',
    detail: { menu: evidence.saveMenu, keys: evidence.saveStorage && evidence.saveStorage.keys, state: savedState && { playerName: savedState.playerName, day: savedState.day, slot: savedState.slot, location: savedState.location, money: savedState.money } },
    reason: hasSaveKey ? undefined : 'No threeSeasons.save.* key was written; storage may be unavailable.',
  };
  await ui.key('Escape', 'Escape', 27);
  await ui.key('Escape', 'Escape', 27);
  await sleep(300);

  ui.phase = 'reload';
  const beforeReloadState = savedState;
  // Close the first page session's input accounting before the reload wipes it.
  evidence.inputProbeBeforeReload = await inputProbe(ui);
  evidence.drawProbeBeforeReload = await readPageDrawProbe(ui);
  await navigate(ui, options.url, options.timeoutMs);
  await ui.waitFor('!!document.querySelector(".title-screen")', options.timeoutMs, 'title after reload');
  await installInputProbe(ui);
  evidence.drawProbeAfterReloadInstall = await installPageDrawProbe(ui);
  const titleAfterReload = await titleInfo(ui);
  evidence.titleAfterReload = titleAfterReload;
  const hasContinue = titleAfterReload.labels.some((l) => /continue|tiếp tục/i.test(l)) || titleAfterReload.rowCount >= 2;
  if (hasContinue) await ui.click('.title-screen .row', 1); // Continue, or the first save-bearing entry
  await ui.waitFor('window.TS && TS.UI.mode === "game"', 8000, 'loaded game from title').catch(() => null);
  if (await ui.eval('!!document.querySelector(".dlg")')) await advanceDialogue(ui, { maxPresses: 10 });
  await ui.waitFor('window.TS && TS.UI.mode === "game"', 5000, 'game mode after continue').catch(() => null);
  const afterLoad = await state(ui);
  evidence.afterLoad = afterLoad;
  evidence.screenshots.push(Object.assign({ name: '06-reloaded' }, await ui.screenshot(path.join(screenshotDir, '06-reloaded.png'))));
  checks.load = {
    status: afterLoad && beforeReloadState && afterLoad.playerName === beforeReloadState.playerName && afterLoad.day === beforeReloadState.day && afterLoad.slot === beforeReloadState.slot && afterLoad.money === beforeReloadState.money && afterLoad.location.map === beforeReloadState.location.map && afterLoad.location.x === beforeReloadState.location.x && afterLoad.location.y === beforeReloadState.location.y ? 'PASS' : 'FAIL',
    via: 'natural-play',
    detail: { titleRows: titleAfterReload.labels, before: beforeReloadState && { playerName: beforeReloadState.playerName, day: beforeReloadState.day, slot: beforeReloadState.slot, location: beforeReloadState.location, money: beforeReloadState.money }, after: afterLoad && { playerName: afterLoad.playerName, day: afterLoad.day, slot: afterLoad.slot, location: afterLoad.location, money: afterLoad.money } },
  };

  ui.phase = 'photo-restore';
  if (photo.captured) {
    try {
      await ui.waitFor('window.TS && TS.UI.mode === "game" && !TS.UI.busy && !TS.UI.stack.length && !document.querySelector(".dlg")', 8000, 'idle world after continue').catch(() => null);
      const restoredSignature = await photoSignature(ui, photoId);
      const restoredStats = await photoImageStats(ui, photoId);
      await ui.key('Escape', 'Escape', 27);
      await ui.waitFor('!!document.querySelector(".phone-screen")', 5000, 'phone after reload');
      const albumTab = await ui.eval('(() => { const t = TS.UI.top(); return t && t.tabs ? t.tabs.indexOf("album") : -1; })()');
      if (albumTab < 0) throw new Error('album tab missing from the phone after reload');
      await ui.click('.phone-screen .tabs .tab', albumTab);
      await ui.waitFor('!!document.querySelector(".phone-screen .agrid .acard")', 5000, 'album grid after reload');
      const albumAfter = await albumSnapshot(ui);
      evidence.screenshots.push(Object.assign({ name: '07-album-restored' }, await ui.screenshot(path.join(screenshotDir, '07-album-restored.png'))));
      await ui.click('.phone-screen .agrid .acard', 0);
      await ui.waitFor('!!document.querySelector(".photo-view .photo-box img")', 5000, 'restored photo viewer');
      const viewerAfter = await ui.eval(`(() => {
        const img = document.querySelector('.photo-view .photo-box img');
        return { srcPrefix: img ? String(img.src).slice(0, 24) : null, naturalWidth: img ? img.naturalWidth : null, naturalHeight: img ? img.naturalHeight : null };
      })()`);
      const countBeforeDelete = await ui.eval('TS.GameState.photos.length');
      await ui.click('.photo-view .photo-actions .mini-link');
      await ui.waitFor(`TS.GameState.photos.length === ${Number(countBeforeDelete) - 1}`, 5000, 'photo removed by the album delete action');
      const countAfterDelete = await ui.eval('TS.GameState.photos.length');
      await ui.key('Escape', 'Escape', 27);
      await ui.waitFor('!document.querySelector(".phone-screen")', 5000, 'phone closed after deleting the photo');
      evidence.photoRestore = {
        signature: restoredSignature,
        decoded: restoredStats,
        album: albumAfter,
        viewer: viewerAfter,
        delete: { before: countBeforeDelete, after: countAfterDelete },
      };
      const imageBytesEqual = !!(photoSignatureBeforeSave && restoredSignature
        && photoSignatureBeforeSave.imgChars === restoredSignature.imgChars
        && photoSignatureBeforeSave.imgPrefix === restoredSignature.imgPrefix
        && (!photoSignatureBeforeSave.sha256 || photoSignatureBeforeSave.sha256 === restoredSignature.sha256));
      const restoreRendered = !!(albumAfter.firstImage && albumAfter.firstImage.naturalWidth === 240 && albumAfter.firstImage.naturalHeight === 172
        && albumAfter.firstImage.srcPrefix === restoredSignature.imgPrefix && viewerAfter.naturalWidth === 240);
      const deletedOk = countAfterDelete === Number(countBeforeDelete) - 1;
      checks.photoRestore = {
        status: imageBytesEqual && restoreRendered && deletedOk ? 'PASS' : 'FAIL',
        via: 'natural-play',
        detail: {
          beforeSave: photoSignatureBeforeSave,
          afterReload: restoredSignature,
          decoded: restoredStats,
          album: albumAfter,
          viewer: viewerAfter,
          delete: { before: countBeforeDelete, after: countAfterDelete },
          method: 'The photo was saved through the phone Save menu (already exercised) and the game reloaded and continued; the restored record is compared by SHA-256 of its stored data URL and decoded again, then removed through the album viewer.',
        },
        reason: imageBytesEqual && restoreRendered && deletedOk ? undefined : 'The photo stored in the save was not restored to the same image bytes, the album no longer renders it, or deleting it did not shrink GameState.photos.',
      };
    } catch (e) {
      evidence.photoRestoreError = e.message;
      checks.photoRestore = { status: 'FAIL', via: 'natural-play', detail: { error: e.message }, reason: 'Photo restore path failed: ' + e.message };
    }
  } else {
    checks.photoRestore = {
      status: 'BLOCKED',
      via: 'natural-play',
      detail: { captured: photo.captured },
      reason: photo.supported ? 'No photo was captured, so there is nothing to restore.' : 'Photo mode is absent in this build.',
    };
  }

  ui.phase = 'settle';
  await sleep(250);
  evidence.finalState = await state(ui);
  evidence.inputProbe = await inputProbe(ui);
  evidence.drawProbeAfterReload = await readPageDrawProbe(ui);
  evidence.drawPath = mergeDrawProbes(evidence.drawProbeBeforeReload, evidence.drawProbeAfterReload);
  evidence.environment = await environmentInfo(ui);
  if (evidence.environment) evidence.environment.drawPath = evidence.drawPath;
  evidence.input = ui.inputEvents;
  checks.realInput = inputTrustCheck(evidence, ui.inputEvents);
  checks.renderPath = {
    status: evidence.drawPath && evidence.drawPath.observed ? 'PASS' : 'FAIL',
    via: 'natural-play',
    detail: evidence.drawPath,
    reason: evidence.drawPath && evidence.drawPath.observed
      ? undefined
      : 'No world frame was observed, so the effective renderer cannot be recorded: ' + JSON.stringify(drawProbeInstall),
  };
  return { checks, evidence };
}

/**
 * Real browser input: the page's own view of the events it received, cross-checked
 * against what the harness dispatched over CDP and against the effects those events
 * produced in game state.
 */
function inputTrustCheck(evidence, dispatched) {
  const segments = [
    { name: 'before-reload', probe: evidence.inputProbeBeforeReload },
    { name: 'after-reload', probe: evidence.inputProbe },
  ].filter((s) => s.probe && typeof s.probe.total === 'number');
  const combined = { total: 0, keydowns: 0, pointerdowns: 0, trusted: 0, untrusted: 0 };
  const byType = {};
  for (const s of segments) {
    for (const k of Object.keys(combined)) combined[k] += Number(s.probe[k]) || 0;
    for (const [type, row] of Object.entries(s.probe.byType || {})) {
      const acc = byType[type] || (byType[type] = { total: 0, trusted: 0 });
      acc.total += row.total; acc.trusted += row.trusted;
    }
  }
  const keyP = segments.map((s) => s.probe.keyP).filter(Boolean);
  const kinds = {};
  for (const e of Array.isArray(dispatched) ? dispatched : []) kinds[e.kind] = (kinds[e.kind] || 0) + 1;
  const typedName = evidence.afterIntro && evidence.afterIntro.playerName;
  const moved = !!(evidence.movement && evidence.movement.before && evidence.movement.afterUp
    && (evidence.movement.before.x !== evidence.movement.afterUp.x || evidence.movement.before.y !== evidence.movement.afterUp.y));
  const textEntry = byType.beforeinput || byType.input || null;
  const textEntryTrusted = !!textEntry && textEntry.total > 0 && textEntry.total === textEntry.trusted;
  const passed = segments.length === 2
    && combined.total >= 20 && combined.untrusted === 0
    && combined.keydowns >= 5 && combined.pointerdowns >= 3
    && keyP.length >= 1 && keyP.every((k) => k.isTrusted === true)
    && typedName === 'BrowserQA' && moved && textEntryTrusted;
  return {
    status: passed ? 'PASS' : 'FAIL',
    via: 'natural-play',
    detail: {
      segments: segments.map((s) => ({ name: s.name, total: s.probe.total, trusted: s.probe.trusted, untrusted: s.probe.untrusted })),
      combined,
      byType,
      keyPTrusted: keyP.map((k) => k && { code: k.code, isTrusted: k.isTrusted, target: k.target }),
      dispatchedByKind: kinds,
      effects: { typedName, movedFromArrowUpHold: moved, textEntry: textEntry },
      method: 'Capture-phase listeners installed in the page record isTrusted for every event; the run then drives the UI only through CDP Input.dispatchKeyEvent / dispatchMouseEvent / insertText. PASS requires every recorded event to be trusted and the effects to show up in game state.',
    },
    reason: passed ? undefined : 'The page did not uniformly receive trusted browser input, or the dispatched events produced no state effect (untrusted events: ' + combined.untrusted + ', segments: ' + segments.length + ', KeyP trusted: ' + keyP.map((k) => k.isTrusted).join('/') + ', name: ' + typedName + ', moved: ' + moved + ', text entry trusted: ' + textEntryTrusted + ').',
  };
}

function classify(checks) {
  const values = Object.values(checks);
  if (values.some((c) => c.status === 'FAIL')) return 'FAIL';
  if (values.some((c) => c.status === 'BLOCKED')) return 'PARTIAL';
  return 'PASS';
}

function coverageFor(checks, env) {
  const supported = [];
  const blocked = [];
  const unsupported = [
    'Touch input: not dispatched (no touch emulation exercised in this run).',
    'Gamepad input: not exercised.',
    '30-day route and ending flow: not exercised; requires long-form scripted play.',
    'All heroine routes, gifts, outings, shops and advanced events: not exercised in this short natural-play flow.',
    'Photo capture is exercised only as a still at home (nothing in frame); the subject bonus, the first-person framing rule and the 30-photo cap are not exercised.',
    'Race, quiz and piano minigames: not exercised. Cooking was opened and resolved through the in-game Skip control (neutral tier) only; timing-based cooking play was not exercised.',
  ];
  for (const [name, c] of Object.entries(checks)) {
    if (c.status === 'PASS') supported.push(name + ' (' + c.via + ')');
    else blocked.push({ check: name, reason: c.reason || c.status });
  }
  const draw = env && env.drawPath;
  if (draw && draw.observed) {
    if (env.settings && env.settings.gfx === '3d' && (draw.primary !== '3d' || draw.fellBack)) {
      blocked.push({ check: 'WebGL 3D renderer', reason: '3D was requested but the observed draw path was ' + draw.primary + ' (' + (draw.rendererErrors ? Object.keys(draw.rendererErrors).filter((n) => draw.rendererErrors[n].errors).join(', ') || 'no renderer error' : 'no renderer detail') + ').' });
    }
  } else if (!env.webgl) {
    blocked.push({ check: 'WebGL 3D renderer', reason: 'No world frame was observed and WebGL context is unavailable; canvas fallback only.' });
  }
  unsupported.push('Browser parity claim: limited to the exercised UI path above.');
  return { supported, blocked, unsupported };
}

function provenanceBlockedResult(key, meta, artifactPath, pin, startedAt) {
  const reason = 'Artifact provenance ' + pin.status + ' for ' + meta.path + ': '
    + (pin.reason || 'no matching immutable provenance record') + '. Browser was not launched.';
  let mtime = null;
  try { mtime = fs.statSync(artifactPath).mtime.toISOString(); } catch (e) { /* recorded as null */ }
  return {
    schemaVersion: 1,
    task: 'R00.04 — legacy runtime browser oracle',
    generatedAt: new Date().toISOString(),
    status: 'BLOCKED',
    artifact: {
      key, id: meta.id, label: meta.label, path: rel(artifactPath),
      bytes: pin.actual ? pin.actual.bytes : null,
      mtime,
      sha256: pin.actual ? pin.actual.sha256 : null,
      provenance: pin,
      servedUrl: null,
      servedBytesExact: false,
      servedSha256: null,
      servedMatchesPinned: false,
    },
    command: 'node tests/legacy/browser/run.js --artifact=' + key,
    startedAt,
    durationMs: Date.now() - Date.parse(startedAt),
    errors: [{ message: reason }],
    checks: {},
    observations: {},
    renderer: null,
    screen: null,
    coverage: {
      supported: [],
      blocked: [{ check: 'artifact provenance', reason }],
      unsupported: ['All browser checks: the artifact failed provenance verification before the browser was launched.'],
    },
    requests: { server: [], browser: [], external: [], failures: [] },
    capture: { pageErrors: [], console: [], logEntries: [], dataWarnings: null, rendererFallbackSignals: [] },
  };
}

async function runArtifact(key, options) {
  const meta = ARTIFACTS[key];
  const artifactPath = path.join(REPO_ROOT, meta.path);
  const startedAt = new Date().toISOString();
  if (!fs.existsSync(artifactPath)) throw new Error('artifact missing: ' + meta.path);

  const provenance = options.provenance || loadProvenance(REPO_ROOT);
  let pin;
  try {
    pin = verifyArtifact({ root: REPO_ROOT, relPath: meta.path, filePath: artifactPath, provenance });
  } catch (e) {
    pin = { status: 'error', path: meta.path, actual: null, expected: null, sources: [], values: [], reason: 'provenance verification failed: ' + e.message };
  }
  if (pin.status !== 'match') return provenanceBlockedResult(key, meta, artifactPath, pin, startedAt);

  const server = await startArtifactServer(artifactPath, '/legacy.html');
  const screenshotDir = path.join(options.screenshotDir, meta.id);
  ensureDir(screenshotDir);

  let browser = null;
  let ui = null;
  const partialChecks = {};
  const partialEvidence = {};
  let result = null;
  let servedSha256 = null;
  let servedExact = false;
  let servedMatchesPinned = false;
  const runErrors = [];
  try {
    const servedBody = Buffer.from(await (await fetch(server.url)).arrayBuffer());
    servedSha256 = crypto.createHash('sha256').update(servedBody).digest('hex');
    servedExact = servedBody.length === server.artifactBytes && servedSha256 === server.artifactSha256;
    servedMatchesPinned = servedBody.length === pin.expected.bytes && servedSha256 === pin.expected.sha256;
    if (!servedExact) throw new Error('served bytes do not match artifact bytes');
    if (!servedMatchesPinned) throw new Error('served bytes do not match the pinned provenance identity');
    browser = await launchBrowser({ timeoutMs: options.timeoutMs });
    ui = new UI(browser.cdp);
    await ui.enableCapture();
    const flow = await runFlow(ui, {
      url: server.url,
      timeoutMs: options.timeoutMs,
      screenshotDir,
      checks: partialChecks,
      evidence: partialEvidence,
    });
    result = {
      schemaVersion: 1,
      task: 'R00.04 — legacy runtime browser oracle',
      generatedAt: new Date().toISOString(),
      status: classify(flow.checks),
      artifact: {
        key,
        id: meta.id,
        label: meta.label,
        expectedBundleRecords: meta.records,
        path: rel(artifactPath),
        bytes: server.artifactBytes,
        mtime: server.artifactMtime,
        sha256: server.artifactSha256,
        servedUrl: server.url,
        servedBytesExact: servedExact,
        servedSha256,
        servedMatchesPinned,
        provenance: pin,
      },
      environment: {
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        browserPath: redactPath(browser.executablePath),
        browserVersion: browser.browserVersion,
        protocolVersion: browser.protocolVersion,
        headless: true,
        guiRequired: false,
        userDataDir: path.basename(browser.userDataDir),
        chromeStderr: browser.stderr.slice(-40).map(redactPath),
      },
      command: 'node tests/legacy/browser/run.js --artifact=' + key,
      startedAt,
      durationMs: Date.now() - Date.parse(startedAt),
      checks: flow.checks,
      renderer: summarizeRenderer(flow.evidence.environment, flow.evidence.environment && flow.evidence.environment.drawPath),
      screen: flow.evidence.environment ? { viewport: flow.evidence.environment.viewport, canvas: flow.evidence.environment.canvas } : null,
      coverage: coverageFor(flow.checks, flow.evidence.environment),
      observations: flow.evidence,
      requests: {
        server: server.requests,
        browser: ui.network,
        external: ui.network.filter((r) => isExternalHttp(r.url)),
        failures: ui.network.filter((r) => r.failure),
      },
      capture: {
        pageErrors: ui.pageErrors,
        console: ui.console,
        logEntries: ui.logEntries,
        dataWarnings: flow.evidence.environment && flow.evidence.environment.warnings,
        rendererFallbackSignals: ui.console.filter((c) => /WebGL unavailable|HD-2D renderer failed|falling back/i.test(c.text)),
      },
    };
  } catch (err) {
    runErrors.push({ message: err.message, stack: err.stack, stderr: browser && browser.stderr });
    let drawPath = partialEvidence.drawProbeBeforeReload || null;
    try {
      if (ui) drawPath = mergeDrawProbes(partialEvidence.drawProbeBeforeReload || null, await readPageDrawProbe(ui));
    } catch (probeError) {
      runErrors.push({ message: 'draw probe read failed: ' + probeError.message });
    }
    result = {
      schemaVersion: 1,
      task: 'R00.04 — legacy runtime browser oracle',
      generatedAt: new Date().toISOString(),
      status: 'BLOCKED',
      artifact: {
        key, id: meta.id, label: meta.label, path: rel(artifactPath),
        bytes: server.artifactBytes, mtime: server.artifactMtime, sha256: server.artifactSha256,
        provenance: pin, servedBytesExact: servedExact, servedSha256, servedMatchesPinned, servedUrl: server.url,
      },
      command: 'node tests/legacy/browser/run.js --artifact=' + key,
      startedAt,
      durationMs: Date.now() - Date.parse(startedAt),
      errors: runErrors.map((e) => Object.assign({}, e, { stack: e.stack ? redactPath(e.stack) : e.stack, stderr: e.stderr ? e.stderr.map(redactPath) : e.stderr })),
      checks: partialChecks,
      renderer: summarizeRenderer(partialEvidence.environment, drawPath),
      observations: Object.assign({}, partialEvidence, drawPath ? { drawPath } : {}, ui ? { input: ui.inputEvents } : {}),
      coverage: {
        supported: Object.entries(partialChecks).filter(([, c]) => c.status === 'PASS').map(([k, c]) => k + ' (' + c.via + ')'),
        blocked: Object.entries(partialChecks).filter(([, c]) => c.status !== 'PASS').map(([k, c]) => ({ check: k, reason: c.reason || c.status })).concat([{ check: 'flow completion', reason: err.message }]),
        unsupported: ['All UI checks after the failure point: the flow did not reach them.'],
      },
      requests: { server: server.requests, browser: ui ? ui.network : [], external: ui ? ui.network.filter((r) => isExternalHttp(r.url)) : [], failures: ui ? ui.network.filter((r) => r.failure) : [] },
      capture: ui ? { pageErrors: ui.pageErrors, console: ui.console, logEntries: ui.logEntries } : { pageErrors: [], console: [], logEntries: [] },
    };
  } finally {
    if (browser) await browser.close().catch(() => {});
    await server.close();
  }
  return result;
}

async function main() {
  const args = parseArgs(process.argv);
  const evidenceDir = args['out-dir'] ? path.resolve(REPO_ROOT, args['out-dir']) : DEFAULT_EVIDENCE_DIR;
  const screenshotDir = args['screens-dir'] ? path.resolve(REPO_ROOT, args['screens-dir']) : DEFAULT_SCREENSHOT_DIR;
  ensureDir(evidenceDir);
  ensureDir(screenshotDir);

  const keys = args.artifact === 'all' ? Object.keys(ARTIFACTS) : String(args.artifact).split(',').map((s) => s.trim()).filter(Boolean);
  for (const key of keys) {
    if (!ARTIFACTS[key]) throw new Error('unknown artifact "' + key + '"; choose ' + Object.keys(ARTIFACTS).join(', ') + ' or all');
  }

  const options = { screenshotDir, timeoutMs: args.timeout ? Number(args.timeout) : 30000, provenance: loadProvenance(REPO_ROOT) };
  const runs = [];
  for (const key of keys) {
    process.stderr.write('[browser-oracle] running ' + key + ' (' + ARTIFACTS[key].path + ')\n');
    const result = await runArtifact(key, options);
    const out = path.join(evidenceDir, result.artifact.id + '.json');
    fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
    runs.push({ key, id: result.artifact.id, status: result.status, evidence: rel(out), artifact: result.artifact, checks: result.checks || null, errors: result.errors || null });
    process.stderr.write('[browser-oracle] ' + key + ': ' + result.status + ' -> ' + rel(out) + '\n');
  }

  const summary = {
    schemaVersion: 1,
    task: 'R00.04 — legacy browser oracle evidence summary',
    generatedAt: new Date().toISOString(),
    command: 'node tests/legacy/browser/run.js --artifact=' + (args.artifact || 'all'),
    artifacts: Object.fromEntries(Object.entries(ARTIFACTS).map(([k, v]) => [k, { id: v.id, label: v.label, path: v.path, expectedBundleRecords: v.records }])),
    provenance: {
      files: options.provenance.files,
      conflicts: options.provenance.conflicts.map((r) => r.path),
      oracleArtifacts: Object.keys(ARTIFACTS).map((key) => {
        const record = options.provenance.records.find((r) => r.path === ARTIFACTS[key].path);
        return record
          ? { key, path: record.path, bytes: record.bytes, sha256: record.sha256, sources: record.sources }
          : { key, path: ARTIFACTS[key].path, pinned: false };
      }),
    },
    runs,
    notes: [
      'index.html is the current source-build artifact; extraction reports a 69-record bundle.',
      'The supplied single-file copy is byte-identical to Three_Seasons_One_Summer.html (same SHA-256) and is kept as a second V2 sample.',
      'The .pre_overhaul_bak snapshot is the historical V1 baseline with a 48-record bundle; it is never overwritten.',
      'Before any server or browser starts, each artifact file is hashed and sized and compared with the committed pin (tests/legacy/browser/artifacts.provenance.json) and the independent records (legacy/original/pointers.json, source-manifest.provenance.json, baseline.json). A mismatch, conflict or unpinned artifact blocks the run; served bytes are additionally compared with the pinned SHA-256 after transport.',
      'The effective renderer is the path TS.World.draw actually completed (3D, first-person canvas, HD-2D or flat canvas), wrapped and counted in the page. Console fallback messages and settings are recorded separately and are not used to claim a draw path.',
    ],
  };
  fs.writeFileSync(path.join(evidenceDir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  process.stderr.write('[browser-oracle] summary -> ' + rel(path.join(evidenceDir, 'summary.json')) + '\n');
  return summary;
}

if (require.main === module) {
  main().catch((err) => {
    process.stderr.write('browser oracle failed: ' + (err && err.stack || err) + '\n');
    process.exitCode = 1;
  });
}

module.exports = { ARTIFACTS, runArtifact, main };
