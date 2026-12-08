/**
 * Render3D.js — real 3D renderer (Three.js). The tile map becomes a 3D scene:
 *   ground plane (the painted tile texture), wall/roof boxes with real shadows, billboard trees/props,
 *   anime billboard characters leaning toward a tilted perspective camera, fog and a sky behind.
 * The WebGL frame is composited into the 2D stage canvas, then the existing 2D atmosphere,
 * weather and UI overlays are drawn on top. Falls back to Render25 if WebGL is unavailable.
 */
(function (root) {
  'use strict';
  const TS = root.TS;
  const TILE = 32, VW = 800, VH = 576, RW = 1000, RH = 720;
  const FOV = 30, ELEV = 50 * Math.PI / 180, LEAN = 0.5, WALLK = 1.3;
  let THREE_ = null, renderer = null, failed = false;
  const R = () => TS.R25 && TS.R25.shared;
  const A = () => TS.Art;

  function available() {
    if (failed || !root.THREE) return false;
    if (renderer) return true;
    try {
      THREE_ = root.THREE;
      const c = document.createElement('canvas'); c.width = RW; c.height = RH;
      renderer = new THREE_.WebGLRenderer({ canvas: c, antialias: true, alpha: true, premultipliedAlpha: true });
      renderer.setPixelRatio(1); renderer.setSize(RW, RH, false); renderer.setClearColor(0x000000, 0);
      renderer.outputEncoding = THREE_.sRGBEncoding;
      renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE_.PCFSoftShadowMap;
      return true;
    } catch (e) { failed = true; if (root.console) console.error('WebGL unavailable:', e); return false; }
  }

  // ------------------------------------------------------------------ textures
  const texCache = {};
  function tex(canvas, opts) {
    const t = new THREE_.CanvasTexture(canvas); t.encoding = THREE_.sRGBEncoding;
    opts = opts || {};
    if (opts.repeat) { t.wrapS = t.wrapT = THREE_.RepeatWrapping; t.repeat.set(opts.repeat[0], opts.repeat[1]); } else { t.wrapS = t.wrapT = THREE_.ClampToEdgeWrapping; }
    if (opts.mip && renderer.capabilities.isWebGL2) { t.minFilter = THREE_.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); }
    else { t.minFilter = THREE_.LinearFilter; t.generateMipmaps = false; }
    t.magFilter = opts.nearest ? THREE_.NearestFilter : THREE_.LinearFilter;
    return t;
  }
  function blobTexture() {
    if (texCache.blob) return texCache.blob;
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, 'rgba(10,14,30,.9)'); gr.addColorStop(0.6, 'rgba(10,14,30,.4)'); gr.addColorStop(1, 'rgba(10,14,30,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return (texCache.blob = tex(c));
  }

  // ------------------------------------------------------------------ billboard helper (leans toward the camera, pivots at its feet)
  function billboard(map, w, h, opts) {
    opts = opts || {};
    const lean = opts.lean == null ? LEAN : opts.lean;
    const mat = new THREE_.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.4, side: THREE_.FrontSide, depthWrite: true });
    if (opts.ghost) { mat.depthTest = false; mat.depthWrite = false; mat.alphaTest = 0.05; mat.opacity = 0.32; }
    const m = new THREE_.Mesh(new THREE_.PlaneGeometry(w, h), mat);
    m.position.y = h / 2 - (opts.sink || 0);
    const grp = new THREE_.Group(); grp.add(m); grp.rotation.x = -lean;
    const root_ = new THREE_.Group(); root_.add(grp);
    root_.userData = { mat, mesh: m };
    return root_;
  }

  // ------------------------------------------------------------------ per-map scene
  const scenes = {};
  function buildScene(map, fp) {
    const sh = R(), P = TS.R25.prepare(map), T = THREE_;
    const scene = new T.Scene();
    const mapW = map.w, mapH = map.h;
    const S = { map, P, scene, mapW, mapH, fp: !!fp, ents: new Map(), winMats: [], lastSlot: -1, lastWater: -1, bills: [] };

    // ground
    S.groundTex = tex(P.dyn, { mip: true });
    const ground = new T.Mesh(new T.PlaneGeometry(mapW, mapH), new T.MeshLambertMaterial({ map: S.groundTex }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(mapW / 2, 0, mapH / 2); ground.receiveShadow = true; scene.add(ground);
    // surroundings
    const outer = new T.Mesh(new T.PlaneGeometry(900, 900), new T.MeshLambertMaterial({ color: map.indoor ? 0x2a2030 : 0x3f7d48 }));
    outer.rotation.x = -Math.PI / 2; outer.position.set(mapW / 2, -0.02, mapH / 2); scene.add(outer); S.outer = outer; outer.visible = !(map.id === 'rooftop');

    // lights
    S.amb = new T.AmbientLight(0xffffff, 0.6); scene.add(S.amb);
    S.sun = new T.DirectionalLight(0xffffff, 0.6); S.sun.castShadow = true;
    S.sun.shadow.mapSize.set(1024, 1024); const sc = S.sun.shadow.camera; sc.left = -18; sc.right = 18; sc.top = 18; sc.bottom = -18; sc.near = 1; sc.far = 90; S.sun.shadow.bias = -0.0008;
    scene.add(S.sun); scene.add(S.sun.target);

    // walls (boxes) and billboards (trees, props, doors)
    const boxGeo = {}, wallMats = {};
    const roof = sh.roofPattern(document.createElement('canvas').getContext('2d'));
    const roofTex = tex(roof.c, { repeat: [2, 2.67], nearest: true });
    const roofMat = new T.MeshLambertMaterial({ map: roofTex });
    const capMat = new T.MeshLambertMaterial({ color: 0xb79f84 });
    
    const group = new T.Group(); scene.add(group);
    S.billboards = [];
    const FPH = { shelf: 2.3, cabinet: 1.9, counter: 1.05, table: 0.85, bench: 0.55, piano: 1.15, fence: 0.95, hedge: 1.1 };
    const fpFace = (hpx, kind, win, lit, v) => {   // wall face re-proportioned for eye level (stretched vertically)
      const k = 1.45, base = sh.faceCanvas(Math.max(20, Math.round(hpx / k)), kind, win, lit, v), c = document.createElement('canvas'); c.width = 32; c.height = hpx;
      const cg = c.getContext('2d'); cg.imageSmoothingEnabled = false; cg.drawImage(base, 0, 0, 32, hpx); return c;
    };
    S.faceFn = fp ? fpFace : sh.faceCanvas;
    const addWall = (it, kindDoor) => {
      const hu = fp ? ((it.cap || it.h < 40 || kindDoor) ? 3.0 : 3.4) : Math.round(it.h * WALLK) / TILE, hpx = Math.round(hu * TILE);
      const gk = 'b' + hpx; const geo = boxGeo[gk] || (boxGeo[gk] = new T.BoxGeometry(1, hu, 1));
      const mk = (kind, win, lit) => (fp ? fpFace(hpx, kind, win, lit, it.v) : sh.faceCanvas(hpx, kind, win, lit, it.v));
      const sideMat = new T.MeshLambertMaterial({ map: tex(mk('wall', false, false), { nearest: fp, mip: fp }) });
      let front = sideMat;
      if (it.faceVisible || kindDoor) {
        const kind = (it.door || kindDoor) ? 'door' : 'wall';
        front = new T.MeshLambertMaterial({ map: tex(mk(kind, it.win, false), { nearest: fp, mip: fp }) });
        if (it.win || kind === 'door') S.winMats.push({ mat: front, h: hpx, kind, win: it.win, v: it.v, fp });
      }
      const top = it.cap ? capMat : roofMat;
      const mesh = new T.Mesh(geo, [sideMat, sideMat, top, sideMat, front, sideMat]);   // +x -x +y -y +z -z
      mesh.position.set(it.tx + 0.5, hu / 2, it.ty + 0.5); mesh.castShadow = true; mesh.receiveShadow = true;
      group.add(mesh);
      if (it.win) S.billboards.push({ glow: true, x: it.tx + 0.5, y: hu * 0.42, z: it.ty + 1 });
    };
    for (const it of P.items) {
      if (it.wall) { addWall(it, false); continue; }
      if (fp && it.doorFront) { addWall(Object.assign({}, it, { h: 40, faceVisible: true }), true); continue; }
      if (it.prop || it.lamp || it.tree || it.icon) continue;   // replaced by real 3D models (Models.js)
      let src = it.img;
      if (fp && it.img.height === 78 && it.img.width === 60) { const vv = (A().hash(it.tx || 0, it.ty || 0, 1) * 4) | 0; src = sh.treeCanvas(it.far ? ((it.cx | 0) % 4 + 4) % 4 : vv, true); }
      const key = src; if (!key) continue;
      let t = texCache[src._t3]; if (!t) { src._t3 = 't' + (++texId); t = texCache[src._t3] = tex(src); }
      const k = fp ? (it.far ? 1.15 : it.h > 60 ? 1.1 : it.lamp ? 1.9 : 1.4) : 1;
      const sc2 = (it.sc || 1) * k, wu = it.w * sc2 / TILE, hu = it.h * sc2 / TILE;
      const b = billboard(t, wu * 1.02, hu * 1.02, { sink: 0.06, lean: fp ? 0 : LEAN });
      b.position.set(it.cx / TILE, 0, it.foot / TILE); group.add(b);
      if (fp) S.bills.push(b);
      { const sd = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false })); sd.rotation.x = -Math.PI / 2; const kk = it.far || it.h > 60 ? 1.5 : it.h > 36 ? 1.1 : 0.8; sd.scale.set(Math.min(1.8, wu * 0.9) * kk * 0.7, 0.7 * kk * 0.8, 1); sd.position.set(it.cx / TILE, 0.012, it.foot / TILE - 0.02); sd.renderOrder = 1; group.add(sd); }
    }
    { const mg = TS.Models.addMap(map, T, fp ? 1 : 1.25, fp); group.add(mg); S.glowMat = mg.userData.glowMat; }
    if (!map.indoor && map.id !== 'rooftop') group.add(TS.Models.ring(map, T, fp ? 1 : 1.25, fp));
    if (fp && map.id !== 'rooftop') {   // ceilings over interior floors + a distant tree ring so the horizon is never bare
      const FL = { 'wood floor': 1, rug: 1, table: 1, counter: 1, piano: 1, bookshelf: 1, cabinet: 1, stairs: 1 };
      const roomOK = {}, nmAt = (x, y) => { const c = y >= 0 && y < map.h && x >= 0 && x < map.w ? map.rows[y][x] : null; return c && TS.Data.tiles[c] ? TS.Data.tiles[c].name : null; };
      for (let y0 = 0; y0 < map.h; y0++) for (let x0 = 0; x0 < map.w; x0++) {   // a ceiling only where the connected floor region contains real indoor flooring (not an outdoor stall)
        if (!FL[nmAt(x0, y0)] || roomOK[x0 + ',' + y0] !== undefined) continue;
        const st = [[x0, y0]], reg = [[x0, y0]], seenR = {}; seenR[x0 + ',' + y0] = 1; let indoor = false;
        while (st.length) { const [cx, cy] = st.pop(); const n0 = nmAt(cx, cy); if (n0 === 'wood floor' || n0 === 'rug') indoor = true; [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => { const nx = cx + dx, ny = cy + dy, k2 = nx + ',' + ny; if (!seenR[k2] && FL[nmAt(nx, ny)]) { seenR[k2] = 1; st.push([nx, ny]); reg.push([nx, ny]); } }); }
        reg.forEach(([rx, ry]) => { roomOK[rx + ',' + ry] = indoor; });
      }
      const pos = []; for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) { const ch = map.rows[y][x], tt = TS.Data.tiles[ch]; if (tt && FL[tt.name] && roomOK[x + ',' + y]) pos.push(x, 3.0, y, x, 3.0, y + 1, x + 1, 3.0, y + 1, x, 3.0, y, x + 1, 3.0, y + 1, x + 1, 3.0, y); }
      if (pos.length) { const cg = new T.BufferGeometry(); cg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); cg.computeVertexNormals(); const cm = new T.Mesh(cg, new T.MeshLambertMaterial({ color: 0xd8c9b0, side: T.DoubleSide })); group.add(cm); }
      if (!map.indoor) {
        const H2 = (i, j, k2) => A().hash(i, j, k2); let n = 5000;
        for (let ring = 0; ring < 3; ring++) for (let side = 0; side < 4; side++) {
          const len = (side % 2 ? mapH : mapW) + 40;
          for (let q = -20; q < len - 20; q += 2.1) {
            const j = H2(n++, ring, side), off = 9 + ring * 5 + j * 3, v = (j * 4) | 0, img = sh.treeCanvas(v, true);
            let x, z; if (side === 0) { x = q; z = -off; } else if (side === 1) { x = q; z = mapH + off; } else if (side === 2) { x = -off; z = q; } else { x = mapW + off; z = q; }
            let t = texCache[img._t3]; if (!t) { img._t3 = 't' + (++texId); t = texCache[img._t3] = tex(img); }
            const sc3 = 1.2 + j * 0.7, b = billboard(t, 1.9 * sc3, 2.4 * sc3, { sink: 0.06, lean: 0 }); b.position.set(x, 0, z); group.add(b); S.bills.push(b);
          }
        }
      }
    }
    S.lamps = P.lamps;
    return S;
  }
  let texId = 0;

  // ------------------------------------------------------------------ character sprites (cached canvases -> textures)
  const spriteTex = {};
  const SW = 96, SH = 128, SS = 2.0;
  function spriteTexture(id, dir, f, colors) {
    const key = id + '|' + dir + '|' + f + '|' + (colors ? (colors.body || '') + (colors.hair || '') : '');
    if (spriteTex[key]) return spriteTex[key];
    const c = document.createElement('canvas'); c.width = SW; c.height = SH; const g = c.getContext('2d');
    g.save(); g.scale(SS, SS); A().drawSprite(g, id, 24, 58, dir, f ? Math.asin(f / 2) / 6 : 0, { colors, noShadow: true }); g.restore();
    return (spriteTex[key] = tex(c));
  }
  const CH = 1.65, SPR_W = 1.65 * (48 / 64) * 0.75, SPR_H = 1.65, SPR_SINK = 0.05;

  function entityMesh(S, ent, key, id, dir, step, colors, wx, wz, ghost) {
    const T = THREE_;
    let e = S.ents.get(key);
    if (!e) {
      const b = billboard(spriteTexture(id, dir, 0, colors), SPR_W, SPR_H, { sink: SPR_SINK, lean: S.fp ? 0 : LEAN }); if (S.fp) b.scale.setScalar(0.82);
      const sd = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false }));
      sd.rotation.x = -Math.PI / 2; sd.scale.set(0.95, 0.6, 1); sd.renderOrder = 1;
      S.scene.add(b); S.scene.add(sd);
      e = { b, sd };
      if (ghost) { e.g = billboard(spriteTexture(id, dir, 0, colors), SPR_W, SPR_H, { sink: SPR_SINK, ghost: true }); e.g.userData.mesh.renderOrder = 50; S.scene.add(e.g); }
      S.ents.set(key, e);
    }
    e.used = true;
    const f = step ? Math.round(Math.sin(step * 6) * 2) : 0;
    const t = spriteTexture(id, dir, f, colors);
    if (e.b.userData.mat.map !== t) { e.b.userData.mat.map = t; e.b.userData.mat.needsUpdate = true; if (e.g) { e.g.userData.mat.map = t; e.g.userData.mat.needsUpdate = true; } }
    e.b.position.set(wx, 0, wz); e.sd.position.set(wx, 0.015, wz);
    if (e.g) e.g.position.set(wx, 0, wz);
    return e;
  }

  // collectibles: pulsing additive sparkles (depth-tested so walls hide them)
  let glintTex = null;
  function glintTexture() {
    if (glintTex) return glintTex;
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 30); gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.25, 'rgba(255,226,140,.65)'); gr.addColorStop(1, 'rgba(255,200,80,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    g.fillStyle = 'rgba(255,255,240,.95)'; g.beginPath(); g.moveTo(32, 2); g.lineTo(36, 28); g.lineTo(62, 32); g.lineTo(36, 36); g.lineTo(32, 62); g.lineTo(28, 36); g.lineTo(2, 32); g.lineTo(28, 28); g.closePath(); g.fill();
    glintTex = new THREE_.CanvasTexture(c); return glintTex;
  }
  function glints(S, world, fp) {
    if (!TS.Collect) return;
    const T = THREE_, vis = TS.Collect.visible(world.mapId), ids = {}; S.gl = S.gl || new Map();
    vis.forEach((it) => {
      ids[it.id] = 1; let m = S.gl.get(it.id);
      if (!m) { m = new T.Sprite(new T.SpriteMaterial({ map: glintTexture(), transparent: true, blending: T.AdditiveBlending, depthWrite: false })); S.scene.add(m); S.gl.set(it.id, m); }
      const t = world.time, s = 0.85 + 0.25 * Math.sin(t * 4 + it.y * 3 + it.x);
      m.position.set(it.x + 0.5, 0.4 + Math.sin(t * 2.2 + it.x) * 0.07, it.y + (fp ? 0.5 : 0.62)); m.scale.set(s, s, 1);
    });
    S.gl.forEach((m, id) => { if (!ids[id]) { S.scene.remove(m); S.gl.delete(id); } });
  }

  // critters: small billboards from TS.Living canvases
  const critTex = new Map();
  function critterMeshes(S, world, fp) {
    (world.critters || []).forEach((c) => {
      const img = TS.Living.sprite(c);
      let t = critTex.get(img);
      if (!t) { t = new THREE_.CanvasTexture(img); t.magFilter = t.minFilter = THREE_.LinearFilter; t.generateMipmaps = false; critTex.set(img, t); }
      let e = S.ents.get(c);
      if (!e) {
        const b = billboard(t, 1.05, 0.875, { sink: 0.1, lean: fp ? 0 : LEAN });
        const sd = new THREE_.Mesh(new THREE_.PlaneGeometry(1, 1), new THREE_.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false }));
        sd.rotation.x = -Math.PI / 2; sd.scale.set(0.6, 0.4, 1); sd.renderOrder = 1; S.scene.add(b); S.scene.add(sd);
        e = { b, sd }; S.ents.set(c, e);
      }
      e.used = true;
      if (e.b.userData.mat.map !== t) { e.b.userData.mat.map = t; e.b.userData.mat.needsUpdate = true; }
      const wz = fp ? c.y : c.y + 0.31, lift = TS.Living.lift(c);
      e.b.position.set(c.x, lift, wz); e.sd.position.set(c.x, 0.015, wz);
    });
  }

  // ------------------------------------------------------------------ frame
  const cam = { c: null, v: null };
  const SUN = [[-9, 14, 8, 0.55, 0.62], [-5, 18, 9, 0.6, 0.5], [11, 8, 6, 0.5, 0.55], [4, 14, 6, 0.3, 0.56]];   // dir x,y,z, sun strength, ambient
  const SUNCOL = [0xfff0d8, 0xffffff, 0xffb070, 0x9ab0ff];
  function hex(c) { return new THREE_.Color(c); }


  // ------------------------------------------------------------------ first-person frame
  const SUNDIR = [[1.9, 0.35], [2.6, 0.95], [4.4, 0.12], [3.3, 0.7]];   // azimuth (rad, 0 = north), elevation per slot
  const CLOUDS = []; for (let i = 0; i < 12; i++) CLOUDS.push({ az: i * 0.53 + 0.2, el: 0.3 + ((i * 37) % 11) / 20, sz: 150 + ((i * 53) % 7) * 30 });
  const STARS = []; for (let i = 0; i < 160; i++) STARS.push({ az: ((i * 2.399) % 6.283), el: 0.1 + (((i * 7919) % 997) / 997) * 1.3, b: 0.4 + ((i * 31) % 10) / 16 });
  function drawFP(world) {
    const T = THREE_, ctx = world.ctx, m = world.map; if (!m) return;
    const sh = R(), g = TS.GameState, slot = g.slot, w = g.weather(), p = world.p, fp = TS.FP;
    const S_ = sh.S_;
    const S = scenes[m.id + '|fp'] || (scenes[m.id + '|fp'] = buildScene(m, true));
    if (!cam.f) { cam.f = new T.PerspectiveCamera(68, VW / VH, 0.05, 500); cam.f.rotation.order = 'YXZ'; cam.v = cam.v || new T.Vector3(); }
    const camera = cam.f, indoor = !!m.indoor;
    const bobY = fp.moving ? Math.sin(fp.bob) * 0.035 : 0;
    camera.position.set(fp.x, 1.55 + bobY, fp.z); camera.rotation.set(fp.pitch, -fp.yaw, 0); camera.updateMatrixWorld(); camera.updateProjectionMatrix();

    // lighting / fog
    const sk = indoor ? sh.SKY_IN : sh.SKY[slot], fogCol = hex(indoor ? '#2a2030' : sk[1]);
    S.scene.fog = indoor ? new T.Fog(fogCol, 14, 60) : new T.Fog(fogCol, w === 'rain' ? 10 : 28, w === 'rain' ? 55 : 120);
    const sd = SUN[slot];
    S.sun.position.set(fp.x + sd[0] * 1.6, sd[1] * 1.6, fp.z + sd[2] * 1.6); S.sun.target.position.set(fp.x, 0, fp.z);
    S.sun.intensity = sd[3] * 1.15 * (w === 'rain' ? 0.5 : w === 'cloudy' ? 0.75 : 1) * (indoor ? 0.5 : 1); S.sun.color.set(SUNCOL[slot]);
    S.amb.intensity = sd[4] + 0.12 + (w !== 'sunny' ? 0.08 : 0) + (indoor ? 0.2 : 0); S.amb.color.set(slot === 3 ? 0xc8d0ff : 0xffffff);
    S.outer.material.color.set(indoor ? 0x2a2030 : slot === 3 ? 0x1c3a34 : slot === 2 ? 0x4a6a46 : 0x3f7d48);
    if (!S.lamp) { S.lamp = new T.PointLight(0xffd8a0, 0, 14, 1.4); S.scene.add(S.lamp); }
    S.lamp.position.set(fp.x, 1.9, fp.z); S.lamp.intensity = indoor ? 0.55 : slot >= 2 ? 0.45 : 0;
    if (S.lastSlot !== slot) { S.lastSlot = slot; const lit = slot >= 2; S.winMats.forEach((wm) => { wm.mat.map = tex(S.faceFn(wm.h, wm.kind, wm.win, lit, wm.v), { nearest: S.fp, mip: S.fp }); wm.mat.needsUpdate = true; }); }
    const wf = Math.floor(world.time * 12);
    if (S.lastWater !== wf) { S.lastWater = wf; const dg = S.P.dyn.getContext('2d'); dg.drawImage(S.P.ground, 0, 0); A().drawWater(dg, m, 0, 0, world.time); S.groundTex.needsUpdate = true; }

    // sprites face the camera (cylindrical billboards)
    const face = (b, x, z) => { b.rotation.y = Math.atan2(fp.x - x, fp.z - z); };
    S.bills.forEach((b) => face(b, b.position.x, b.position.z));
    S.ents.forEach((e) => { e.used = false; });
    world.ambient.forEach((a) => {
      const nid = (a.npc && a.npc.id) || a.id || 'villager';
      const ax = (a.rx == null || isNaN(a.rx) ? a.x : a.rx) + 0.5;
      const ay = (a.ry == null || isNaN(a.ry) ? a.y : a.ry) + 0.5;
      const col = { body: (a.npc && a.npc.color) || '#999', hair: '#4a3b2f', npcId: nid };
      const e = entityMesh(S, a, a, nid, a.dir, a.mv ? a.stepT : 0, col, ax, ay);
      face(e.b, ax, ay);
    });
    critterMeshes(S, world, true);
    world.heroines.forEach((h) => {
      const hx = (h.rx == null || isNaN(h.rx) ? h.x : h.rx) + 0.5;
      const hy = (h.ry == null || isNaN(h.ry) ? h.y : h.ry) + 0.5;
      const e = entityMesh(S, h, h, h.id, h.dir || 'down', 0, null, hx, hy);
      face(e.b, hx, hy);
    });
    S.ents.forEach((e, k) => { if (!e.used) { S.scene.remove(e.b); S.scene.remove(e.sd); if (e.g) S.scene.remove(e.g); S.ents.delete(k); } });
    glints(S, world, true);
    renderer.render(S.scene, camera);

    // projection helper for 2D overlays (null when behind the camera)
    const v = cam.v, fx = Math.sin(fp.yaw) * Math.cos(fp.pitch), fz = -Math.cos(fp.yaw) * Math.cos(fp.pitch);
    const proj3 = (wx, wy, z) => {
      const X = wx / TILE, Y = (z || 0) / TILE, Z = wy / TILE;
      const dx = X - fp.x, dz = Z - fp.z;
      if (dx * Math.sin(fp.yaw) - dz * Math.cos(fp.yaw) < 0.15) return { x: -9999, y: -9999, s: 1 };
      v.set(X, Y, Z).project(camera); const x = (v.x + 1) / 2 * VW, y = (1 - v.y) / 2 * VH;
      const dist = Math.hypot(dx, dz, 1.5 - Y);
      const ppw = (VH / 2 / Math.tan(34 * Math.PI / 180)) / Math.max(0.3, dist) / TILE;
      return { x, y, s: ppw / 1.42 };
    };
    S_.ext_proj = proj3; S_.Z = 1;

    // sky (2D) behind the GL layer
    const far = new T.Vector3(fp.x + Math.sin(fp.yaw) * 400, 0, fp.z - Math.cos(fp.yaw) * 400).project(camera);
    const hz = Math.max(-2000, Math.min(2000, (1 - far.y) / 2 * VH));
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    const gr = ctx.createLinearGradient(0, hz - 420, 0, hz + 4); gr.addColorStop(0, sk[0]); gr.addColorStop(1, sk[1]); ctx.fillStyle = gr; ctx.fillRect(0, 0, VW, VH);
    let spSun = null;
    if (!indoor) {
      const dirPt = (az, el) => { const d = new T.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)); const q = d.clone().multiplyScalar(100).add(camera.position); const rel = d.dot(new T.Vector3(fx, Math.sin(fp.pitch), fz)); if (rel < 0.05) return null; q.project(camera); return { x: (q.x + 1) / 2 * VW, y: (1 - q.y) / 2 * VH }; };
      if (slot === 3) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        for (let mw = 0; mw < 8; mw++) {
          const mwQ = dirPt(0.6 + mw * 0.4, 0.45 + Math.sin(mw * 0.6) * 0.15);
          if (mwQ) {
            const mwGrad = ctx.createRadialGradient(mwQ.x, mwQ.y, 0, mwQ.x, mwQ.y, 130);
            mwGrad.addColorStop(0, 'rgba(110,135,225,.15)'); mwGrad.addColorStop(0.5, 'rgba(155,140,240,.07)'); mwGrad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = mwGrad; ctx.fillRect(mwQ.x - 130, mwQ.y - 130, 260, 260);
          }
        }
        ctx.fillStyle = '#fff';
        STARS.forEach((st) => {
          const q = dirPt(st.az, st.el);
          if (q) { ctx.globalAlpha = st.b * (0.6 + 0.4 * Math.sin(world.time * 2 + st.az * 9)); ctx.fillRect(q.x, q.y, 1.8, 1.8); }
        });
        ctx.restore();
      }
      spSun = dirPt(SUNDIR[slot][0], SUNDIR[slot][1]);
      if (spSun && w !== 'rain') {
        const R_ = slot === 3 ? 22 : 36, glow = ctx.createRadialGradient(spSun.x, spSun.y, 0, spSun.x, spSun.y, R_ * 6);
        const c0 = slot === 3 ? '230,236,255' : slot === 2 ? '255,176,96' : '255,238,190';
        glow.addColorStop(0, 'rgba(' + c0 + ',.95)'); glow.addColorStop(0.12, 'rgba(' + c0 + ',.55)'); glow.addColorStop(1, 'rgba(' + c0 + ',0)');
        ctx.fillStyle = glow; ctx.fillRect(spSun.x - R_ * 6, spSun.y - R_ * 6, R_ * 12, R_ * 12);
        ctx.fillStyle = slot === 3 ? '#f4f2dc' : '#fffbe8'; ctx.beginPath(); ctx.arc(spSun.x, spSun.y, R_ * 0.55, 0, 7); ctx.fill();
      }
      const nc = w === 'sunny' ? 8 : 14;
      const ccHighlight = w === 'rain' ? '140,150,170' : slot === 2 ? '255,220,185' : slot === 3 ? '100,115,160' : '255,255,255';
      const ccShadow = w === 'rain' ? '90,100,120' : slot === 2 ? '195,110,145' : slot === 3 ? '45,55,85' : '205,225,245';
      for (let i = 0; i < nc; i++) {
        const c = CLOUDS[i % CLOUDS.length], q = dirPt(c.az + world.time * 0.0035, c.el);
        if (!q) continue;
        ctx.save(); ctx.translate(q.x, q.y); ctx.scale(1, 0.35); ctx.translate(-q.x, -q.y);
        const gShad = ctx.createRadialGradient(q.x, q.y + c.sz * 0.15, 0, q.x, q.y, c.sz);
        gShad.addColorStop(0, 'rgba(' + ccShadow + ',' + (w === 'sunny' ? 0.65 : 0.8) + ')'); gShad.addColorStop(1, 'rgba(' + ccShadow + ',0)');
        ctx.fillStyle = gShad; ctx.fillRect(q.x - c.sz, q.y - c.sz, c.sz * 2, c.sz * 2);
        const gLight = ctx.createRadialGradient(q.x, q.y - c.sz * 0.25, 0, q.x, q.y, c.sz * 0.85);
        gLight.addColorStop(0, 'rgba(' + ccHighlight + ',' + (w === 'sunny' ? 0.55 : 0.7) + ')'); gLight.addColorStop(1, 'rgba(' + ccHighlight + ',0)');
        ctx.fillStyle = gLight; ctx.fillRect(q.x - c.sz, q.y - c.sz, c.sz * 2, c.sz * 2);
        ctx.restore();
      }
    }
    ctx.imageSmoothingEnabled = true; ctx.drawImage(renderer.domElement, 0, 0, VW, VH);

    // Makoto Shinkai Volumetric God Rays & Atmospheric Sun Flare in FPV
    if (!indoor && slot !== 3 && w !== 'rain' && spSun) {
      ctx.save(); ctx.globalCompositeOperation = 'screen';
      const colRay = slot === 2 ? '255,185,110' : slot === 0 ? '255,230,175' : '255,248,225';
      const kRay = (w === 'sunny' ? 1 : 0.45) * (slot === 2 ? 1.15 : 0.85);
      for (let i = 0; i < 9; i++) {
        const ang = 0.5 + i * 0.18 + Math.sin(world.time * 0.12 + i * 1.3) * 0.04;
        const wd = 0.04 + ((i * 17) % 7) * 0.008;
        const a = (0.045 + 0.035 * Math.sin(world.time * 0.4 + i * 2.1)) * kRay;
        const L = 1100;
        const x1 = spSun.x + Math.cos(ang - wd) * L, y1 = spSun.y + Math.sin(ang - wd) * L;
        const x2 = spSun.x + Math.cos(ang + wd) * L, y2 = spSun.y + Math.sin(ang + wd) * L;
        const grRay = ctx.createLinearGradient(spSun.x, spSun.y, (x1 + x2) / 2, (y1 + y2) / 2);
        grRay.addColorStop(0, 'rgba(' + colRay + ',' + (a * 2.2) + ')');
        grRay.addColorStop(0.3, 'rgba(' + colRay + ',' + (a * 1.2) + ')');
        grRay.addColorStop(1, 'rgba(' + colRay + ',0)');
        ctx.fillStyle = grRay; ctx.beginPath(); ctx.moveTo(spSun.x, spSun.y); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.closePath(); ctx.fill();
      }
      if (spSun.x > -80 && spSun.x < VW + 80 && spSun.y > -80 && spSun.y < VH + 80) {
        const flareGrad = ctx.createRadialGradient(spSun.x, spSun.y, 8, spSun.x, spSun.y, 240);
        flareGrad.addColorStop(0, 'rgba(' + colRay + ',.32)'); flareGrad.addColorStop(0.4, 'rgba(' + colRay + ',.12)'); flareGrad.addColorStop(1, 'rgba(' + colRay + ',0)');
        ctx.fillStyle = flareGrad; ctx.fillRect(spSun.x - 240, spSun.y - 240, 480, 480);
      }
      ctx.restore();
    }

    // lamp pools + effects + grade
    world._lampScreen = S.lamps.map(([x, y, z]) => { const q = proj3(x, y, z * 1.9 * 0.8); const dist = Math.hypot(x / TILE - fp.x, y / TILE - fp.z); return q.x < -5000 ? [-9999, -9999, 0] : [q.x, q.y, Math.max(0.35, Math.min(2.6, 9 / Math.max(2, dist)))]; });
    sh.lifeAndMotes(ctx, world, m, slot, w);
    world._drawAtmosphere(ctx);
    sh.lightning(ctx, world, m, slot, w);
    sh.overlays(ctx, world, S.P);

    // crosshair + control hint + floating nametags + interaction prompt
    if (world.noHud) { /* clean photo frame */ } else {
      const VILLAGER_NAMES_3D = {
        gen: 'Bác ngư dân Gen', bo: 'Bác làm vườn Bo', ume: 'Cụ bà Ume', lan: 'Cô Lan Barista',
        rei: 'Game thủ Rei', pip: 'Mọt sách Pip', sora: 'Người bán dạo Sora', hana: 'Bé bán hoa Hana',
        taro: 'Nhóc Taro', mina: 'Tiểu thư Mina', ota: 'Lễ tân Ota', oka: 'Thủ thư Oka',
        hayashi: 'Quản lý Hayashi', sunbather: 'Cô gái tắm nắng', kenji: 'Người giao hàng Kenji',
        tanaka: 'Học giả Tanaka', patron: 'Khách trọ Patron'
      };
      // Floating nametags for ambient NPCs within 5.5 tiles
      world.ambient.forEach((a) => {
        const ax = (a.rx == null || isNaN(a.rx) ? a.x : a.rx) + 0.5;
        const ay = (a.ry == null || isNaN(a.ry) ? a.y : a.ry) + 0.5;
        const dx = ax - fp.x, dz = ay - fp.z, dist = Math.hypot(dx, dz);
        if (dist > 5.5) return;
        const q = proj3(ax * TILE, ay * TILE, 58);
        if (q.x < -60 || q.x > VW + 60 || q.y < 0 || q.y > VH) return;
        const nid = (a.npc && a.npc.id) || a.id || 'villager';
        const friendly = VILLAGER_NAMES_3D[nid] || (a.npc && a.npc.name) || 'Người dân';
        const label = (TS.Strings && TS.Strings.has && TS.Strings.has('villager.' + nid + '.name'))
          ? TS.Strings.get('villager.' + nid + '.name')
          : friendly;
        ctx.save();
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        const tw = ctx.measureText(label).width + 16;
        ctx.fillStyle = 'rgba(28,22,44,.82)';
        A().roundRect(ctx, q.x - tw / 2, q.y - 28, tw, 20, 6);
        ctx.fill();
        ctx.fillStyle = '#f9ede2';
        ctx.fillText(label, q.x, q.y - 14);
        ctx.restore();
      });
      // Floating nametags for heroines within 5.5 tiles
      world.heroines.forEach((h) => {
        const hx = (h.rx == null || isNaN(h.rx) ? h.x : h.rx) + 0.5;
        const hy = (h.ry == null || isNaN(h.ry) ? h.y : h.ry) + 0.5;
        const dx = hx - fp.x, dz = hy - fp.z, dist = Math.hypot(dx, dz);
        if (dist > 5.5) return;
        const q = proj3(hx * TILE, hy * TILE, 58);
        if (q.x < -60 || q.x > VW + 60 || q.y < 0 || q.y > VH) return;
        const c = TS.Data.characters[h.id];
        const label = TS.Data.t(c, 'name');
        ctx.save();
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        const tw = ctx.measureText(label).width + 16;
        ctx.fillStyle = 'rgba(28,22,44,.85)';
        A().roundRect(ctx, q.x - tw / 2, q.y - 28, tw, 20, 6);
        ctx.fill();
        ctx.fillStyle = c.color || '#fff';
        ctx.fillText(label, q.x, q.y - 14);
        if (TS.Flow.hasMarker(h.id)) {
          const b = Math.sin(world.time * 5) * 3;
          ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(q.x, q.y - 38 + b, 8, 0, 7); ctx.fill();
          ctx.strokeStyle = '#6b4a00'; ctx.lineWidth = 1.5; ctx.stroke();
          ctx.fillStyle = '#5a3a00'; ctx.font = 'bold 12px sans-serif'; ctx.textBaseline = 'middle'; ctx.fillText('!', q.x, q.y - 37 + b);
        }
        ctx.restore();
      });
      // Crosshair
      ctx.save(); ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.fillStyle = 'rgba(0,0,0,.45)';
      const hot = !!world.focus; ctx.beginPath(); ctx.arc(VW / 2, VH / 2, hot ? 6 : 2.5, 0, 7); if (!hot) { ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fill(); } else { ctx.stroke(); }
      ctx.restore();
      // Interaction Prompt Banner
      if (world.focus) {
        const lbl = world.focusLabel(world.focus);
        if (lbl) {
          ctx.save();
          ctx.font = 'bold 13px sans-serif';
          const msg = 'E · ' + lbl;
          const tw = ctx.measureText(msg).width + 36;
          ctx.fillStyle = 'rgba(28,22,44,.88)';
          A().roundRect(ctx, VW / 2 - tw / 2, VH / 2 + 24, tw, 30, 9);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,227,172,.45)';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = '#ffe3ac';
          ctx.textAlign = 'center';
          ctx.fillText(msg, VW / 2, VH / 2 + 44);
          ctx.restore();
        }
      }
      if (!world.frozen && !fp.locked && fp.hintT > 0) { ctx.save(); ctx.font = '12px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(20,16,30,.7)'; const msg = (TS.T ? TS.T('ui.hint.look', 'Click to look with the mouse  \u00b7  WASD move  \u00b7  Shift run  \u00b7  E / click interact') : 'WASD');; const wd = ctx.measureText(msg).width + 24; A().roundRect(ctx, VW / 2 - wd / 2, VH - 108, wd, 24, 10); ctx.fill(); ctx.fillStyle = '#f4efe8'; ctx.fillText(msg, VW / 2, VH - 92); ctx.restore(); }
    }
  }

  const perf = { n: 0, sum: 0 };
  function draw(world) {
    const t0 = performance.now();
    drawInner(world);
    // too slow (software WebGL)? degrade to the 2.5D renderer instead of stuttering
    perf.sum += performance.now() - t0; if (++perf.n >= 45) { const avg = perf.sum / perf.n; perf.n = 0; perf.sum = 0; if (avg > 85 && !(root.navigator && root.navigator.webdriver)) throw new Error('3D too slow (' + avg.toFixed(0) + ' ms/frame) - switching to HD-2D'); }
  }
  function drawInner(world) {
    if (!available()) throw new Error('no WebGL');
    if (TS.FP && TS.FP.active()) return drawFP(world);
    const T = THREE_, ctx = world.ctx, m = world.map; if (!m) return;
    const sh = R(), g = TS.GameState, slot = g.slot, w = g.weather(), p = world.p;
    const key = m.id; const S = scenes[key] || (scenes[key] = buildScene(m));
    const S_ = sh.S_;
    if (!cam.c) { cam.c = new T.PerspectiveCamera(FOV, VW / VH, 0.5, 600); cam.v = new T.Vector3(); }
    const camera = cam.c;

    // ---- camera target + zoom
    const px = (p.moving ? p.x + (p.fx - p.x) * p.t : p.x) + 0.5, pz = (p.moving ? p.y + (p.fy - p.y) * p.t : p.y) + 29 / TILE;
    const visW = Math.max(13, Math.min(22, S.mapW + 2)), D = visW / (2 * Math.tan(FOV * Math.PI / 360) * (VW / VH));
    const tx = S.mapW <= visW ? S.mapW / 2 : Math.max(visW / 2, Math.min(S.mapW - visW / 2, px));
    const tz = S.mapH <= 13 ? S.mapH / 2 + 0.4 : Math.max(Math.min(S.mapH / 2, 6), Math.min(Math.max(S.mapH - 4, S.mapH / 2), pz));
    camera.position.set(tx, D * Math.sin(ELEV), tz + D * Math.cos(ELEV)); camera.lookAt(tx, 0.4, tz); camera.updateMatrixWorld(); camera.updateProjectionMatrix();

    // ---- lighting / fog by slot + weather
    const indoor = !!m.indoor;
    const sk = indoor ? sh.SKY_IN : sh.SKY[slot];
    const fogCol = hex(indoor ? '#241c2a' : sk[1]);
    S.scene.fog = indoor ? new T.Fog(fogCol, 40, 120) : new T.Fog(fogCol, w === 'rain' ? 25 : 48, w === 'rain' ? 85 : 140);
    const sd = SUN[slot];
    S.sun.position.set(tx + sd[0] * 1.6, sd[1] * 1.6, tz + sd[2] * 1.6); S.sun.target.position.set(tx, 0, tz);
    S.sun.intensity = sd[3] * (w === 'rain' ? 0.5 : w === 'cloudy' ? 0.75 : 1) * (indoor ? 0.8 : 1); S.sun.color.set(SUNCOL[slot]);
    S.amb.intensity = sd[4] + (w !== 'sunny' ? 0.08 : 0); S.amb.color.set(slot === 3 ? 0xc8d0ff : 0xffffff);
    S.outer.material.color.set(indoor ? 0x2a2030 : slot === 3 ? 0x1c3a34 : slot === 2 ? 0x4a6a46 : 0x3f7d48);

    // ---- slot-dependent window glow textures
    if (S.lastSlot !== slot) {
      S.lastSlot = slot; const lit = slot >= 2;
      S.winMats.forEach((wm) => { wm.mat.map = tex(S.faceFn(wm.h, wm.kind, wm.win, lit, wm.v), { nearest: S.fp, mip: S.fp }); wm.mat.needsUpdate = true; });
    }
    // ---- animated ground (water / fountain) at ~12 Hz
    const wf = Math.floor(world.time * 12);
    if (S.lastWater !== wf) { S.lastWater = wf; const dg = S.P.dyn.getContext('2d'); dg.drawImage(S.P.ground, 0, 0); A().drawWater(dg, m, 0, 0, world.time); S.groundTex.needsUpdate = true; }

    // ---- entities
    S.ents.forEach((e) => { e.used = false; });
    world.ambient.forEach((a, i) => {
      const nid = (a.npc && a.npc.id) || a.id || 'villager';
      const ax = (a.rx == null || isNaN(a.rx) ? a.x : a.rx) + 0.5;
      const ay = (a.ry == null || isNaN(a.ry) ? a.y : a.ry) + 0.5;
      const col = { body: (a.npc && a.npc.color) || '#999', hair: '#4a3b2f', npcId: nid };
      entityMesh(S, a, a, nid, a.dir, a.mv ? a.stepT : 0, col, ax, ay + 29 / TILE + 0.02);
    });
    critterMeshes(S, world, false);
    world.heroines.forEach((h) => {
      const hx = (h.rx == null || isNaN(h.rx) ? h.x : h.rx) + 0.5;
      const hy = (h.ry == null || isNaN(h.ry) ? h.y : h.ry) + 0.5;
      entityMesh(S, h, h, h.id, h.dir, 0, null, hx, hy + 29 / TILE + 0.02);
    });
    entityMesh(S, p, 'player', 'player', p.dir, p.moving ? p.step : 0, null, px, pz + 0.02, true);
    S.ents.forEach((e, k) => { if (!e.used) { S.scene.remove(e.b); S.scene.remove(e.sd); if (e.g) S.scene.remove(e.g); S.ents.delete(k); } });

    glints(S, world, false);
    renderer.render(S.scene, camera);

    // ---- projector for the 2D overlays (screen px for a world pixel position + height)
    const v = cam.v;
    const proj3 = (wx, wy, z) => {
      v.set(wx / TILE, (z || 0) / TILE, wy / TILE).project(camera);
      const x = (v.x + 1) / 2 * VW, y = (1 - v.y) / 2 * VH;
      v.set(wx / TILE + 1, (z || 0) / TILE, wy / TILE).project(camera);
      const ppw = Math.abs((v.x + 1) / 2 * VW - x) / TILE;
      return { x, y, s: ppw / 1.42 };
    };
    S_.ext_proj = proj3; S_.Z = 1;
    // horizon for the sky: project a far ground point
    v.set(tx, 0, tz - 260).project(camera); S_.hz = Math.max(0, Math.min(VH * 0.6, (1 - v.y) / 2 * VH)); S_.ext = 0;

    // ---- composite: sky (2D) -> 3D -> effects -> grade -> overlays
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    const gr = ctx.createLinearGradient(0, 0, 0, Math.max(60, S_.hz + 20)); gr.addColorStop(0, sk[0]); gr.addColorStop(1, sk[1]); ctx.fillStyle = gr; ctx.fillRect(0, 0, VW, VH);
    if (!indoor && slot === 3) { ctx.fillStyle = '#fff'; for (let i = 0; i < 46; i++) { ctx.globalAlpha = 0.3 + 0.5 * Math.abs(Math.sin(world.time * (0.6 + A().hash(i, 3, 9)) + i)); ctx.fillRect((A().hash(i, 1, 4) * VW) | 0, (A().hash(i, 2, 4) * Math.max(10, S_.hz - 10)) | 0, 1.6, 1.6); } ctx.globalAlpha = 1; }
    sh.skyDeco(ctx, world, m, slot, w, S_.hz);
    ctx.imageSmoothingEnabled = true; ctx.drawImage(renderer.domElement, 0, 0, VW, VH);

    world._lampScreen = S.lamps.map(([x, y, z]) => { const q = proj3(x, y, z); return [q.x, q.y, q.s * 1.1]; });
    sh.lifeAndMotes(ctx, world, m, slot, w);
    sh.godRays(ctx, world, m, slot, w, S_.hz);
    world._drawAtmosphere(ctx);
    // window glows at dusk / night
    if (slot >= 2) { const gl = []; S.billboards.forEach((b) => { if (!b.glow) return; const q = proj3(b.x * TILE, b.z * TILE, b.y * TILE); gl.push({ x: q.x, y: q.y, sc: q.s * 1.42 }); }); sh.windowGlow(ctx, gl, slot); }
    sh.lightning(ctx, world, m, slot, w);
    sh.overlays(ctx, world, S.P);
  }

  TS.R3D = { draw, available, reset() { for (const k in scenes) delete scenes[k]; } };
})(typeof window !== 'undefined' ? window : globalThis);
