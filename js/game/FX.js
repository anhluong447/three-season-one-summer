/* ============================================================================
 * FX.js  —  full-screen particle effects (TS.FX.fireworks()). Triggered from
 * dialogue effects:  "fx fireworks".  Purely visual; never blocks input.
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;
  let cv = null, ctx = null, parts = [], rockets = [], running = false, last = 0, until = 0, nextShot = 0;
  const COLORS = ['#ff5b7f', '#ffd23f', '#5bd6ff', '#9b7bff', '#7dff9b', '#ff9b4a', '#ffffff'];

  function ensure() {
    if (cv || typeof document === 'undefined') return !!cv;
    cv = document.createElement('canvas'); cv.className = 'fx-canvas';
    (TS.UI && TS.UI.root ? TS.UI.root : document.body).appendChild(cv);
    ctx = cv.getContext('2d'); return true;
  }
  function size() { cv.width = cv.clientWidth || 960; cv.height = cv.clientHeight || 540; }
  function burst(x, y) {
    const col = COLORS[(Math.random() * COLORS.length) | 0], col2 = COLORS[(Math.random() * COLORS.length) | 0], n = 60 + (Math.random() * 40 | 0), ring = Math.random() < 0.35;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * 2 * i / n, sp = ring ? 150 : 60 + Math.random() * 150;
      parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1.3 + Math.random() * 0.6, age: 0, col: i % 3 ? col : col2 });
    }
    if (TS.Audio) TS.Audio.sfx('hit');
  }
  function frame(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (cv.width !== cv.clientWidth && cv.clientWidth) size();
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (now < until && now > nextShot) { rockets.push({ x: cv.width * (0.15 + Math.random() * 0.7), y: cv.height, ty: cv.height * (0.12 + Math.random() * 0.35), vy: -(cv.height * 0.9) }); nextShot = now + 350 + Math.random() * 600; }
    rockets = rockets.filter((r) => { r.y += r.vy * dt; ctx.fillStyle = '#fff'; ctx.fillRect(r.x - 1, r.y, 2, 8); if (r.y <= r.ty) { burst(r.x, r.y); return false; } return true; });
    ctx.globalCompositeOperation = 'lighter';
    parts = parts.filter((p) => {
      p.age += dt; if (p.age >= p.life) return false;
      p.vy += 90 * dt; p.vx *= 0.985; p.x += p.vx * dt; p.y += p.vy * dt;
      ctx.globalAlpha = 1 - p.age / p.life; ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(p.x, p.y, 2.2, 0, 7); ctx.fill(); return true;
    });
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    if (now > until && !parts.length && !rockets.length) { running = false; ctx.clearRect(0, 0, cv.width, cv.height); return; }
    requestAnimationFrame(frame);
  }
  const FX = {
    fireworks(seconds) {
      if (!ensure()) return; size();
      const now = performance.now(); until = now + (seconds || 7) * 1000; nextShot = now;
      if (!running) { running = true; last = now; requestAnimationFrame(frame); }
    },
    stop() { running = false; parts = []; rockets = []; if (ctx) ctx.clearRect(0, 0, cv.width, cv.height); },
    active() { return running; },
  };
  TS.FX = FX;
})(typeof window !== 'undefined' ? window : globalThis);
