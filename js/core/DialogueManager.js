/* ============================================================================
 * DialogueManager.js  —  runs JSON dialogue graphs (autoload)
 *
 * DOM-free: the UI listens to `DM.events` ('view' / 'end') and calls
 * advance() / choose(i) / resolveMinigame(tier). Tests drive it the same way.
 *
 * Node types (see docs/DATA_SCHEMA.md):
 *   line      {speaker, expr, text, bg?, effects?, next?}
 *   choice    {speaker?, text?, choices:[{text, cond?, lockedHint?, effects?, next?}]}
 *   branch    {branch:[{cond, next}], else}
 *   minigame  {minigame:"race|quiz|piano", params?, next:{"0":id,"1":id,"2":id}}
 *   call      {call:"otherDialogueId", next}     (runs a sub-dialogue, then resumes)
 *   effects   {effects:[...], next?}  /  {end:true}
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;

  const DM = {
    events: new TS.Emitter(),
    session: null,
    view: null,

    get active() { return !!this.session; },

    /** Start a dialogue by id. opts: {heroine, kind, slotCost, eventId, repeat, onEnd} */
    start(id, opts) {
      const d = TS.Data.dialogues[id];
      if (!d) { TS.warn('dialogue not found: ' + id); return null; }
      return this._begin(d, id, opts);
    },

    /** Start an ad-hoc dialogue from an array of {speaker, expr, text}. Text is already localised. */
    startInline(lines, opts) {
      const nodes = {};
      lines.forEach((l, i) => {
        nodes['n' + i] = { speaker: l.speaker || 'narrator', expr: l.expr, text: l.text, next: i + 1 < lines.length ? 'n' + (i + 1) : undefined, raw: true };
      });
      return this._begin({ id: '_inline', start: 'n0', nodes, heroine: (opts && opts.heroine) || null, bg: opts && opts.bg }, '_inline', opts, true);
    },

    /** Start an ad-hoc node graph (activities with a mini-game). Node text is already localised (raw:true). */
    startNodes(nodes, start, opts) {
      return this._begin({ id: '_nodes', start, nodes, heroine: (opts && opts.heroine) || null }, '_nodes', opts, true);
    },

    _begin(d, id, opts, inline) {
      if (this.session) { TS.warn('dialogue "' + id + '" requested while "' + this.session.id + '" is running'); return null; }
      this.session = { id, d, opts: opts || {}, stack: [], node: null, nodeId: null, steps: 0, lastPortrait: null, heroine: (opts && opts.heroine) || d.heroine || null, bg: d.bg || null };
      if (!inline) TS.GameState.seen[id] = (TS.GameState.seen[id] || 0) + 1;
      this._enter(d.start || 'start');
      return this.session;
    },

    // ------------------------------------------------------------------ driving
    advance() {
      const s = this.session;
      if (!s || !this.view || this.view.type !== 'line') return;
      const n = s.node;
      if (n.next) this._enter(n.next); else this._finishDialogue();
    },

    choose(i) {
      const s = this.session;
      if (!s || !this.view || this.view.type !== 'choice') return;
      const opt = this.view.choices.find((c) => c.index === i);
      if (!opt || !opt.enabled) return;
      const raw = s.node.choices[i];
      TS.Effects.run(raw.effects, this._ctx());
      if (raw.next) this._enter(raw.next); else this._finishDialogue();
    },

    resolveMinigame(tier, info) {
      const s = this.session;
      if (!s || !this.view || this.view.type !== 'minigame') return;
      tier = TS.util.clamp(Number(tier) || 0, 0, 2);
      TS.GameState.setFlag('last_minigame_tier', tier);
      TS.GameState.setFlag('best_' + s.node.minigame, Math.max(Number(TS.GameState.flag('best_' + s.node.minigame)) || 0, tier));
      const map = s.node.next || {};
      // missing tiers fall back to the closest lower one, then any
      const target = map[tier] || map[tier - 1] || map[0] || map[1] || map[2];
      if (target) this._enter(target); else this._finishDialogue();
    },

    // ------------------------------------------------------------------ internals
    _ctx() {
      const o = this.session.opts;
      return { kind: o.kind, repeat: o.repeat, heroine: this.session.heroine, dialogue: this.session.id };
    },

    _enter(nodeId) {
      const s = this.session;
      let guard = 0;
      while (true) {
        if (++guard > 500) { TS.warn('dialogue loop guard tripped in ' + s.id); return this._finishDialogue(); }
        const n = s.d.nodes[nodeId];
        if (!n) { TS.warn('missing node "' + nodeId + '" in ' + s.id); return this._finishDialogue(); }
        s.node = n; s.nodeId = nodeId;

        if (n.branch) {
          let target = n.else;
          for (const b of n.branch) { if (TS.Conditions.check(b.cond)) { target = b.next; break; } }
          if (!target) return this._finishDialogue();
          nodeId = target; continue;
        }
        if (n.call) {
          const sub = TS.Data.dialogues[n.call];
          if (!sub) { TS.warn('call: dialogue not found ' + n.call); if (n.next) { nodeId = n.next; continue; } return this._finishDialogue(); }
          TS.GameState.seen[n.call] = (TS.GameState.seen[n.call] || 0) + 1;
          s.stack.push({ d: s.d, next: n.next });
          s.d = sub; nodeId = sub.start || 'start'; continue;
        }
        if (n.minigame) {
          TS.Effects.run(n.effects, this._ctx());
          this.view = { type: 'minigame', game: n.minigame, params: n.params || {}, node: n };
          this.events.emit('view', this.view);
          return;
        }
        if (n.choices) {
          TS.Effects.run(n.effects, this._ctx());
          const list = [];
          n.choices.forEach((c, i) => {
            const ok = TS.Conditions.check(c.cond);
            if (!ok && !c.lockedHint) return;
            list.push({ index: i, text: this._text(c, 'text', c.text), enabled: ok, hint: ok ? null : TS.Strings.get(c._k + '.hint', c.lockedHint) });
          });
          if (!list.some((c) => c.enabled)) {
            TS.warn('no selectable choice in ' + s.id + '/' + nodeId);
            const fb = n.choices.findIndex((c) => !c.cond);
            if (fb < 0) return this._finishDialogue();
            list.push({ index: fb, text: this._text(n.choices[fb], 'text', n.choices[fb].text), enabled: true, hint: null });
          }
          this.view = Object.assign(this._speakerView(n), { type: 'choice', prompt: n.text !== undefined ? this._text(n, 'text', n.text) : null, choices: list, node: n });
          this.events.emit('view', this.view);
          return;
        }
        if (n.text !== undefined) {
          TS.Effects.run(n.effects, this._ctx());
          this.view = Object.assign(this._speakerView(n), { type: 'line', text: this._text(n, 'text', n.text), node: n });
          this.events.emit('view', this.view);
          return;
        }
        // effects-only / end node
        TS.Effects.run(n.effects, this._ctx());
        if (n.end || !n.next) return this._finishDialogue();
        nodeId = n.next;
      }
    },

    _text(node, field, fallback) {
      const raw = node.raw ? fallback : TS.Strings.get(node._k + '.' + field, fallback);
      return this._tokens(raw, node.speaker);
    },

    _tokens(text, speaker) {
      const GS = TS.GameState, s = this.session;
      const sp = (speaker && TS.Data.characters[speaker]) ? speaker : (s ? s.heroine : null);
      return String(text).replace(/\{(\w+)\}/g, (m, k) => {
        switch (k) {
          case 'player': return GS.playerName;
          case 'nick': return sp ? TS.Affection.nickname(sp) : GS.playerName;
          case 'heroine': return sp ? TS.Data.t(TS.Data.characters[sp], 'name') : m;
          case 'day': return GS.day;
          case 'money': return GS.money;
          case 'weekday': return TS.util.cap(GS.weekday());
          case 'weather': return GS.weather();
          default: return m;
        }
      });
    },

    _speakerView(n) {
      const s = this.session, sp = n.speaker || 'narrator';
      let name = '', portrait = null;
      if (TS.Data.characters[sp]) {
        name = TS.Data.t(TS.Data.characters[sp], 'name');
        portrait = { id: sp, expr: n.expr || 'neutral', dim: false };
        s.lastPortrait = portrait;
      } else if (sp === 'player') {
        name = TS.GameState.playerName;
        if (s.lastPortrait) portrait = Object.assign({}, s.lastPortrait, { dim: true });
      } else if (sp.indexOf('npc:') === 0) {
        name = sp.slice(4);
      }
      return { speaker: sp, name, portrait, bg: n.bg || s.bg, italic: sp === 'narrator' };
    },

    _finishDialogue() {
      const s = this.session;
      if (!s) return;
      if (s.stack.length) {
        const ret = s.stack.pop();
        s.d = ret.d;
        if (ret.next) return this._enter(ret.next);
        return this._finishDialogue();
      }
      const info = { id: s.id, opts: s.opts, heroine: s.heroine };
      this.session = null; this.view = null;
      this.events.emit('end', info);
    },

    abort() { this.session = null; this.view = null; },
  };

  TS.DialogueManager = DM;
  TS.DM = DM;
})(typeof window !== 'undefined' ? window : globalThis);
