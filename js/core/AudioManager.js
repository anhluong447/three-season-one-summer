/* ============================================================================
 * AudioManager.js  —  Plays files listed in data/art.json "audio" when
 * present; otherwise synthesizes music (see TRACKS) and sfx live with Web Audio.
 *   >>> REPLACE: put real files in assets/ and list them under "audio" in data/art.json <<<
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;
  const KEY = 'threeSeasons.settings';


  // ====================================================================== PROCEDURAL MUSIC
  // No audio files needed: every track is synthesized live with Web Audio (pads, plucks, bass, drums,
  // a generated lead melody and a little reverb). Tracks are tiny data tables (TRACKS) - swap them for
  // real files any time through data/art.json "audio".
  const NOTE = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], pent: [0, 2, 4, 7, 9], minpent: [0, 3, 5, 7, 10] };
  const CH = { maj: [0, 4, 7], min: [0, 3, 7], maj7: [0, 4, 7, 11], min7: [0, 3, 7, 10], dom7: [0, 4, 7, 10], add9: [0, 4, 7, 14] };
  const UP8 = [0, 1, 2, 3, 2, 1, 2, 1], BROKEN = [0, 2, 1, 3, 0, 2, 1, 3], ALB = [0, 2, 1, 2, 0, 2, 1, 2], GAL = [0, 1, 2, 1, 2, 3, 2, 1, 0, 1, 2, 3, 4, 3, 2, 1];
  const TRACKS = {
    title:    { gain: 1.2, bpm: 80,  root: 60, scale: 'major', prog: [[0, 'maj7'], [7, 'maj'], [9, 'min7'], [5, 'maj7']], pad: 0.9, bass: { wave: 'sine', pat: 'x.......x.......', vol: 0.5 },
                arp: { inst: 'bell', pat: UP8, every: 2, vol: 0.34 }, lead: { inst: 'sine', dens: 0.55, vib: 1, vol: 0.5 }, drums: { hat: '..o...o...o...o.', kick: 'x.......x.......', kv: 0.5 } },
    home:     { gain: 1.1, bpm: 70,  root: 65, scale: 'major', prog: [[0, 'maj7'], [9, 'min7'], [2, 'min7'], [7, 'dom7']], pad: 0.8, bass: { wave: 'sine', pat: 'x.....x.x.......', vol: 0.5 },
                arp: { inst: 'pluck', pat: ALB, every: 2, vol: 0.3 }, lead: { inst: 'bell', dens: 0.32, vol: 0.34 }, drums: { kick: 'x.......x..x....', snare: '........x.......', hat: 'o.o.o.o.o.o.o.o.', kv: 0.5, sv: 0.35, hv: 0.5 }, swing: 0.16 },
    town:     { bpm: 104, root: 67, scale: 'major', prog: [[0, 'maj'], [7, 'maj'], [4, 'min'], [5, 'maj']], pad: 0.45, bass: { wave: 'triangle', pat: 'x..x..f.x..x..f.', vol: 0.55 },
                arp: { inst: 'pluck', pat: BROKEN, every: 2, vol: 0.3 }, lead: { inst: 'triangle', dens: 0.6, vol: 0.42, vib: 0.6 }, drums: { kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.', kv: 0.55, sv: 0.4, hv: 0.5 } },
    beach:    { gain: 1.3, bpm: 110, root: 62, scale: 'major', prog: [[0, 'maj'], [7, 'maj'], [9, 'min'], [5, 'maj']], pad: 0.4, bass: { wave: 'triangle', pat: 'x.....x...x.....', vol: 0.55 },
                stab: { pat: '..x...x...x...x.', inst: 'pluck', vol: 0.3 }, lead: { inst: 'bell', dens: 0.62, vol: 0.4, scale: 'pent' }, drums: { kick: 'x.....x...x.....', shaker: 'x.x.x.x.x.x.x.x.', kv: 0.45, shv: 0.5 } },
    library:  { gain: 2.0, bpm: 60,  root: 57, scale: 'minor', prog: [[0, 'min7'], [8, 'maj7'], [3, 'maj'], [10, 'maj']], pad: 0.9, bass: { wave: 'sine', pat: 'x...............', vol: 0.45 },
                arp: { inst: 'bell', pat: UP8, every: 2, vol: 0.3 }, lead: { inst: 'sine', dens: 0.28, vib: 1, vol: 0.4 }, drums: {} },
    hotel:    { gain: 1.2, bpm: 76,  root: 60, scale: 'major', prog: [[2, 'min7'], [7, 'dom7'], [0, 'maj7'], [9, 'min7']], pad: 0.6, bass: { wave: 'sine', pat: 'x..x..x.x..x..x.', vol: 0.5 },
                arp: { inst: 'pluck', pat: ALB, every: 2, vol: 0.3 }, lead: { inst: 'sine', dens: 0.46, vib: 1, vol: 0.42 }, drums: { hat: 'x.x.x.x.x.x.x.x.', kick: 'x.......x.......', kv: 0.35, hv: 0.35 }, swing: 0.2 },
    arcade:   { bpm: 136, root: 69, scale: 'minor', prog: [[0, 'min'], [8, 'maj'], [3, 'maj'], [10, 'maj']], pad: 0, bass: { wave: 'square', pat: 'x.o.x.o.x.o.x.o.', vol: 0.3 },
                arp: { inst: 'square', pat: GAL, every: 1, vol: 0.13 }, lead: { inst: 'square', dens: 0.72, vol: 0.2, scale: 'minpent' }, drums: { kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', kv: 0.6, sv: 0.4, hv: 0.35 } },
    event:    { gain: 1.4, bpm: 74,  root: 63, scale: 'major', prog: [[0, 'maj'], [9, 'min'], [5, 'maj'], [7, 'maj']], pad: 1.0, bass: { wave: 'sine', pat: 'x.......x.......', vol: 0.5 },
                arp: { inst: 'bell', pat: UP8, every: 2, vol: 0.3 }, lead: { inst: 'triangle', dens: 0.5, vib: 1, vol: 0.45 }, drums: { kick: 'x...............', kv: 0.4 } },
    festival: { bpm: 118, root: 65, scale: 'major', prog: [[0, 'maj'], [5, 'maj'], [7, 'maj'], [0, 'maj']], pad: 0.3, bass: { wave: 'triangle', pat: 'x.x.x.x.x.x.x.x.', vol: 0.5 },
                stab: { pat: '..x...x...x...x.', inst: 'pluck', vol: 0.26 }, lead: { inst: 'bell', dens: 0.78, vol: 0.42, scale: 'pent' }, drums: { kick: 'x..x..x.x..x..x.', snare: '....x.......x...', hat: 'xxxxxxxxxxxxxxxx', kv: 0.65, sv: 0.4, hv: 0.22 } },
    ending:   { gain: 1.7, bpm: 68,  root: 65, scale: 'major', prog: [[0, 'maj7'], [7, 'maj'], [4, 'min7'], [9, 'min7']], pad: 1.0, bass: { wave: 'sine', pat: 'x...............', vol: 0.5 },
                arp: { inst: 'bell', pat: UP8, every: 2, vol: 0.34 }, lead: { inst: 'sine', dens: 0.42, vib: 1, vol: 0.5 }, drums: {} },
    cafe:     { gain: 1.2, bpm: 76,  root: 62, scale: 'major', prog: [[0, 'maj7'], [9, 'min7'], [2, 'min7'], [7, 'dom7']], pad: 0.65, bass: { wave: 'sine', pat: 'x...x...x...x...', vol: 0.45 },
                arp: { inst: 'pluck', pat: BROKEN, every: 2, vol: 0.28 }, lead: { inst: 'bell', dens: 0.4, vib: 0.8, vol: 0.38 }, drums: { kick: 'x.......x.......', hat: '..o...o...o...o.', kv: 0.4, hv: 0.35 }, swing: 0.2 },
    shrine:   { gain: 1.5, bpm: 62,  root: 60, scale: 'minpent', prog: [[0, 'min'], [5, 'min'], [7, 'min'], [0, 'min']], pad: 0.85, bass: { wave: 'sine', pat: 'x...............', vol: 0.4 },
                arp: { inst: 'bell', pat: UP8, every: 3, vol: 0.32 }, lead: { inst: 'sine', dens: 0.3, vib: 1.2, vol: 0.45 }, drums: {} },
    riverside:{ gain: 1.3, bpm: 72,  root: 65, scale: 'major', prog: [[0, 'maj7'], [5, 'maj7'], [9, 'min7'], [7, 'maj']], pad: 0.7, bass: { wave: 'sine', pat: 'x.......x.......', vol: 0.48 },
                arp: { inst: 'pluck', pat: ALB, every: 2, vol: 0.32 }, lead: { inst: 'bell', dens: 0.48, vib: 0.9, vol: 0.42 }, drums: { hat: '..x...x...x...x.', kv: 0.3, hv: 0.25 } },
    city:     { gain: 1.1, bpm: 112, root: 67, scale: 'major', prog: [[0, 'maj'], [9, 'min'], [5, 'maj'], [7, 'maj']], pad: 0.4, bass: { wave: 'triangle', pat: 'x..x..x.x..x..x.', vol: 0.5 },
                arp: { inst: 'square', pat: UP8, every: 2, vol: 0.16 }, lead: { inst: 'triangle', dens: 0.55, vib: 0.7, vol: 0.38 }, drums: { kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', kv: 0.5, sv: 0.38, hv: 0.3 } },
  };
  TRACKS.rooftop = TRACKS.library;

  function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function genMelody(tr, seed) {
    const r = mulberry(seed), sc = SCALES[(tr.lead && tr.lead.scale) || tr.scale], lo = tr.root + 12, hi = tr.root + 26, pool = [];
    for (let m = lo; m <= hi; m++) if (sc.indexOf((((m - tr.root) % 12) + 12) % 12) >= 0) pool.push(m);
    const bars = tr.prog.length * 2, out = new Array(bars * 16).fill(null), dens = tr.lead.dens;
    let idx = Math.floor(pool.length / 2);
    const chordPCs = (bar) => { const c = tr.prog[bar % tr.prog.length]; return CH[c[1]].map((i) => (c[0] + i) % 12); };
    for (let bar = 0; bar < bars; bar++) {
      if (bar === tr.prog.length || bar === tr.prog.length + 1) { for (let s = 0; s < 16; s++) out[bar * 16 + s] = out[(bar - tr.prog.length) * 16 + s]; continue; }   // phrase repeats
      const pcs = chordPCs(bar);
      for (let s = 0; s < 16; s += 2) {
        if (r() > dens * (s % 8 === 0 ? 1.25 : 0.9)) continue;
        idx = clampI(idx + [-2, -1, -1, 0, 1, 1, 2][(r() * 7) | 0], 0, pool.length - 1);
        if (s % 8 === 0) { let best = idx, bd = 99; pool.forEach((m, i) => { if (pcs.indexOf((((m - tr.root) % 12) + 12) % 12) >= 0 && Math.abs(i - idx) < bd) { bd = Math.abs(i - idx); best = i; } }); idx = best; }
        const long = r() < 0.3; out[bar * 16 + s] = { m: pool[idx], len: long ? 4 : 2 };
        if (long) s += 2;
      }
    }
    out[(bars - 1) * 16] = { m: tr.root + 12 + (tr.scale === 'minor' ? 0 : 0), len: 8 };   // resolve to the tonic
    for (let s = 2; s < 16; s++) out[(bars - 1) * 16 + s] = null;
    return out;
  }
  function clampI(v, a, b) { return v < a ? a : v > b ? b : v; }

  /** A music engine bound to one AudioContext. start(key) crossfades; scheduleOffline() is used for tests. */
  function createMusic(ac, out) {
    const noiseBuf = (() => { const b = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; })();
    const reverb = ac.createConvolver();
    { const len = (ac.sampleRate * 1.8) | 0, buf = ac.createBuffer(2, len, ac.sampleRate); for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); } reverb.buffer = buf; }
    const wet = ac.createGain(); wet.gain.value = 0.32; reverb.connect(wet); wet.connect(out);
    const M = { cur: null, key: null, timer: null };

    function voice(bus, o) {
      const t = o.t, osc = ac.createOscillator(), g = ac.createGain();
      osc.type = o.wave || 'sine'; osc.frequency.value = o.freq; if (o.detune) osc.detune.value = o.detune;
      let node = osc;
      if (o.lp) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; osc.connect(f); node = f; }
      node.connect(g); g.connect(bus);
      const a = o.a || 0.004, vol = Math.max(0.0002, o.vol);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + a);
      let end;
      if (o.decay) { g.gain.exponentialRampToValueAtTime(0.0002, t + o.decay); end = t + o.decay; }
      else { g.gain.setValueAtTime(vol, t + Math.max(a, o.dur)); g.gain.exponentialRampToValueAtTime(0.0002, t + o.dur + (o.rel || 0.2)); end = t + o.dur + (o.rel || 0.2); }
      if (o.vib) { const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 5.2; lg.gain.value = 0; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(7 * o.vib, t + 0.35); l.connect(lg); lg.connect(osc.detune); l.start(t); l.stop(end + 0.05); }
      osc.start(t); osc.stop(end + 0.05);
    }
    const inst = {
      pluck(bus, t, f, d, v) { voice(bus, { t, freq: f, wave: 'triangle', vol: v, decay: Math.min(1.2, d * 1.4 + 0.25), lp: 3200 }); voice(bus, { t, freq: f * 2, wave: 'sine', vol: v * 0.3, decay: 0.3 }); },
      bell(bus, t, f, d, v) { voice(bus, { t, freq: f, wave: 'sine', vol: v, decay: Math.min(1.8, d * 1.6 + 0.5) }); voice(bus, { t, freq: f * 2.76, wave: 'sine', vol: v * 0.22, decay: 0.45 }); voice(bus, { t, freq: f * 4.1, wave: 'sine', vol: v * 0.08, decay: 0.2 }); },
      sine(bus, t, f, d, v, vib) { voice(bus, { t, freq: f, wave: 'sine', vol: v, a: 0.03, dur: d, rel: 0.25, vib }); voice(bus, { t, freq: f * 2, wave: 'sine', vol: v * 0.12, a: 0.05, dur: d, rel: 0.2 }); },
      triangle(bus, t, f, d, v, vib) { voice(bus, { t, freq: f, wave: 'triangle', vol: v, a: 0.02, dur: d, rel: 0.2, vib, lp: 2600 }); },
      square(bus, t, f, d, v) { voice(bus, { t, freq: f, wave: 'square', vol: v, a: 0.004, dur: d * 0.8, rel: 0.05, lp: 2800 }); },
    };
    function noise(bus, t, o) {
      const s = ac.createBufferSource(); s.buffer = noiseBuf; const f = ac.createBiquadFilter(); f.type = o.type; f.frequency.value = o.freq; if (o.q) f.Q.value = o.q;
      const g = ac.createGain(); g.gain.setValueAtTime(o.vol, t); g.gain.exponentialRampToValueAtTime(0.0002, t + o.dur); s.connect(f); f.connect(g); g.connect(bus); s.start(t); s.stop(t + o.dur + 0.02);
    }
    function kick(bus, t, v) { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); g.gain.setValueAtTime(v * 0.8, t); g.gain.exponentialRampToValueAtTime(0.0002, t + 0.22); o.connect(g); g.connect(bus); o.start(t); o.stop(t + 0.25); }
    function snare(bus, t, v) { noise(bus, t, { type: 'highpass', freq: 1600, vol: v * 0.5, dur: 0.14 }); voice(bus, { t, freq: 190, wave: 'triangle', vol: v * 0.3, decay: 0.09 }); }

    function stepAt(S, step, t) {
      const tr = S.tr, bar = Math.floor(step / 16) % (tr.prog.length * 2), s = step % 16, ch = tr.prog[bar % tr.prog.length], sd = 60 / tr.bpm / 4;
      const notes = CH[ch[1]].map((i) => tr.root + ch[0] + i), tones = notes.concat(notes.map((n) => n + 12));
      const bus = S.bus;
      if (s === 0 && tr.pad) CH[ch[1]].forEach((i, k) => [-12, 0].forEach((oct, j) => voice(bus, { t, freq: NOTE(tr.root + ch[0] + i + oct), wave: j ? 'sawtooth' : 'triangle', vol: 0.05 * tr.pad * (j ? 0.35 : 1), a: 0.5, dur: sd * 14, rel: 1.2, lp: 900, detune: (k - 1) * 4 })));
      const b = tr.bass; if (b) { const c = b.pat[s]; if (c && c !== '.') voice(bus, { t, freq: NOTE(tr.root + ch[0] - 24 + (c === 'f' ? 7 : c === 'o' ? 12 : 0)), wave: b.wave, vol: 0.2 * b.vol, a: 0.01, dur: sd * 2.4, rel: 0.12, lp: b.wave === 'sine' ? 0 : 700 }); }
      const A = tr.arp; if (A && s % A.every === 0) { const n = tones[A.pat[(s / A.every) % A.pat.length] % tones.length] + (A.oct || 0); inst[A.inst](bus, t, NOTE(n), sd * A.every, 0.1 * A.vol); }
      const T = tr.stab; if (T && T.pat[s] === 'x') notes.forEach((n) => inst[T.inst](bus, t, NOTE(n), sd, 0.07 * T.vol));
      const L = S.melody[(bar * 16 + s)]; if (L) inst[tr.lead.inst](bus, t, NOTE(L.m), sd * L.len, 0.22 * tr.lead.vol, tr.lead.vib);
      const d = tr.drums || {};
      if (d.kick && d.kick[s] === 'x') kick(bus, t, d.kv || 0.5);
      if (d.snare && d.snare[s] === 'x') snare(bus, t, d.sv || 0.4);
      if (d.hat && d.hat[s] !== '.') noise(bus, t, { type: 'highpass', freq: 7500, vol: (d.hv || 0.4) * (d.hat[s] === 'o' ? 0.12 : 0.2), dur: 0.035 });
      if (d.shaker && d.shaker[s] !== '.') noise(bus, t, { type: 'bandpass', freq: 5200, q: 1.5, vol: (d.shv || 0.4) * 0.16, dur: 0.07 });
    }

    function makeState(key) {
      const tr = TRACKS[key]; if (!tr) return null;
      const bus = ac.createGain(); bus.gain.value = 0; bus.connect(out); const send = ac.createGain(); send.gain.value = 0.9; bus.connect(send); send.connect(reverb);
      let h = 5381; for (let i = 0; i < key.length; i++) h = ((h << 5) + h + key.charCodeAt(i)) | 0;
      return { key, tr, bus, send, melody: genMelody(tr, h), step: 0, next: ac.currentTime + 0.08, sd: 60 / tr.bpm / 4 };
    }
    function pump(S, until) {
      while (S.next < until) { const sw = S.tr.swing && S.step % 4 === 2 ? S.tr.swing * S.sd : 0; stepAt(S, S.step, S.next + sw); S.step++; S.next += S.sd; }
    }
    M.start = function (key, fade) {
      const old = M.cur, S = makeState(key); if (!S) { M.stop(fade); return false; }
      fade = fade == null ? 1.0 : fade; const now = ac.currentTime;
      S.bus.gain.setValueAtTime(0.0001, now); S.bus.gain.linearRampToValueAtTime(S.tr.gain || 1, now + fade);
      if (old) { old.bus.gain.cancelScheduledValues(now); old.bus.gain.setValueAtTime(old.bus.gain.value, now); old.bus.gain.linearRampToValueAtTime(0.0001, now + fade); old.dying = now + fade + 3; M.dying = (M.dying || []).concat(old); }
      M.cur = S; M.key = key;
      if (!M.timer) M.timer = setInterval(M.tick, 30);
      M.tick(); return true;
    };
    M.tick = function () {
      const now = ac.currentTime;
      if (M.cur) pump(M.cur, now + 0.35);
      if (M.dying) M.dying = M.dying.filter((o) => { if (now > o.dying) { try { o.bus.disconnect(); o.send.disconnect(); } catch (e) { /* ignore */ } return false; } return true; });
    };
    M.stop = function (fade) { const S = M.cur; M.cur = null; M.key = null; if (S) { const now = ac.currentTime; S.bus.gain.cancelScheduledValues(now); S.bus.gain.setValueAtTime(S.bus.gain.value, now); S.bus.gain.linearRampToValueAtTime(0.0001, now + (fade == null ? 0.6 : fade)); S.dying = now + 4; M.dying = (M.dying || []).concat(S); } };
    /** test helper: schedule `seconds` of a track synchronously (use with an OfflineAudioContext) */
    M.scheduleOffline = function (key, seconds) { const S = makeState(key); S.bus.gain.value = S.tr.gain || 1; S.next = 0; pump(S, seconds); return S; };
    return M;
  }

  const Audio_ = {
    settings: { master: 0.8, music: 0.6, sfx: 0.8, textSpeed: 2, fullscreen: false, hd2d: true, gfx: '3d', view: 'fp', lang: 'vi' },
    ctx: null, bgmEl: null, currentBgm: null, music: null, musicGain: null, _gestureHooked: false,

    loadSettings() {
      try { const raw = TS.Platform.storage.getItem(KEY); if (raw) Object.assign(this.settings, JSON.parse(raw)); } catch (e) { /* ignore */ }
      // One-time migration: restore the intended first-person view for older installs.
      try { if (!TS.Platform.storage.getItem('ts_first_person_2026_v1')) { this.settings.gfx='3d'; this.settings.view='fp'; this.settings.hd2d=true; TS.Platform.storage.setItem('ts_first_person_2026_v1','1'); this.saveSettings(); } } catch(e) {}
    },
    saveSettings() { try { TS.Platform.storage.setItem(KEY, JSON.stringify(this.settings)); } catch (e) { /* ignore */ } },

    _ac() {
      if (this.ctx || typeof window === 'undefined') return this.ctx;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) { try { this.ctx = new AC(); } catch (e) { this.ctx = null; } }
      if (this.ctx && !this._gestureHooked) {   // browsers keep audio suspended until the first click/key
        this._gestureHooked = true;
        const wake = () => { try { if (this.ctx.state !== 'running') this.ctx.resume(); } catch (e) { /* ignore */ } };
        ['pointerdown', 'keydown', 'touchstart'].forEach((ev) => window.addEventListener(ev, wake, { passive: true }));
        document.addEventListener('visibilitychange', () => { try { document.hidden ? this.ctx.suspend() : this.ctx.resume(); } catch (e) { /* ignore */ } });
      }
      return this.ctx;
    },

    /** Short synthesized blips: confirm, cancel, hit, miss, text, heart, coin, error */
    sfx(key) {
      const art = (TS.Data.art && TS.Data.art.audio) || {};
      if (art[key] && typeof Audio !== 'undefined') {
        try { const a = new Audio(art[key]); a.volume = this.settings.master * this.settings.sfx; a.play().catch(() => {}); return; } catch (e) { /* fall through */ }
      }
      const ac = this._ac(); if (!ac) return;
      const tones = { confirm: [660, 0.06], cancel: [330, 0.07], hit: [880, 0.08], perfect: [1040, 0.09], miss: [160, 0.12], text: [520, 0.015], heart: [740, 0.12], coin: [990, 0.08], error: [200, 0.15], go: [1200, 0.2], shutter: [2200, 0.05] };
      const t = tones[key]; if (!t) return;
      try {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = key === 'miss' || key === 'error' ? 'sawtooth' : 'square';
        o.frequency.value = t[0];
        g.gain.value = 0.08 * this.settings.master * this.settings.sfx;
        o.connect(g); g.connect(ac.destination);
        o.start(); o.stop(ac.currentTime + t[1]);
      } catch (e) { /* ignore */ }
    },

    /** Background music: a file from data/art.json "audio" if mapped, otherwise the built-in synthesized track. */
    bgm(key) {
      if (this.currentBgm === key) return;
      this.currentBgm = key;
      const art = (TS.Data.art && TS.Data.art.audio) || {};
      if (this.bgmEl) { try { this.bgmEl.pause(); } catch (e) { /* ignore */ } this.bgmEl = null; }
      if (art[key] && typeof Audio !== 'undefined') {
        if (this.music) this.music.stop(0.4);
        try { this.bgmEl = new Audio(art[key]); this.bgmEl.loop = true; this.bgmEl.volume = this.settings.master * this.settings.music; this.bgmEl.play().catch(() => {}); } catch (e) { /* ignore */ }
        return;
      }
      this._playProc(key);
    },
    _playProc(key) {
      const ac = this._ac(); if (!ac) return;
      try {
        if (!this.music) {
          this.musicGain = ac.createGain(); this.musicGain.connect(ac.destination);
          this.music = createMusic(ac, this.musicGain);
        }
        this.applyVolumes();
        this.music.start((key || '').replace(/^bgm_/, ''), 1.2);
      } catch (e) { /* audio is optional - never break the game */ }
    },

    // ---------------------------------------------------------------- ambience (wind, waves, rain, crickets, birds)
    /** spec = { map, indoor, slot, weather }. Synthesized layers fade in/out when the place / time / weather changes. */
    setAmbience(spec) {
      const ac = this._ac(); if (!ac) return;
      try {
        if (!this.amb) {
          const out = ac.createGain(); out.connect(ac.destination);
          const buf = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate), d = buf.getChannelData(0); let b0 = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b0 = 0.985 * b0 + 0.015 * w; d[i] = (w * 0.5 + b0 * 6) * 0.5; }   // pinkish noise
          const layer = (type, freq, q) => { const src = ac.createBufferSource(); src.buffer = buf; src.loop = true; const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; if (q) f.Q.value = q; const g = ac.createGain(); g.gain.value = 0; src.connect(f); f.connect(g); g.connect(out); src.start(); return { g, f }; };
          const wind = layer('bandpass', 420, 0.7), waves = layer('lowpass', 650), rain = layer('highpass', 1400), room = layer('lowpass', 220);
          const lfo = (target, rate, depth) => { const o = ac.createOscillator(), og = ac.createGain(); o.frequency.value = rate; og.gain.value = depth; o.connect(og); og.connect(target); o.start(); };
          lfo(wind.f.frequency, 0.09, 160); lfo(waves.g.gain, 0.11, 0.0); // wave swell handled below
          this.amb = { out, wind, waves, rain, room, spec: null, timer: null, buf };
          this.amb.timer = setInterval(() => this._ambTick(), 420);
        }
        this.amb.spec = spec; this.applyVolumes();
        const A_ = this.amb, t = ac.currentTime, vol = this.settings.master * this.settings.sfx;
        const outdoor = !spec.indoor, rainy = spec.weather === 'rain', beach = spec.map === 'beach', roof = spec.map === 'rooftop';
        const set = (l, v) => l.g.gain.setTargetAtTime(v * vol, t, 1.2);
        set(A_.wind, outdoor ? (roof ? 0.2 : beach ? 0.1 : 0.06) * (rainy ? 1.5 : 1) : 0.01);
        set(A_.waves, beach && outdoor ? 0.16 : 0);
        set(A_.rain, rainy ? (outdoor ? 0.1 : 0.035) : 0);
        set(A_.room, spec.indoor ? 0.05 : 0);
        A_.out.gain.setTargetAtTime(0.55, t, 0.3);
      } catch (e) { /* ambience is optional */ }
    },
    _ambTick() {
      const A_ = this.amb, ac = this.ctx; if (!A_ || !A_.spec || !ac || ac.state !== 'running') return;
      const sp = A_.spec, vol = this.settings.master * this.settings.sfx, t = ac.currentTime;
      if (sp.map === 'beach' && !sp.indoor) {   // slow wave swell
        const k = 0.1 + 0.08 * (0.5 + 0.5 * Math.sin(t * 0.7)); A_.waves.g.gain.setTargetAtTime(k * vol, t, 0.5);
      }
      const chirp = (when, f0, f1, dur, v) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(f0, when); o.frequency.exponentialRampToValueAtTime(f1, when + dur); g.gain.setValueAtTime(0.0001, when); g.gain.linearRampToValueAtTime(v * vol, when + dur * 0.2); g.gain.exponentialRampToValueAtTime(0.0001, when + dur); o.connect(g); g.connect(A_.out); o.start(when); o.stop(when + dur + 0.02); };
      if (!sp.indoor && sp.weather !== 'rain') {
        if (sp.slot <= 1 && Math.random() < 0.45) { const n = 2 + ((Math.random() * 3) | 0), f = 2400 + Math.random() * 1600; for (let i = 0; i < n; i++) chirp(t + 0.05 + i * 0.13, f * (1 + Math.random() * 0.15), f * (1.3 + Math.random() * 0.4), 0.09, 0.05); }   // birdsong
        if (sp.slot === 3 && Math.random() < 0.8) { const base = t + 0.02; for (let i = 0; i < 4; i++) { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o.frequency.value = 4300 + Math.random() * 120; g.gain.setValueAtTime(0.0001, base + i * 0.075); g.gain.linearRampToValueAtTime(0.018 * vol, base + i * 0.075 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, base + i * 0.075 + 0.05); o.connect(g); g.connect(A_.out); o.start(base + i * 0.075); o.stop(base + i * 0.075 + 0.06); } }   // crickets
        if (sp.slot === 2 && Math.random() < 0.25) chirp(t, 3000, 3900, 0.1, 0.025);
        if (sp.map === 'shrine' && !sp.indoor && Math.random() < 0.35) {
          const chimeNotes = [2093, 2349, 2637, 3136, 3520];
          const f0 = chimeNotes[(Math.random() * chimeNotes.length) | 0];
          chirp(t + 0.05, f0, f0 * 1.002, 0.45, 0.03);
          if (Math.random() < 0.5) chirp(t + 0.18, f0 * 1.25, f0 * 1.252, 0.35, 0.02);
        }
      }
    },
    thunder() {
      const ac = this.ctx, A_ = this.amb; if (!ac || !A_ || ac.state !== 'running') return;
      const vol = this.settings.master * this.settings.sfx, t = ac.currentTime, src = ac.createBufferSource(); src.buffer = A_.buf; const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(380, t); f.frequency.exponentialRampToValueAtTime(70, t + 2.6);
      const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.9 * vol, t + 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + 3); src.connect(f); f.connect(g); g.connect(ac.destination); src.start(t, Math.random() * 1.5); src.stop(t + 3.2);
    },
    stopMusic() { this.currentBgm = null; if (this.music) this.music.stop(0.6); if (this.bgmEl) { try { this.bgmEl.pause(); } catch (e) { /* ignore */ } this.bgmEl = null; } },
    applyVolumes() {
      if (this.bgmEl) this.bgmEl.volume = this.settings.master * this.settings.music;
      if (this.musicGain) { const v = 1.25 * this.settings.master * this.settings.music; try { this.musicGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); } catch (e) { this.musicGain.gain.value = v; } }
    },
  };

  Audio_.TRACKS = TRACKS; Audio_.createMusic = createMusic;
  TS.Audio = Audio_;
  TS.AudioManager = Audio_;
})(typeof window !== 'undefined' ? window : globalThis);
