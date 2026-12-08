/* ============================================================================
 * main.js  —  boot, game start / load / title, main loop, canvas scaling
 * Data comes from data.bundle.js (window.TS_DATA, built by `node tools/build.js`);
 * open index.html?live over http(s) to read the /data JSON files directly while editing.
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;
  const UI = TS.UI;

  const Game = {
    started: false,

    async boot() {
      const status = document.getElementById('boot');
      try {
        const files = await this.loadData();
        TS.Data.loadFiles(files);
        // High-quality inline scene assets. The procedural renderer stays as
        // an instant, offline fallback; all paths are self-contained data URIs.
        TS.VisualEdition = { version: '1.1', singleFile: true,
          sceneCount: Object.keys(window.TS_EMBEDDED_ART || {}).length,
          criticalMapRepair: true, rendererDefault:'2.5d' };
        TS.Data.art.portraits = TS.Data.art.portraits || {};
        TS.Data.art.portraits.kaito = (window.TS_EMBEDDED_ART || {}).portrait_kaito;
        TS.Audio.loadSettings();
        TS.Strings.setLang('vi');
        if (TS.Audio.settings.lang && TS.Strings.languages().indexOf(TS.Audio.settings.lang) >= 0) TS.Strings.setLang(TS.Audio.settings.lang);
        TS.Flow.init();
        TS.Input.init();
        const canvas = document.getElementById('game');
        TS.World.init(canvas);
        UI.init(document.getElementById('ui'));
        TS.Input.events.on('press', (a) => { if (!this._unlocked) { this._unlocked = true; try { TS.Audio._ac() && TS.Audio.ctx.resume(); } catch (e) { /* ignore */ } } UI.press(a); });
        this.fit(); window.addEventListener('resize', () => this.fit());
        if (status) status.remove();
        TS.Screens.openTitle();
        this.last = performance.now();
        requestAnimationFrame((t) => this.loop(t));
        if (TS.warnings.length) console.warn('[TS] data warnings:', TS.warnings);
      } catch (e) {
        console.error(e);
        if (status) status.textContent = 'Failed to start: ' + (e && e.message || e);
      }
    },

    async loadData() {
      if (/[?&]live\b/.test(location.search) && /^https?:/.test(location.protocol)) {
        const man = await (await fetch('data.manifest.json', { cache: 'no-store' })).json();
        const files = {};
        await Promise.all(man.map(async (p) => { files[p] = await (await fetch('data/' + p, { cache: 'no-store' })).json(); }));
        return files;
      }
      if (root.TS_DATA) return root.TS_DATA;
      throw new Error('data.bundle.js is missing. Run: node tools/build.js');
    },

    fit() {
      const stage = document.getElementById('stage');
      const s = Math.min(window.innerWidth / 800, window.innerHeight / 576);
      stage.style.transform = 'translate(-50%,-50%) scale(' + s + ')';
    },

    // ------------------------------------------------------------------ main loop
    loop(now) {
      const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
      TS.Input.poll(now);
      const playing = UI.mode === 'game';
      if (playing) {
        TS.World.update(dt, UI.isWorldActive() ? TS.Input : null);
        TS.World.draw();
        UI.updateHint(UI.isWorldActive() && TS.World.focus ? TS.World.focusLabel(TS.World.focus) : '');
      } else { const c = TS.World.ctx; if (c) { c.fillStyle = '#0f1722'; c.fillRect(0, 0, 800, 576); } }
      UI.update(dt);
      requestAnimationFrame((t) => this.loop(t));
    },

    // ------------------------------------------------------------------ flow
    _enterGame() {
      UI.popAll(); UI.mode = 'game'; UI.showHUD(true); UI.hud.last = ''; UI.busy = false;
      const l = TS.GameState.location;
      TS.World.freeze(false);
      TS.World.enter(l.map, l.x, l.y, l.dir);
      TS.Flow.recordSightings();
    },

    newGame(name) {
      UI.mute = true;
      TS.Flow.newGame(name);
      ['arrival', 'tip_gifts', 'tip_time'].forEach((k) => TS.Effects.run('journal ' + k));
      UI.mute = false;
      this._enterGame();
      TS.Audio.bgm('bgm_home');
      const lines = [1, 2, 3, 4].map((i) => ({ speaker: 'narrator', text: TS.util.fmt(TS.T('ui.intro.' + i, ''), { player: TS.GameState.playerName }) })).filter((l) => l.text);
      TS.World.freeze(true);
      TS.DM.startInline(lines, { kind: 'intro', slotCost: 0, bg: 'home' });
    },

    loadSlot(slot) {
      UI.mute = true;
      const ok = TS.Save.load(slot);
      UI.mute = false;
      if (!ok) { UI.toast(TS.T('ui.toast.loadFail', 'Could not load that save.'), 'warn'); return false; }
      this._enterGame();
      UI.toast(TS.T('ui.toast.loaded', 'Game loaded.'), 'save');
      const f = TS.Flow.dueForced();
      if (f) { TS.World.freeze(true); TS.Flow.beginForced({ event: f, teleport: f.place }); const l = TS.GameState.location; TS.World.enter(l.map, l.x, l.y, l.dir); }
      else UI.afterArrive();
      return true;
    },

    toTitle() {
      if (TS.DM.active) TS.DM.abort();
      UI.popAll(); UI.busy = false; TS.Screens.openTitle();
    },
  };

  TS.Game = Game;
  if (typeof window !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => Game.boot()); else Game.boot();
  }
})(typeof window !== 'undefined' ? window : globalThis);
