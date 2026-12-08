/* ============================================================================
 * MiniGames.js  —  three small games started by dialogue nodes
 *     race  (Mira)  reaction / timing duel          data/minigames/race.json
 *     quiz  (Yuki)  book trivia with a timer        data/minigames/quiz.json
 *     piano (Rin)   4-lane rhythm game              data/minigames/piano.json
 * Each reports a tier to the dialogue:  0 = lose, 1 = ok, 2 = great.
 * Every game has a "Skip (neutral result)" link so nobody is ever stuck.
 * Controls: Space/E/Enter/click (race), 1-4 / arrows + confirm / click (quiz),
 *           arrows or WASD or d-pad = the four lanes (piano), or click a lane.
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;
  const h = (t, c, x) => TS.UI.h(t, c, x);
  const T = (k, f, v) => TS.UI.T(k, f, v);

  /** Common frame: dim backdrop, panel, title, instructions, skip link. */
  function frame(parent, title, who) {
    const el = h('div', 'mg');
    const panel = h('div', 'mg-panel'); el.appendChild(panel);
    const head = h('div', 'mg-head');
    if (who) { const c = document.createElement('canvas'); c.width = 80; c.height = 104; c.className = 'mg-face'; head.appendChild(c); TS.Art.drawPortrait(c.getContext('2d'), who, 'happy', 80, 104); head.face = c; }
    head.appendChild(h('div', 'mg-title', title)); panel.appendChild(head);
    const body = h('div', 'mg-body'); panel.appendChild(body);
    const skip = h('button', 'mini-link mg-skip', T('mg.skip', 'Skip (neutral result)')); panel.appendChild(skip);
    parent.el.appendChild(el);
    return { el, panel, body, skip, head };
  }
  function face(f, who, expr) { if (f.head.face) TS.Art.drawPortrait(f.head.face.getContext('2d'), who, expr, 80, 104); }

  const MG = {
    run(game, params, cb, parent) {
      const fn = MG.games[game];
      let done = false;
      const finish = (tier) => { if (done) return; done = true; setTimeout(() => { inst.destroy(); (inst.rewards || []).forEach((id) => TS.GameState.addItem(id, 1)); cb(tier); }, 0); };
      if (!fn) { TS.warn('unknown minigame ' + game); const inst = { destroy() {}, onPress() {}, update() {} }; finish(1); return inst; }
      const inst = fn(parent, params || {}, finish);
      parent.mg = inst;
      inst.skipTo = () => finish(1);
      return inst;
    },
    games: {},
  };

  // ================================================================== RACE
  MG.games.race = function (parent, params, finish) {
    const cfg = TS.Data.minigames.race || {}, g = TS.GameState;
    const speed = params.speed || 1;
    const f = frame(parent, T('mg.raceTitle', 'Race: React to the GO!'), 'mira');
    f.skip.onclick = () => finish(1);
    const stage = h('div', 'race-stage state-intro'); f.body.appendChild(stage);
    const big = h('div', 'race-big', T('mg.raceReady', 'Ready?')); const small = h('div', 'race-small', T('mg.raceHow', 'Press Space / E / click the moment the light turns green. Too early costs time. Three rounds against Mira.'));
    stage.appendChild(big); stage.appendChild(small);
    const log = h('div', 'race-log'); f.body.appendChild(log);
    let state = 'intro', round = 0, t0 = 0, timer = null, diffs = [], goAt = 0, alive = true, early = false;
    const rounds = cfg.rounds || 3;

    function setState(s, cls, bigT, smallT) { state = s; stage.className = 'race-stage ' + cls; big.textContent = bigT; small.textContent = smallT || ''; }
    function begin() {
      round++; early = false;
      setState('wait', 'state-wait', T('mg.raceWait', 'Wait for it...'), T('mg.raceRound', 'Round {n}/{max}', { n: round, max: rounds }));
      const r = cfg.goDelayRange || [0.9, 2.4];
      timer = setTimeout(() => { if (!alive) return; goAt = performance.now(); setState('go', 'state-go', T('mg.raceGo', 'GO!'), ''); TS.Audio.sfx('go'); timer = setTimeout(() => react(null), 1600); }, (r[0] + Math.random() * (r[1] - r[0])) * 1000);
    }
    function react(ms) {
      if (state !== 'go' && state !== 'wait') return;
      clearTimeout(timer);
      const fit = (g.stats.fitness || 0) * (cfg.fitnessBonusPerPoint || 0.008);
      let you;
      if (state === 'wait') { you = 0.6 + (cfg.falseStartPenalty || 0.25); early = true; }
      else you = ms === null ? 1.6 : ms / 1000;
      you = Math.max(0.12, you - fit);
      const mira = Math.max(0.15, (cfg.miraBase || 0.34) / speed + (Math.random() - 0.5) * 2 * (cfg.miraSpread || 0.08));
      const win = you < mira; diffs.push(mira - you);
      TS.Audio.sfx(win ? 'perfect' : 'miss'); face(f, 'mira', win ? 'sad' : 'happy');
      const row = h('div', 'race-row ' + (win ? 'win' : 'lose'), T('mg.raceResult', 'Round {n}: you {you}s — Mira {mira}s — {r}', { n: round, you: you.toFixed(3), mira: mira.toFixed(3), r: early ? T('mg.raceEarly', 'false start!') : win ? T('mg.raceWin', 'you win!') : T('mg.raceLose', 'Mira wins!') }));
      log.appendChild(row);
      setState('between', win ? 'state-win' : 'state-lose', win ? T('mg.raceWin', 'you win!') : T('mg.raceLose', 'Mira wins!'), '');
      if (round >= rounds) { timer = setTimeout(end, 1100); } else timer = setTimeout(() => { if (alive) begin(); }, 1100);
    }
    function end() {
      const avg = diffs.reduce((a, b) => a + b, 0) / diffs.length;
      const tier = avg >= (cfg.greatMargin || 0.04) ? 2 : avg >= -(cfg.okMargin || 0.12) ? 1 : 0;
      setState('done', 'state-done', [T('mg.raceT0', 'Mira is way faster!'), T('mg.raceT1', 'Close race!'), T('mg.raceT2', 'You beat Mira!')][tier], '');
      timer = setTimeout(() => finish(tier), 1300);
    }
    function press() { if (state === 'intro') begin(); else if (state === 'wait') react(null); else if (state === 'go') react(performance.now() - goAt); }
    stage.onclick = press;
    return { destroy() { alive = false; clearTimeout(timer); if (f.el.parentNode) f.el.parentNode.removeChild(f.el); }, onPress(a) { if (a === 'confirm') press(); }, update() {} };
  };

  // ================================================================== QUIZ
  MG.games.quiz = function (parent, params, finish) {
    const cfg = TS.Data.minigames.quiz || { questions: [], timePerQuestion: 14 };
    const rounds = Math.min(params.rounds || 5, cfg.questions.length || 1);
    const f = frame(parent, T('mg.quizTitle', 'Book Quiz'), 'yuki');
    f.skip.onclick = () => finish(1);
    const pool = cfg.questions.slice().sort(() => Math.random() - 0.5).slice(0, rounds);
    const prog = h('div', 'quiz-prog'), q = h('div', 'quiz-q'), bar = h('div', 'quiz-timer'), fill = h('i'), opts = h('div', 'quiz-opts');
    bar.appendChild(fill); f.body.appendChild(prog); f.body.appendChild(q); f.body.appendChild(bar); f.body.appendChild(opts);
    let idx = -1, correct = 0, left = 0, locked = false, sel = 0, cur = null, alive = true, tmr = null;

    function next() {
      idx++;
      if (idx >= pool.length) return end();
      const src = pool[idx];
      const order = src.a.map((t, i) => ({ t, ok: i === src.correct })).sort(() => Math.random() - 0.5);
      cur = { order }; locked = false; sel = 0; left = cfg.timePerQuestion || 14;
      prog.textContent = T('mg.quizProg', 'Question {n}/{max}  ·  Correct: {c}', { n: idx + 1, max: pool.length, c: correct });
      q.textContent = src.q; opts.textContent = '';
      order.forEach((o, i) => { const b = h('button', 'quiz-opt'); b.appendChild(h('span', 'num', String(i + 1))); b.appendChild(h('span', '', o.t)); b.onclick = () => choose(i); b.onmouseenter = () => { sel = i; mark(); }; opts.appendChild(b); });
      mark();
    }
    function mark() { Array.prototype.forEach.call(opts.children, (b, i) => b.classList.toggle('sel', i === sel && !locked)); }
    function choose(i) {
      if (locked || !cur) return; locked = true;
      const ok = i >= 0 && cur.order[i].ok; if (ok) correct++;
      TS.Audio.sfx(ok ? 'perfect' : 'miss'); face(f, 'yuki', ok ? 'happy' : 'sad');
      Array.prototype.forEach.call(opts.children, (b, j) => { b.classList.remove('sel'); if (cur.order[j].ok) b.classList.add('right'); else if (j === i) b.classList.add('wrong'); });
      tmr = setTimeout(() => { if (alive) next(); }, 1000);
    }
    function end() {
      const mistakes = pool.length - correct;
      const tier = mistakes <= 1 ? 2 : correct >= Math.ceil(pool.length / 2) ? 1 : 0;
      q.textContent = [T('mg.quizT0', 'Hmm... perhaps you should read more.'), T('mg.quizT1', 'Not bad at all.'), T('mg.quizT2', 'Impressive. You have actually read these.')][tier];
      opts.textContent = ''; prog.textContent = T('mg.quizScore', 'Score: {c}/{max}', { c: correct, max: pool.length });
      tmr = setTimeout(() => finish(tier), 1500);
    }
    next();
    return {
      destroy() { alive = false; clearTimeout(tmr); if (f.el.parentNode) f.el.parentNode.removeChild(f.el); },
      onPress(a) {
        if (locked || !cur) return; const n = cur.order.length;
        if (a === 'up') { sel = (sel + n - 1) % n; mark(); } else if (a === 'down') { sel = (sel + 1) % n; mark(); } else if (a === 'confirm') choose(sel);
      },
      update(dt) {
        if (locked || !cur || idx >= pool.length) return;
        left -= dt; fill.style.width = Math.max(0, left / (cfg.timePerQuestion || 14) * 100) + '%';
        if (left <= 0) choose(-1);
      },
      numKey(n) { if (!locked && cur && n < cur.order.length) choose(n); },
    };
  };

  // ================================================================== PIANO
  MG.games.piano = function (parent, params, finish) {
    const cfg = TS.Data.minigames.piano || { songs: {} };
    const song = cfg.songs[params.song] || cfg.songs[Object.keys(cfg.songs)[0]];
    const f = frame(parent, (song && song.title) || T('mg.pianoTitle', 'Piano'), 'rin');
    f.skip.onclick = () => finish(1);
    if (!song) { setTimeout(() => finish(1), 0); return { destroy() { if (f.el.parentNode) f.el.parentNode.removeChild(f.el); }, onPress() {}, update() {} }; }
    const W = 360, H = 360, LANES = 4, hitY = 300, win = cfg.hitWindow || 0.32;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; cv.className = 'piano-cv'; f.body.appendChild(cv);
    const info = h('div', 'piano-info', T('mg.pianoHow', 'Hit the notes as they reach the line. Lanes: ← ↓ ↑ → (or A S W D, d-pad, or click).')); f.body.appendChild(info);
    const ctx = cv.getContext('2d');
    const notes = song.notes.map((n) => ({ b: n[0] + (song.lead || 4), lane: n[1], hit: false, miss: false }));
    const total = notes.length, endBeat = notes[notes.length - 1].b + 2;
    let t = -2.2, hits = 0, perfect = 0, combo = 0, best = 0, flash = [0, 0, 0, 0], msg = '', msgT = 0, over = false, alive = true;
    const bpm = song.bpm || 90, beatNow = () => Math.max(0, t) * bpm / 60;
    const LANE_KEYS = { left: 0, down: 1, up: 2, right: 3 };
    const LABEL = ['←', '↓', '↑', '→'], COL = ['#ff6b8b', '#ffd23f', '#5bd6ff', '#9b7bff'];

    function press(l) {
      if (over || t < 0) return; flash[l] = 0.18;
      const b = beatNow(); let best_ = null;
      notes.forEach((n) => { if (n.lane === l && !n.hit && !n.miss && Math.abs(n.b - b) <= win && (!best_ || Math.abs(n.b - b) < Math.abs(best_.b - b))) best_ = n; });
      if (best_) { best_.hit = true; hits++; combo++; best = Math.max(best, combo); const pf = Math.abs(best_.b - b) < 0.12; if (pf) perfect++; msg = pf ? T('mg.perfect', 'Perfect!') : T('mg.good', 'Good'); msgT = 0.5; TS.Audio.sfx(pf ? 'perfect' : 'hit'); }
      else { combo = 0; }
    }
    cv.addEventListener('mousedown', (e) => { const r = cv.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width * W; press(TS.util.clamp(Math.floor(x / (W / LANES)), 0, LANES - 1)); });

    function draw() {
      const b = beatNow(), lead = song.lead || 4, laneW = W / LANES;
      ctx.clearRect(0, 0, W, H);
      const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#1e1630'); g.addColorStop(1, '#3a2850'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      for (let l = 0; l < LANES; l++) {
        ctx.fillStyle = l % 2 ? 'rgba(255,255,255,.04)' : 'rgba(255,255,255,.08)'; ctx.fillRect(l * laneW, 0, laneW, H);
        if (flash[l] > 0) { ctx.fillStyle = COL[l] + '55'; ctx.fillRect(l * laneW, hitY - 30, laneW, 60); }
        ctx.fillStyle = COL[l]; ctx.globalAlpha = 0.9; ctx.font = 'bold 20px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(LABEL[l], l * laneW + laneW / 2, hitY + 40); ctx.globalAlpha = 1;
      }
      ctx.fillStyle = '#fff'; ctx.fillRect(0, hitY - 1, W, 3);
      notes.forEach((n) => {
        if (n.hit) return;
        const y = hitY - (n.b - b) * (hitY / lead);
        if (y < -20 || y > H + 20) return;
        ctx.globalAlpha = n.miss ? 0.25 : 1; ctx.fillStyle = COL[n.lane]; TS.Art.roundRect(ctx, n.lane * laneW + 8, y - 11, laneW - 16, 22, 8); ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); ctx.globalAlpha = 1;
      });
      ctx.fillStyle = '#fff'; ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'left'; ctx.fillText(T('mg.combo', 'Combo {n}', { n: combo }), 8, 20);
      ctx.textAlign = 'right'; ctx.fillText(hits + '/' + total, W - 8, 20);
      if (t < 0) { ctx.textAlign = 'center'; ctx.font = 'bold 40px sans-serif'; ctx.fillText(String(Math.ceil(-t)), W / 2, 150); }
      if (msgT > 0) { ctx.textAlign = 'center'; ctx.font = 'bold 22px sans-serif'; ctx.globalAlpha = Math.min(1, msgT * 2); ctx.fillText(msg, W / 2, 120); ctx.globalAlpha = 1; }
    }
    draw();
    return {
      destroy() { alive = false; if (f.el.parentNode) f.el.parentNode.removeChild(f.el); },
      onPress(a) { if (a in LANE_KEYS) press(LANE_KEYS[a]); },
      update(dt) {
        if (over) return;
        t += dt; msgT -= dt; for (let i = 0; i < 4; i++) flash[i] = Math.max(0, flash[i] - dt);
        const b = beatNow(); notes.forEach((n) => { if (!n.hit && !n.miss && b > n.b + win) { n.miss = true; combo = 0; } });
        draw();
        if (b > endBeat) {
          over = true; const acc = hits / total, tier = acc >= (cfg.tierRules ? cfg.tierRules.great : 0.85) ? 2 : acc >= (cfg.tierRules ? cfg.tierRules.ok : 0.5) ? 1 : 0;
          face(f, 'rin', tier === 0 ? 'sad' : 'happy');
          info.textContent = T('mg.pianoDone', 'Accuracy {a}%  ·  Best combo {c}', { a: Math.round(acc * 100), c: best });
          setTimeout(() => { if (alive) finish(tier); }, 1500);
        }
      },
    };
  };

  // ================================================================== FISHING
  MG.games.fishing = function (parent, params, finish) {
    const cfg = TS.Data.minigames.fishing || {}, g = TS.GameState;
    const f = frame(parent, T('mg.fishTitle', 'Fishing'), null);
    const caught = [];
    f.skip.onclick = () => { caught.push('fish_minnow'); finish(1); };
    const W = 360, H = 230;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; cv.className = 'piano-cv'; f.body.appendChild(cv);
    const info = h('div', 'piano-info', ''); f.body.appendChild(info);
    const ctx = cv.getContext('2d');
    cv.addEventListener('mousedown', () => press());
    const casts = cfg.casts || 4, wr = cfg.waitRange || [1.1, 3.2], bw = cfg.biteWindow || 0.95;
    let st = 'ready', cast = 0, timer = 0, score = 0, fish = null, m = 0, dir = 1, zc = 0.5, zw = 0.3, t = 0, msg = '', alive = true, over = false;
    const fishList = cfg.fish || [];
    function pickFish() {
      const tot = fishList.reduce((a, x) => a + x.w, 0); let r = Math.random() * tot;
      for (const x of fishList) { r -= x.w; if (r <= 0) return x; }
      return fishList[0];
    }
    function say(s, hold) { msg = s; info.textContent = s; timer = hold || 1.1; }
    function next() { if (cast >= casts) return end(); st = 'ready'; info.textContent = T('mg.fishReady', 'Cast {n}/{max}: press Space / E / click to cast.', { n: cast + 1, max: casts }); }
    function press() {
      if (over) return;
      if (st === 'ready') { cast++; st = 'wait'; timer = wr[0] + Math.random() * (wr[1] - wr[0]); info.textContent = T('mg.fishWait', 'Wait for the bobber to dip...'); TS.Audio.sfx('confirm'); }
      else if (st === 'wait') { st = 'result'; say(T('mg.fishEarly', 'Too early! You scared the fish.')); TS.Audio.sfx('miss'); }
      else if (st === 'bite') {
        fish = pickFish(); st = 'reel'; m = 0; dir = 1;
        const bonus = (g.stats.charm || 0) * (cfg.zoneBonusPerCharm || 0.006);
        zw = Math.min(0.6, fish.zone + bonus); zc = 0.3 + Math.random() * 0.4;
        info.textContent = T('mg.fishReel', 'Hooked! Press again while the marker is in the green zone.'); TS.Audio.sfx('hit');
      } else if (st === 'reel') {
        const ok = Math.abs(m - zc) <= zw / 2;
        if (ok) { score += fish.value; caught.push(fish.id); st = 'result'; say(T('mg.fishCatch', 'Caught a {name}!', { name: TS.Data.itemName(fish.id) }), 1.3); TS.Audio.sfx('perfect'); }
        else { st = 'result'; say(T('mg.fishLost', 'It slipped off the hook...')); TS.Audio.sfx('miss'); }
        fish = null;
      }
    }
    function end() {
      over = true;
      const tier = score >= (cfg.great || 5) ? 2 : score >= (cfg.ok || 2) ? 1 : 0;
      info.textContent = T('mg.fishDone', 'You caught {n} fish.', { n: caught.length });
      setTimeout(() => { if (alive) finish(tier); }, 1400);
    }
    function draw() {
      const grd = ctx.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, '#9fd8ff'); grd.addColorStop(0.42, '#ffe9c4'); grd.addColorStop(0.43, '#3f93d6'); grd.addColorStop(1, '#1f5f9e');
      ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#7a5c3e'; ctx.beginPath(); ctx.moveTo(0, 90); ctx.lineTo(90, 100); ctx.lineTo(120, H); ctx.lineTo(0, H); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) { const y = 110 + i * 18, o = Math.sin(t * 1.5 + i) * 6; ctx.beginPath(); ctx.moveTo(130 + o, y); ctx.lineTo(220 + o, y); ctx.stroke(); }
      const bx = 250, by = 120 + (st === 'bite' ? 12 + Math.sin(t * 30) * 4 : Math.sin(t * 2) * 2);
      ctx.strokeStyle = '#ddd'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(70, 40); ctx.quadraticCurveTo(160, 20, bx, by - 6); ctx.stroke();
      ctx.strokeStyle = '#5a3a1c'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(40, 100); ctx.lineTo(70, 40); ctx.stroke();
      if (st !== 'ready') { ctx.fillStyle = '#ff5050'; ctx.beginPath(); ctx.arc(bx, by, 6, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillRect(bx - 6, by - 1, 12, 3); }
      if (st === 'bite') { ctx.fillStyle = '#fff'; ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('!', bx, by - 22); ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.beginPath(); ctx.arc(bx, by + 4, 12 + (t * 40 % 14), 0, 7); ctx.stroke(); }
      if (st === 'reel') {
        const bx0 = 40, bw0 = W - 80, by0 = 190;
        ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fillRect(bx0, by0, bw0, 18);
        ctx.fillStyle = '#3fcf6a'; ctx.fillRect(bx0 + (zc - zw / 2) * bw0, by0, zw * bw0, 18);
        ctx.fillStyle = '#fff'; ctx.fillRect(bx0 + m * bw0 - 3, by0 - 4, 6, 26);
      }
      ctx.fillStyle = '#fff'; ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'left'; ctx.fillText(T('mg.fishScore', 'Fish: {n}', { n: caught.length }), 8, 20);
    }
    next(); draw();
    return {
      rewards: caught,
      destroy() { alive = false; if (f.el.parentNode) f.el.parentNode.removeChild(f.el); },
      onPress(a) { if (a === 'confirm') press(); },
      update(dt) {
        t += dt;
        if (!over) {
          if (st === 'wait') { timer -= dt; if (timer <= 0) { st = 'bite'; timer = bw; info.textContent = T('mg.fishBite', 'A bite! Press now!'); TS.Audio.sfx('go'); } }
          else if (st === 'bite') { timer -= dt; if (timer <= 0) { st = 'result'; say(T('mg.fishAway', 'Too slow. It got away.')); } }
          else if (st === 'reel') { m += dir * dt * (fish ? fish.speed : 1) * 0.9; if (m >= 1) { m = 1; dir = -1; } if (m <= 0) { m = 0; dir = 1; } }
          else if (st === 'result') { timer -= dt; if (timer <= 0) next(); }
        }
        draw();
      },
      click() { press(); },
      _cv: cv,
    };
  };

  // ================================================================== COOKING
  MG.games.cooking = function (parent, params, finish) {
    const cfg = TS.Data.minigames.cooking || { recipes: {} };
    const rid = params.recipe && cfg.recipes[params.recipe] ? params.recipe : Object.keys(cfg.recipes)[0];
    const rec = cfg.recipes[rid];
    const f = frame(parent, rec ? TS.Strings.get('mg.cook.' + rid + '.title', rec.title) : T('mg.cookTitle', 'Cooking'), null);
    f.skip.onclick = () => finish(1);
    if (!rec) { setTimeout(() => finish(1), 0); return { destroy() { if (f.el.parentNode) f.el.parentNode.removeChild(f.el); }, onPress() {}, update() {} }; }
    const stage = h('div', 'cook-stage'); f.body.appendChild(stage);
    const icon = h('div', 'cook-icon'), label = h('div', 'cook-label'), bar = h('div', 'cook-bar'), zone = h('i', 'cook-zone'), mark = h('i', 'cook-mark'), res = h('div', 'cook-res');
    bar.appendChild(zone); bar.appendChild(mark);
    [icon, label, bar, res].forEach((e) => stage.appendChild(e));
    const prog = h('div', 'piano-info', ''); f.body.appendChild(prog);
    let idx = -1, m = 0, dir = 1, zc = 0.5, zw = 0.3, spd = 1, state = 'intro', pts = 0, alive = true, tmr = null;
    label.textContent = T('mg.cookHow', 'Press Space / E / click when the marker is in the green zone. Dead centre is perfect.');
    icon.textContent = rec.icon || '🍳'; res.textContent = T('mg.cookStart', 'Press to start cooking.');
    function step() {
      idx++; if (idx >= rec.steps.length) return end();
      const s = rec.steps[idx]; state = 'run'; m = 0; dir = 1; spd = s.speed || 1.2; zw = Math.min(0.6, (s.zone || 0.25) + (TS.GameState.stats.intellect || 0) * 0.004); zc = 0.25 + Math.random() * 0.5;
      icon.textContent = s.icon || '🍳'; label.textContent = TS.Strings.get('mg.cook.' + rid + '.step.' + idx, s.label); res.textContent = '';
      zone.style.left = (zc - zw / 2) * 100 + '%'; zone.style.width = zw * 100 + '%';
      prog.textContent = T('mg.cookProg', 'Step {n}/{max}', { n: idx + 1, max: rec.steps.length });
    }
    function press() {
      if (state === 'intro') return step();
      if (state !== 'run') return;
      const d = Math.abs(m - zc); let q = d <= zw * 0.2 ? 2 : d <= zw / 2 ? 1 : 0; pts += q; state = 'wait';
      TS.Audio.sfx(q === 2 ? 'perfect' : q === 1 ? 'hit' : 'miss');
      res.textContent = [T('mg.cookMiss', 'Oops!'), T('mg.cookGood', 'Good'), T('mg.cookPerfect', 'Perfect!')][q];
      tmr = setTimeout(() => { if (alive) step(); }, 750);
    }
    function end() {
      state = 'done'; const avg = pts / rec.steps.length, tier = avg >= (cfg.great || 1.35) ? 2 : avg >= (cfg.ok || 0.7) ? 1 : 0;
      icon.textContent = ['😖', '🙂', '😋'][tier]; label.textContent = [T('mg.cookT0', 'Not your finest dish.'), T('mg.cookT1', 'Pretty tasty!'), T('mg.cookT2', 'Restaurant quality!')][tier]; res.textContent = '';
      tmr = setTimeout(() => { if (alive) finish(tier); }, 1500);
    }
    stage.onclick = press;
    return {
      destroy() { alive = false; clearTimeout(tmr); if (f.el.parentNode) f.el.parentNode.removeChild(f.el); },
      onPress(a) { if (a === 'confirm') press(); },
      update(dt) { if (state !== 'run') return; m += dir * dt * spd * 0.9; if (m >= 1) { m = 1; dir = -1; } if (m <= 0) { m = 0; dir = 1; } mark.style.left = m * 100 + '%'; },
    };
  };

  TS.MiniGames = MG;
})(typeof window !== 'undefined' ? window : globalThis);
