/* ============================================================================
 * Screens.js  —  every menu: title, name entry, heroine action menu, gifts,
 * outings, hotspots, shops, phone (status / items / relationships / journal /
 * places / system), save-load, settings, confirm, ending.
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;
  const UI = TS.UI, h = UI.h, T = UI.T;
  const GS = () => TS.GameState;

  // ----------------------------------------------------------------- small helpers
  function heartsEl(v) {
    const w = h('span', 'hearts');
    for (let i = 0; i < 5; i++) {
      const f = TS.util.clamp(v - i, 0, 1), s = h('span', 'heart ' + (f >= 1 ? 'full' : f >= 0.5 ? 'half' : 'empty'), '♥');
      w.appendChild(s);
    }
    return w;
  }
  function portraitCanvas(id, expr, w, hh) {
    const c = document.createElement('canvas'); c.width = w; c.height = hh; c.className = 'pcanvas';
    c.dataset.heroine = id;
    c.dataset.expr = expr || 'neutral';
    TS.Art.drawPortrait(c.getContext('2d'), id, expr || 'neutral', w, hh); return c;
  }
  const name = (id) => TS.Data.t(TS.Data.characters[id], 'name');
  const itemName = (id) => TS.Data.itemName(id);
  const LEVEL_LABEL = { love: ['♥♥', 'lvl-love', 'love'], like: ['♥', 'lvl-like', 'like'], neutral: ['·', 'lvl-neutral', 'neutral'], dislike: ['✕', 'lvl-dislike', 'dislike'] };
  const slotLabel = (i) => T('slot.' + GS().SLOTS[i], TS.util.cap(GS().SLOTS[i]));
  const wdLabel = (d) => T('wd.' + d, TS.util.cap(d));

  // =============================================================================== generic menu
  class MenuScreen {
    constructor(o) {
      this.o = o; this.items = o.items; this.sel = o.sel || 0;
      const el = this.el = h('div', 'screen menu-screen ' + (o.className || ''));
      el.addEventListener('click', (e) => { if (e.target === el && !o.noBackdropClose) this.cancel(); });
      const panel = this.panel = h('div', 'panel');
      if (o.header) panel.appendChild(o.header);
      if (o.title) panel.appendChild(h('div', 'panel-title', o.title));
      if (o.subtitle) panel.appendChild(h('div', 'panel-sub', o.subtitle));
      this.listEl = h('div', 'rows'); panel.appendChild(this.listEl);
      this.descEl = h('div', 'rows-desc'); panel.appendChild(this.descEl);
      if (o.footer) panel.appendChild(h('div', 'panel-foot', o.footer));
      el.appendChild(panel);
      this.render();
    }
    render() {
      this.listEl.textContent = '';
      this.items.forEach((it, i) => {
        const row = h('div', 'row' + (it.disabled ? ' disabled' : '') + (it.className ? ' ' + it.className : ''));
        if (it.icon) row.appendChild(h('span', 'ricon', it.icon));
        row.appendChild(h('span', 'rlabel', it.label));
        if (it.right !== undefined) { const r = h('span', 'rright'); if (it.right instanceof Node) r.appendChild(it.right); else r.textContent = it.right; row.appendChild(r); }
        row.onmouseenter = () => { this.sel = i; this.mark(); };
        row.onclick = (e) => { e.stopPropagation(); this.sel = i; this.mark(); this.choose(); };
        this.listEl.appendChild(row);
      });
      this.mark();
    }
    mark() {
      Array.prototype.forEach.call(this.listEl.children, (r, i) => r.classList.toggle('sel', i === this.sel));
      const it = this.items[this.sel];
      this.descEl.textContent = it ? (it.disabled && it.reason ? it.reason : it.desc || '') : '';
      this.descEl.classList.toggle('warn', !!(it && it.disabled));
      const r = this.listEl.children[this.sel]; if (r && r.scrollIntoView) r.scrollIntoView({ block: 'nearest' });
    }
    choose() {
      const it = this.items[this.sel]; if (!it) return;
      if (it.disabled) { TS.Audio.sfx('error'); return; }
      TS.Audio.sfx('confirm');
      if (it.onSelect) it.onSelect(this);
    }
    cancel() { TS.Audio.sfx('cancel'); if (this.o.onCancel) this.o.onCancel(this); else this.close(); }
    close() { UI.pop(this); }
    onPress(a) {
      const n = this.items.length;
      if (a === 'up') { this.sel = (this.sel + n - 1) % n; this.mark(); }
      else if (a === 'down') { this.sel = (this.sel + 1) % n; this.mark(); }
      else if (a === 'confirm') this.choose();
      else if (a === 'menu' || a === 'cancel') this.cancel();
      else if ((a === 'left' || a === 'right') && this.o.onSide) this.o.onSide(a, this);
    }
  }

  // =============================================================================== the screens object
  const Screens = {
    MenuScreen,

    menu(o) { return UI.push(new MenuScreen(o)); },

    confirm(text, yes, no, labels) {
      return this.menu({
        title: text, className: 'confirm', noBackdropClose: true,
        items: [{ label: (labels && labels[0]) || T('yes', 'Yes'), onSelect: (m) => { m.close(); if (yes) yes(); } }, { label: (labels && labels[1]) || T('no', 'No'), onSelect: (m) => { m.close(); if (no) no(); } }],
        sel: 1, onCancel: (m) => { m.close(); if (no) no(); },
      });
    },

    // ------------------------------------------------------------------ heroine menu
    openHeroineMenu(id) {
      const c = TS.Data.characters[id], g = GS();
      const header = h('div', 'hero-head');
      header.appendChild(portraitCanvas(id, 'neutral', 80, 104));
      const info = h('div', 'hero-info');
      info.appendChild(h('div', 'hero-name', name(id))); info.appendChild(h('div', 'hero-title', TS.Data.t(c, 'title')));
      info.appendChild(heartsEl(TS.Affection.hearts(id))); info.appendChild(h('div', 'hero-stage', TS.Affection.stageName(id)));
      header.appendChild(info);
      const marker = TS.Flow.hasMarker(id), cost = T('costSlot', 'Uses 1 time slot.');
      const gifts = TS.Flow.giftableItems();
      const items = [];
      items.push({ label: T('act.talk', 'Talk') + (marker ? '  ★' : ''), desc: marker ? T('act.talkEvent', 'She has something to tell you. ') + cost : cost, onSelect: (m) => { UI.popAll(); TS.Flow.startTalk(id); } });
      items.push({
        label: T('act.gift', 'Give a gift'), desc: T('act.giftDesc', 'Free action. One gift per person per day.'),
        disabled: !TS.Flow.canGift(id) || !gifts.length, reason: !TS.Flow.canGift(id) ? T('reason.gifted', 'You already gave her something today.') : T('reason.noItems', 'Your bag has nothing to give. The shops sell gifts.'),
        onSelect: () => Screens.openGiftPicker(id),
      });
      const outs = TS.Flow.outings(id);
      if (outs.length) items.push({ label: T('act.outing', 'Invite out'), desc: T('act.outingDesc', 'Spend a slot together somewhere. Costs vary.'), onSelect: () => Screens.openOutingPicker(id) });
      TS.Flow.specials(id).forEach((ev) => items.push({ label: TS.Strings.get(ev._k + '.menuLabel', ev.menuLabel), desc: cost, className: 'special', onSelect: () => { UI.popAll(); TS.Flow.startEvent(ev); } }));
      items.push({ label: T('back', 'Back'), onSelect: (m) => m.close() });
      return this.menu({ header, items, className: 'hero-menu' });
    },

    // ------------------------------------------------------------------ villagers: chat / gift / favor / gossip
    openVillagerMenu(npc) {
      const F = TS.Flow, id = npc.id, nm = TS.Strings.get(npc._k + '.name', npc.name), speaker = 'npc:' + nm;
      const say = (text, notes, after) => {
        UI.popAll();
        TS.DM.startInline([{ speaker, text }].concat(after || []), { kind: 'npc', slotCost: 0 });
        (notes || []).forEach((n) => UI.toast(n, 'good'));
      };
      const header = h('div', 'hero-head');
      const info = h('div', 'hero-info');
      info.appendChild(h('div', 'hero-name', nm));
      const th = (TS.Data.villagers && TS.Data.villagers.levels) || [0, 2, 5, 9], pts = F.friendPts(id), lv = F.friendLevel(id);
      const nxt = th[lv + 1];
      info.appendChild(h('div', 'hero-stage', F.friendName(id) + (nxt !== undefined ? '  ·  ' + pts + '/' + nxt : '  ·  ♥ max')));
      const bar = h('div', 'stat-bar'); const fill = h('i'); fill.style.width = (nxt === undefined ? 100 : Math.round((pts - th[lv]) / (nxt - th[lv]) * 100)) + '%'; bar.appendChild(fill); info.appendChild(bar);
      header.appendChild(info);
      const items = [];
      items.push({ label: T('act.chat', 'Chat'), desc: T('act.chatDesc', 'Free. Chatting once per time slot builds friendship.'), onSelect: () => { const r = F.npcChat(npc); say(r.text, r.notes, r.bond ? [{ speaker, text: r.bond }] : null); } });
      const gifts = F.giftableItems();
      items.push({ label: T('act.gift', 'Give a gift'), desc: T('act.villGiftDesc', 'Free. Once per person per day. Favourites mean more.'), disabled: !F.npcCanGift(id) || !gifts.length, reason: !F.npcCanGift(id) ? T('reason.vgifted', 'You already gave them something today.') : T('reason.noItems', 'Your bag has nothing to give. The shops sell gifts.'), onSelect: () => Screens.openVillagerGiftPicker(npc, say) });
      const fv = F.npcFavor(id);
      if (fv) {
        const it = itemName(fv.f.item);
        if (fv.has) items.push({ label: T('act.favorDeliver', 'Deliver: {item}', { item: it }), desc: TS.Strings.get('villager.' + id + '.favor.hint', fv.f.hint), className: 'special', onSelect: () => { const r = F.npcFavorDone(id); if (r) say(r.text, r.notes); } });
        else items.push({ label: fv.asked ? T('act.favorWants', 'Favor: needs {item}', { item: it }) : T('act.favorAsk', 'Ask if they need help'), desc: fv.asked ? TS.Strings.get('villager.' + id + '.favor.hint', fv.f.hint) : T('act.favorAskDesc', 'Maybe there is something you can do for them.'), onSelect: () => say(F.npcFavorAsk(id)) });
      }
      const gs = F.npcGossip(id), hasAny = (F.villager(id).gossip || []).length;
      if (hasAny) items.push({ label: T('act.gossip', 'Ask for gossip'), desc: T('act.gossipDesc', 'Villagers know things. Get to know them better to hear more.'), disabled: !gs, reason: T('reason.noGossip', 'Nothing new yet. Befriend them or come back later.'), onSelect: () => { const t = F.npcGossipTake(id); if (t) { UI.toast(T('toast.gossip', 'New tip noted on her page'), 'good'); say(t); } } });
      items.push({ label: T('back', 'Back'), onSelect: (m) => m.close() });
      return this.menu({ header, items, className: 'hero-menu' });
    },

    openVillagerGiftPicker(npc, say) {
      const g = GS(), id = npc.id, v = TS.Flow.villager(id);
      const items = TS.Flow.giftableItems().map((it) => {
        const d = TS.Data.items[it], right = h('span', 'gift-right'); right.appendChild(h('span', 'qty', '×' + g.inventory[it]));
        return { icon: d.icon, label: itemName(it), right, desc: TS.Data.t(d, 'desc'), onSelect: () => {
          const r = TS.Flow.npcGift(npc, it); if (!r) return;
          const lines = r.liked ? ['Oh! This is exactly what I wanted. Thank you!', 'You really know how to make someone feel noticed.'] : ['Oh, for me? How kind. Thank you.', 'That is thoughtful of you.'];
          const k = r.liked ? 0 : 1;
          say(TS.Strings.get('villager.gift.' + (r.liked ? 'like' : 'ok') + '.0', lines[0]), r.notes);
        } };
      });
      items.push({ label: T('back', 'Back'), onSelect: (m) => m.close() });
      return this.menu({ title: T('act.giftTitle', 'Give {name} a gift', { name: TS.Strings.get(npc._k + '.name', npc.name) }), items, className: 'gift-menu' });
    },

    openGiftPicker(id) {
      const g = GS(), known = (g.knowledge.gifts || {})[id] || {};
      const items = TS.Flow.giftableItems().map((it) => {
        const lv = known[it], d = TS.Data.items[it];
        const right = h('span', 'gift-right'); right.appendChild(h('span', 'qty', '×' + g.inventory[it]));
        if (lv) { const L = LEVEL_LABEL[lv]; right.appendChild(h('span', 'lvl ' + L[1], L[0])); }
        return { icon: d.icon, label: itemName(it), right, desc: TS.Data.t(d, 'desc') + (lv ? '' : ' ' + T('gift.unknown', '(You are not sure how she will feel.)')), onSelect: () => { UI.popAll(); TS.Flow.giveGift(id, it); } };
      });
      items.push({ label: T('back', 'Back'), onSelect: (m) => m.close() });
      return this.menu({ title: T('act.giftTitle', 'Give {name} a gift', { name: name(id) }), items, className: 'gift-menu' });
    },

    openOutingPicker(id) {
      const items = TS.Flow.outings(id).map((o) => ({
        label: TS.Strings.get(o.outing._k + '.label', o.outing.label),
        right: o.outing.cost ? o.outing.cost + ' ' + T('hud.coins', 'coins') : T('free', 'Free'),
        desc: TS.Strings.get(o.outing._k + '.desc', o.outing.desc) + ' ' + T('costSlot', 'Uses 1 time slot.'),
        disabled: !o.enabled, reason: o.reason ? T(o.reason.replace(/^ui\./, ''), o.reason) : '',
        onSelect: () => { UI.popAll(); TS.Flow.startOuting(id, o.outing); },
      }));
      items.push({ label: T('back', 'Back'), onSelect: (m) => m.close() });
      return this.menu({ title: T('act.outingTitle', 'Where to with {name}?', { name: name(id) }), items, className: 'outing-menu' });
    },

    // ------------------------------------------------------------------ hotspot
    openHotspot(hs) {
      if (!hs.entries) {
        TS.Effects.run(hs.effects);
        TS.DM.startInline([{ speaker: 'narrator', text: TS.Strings.get(hs._k + '.text', hs.text) }], { kind: 'look', slotCost: 0 });
        return;
      }
      const items = [];
      hs.entries.forEach((e) => {
        if (e.kind === 'activity') {
          const st = TS.Flow.activityState(e.id), a = TS.Data.activities[e.id];
          const right = (a.earn ? '+' + a.earn : a.price ? '-' + a.price : '');
          items.push({ label: TS.Strings.get(a._k + '.label', a.label), right, desc: TS.Strings.get(a._k + '.desc', a.desc) + ' ' + T('costSlot', 'Uses 1 time slot.'), disabled: !st.enabled, reason: st.reason ? T(st.reason.replace(/^ui\./, ''), st.reason) : '', onSelect: () => { UI.popAll(); TS.Flow.doActivity(e.id); } });
        } else if (e.kind === 'shop') {
          const s = TS.Data.shops[e.id];
          items.push({ label: TS.Strings.get(s._k + '.name', s.name), desc: T('shopDesc', 'Browse and buy items. Free action.'), onSelect: () => Screens.openShop(e.id) });
        } else if (e.kind === 'rest') items.push({ label: T('act.rest', 'Rest for a while'), desc: T('act.restDesc', 'Pass one time slot.'), onSelect: () => { UI.popAll(); TS.Flow.rest(); } });
        else if (e.kind === 'sleep') items.push({ label: T('act.sleep', 'Sleep until morning'), desc: T('act.sleepDesc', 'Skip the rest of the day. Autosaves.'), disabled: !TS.Flow.canSleep(), reason: T('reason.tooEarly', 'It is too early to sleep. Come back in the evening.'), onSelect: () => { UI.popAll(); TS.Flow.sleep(); } });
        else if (e.kind === 'save') items.push({ label: T('act.save', 'Save game'), desc: T('act.saveDesc', 'Write your progress to a slot.'), onSelect: () => Screens.openSaveLoad('save') });
      });
      items.push({ label: T('back', 'Back'), onSelect: (m) => m.close() });
      return this.menu({ title: TS.Strings.get(hs._k + '.label', hs.label), items });
    },

    // ------------------------------------------------------------------ shop
    openShop(shopId) {
      const shop = TS.Data.shops[shopId], g = GS();
      const build = () => shop.stock.map((id) => {
        const it = TS.Data.items[id];
        const right = h('span', 'gift-right'); right.appendChild(h('span', 'price', it.price + ' ' + T('hud.coins', 'coins')));
        if (g.inventory[id]) right.appendChild(h('span', 'qty', T('owned', 'own') + ' ' + g.inventory[id]));
        return { icon: it.icon, label: itemName(id), right, desc: TS.Data.t(it, 'desc'), disabled: g.money < it.price, reason: T('reason.money', 'Not enough coins.'), onSelect: () => { const r = TS.Flow.buy(shopId, id); if (r.ok) { TS.Audio.sfx('coin'); refresh(); } } };
      });
      const m = this.menu({ title: TS.Strings.get(shop._k + '.name', shop.name), subtitle: TS.Strings.get(shop._k + '.greeting', shop.greeting), items: build().concat([{ label: T('back', 'Back'), onSelect: (mm) => mm.close() }]), className: 'shop-menu', footer: '' });
      const moneyEl = h('div', 'shop-money'); m.panel.insertBefore(moneyEl, m.listEl);
      function refresh() {
        const keep = m.sel; m.items = build().concat([{ label: T('back', 'Back'), onSelect: (mm) => mm.close() }]); m.render(); m.sel = keep; m.mark();
        moneyEl.textContent = '● ' + g.money + ' ' + T('hud.coins', 'coins');
      }
      refresh();
      return m;
    },

    // ------------------------------------------------------------------ phone
    openPhone(tab) {
      if (UI.stack.some((s) => s.isPhone)) return;
      return UI.push(new PhoneScreen(tab || 0));
    },

    // ------------------------------------------------------------------ save / load
    openSaveLoad(mode, fromTitle) {
      const list = TS.Save.list().filter((s) => mode === 'load' || s.slot !== 'auto');
      const items = list.map((s) => {
        const label = s.slot === 'auto' ? T('save.auto', 'Autosave') : T('save.slot', 'Slot {n}', { n: s.slot });
        let right = T('save.empty', 'Empty'), desc = '';
        if (s.exists) {
          const m = s.meta;
          right = T('save.summary', '{name} — Day {day}, {slot} — {place}', { name: m.name, day: m.day, slot: slotLabel(m.slot), place: m.place });
          desc = new Date(m.savedAt).toLocaleString() + (m.hearts ? '   ' + m.hearts.map((x) => '♥' + x).join(' ') : '');
        }
        const disabled = mode === 'load' && !s.exists;
        return {
          label, right, desc, disabled, reason: T('save.nothing', 'Nothing saved here.'),
          onSelect: (menu) => {
            if (mode === 'save') {
              const go = () => { if (TS.Save.save(s.slot)) { UI.toast(T('toast.saved', 'Game saved.'), 'save'); TS.Audio.sfx('heart'); menu.items = null; menu.close(); Screens.openSaveLoad('save'); UI.pop(UI.top()); } else UI.toast(T('toast.saveFail', 'Could not save (storage unavailable).'), 'warn'); };
              if (s.exists) Screens.confirm(T('save.overwrite', 'Overwrite this slot?'), () => { TS.Save.save(s.slot); UI.toast(T('toast.saved', 'Game saved.'), 'save'); TS.Audio.sfx('heart'); menu.close(); }); else { TS.Save.save(s.slot); UI.toast(T('toast.saved', 'Game saved.'), 'save'); TS.Audio.sfx('heart'); menu.close(); }
            } else {
              const go = () => { UI.popAll(); TS.Game.loadSlot(s.slot); };
              if (fromTitle) go(); else Screens.confirm(T('save.loadConfirm', 'Load this save? Unsaved progress will be lost.'), go);
            }
          },
        };
      });
      items.push({ label: T('back', 'Back'), onSelect: (m) => m.close() });
      return this.menu({ title: mode === 'save' ? T('save.titleSave', 'Save Game') : T('save.titleLoad', 'Load Game'), items, className: 'save-menu' });
    },

    // ------------------------------------------------------------------ settings
    openSettings() { return UI.push(new SettingsScreen()); },

    // ------------------------------------------------------------------ name entry
    askName(cb) {
      const el = h('div', 'screen name-screen'), panel = h('div', 'panel');
      panel.appendChild(h('div', 'panel-title', T('name.title', 'What is your name?')));
      panel.appendChild(h('div', 'panel-sub', T('name.sub', 'The town will call you this all summer.')));
      const input = document.createElement('input'); input.type = 'text'; input.maxLength = 14; input.value = 'Alex'; input.className = 'name-input'; input.spellcheck = false;
      panel.appendChild(input);
      const ok = h('button', 'big-btn', T('name.ok', 'Begin')); panel.appendChild(ok);
      const back = h('button', 'mini-link', T('back', 'Back')); panel.appendChild(back);
      el.appendChild(panel);
      const scr = { el, onShow() { setTimeout(() => { input.focus(); input.select(); }, 30); }, onPress(a) { if (a === 'cancel') back.onclick(); if (a === 'confirm' && document.activeElement !== input) ok.onclick(); } };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.stopPropagation(); ok.onclick(); } if (e.key === 'Escape') { e.stopPropagation(); back.onclick(); } });
      ok.onclick = () => { const n = input.value.trim() || 'Alex'; UI.pop(scr); cb(n); };
      back.onclick = () => UI.pop(scr);
      return UI.push(scr);
    },

    // ------------------------------------------------------------------ title
    openTitle() {
      UI.mode = 'title'; UI.showHUD(false); TS.World.freeze(true);
      TS.Audio.bgm('bgm_title');
      const el = h('div', 'screen title-screen');
      const sea = h('div', 'title-art'); el.appendChild(sea);
      sea.style.backgroundImage = 'linear-gradient(90deg, rgba(17,20,41,.8) 0%, rgba(24,22,48,.48) 44%, rgba(29,25,55,.08) 100%), url(\"' + (root.TS_EMBEDDED_ART?.title_cover || '') + '\")';
      const sun = h('div', 'title-sun'); sea.appendChild(sun);
      for (let i = 0; i < 3; i++) sea.appendChild(h('div', 'wave w' + i));
      const box = h('div', 'title-box');
      box.appendChild(h('div', 'title-kicker', 'SHIOMI COVE  /  A STORY IN THIRTY DAYS'));
      box.appendChild(h('div', 'title-main', TS.Data.config.title || 'Three Seasons'));
      box.appendChild(h('div', 'title-sub', T('title.sub', 'One summer. Thirty days. Three hearts.')));
      el.appendChild(box);
      const cast = h('div', 'title-cast');
      [['mira','MIRA','The Runner'],['yuki','YUKI','The Writer'],['rin','RIN','The Heiress']].forEach(([id,label,sub]) => {
        const card = h('div','cast-card cast-'+id);
        card.appendChild(portraitCanvas(id,'happy',118,155));
        const n=h('div','cast-name',label), d=h('div','cast-sub',sub);
        card.appendChild(n);card.appendChild(d);cast.appendChild(card);
      });
      el.appendChild(cast);
      const done = JSON.parse(TS.Platform.storage.getItem('threeSeasons.endings') || '[]');
      const total = TS.Data.endings.length;
      const m = new MenuScreen({
        className: 'title-menu', noBackdropClose: true,
        items: [], onCancel: () => {},
      });
      const items = [];
      const latest = TS.Save.list().filter((s) => s.exists).sort((a, b) => b.meta.savedAt - a.meta.savedAt)[0];
      items.push({ label: T('title.new', 'New Game'), onSelect: () => Screens.askName((n) => { UI.pop(scr); TS.Game.newGame(n); }) });
      if (latest) items.push({ label: T('title.continue', 'Continue'), desc: T('save.summary', '{name} — Day {day}, {slot} — {place}', { name: latest.meta.name, day: latest.meta.day, slot: slotLabel(latest.meta.slot), place: latest.meta.place }), onSelect: () => { UI.pop(scr); TS.Game.loadSlot(latest.slot); } });
      items.push({ label: T('title.load', 'Load'), disabled: !latest, reason: T('save.nothing', 'Nothing saved here.'), onSelect: () => Screens.openSaveLoad('load', true) });
      items.push({ label: T('title.settings', 'Settings'), onSelect: () => Screens.openSettings() });
      items.push({ label: T('title.quit', 'Quit'), onSelect: () => Screens.quit() });
      m.items = items; m.render();
      box.appendChild(m.panel); m.panel.classList.add('inline');
      box.appendChild(h('div', 'title-foot', T('title.endings', 'Endings seen: {n}/{total}', { n: done.length, total })));
      box.appendChild(h('div', 'title-foot dim', T('title.controls', 'Arrows/WASD move · E/Enter interact · Esc menu · gamepad supported')));
      const scr = { el, isTitle: true, onPress: (a) => m.onPress(a) };
      return UI.push(scr);
    },

    quit() {
      const el = h('div', 'screen quit-screen'), box = h('div', 'panel');
      box.appendChild(h('div', 'panel-title', T('quit.title', 'Thanks for playing!')));
      box.appendChild(h('div', 'panel-sub', T('quit.sub', 'You can close this tab now. Your saves are kept in this browser.')));
      const b = h('button', 'big-btn', T('back', 'Back')); box.appendChild(b); el.appendChild(box);
      const scr = { el, onPress: (a) => { if (a === 'confirm' || a === 'cancel' || a === 'menu') UI.pop(scr); } };
      b.onclick = () => UI.pop(scr);
      try { if (root.close) setTimeout(() => root.close(), 50); } catch (e) { /* ignore */ }
      return UI.push(scr);
    },

    // ------------------------------------------------------------------ ending
    openEnding(id) {
      const e = TS.Endings.get(id) || TS.Data.endings[TS.Data.endings.length - 1];
      UI.mode = 'ending'; UI.showHUD(false); TS.Audio.bgm('bgm_ending');
      try {
        const k = 'threeSeasons.endings', arr = JSON.parse(TS.Platform.storage.getItem(k) || '[]');
        if (arr.indexOf(e.id) < 0) { arr.push(e.id); TS.Platform.storage.setItem(k, JSON.stringify(arr)); }
      } catch (err) { /* ignore */ }
      const el = h('div', 'screen ending-screen');
      el.style.background = TS.Art.bgStyle(e.bg) || '#10101c';
      const box = h('div', 'ending-box');
      box.appendChild(h('div', 'ending-label', T('ending.label', 'Ending {n}/{total}', { n: (TS.Data.endings.findIndex((x) => x.id === e.id) >= 0 ? JSON.parse(TS.Platform.storage.getItem('threeSeasons.endings') || '[]').length : 1), total: TS.Data.endings.length })));
      box.appendChild(h('div', 'ending-title', TS.Strings.get(e._k + '.title', e.title)));
      const paras = TS.Endings.paragraphs(e).map((t) => { const p = h('p', 'ending-p', t); box.appendChild(p); return p; });
      const sum = h('div', 'ending-sum hidden');
      TS.Data.heroineIds.forEach((hid) => { const r = h('div', 'sum-row'); r.appendChild(h('span', 'sum-name', name(hid))); r.appendChild(heartsEl(TS.Affection.hearts(hid))); r.appendChild(h('span', 'sum-stage', TS.Affection.stageName(hid))); sum.appendChild(r); });
      box.appendChild(sum);
      const btn = h('button', 'big-btn hidden', T('ending.title', 'Return to Title')); box.appendChild(btn);
      el.appendChild(box);
      let shown = 0;
      const next = () => {
        if (shown < paras.length) { paras[shown].classList.add('in'); shown++; }
        else if (sum.classList.contains('hidden')) { sum.classList.remove('hidden'); btn.classList.remove('hidden'); }
        else btn.onclick();
      };
      const scr = { el, isEnding: true, onPress: (a) => { if (a === 'confirm') next(); }, onShow() { setTimeout(next, 600); } };
      el.addEventListener('click', (ev) => { if (ev.target !== btn) next(); });
      btn.onclick = (ev) => { if (ev) ev.stopPropagation(); UI.popAll(); TS.Game.toTitle(); };
      return UI.push(scr);
    },
  };

  // =============================================================================== phone
  class PhoneScreen {
    constructor(tab) {
      this.isPhone = true; this.tab = tab; this.tabs = ['status', 'calendar', 'items', 'hearts', 'journal', 'places', 'collection', 'album', 'system'];
      const el = this.el = h('div', 'screen phone-screen');
      el.addEventListener('click', (e) => { if (e.target === el) this.close(); });
      const p = this.panel = h('div', 'phone');
      this.tabBar = h('div', 'tabs'); this.body = h('div', 'phone-body');
      p.appendChild(this.tabBar); p.appendChild(this.body); el.appendChild(p);
      this.tabBtns = this.tabs.map((k, i) => { const icon = {status:'◷',calendar:'▦',items:'◇',hearts:'♡',journal:'✎',places:'⌖',collection:'✿',album:'▧',system:'⚙'}[k] || ''; const b = h('button', 'tab', icon+'  '+T('tab.' + k, TS.util.cap(k))); b.onclick = (e) => { e.stopPropagation(); this.go(i); }; this.tabBar.appendChild(b); return b; });
      this.go(this.tab);
    }
    close() { TS.Audio.sfx('cancel'); UI.pop(this); }
    onResume() { this.go(this.tab); }
    go(i) {
      this.tab = (i + this.tabs.length) % this.tabs.length; this.sysSel = 0;
      this.tabBtns.forEach((b, j) => b.classList.toggle('on', j === this.tab));
      this.body.textContent = ''; this.body.scrollTop = 0;
      this['t_' + this.tabs[this.tab]](this.body);
    }
    onPress(a) {
      if (a === 'menu' || a === 'cancel') return this.close();
      if (a === 'left') return this.go(this.tab - 1);
      if (a === 'right') return this.go(this.tab + 1);
      if (this.tabs[this.tab] === 'system' && this.sysRows) {
        const n = this.sysRows.length;
        if (a === 'up') { this.sysSel = (this.sysSel + n - 1) % n; this.markSys(); }
        else if (a === 'down') { this.sysSel = (this.sysSel + 1) % n; this.markSys(); }
        else if (a === 'confirm') this.sysRows[this.sysSel].click();
        return;
      }
      if (a === 'up') this.body.scrollTop -= 60; else if (a === 'down') this.body.scrollTop += 60;
    }
    markSys() { this.sysRows.forEach((r, i) => r.classList.toggle('sel', i === this.sysSel)); }

    t_status(c) {
      const g = GS();
      c.appendChild(h('div', 'big', T('hud.day', 'Day {n}/{max}', { n: g.day, max: g.daysTotal() }) + ' · ' + wdLabel(g.weekday()) + ' · ' + slotLabel(g.slot)));
      c.appendChild(h('div', 'sub', UI.WEATHER_ICON[g.weather()] + ' ' + T('weather.' + g.weather(), g.weather()) + '   ● ' + g.money + ' ' + T('hud.coins', 'coins')));
      const fc = h('div', 'forecast'); fc.appendChild(h('span', 'dim', T('status.forecast', 'Forecast:') + ' '));
      [1, 2, 3].forEach((d) => { if (g.day + d <= g.daysTotal()) fc.appendChild(h('span', 'fc', wdLabel(GS().WEEKDAYS[(g.weekdayIndex() + d) % 7]) + ' ' + UI.WEATHER_ICON[g.weather(g.day + d)])); });
      c.appendChild(fc);
      const cap = TS.Data.config.statCap || 10, descs = { charm: T('stat.charmDesc', 'Opens charming dialogue options.'), intellect: T('stat.intellectDesc', 'Opens clever dialogue options.'), fitness: T('stat.fitnessDesc', 'Opens athletic options and helps in races.') };
      GS().STATS.forEach((s) => {
        const row = h('div', 'stat-row'); row.appendChild(h('div', 'stat-name', T('stat.' + s, TS.util.cap(s))));
        const bar = h('div', 'stat-bar big'); const f = h('i'); f.style.width = (g.stats[s] / cap * 100) + '%'; bar.appendChild(f); row.appendChild(bar);
        row.appendChild(h('div', 'stat-num', g.stats[s] + '/' + cap)); row.appendChild(h('div', 'stat-desc', descs[s])); c.appendChild(row);
      });
      c.appendChild(h('div', 'dim small', T('status.tip', 'Tip: walking is free. Talking, working, training and outings each take one slot.')));
    }
    t_calendar(c) {
      c.appendChild(h('div', 'big', T('ui.tab.calendar', 'Lịch hẹn & Cam kết')));
      const pm = TS.PromiseManager;
      if (!pm) return c.appendChild(h('div', 'empty', 'Chưa có lịch hẹn nào.'));

      const offered = pm.list('offered');
      if (offered.length) {
        c.appendChild(h('div', 'tag', 'Lời hẹn đang chờ phản hồi'));
        offered.forEach(p => {
          const row = h('div', 'item-row');
          row.style.borderLeft = '3px solid #e5c07b';
          row.style.marginBottom = '8px';
          const t = h('div', 'item-text');
          const header = h('div', 'big-title', `Ngày ${p.dueDay} (${p.slots.join(', ')}) · ${p.title}`);
          const conflict = pm.conflictsWith(p.id);
          if (conflict) {
            const badge = h('span', 'tag', 'Trùng giờ với lời hẹn khác!');
            badge.style.background = '#e06c75';
            badge.style.color = '#fff';
            badge.style.marginLeft = '6px';
            header.appendChild(badge);
          }
          t.appendChild(header);
          t.appendChild(h('div', 'dim', `${p.desc} (Địa điểm: ${p.place || 'thị trấn'})`));

          const btnBar = h('div', 'action-bar');
          btnBar.style.marginTop = '6px';

          const btnAccept = h('button', 'btn', 'Nhận lời hẹn');
          btnAccept.style.marginRight = '8px';
          btnAccept.style.padding = '3px 8px';
          btnAccept.style.fontSize = '12px';
          btnAccept.onclick = () => {
            pm.accept(p.id);
            c.innerHTML = '';
            this.t_calendar(c);
          };
          btnBar.appendChild(btnAccept);

          const btnDecline = h('button', 'btn', 'Từ chối');
          btnDecline.style.padding = '3px 8px';
          btnDecline.style.fontSize = '12px';
          btnDecline.onclick = () => {
            pm.decline(p.id);
            c.innerHTML = '';
            this.t_calendar(c);
          };
          btnBar.appendChild(btnDecline);

          t.appendChild(btnBar);
          row.appendChild(t);
          c.appendChild(row);
        });
      }

      const active = pm.list('accepted');
      if (active.length) {
        c.appendChild(h('div', 'tag', 'Lịch hẹn đã cam kết'));
        active.forEach(p => {
          const row = h('div', 'item-row');
          row.style.borderLeft = p.hasConflict ? '3px solid #e06c75' : '3px solid #98c379';
          row.style.marginBottom = '8px';
          const t = h('div', 'item-text');
          const header = h('div', 'big-title', `Ngày ${p.dueDay} (${p.slots.join(', ')}) · ${p.title}`);
          if (p.hasConflict) {
            const badge = h('span', 'tag', 'Xung đột lịch!');
            badge.style.background = '#e06c75';
            badge.style.color = '#fff';
            badge.style.marginLeft = '6px';
            header.appendChild(badge);
          }
          t.appendChild(header);
          t.appendChild(h('div', 'dim', `${p.desc} (Địa điểm: ${p.place || 'thị trấn'})`));

          const btnBar = h('div', 'action-bar');
          btnBar.style.marginTop = '6px';

          const gs = GS();
          const isDueNow = gs.day === p.dueDay && p.slots.indexOf(gs.slotName()) >= 0;

          if (isDueNow) {
            const btnAttend = h('button', 'btn', 'Tham gia cuộc hẹn ngay');
            btnAttend.style.marginRight = '8px';
            btnAttend.style.padding = '3px 8px';
            btnAttend.style.fontSize = '12px';
            btnAttend.style.background = '#98c379';
            btnAttend.style.color = '#1e1e1e';
            btnAttend.style.fontWeight = 'bold';
            btnAttend.onclick = () => {
              this.close();
              if (TS.Flow && typeof TS.Flow.startPromiseAttendance === 'function') {
                TS.Flow.startPromiseAttendance(p.id);
              }
            };
            btnBar.appendChild(btnAttend);
          }

          const dueSlotIdx = Math.min(...(p.slots || []).map(s => gs.SLOTS.indexOf(s)));
          const canEarlyCancel = gs.day < p.dueDay || (gs.day === p.dueDay && (dueSlotIdx < 0 || gs.slot < dueSlotIdx));
          if (canEarlyCancel) {
            const btnCancel = h('button', 'btn', 'Hủy hẹn (Báo trước)');
            btnCancel.style.padding = '3px 8px';
            btnCancel.style.fontSize = '12px';
            btnCancel.onclick = () => {
              pm.cancel(p.id, 'player_early_cancel');
              c.innerHTML = '';
              this.t_calendar(c);
            };
            btnBar.appendChild(btnCancel);
          }

          if (btnBar.children.length > 0) {
            t.appendChild(btnBar);
          }

          row.appendChild(t);
          c.appendChild(row);
        });
      }

      if (!offered.length && !active.length) {
        return c.appendChild(h('div', 'empty', 'Hiện không có lời hẹn nào đang chờ thực hiện.'));
      }
    }
    t_items(c) {
      const g = GS(), ids = Object.keys(g.inventory);
      if (!ids.length) return c.appendChild(h('div', 'empty', T('items.empty', 'Your bag is empty. Shops around town sell gifts.')));
      ids.forEach((id) => {
        const it = TS.Data.items[id]; if (!it) return;
        const r = h('div', 'item-row'); r.appendChild(h('span', 'ricon', it.icon || '')); const t = h('div', 'item-text');
        t.appendChild(h('b', '', itemName(id) + '  ×' + g.inventory[id])); t.appendChild(h('div', 'dim', TS.Data.t(it, 'desc'))); r.appendChild(t); c.appendChild(r);
      });
    }
    t_hearts(c) {
      const g = GS();
      TS.Data.heroineIds.forEach((id) => {
        const ch = TS.Data.characters[id], met = g.flag('met_' + id);
        const card = h('div', 'hcard' + (met ? '' : ' locked'));
        if (!met) {
          const sil = h('div', 'silhouette', '?'); card.appendChild(sil);
          const t = h('div', 'hc-body'); t.appendChild(h('div', 'hc-name', '???')); t.appendChild(h('div', 'dim', T('hearts.notMet', 'You have not met her yet. Ask around town...')));
          const rumor = g.journal.find((j) => j.key === 'rumor_' + id); if (rumor) t.appendChild(h('div', 'rumor', rumor.text));
          card.appendChild(t); c.appendChild(card); return;
        }
        card.appendChild(portraitCanvas(id, 'neutral', 100, 130));
        const b = h('div', 'hc-body');
        b.appendChild(h('div', 'hc-name', name(id) + '  ')); b.firstChild.appendChild(h('span', 'hc-title', TS.Data.t(ch, 'title')));
        const hr = h('div', 'hc-hearts'); hr.appendChild(heartsEl(TS.Affection.hearts(id))); hr.appendChild(h('span', 'hc-stage', TS.Affection.stageName(id))); b.appendChild(hr);
        const tags = h('div', 'tags'); (ch.tags || []).slice(0, 2 + TS.Affection.stage(id)).forEach((t) => tags.appendChild(h('span', 'tag', t))); b.appendChild(tags);
        (ch.bio || []).filter((x) => TS.Conditions.check(x.cond)).forEach((x) => b.appendChild(h('p', 'bio', TS.Strings.get(x._k + '.text', x.text))));
        // gift knowledge
        const known = (g.knowledge.gifts || {})[id] || {}, kl = Object.keys(known);
        const gl = h('div', 'giftknow'); gl.appendChild(h('span', 'dim', T('hearts.gifts', 'Gifts: ')));
        if (!kl.length) gl.appendChild(h('span', 'dim', T('hearts.giftsUnknown', 'unknown yet. Try something!')));
        kl.forEach((it) => { const L = LEVEL_LABEL[known[it]]; const s = h('span', 'lvl ' + L[1], itemName(it) + ' ' + L[0]); gl.appendChild(s); });
        b.appendChild(gl);
        // psychological relationship state & scars
        if (TS.RelationshipManager) {
          const psych = h('div', 'hc-psych', TS.RelationshipManager.summary(id));
          psych.style.marginTop = '6px';
          psych.style.fontStyle = 'italic';
          psych.style.fontSize = '12px';
          psych.style.color = '#72a0c1';
          b.appendChild(psych);

          const rel = TS.RelationshipManager.get(id);
          if (rel.scars && rel.scars.length) {
            const mm = TS.MemoryManager;
            const activeScars = rel.scars.filter(s => {
              if (s.repaired) return false;
              if (mm) {
                const sc = mm.getScar(id, s.id);
                if (sc && sc.repaired) return false;
              }
              return true;
            });
            const repairedScars = rel.scars.filter(s => {
              if (s.repaired) return true;
              if (mm) {
                const sc = mm.getScar(id, s.id);
                if (sc && sc.repaired) return true;
              }
              return false;
            });

            const scarName = (sid) => (TS.Data.scars && TS.Data.scars[sid] && TS.Data.scars[sid].name) || sid;
            if (activeScars.length) {
              const scarsEl = h('div', 'hc-scars', 'Vết rạn nứt: ' + activeScars.map(s => scarName(s.id)).join(', '));
              scarsEl.style.color = '#e06c75';
              scarsEl.style.fontSize = '11px';
              scarsEl.style.marginTop = '2px';
              b.appendChild(scarsEl);
            }
            if (repairedScars.length) {
              const healedEl = h('div', 'hc-scars', 'Vết sẹo cũ (Đã hàn gắn): ' + repairedScars.map(s => scarName(s.id)).join(', '));
              healedEl.style.color = '#98c379';
              healedEl.style.fontSize = '11px';
              healedEl.style.marginTop = '2px';
              b.appendChild(healedEl);
            }
          }
        }
        // schedule grid (what the player has actually seen)
        const sched = (g.knowledge.schedule || {})[id] || {};
        b.appendChild(h('div', 'dim small', T('hearts.sched', 'Last seen (by weekday and time of day):')));
        const tbl = h('table', 'sched'); const head = h('tr'); head.appendChild(h('th'));
        g.WEEKDAYS.forEach((d) => head.appendChild(h('th', '', wdLabel(d).slice(0, 3)))); tbl.appendChild(head);
        g.SLOTS.forEach((s) => {
          const tr = h('tr'); tr.appendChild(h('th', '', slotLabel(g.SLOTS.indexOf(s)).slice(0, 3)));
          g.WEEKDAYS.forEach((d) => { const k = sched[d + '.' + s]; const td = h('td', k ? 'seen' : '', k ? (TS.Data.maps[k.map] ? TS.Data.t(TS.Data.maps[k.map], 'name').slice(0, 3) : k.map.slice(0, 3)) : '·'); if (k) td.title = TS.Data.t(TS.Data.maps[k.map], 'name'); tr.appendChild(td); });
          tbl.appendChild(tr);
        });
        b.appendChild(tbl);
        card.appendChild(b); c.appendChild(card);
      });
    }
    t_journal(c) {
      const j = GS().journal.slice().reverse();
      if (!j.length) return c.appendChild(h('div', 'empty', T('journal.empty', 'Nothing written yet.')));
      j.forEach((e) => { const r = h('div', 'jrow'); r.appendChild(h('div', 'jhead', T('journal.when', 'Day {d} · {slot}', { d: e.day, slot: slotLabel(e.slot) }) + ' — ' + e.title)); r.appendChild(h('div', 'jtext', e.text)); c.appendChild(r); });
    }
    t_collection(c) {
      const C = TS.Collect, g = GS();
      c.appendChild(h('div', 'big', '🧺 ' + T('collect.title', 'Collection') + '  ' + C.owned() + '/' + C.total()));
      c.appendChild(h('div', 'sub', T('collect.sub', 'Sparkles around town are things to find. Walk over them to pick them up. Complete sets pay rewards.')));
      C.setIds().forEach((sid) => {
        const s = C.data().sets[sid], items = C.itemsOfSet(sid), n = C.count(sid);
        const box = h('div', 'cset'); const head = h('div', 'cset-head'); head.appendChild(h('b', '', (s.icon || '') + ' ' + C.setName(sid))); head.appendChild(h('span', 'dim', n + '/' + items.length)); box.appendChild(head);
        box.appendChild(h('div', 'dim small', TS.Strings.get('collect.set.' + sid + '.hint', s.hint || '')));
        const bar = h('div', 'stat-bar big'); const f = h('i'); f.style.width = (n / items.length * 100) + '%'; bar.appendChild(f); box.appendChild(bar);
        const grid = h('div', 'cgrid');
        items.forEach((it) => {
          const got = C.has(it.id), cell = h('div', 'ccell' + (got ? ' got' : ''));
          cell.appendChild(h('div', 'cicon', got ? (it.icon || '✦') : '?')); cell.appendChild(h('div', 'cname', got ? C.itemName(it) : (it.cond ? T('collect.hiddenCond', '???  (a special moment)') : '???')));
          if (got) { cell.title = C.itemDesc(it); cell.appendChild(h('div', 'cdesc', C.itemDesc(it))); }
          grid.appendChild(cell);
        });
        box.appendChild(grid);
        const rw = h('div', 'crewards'); (s.rewards || []).forEach((r, i) => { const done = !!g.flags['cset_' + sid + '_' + i]; rw.appendChild(h('span', 'crew' + (done ? ' done' : ''), (done ? '✔ ' : '○ ') + T('collect.need', '{n} found', { n: r.need }) + ': ' + TS.Strings.get('collect.set.' + sid + '.r' + i, r.text))); });
        box.appendChild(rw); c.appendChild(box);
      });
    }
    t_album(c) {
      const g = GS(), P = TS.Photo;
      c.appendChild(h('div', 'big', '📷 ' + T('album.title', 'Album') + '  ' + g.photos.length + '/30'));
      c.appendChild(h('div', 'sub', T('album.sub', 'Press P in the world to take a photo. A photo with someone in frame earns a little goodwill (once per person per day).')));
      if (!g.photos.length) return c.appendChild(h('div', 'empty', T('album.empty', 'No photos yet. Go and take some!')));
      const grid = h('div', 'agrid');
      g.photos.slice().reverse().forEach((ph) => {
        const card = h('div', 'acard'); const img = document.createElement('img'); img.src = ph.img; img.alt = ''; card.appendChild(img);
        card.appendChild(h('div', 'acap', P.caption(ph)));
        card.onclick = (e) => { e.stopPropagation(); this.viewPhoto(ph); };
        grid.appendChild(card);
      });
      c.appendChild(grid);
    }
    viewPhoto(ph) {
      const P = TS.Photo, v = h('div', 'photo-view'), box = h('div', 'photo-box');
      const img = document.createElement('img'); img.src = ph.img; box.appendChild(img);
      box.appendChild(h('div', 'acap big', P.caption(ph)));
      const row = h('div', 'photo-actions'); const close = h('button', 'big-btn', T('back', 'Back')), del = h('button', 'mini-link', T('album.delete', 'Delete photo'));
      close.onclick = (e) => { e.stopPropagation(); v.remove(); }; del.onclick = (e) => { e.stopPropagation(); P.remove(ph.id); v.remove(); this.go(this.tab); };
      row.appendChild(close); row.appendChild(del); box.appendChild(row); v.appendChild(box); v.onclick = () => v.remove(); this.panel.appendChild(v);
    }
    t_places(c) {
      const g = GS(); c.appendChild(h('div', 'sub', T('places.sub', 'Where people were last seen. Schedules change with the weekday and weather.')));
      Object.keys(TS.Data.maps).forEach((id) => {
        const m = TS.Data.maps[id], r = h('div', 'prow' + (g.location.map === id ? ' here' : ''));
        r.appendChild(h('b', '', TS.Data.t(m, 'name') + (g.location.map === id ? '  ← ' + T('places.here', 'you are here') : '')));
        const seen = []; TS.Data.heroineIds.forEach((hid) => { const sc = (g.knowledge.schedule || {})[hid] || {}; const ks = Object.keys(sc).filter((k) => sc[k].map === id); if (ks.length) seen.push(name(hid) + ' (' + ks.length + 'x)'); });
        r.appendChild(h('div', 'dim', seen.length ? T('places.seen', 'Seen here: ') + seen.join(', ') : T('places.none', 'Nobody noted here yet.')));
        const links = (m.transitions || []).map((t) => TS.Data.t(TS.Data.maps[t.to], 'name')).filter((v, i, a) => a.indexOf(v) === i);
        r.appendChild(h('div', 'dim small', T('places.exits', 'Exits: ') + links.join(', ')));
        c.appendChild(r);
      });
    }
    t_system(c) {
      this.sysRows = [];
      const add = (label, fn) => { const b = h('button', 'sys-btn', label); b.onclick = (e) => { e.stopPropagation(); TS.Audio.sfx('confirm'); fn(); }; c.appendChild(b); this.sysRows.push(b); };
      add(T('sys.save', 'Save game'), () => Screens.openSaveLoad('save'));
      add(T('sys.load', 'Load game'), () => Screens.openSaveLoad('load'));
      add(T('title.settings', 'Settings'), () => Screens.openSettings());
      add(T('sys.title', 'Return to title'), () => Screens.confirm(T('sys.titleConfirm', 'Return to the title screen? Unsaved progress will be lost.'), () => { UI.popAll(); TS.Game.toTitle(); }));
      add(T('sys.close', 'Close'), () => this.close());
      this.markSys();
    }
  }

  // =============================================================================== settings
  class SettingsScreen {
    constructor() {
      const el = this.el = h('div', 'screen settings-screen');
      el.addEventListener('click', (e) => { if (e.target === el) this.close(); });
      const p = h('div', 'panel'); p.appendChild(h('div', 'panel-title', T('title.settings', 'Settings')));
      const S = TS.Audio.settings, rows = this.rows = [];
      const slider = (label, key, min, max, step, fmt) => {
        const r = h('div', 'srow'); r.appendChild(h('span', 'rlabel', label));
        const inp = document.createElement('input'); inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = S[key];
        const val = h('span', 'sval'); val.textContent = fmt(S[key]);
        inp.oninput = () => { S[key] = Number(inp.value); val.textContent = fmt(S[key]); TS.Audio.saveSettings(); TS.Audio.applyVolumes(); };
        inp.onchange = () => TS.Audio.sfx('confirm');
        r.appendChild(inp); r.appendChild(val); p.appendChild(r); rows.push({ el: r, inp, step: Number(step), min: Number(min), max: Number(max) });
      };
      const pct = (v) => Math.round(v * 100) + '%';
      slider(T('set.master', 'Master volume'), 'master', 0, 1, 0.05, pct);
      slider(T('set.music', 'Music volume'), 'music', 0, 1, 0.05, pct);
      slider(T('set.sfx', 'Sound effects'), 'sfx', 0, 1, 0.05, pct);
      slider(T('set.text', 'Text speed'), 'textSpeed', 1, 4, 1, (v) => [T('set.slow', 'Slow'), T('set.normal', 'Normal'), T('set.fast', 'Fast'), T('set.fastest', 'Fastest')][v - 1]);
      const fr = h('div', 'srow'); fr.appendChild(h('span', 'rlabel', T('set.fullscreen', 'Fullscreen')));
      const fb = h('button', 'mini', ''); const setF = () => { fb.textContent = document.fullscreenElement ? T('on', 'On') : T('off', 'Off'); fb.classList.toggle('on', !!document.fullscreenElement); };
      fb.onclick = () => { try { if (document.fullscreenElement) document.exitFullscreen(); else (document.documentElement.requestFullscreen || (() => Promise.reject()))().catch(() => UI.toast(T('set.fsFail', 'Fullscreen is not available here.'), 'warn')); } catch (e) { UI.toast(T('set.fsFail', 'Fullscreen is not available here.'), 'warn'); } setTimeout(setF, 250); };
      setF(); fr.appendChild(fb); p.appendChild(fr); rows.push({ el: fr, btn: fb });
      const gr = h('div', 'srow'); gr.appendChild(h('span', 'rlabel', T('set.graphics', 'Graphics')));
      const gb = h('button', 'mini', ''); const cur = () => S.gfx || (S.hd2d === false ? 'flat' : '3d'); const setG = () => { const m = cur(); gb.textContent = m === '3d' ? ((TS.R3D?.available?.()) ? T('set.gfx3d', '3D') : 'First-person (Canvas fallback)') : m === 'flat' ? T('set.flat', 'Flat') : T('set.hd2d', 'HD-2D'); gb.classList.toggle('on', m !== 'flat'); };
      gb.onclick = () => { const order = ['3d', '2.5d', 'flat']; S.gfx = order[(order.indexOf(cur()) + 1) % 3]; S.hd2d = S.gfx !== 'flat'; TS.Audio.saveSettings(); setG(); };
      setG(); gr.appendChild(gb); p.appendChild(gr); rows.push({ el: gr, btn: gb });
      const vr = h('div', 'srow'); vr.appendChild(h('span', 'rlabel', T('set.view', 'View')));
      const vb = h('button', 'mini', ''); const setV = () => { const fpv = (S.view || 'fp') === 'fp' && S.gfx === '3d'; vb.textContent = fpv ? T('set.fp', 'First person') : T('set.tp', 'Third person'); vb.classList.toggle('on', fpv); };
      vb.onclick = () => { S.view = (S.view || 'fp') === 'fp' ? 'tp' : 'fp'; TS.Audio.saveSettings(); setV(); if (TS.FP && TS.World.map) TS.FP.reset(TS.World); };
      setV(); vr.appendChild(vb); p.appendChild(vr); rows.push({ el: vr, btn: vb });
      const langs = TS.Strings.languages();
      if (langs.length > 1) {
        const lr = h('div', 'srow'); lr.appendChild(h('span', 'rlabel', T('set.language', 'Language')));
        const sel = document.createElement('select'); langs.forEach((l) => { const o = document.createElement('option'); o.value = l; o.textContent = l; if (l === TS.Strings.lang) o.selected = true; sel.appendChild(o); });
        sel.onchange = () => { TS.Strings.setLang(sel.value); S.lang = sel.value; TS.Audio.saveSettings(); UI.hud.last = ''; };
        lr.appendChild(sel); p.appendChild(lr); rows.push({ el: lr, sel });
      }
      const cl = h('button', 'big-btn', T('back', 'Back')); cl.onclick = () => this.close(); p.appendChild(cl); rows.push({ el: cl, btn: cl, close: true });
      el.appendChild(p); this.sel = 0; this.mark();
      rows.forEach((r, i) => r.el.addEventListener('mouseenter', () => { this.sel = i; this.mark(); }));
    }
    mark() { this.rows.forEach((r, i) => r.el.classList.toggle('sel', i === this.sel)); }
    close() { TS.Audio.sfx('cancel'); UI.pop(this); }
    onPress(a) {
      const n = this.rows.length, r = this.rows[this.sel];
      if (a === 'up') { this.sel = (this.sel + n - 1) % n; this.mark(); }
      else if (a === 'down') { this.sel = (this.sel + 1) % n; this.mark(); }
      else if ((a === 'left' || a === 'right') && r.inp) { const v = TS.util.clamp(Number(r.inp.value) + (a === 'left' ? -r.step : r.step), r.min, r.max); r.inp.value = v; r.inp.oninput(); }
      else if (a === 'confirm') { if (r.btn) r.btn.click(); }
      else if (a === 'menu' || a === 'cancel') this.close();
    }
  }

  TS.Screens = Screens;
})(typeof window !== 'undefined' ? window : globalThis);
