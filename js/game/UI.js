/* ============================================================================
 * UI.js  —  DOM overlay on top of the canvas: screen stack, HUD, toasts, fades,
 *           the dialogue box (typewriter, portraits, choices, skip/auto)
 * Screens (menus, shop, phone, ...) live in Screens.js and use UI.menu() etc.
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;
  const T = (k, f, vars) => TS.util.fmt(TS.Strings.get('ui.' + k, f), vars);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const WEATHER_ICON = { sunny: '☀', cloudy: '☁', rain: '☂' };

  function h(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }

  const UI = {
    T, h, sleep, WEATHER_ICON,
    root: null, stack: [], busy: false, hud: null, toastBox: null, fade: null, hint: null, mute: false,
    mode: 'title',            // 'title' | 'game' | 'ending'

    init(rootEl) {
      this.root = rootEl;
      this.layer = h('div', 'ui-layer'); rootEl.appendChild(this.layer);
      this.hud = this._buildHUD(); this.layer.appendChild(this.hud.el);
      this.hint = h('div', 'hint'); this.layer.appendChild(this.hint);
      this.toastBox = h('div', 'toasts'); rootEl.appendChild(this.toastBox);
      this.banner = h('div', 'banner hidden'); rootEl.appendChild(this.banner);
      this.fade = h('div', 'fade'); rootEl.appendChild(this.fade);
      this.hud.el.classList.add('hidden');
      this._listen();
    },

    // ------------------------------------------------------------------ screen stack
    push(screen) {
      this.stack.push(screen);
      this.layer.appendChild(screen.el);
      screen.ui = this;
      if (screen.onShow) screen.onShow();
      this._refreshHint();
      return screen;
    },
    pop(screen) {
      const top = screen || this.top();
      const i = this.stack.indexOf(top);
      if (i < 0) return;
      this.stack.splice(i, 1);
      if (top.el.parentNode) top.el.parentNode.removeChild(top.el);
      if (top.onHide) top.onHide();
      const t = this.top(); if (t && t.onResume) t.onResume();
      this._refreshHint();
    },
    top() { return this.stack[this.stack.length - 1]; },
    popAll() { while (this.stack.length) this.pop(); },
    isWorldActive() { return this.mode === 'game' && !this.stack.length && !this.busy; },

    // ------------------------------------------------------------------ input routing
    press(a) {
      if (this.busy) return;
      const t = this.top();
      if (t) { if (t.onPress) t.onPress(a); return; }
      if (this.mode !== 'game') return;
      if (a === 'confirm') { const f = TS.World.interact(); if (f) this.onInteract(f); }
      else if (a === 'menu') TS.Screens.openPhone();
      else if (a === 'photo' && TS.Photo) TS.Photo.snap();
    },
    update(dt) { const t = this.top(); if (t && t.update) t.update(dt); this._updateHUD(); },

    // ------------------------------------------------------------------ HUD
    _buildHUD() {
      const el = h('div', 'hud');
      const left = h('div', 'hud-box hud-time'), mid = h('div', 'hud-place'), right = h('div', 'hud-box hud-stats');
      const day = h('div', 'hud-day'), pips = h('div', 'hud-pips'), weather = h('span', 'hud-weather'), money = h('div', 'hud-money');
      const slotNames = h('div', 'hud-slot');
      const p = [0, 1, 2, 3].map(() => h('i')); p.forEach((i) => pips.appendChild(i));
      const topRow = h('div', 'hud-row'); topRow.appendChild(day); topRow.appendChild(weather);
      left.appendChild(topRow); left.appendChild(slotNames); left.appendChild(pips);
      const nextPromise=h('div','hud-next-promise');left.appendChild(nextPromise);
      const statEls = {};
      TS.GameState.STATS.forEach((s) => {
        const row = h('div', 'stat'); const n = h('span', 'stat-n', T('stat.' + s, TS.util.cap(s))); const bar = h('div', 'stat-bar'); const fill = h('i'); bar.appendChild(fill);
        const v = h('span', 'stat-v'); row.appendChild(n); row.appendChild(bar); row.appendChild(v); right.appendChild(row); statEls[s] = { fill, v };
      });
      right.appendChild(money);
      el.appendChild(left); el.appendChild(mid); el.appendChild(right);
      return { el, day, slotNames, pips: p, weather, money, place: mid, statEls, nextPromise, last: '' };
    },
    _updateHUD() {
      if (this.mode !== 'game') return;
      const g = TS.GameState, H = this.hud;
      const key = [g.day, g.slot, g.money, g.stats.charm, g.stats.intellect, g.stats.fitness, g.location.map, g.weather(), TS.Strings.lang, Object.values(g.promises?.byId||{}).filter(x=>x.status==='accepted').map(x=>x.id+':'+x.hasConflict).join(',')].join('|');
      if (key === H.last) return; H.last = key;
      H.day.textContent = T('hud.day', 'Day {n}/{max}', { n: g.day, max: g.daysTotal() }) + ' · ' + T('wd.' + g.weekday(), TS.util.cap(g.weekday()));
      H.slotNames.textContent = T('slot.' + g.slotName(), TS.util.cap(g.slotName()));
      H.pips.forEach((p, i) => { p.className = i === g.slot ? 'on' : i < g.slot ? 'past' : ''; });
      H.weather.textContent = WEATHER_ICON[g.weather()] + ' ' + T('weather.' + g.weather(), TS.util.cap(g.weather()));
      H.weather.className = 'hud-weather w-' + g.weather();
      H.money.textContent = '● ' + g.money + ' ' + T('hud.coins', 'coins');
      const accepted = TS.PromiseManager ? TS.PromiseManager.list('accepted').sort((a,b)=>a.dueDay-b.dueDay) : [];
      const appointment=accepted[0];
      H.nextPromise.textContent = appointment ? '♡  Ngày ' + appointment.dueDay + '  ·  ' + (TS.Data.characters[appointment.owner]?.name || appointment.owner) : '';
      H.nextPromise.classList.toggle('urgent',!!(appointment && (appointment.dueDay-g.day<=1 || appointment.hasConflict)));
      const cap = TS.Data.config.statCap || 10;
      TS.GameState.STATS.forEach((s) => { H.statEls[s].fill.style.width = (g.stats[s] / cap * 100) + '%'; H.statEls[s].v.textContent = g.stats[s]; });
      const m = TS.Data.maps[g.location.map]; H.place.textContent = m ? TS.Data.t(m, 'name') : '';
    },
    showHUD(b) { this.hud.el.classList.toggle('hidden', !b); this.hint.classList.toggle('hidden', !b); },
    _refreshHint() {
      const show = this.mode === 'game' && !this.stack.length;
      this.hint.classList.toggle('hidden', !show);
    },
    updateHint(focusLabel) {
      if (this.hint._last === focusLabel) return; this.hint._last = focusLabel;
      this.hint.textContent = '';
      if (focusLabel) { const a = h('b', '', focusLabel); this.hint.appendChild(h('span', 'key', 'E')); this.hint.appendChild(a); }
      this.hint.appendChild(h('span', 'dim', T('hint.menu', 'Esc: Menu')));
    },

    // ------------------------------------------------------------------ toasts / banner / fade
    toast(text, kind) {
      if (this.mute) return;
      const t = h('div', 'toast ' + (kind || ''), text);
      this.toastBox.appendChild(t);
      while (this.toastBox.children.length > 5) this.toastBox.removeChild(this.toastBox.firstChild);
      setTimeout(() => t.classList.add('out'), 2600);
      setTimeout(() => { if (t.parentNode) t.parentNode.removeChild(t); }, 3200);
    },
    async showBanner(lines, ms) {
      this.banner.textContent = '';
      lines.forEach((l, i) => this.banner.appendChild(h('div', i === 0 ? 'banner-big' : 'banner-small', l)));
      this.banner.classList.remove('hidden');
      await sleep(ms || 1300);
      this.banner.classList.add('hidden');
    },
    async fadeOut(ms) { this.fade.style.transition = 'opacity ' + (ms || 250) + 'ms'; this.fade.classList.add('on'); await sleep(ms || 250); },
    async fadeIn(ms) { this.fade.style.transition = 'opacity ' + (ms || 250) + 'ms'; this.fade.classList.remove('on'); await sleep(ms || 250); },

    _listen() {
      const GS = TS.GameState;
      GS.events.on('toast', (t) => {
        if (t.kind === 'money') this.toast((t.amount > 0 ? '+' : '') + t.amount + ' ' + T('hud.coins', 'coins'), 'money');
        else if (t.kind === 'stat') this.toast(T('toast.stat', '{stat} {sign}{n}', { stat: T('stat.' + t.stat, TS.util.cap(t.stat)), sign: t.amount > 0 ? '+' : '', n: t.amount }), 'stat');
        else if (t.kind === 'item') this.toast((t.amount > 0 ? '+' : '') + t.amount + ' ' + TS.Data.itemName(t.item), 'item');
        else if (t.kind === 'journal') this.toast(T('toast.journal', 'Journal updated: {title}', { title: t.title }), 'journal');
        else if (t.kind === 'text') this.toast(t.text);
      });
      GS.events.on('affection', (a) => {
        const c = TS.Data.characters[a.heroine]; const name = TS.Data.t(c, 'name');
        if (a.stageAfter > a.stageBefore) { this.toast(T('toast.stageUp', '{name}: {stage}!', { name, stage: TS.Affection.stageName(a.heroine) }), 'heart'); TS.Audio.sfx('heart'); }
        else if (a.delta > 0) this.toast('♥ ' + name, 'heart');
        else if (a.delta < 0) this.toast('♡ ' + name + ' ↓', 'heart down');
      });
      TS.Flow.events.on('settled', (steps) => this._onSettled(steps));
      TS.DM.events.on('view', (v) => this._onDialogueView(v));
      TS.World.events.on('transition', (t) => this.doTransition(t));
      TS.World.events.on('blocked', (m) => { if (m) this.toast(m, 'warn'); });
      TS.World.events.on('entered', (mapId) => {
        if (this.mode !== 'game') return;
        const map=TS.Data.maps[mapId];if(!map)return;
        if(this._stamp && this._stamp.parentNode)this._stamp.remove();
        const stamp=h('div','location-stamp');
        stamp.appendChild(h('small','', T('stamp.region','SHIOMI COVE') + '  •  ' + String(TS.Strings.get('map.' + mapId + '.kicker', mapId)).toUpperCase()));
        stamp.appendChild(h('span','',TS.Data.t(map,'name')));
        this.root.appendChild(stamp);this._stamp=stamp;
        setTimeout(()=>stamp.classList.add('out'),1800);
        setTimeout(()=>{if(stamp.parentNode)stamp.remove();},2600);
      });
    },

    // ------------------------------------------------------------------ world interaction
    onInteract(f) {
      if (f.type === 'heroine') TS.Screens.openHeroineMenu(f.id);
      else if (f.type === 'npc') {
        if (TS.Flow.villager(f.npc.id) && Object.keys(TS.Flow.villager(f.npc.id)).length) { if (f.e) f.e.bubble = null; TS.Screens.openVillagerMenu(f.npc); return; }
        const text = TS.Flow.ambientLine(f.npc);
        TS.DM.startInline([{ speaker: 'npc:' + TS.Strings.get(f.npc._k + '.name', f.npc.name), text }], { kind: 'npc', slotCost: 0 });
      } else if (f.type === 'hotspot') TS.Screens.openHotspot(f.hs);
    },

    async doTransition(t) {
      if (this.busy) return;
      this.busy = true; TS.World.freeze(true);
      TS.Audio.sfx('confirm');
      await this.fadeOut(200);
      const p = TS.Flow.spawnPos(t.to, t.spawn);
      TS.World.enter(t.to, p.x, p.y, t.dir || 'down');
      TS.Flow.recordSightings();
      await this.fadeIn(220);
      TS.World.freeze(false); this.busy = false;
      this.afterArrive();
    },

    /** after entering a map or after the clock moved: events that start by themselves */
    afterArrive() {
      if (TS.DM.active || this.stack.length) return;
      const ev = TS.Flow.autoEvent();
      if (ev) { TS.World.freeze(true); TS.Flow.startEvent(ev); }
    },

    async _onSettled(steps) {
      // the dialogue screen is closed first, then the consequences play out one by one
      const d = this.stack.find((s) => s.isDialogue);
      if (d) this.pop(d);
      if (this.mode !== 'game') return;
      this.busy = true; TS.World.freeze(true);
      let ended = false, forced = null;
      for (const st of steps) {
        if (st.type === 'teleport') { await this.fadeOut(180); TS.World.enter(st.map, st.x, st.y); await this.fadeIn(180); }
        else if (st.type === 'slot') {
          const g = TS.GameState;
          if (st.newDay) {
            await this.fadeOut(350);
            TS.World.reloadEntities();
            await this.showBanner([T('banner.day', 'Day {n}', { n: st.day }), T('wd.' + g.weekday(), TS.util.cap(g.weekday())) + ' · ' + WEATHER_ICON[st.weather] + ' ' + T('weather.' + st.weather, st.weather)], 1500);
            await this.fadeIn(350);
          } else {
            await this.fadeOut(160); TS.World.reloadEntities();
            await this.showBanner([T('slot.' + g.slotName(), TS.util.cap(g.slotName()))], 650);
            await this.fadeIn(160);
          }
        } else if (st.type === 'autosave') this.toast(T('toast.autosave', 'Autosaved'), 'save');
        else if (st.type === 'forced') { forced = st; break; }
        else if (st.type === 'ending') { ended = st; break; }
      }
      TS.World.reloadEntities();
      if (ended) { this.busy = false; TS.World.freeze(true); TS.Screens.openEnding(ended.id); return; }
      if (forced) {
        // stay "busy" until the event is on screen, so nothing can start a second dialogue during the fade
        await this.fadeOut(220);
        TS.Flow.beginForced(forced);
        const l = TS.GameState.location; TS.World.enter(l.map, l.x, l.y, l.dir);
        this.busy = false;
        await this.fadeIn(220);
        return;
      }
      this.busy = false;
      TS.World.freeze(false);
      this.afterArrive();
    },

    // ------------------------------------------------------------------ dialogue screen
    _onDialogueView(v) {
      let d = this.stack.find((s) => s.isDialogue);
      if (!d) { TS.World.freeze(true); d = this.push(new DialogueScreen()); }
      d.show(v);
    },
  };

  // =============================================================================== DialogueScreen
  class DialogueScreen {
    constructor() {
      this.isDialogue = true;
      const el = this.el = h('div', 'dlg');
      this.backdrop = h('div', 'dlg-bg'); el.appendChild(this.backdrop);
      this.portraitWrap = h('div', 'dlg-portrait'); this.canvas = document.createElement('canvas'); this.canvas.width = 300; this.canvas.height = 390;
      this.portraitWrap.appendChild(this.canvas); el.appendChild(this.portraitWrap);
      this.rivalPortrait = h('img','dlg-rival hidden');
      this.rivalPortrait.alt='Kaito';
      this.rivalPortrait.src=(root.TS_PAINTED_ASSETS || {}).kaito || (root.TS_EMBEDDED_ART || {}).portrait_kaito || '';
      el.appendChild(this.rivalPortrait);
      this.choicesEl = h('div', 'dlg-choices'); el.appendChild(this.choicesEl);
      this.box = h('div', 'dlg-box'); el.appendChild(this.box);
      this.nameEl = h('div', 'dlg-name'); this.textEl = h('div', 'dlg-text'); this.nextEl = h('div', 'dlg-next', '▼');
      this.box.appendChild(this.nameEl); this.box.appendChild(this.textEl); this.box.appendChild(this.nextEl);
      const tools = h('div', 'dlg-tools');
      this.skipBtn = h('button', 'mini', T('dlg.skip', 'Skip')); this.autoBtn = h('button', 'mini', T('dlg.auto', 'Auto'));
      this.logBtn = h('button', 'mini', T('dlg.log', 'Log'));
      tools.appendChild(this.autoBtn); tools.appendChild(this.skipBtn); tools.appendChild(this.logBtn); this.box.appendChild(tools);
      this.skipBtn.onclick = (e) => { e.stopPropagation(); this.skipOn = !this.skipOn; this._tools(); };
      this.autoBtn.onclick = (e) => { e.stopPropagation(); this.autoOn = !this.autoOn; this._tools(); };
      this.logBtn.onclick = (e) => { e.stopPropagation(); this.toggleLog(); };
      this.logEl = h('div', 'dlg-log hidden'); el.appendChild(this.logEl);
      this.history = [];
      el.addEventListener('click', () => this._confirm());
      this.full = ''; this.shown = 0; this.complete = true; this.waitT = 0; this.view = null; this.sel = 0; this.skipOn = false; this.autoOn = false;
    }
    onShow() {}
    _tools() { this.skipBtn.classList.toggle('on', this.skipOn); this.autoBtn.classList.toggle('on', this.autoOn); }
    toggleLog() {
      const open = this.logEl.classList.toggle('hidden') === false;
      if (open) {
        this.logEl.textContent = '';
        this.history.slice(-40).forEach((l) => { const r = h('div', 'log-row'); r.appendChild(h('b', '', l.name ? l.name + ': ' : '')); r.appendChild(document.createTextNode(l.text)); this.logEl.appendChild(r); });
        this.logEl.scrollTop = this.logEl.scrollHeight;
      }
    }

    show(v) {
      this.mg = null;
      this.view = v; this.choicesEl.textContent = ''; this.choicesEl.classList.add('hidden'); this.sel = 0; this.waitT = 0;
      if (v.type === 'minigame') { this.box.classList.add('hidden'); this.portraitWrap.classList.add('hidden'); this._minigame(v); return; }
      this.box.classList.remove('hidden');
      // backdrop: event scene art, or just a dim over the world
      const story = TS.DM.session && TS.DM.session.id || '';
      const keyArt = {
        mira_e3:'cg_mira_injury',yuki_e4:'cg_yuki_manuscript',rin_e1:'cg_rin_arcade',mira_confession:'cg_mira_date',mira_outing_jog:'cg_mira_date'
      };
      const sceneKey = keyArt[story] || v.bg;
      const bg = sceneKey ? TS.Art.bgStyle(sceneKey) : '';
      this.backdrop.style.background = bg || '';
      this.backdrop.className = 'dlg-bg' + (bg ? ' scene' : ' dim');
      this.el.dataset.storyScene = sceneKey || 'world';
      const rivalPresent = /^(ntr_|guard_|lost_to_rival_|after_|haunt_|toast_|rival_)/.test(story);
      const isKaitoSpeaker = v.portrait && v.portrait.id === 'kaito';
      this.rivalPortrait.classList.toggle('hidden', !rivalPresent || isKaitoSpeaker);
      this.el.classList.toggle('rival-scene', rivalPresent && !isKaitoSpeaker);
      this.el.dataset.heroine = v.portrait?.id || '';
      // Dialogue art is displayed for the active speaker; narrator lines
      // reveal the environment/CG unobstructed.
      if (v.portrait) {
        this.portraitWrap.classList.remove('hidden');
        TS.Art.drawPortrait(this.canvas.getContext('2d'), v.portrait.id, v.portrait.expr, 300, 390, v.portrait.dim);
        this.portraitWrap.classList.toggle('dim', !!v.portrait.dim);
      } else this.portraitWrap.classList.add('hidden');
      this.nameEl.textContent = v.name || '';
      this.nameEl.style.visibility = v.name ? 'visible' : 'hidden';
      const c = v.speaker && TS.Data.characters[v.speaker];
      this.nameEl.style.background = c ? c.color : '';
      this.box.classList.toggle('narr', !!v.italic);
      if (v.type === 'line') this._type(v.text);
      else if (v.type === 'choice') {
        if (v.prompt) this._type(v.prompt); else { this.full = ''; this.textEl.textContent = ''; this.complete = true; }
        this._renderChoices();
      }
    }

    _type(text) {
      this.full = text; this.shown = 0; this.complete = false; this.textEl.textContent = ''; this.nextEl.style.visibility = 'hidden';
      this.history.push({ name: this.view && this.view.name, text });
      if (this.view && this.view.type === 'choice') this.choicesEl.classList.add('hidden');
      if (this.skipOn) this._finishText();
    }
    _finishText() {
      this.shown = this.full.length; this.textEl.textContent = this.full; this.complete = true; this.waitT = 0;
      if (this.view && this.view.type === 'line') this.nextEl.style.visibility = 'visible';
      if (this.view && this.view.type === 'choice') this.choicesEl.classList.remove('hidden');
    }
    _renderChoices() {
      const v = this.view; this.choicesEl.textContent = '';
      v.choices.forEach((c, i) => {
        const b = h('button', 'choice' + (c.enabled ? '' : ' locked'));
        b.appendChild(h('span', 'num', String(i + 1)));
        b.appendChild(h('span', 'ct', c.text));
        if (!c.enabled && c.hint) b.appendChild(h('span', 'hint-lock', c.hint));
        b.onclick = (e) => { e.stopPropagation(); this._pick(i); };
        b.onmouseenter = () => { this.sel = i; this._markSel(); };
        this.choicesEl.appendChild(b);
      });
      this.sel = Math.max(0, v.choices.findIndex((c) => c.enabled));
      this._markSel();
      if (this.complete) this.choicesEl.classList.remove('hidden');
    }
    _markSel() { Array.prototype.forEach.call(this.choicesEl.children, (b, i) => b.classList.toggle('sel', i === this.sel)); }
    _pick(i) {
      const c = this.view.choices[i]; if (!c || !c.enabled) { TS.Audio.sfx('error'); return; }
      if (!this.complete) { this._finishText(); }
      TS.Audio.sfx('confirm');
      this.history.push({ name: TS.GameState.playerName, text: c.text });
      TS.DM.choose(c.index);
    }
    _confirm() {
      if (!this.logEl.classList.contains('hidden')) { this.toggleLog(); return; }
      const v = this.view; if (!v) return;
      if (!this.complete) { this._finishText(); return; }
      if (v.type === 'line') { TS.Audio.sfx('text'); TS.DM.advance(); }
      else if (v.type === 'choice') this._pick(this.sel);
    }
    onPress(a) {
      const v = this.view; if (!v) return;
      if (this.mg) { this.mg.onPress(a); return; }
      if (a === 'confirm') this._confirm();
      else if (a === 'auto') { this.autoOn = !this.autoOn; this._tools(); }
      else if (a === 'menu' || a === 'cancel') { if (!this.logEl.classList.contains('hidden')) this.toggleLog(); }
      else if (v.type === 'choice' && this.complete) {
        const n = v.choices.length;
        if (a === 'up') { this.sel = (this.sel + n - 1) % n; this._markSel(); }
        else if (a === 'down') { this.sel = (this.sel + 1) % n; this._markSel(); }
      }
    }
    update(dt) {
      const v = this.view; if (!v) return;
      if (this.mg) { this.mg.update(dt); return; }
      const skip = this.skipOn || TS.Input.held('skip');
      if (!this.complete) {
        const cps = [22, 40, 70, 130][TS.util.clamp((TS.Audio.settings.textSpeed || 2) - 1, 0, 3)] * (skip ? 12 : 1);
        const before = Math.floor(this.shown);
        this.shown += dt * cps;
        const n = Math.min(this.full.length, Math.floor(this.shown));
        if (n !== before) { this.textEl.textContent = this.full.slice(0, n); if (n % 3 === 0 && !skip) TS.Audio.sfx('text'); }
        if (this.shown >= this.full.length) this._finishText();
      } else if (v.type === 'line') {
        this.waitT += dt;
        if (skip && this.waitT > 0.04) { TS.DM.advance(); }
        else if (this.autoOn && this.waitT > 0.7 + this.full.length * 0.03) { TS.DM.advance(); }
      } else if (v.type === 'choice' && skip) { /* never auto-skip a choice */ }
      // number keys pick choices
    }
    _minigame(v) {
      const self = this;
      this.mg = TS.MiniGames.run(v.game, v.params, (tier) => {
        self.mg = null;
        if (self.view === v) { TS.DM.resolveMinigame(tier); }
      }, this);
    }
  }
  UI.DialogueScreen = DialogueScreen;

  // number keys for choices
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', (e) => {
      const d = UI.top && UI.top();
      if (d && d.isDialogue && d.view && d.view.type === 'choice' && d.complete && /^Digit[1-9]$/.test(e.code)) d._pick(Number(e.code.slice(5)) - 1);
      else if (d && d.isDialogue && d.mg && d.mg.numKey && /^Digit[1-9]$/.test(e.code)) d.mg.numKey(Number(e.code.slice(5)) - 1);
    });
  }

  TS.UI = UI;
})(typeof window !== 'undefined' ? window : globalThis);
