/* ============================================================================
 * Input.js  —  keyboard + gamepad + mouse, mapped to abstract actions
 *   up/down/left/right  : arrows, WASD, d-pad, left stick
 *   confirm             : E, Enter, Space, gamepad A
 *   cancel              : Backspace, X-less: Escape closes menus, gamepad B
 *   menu                : Escape, Tab, gamepad Start
 *   skip / auto         : Ctrl (hold)  /  A key
 * Screens receive discrete 'press' events (with key-repeat for directions);
 * the World polls held() for smooth walking.
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;

  const KEYMAP = {
    ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    KeyE: 'confirm', Enter: 'confirm', Space: 'confirm', Escape: 'menu', Tab: 'menu', Backspace: 'cancel',
    ControlLeft: 'skip', ControlRight: 'skip', KeyQ: 'auto', KeyP: 'photo',
  };
  const DIRS = ['up', 'down', 'left', 'right'];

  const Input = {
    events: new TS.Emitter(),
    down: {}, codes: {}, since: {}, padPrev: {}, enabled: true, lastDevice: 'keyboard',

    init() {
      if (this._init || typeof window === 'undefined') return;
      this._init = true;
      window.addEventListener('keydown', (e) => {
        this.codes[e.code] = true;
        const a = KEYMAP[e.code];
        if (!a) return;
        if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && a !== 'menu') return;
        if (['up', 'down', 'left', 'right', 'confirm', 'menu'].indexOf(a) >= 0 || e.code === 'Tab') e.preventDefault();
        if (e.repeat) return;
        this.lastDevice = 'keyboard';
        this._set(a, true);
      });
      window.addEventListener('keyup', (e) => { this.codes[e.code] = false; const a = KEYMAP[e.code]; if (a) this._set(a, false); });
      window.addEventListener('blur', () => { for (const k in this.down) this.down[k] = false; for (const k in this.codes) this.codes[k] = false; });
    },

    _set(a, on) {
      if (on && !this.down[a]) { this.down[a] = true; this.since[a] = performance.now(); this._fire(a); }
      else if (!on) this.down[a] = false;
    },
    _fire(a) { if (this.enabled) this.events.emit('press', a); },
    held(a) { return !!this.down[a]; },
    heldDir() { for (const d of DIRS) if (this.down[d]) return d; return null; },

    /** call once per frame: gamepad polling + key-repeat for directions */
    poll(now) {
      let pads = [];
      if (!this._padBlocked && typeof navigator !== 'undefined' && navigator.getGamepads) { try { pads = navigator.getGamepads(); } catch (e) { this._padBlocked = true; } }   // blocked by permissions policy in some embeds
      const p = pads && Array.prototype.find.call(pads, (x) => x && x.connected);
      if (p) {
        const ax = p.axes[0] || 0, ay = p.axes[1] || 0, b = p.buttons;
        const st = {
          up: (b[12] && b[12].pressed) || ay < -0.5, down: (b[13] && b[13].pressed) || ay > 0.5,
          left: (b[14] && b[14].pressed) || ax < -0.5, right: (b[15] && b[15].pressed) || ax > 0.5,
          confirm: b[0] && b[0].pressed, cancel: b[1] && b[1].pressed, menu: b[9] && b[9].pressed, skip: b[5] && b[5].pressed, auto: b[3] && b[3].pressed,
        };
        for (const a in st) {
          const on = !!st[a];
          if (on && !this.padPrev[a]) { this.lastDevice = 'gamepad'; this.padDown = this.padDown || {}; this._set(a, true); }
          if (!on && this.padPrev[a]) this._set(a, false);
          this.padPrev[a] = on;
        }
      }
      // key repeat for menu navigation (World uses held() instead)
      for (const d of DIRS) {
        if (this.down[d] && now - this.since[d] > 380) { this.since[d] = now - 280; this._fire(d); }
      }
    },
  };

  TS.Input = Input;
})(typeof window !== 'undefined' ? window : globalThis);
