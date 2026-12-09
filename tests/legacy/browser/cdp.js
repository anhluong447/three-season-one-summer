'use strict';

// Minimal Chrome DevTools Protocol driver. Uses the browser already installed
// on the machine (no npm dependency, no downloaded engine). Chrome is started
// headless; a GUI is not required. Every input below is a real CDP input event.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

function candidateBrowsers() {
  const out = [];
  if (process.env.TS_BROWSER_EXE) out.push(process.env.TS_BROWSER_EXE);

  const cache = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome');
  try {
    const versions = fs.readdirSync(cache).sort().reverse();
    for (const v of versions) {
      out.push(path.join(cache, v, 'chrome-win64', 'chrome.exe'));
    }
  } catch (e) { /* no puppeteer cache */ }

  out.push(
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
  );
  return out;
}

function findBrowser() {
  for (const candidate of candidateBrowsers()) {
    try {
      if (candidate && fs.statSync(candidate).isFile()) return candidate;
    } catch (e) { /* missing candidate */ }
  }
  return null;
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.events = [];
    this.closed = false;
    ws.addEventListener('message', (msg) => this._onMessage(msg));
    ws.addEventListener('close', () => {
      this.closed = true;
      for (const { reject, method } of this.pending.values()) {
        reject(new Error('CDP socket closed while waiting for ' + method));
      }
      this.pending.clear();
    });
  }

  static connect(url, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      const timer = setTimeout(() => {
        try { ws.close(); } catch (e) { /* ignore */ }
        reject(new Error('CDP connect timeout: ' + url));
      }, timeoutMs);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve(new CDP(ws));
      }, { once: true });
      ws.addEventListener('error', (err) => {
        clearTimeout(timer);
        reject(new Error('CDP connect failed: ' + (err.message || 'socket error')));
      }, { once: true });
    });
  }

  _onMessage(msg) {
    let data;
    try { data = JSON.parse(msg.data); } catch (e) { return; }
    if (data.id) {
      const p = this.pending.get(data.id);
      if (!p) return;
      this.pending.delete(data.id);
      if (data.error) p.reject(new Error(p.method + ': ' + data.error.message + ' (' + data.error.code + ')'));
      else p.resolve(data.result);
      return;
    }
    if (!data.method) return;
    this.events.push({ method: data.method, params: data.params, at: Date.now() });
    if (this.events.length > 5000) this.events.splice(0, this.events.length - 5000);
    const fns = this.listeners.get(data.method);
    if (fns) for (const fn of Array.from(fns)) {
      try { fn(data.params); } catch (e) { /* listener failure must not break CDP */ }
    }
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
    return () => this.listeners.get(method).delete(fn);
  }

  send(method, params = {}) {
    if (this.closed) return Promise.reject(new Error('CDP socket closed: ' + method));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('CDP timeout: ' + method));
      }, 30000);
      this.pending.set(id, {
        method,
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  waitForEvent(method, predicate = null, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      let timer = null;
      const off = this.on(method, (params) => {
        if (predicate && !predicate(params)) return;
        clearTimeout(timer);
        off();
        resolve(params);
      });
      timer = setTimeout(() => {
        off();
        reject(new Error('timeout waiting for event ' + method));
      }, timeoutMs);
    });
  }

  close() {
    try { this.ws.close(); } catch (e) { /* ignore */ }
  }
}

function readDevToolsPort(userDataDir, timeoutMs) {
  const file = path.join(userDataDir, 'DevToolsActivePort');
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const poll = () => {
      try {
        const text = fs.readFileSync(file, 'utf8');
        const port = Number(text.split(/\r?\n/)[0]);
        if (port > 0) return resolve(port);
      } catch (e) { /* not written yet */ }
      if (Date.now() - started > timeoutMs) return reject(new Error('DevToolsActivePort not written in ' + timeoutMs + 'ms'));
      setTimeout(poll, 100);
    };
    poll();
  });
}

async function fetchJson(url, timeoutMs = 2000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function launchBrowser(options = {}) {
  const executablePath = options.executablePath || findBrowser();
  if (!executablePath) throw new Error('No installed Chrome/Edge found. Set TS_BROWSER_EXE to an existing browser executable.');

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-browser-oracle-'));
  const width = options.width || 1280;
  const height = options.height || 800;
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    '--user-data-dir=' + userDataDir,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-component-update',
    '--disable-sync',
    '--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--disable-features=Translate,MediaRouter,CalculateNativeWinOcclusion',
    '--mute-audio',
    '--hide-scrollbars',
    '--window-size=' + width + ',' + height,
    '--enable-unsafe-swiftshader',
    'about:blank',
  ];

  const stderr = [];
  const child = spawn(executablePath, args, {
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  });
  child.stderr.on('data', (buf) => {
    const line = buf.toString('utf8').trim();
    if (line) {
      stderr.push(line);
      if (stderr.length > 200) stderr.shift();
    }
  });
  let exited = false;
  child.on('exit', () => { exited = true; });

  const waitExit = () => new Promise((resolve) => {
    if (exited) return resolve();
    const timer = setTimeout(resolve, 5000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
  });

  const removeDir = async () => {
    for (let i = 0; i < 25; i++) {
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
        return;
      } catch (e) {
        if (!/EBUSY|EPERM|ENOTEMPTY/.test(String(e.code || e.message))) return;
        await new Promise((r) => setTimeout(r, 120));
      }
    }
  };

  const cleanup = async () => {
    if (!exited) {
      try {
        spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
      } catch (e) {
        try { child.kill(); } catch (e2) { /* ignore */ }
      }
    }
    await waitExit();
    await removeDir();
  };

  try {
    const port = await readDevToolsPort(userDataDir, options.timeoutMs || 20000);
    let targets = null;
    const started = Date.now();
    while (!targets) {
      try {
        targets = await fetchJson('http://127.0.0.1:' + port + '/json/list');
      } catch (e) {
        if (Date.now() - started > (options.timeoutMs || 20000)) throw e;
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    const page = targets.find((t) => t.type === 'page') || targets[0];
    if (!page || !page.webSocketDebuggerUrl) throw new Error('No page target with webSocketDebuggerUrl');
    const version = await fetchJson('http://127.0.0.1:' + port + '/json/version').catch(() => ({}));
    const cdp = await CDP.connect(page.webSocketDebuggerUrl, options.timeoutMs || 20000);
    return {
      executablePath,
      browserVersion: version.Browser || null,
      protocolVersion: version['Protocol-Version'] || null,
      userDataDir,
      port,
      cdp,
      stderr,
      async close() {
        cdp.close();
        await new Promise((r) => setTimeout(r, 100));
        await cleanup();
      },
    };
  } catch (err) {
    await cleanup();
    err.stderr = stderr;
    throw err;
  }
}

module.exports = { CDP, launchBrowser, findBrowser };
