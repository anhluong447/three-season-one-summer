/* ============================================================================
 * Models.js  —  real 3D props for the Three.js renderer (trees, lamps, benches,
 * tables, counters, bookshelves, cabinets, pianos, fences, hedges, fountains).
 * Everything is built from primitives and merged into two meshes per map
 * (lit + glowing) with vertex colours, so a whole town is two draw calls.
 * Units: 1 = one map tile. Local origin = tile centre on the floor.
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;
  const hash = (a, b, c) => { let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };

  function Batch(T) {
    this.T = T; this.lit = { p: [], n: [], c: [] }; this.glow = { p: [], n: [], c: [] };
    this.base = new T.Matrix4(); this.tmp = new T.Matrix4(); this.q = new T.Quaternion(); this.e = new T.Euler(); this.v = new T.Vector3(); this.s = new T.Vector3(); this.col = new T.Color();
    this.geo = {};
  }
  Batch.prototype.place = function (x, z, ry, sx, sy) {
    const T = this.T; this.q.setFromEuler(this.e.set(0, ry || 0, 0)); this.base.compose(this.v.set(x, 0, z), this.q, this.s.set(sx || 1, sy || 1, sx || 1));
  };
  /** add a geometry part: g = geometry, hex colour, local pos (x,y,z), local euler, local scale */
  Batch.prototype.part = function (g, hex, px, py, pz, rx, ry, rz, sx, sy, sz, glow) {
    const T = this.T;
    this.q.setFromEuler(this.e.set(rx || 0, ry || 0, rz || 0));
    this.tmp.compose(this.v.set(px, py, pz), this.q, this.s.set(sx || 1, sy || 1, sz || 1));
    this.tmp.premultiply(this.base);
    const ng = g.index ? g.toNonIndexed() : g.clone(); ng.applyMatrix4(this.tmp);
    const pos = ng.attributes.position.array, nor = ng.attributes.normal.array, tgt = glow ? this.glow : this.lit;
    this.col.set(hex).convertSRGBToLinear();
    for (let i = 0; i < pos.length; i += 3) { tgt.p.push(pos[i], pos[i + 1], pos[i + 2]); tgt.n.push(nor[i], nor[i + 1], nor[i + 2]); tgt.c.push(this.col.r, this.col.g, this.col.b); }
    ng.dispose();
  };
  const G = {};
  Batch.prototype.box = function (w, h, d, hex, x, y, z, ry, glow) {   // y = bottom of the box
    const T = this.T, k = 'b'; const g = G[k] || (G[k] = new T.BoxGeometry(1, 1, 1));
    this.part(g, hex, x, y + h / 2, z, 0, ry || 0, 0, w, h, d, glow);
  };
  Batch.prototype.cyl = function (rt, rb, h, hex, x, y, z, seg, glow) {
    const T = this.T, k = 'c' + seg + '|' + rt / (rb || 1); const g = G[k] || (G[k] = new T.CylinderGeometry(rt / (rb || 1), 1, 1, seg || 8));
    this.part(g, hex, x, y + h / 2, z, 0, 0, 0, rb, h, rb, glow);
  };
  Batch.prototype.cylR = function (rt, rb, h, hex, x, y, z, rx, ry, rz, seg) {   // rotated cylinder (centre at x,y,z)
    const T = this.T, k = 'c' + seg + '|' + rt / (rb || 1); const g = G[k] || (G[k] = new T.CylinderGeometry(rt / (rb || 1), 1, 1, seg || 8));
    this.part(g, hex, x, y, z, rx, ry, rz, rb, h, rb);
  };
  Batch.prototype.sph = function (r, hex, x, y, z, detail, sy, glow) {
    const T = this.T, dt = detail === undefined ? 1 : detail, k = 's' + dt; const g = G[k] || (G[k] = new T.IcosahedronGeometry(1, dt));
    this.part(g, hex, x, y, z, 0, hash(x * 7, y * 3, z * 5) * 6, 0, r, r * (sy || 1), r, glow);
  };
  Batch.prototype.finish = function () {
    const T = this.T, out = new T.Group();
    [[this.lit, false], [this.glow, true]].forEach(([d, glow]) => {
      if (!d.p.length) return;
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(d.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(d.n, 3)); g.setAttribute('color', new T.Float32BufferAttribute(d.c, 3));
      const mat = glow ? new T.MeshBasicMaterial({ vertexColors: true }) : new T.MeshLambertMaterial({ vertexColors: true });
      const m = new T.Mesh(g, mat); m.castShadow = !glow; m.receiveShadow = !glow; m.frustumCulled = false; out.add(m);
      if (glow) out.userData.glowMat = mat;
    });
    return out;
  };

  // ------------------------------------------------------------------ palette
  const WOOD = ['#9b6a3a', '#a9764a', '#8c5f34'], WOOD_L = '#c99a62', WOOD_D = '#6d4626', IRON = '#2c2833', STONE = '#bcb3a4', STONE_D = '#8f8777';
  const LEAF = ['#3f8f4a', '#4aa055', '#37803f', '#5bb25e', '#2f7440'];
  const BOOK = ['#c0392b', '#2e86c1', '#27ae60', '#f1c40f', '#8e44ad', '#e67e22', '#16a085', '#d35486', '#34495e', '#ecf0f1'];

  // ------------------------------------------------------------------ models (b = Batch, k = height scale)
  const M = {
    tree(b, x, y, k, v, lod, big) {
      const D = lod ? 0 : 1, h = hash(x, y, 3), s = (0.9 + h * 0.35) * (big || 1), apple = !lod && v % 2 === 0, lc = LEAF[(v + (h * 3 | 0)) % LEAF.length];
      b.place(x + 0.5, y + 0.5, h * 6.28, s, s * k);
      b.cyl(0.11, 0.2, 1.0, '#6b4528', 0, 0, 0, 7);
      b.cyl(0.06, 0.11, 0.5, '#6b4528', 0.06, 0.8, 0.02, 6);
      b.sph(0.78, lc, 0, 1.75, 0, D, 0.82);
      b.sph(0.55, LEAF[(v + 1) % LEAF.length], 0.42, 1.55, 0.2, D, 0.85);
      b.sph(0.52, LEAF[(v + 2) % LEAF.length], -0.4, 1.6, -0.18, D, 0.85);
      b.sph(0.5, LEAF[(v + 3) % LEAF.length], 0.05, 2.25, 0.05, D, 0.8);
      b.sph(0.4, lc, -0.1, 1.5, 0.45, D, 0.8);
      if (apple) for (let i = 0; i < 6; i++) { const a = i * 1.1 + h * 5, r = 0.62 + (i % 2) * 0.08; b.sph(0.07, '#d9372b', Math.cos(a) * r, 1.45 + (i % 3) * 0.25, Math.sin(a) * r, 0); }
    },
    lamp(b, x, y, k) {
      b.place(x + 0.5, y + 0.5, 0, 1, k);
      b.cyl(0.16, 0.22, 0.18, IRON, 0, 0, 0, 8); b.cyl(0.07, 0.11, 2.2, IRON, 0, 0.18, 0, 8); b.cyl(0.13, 0.09, 0.14, IRON, 0, 1.2, 0, 8);
      b.box(0.9, 0.05, 0.05, IRON, 0, 2.3, 0); b.box(0.05, 0.12, 0.05, IRON, -0.45, 2.3, 0); b.box(0.05, 0.12, 0.05, IRON, 0.45, 2.3, 0);
      [[-0.45, 2.42], [0, 2.4], [0.45, 2.42]].forEach(([lx, ly]) => {
        b.cyl(0.14, 0.04, 0.06, IRON, lx, ly, 0, 6);
        b.box(0.17, 0.26, 0.17, '#ffe39a', lx, ly + 0.06, 0, 0, true);
        b.cyl(0.02, 0.16, 0.1, IRON, lx, ly + 0.32, 0, 6); b.sph(0.03, IRON, lx, ly + 0.44, 0, 0);
      });
    },
    bench(b, x, y, ry) {
      b.place(x + 0.5, y + 0.5, ry, 1, 1);
      const w = WOOD[((x + y) % 3 + 3) % 3];
      for (let i = 0; i < 4; i++) b.box(0.92, 0.04, 0.09, w, 0, 0.42, -0.14 + i * 0.1);
      for (let i = 0; i < 3; i++) b.box(0.92, 0.1, 0.035, w, 0, 0.58 + i * 0.13, -0.25);
      [-0.4, 0.4].forEach((lx) => { b.box(0.05, 0.42, 0.55, IRON, lx, 0, 0); b.box(0.05, 0.5, 0.05, IRON, lx, 0.42, -0.26); b.box(0.06, 0.04, 0.4, IRON, lx, 0.62, -0.02); });
    },
    table(b, x, y) {
      const h = hash(x, y, 9);
      b.place(x + 0.5, y + 0.5, 0, 1, 1);
      b.box(0.92, 0.06, 0.92, h > 0.5 ? WOOD_L : WOOD[1], 0, 0.7, 0);
      [[-0.38, -0.38], [0.38, -0.38], [-0.38, 0.38], [0.38, 0.38]].forEach(([lx, lz]) => b.box(0.07, 0.7, 0.07, WOOD_D, lx, 0, lz));
      b.box(0.84, 0.03, 0.84, WOOD_D, 0, 0.62, 0);
      if (h < 0.34) { b.cyl(0.07, 0.06, 0.08, '#f4efe6', -0.15, 0.76, 0.1, 10); b.cyl(0.05, 0.05, 0.015, '#8a5a30', -0.15, 0.835, 0.1, 10); }
      else if (h < 0.67) { b.box(0.24, 0.04, 0.32, BOOK[(h * 30 | 0) % 10], 0.1, 0.76, -0.1, h * 2); b.box(0.2, 0.03, 0.28, '#f1ead8', 0.1, 0.8, -0.1, h * 2); }
      else { b.cyl(0.08, 0.1, 0.03, '#f4efe6', 0, 0.76, 0, 12); b.cyl(0.05, 0.06, 0.12, '#e8c4d8', 0.2, 0.76, -0.18, 8); b.sph(0.05, '#e65f48', 0.2, 0.9, -0.18, 0); }
    },
    counter(b, x, y, ry) {
      b.place(x + 0.5, y + 0.5, ry, 1, 1);
      b.box(1.0, 0.95, 0.74, WOOD[0], 0, 0, 0.06); b.box(1.0, 0.07, 0.86, WOOD_L, 0, 0.95, 0.04);
      b.box(0.9, 0.7, 0.03, WOOD_D, 0, 0.12, 0.44); b.box(0.2, 0.03, 0.02, '#d8c27a', 0, 0.62, 0.46);
      const h = hash(x, y, 5);
      if (h < 0.4) { b.box(0.3, 0.2, 0.22, '#d8d2c8', 0.18, 1.02, 0); b.box(0.24, 0.12, 0.02, '#2b3b4a', 0.18, 1.1, 0.12); }
      else if (h < 0.7) { b.cyl(0.07, 0.07, 0.1, '#e8d8c0', -0.2, 1.02, 0.05, 10); b.cyl(0.05, 0.05, 0.02, '#7a4a2a', -0.2, 1.12, 0.05, 10); }
      else { b.box(0.22, 0.05, 0.16, BOOK[(h * 40 | 0) % 10], 0.1, 1.02, 0, h); b.box(0.2, 0.04, 0.14, BOOK[(h * 70 | 0) % 10], 0.1, 1.07, 0, h + 0.3); }
    },
    shelf(b, x, y, ry, k) {
      b.place(x + 0.5, y + 0.5, ry, 1, 1);
      const H = 2.2 * k, Z = -0.22;
      b.box(0.04, H, 0.5, WOOD_D, -0.48, 0, Z); b.box(0.04, H, 0.5, WOOD_D, 0.48, 0, Z); b.box(0.96, H, 0.03, '#4a3020', 0, 0, Z - 0.23);
      for (let s = 0; s <= 5; s++) b.box(0.96, 0.04, 0.5, WOOD[1], 0, s * (H - 0.04) / 5, Z);
      for (let s = 0; s < 5; s++) {
        const y0 = s * (H - 0.04) / 5 + 0.04, sh = (H - 0.04) / 5 - 0.06; let xx = -0.44; let i = 0;
        while (xx < 0.4) { const w = 0.05 + hash(x * 13 + s, y * 7 + i, 4) * 0.06, hh = sh * (0.6 + hash(x + i, y + s, 8) * 0.38); i++; b.box(w, hh, 0.3, BOOK[(hash(x + s * 3, y + i, 6) * 10) | 0], xx + w / 2, y0, Z + 0.06); xx += w + 0.004; if (hash(i, s, x + y) > 0.93) xx += 0.12; }
      }
    },
    cabinet(b, x, y, ry, k) {
      b.place(x + 0.5, y + 0.5, ry, 1, 1);
      const H = 1.7 * k;
      b.box(0.92, H, 0.5, WOOD[2], 0, 0, -0.2); b.box(0.98, 0.06, 0.56, WOOD_L, 0, H, -0.2);
      b.box(0.42, H - 0.2, 0.025, WOOD[0], -0.22, 0.1, 0.06); b.box(0.42, H - 0.2, 0.025, WOOD[0], 0.22, 0.1, 0.06);
      b.sph(0.03, '#d8c27a', -0.04, H * 0.5, 0.09, 0); b.sph(0.03, '#d8c27a', 0.04, H * 0.5, 0.09, 0);
      b.box(0.3, 0.3, 0.02, '#8fb7c9', -0.22, H * 0.55, 0.075); b.box(0.3, 0.3, 0.02, '#8fb7c9', 0.22, H * 0.55, 0.075);
    },
    piano(b, x, y, ry) {
      b.place(x + 0.5, y + 0.5, ry, 1, 1);
      b.box(1.0, 1.3, 0.5, '#1d1a24', 0, 0, -0.22); b.box(1.04, 0.05, 0.55, '#2a2632', 0, 1.3, -0.22);
      b.box(1.0, 0.06, 0.28, '#2a2632', 0, 0.72, 0.15);
      b.box(0.9, 0.04, 0.2, '#f6f2ea', 0, 0.78, 0.17); for (let i = 0; i < 12; i++) b.box(0.03, 0.03, 0.12, '#15121a', -0.41 + i * 0.075 + (i % 7 === 2 || i % 7 === 6 ? 0.1 : 0), 0.81, 0.13);
      b.box(0.05, 0.72, 0.05, '#1d1a24', -0.45, 0, 0.2); b.box(0.05, 0.72, 0.05, '#1d1a24', 0.45, 0, 0.2);
      b.box(0.6, 0.35, 0.02, '#f1ead8', 0, 0.98, 0.03, 0); b.cyl(0.03, 0.03, 0.12, '#d8c27a', -0.38, 1.35, -0.22, 6);
      b.box(0.5, 0.4, 0.4, '#3a2e42', 0, 0.22, 0.65);   // stool
    },
    fence(b, x, y, ry) {
      b.place(x + 0.5, y + 0.5, ry, 1, 1);
      b.box(0.08, 0.95, 0.08, '#ece6da', -0.46, 0, 0); b.box(0.08, 0.95, 0.08, '#ece6da', 0.46, 0, 0);
      b.box(1.0, 0.07, 0.05, '#ece6da', 0, 0.32, 0); b.box(1.0, 0.07, 0.05, '#ece6da', 0, 0.68, 0);
      for (let i = 0; i < 5; i++) b.box(0.05, 0.62, 0.03, '#f6f1e6', -0.3 + i * 0.15, 0.2, 0.02);
      b.sph(0.06, '#ece6da', -0.46, 0.98, 0, 0); b.sph(0.06, '#ece6da', 0.46, 0.98, 0, 0);
    },
    hedge(b, x, y, k) {
      b.place(x + 0.5, y + 0.5, 0, 1, k);
      const h = hash(x, y, 2);
      b.box(1.0, 0.8, 0.8, '#2f7a3c', 0, 0, 0);
      for (let i = 0; i < 4; i++) b.sph(0.36 + h * 0.06, LEAF[(i + (x | 0)) % 5], -0.36 + i * 0.24, 0.85, (hash(x, y, i + 4) - 0.5) * 0.25, 1, 0.85);
      if (h > 0.6) for (let i = 0; i < 5; i++) b.sph(0.04, '#f4a6c4', -0.4 + i * 0.2, 0.95 + (i % 2) * 0.1, 0.32, 0);
    },
    fountain(b, cx, cz, r) {
      b.place(cx, cz, 0, 1, 1);
      const T = b.T, rg = G.ring || (G.ring = new T.TorusGeometry(1, 0.12, 8, 28));
      b.part(rg, STONE, 0, 0.28, 0, Math.PI / 2, 0, 0, r, r, r * 1.1);
      b.part(rg, STONE_D, 0, 0.14, 0, Math.PI / 2, 0, 0, r, r, r * 0.9);
      b.cyl(0.17, 0.22, 0.7, STONE, 0, 0, 0, 12); b.cyl(0.34, 0.2, 0.1, STONE, 0, 0.62, 0, 12); b.cyl(0.35, 0.34, 0.07, '#8fd0ee', 0, 0.7, 0, 12);
      b.cyl(0.07, 0.09, 0.5, STONE, 0, 0.7, 0, 8); b.sph(0.12, '#c8ecfb', 0, 1.3, 0, 1);
    },
  };


  // ------------------------------------------------------------------ decor models placed by hotspot "model": "<name>"
  const DECOR = {
    bed(b, x, y, w) {
      b.place(x + w / 2, y + 0.5, 0, 1, 1);
      b.box(w * 0.98, 0.14, 0.92, WOOD_D, 0, 0.1, 0.02); b.box(0.1, 0.95, 0.94, WOOD[1], -w / 2 + 0.07, 0, 0.02);
      b.box(w * 0.9, 0.22, 0.82, '#f2efe8', 0.02, 0.24, 0.02);
      b.box(w * 0.62, 0.1, 0.86, '#4b78b8', 0.28, 0.4, 0.02); b.box(w * 0.62, 0.02, 0.88, '#7ea3d6', 0.28, 0.5, 0.02);
      b.box(0.32, 0.1, 0.5, '#fffdf8', -w / 2 + 0.34, 0.46, -0.2); b.box(0.32, 0.1, 0.5, '#fffdf8', -w / 2 + 0.34, 0.46, 0.24);
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => b.box(0.07, 0.12, 0.07, WOOD_D, sx * (w * 0.49 - 0.05), 0, sz * 0.42));
    },
    desk(b, x, y, w) {
      b.place(x + w / 2, y + 0.5, 0, 1, 1);
      b.box(w * 0.98, 0.06, 0.78, WOOD[1], 0, 0.72, -0.08); b.box(0.06, 0.72, 0.7, WOOD_D, -w / 2 + 0.06, 0, -0.08); b.box(0.06, 0.72, 0.7, WOOD_D, w / 2 - 0.06, 0, -0.08);
      b.box(w * 0.9, 0.5, 0.03, '#5a3a22', 0, 0.2, -0.44);
      b.box(0.36, 0.02, 0.26, '#cfd2da', -0.15, 0.78, -0.05); b.part(G.b || (G.b = new b.T.BoxGeometry(1, 1, 1)), '#2b3b4a', -0.15, 0.9, -0.2, -0.2, 0, 0, 0.36, 0.22, 0.02);
      b.cyl(0.05, 0.07, 0.03, IRON, 0.5, 0.78, -0.25, 8); b.cyl(0.015, 0.015, 0.32, IRON, 0.5, 0.8, -0.25, 6); b.box(0.16, 0.05, 0.1, '#e8c860', 0.5, 1.1, -0.2);
      b.box(0.36, 0.26, 0.3, '#c9a26a', w / 2 - 0.35, 0.78, 0.0, 0.2); b.box(0.3, 0.22, 0.28, '#b98f5a', w / 2 - 0.35, 1.04, 0.0, -0.3);
      b.box(0.34, 0.2, 0.3, '#c9a26a', w / 2 - 0.3, 0, 0.45, 0.4);
      b.box(0.5, 0.06, 0.46, '#4b78b8', -0.2, 0.44, 0.52); b.box(0.5, 0.5, 0.05, '#4b78b8', -0.2, 0.5, 0.74); [[-0.4, 0.34], [0, 0.34], [-0.4, 0.7], [0, 0.7]].forEach(([lx, lz]) => b.box(0.04, 0.44, 0.04, IRON, lx, 0, lz + 0.0));
      b.box(0.34, 0.24, 0.01, '#f4efe6', -w / 2 + 0.7, 1.35, -0.49); b.box(0.32, 0.1, 0.012, '#e65f48', -w / 2 + 0.7, 1.41, -0.488);
    },
    board(b, x, y) {
      b.place(x + 0.5, y + 0.5, 0, 1, 1);
      b.box(0.08, 1.7, 0.08, WOOD_D, -0.42, 0, 0); b.box(0.08, 1.7, 0.08, WOOD_D, 0.42, 0, 0);
      b.box(0.96, 0.7, 0.05, '#b98a58', 0, 0.85, 0); b.box(1.04, 0.08, 0.24, '#6d4626', 0, 1.6, 0.02);
      [[-0.25, 1.3, '#f4efe6'], [0.12, 1.28, '#ffe39a'], [0.3, 1.05, '#f4b6c4'], [-0.2, 1.0, '#bfe2f5'], [0.0, 0.95, '#f4efe6']].forEach(([px, py, c], i) => b.box(0.22, 0.26, 0.012, c, px, py - 0.1, 0.03 + i * 0.001, 0.12 * (i - 2)));
    },
    telescope(b, x, y) {
      b.place(x + 0.5, y + 0.5, 0, 1, 1);
      [[0, -0.25, 0.4], [0.22, 0.14, -0.4], [-0.22, 0.14, 0.4]].forEach(([lx, lz, a], i) => { b.cylR(0.015, 0.02, 1.1, IRON, lx * 0.6, 0.5, lz * 0.6, lz * 0.9, 0, -lx * 0.9, 6); });
      b.cyl(0.05, 0.06, 0.1, IRON, 0, 1.0, 0, 8);
      b.cylR(0.07, 0.1, 0.9, '#c9ced8', 0.0, 1.22, -0.2, 1.1, 0, 0, 12); b.cylR(0.1, 0.1, 0.06, '#8fb7c9', 0.0, 1.62, -0.58, 1.1, 0, 0, 12); b.cylR(0.045, 0.045, 0.2, IRON, 0.04, 1.2, 0.2, 1.1, 0, 0, 6);
    },
    stall(b, x, y, w, h) {
      b.place(x + w / 2, y + h / 2, 0, 1, 1);
      b.box(w * 0.98, 0.95, 0.7, WOOD[0], 0, 0, 0.05); b.box(w * 1.0, 0.06, 0.8, WOOD_L, 0, 0.95, 0.05);
      [-1, 1].forEach((s) => b.box(0.07, 2.3, 0.07, WOOD_D, s * (w / 2 - 0.05), 0, -0.3));
      const n = Math.max(4, Math.round(w * 3)), sw = w / n;
      for (let i = 0; i < n; i++) b.part(G.b || (G.b = new b.T.BoxGeometry(1, 1, 1)), i % 2 ? '#fff4ea' : '#d8453a', -w / 2 + sw * (i + 0.5), 2.22, 0.0, 0.22, 0, 0, sw, 0.05, 1.15);
      for (let i = 0; i < Math.round(w * 2); i++) { const px = -w / 2 + 0.25 + i * 0.5; b.box(0.26, 0.12, 0.26, '#c9a26a', px, 1.01, 0.05); b.sph(0.07, ['#e8892a', '#e65f48', '#f1c40f', '#5bb25e'][i % 4], px - 0.05, 1.18, 0.02, 0); b.sph(0.07, ['#e65f48', '#f1c40f', '#5bb25e', '#e8892a'][i % 4], px + 0.06, 1.18, 0.08, 0); }
    },
  };

  // ======================================================================== second pass: scenery, decor, flora
  Batch.prototype.sector = function (i, n, rt, rb, h, hex, x, y, z) {   // one wedge of a cone/cylinder (umbrella canopies)
    const T = this.T, k = 'sec' + n + '|' + i + '|' + rt / (rb || 1); const g = G[k] || (G[k] = new T.CylinderGeometry(rt / (rb || 1), 1, 1, 2, 1, true, i * 2 * Math.PI / n, 2 * Math.PI / n));
    this.part(g, hex, x, y + h / 2, z, 0, 0, 0, rb, h, rb);
    const g2 = G[k + 'b'] || (G[k + 'b'] = (() => { const q = g.clone(); const idx = q.index; if (idx) { for (let a = 0; a < idx.count; a += 3) { const t = idx.getX(a + 1); idx.setX(a + 1, idx.getX(a + 2)); idx.setX(a + 2, t); } } return q; })());
    this.part(g2, hex, x, y + h / 2, z, 0, 0, 0, rb, h, rb);   // back face so the canopy is solid from below
  };
  Batch.prototype.tri = function (a, bb, c, hex, glow) {   // double-sided triangle in local space
    const T = this.T, p = [a, bb, c].map((q) => new T.Vector3(q[0], q[1], q[2]).applyMatrix4(this.base));
    const n = new T.Vector3().subVectors(p[1], p[0]).cross(new T.Vector3().subVectors(p[2], p[0])).normalize();
    const tgt = glow ? this.glow : this.lit; this.col.set(hex).convertSRGBToLinear();
    [[0, 1, 2, 1], [0, 2, 1, -1]].forEach(([i, j, k2, s]) => [i, j, k2].forEach((vi) => { tgt.p.push(p[vi].x, p[vi].y, p[vi].z); tgt.n.push(n.x * s, n.y * s, n.z * s); tgt.c.push(this.col.r, this.col.g, this.col.b); }));
  };
  const GREENS = ['#3f8f4a', '#4aa055', '#5bb25e', '#6cc16a', '#37803f'];
  const FLOWER = ['#f4a6c4', '#f7e06a', '#ffffff', '#b99cf0', '#f08a6a', '#7ec8f2'];
  const RED = '#d8453a', CREAM = '#fff4ea', CLAY = '#c06a45';

  const FLORA = {
    tuft(b, x, z, h) {
      const n = 3 + ((h * 7) | 0) % 3;
      for (let i = 0; i < n; i++) { const a = i * 2.4 + h * 9, r = 0.05 + (i % 2) * 0.04, ht = 0.16 + hash(i, x * 9, z * 9) * 0.14; b.cylR(0, 0.025, ht, GREENS[(i + (h * 5 | 0)) % 5], x + Math.cos(a) * r, ht / 2, z + Math.sin(a) * r, Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35, 3); }
    },
    flower(b, x, z, h, col) {
      const c = col || FLOWER[(h * 6 | 0) % 6], ht = 0.2 + h * 0.14;
      b.cyl(0.012, 0.015, ht, '#4aa055', x, 0, z, 4); b.sph(0.045, c, x, ht + 0.02, z, 0); b.sph(0.02, '#f7d04a', x, ht + 0.06, z, 0);
    },
    clump(b, x, z, h, n) { for (let i = 0; i < n; i++) { const a = i * 2.1 + h * 7, r = 0.04 + hash(i, h * 99, 3) * 0.22; FLORA.flower(b, x + Math.cos(a) * r, z + Math.sin(a) * r, hash(i, h * 50, 7), (h < 0.5 ? FLOWER[(i + (h * 9 | 0)) % 6] : FLOWER[(h * 6 | 0) % 6])); } },
    pebble(b, x, z, h) { b.sph(0.05 + h * 0.04, h > 0.5 ? '#a9a39a' : '#c9c1b2', x, 0.02, z, 0, 0.55); },
    shell(b, x, z, h) { b.sph(0.045, h > 0.5 ? '#f4c9d0' : '#fff0dc', x, 0.025, z, 0, 0.5); b.sph(0.02, '#e8a3b4', x + 0.04, 0.02, z, 0, 0.5); },
    star(b, x, z, h) { for (let i = 0; i < 5; i++) b.cylR(0, 0.035, 0.11, '#f08a4a', x + Math.cos(i * 1.2566) * 0.05, 0.02, z + Math.sin(i * 1.2566) * 0.05, Math.PI / 2, 0, -i * 1.2566 + Math.PI / 2, 4); },
    mush(b, x, z, h) { b.cyl(0.015, 0.02, 0.08, '#f1e9d8', x, 0, z, 5); b.sph(0.05, h > 0.5 ? '#d8453a' : '#c9945a', x, 0.1, z, 0, 0.55); },
  };

  // ---- 3D decor.  d = {m,x,y,r(deg),s,...}; opt.fp tells models whether a ceiling exists (hanging lights)
  const SOLID_DEFAULT = { planter: 1, barrel: 1, crates: 1, bin: 0, mailbox: 0, signpost: 0, birdbath: 1, umbrella: 1, boat: 1, lifeguard: 1, clocktower: 1, palm: 1, statue: 1, topiary: 1, cart: 1, sofa: 1, armchair: 1, wardrobe: 1, arcade: 1, claw: 1, vending: 1, rack: 0, mannequin: 1, plant: 0, floorlamp: 0, ladder: 0, torii: 0, shrine_lantern: 1, saisenbako: 1, sakura_tree: 1, bridge: 0, willow: 1, espresso_machine: 1, pastry_case: 1, neon_sign: 0, outdoor_cafe: 1, chozubachi: 1, tatami_table: 1 };
  const ICON = { planter: '🌷', barrel: '🛢️', crates: '📦', birdbath: '⛲', umbrella: '⛱️', boat: '🛶', lifeguard: '🏠', clocktower: '🕰️', palm: '🌴', statue: '🗿', topiary: '🌳', cart: '🛒', sofa: '🛋️', armchair: '💺', wardrobe: '🚪', arcade: '🕹️', claw: '🧸', vending: '🥤', mannequin: '👗', torii: '⛩️', shrine_lantern: '🏮', saisenbako: '🪙', sakura_tree: '🌸', bridge: '🌉', willow: '🌿', espresso_machine: '☕', pastry_case: '🍰', neon_sign: '✨', outdoor_cafe: '☕', chozubachi: '🚰', tatami_table: '🍵' };
  const D2 = {
    planter(b, x, z, h) {
      b.box(0.9, 0.38, 0.46, '#a9764a', 0, 0, 0); b.box(0.84, 0.04, 0.4, '#4b3322', 0, 0.38, 0); b.box(0.96, 0.05, 0.52, '#c99a62', 0, 0.36, 0);
      for (let i = 0; i < 9; i++) { const px = -0.36 + i * 0.09, c = FLOWER[(i + (h * 6 | 0)) % 6]; b.cyl(0.012, 0.015, 0.22 + (i % 3) * 0.05, '#4aa055', px, 0.4, (i % 2 ? 0.08 : -0.08), 4); b.sph(0.065, c, px, 0.68 + (i % 3) * 0.05, (i % 2 ? 0.08 : -0.08), 0); }
    },
    barrel(b, x, z, h) { b.cyl(0.27, 0.31, 0.78, '#9b6a3a', 0, 0, 0, 10); b.cyl(0.285, 0.285, 0.04, '#3a3340', 0, 0.16, 0, 10); b.cyl(0.285, 0.285, 0.04, '#3a3340', 0, 0.58, 0, 10); b.cyl(0.25, 0.25, 0.02, '#c99a62', 0, 0.78, 0, 10); },
    crates(b, x, z, h) { b.box(0.62, 0.45, 0.62, '#b98a58', -0.12, 0, 0.05, 0.1); b.box(0.56, 0.42, 0.56, '#a9764a', 0.28, 0, -0.18, -0.2); b.box(0.5, 0.4, 0.5, '#c99a62', 0.0, 0.45, 0.0, 0.5); [[-0.12, 0.05], [0.28, -0.18]].forEach(([cx, cz]) => b.box(0.64, 0.04, 0.05, '#6d4626', cx, 0.2, cz + 0.3, 0)); },
    bin(b) { b.cyl(0.2, 0.17, 0.62, '#4a6a58', 0, 0, 0, 10); b.cyl(0.23, 0.23, 0.05, '#355043', 0, 0.62, 0, 10); },
    mailbox(b) { b.box(0.07, 0.9, 0.07, '#6d4626', 0, 0, 0); b.box(0.3, 0.2, 0.2, '#d8453a', 0, 0.9, 0); b.cyl(0.1, 0.1, 0.3, '#d8453a', 0, 1.0, 0, 8); b.box(0.02, 0.12, 0.05, '#f7e06a', 0.15, 1.05, 0.08); },
    signpost(b) { b.box(0.08, 1.7, 0.08, '#6d4626', 0, 0, 0); b.box(0.7, 0.18, 0.04, '#c99a62', 0.18, 1.35, 0.06, 0.05); b.box(0.6, 0.18, 0.04, '#b98a58', -0.14, 1.12, -0.06, 3.3); b.tri([0.53, 1.35, 0.08], [0.53, 1.53, 0.08], [0.66, 1.44, 0.08], '#c99a62'); },
    birdbath(b) { b.cyl(0.14, 0.2, 0.18, STONE, 0, 0, 0, 10); b.cyl(0.08, 0.1, 0.55, STONE, 0, 0.18, 0, 8); b.cyl(0.4, 0.2, 0.14, STONE, 0, 0.7, 0, 14); b.cyl(0.33, 0.33, 0.02, '#8fd0ee', 0, 0.82, 0, 14); b.sph(0.05, '#6b7c92', 0.1, 0.9, 0.05, 0, 0.8); },
    umbrella(b, x, z, h) {
      const cols = h > 0.5 ? [RED, CREAM] : ['#2e86c1', CREAM];
      b.cyl(0.025, 0.03, 2.3, '#e8e2d4', 0, 0, 0, 6);
      for (let i = 0; i < 8; i++) b.sector(i, 8, 0.02, 1.1, 0.42, cols[i % 2], 0, 1.95, 0);
      b.sph(0.05, '#e8e2d4', 0, 2.4, 0, 0);
      b.box(0.55, 0.05, 1.1, cols[0], 0.9, 0.2, 0.0, 0.2); b.box(0.5, 0.05, 0.4, '#8c5f34', 0.9, 0.1, 0.55, 0.2);
      b.part(G.b || (G.b = new b.T.BoxGeometry(1, 1, 1)), '#f6f2ea', 0.84, 0.45, -0.45, -0.7, 0.2, 0, 0.5, 0.05, 0.42);
    },
    boat(b, x, z, h) {
      const w = '#b98a58', d = '#6d4626';
      b.box(0.72, 0.08, 1.7, d, 0, 0.02, 0); b.part(G.b || (G.b = new b.T.BoxGeometry(1, 1, 1)), w, -0.38, 0.25, 0, 0, 0, 0.35, 0.06, 0.34, 1.9); b.part(G.b, w, 0.38, 0.25, 0, 0, 0, -0.35, 0.06, 0.34, 1.9);
      b.tri([-0.4, 0.08, 0.95], [0.4, 0.08, 0.95], [0, 0.34, 1.35], w); b.tri([-0.4, 0.08, -0.95], [0.4, 0.08, -0.95], [0, 0.34, -1.35], w);
      b.box(0.7, 0.05, 0.14, d, 0, 0.3, 0.25); b.box(0.7, 0.05, 0.14, d, 0, 0.3, -0.35); b.box(0.04, 0.4, 0.04, '#e8e2d4', 0, 0, 0.7);
      b.cylR(0.015, 0.015, 1.3, '#c99a62', 0.5, 0.5, -0.1, 1.2, 0, 0.3, 5);
    },
    lifeguard(b) {
      [[-0.38, -0.38], [0.38, -0.38], [-0.38, 0.38], [0.38, 0.38]].forEach(([lx, lz]) => b.box(0.06, 1.15, 0.06, '#e8e2d4', lx, 0, lz));
      b.box(0.92, 0.07, 0.92, '#d8453a', 0, 1.1, 0); b.box(0.9, 0.9, 0.05, CREAM, 0, 1.17, -0.42); b.box(0.05, 0.9, 0.84, CREAM, -0.42, 1.17, 0); b.box(0.05, 0.9, 0.84, CREAM, 0.42, 1.17, 0);
      b.part(G.b || (G.b = new b.T.BoxGeometry(1, 1, 1)), '#d8453a', 0, 2.12, 0, 0.12, 0, 0, 1.15, 0.07, 1.15);
      for (let i = 0; i < 6; i++) b.box(0.4, 0.03, 0.05, '#c99a62', 0, 0.15 + i * 0.16, 0.48, 0);
      b.box(0.04, 1.1, 0.04, '#e8e2d4', 0.44, 2.15, -0.4); b.tri([0.44, 3.2, -0.4], [0.44, 2.95, -0.4], [0.95, 3.07, -0.4], RED);
      b.sph(0.12, '#ffffff', 0, 1.0, 0.5, 0, 0.4); b.sph(0.12, RED, 0.0, 1.0, 0.51, 0, 0.3);
    },
    clocktower(b, x, z, h) {
      b.box(1.0, 0.35, 1.0, STONE_D, 0, 0, 0); b.box(0.86, 3.3, 0.86, '#c9bba2', 0, 0.35, 0); b.box(1.0, 0.18, 1.0, STONE_D, 0, 3.65, 0);
      for (let i = 1; i < 6; i++) b.box(0.9, 0.04, 0.9, '#b3a58c', 0, 0.35 + i * 0.55, 0);
      b.box(0.9, 1.0, 0.9, '#d6c9b0', 0, 3.83, 0);
      b.cyl(0.0, 0.78, 1.0, '#7a4a3a', 0, 4.83, 0, 4); b.sph(0.06, '#d8c27a', 0, 5.9, 0, 0);
      for (let f = 0; f < 4; f++) {
        b.place(x, z, f * Math.PI / 2, 1, 1);
        b.cylR(0.38, 0.38, 0.05, '#f6f2e8', 0, 4.28, 0.46, Math.PI / 2, 0, 0, 20); b.cylR(0.4, 0.4, 0.03, '#6d4626', 0, 4.28, 0.45, Math.PI / 2, 0, 0, 20);
        b.box(0.03, 0.26, 0.02, '#2a2230', 0, 4.28, 0.5); b.part(G.b || (G.b = new b.T.BoxGeometry(1, 1, 1)), '#2a2230', 0.08, 4.34, 0.5, 0, 0, -1.0, 0.03, 0.2, 0.02);
        for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; b.sph(0.016, '#2a2230', Math.sin(a) * 0.31, 4.28 + Math.cos(a) * 0.31, 0.5, 0); }
        b.box(0.22, 0.34, 0.03, '#8fb7c9', 0, 3.05, 0.44);
      }
    },
    palm(b, x, z, h) {
      const lean = 0.18 + h * 0.15; let px = 0, py = 0;
      for (let i = 0; i < 6; i++) { b.cylR(0.1 - i * 0.008, 0.12 - i * 0.008, 0.5, i % 2 ? '#8c6a46' : '#a07a52', px, py + 0.25, 0, 0, 0, -lean, 7); px += Math.sin(lean) * 0.47; py += Math.cos(lean) * 0.47; }
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + h; b.part(G.b || (G.b = new b.T.BoxGeometry(1, 1, 1)), GREENS[i % 3], px + Math.cos(a) * 0.5, py + 0.05, Math.sin(a) * 0.5, 0, -a, -0.5, 1.05, 0.03, 0.2); }
      b.sph(0.08, '#6d4626', px + 0.08, py - 0.05, 0.05, 0); b.sph(0.08, '#6d4626', px - 0.05, py - 0.06, -0.08, 0);
    },
    statue(b, x, z, h) {
      b.box(0.8, 0.3, 0.8, STONE_D, 0, 0, 0); b.box(0.6, 0.6, 0.6, STONE, 0, 0.3, 0);
      b.cyl(0.14, 0.22, 0.7, '#d8d2c8', 0, 0.9, 0, 10); b.sph(0.15, '#ded8ce', 0, 1.78, 0, 1); b.cylR(0.04, 0.05, 0.5, '#d8d2c8', 0.22, 1.5, 0, 0, 0, -0.6, 6); b.cylR(0.04, 0.05, 0.45, '#d8d2c8', -0.2, 1.45, 0, 0, 0, 0.3, 6);
    },
    topiary(b, x, z, h) {
      b.cyl(0.24, 0.2, 0.3, CLAY, 0, 0, 0, 10); b.cyl(0.05, 0.05, 0.35, '#6b4528', 0, 0.3, 0, 6);
      b.sph(0.34, '#2f7a3c', 0, 0.9, 0, 1); b.sph(0.24, '#37803f', 0, 1.38, 0, 1); b.sph(0.14, '#3f8f4a', 0, 1.7, 0, 1);
    },
    cart(b, x, z, h) {
      b.box(1.0, 0.5, 0.7, '#8c5f34', 0, 0.35, 0); b.box(1.04, 0.05, 0.74, '#c99a62', 0, 0.85, 0);
      b.cylR(0.28, 0.28, 0.06, '#5a3a20', -0.5, 0.28, 0.38, Math.PI / 2, 0, 0, 12); b.cylR(0.28, 0.28, 0.06, '#5a3a20', -0.5, 0.28, -0.38, Math.PI / 2, 0, 0, 12);
      b.box(0.5, 0.05, 0.05, '#6d4626', 0.7, 0.55, 0); b.cyl(0.02, 0.02, 1.4, '#6d4626', -0.45, 0.85, 0.3, 5); b.cyl(0.02, 0.02, 1.4, '#6d4626', -0.45, 0.85, -0.3, 5);
      for (let i = 0; i < 7; i++) { const a = i * 0.9; b.cyl(0.012, 0.015, 0.3, '#4aa055', -0.35 + (i % 4) * 0.22, 0.88, -0.2 + Math.floor(i / 4) * 0.3, 4); b.sph(0.08, FLOWER[(i + (h * 6 | 0)) % 6], -0.35 + (i % 4) * 0.22, 1.2, -0.2 + Math.floor(i / 4) * 0.3, 0); }
      for (let i = 0; i < 8; i++) b.tri([-0.5 + i * 0.14, 2.2, 0], [-0.43 + i * 0.14, 2.0, 0.55], [-0.57 + i * 0.14, 2.0, 0.55], i % 2 ? CREAM : '#e8892a');
    },
    sofa(b, x, z, h) {
      const c = ['#8e5a8c', '#4b78b8', '#a05a4a'][(h * 3) | 0];
      b.box(1.9, 0.38, 0.82, '#5a3a22', 0, 0.06, 0); b.box(1.7, 0.2, 0.7, c, 0, 0.38, 0.05); b.box(1.9, 0.55, 0.2, c, 0, 0.38, -0.3); b.box(0.22, 0.45, 0.78, c, -0.84, 0.38, 0); b.box(0.22, 0.45, 0.78, c, 0.84, 0.38, 0);
      b.box(0.5, 0.35, 0.12, '#f1c46a', -0.35, 0.58, -0.12, 0.2); b.box(0.45, 0.3, 0.12, '#f4efe6', 0.4, 0.58, -0.1, -0.3);
    },
    armchair(b, x, z, h) {
      const c = ['#c9566a', '#4a8f7a', '#c9a64a'][(h * 3) | 0];
      b.box(0.78, 0.3, 0.74, '#5a3a22', 0, 0.06, 0); b.box(0.66, 0.2, 0.62, c, 0, 0.3, 0.06); b.box(0.78, 0.55, 0.16, c, 0, 0.3, -0.28); b.box(0.12, 0.4, 0.66, c, -0.34, 0.3, 0.04); b.box(0.12, 0.4, 0.66, c, 0.34, 0.3, 0.04);
    },
    wardrobe(b) { b.box(1.0, 1.95, 0.55, '#8c5f34', 0, 0, 0); b.box(1.06, 0.06, 0.6, '#c99a62', 0, 1.95, 0); b.box(0.46, 1.7, 0.03, '#a9764a', -0.24, 0.12, 0.29); b.box(0.46, 1.7, 0.03, '#a9764a', 0.24, 0.12, 0.29); b.sph(0.035, '#d8c27a', -0.06, 1.0, 0.33, 0); b.sph(0.035, '#d8c27a', 0.06, 1.0, 0.33, 0); },
    arcade(b, x, z, h) {
      const body = ['#3a4a8a', '#8a3a6a', '#2f7a6a', '#8a5a2a'][(h * 4) | 0], scr = ['#6ae8f2', '#f2a8e8', '#a8f26a', '#f2d86a'][(h * 4 + 1) % 4 | 0];
      b.box(0.74, 1.7, 0.62, body, 0, 0, 0); b.box(0.78, 0.12, 0.66, '#1d1a24', 0, 1.7, 0);
      b.box(0.62, 0.22, 0.04, scr, 0, 1.45, 0.31, 0, true);
      b.part(G.b || (G.b = new b.T.BoxGeometry(1, 1, 1)), scr, 0, 1.08, 0.3, -0.12, 0, 0, 0.54, 0.4, 0.02, true);
      b.box(0.7, 0.07, 0.34, '#1d1a24', 0, 0.78, 0.32, 0); b.cyl(0.015, 0.015, 0.12, '#d8d8e0', -0.14, 0.85, 0.34, 5); b.sph(0.035, '#e8453a', -0.14, 0.98, 0.34, 0);
      b.sph(0.03, '#f1d84a', 0.1, 0.86, 0.36, 0); b.sph(0.03, '#4ab8f2', 0.2, 0.86, 0.36, 0);
    },
    claw(b, x, z, h) {
      const col = ['#d8453a', '#3a8fd8', '#d86aa8'][(h * 3) | 0];
      b.box(0.9, 0.72, 0.9, col, 0, 0, 0); b.box(0.96, 0.08, 0.96, '#1d1a24', 0, 0.72, 0);
      [[-0.43, -0.43], [0.43, -0.43], [-0.43, 0.43], [0.43, 0.43]].forEach(([lx, lz]) => b.box(0.05, 1.0, 0.05, '#d8d8e0', lx, 0.8, lz));
      b.box(0.96, 0.12, 0.96, '#1d1a24', 0, 1.8, 0); b.box(0.8, 0.06, 0.8, '#ffe9a8', 0, 1.74, 0, 0, true);
      for (let i = 0; i < 9; i++) b.sph(0.12, ['#f4a6c4', '#f7e06a', '#7ec8f2', '#b99cf0', '#ffffff'][i % 5], -0.28 + (i % 3) * 0.28, 0.9 + (i % 2) * 0.1, -0.28 + Math.floor(i / 3) * 0.28, 0);
      b.cyl(0.01, 0.01, 0.4, '#8e8e9a', 0.1, 1.35, 0.1, 4); b.cyl(0.07, 0.04, 0.1, '#8e8e9a', 0.1, 1.28, 0.1, 6);
    },
    vending(b, x, z, h) {
      const col = h > 0.5 ? '#3a8fd8' : '#d8453a';
      b.box(0.82, 1.85, 0.7, col, 0, 0, 0); b.box(0.5, 1.25, 0.03, '#f1f9ff', -0.1, 0.45, 0.36, 0, true);
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) b.cyl(0.04, 0.04, 0.17, ['#e8453a', '#f7d04a', '#4aa0d8', '#5bb25e'][(r + c) % 4], -0.27 + c * 0.11, 0.55 + r * 0.28, 0.33, 6);
      b.box(0.16, 0.4, 0.03, '#2a2230', 0.3, 0.9, 0.36); b.box(0.5, 0.15, 0.03, '#2a2230', -0.1, 0.18, 0.36);
    },
    rack(b, x, z, h) {
      b.box(0.05, 1.6, 0.05, '#c9ced8', -0.5, 0, 0); b.box(0.05, 1.6, 0.05, '#c9ced8', 0.5, 0, 0); b.box(1.1, 0.04, 0.04, '#c9ced8', 0, 1.55, 0); b.box(1.0, 0.04, 0.5, '#8e8e9a', 0, 0.0, 0);
      for (let i = 0; i < 7; i++) b.box(0.1, 0.6 + (i % 2) * 0.14, 0.38, ['#d8453a', '#3a8fd8', '#f1c46a', '#b99cf0', '#5bb25e', '#f4a6c4', '#ffffff'][i], -0.42 + i * 0.14, 0.88 - (i % 2) * 0.14, 0, i * 0.08);
    },
    mannequin(b, x, z, h) {
      const c = ['#d8453a', '#3a8fd8', '#b99cf0'][(h * 3) | 0];
      b.cyl(0.2, 0.22, 0.04, '#2a2230', 0, 0, 0, 10); b.cyl(0.025, 0.025, 0.85, '#2a2230', 0, 0.04, 0, 5); b.cyl(0.22, 0.12, 0.6, c, 0, 0.7, 0, 10); b.cyl(0.13, 0.22, 0.5, c, 0, 0.3, 0, 10);
      b.sph(0.11, '#ded8ce', 0, 1.5, 0, 1); b.cyl(0.04, 0.05, 0.1, '#ded8ce', 0, 1.3, 0, 6);
    },
    plant(b, x, z, h) {
      b.cyl(0.2, 0.15, 0.32, CLAY, 0, 0, 0, 10); b.cyl(0.2, 0.2, 0.03, '#4b3322', 0, 0.3, 0, 10);
      for (let i = 0; i < 9; i++) { const a = i * 2.4 + h * 4, t = 0.5 + (i % 3) * 0.3; b.cylR(0, 0.1, 0.55 + (i % 3) * 0.15, GREENS[i % 5], Math.cos(a) * 0.1, 0.62, Math.sin(a) * 0.1, Math.sin(a) * t, 0, -Math.cos(a) * t, 4); }
    },
    floorlamp(b) { b.cyl(0.16, 0.18, 0.04, IRON, 0, 0, 0, 10); b.cyl(0.02, 0.02, 1.5, IRON, 0, 0.04, 0, 5); b.cyl(0.14, 0.24, 0.3, '#ffe39a', 0, 1.5, 0, 10, true); },
    ladder(b) { b.cylR(0.02, 0.02, 2.4, '#8c5f34', -0.22, 1.2, 0, 0.0, 0, 0.0, 5); b.cylR(0.02, 0.02, 2.4, '#8c5f34', 0.22, 1.2, 0, 0, 0, 0, 5); for (let i = 0; i < 8; i++) b.box(0.44, 0.03, 0.04, '#a9764a', 0, 0.2 + i * 0.28, 0); },
    globe(b) { b.cyl(0.1, 0.12, 0.04, WOOD_D, 0, 0, 0, 8); b.cyl(0.02, 0.02, 0.4, WOOD_D, 0, 0.04, 0, 5); b.sph(0.2, '#3a7fb8', 0, 0.62, 0, 1); b.sph(0.1, '#5bb25e', 0.08, 0.66, 0.12, 0); b.sph(0.07, '#5bb25e', -0.12, 0.55, 0.1, 0); },
    bookstack(b, x, z, h) { for (let i = 0; i < 4; i++) b.box(0.3 - i * 0.02, 0.06, 0.22, BOOK[(i * 3 + (h * 10 | 0)) % 10], 0, i * 0.065, 0, i * 0.4 + h); },
    picnic(b, x, z, h) { for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) b.box(0.3, 0.02, 0.3, (i + j) % 2 ? '#d8453a' : '#fff4ea', -0.45 + i * 0.3, 0, -0.45 + j * 0.3); b.box(0.28, 0.16, 0.2, '#a9764a', 0.1, 0.02, 0.05); b.sph(0.05, '#d8453a', -0.2, 0.05, 0.2, 0); b.sph(0.05, '#f7d04a', -0.3, 0.05, -0.1, 0); b.cyl(0.04, 0.04, 0.22, '#3a7a4a', 0.3, 0.02, -0.25, 6); },
    frame(b, x, z, h) {
      b.box(0.74, 0.54, 0.05, '#6d4626', 0, 0, 0); b.box(0.64, 0.44, 0.06, '#f1ead8', 0, 0.05, 0.0);
      const sky = ['#9fd0f2', '#f2b89f', '#cfc0f2', '#a8e0c0'][(h * 4) | 0]; b.box(0.6, 0.4, 0.065, sky, 0, 0.07, 0.0);
      b.box(0.6, 0.14, 0.07, ['#5bb25e', '#8a5a3a', '#3a7fb8', '#5a8a5e'][(h * 4) | 0], 0, 0.07, 0.0); b.sph(0.06, '#fff2a0', -0.14 + h * 0.3, 0.38, 0.04, 0, 0.5);
    },
    window(b, x, z, h) {
      b.box(0.96, 1.2, 0.07, '#e8e2d4', 0, 0, 0); b.box(0.82, 1.06, 0.075, '#bfe2f5', 0, 0.07, 0, 0, true); b.box(0.05, 1.06, 0.085, '#e8e2d4', 0, 0.07, 0); b.box(0.82, 0.05, 0.085, '#e8e2d4', 0, 0.6, 0);
      b.box(0.2, 1.3, 0.06, '#c9566a', -0.5, -0.05, 0.05); b.box(0.2, 1.3, 0.06, '#c9566a', 0.5, -0.05, 0.05); b.box(1.2, 0.05, 0.08, '#6d4626', 0, 1.28, 0.05);
    },
    clock(b) { b.cylR(0.22, 0.22, 0.04, '#f6f2e8', 0, 0, 0, Math.PI / 2, 0, 0, 16); b.cylR(0.24, 0.24, 0.03, '#6d4626', 0, 0, -0.01, Math.PI / 2, 0, 0, 16); b.box(0.02, 0.16, 0.02, '#2a2230', 0, -0.0, 0.03); b.part(G.b || (G.b = new b.T.BoxGeometry(1, 1, 1)), '#2a2230', 0.04, 0.0, 0.03, 0, 0, -0.9, 0.02, 0.12, 0.02); },
    chandelier(b, x, z, h, o) {
      if (!o.fp) return; const T = b.T, rg = G.ring2 || (G.ring2 = new T.TorusGeometry(1, 0.04, 6, 20));
      b.cyl(0.015, 0.015, 0.5, '#d8c27a', 0, 2.5, 0, 4); b.part(rg, '#d8c27a', 0, 2.48, 0, Math.PI / 2, 0, 0, 0.5, 0.5, 0.5); b.cyl(0.1, 0.1, 0.1, '#d8c27a', 0, 2.4, 0, 6);
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; b.sph(0.07, '#fff0b0', Math.cos(a) * 0.5, 2.55, Math.sin(a) * 0.5, 0, 1, true); b.cyl(0.0, 0.03, 0.1, '#bfe2f5', Math.cos(a) * 0.5, 2.3, Math.sin(a) * 0.5, 4); }
    },
    pendant(b, x, z, h, o) { if (!o.fp) return; b.cyl(0.008, 0.008, 0.7, IRON, 0, 2.3, 0, 4); b.cyl(0.06, 0.28, 0.24, ['#d8453a', '#3a8fd8', '#f1c46a'][(h * 3) | 0], 0, 2.1, 0, 10); b.sph(0.09, '#fff0b0', 0, 2.08, 0, 0, 1, true); },
    pole(b) { b.cyl(0.05, 0.07, 2.6, '#5a4a3a', 0, 0, 0, 6); b.sph(0.07, '#d8c27a', 0, 2.62, 0, 0); },
    sailboat(b, x, z, h) {
      b.box(0.5, 0.22, 1.5, '#f6f2ea', 0, 0, 0); b.tri([-0.25, 0.22, 0.75], [0.25, 0.22, 0.75], [0, 0.22, 1.1], '#f6f2ea'); b.box(0.52, 0.06, 1.2, RED, 0, 0.18, -0.1);
      b.cyl(0.02, 0.025, 2.2, '#e8e2d4', 0, 0.2, 0, 5); b.tri([0.02, 0.4, 0.05], [0.02, 2.3, 0.05], [0.02, 0.4, 0.95], '#fffdf5'); b.tri([0.02, 0.4, -0.05], [0.02, 2.0, -0.05], [0.02, 0.4, -0.7], '#f4e8d0');
    },
    lighthouse(b) {
      b.cyl(0.9, 1.1, 0.4, STONE_D, 0, 0, 0, 12);
      for (let i = 0; i < 6; i++) b.cyl(0.62 - i * 0.045, 0.7 - i * 0.045, 0.55, i % 2 ? '#f6f2ea' : RED, 0, 0.4 + i * 0.55, 0, 12);
      b.cyl(0.62, 0.55, 0.1, IRON, 0, 3.7, 0, 12); b.cyl(0.3, 0.3, 0.5, '#fff0b0', 0, 3.8, 0, 8, true); b.cyl(0.0, 0.5, 0.5, RED, 0, 4.3, 0, 8); b.sph(0.06, '#d8c27a', 0, 4.82, 0, 0);
    },
    buoy(b) { b.cyl(0.18, 0.2, 0.3, RED, 0, 0, 0, 10); b.cyl(0.2, 0.2, 0.1, '#f6f2ea', 0, 0.2, 0, 10); b.cyl(0.02, 0.02, 0.4, '#f6f2ea', 0, 0.3, 0, 5); b.sph(0.05, '#ffd860', 0, 0.74, 0, 0, 1, true); },
    surfboards(b, x, z, h) { b.box(0.9, 0.05, 0.05, '#6d4626', 0, 0.9, 0); b.box(0.05, 0.95, 0.05, '#6d4626', -0.42, 0, 0); b.box(0.05, 0.95, 0.05, '#6d4626', 0.42, 0, 0); ['#f2d86a', '#e8453a', '#4ab8f2'].forEach((c, i) => { b.part(G.b || (G.b = new b.T.BoxGeometry(1, 1, 1)), c, -0.3 + i * 0.3, 0.55, -0.1, 0.22, 0, 0, 0.2, 1.3, 0.04); b.box(0.02, 1.0, 0.045, '#ffffff', -0.3 + i * 0.3, 0.1, -0.12, 0); }); },
    pergola(b, x, z, h) {
      [-0.86, 0.86].forEach((px) => { b.box(0.12, 2.4, 0.12, '#ece6da', px, 0, 0); for (let i = 0; i < 6; i++) b.sph(0.1, GREENS[i % 5], px + (i % 2) * 0.05, 0.4 + i * 0.35, 0.05, 0); });
      b.box(2.1, 0.12, 0.22, '#ece6da', 0, 2.38, 0); for (let i = 0; i < 6; i++) b.box(0.07, 0.07, 0.8, '#ece6da', -0.8 + i * 0.32, 2.5, 0);
      for (let i = 0; i < 7; i++) b.sph(0.12, GREENS[i % 5], -0.9 + i * 0.3, 2.58, (i % 2) * 0.18 - 0.09, 0); for (let i = 0; i < 5; i++) b.sph(0.05, FLOWER[i % 6], -0.6 + i * 0.3, 2.4, 0.12, 0);
      b.cyl(0.005, 0.005, 0.3, IRON, 0, 2.1, 0, 4); b.sph(0.1, '#ffe39a', 0, 2.0, 0, 0, 1, true);
    },
    torii(b, x, z, h) {
      const RED_LACQUER = '#c93628', STONE_BASE = '#8f8777', ROOF_BLACK = '#1c1822', GOLD_PLAQ = '#d8c27a';
      b.cyl(0.24, 0.28, 0.35, STONE_BASE, -1.2, 0, 0, 10);
      b.cyl(0.24, 0.28, 0.35, STONE_BASE, 1.2, 0, 0, 10);
      b.cyl(0.16, 0.19, 3.4, RED_LACQUER, -1.2, 0.2, 0, 10);
      b.cyl(0.16, 0.19, 3.4, RED_LACQUER, 1.2, 0.2, 0, 10);
      b.box(2.8, 0.15, 0.14, RED_LACQUER, 0, 2.5, 0);
      b.box(3.2, 0.22, 0.28, RED_LACQUER, 0, 3.3, 0);
      b.box(3.5, 0.1, 0.34, ROOF_BLACK, 0, 3.48, 0);
      b.box(0.12, 0.65, 0.08, RED_LACQUER, 0, 2.55, 0);
      b.box(0.3, 0.45, 0.12, ROOF_BLACK, 0, 2.8, 0);
      b.box(0.24, 0.38, 0.14, GOLD_PLAQ, 0, 2.8, 0);
    },
    shrine_lantern(b, x, z, h) {
      b.box(0.6, 0.18, 0.6, '#8f8777', 0, 0, 0);
      b.cyl(0.13, 0.17, 0.75, '#bcb3a4', 0, 0.18, 0, 8);
      b.box(0.56, 0.12, 0.56, '#8f8777', 0, 0.93, 0);
      b.box(0.38, 0.36, 0.38, '#1c1822', 0, 1.05, 0);
      b.box(0.34, 0.32, 0.34, '#ffe07a', 0, 1.07, 0, 0, true);
      b.cyl(0.08, 0.52, 0.28, '#7a7366', 0, 1.41, 0, 6);
      b.sph(0.08, '#bcb3a4', 0, 1.76, 0, 1);
    },
    saisenbako(b, x, z, h) {
      b.box(1.1, 0.65, 0.75, '#8c281e', 0, 0.15, 0);
      [[-0.5, -0.32], [0.5, -0.32], [-0.5, 0.32], [0.5, 0.32]].forEach(([px, pz]) => b.box(0.08, 0.65, 0.08, '#d8c27a', px, 0.15, pz));
      b.box(1.0, 0.05, 0.65, '#5a1a12', 0, 0.8, 0);
      for (let i = 0; i < 7; i++) b.box(0.04, 0.03, 0.62, '#3a1008', -0.42 + i * 0.14, 0.83, 0);
      b.cylR(0.07, 0.07, 1.3, '#c99a62', 0, 2.3, 0, 0, 0, Math.PI / 2, 8);
      b.cyl(0.02, 0.02, 1.3, '#c93628', 0, 1.15, 0.12, 6);
      b.sph(0.13, '#e6c855', 0, 2.05, 0.12, 1);
    },
    sakura_tree(b, x, z, h) {
      b.cyl(0.14, 0.24, 1.2, '#4a2f20', 0, 0, 0, 7);
      b.cylR(0.08, 0.14, 0.7, '#4a2f20', 0.18, 1.2, 0.1, 0.3, 0.2, -0.4, 6);
      b.sph(0.85, '#fca6c8', 0, 1.95, 0, 1, 0.85);
      b.sph(0.65, '#ffbad4', 0.45, 1.75, 0.25, 1, 0.85);
      b.sph(0.6, '#f78fb3', -0.45, 1.8, -0.2, 1, 0.85);
      b.sph(0.55, '#ffdfeb', 0.1, 2.45, 0.1, 1, 0.8);
      b.sph(0.42, '#fca6c8', -0.15, 1.6, 0.42, 1, 0.8);
    },
    bridge(b, x, z, h) {
      b.box(1.0, 0.12, 1.0, '#a9764a', 0, 0.25, 0);
      b.box(1.0, 0.06, 0.06, '#c93628', 0, 0.72, -0.45);
      b.box(1.0, 0.06, 0.06, '#c93628', 0, 0.72, 0.45);
      [-0.45, 0.45].forEach(px => {
        [-0.45, 0.45].forEach(pz => {
          b.box(0.08, 0.55, 0.08, '#c93628', px, 0.25, pz);
          b.sph(0.05, '#d8c27a', px, 0.82, pz, 0);
        });
      });
    },
    willow(b, x, z, h) {
      b.cyl(0.13, 0.22, 1.1, '#523d2e', 0, 0, 0, 7);
      b.sph(0.72, '#4a8f55', 0, 1.85, 0, 1, 0.8);
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4 + h;
        b.cyl(0.08, 0.02, 1.25, '#5bb26e', Math.cos(a) * 0.55, 0.9, Math.sin(a) * 0.55, 5);
      }
    },
    espresso_machine(b, x, z, h) {
      b.box(0.7, 0.48, 0.5, '#d2d6de', 0, 0.85, 0);
      b.box(0.66, 0.03, 0.46, '#bcc1cc', 0, 1.09, 0);
      for (let i = 0; i < 4; i++) b.cyl(0.035, 0.03, 0.05, '#f4efe6', -0.22 + i * 0.14, 1.11, 0, 8);
      b.cylR(0.015, 0.02, 0.22, '#2c2833', -0.15, 0.88, 0.32, Math.PI / 2, 0, 0, 6);
      b.cylR(0.015, 0.02, 0.22, '#2c2833', 0.15, 0.88, 0.32, Math.PI / 2, 0, 0, 6);
      b.sph(0.035, '#d8c27a', 0.2, 0.95, 0.26, 0, 1, true);
    },
    pastry_case(b, x, z, h) {
      b.box(0.95, 0.4, 0.65, '#5a3a22', 0, 0.75, 0);
      b.box(0.9, 0.45, 0.6, '#bfe2f5', 0, 1.15, 0, 0, true);
      b.box(0.86, 0.02, 0.52, '#fff0b0', 0, 1.15, 0, 0, true);
      b.box(0.86, 0.02, 0.52, '#fff0b0', 0, 1.35, 0, 0, true);
      for (let i = 0; i < 4; i++) {
        b.box(0.12, 0.06, 0.1, '#e89540', -0.3 + i * 0.2, 1.17, 0.1);
        b.box(0.1, 0.08, 0.1, '#f48fb1', -0.3 + i * 0.2, 1.37, 0.05);
      }
    },
    neon_sign(b, x, z, h) {
      b.box(0.12, 1.8, 0.1, '#2c2833', 0, 1.4, 0);
      const col = h > 0.5 ? '#f23a8c' : '#3ae8f2';
      b.box(0.36, 1.6, 0.12, col, 0, 1.4, 0.06, 0, true);
      b.box(0.24, 1.4, 0.14, '#ffffff', 0, 1.4, 0.07, 0, true);
    },
    outdoor_cafe(b, x, z, h) {
      b.cyl(0.38, 0.38, 0.04, '#a9764a', 0, 0.72, 0, 14);
      b.cyl(0.03, 0.03, 0.72, '#2c2833', 0, 0, 0, 6);
      b.cyl(0.02, 0.02, 2.2, '#e8e2d4', 0, 0.74, 0, 6);
      for (let i = 0; i < 8; i++) b.sector(i, 8, 0.02, 0.85, 0.35, i % 2 ? '#e8453a' : '#fff4ea', 0, 2.1, 0);
      b.box(0.36, 0.36, 0.04, '#8c5f34', -0.65, 0.44, 0);
      b.box(0.36, 0.36, 0.04, '#8c5f34', 0.65, 0.44, 0);
      b.cyl(0.05, 0.04, 0.06, '#f4efe6', -0.1, 0.75, 0.08, 8);
      b.cyl(0.05, 0.04, 0.06, '#f4efe6', 0.1, 0.75, -0.08, 8);
    },
    chozubachi(b, x, z, h) {
      b.cyl(0.36, 0.42, 0.55, '#8f8777', 0, 0, 0, 10);
      b.cyl(0.3, 0.3, 0.04, '#8fd0ee', 0, 0.52, 0, 10);
      b.cylR(0.02, 0.02, 0.4, '#8fa85b', 0, 0.72, -0.2, 0.3, 0, 0, 6);
      b.cylR(0.008, 0.008, 0.32, '#c99a62', 0.08, 0.62, 0.05, 0, 0, Math.PI / 2, 4);
      b.cyl(0.03, 0.03, 0.03, '#c99a62', 0.22, 0.62, 0.05, 6);
    },
    tatami_table(b, x, z, h) {
      b.box(0.85, 0.05, 0.65, '#8c5f34', 0, 0.28, 0);
      [[-0.38, -0.28], [0.38, -0.28], [-0.38, 0.28], [0.38, 0.28]].forEach(([px, pz]) => b.box(0.05, 0.28, 0.05, '#6d4626', px, 0, pz));
      b.box(0.42, 0.06, 0.42, '#4b78b8', 0, 0.02, -0.48);
      b.box(0.42, 0.06, 0.42, '#4b78b8', 0, 0.02, 0.48);
      b.sph(0.06, '#3a7a58', 0, 0.35, 0, 1);
      b.cyl(0.025, 0.02, 0.04, '#e8efe8', -0.15, 0.32, 0, 6);
      b.cyl(0.025, 0.02, 0.04, '#e8efe8', 0.15, 0.32, 0, 6);
    },
  };
  Object.keys(D2).forEach((k) => { if (SOLID_DEFAULT[k] === undefined) SOLID_DEFAULT[k] = 0; });
  const WALLY = { frame: 1.5, window: 0.95, clock: 2.2 };    // default heights for wall-mounted models

  /** bunting / string-lights between two points (tile coords), sagging, with pennants or glowing bulbs */
  function bunting(b, x1, z1, x2, z2, y, lights, seed) {
    b.place(0, 0, 0, 1, 1); const N = Math.max(4, Math.round(Math.hypot(x2 - x1, z2 - z1) * 2.2));
    let last = null;
    for (let i = 0; i <= N; i++) {
      const t = i / N, sag = Math.sin(t * Math.PI) * 0.32, px = x1 + (x2 - x1) * t, pz = z1 + (z2 - z1) * t, py = y - sag;
      if (last) b.part(G.b || (G.b = new b.T.BoxGeometry(1, 1, 1)), '#5a4a3a', (px + last[0]) / 2, (py + last[2]) / 2, (pz + last[1]) / 2, 0, -Math.atan2(pz - last[1], px - last[0]), Math.atan2(py - last[2], Math.hypot(px - last[0], pz - last[1])), Math.hypot(px - last[0], pz - last[1], py - last[2]) * 1.02, 0.012, 0.012);
      if (i > 0 && i < N) { const c = ['#d8453a', '#f7d04a', '#3a8fd8', '#fff4ea', '#5bb25e', '#f4a6c4'][(i + (seed | 0)) % 6]; if (lights) b.sph(0.045, '#fff0b0', px, py - 0.04, pz, 0, 1, true); else b.tri([px - 0.09, py, pz - 0.0], [px + 0.09, py, pz + 0.0], [px, py - 0.22, pz], c); }
      last = [px, pz, py];
    }
  }

  /** all scenery for one map */
  function addDecor(b, map, fp) {
    const list = ((TS.Data.decor || {})[map.id]) || [];
    list.forEach((d, i) => {
      if (d.cond && !TS.Conditions.check(d.cond)) return;      // e.g. festival week only (checked when the map is built)
      if (d.type === 'bunting') { bunting(b, d.x1, d.y1, d.x2, d.y2, d.h || 3.0, !!d.lights, i); return; }
      const f = D2[d.m]; if (!f) return;
      const h = hash(d.x * 10, d.y * 10, i + 5), wy = d.hy !== undefined ? d.hy : (WALLY[d.m] || 0), sc = d.s || 1;
      b.place(d.x, d.y, (d.r || 0) * Math.PI / 180, sc, sc);
      if (wy) { b.base.multiply(new b.T.Matrix4().makeTranslation(0, wy, 0)); }
      f(b, d.x, d.y, h, { fp: fp });
    });
  }

  /** small ground flora, scattered deterministically */
  function addFlora(b, map, T, covered) {
    const tiles = TS.Data.tiles, solid = map.solid;
    b.place(0, 0, 0, 1, 1);
    for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) {
      if (covered[x + ',' + y] || solid[y][x] && !(tiles[map.rows[y][x]] || {}).deco) continue;
      const ch = map.rows[y][x], t = tiles[ch]; if (!t || t.solid) continue;
      const h = hash(x, y, 77), h2 = hash(x, y, 78), h3 = hash(x, y, 79), px = x + 0.15 + h * 0.7, pz = y + 0.15 + h2 * 0.7;
      if (t.name === 'grass') {
        FLORA.tuft(b, px, pz, h); if (h2 > 0.35) FLORA.tuft(b, x + 0.1 + h3 * 0.8, y + 0.1 + h * 0.8, h3); if (h3 > 0.55) FLORA.tuft(b, x + 0.8 - h * 0.6, y + 0.2 + h2 * 0.6, h);
        if (h < 0.3) FLORA.clump(b, x + 0.5, y + 0.5, h3, 3 + ((h2 * 4) | 0));
        else if (h > 0.93) FLORA.mush(b, px, pz, h2); else if (h2 > 0.9) FLORA.pebble(b, px, pz, h3);
      } else if (t.name === 'flowers') {
        for (let i = 0; i < 3; i++) FLORA.clump(b, x + 0.2 + (i % 2) * 0.55, y + 0.2 + (i > 0 ? 0.55 : 0), hash(x + i, y, 5), 4 + i);
        FLORA.tuft(b, px, pz, h);
      } else if (t.name === 'sand') {
        if (h < 0.12) FLORA.shell(b, px, pz, h2); else if (h < 0.2) FLORA.pebble(b, px, pz, h2); else if (h > 0.97) FLORA.star(b, px, pz, h2);
      } else if (t.name === 'cobble') {
        if (h < 0.05) FLORA.tuft(b, x + 0.05 + h2 * 0.1, y + 0.05 + h3 * 0.9, h);
      }
    }
  }

  /** icon (emoji) used by the flat / 2.5D renderers for solid decor */
  function icon(name) { return ICON[name] || '•'; }

  /** Build every prop of a map. Returns {group, skip(item)}: items that the new models replace. */
  function addMap(map, T, k, fp) {
    const b = new Batch(T), tiles = TS.Data.tiles;
    const nm = (x, y) => { const ch = y >= 0 && y < map.h && x >= 0 && x < map.w ? map.rows[y][x] : null; return ch && tiles[ch] ? tiles[ch].name : null; };
    const wallish = (n) => n === 'wall' || n === 'door' || n === 'hedge' || n === 'bookshelf' || n === 'cabinet';
    const backRot = (x, y) => { if (wallish(nm(x, y - 1))) return 0; if (wallish(nm(x - 1, y))) return Math.PI / 2; if (wallish(nm(x + 1, y))) return -Math.PI / 2; if (wallish(nm(x, y + 1))) return Math.PI; return 0; };
    const fountainTiles = [], covered = {};
    (map.hotspots || []).forEach((hs) => { if (hs.model && DECOR[hs.model]) { for (let yy = hs.y; yy < hs.y + hs.h; yy++) for (let xx = hs.x; xx < hs.x + hs.w; xx++) covered[xx + ',' + yy] = 1; DECOR[hs.model](b, hs.x, hs.y, hs.w, hs.h); } });
    for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) {
      const t = tiles[map.rows[y][x]]; if (!t || covered[x + ',' + y]) continue;
      const v = (hash(x, y, 1) * 4) | 0;
      if (t.deco === 'tree') M.tree(b, x, y, k, v);
      else if (t.deco === 'lamp') M.lamp(b, x, y, k);
      else if (t.name === 'bench') M.bench(b, x, y, backRot(x, y));
      else if (t.name === 'table') M.table(b, x, y);
      else if (t.name === 'counter') M.counter(b, x, y, backRot(x, y));
      else if (t.deco === 'shelf') M.shelf(b, x, y, backRot(x, y), k);
      else if (t.deco === 'cabinet') { if (map.id === 'arcade') { b.place(x + 0.5, y + 0.5, backRot(x, y), 1, 1); D2.arcade(b, x, y, hash(x, y, 4)); } else M.cabinet(b, x, y, backRot(x, y), k); }
      else if (t.name === 'piano') M.piano(b, x, y, backRot(x, y));
      else if (t.deco === 'fence') M.fence(b, x, y, (nm(x, y - 1) === 'fence' || nm(x, y + 1) === 'fence') && nm(x - 1, y) !== 'fence' && nm(x + 1, y) !== 'fence' ? Math.PI / 2 : 0);
      else if (t.name === 'hedge') M.hedge(b, x, y, k);
      else if (t.name === 'fountain') fountainTiles.push([x, y]);
    }
    // group connected fountain tiles
    const seen = {}, key = (x, y) => x + ',' + y;
    fountainTiles.forEach(([x, y]) => {
      if (seen[key(x, y)]) return; const st = [[x, y]], comp = []; seen[key(x, y)] = 1;
      while (st.length) { const [cx, cy] = st.pop(); comp.push([cx, cy]); [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => { const nx = cx + dx, ny = cy + dy; if (!seen[key(nx, ny)] && fountainTiles.some((f) => f[0] === nx && f[1] === ny)) { seen[key(nx, ny)] = 1; st.push([nx, ny]); } }); }
      const xs = comp.map((c) => c[0]), ys = comp.map((c) => c[1]);
      const x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs) + 1, y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys) + 1;
      M.fountain(b, (x0 + x1) / 2, (y0 + y1) / 2, Math.min(x1 - x0, y1 - y0) / 2 * 0.98);
    });
    addFlora(b, map, T, covered);
    addDecor(b, map, fp);
    return b.finish();
  }

  /** a few rows of trees outside the map so the world never ends in a flat plane */
  function ring(map, T, k, fp) {
    const b = new Batch(T); let n = 0;
    for (let r = 0; r < 3; r++) {
      const off = fp ? 1.4 + r * 2.8 : 2.4 + r * 2.6, big = fp ? 1.15 + r * 0.25 : 0.95 + r * 0.15;
      const put = (x, z) => { const j = hash(x * 3, z * 5, 11 + r); M.tree(b, Math.round(x * 10) / 10 - 0.5 + (j - 0.5) * 1.1, Math.round(z * 10) / 10 - 0.5 + (hash(n++, r, 2) - 0.5) * 1.1, k, (j * 4) | 0, true, big); };
      for (let q = -off - 6; q < map.w + off + 6; q += 1.7) { put(q, -off); put(q, map.h + off); }
      for (let q = -off + 1; q < map.h + off - 1; q += 1.7) { put(-off, q); put(map.w + off, q); }
    }
    return b.finish();
  }

  TS.Models = { addMap, ring, icon, SOLID_DEFAULT };
})(typeof window !== 'undefined' ? window : globalThis);
