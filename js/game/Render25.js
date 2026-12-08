/* ============================================================================
 * Render25.js  —  "HD-2D" renderer: the flat tile map is drawn as a tilted, perspective ground plane;
 * trees, lamps, furniture, buildings (walls + roofs), characters stand up as billboards; then the
 * frame gets colour grading, bloom around lights and a tilt-shift blur (top/bottom).
 * World.js still owns all logic; this file only draws.   Toggle: Settings > Graphics (hd2d).
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;
  const TILE = 32, VW = 800, VH = 576;
  const KP = 0.00085, TILT = 0.64, AY = 345, VSC = 0.95, SPR = 1.0;
  const A = () => TS.Art;
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const rnd = (seed) => A().rng(seed);

  // ---------------------------------------------------------------- object painters (own canvases, foot at bottom centre)
  const cache = {};
  const memo = (k, fn) => cache[k] || (cache[k] = fn());

  function treeCanvas(v, hi) {
    return memo('tree' + v + (hi ? 'h' : ''), () => {
      const W = 60, H = 78, K = hi ? 3 : 1, c = mk(W * K, H * K), g = c.getContext('2d'), r = rnd(900 + v), ell = A().ell, sh = A().shade;
      if (hi) g.scale(K, K);
      const leaf = ['#4a8977', '#659e83', '#488477', '#76a08a'][v];
      if (!hi) ell(g, 32, 73, 17, 4.5, 'rgba(0,0,0,.28)');
      g.fillStyle = '#4a2f18'; g.fillRect(26, 40, 9, 34); g.fillStyle = '#6a4526'; g.fillRect(26, 40, 3, 34); g.fillStyle = '#2e1c0e'; g.fillRect(33, 40, 2, 34);
      g.fillStyle = '#4a2f18'; g.beginPath(); g.moveTo(22, 74); g.quadraticCurveTo(27, 66, 27, 60); g.lineTo(34, 60); g.quadraticCurveTo(34, 66, 40, 74); g.fill();
      for (let i = 0; i < 9; i++) { g.fillStyle = r() < 0.5 ? '#3a2412' : '#5a3a20'; g.fillRect(27 + ((r() * 7) | 0), 42 + ((r() * 24) | 0), 1, 3 + ((r() * 4) | 0)); }
      const lobes = [[30, 36, 15], [14, 30, 14], [46, 30, 14], [30, 20, 17], [20, 14, 13], [42, 14, 13], [30, 8, 12]];
      lobes.forEach(([x, y, rr]) => ell(g, x, y + 3, rr, rr, sh(leaf, -0.46)));
      lobes.forEach(([x, y, rr]) => ell(g, x, y, rr, rr, sh(leaf, -0.24)));
      [[30, 30, 12], [18, 22, 10], [42, 22, 10], [30, 13, 11], [24, 8, 8], [38, 9, 8]].forEach(([x, y, rr]) => ell(g, x - 1, y - 1, rr, rr * 0.92, leaf));
      [[22, 14, 7], [34, 10, 6], [14, 24, 5], [26, 26, 6]].forEach(([x, y, rr]) => ell(g, x, y, rr, rr * 0.8, sh(leaf, 0.24)));
      for (let i = 0; i < 70; i++) { const a = r() * 6.28, d = r() * 22, x = 30 + Math.cos(a) * d * 1.15, y = 20 + Math.sin(a) * d * 0.95; g.fillStyle = r() < 0.55 ? sh(leaf, 0.42) : sh(leaf, -0.5); if (hi) { g.beginPath(); g.ellipse(x, y, 1.6, 1.3, 0, 0, 7); g.fill(); } else g.fillRect(x | 0, y | 0, 2, 2); }
      if (v === 3) for (let i = 0; i < 12; i++) { g.fillStyle = '#ffc0d0'; g.fillRect(8 + ((r() * 44) | 0), 4 + ((r() * 34) | 0), 2, 2); }
      if (v === 1) for (let i = 0; i < 7; i++) { const x = 12 + ((r() * 36) | 0), y = 10 + ((r() * 26) | 0); ell(g, x, y, 2, 2, '#e0453a'); g.fillStyle = 'rgba(255,255,255,.7)'; g.fillRect(x - 1, y - 1, 1, 1); }
      return c;
    });
  }
  // VISUAL EDITION: seven hand-authored landmark models, generated into their
  // own transparent sprites from Canvas so they cost ZERO external requests.
  // They sit on already-solid hotspot tiles; collision logic is unchanged.
  function landmarkCanvas(kind) {
    return memo('coastal-landmark-'+kind, () => {
      const c = mk(112, 122), g = c.getContext('2d');
      g.lineJoin='round';g.lineCap='round';
      const R=(x,y,w,h,fill,r=0,stroke=null,lw=2)=>{
        g.fillStyle=fill;g.beginPath();A().roundRect(g,x,y,w,h,r);g.fill();
        if(stroke){g.strokeStyle=stroke;g.lineWidth=lw;g.stroke();}
      };
      const E=(x,y,rx,ry,fill)=>{g.fillStyle=fill;g.beginPath();g.ellipse(x,y,rx,ry,0,0,Math.PI*2);g.fill();};
      const P=(points,fill,stroke=null,w=2)=>{g.beginPath();points.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.closePath();g.fillStyle=fill;g.fill();if(stroke){g.strokeStyle=stroke;g.lineWidth=w;g.stroke()}};
      const L=(pts,col,w=2)=>{g.beginPath();pts.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.strokeStyle=col;g.lineWidth=w;g.stroke();};
      const light='#f6e1c0', brown='#76535d',shadow='#34374e';
      E(57,113,46,8,'#1e223a55');
      if(kind==='home') { // cozy bed and checked blanket
        R(17,53,78,61,'#6e5968',9,'#3c364b',4);
        R(19,64,74,41,'#f5ede2',6); R(24,65,31,24,'#fffaf1',7);
        R(23,84,66,21,'#d58e91',4);R(23,84,66,6,'#f8c6aa',2);
        for(let x=31;x<90;x+=16)L([[x,91],[x,101]],'#fff0dd77',2);
        for(let x of [24,86])R(x,103,8,11,'#4a3c50',2);
        P([[14,61],[14,38],[97,38],[97,60]],'#856e7b','#4b4455',3);
        R(18,42,75,12,'#b8a0a0',3);R(23,42,11,10,'#e4cbc3',2);
      } else if(kind==='square') { // public bulletin board
        R(20,35,75,65,'#664b53',3,'#2a2b42',3);
        R(25,39,65,52,'#d3ad89',3,'#eee0c7',2);
        R(32,47,31,37,'#f3e6ce',2); R(67,45,17,24,'#fff8ed',1);
        for(let i=0;i<4;i++)L([[37,55+i*7],[57,55+i*7]],'#ab9991',1.2);
        L([[69,51],[80,51]],'#ad8b80',2);
        E(36,46,3,3,'#e58d83'); E(83,44,3,3,'#e58d83');
        R(27,100,8,15,'#6b5056',1);R(80,100,8,15,'#6b5056',1);
        P([[17,36],[56,18],[99,36]],'#c27d75','#704e57',3);
        E(54,31,6,5,'#f7e1ba');
      } else if(kind==='beach') { // starting arch for Mira's track
        L([[17,114],[17,30]],'#c8afa0',10);L([[95,114],[95,30]],'#c8afa0',10);
        R(10,25,93,32,'#a66265',7,'#f9dfc5',4);
        R(16,31,81,20,'#e9b995',5);
        g.font='bold 12px Georgia,serif';g.fillStyle='#694252';g.textAlign='center';g.fillText('COASTAL TRACK',56,45);
        for(let i=0;i<6;i++)L([[24+i*13,88],[18+i*13,109]],'#fff2dbcc',3);
        R(12,107,18,7,'#5d6875',2);R(82,107,18,7,'#5d6875',2);
      } else if(kind==='library') { // Yuki's angled novel on a writing lectern
        R(37,70,41,9,'#6a5364',2);R(42,80,11,30,'#5a4655',2);
        R(63,80,11,30,'#5a4655',2);
        P([[15,62],[56,49],[103,62],[93,75],[56,70],[23,76]],'#8a6b71','#594755',3);
        P([[27,58],[52,46],[56,66],[28,72]],'#ffebd7','#b9aba4',2);
        P([[56,66],[58,45],[88,57],[84,72]],'#f6e5d9','#c2a9a7',2);
        for(let i=0;i<4;i++)L([[31,60+i*3],[49,54+i*3]],'#9f8d91',1);
        for(let i=0;i<4;i++)L([[64,54+i*3],[81,59+i*3]],'#9f8d91',1);
        L([[89,50],[107,74]],'#33435a',4);
      } else if(kind==='hotel') { // concierge plaque with roses
        R(29,19,59,82,'#d9c9ae',8,'#746473',4);R(35,25,47,65,'#6d7786',4,'#f8eacb',2);
        g.textAlign='center';g.fillStyle='#f9d7a2';g.font='bold 11px Georgia,serif';g.fillText('SHIOMI',58,47);
        g.font='9px Georgia,serif';g.fillText('GRAND',58,64);
        L([[55,73],[61,73]],'#f2cba9',2);
        for(let x of [15,95]){
          R(x-7,73,13,36,'#f0e2d2',3); E(x,71,15,17,'#4f8f7b');
          for(let k=0;k<5;k++){let a=k*1.256;E(x+Math.sin(a)*9,69+Math.cos(a)*8,4,4,k%2?'#f2b3a9':'#f8d5b8')}
        }
      } else if(kind==='arcade') { // claw machine for Rin's escape
        R(25,26,66,85,'#453e6a',8,'#eaa8cc',4);
        R(30,35,56,53,'#6987ac',4,'#e5d8e4',4);
        R(30,26,56,13,'#c87db2',4);g.fillStyle='#fff0dc';g.font='bold 11px sans-serif';g.textAlign='center';g.fillText('PRIZES',58,36);
        L([[58,39],[58,56]],'#ede9d9',3);L([[58,56],[47,68],[53,73]],'#e7d7c7',3);L([[58,56],[69,68],[62,73]],'#e7d7c7',3);
        E(57,74,14,10,'#c9bec9');E(50,71,4,5,'#a1a0b1');E(64,71,4,5,'#a1a0b1');E(56,78,2,2,'#594a61');
        R(34,94,48,11,'#dba8b1',4);E(53,100,5,5,'#fff3dc');
      } else if(kind==='rooftop') { // antique brass telescope
        P([[45,55],[58,55],[73,105],[65,105]],'#9c8379');P([[45,55],[57,55],[36,106],[26,106]],'#9c8379');
        R(44,63,28,9,'#9d887e',3);L([[56,66],[56,99]],'#6f6572',5);
        g.save();g.translate(56,49);g.rotate(-.29);R(-35,-12,77,24,'#63788d',7,'#e4c59d',3);R(-43,-14,14,28,'#263f57',4,'#e9d5ae',3);R(35,-13,10,26,'#f3cf90',3);g.restore();
        R(49,96,15,15,'#56495b',3);E(57,107,26,5,'#526271');
      } else if(kind==='cafe') {
        R(28,50,56,58,'#8e593e',5,'#e8c898',3);R(34,58,44,22,'#362a28',2);E(44,69,4,4,'#e2a44a');E(68,69,4,4,'#e2a44a');R(46,92,20,16,'#f5f5f5',2);E(56,42,12,8,'rgba(255,255,255,.6)');L([[56,34],[56,22]],'rgba(240,240,240,.5)',2);
      } else if(kind==='shrine') {
        R(24,30,64,78,'#c73828',4,'#261b1a',3);R(28,38,56,42,'#8c2218',2);L([[20,38],[92,38]],'#f4dfb6',6);for(let i=0;i<4;i++)L([[32+i*16,38],[32+i*16,56]],'#fff5e0',3);E(56,62,8,8,'#ffd700');L([[56,70],[56,102]],'#d03020',4);
      } else if(kind==='riverside') {
        R(40,40,32,70,'#6d503b',4,'#3d281c',3);R(48,22,16,20,'#26262e',2);E(56,32,6,6,'#ffe494');L([[30,80],[82,80]],'#8b684c',5);
      } else if(kind==='city') {
        R(32,25,48,85,'#252033',4,'#ff2d6d',3);R(36,32,40,22,'#1b1626',2);g.fillStyle='#fff0f8';g.font='bold 9px sans-serif';g.textAlign='center';g.fillText('GINZA',56,46);E(56,74,10,10,'#2de2e6');
      }
      return c;
    });
  }

  function lampCanvas() {
    return memo('lamp', () => {
      const c = mk(34, 76), g = c.getContext('2d'), ell = A().ell;
      ell(g, 17, 72, 9, 3, 'rgba(0,0,0,.3)');
      g.fillStyle = '#26262e'; g.fillRect(13, 70, 8, 4); g.fillRect(14, 66, 6, 4); g.fillRect(15.5, 22, 3, 46);
      g.fillStyle = '#4a4a56'; g.fillRect(15.5, 22, 1, 46);
      g.strokeStyle = '#26262e'; g.lineWidth = 2; g.beginPath(); g.moveTo(17, 30); g.quadraticCurveTo(5, 28, 4, 20); g.moveTo(17, 30); g.quadraticCurveTo(29, 28, 30, 20); g.stroke();
      [[17, 12, 1.0], [4, 15, 0.8], [30, 15, 0.8]].forEach(([x, y, k]) => {
        g.fillStyle = '#26262e'; g.fillRect(x - 5 * k, y - 8 * k, 10 * k, 3 * k); g.fillRect(x - 3 * k, y - 11 * k, 6 * k, 3 * k);
        g.fillStyle = '#ffe9a8'; A().ell(g, x, y, 4.2 * k, 6 * k, '#ffe08a'); g.fillStyle = '#fff6d0'; g.fillRect(x - 1.5 * k, y - 4 * k, 3 * k, 6 * k);
        g.fillStyle = '#26262e'; g.fillRect(x - 4 * k, y + 5 * k, 8 * k, 2 * k);
      });
      return c;
    });
  }
  /** wall face texture: kind 'wall' | 'door'; h pixels tall; lit = windows glow */
  function faceCanvas(h, kind, win, lit, v) {
    return memo('face' + h + kind + win + lit + v, () => {
      const c = mk(32, h), g = c.getContext('2d'), r = rnd(31 * v + h + (win ? 5 : 0)), sh = A().shade;
      const base = ['#9a6c52', '#94684f', '#a0735a', '#8f634c'][v];
      g.fillStyle = sh(base, -0.42); g.fillRect(0, 0, 32, h);   // mortar (joints must never be transparent)
      for (let y = 0; y < h; y += 6) {
        for (let x = -((y / 6) % 2) * 8; x < 32; x += 16) {
          const col = sh(base, (r() - 0.5) * 0.16); g.fillStyle = col; g.fillRect(Math.max(0, x) + 1, y + 1, Math.min(32, x + 16) - Math.max(0, x) - 1, 5);
          g.fillStyle = sh(col, 0.15); g.fillRect(Math.max(0, x) + 1, y + 1, Math.min(32, x + 16) - Math.max(0, x) - 1, 1);
        }
        g.fillStyle = sh(base, -0.42); g.fillRect(0, y, 32, 1);
      }
      g.fillStyle = 'rgba(0,0,0,.26)'; g.fillRect(0, 0, 32, 6); g.fillStyle = '#5a3a30'; g.fillRect(0, 0, 32, 3); g.fillStyle = '#7a5144'; g.fillRect(0, 3, 32, 1);   // eave
      if (h > 20) { g.fillStyle = '#7a7a86'; g.fillRect(0, h - 6, 32, 6); g.fillStyle = '#9a9aa6'; g.fillRect(0, h - 6, 32, 1); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, h - 3, 32, 3); }
      if (kind === 'door') {
        g.fillStyle = '#3a2210'; g.fillRect(5, h - 34, 22, 34); g.fillStyle = '#8a5428'; g.fillRect(7, h - 32, 18, 32);
        for (let i = 0; i < 3; i++) { g.fillStyle = i % 2 ? '#7c4a22' : '#945c30'; g.fillRect(7 + i * 6, h - 32, 6, 32); g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(7 + i * 6, h - 32, 1, 32); }
        g.fillStyle = '#e8f2ff'; A().ell(g, 16, h - 24, 6, 4.5, '#cfe6ff'); g.fillStyle = lit ? '#ffd27a' : '#9cc4ea'; g.fillRect(11, h - 26, 10, 5); g.fillStyle = '#3a2210'; g.fillRect(15.5, h - 28, 1, 8);
        g.fillStyle = '#ffd860'; A().ell(g, 22, h - 14, 1.7, 1.7, '#ffd860'); g.fillStyle = '#6a6a76'; g.fillRect(3, h - 3, 26, 3);
        g.fillStyle = '#c04a4a'; g.beginPath(); g.moveTo(3, h - 34); g.lineTo(29, h - 34); g.lineTo(27, h - 40); g.lineTo(5, h - 40); g.closePath(); g.fill();   // awning
        g.fillStyle = 'rgba(255,255,255,.35)'; for (let i = 0; i < 4; i++) g.fillRect(6 + i * 6, h - 40, 3, 6);
      } else if (win && h > 30) {
        g.fillStyle = '#2e1c14'; g.fillRect(5, 11, 22, 21); g.fillStyle = lit ? '#ffcf6a' : '#8fb8e0';
        const gr = g.createLinearGradient(0, 13, 0, 30); gr.addColorStop(0, lit ? '#ffe9a0' : '#cfe8ff'); gr.addColorStop(1, lit ? '#e8902a' : '#5f93c4'); g.fillStyle = gr; g.fillRect(7, 13, 18, 17);
        g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.moveTo(8, 14); g.lineTo(15, 14); g.lineTo(8, 24); g.closePath(); g.fill();
        g.fillStyle = '#2e1c14'; g.fillRect(15, 13, 2, 17); g.fillRect(7, 20, 18, 2); g.fillStyle = '#6a4a36'; g.fillRect(3, 31, 26, 3); g.fillStyle = '#c04a60'; g.fillRect(6, 33, 4, 2); g.fillStyle = '#e8c860'; g.fillRect(12, 33, 3, 2);
      }
      const edge = g.createLinearGradient(0, 0, 0, h); edge.addColorStop(0, 'rgba(0,0,0,.18)'); edge.addColorStop(1, 'rgba(0,0,0,.05)'); g.fillStyle = edge; g.fillRect(0, 0, 32, h);
      return c;
    });
  }
  function roofPattern(ctx) {
    return memo('roofpat', () => {
      const c = mk(16, 12), g = c.getContext('2d'); g.fillStyle = '#6b463a'; g.fillRect(0, 0, 16, 12);
      for (let row = 0; row < 2; row++) for (let i = -1; i < 3; i++) { const x = i * 8 + (row ? 4 : 0) , y = row * 6; g.fillStyle = row ? '#5e3c32' : '#7a5144'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 8, y); g.lineTo(x + 8, y + 4); g.quadraticCurveTo(x + 4, y + 7.5, x, y + 4); g.closePath(); g.fill(); g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 0.8; g.stroke(); g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(x + 1, y + 0.5, 6, 1); }
      return { c, p: ctx.createPattern(c, 'repeat') };
    });
  }
  function stretch(src, w, h) { const c = mk(w, h), g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.drawImage(src, 0, 0, w, h); return c; }

  // ---------------------------------------------------------------- per-map preparation
  const prep = {};
  function nameAt(map, x, y) { const ch = y >= 0 && y < map.h && x >= 0 && x < map.w ? map.rows[y][x] : null; return ch && TS.Data.tiles[ch] ? TS.Data.tiles[ch].name : null; }
  const FLOORS = { 'wood floor': 1, rug: 1, table: 1, counter: 1, piano: 1 };
  function prepare(map) {
    if (prep[map.id]) return prep[map.id];
    const P = { ground: A().mapLayer(map, { ground: true }), items: [], lamps: [], mw: map.w * TILE, mh: map.h * TILE };
    P.dyn = mk(P.mw, P.mh);
    for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) {
      const ch = map.rows[y][x], T = TS.Data.tiles[ch]; if (!T) continue;
      const v = (A().hash(x, y, 1) * 4) | 0, cx = x * TILE + 16, foot = y * TILE + 29;
      const item = (img, key, extra) => P.items.push(Object.assign({ img, w: img.width, h: img.height, cx, foot, key, tx: x, ty: y }, extra || {}));
      if (T.deco === 'tree') item(treeCanvas(v), foot + 1, { sc: 1.0, tree: true });
      else if (T.deco === 'lamp') { item(lampCanvas(), foot, { sc: 1.0, lamp: true }); P.lamps.push([cx, foot, 54]); }
      else if (T.deco === 'fence' || T.name === 'hedge' || T.name === 'bench' || T.name === 'piano' || T.name === 'counter' || T.name === 'table') item(A().tileCanvas(ch, v), foot, { prop: T.deco === 'fence' ? 'fence' : T.name });
      else if (T.deco === 'shelf') item(stretch(A().tileCanvas(ch, v), 32, 46), foot, { prop: 'shelf' });
      else if (T.deco === 'cabinet') item(stretch(A().tileCanvas(ch, v), 32, 42), foot, { prop: 'cabinet' });
      else if (T.name === 'wall' || T.deco === 'door') {
        const nm = (dx, dy) => nameAt(map, x + dx, y + dy), S = nm(0, 1), N = nm(0, -1), isW = (n) => n === 'wall' || n === 'door';
        const northIn = !!FLOORS[N], southIn = !!FLOORS[S], front = S === null || (northIn && !southIn);
        if (T.deco === 'door' && front) { P.items.push({ img: faceCanvas(40, 'door', false, false, v), w: 32, h: 40, cx, foot: y * TILE + 31, key: y * TILE + 31, tx: x, ty: y, sc: 1, doorFront: true, v }); continue; }
        let inter = false; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (FLOORS[nm(dx, dy)]) inter = true;
        const h = front ? 14 : (inter ? 36 : 46);
        const win = !front && T.name === 'wall' && x % 3 === 1 && isW(nm(-1, 0)) && isW(nm(1, 0)) && isW(nm(0, -1));
        P.items.push({ wall: true, cap: inter, tx: x, ty: y, h, door: T.deco === 'door', win, v, faceVisible: !isW(S) || S === null, key: T.deco === 'door' ? y * TILE + 5 : (y + 1) * TILE + 0.5 });
      }
    }
    if (!map.indoor && map.id !== 'rooftop') {   // distant woodland beyond the map so the world has no visible edge
      const H2 = (i, j, k) => A().hash(i, j, k), EX = 230, W = P.mw, Hh = P.mh;
      const add = (x, y, i) => { const v = (H2(i, 7, 3) * 4) | 0, img = treeCanvas(v); P.items.push({ img, w: img.width, h: img.height, cx: x, foot: y, key: y + 1, sc: 0.9 + H2(i, 2, 8) * 0.5, far: true }); };
      let n = 0;
      for (let row = 0; row < 3; row++) for (let x = -360; x < W + 360; x += 88) add(x + H2(n, row, 1) * 40, -EX + 20 + row * 38 + H2(n++, row, 2) * 20, n);
      for (let y = 0; y < Hh + 60; y += 84) { for (let c = 0; c < 2; c++) { add(-30 - c * 52 - H2(n, c, 4) * 24, y + H2(n++, c, 5) * 30, n); add(W + 30 + c * 52 + H2(n, c, 6) * 24, y + H2(n++, c, 7) * 30, n); } }
    }
    ((TS.Data.decor || {})[map.id] || []).forEach((d) => {   // flat / 2.5D fallback: solid scenery shows as an icon so nothing blocks invisibly
      if (!d.solid || !TS.Models) return;
      const w = d.w || 1, h = d.h || 1, x0 = Math.round(d.x - w / 2), y0 = Math.round(d.y - h / 2);
      for (let yy = y0; yy < y0 + h; yy++) for (let xx = x0; xx < x0 + w; xx++) {
        const c = mk(32, 32), g = c.getContext('2d'); g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.ellipse(16, 26, 12, 5, 0, 0, 7); g.fill(); g.font = '24px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(TS.Models.icon(d.m), 16, 26);
        P.items.push({ img: c, w: 32, h: 32, cx: xx * TILE + 16, foot: yy * TILE + 29, key: yy * TILE + 29, tx: xx, ty: yy, sc: 1, icon: true });
      }
    });
    // Landmark identities: each is anchored to an existing (usually solid)
    // hotspot. This adds detail without modifying passability or schedules.
    if (map.hotspots) {
      const anchors = {home:'bed',square:'notice',beach:'track_start',library:'reading_table',hotel:'concierge_desk',arcade:'prize_counter',rooftop:'telescope',cafe:'order_coffee',shrine:'pray',riverside:'fish_river',city:'sign_square'};
      const hotspot = map.hotspots.find(h=>h.id===anchors[map.id]);
      if(hotspot){
        const image=landmarkCanvas(map.id);
        const cx=(hotspot.x+(hotspot.w||1)*0.5)*TILE;
        const foot=(hotspot.y+1)*TILE+2;
        P.items.push({img:image,w:image.width,h:image.height,cx,foot,key:foot-1,sc:map.id==='home'?0.72:0.76,landmark:true});
      }
      P.hotspots = map.hotspots;
    }
    return (prep[map.id] = P);
  }

  // ---------------------------------------------------------------- projection
  const S_ = { Z: 0.86, camX: 0, camY: 0, ext: 0 };
  const horizonY = () => (S_.hz != null ? S_.hz : Math.max(0, proj(0, -S_.ext).y));
  function proj(wx, wy, z) {
    if (S_.ext_proj) return S_.ext_proj(wx, wy, z);
    const d = wy - S_.camY, s = Math.max(0.3, 1 + KP * d);
    return { x: VW / 2 + S_.Z * (wx - S_.camX) * s, y: AY + S_.Z * TILT * (d + KP * d * d / 2) - (z || 0) * S_.Z * s * VSC, s };
  }
  function invD(sy) { const u = (sy - AY) / (S_.Z * TILT), q = 1 + 2 * KP * u; return q <= 0 ? -1e9 : (-1 + Math.sqrt(q)) / KP; }

  // ---------------------------------------------------------------- backdrop
  const SKY = [['#8fbac5', '#f6dcc0'], ['#7ab6d1', '#d9e9df'], ['#756a93', '#f3ad8b'], ['#1d2851', '#555475']];
  const SKY_IN = ['#3b2f3a', '#261e2a'];
  function backdrop(ctx, world, m, slot, w) {
    const indoor = !!m.indoor;
    const top = horizonY();
    const gr = ctx.createLinearGradient(0, 0, 0, Math.max(60, Math.min(VH, top + 40)));
    const sk = indoor ? SKY_IN : SKY[slot];
    gr.addColorStop(0, sk[0]); gr.addColorStop(1, sk[1]);
    ctx.fillStyle = gr; ctx.fillRect(0, 0, VW, VH);
    if (!indoor && slot === 3) { ctx.fillStyle = '#fff'; for (let i = 0; i < 46; i++) { const r = A().hash(i, 3, 9); ctx.globalAlpha = 0.35 + 0.5 * Math.abs(Math.sin(world.time * (0.6 + r) + i)); ctx.fillRect((A().hash(i, 1, 4) * VW) | 0, (A().hash(i, 2, 4) * Math.max(10, top - 20)) | 0, 1.6, 1.6); } ctx.globalAlpha = 1; A().ell(ctx, VW * 0.8, 40, 22, 22, '#f4f2d8'); A().ell(ctx, VW * 0.8 + 6, 36, 20, 20, SKY[3][0]); }
    if (!indoor && slot === 2) { ctx.fillStyle = 'rgba(255,200,110,.5)'; A().ell(ctx, VW * 0.18, top - 4, 150, 46, 'rgba(255,200,110,.35)'); }
    if (!indoor && w === 'rain') { ctx.fillStyle = 'rgba(70,86,110,.6)'; ctx.fillRect(0, 0, VW, VH); }
    // surrounding ground / forest so the world does not float in the void
    const far = indoor ? '#2e2431' : (slot === 3 ? '#122a28' : slot === 2 ? '#3a4a3a' : '#3f7a48');
    const fg = ctx.createLinearGradient(0, top - 30, 0, VH); fg.addColorStop(0, indoor ? '#271e2b' : '#2c5a38'); fg.addColorStop(1, far);
    ctx.fillStyle = fg; ctx.fillRect(0, Math.max(0, top - 6), VW, VH);
    if (!indoor) {   // silhouette tree line (two layers, mild parallax)
      for (let layer = 0; layer < 2; layer++) {
        const yb = top - 4 - layer * 10, off = -S_.camX * (0.12 + layer * 0.05), col = layer ? '#17402f' : '#10301f';
        ctx.fillStyle = col;
        for (let x = -60; x < VW + 60; x += 26) { const hh = 22 + A().hash(x | 0, layer, 5) * 26, wx = x + (off % 26) + (layer ? 13 : 0); A().ell(ctx, wx, yb - hh * 0.35, 20, hh * 0.7, col); }
        ctx.fillRect(0, yb, VW, 10);
      }
    }
  }


  // ---------------------------------------------------------------- atmosphere effects
  const H = (a, b, c) => A().hash(a, b, c || 0);
  const splashes = [], petals = [], flies = [], fireflies = [], steamPuffs = [], seaSpray = [];
  for (let i = 0; i < 28; i++) petals.push({ x: Math.random() * VW, y: Math.random() * VH, r: Math.random() * 6.28, v: 14 + Math.random() * 22, ph: Math.random() * 6.28, hue: Math.random() < 0.7 });
  for (let i = 0; i < 5; i++) flies.push({ ph: Math.random() * 100, cx: 100 + Math.random() * 600, cy: 280 + Math.random() * 200, hue: ['#ffd24a', '#ff8ab0', '#9ad8ff', '#ffffff', '#ffb05a'][i] });
  for (let i = 0; i < 24; i++) fireflies.push({ x: Math.random() * VW, y: 150 + Math.random() * (VH - 200), ph: Math.random() * 6.28, sp: 8 + Math.random() * 12, sz: 1.5 + Math.random() * 1.5 });
  for (let i = 0; i < 16; i++) steamPuffs.push({ x: 200 + Math.random() * 400, y: 200 + Math.random() * 250, vy: 18 + Math.random() * 16, ph: Math.random() * 6.28, sz: 4 + Math.random() * 6 });
  for (let i = 0; i < 22; i++) seaSpray.push({ x: Math.random() * VW, y: 250 + Math.random() * (VH - 270), ph: Math.random() * 6.28, vx: 15 + Math.random() * 25, vy: -(8 + Math.random() * 14) });
  let nextFlash = 14, flash = 0;
  const sunPos = (slot, top) => [[VW * 0.16, top + 6, 54], [VW * 0.74, Math.max(30, top * 0.2), 44], [VW * 0.2, top - 2, 70], [VW * 0.8, 44, 0]][slot];

  function skyDeco(ctx, world, m, slot, w, top) {
    if (m.indoor) return;
    const t = world.time, cloudy = w !== 'sunny', rainy = w === 'rain';
    const sp = sunPos(slot, top);
    // sun / moon glow
    if (slot < 3 && w !== 'rain') {
      ctx.save(); ctx.globalCompositeOperation = 'screen';
      const gr = ctx.createRadialGradient(sp[0], sp[1], 0, sp[0], sp[1], 260); const col = slot === 2 ? '255,150,70' : slot === 0 ? '255,214,150' : '255,244,214';
      gr.addColorStop(0, 'rgba(' + col + ',' + (cloudy ? 0.35 : 0.8) + ')'); gr.addColorStop(0.12, 'rgba(' + col + ',' + (cloudy ? 0.2 : 0.45) + ')'); gr.addColorStop(1, 'rgba(' + col + ',0)'); ctx.fillStyle = gr; ctx.fillRect(0, 0, VW, Math.max(80, top + 120));
      if (!cloudy) { ctx.fillStyle = slot === 2 ? '#ffd7a0' : '#fffbe8'; ctx.beginPath(); ctx.arc(sp[0], sp[1], slot === 2 ? 30 : 19, 0, 7); ctx.fill(); }
      ctx.restore();
    }
    if (slot === 3) {   // moon halo
      ctx.save(); ctx.globalCompositeOperation = 'screen'; const gr = ctx.createRadialGradient(VW * 0.8, 40, 0, VW * 0.8, 40, 160); gr.addColorStop(0, 'rgba(200,215,255,.55)'); gr.addColorStop(1, 'rgba(200,215,255,0)'); ctx.fillStyle = gr; ctx.fillRect(VW * 0.5, 0, VW * 0.5, 220); ctx.restore();
    }
    // drifting clouds (parallax with the camera)
    const n = rainy ? 16 : cloudy ? 12 : 6, tint = slot === 2 ? ['255,196,150', '210,110,110'] : slot === 3 ? ['90,100,160', '40,46,100'] : rainy || cloudy ? ['196,202,214', '120,128,150'] : ['255,255,255', '200,214,236'];
    for (let i = 0; i < n; i++) {
      const sp2 = 3 + H(i, 1, 2) * 5, x = ((H(i, 2, 3) * (VW + 500) + t * sp2 - S_.camX * 0.05) % (VW + 500) + (VW + 500)) % (VW + 500) - 250, y = 18 + H(i, 3, 4) * Math.max(40, top - 20) * 0.85, sc = 0.7 + H(i, 4, 5) * 1.0;
      const a = (rainy ? 0.85 : cloudy ? 0.62 : 0.5) * (slot === 3 ? 0.45 : 1);
      for (let k = 0; k < 6; k++) {
        const cx = x + (k - 2.5) * 34 * sc, cy = y + Math.sin(k * 1.7 + i) * 7 * sc, rx = (46 + H(i, k, 7) * 22) * sc, ry = (16 + H(i, k, 8) * 8) * sc;
        const gr = ctx.createRadialGradient(cx, cy - ry * 0.3, 2, cx, cy, rx); gr.addColorStop(0, 'rgba(' + tint[0] + ',' + a + ')'); gr.addColorStop(0.6, 'rgba(' + tint[1] + ',' + a * 0.5 + ')'); gr.addColorStop(1, 'rgba(' + tint[1] + ',0)');
        ctx.fillStyle = gr; ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, 7); ctx.fill();
      }
    }
    // birds in clear daylight
    if ((slot === 0 || slot === 1) && w === 'sunny') {
      ctx.strokeStyle = 'rgba(30,36,50,.7)'; ctx.lineWidth = 1.4;
      for (let i = 0; i < 4; i++) { const x = ((t * (26 + i * 4) + i * 190) % (VW + 120)) - 60, y = 60 + i * 14 + Math.sin(t * 0.8 + i) * 8, f = Math.sin(t * 9 + i * 2) * 3.2; ctx.beginPath(); ctx.moveTo(x - 7, y - f); ctx.quadraticCurveTo(x - 3, y - 3 - f * 0.3, x, y); ctx.quadraticCurveTo(x + 3, y - 3 - f * 0.3, x + 7, y - f); ctx.stroke(); }
    }
  }

  function cloudShadows(ctx, world, m, slot, w, Pm) {
    if (m.indoor || slot === 3 || w === 'rain') return;
    ctx.save(); ctx.globalCompositeOperation = 'multiply';
    const t = world.time, k = w === 'cloudy' ? 0.28 : 0.2;
    for (let i = 0; i < 4; i++) {
      const wx = ((t * (14 + i * 3) + i * 520) % (Pm.mw + 800)) - 400, wy = H(i, 9, 1) * Pm.mh, q = proj(wx, wy), rx = (170 + H(i, 5, 5) * 90) * q.s * S_.Z, ry = rx * 0.34;
      const gr = ctx.createRadialGradient(q.x, q.y, 4, q.x, q.y, rx); gr.addColorStop(0, 'rgba(70,86,120,' + (1 - k) + ')'); gr.addColorStop(1, 'rgba(255,255,255,1)');
      ctx.save(); ctx.translate(q.x, q.y); ctx.scale(1, ry / rx); ctx.translate(-q.x, -q.y); ctx.fillStyle = gr; ctx.fillRect(q.x - rx, q.y - rx, rx * 2, rx * 2); ctx.restore();
    }
    ctx.restore();
  }

  function godRays(ctx, world, m, slot, w, top) {
    if (m.indoor || slot === 3 || w === 'rain') return;
    const sp = sunPos(slot, top), t = world.time, k = (w === 'sunny' ? 1 : 0.45) * (slot === 2 ? 1.1 : 0.8);
    ctx.save(); ctx.globalCompositeOperation = 'screen';
    const col = slot === 2 ? '255,170,90' : slot === 0 ? '255,224,170' : '255,244,214';
    for (let i = 0; i < 7; i++) {
      const ang = 0.55 + i * 0.17 + Math.sin(t * 0.1 + i) * 0.03, wd = 0.045 + H(i, 1, 1) * 0.04, a = (0.05 + 0.04 * Math.sin(t * 0.35 + i * 1.7)) * k;
      const L = 900, x1 = sp[0] + Math.cos(ang - wd) * L, y1 = sp[1] + Math.sin(ang - wd) * L, x2 = sp[0] + Math.cos(ang + wd) * L, y2 = sp[1] + Math.sin(ang + wd) * L;
      const gr = ctx.createLinearGradient(sp[0], sp[1], (x1 + x2) / 2, (y1 + y2) / 2); gr.addColorStop(0, 'rgba(' + col + ',' + a * 1.6 + ')'); gr.addColorStop(1, 'rgba(' + col + ',0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(sp[0], sp[1]); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  function fogBands(ctx, world, m, slot, w) {
    if (m.indoor) return;
    const k = w === 'rain' ? 0.34 : w === 'cloudy' ? 0.22 : slot === 0 ? 0.2 : slot === 3 ? 0.16 : slot === 2 ? 0.1 : 0.05;
    if (k <= 0.05) return;
    const hz = horizonY(), t = world.time, col = slot === 3 ? '120,130,190' : slot === 2 ? '255,190,160' : slot === 0 ? '255,236,214' : '220,228,240';
    ctx.save();
    for (let i = 0; i < 5; i++) {
      const x = ((t * (6 + i * 2) + i * 240) % (VW + 600)) - 300, y = hz + 24 + i * 34 + Math.sin(t * 0.3 + i) * 6, rx = 260 + i * 40, ry = 26 + i * 6;
      const gr = ctx.createRadialGradient(x, y, 4, x, y, rx); gr.addColorStop(0, 'rgba(' + col + ',' + k + ')'); gr.addColorStop(1, 'rgba(' + col + ',0)');
      ctx.save(); ctx.translate(x, y); ctx.scale(1, ry / rx); ctx.translate(-x, -y); ctx.fillStyle = gr; ctx.fillRect(x - rx, y - rx, rx * 2, rx * 2); ctx.restore();
    }
    ctx.restore();
  }

  function groundWeather(ctx, world, m, slot, w, Pm) {
    if (m.indoor) return;
    const dt = 1 / 60, hz = horizonY();
    if (w === 'rain') {
      // wet-look: darker, glossy ground
      ctx.save(); ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = 'rgba(176,188,212,1)'; ctx.fillRect(0, hz, VW, VH - hz); ctx.restore();
      // sky-coloured sheen that grows toward the horizon
      ctx.save(); ctx.globalCompositeOperation = 'screen'; const g2 = ctx.createLinearGradient(0, hz, 0, VH); g2.addColorStop(0, 'rgba(150,170,210,.22)'); g2.addColorStop(1, 'rgba(150,170,210,.03)'); ctx.fillStyle = g2; ctx.fillRect(0, hz, VW, VH - hz); ctx.restore();
      for (let i = 0; i < 3; i++) splashes.push({ x: Math.random() * VW, y: hz + 40 + Math.random() * (VH - hz - 40), a: 0 });
      ctx.save(); ctx.strokeStyle = 'rgba(220,235,255,.7)'; ctx.lineWidth = 1;
      for (let i = splashes.length - 1; i >= 0; i--) { const sp = splashes[i]; sp.a += dt * 2.2; if (sp.a >= 1) { splashes.splice(i, 1); continue; } ctx.globalAlpha = (1 - sp.a) * 0.7; ctx.beginPath(); ctx.ellipse(sp.x, sp.y, 2 + sp.a * 9, 1 + sp.a * 3.2, 0, 0, 7); ctx.stroke(); }
      ctx.restore();
    }
  }

  function lifeAndMotes(ctx, world, m, slot, w) {
    const t = world.time, dt = 1 / 60, mid = m.id;
    ctx.save();
    if (m.indoor) {
      ctx.globalCompositeOperation = 'lighter';
      const moteCount = mid === 'library' ? 24 : mid === 'cafe' ? 18 : 14;
      for (let i = 0; i < moteCount; i++) {
        const q = parts[i % parts.length], x = (q.x + Math.sin(t * 0.3 + q.ph) * 30 + t * 4) % VW, y = (q.y + Math.sin(t * 0.5 + q.ph) * 20) % VH;
        const alpha = 0.18 + 0.22 * Math.abs(Math.sin(t * 1.2 + q.ph));
        ctx.fillStyle = mid === 'cafe' ? 'rgba(255,225,180,' + alpha + ')' : 'rgba(255,240,200,' + alpha + ')';
        ctx.beginPath(); ctx.arc(x, y, 1.2, 0, 7); ctx.fill();
      }
      if (mid === 'cafe') {
        for (const s of steamPuffs) {
          s.y -= s.vy * dt; s.x += Math.sin(t * 1.5 + s.ph) * 12 * dt;
          if (s.y < 120) { s.y = 380 + Math.random() * 60; s.x = 240 + Math.random() * 320; }
          const life = Math.max(0, Math.min(1, (380 - s.y) / 220)), rad = s.sz * (1 + (1 - life) * 1.5);
          const sGrad = ctx.createRadialGradient(s.x, s.y, 1, s.x, s.y, rad);
          sGrad.addColorStop(0, 'rgba(255,245,235,' + (0.16 * life) + ')'); sGrad.addColorStop(1, 'rgba(255,245,235,0)');
          ctx.fillStyle = sGrad; ctx.beginPath(); ctx.arc(s.x, s.y, rad, 0, 7); ctx.fill();
        }
      }
      ctx.restore(); return;
    }
    const hasSakura = (mid === 'shrine' || mid === 'riverside' || mid === 'square' || mid === 'city');
    if (w !== 'rain' && (slot <= 2 || hasSakura)) {
      const petalIntensity = hasSakura ? 1.0 : 0.45;
      const petalColor = slot === 2 ? 'rgba(255,180,185,' : 'rgba(255,210,225,';
      for (const p of petals) {
        p.y += p.v * dt; p.x += (Math.sin(t * 0.8 + p.ph) * 22 + 18) * dt; p.r += dt * 2.2;
        if (p.y > VH + 10) { p.y = -10; p.x = Math.random() * VW; } if (p.x > VW + 10) p.x = -10;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.scale(1, 0.45 + 0.55 * Math.abs(Math.sin(p.r * 1.4)));
        ctx.fillStyle = petalColor + (p.hue ? (0.85 * petalIntensity) : (0.7 * petalIntensity)) + ')';
        ctx.beginPath(); ctx.ellipse(0, 0, 3.4, 2.2, 0, 0, 7); ctx.fill(); ctx.restore();
      }
    }
    if (slot <= 1 && w === 'sunny') {
      for (const b of flies) {
        const x = b.cx + Math.sin(t * 0.37 + b.ph) * 150 + Math.sin(t * 1.3 + b.ph) * 26, y = b.cy + Math.cos(t * 0.29 + b.ph * 1.3) * 60 + Math.sin(t * 2.1 + b.ph) * 10, f = Math.abs(Math.sin(t * 14 + b.ph));
        ctx.fillStyle = b.hue; ctx.save(); ctx.translate(x, y); ctx.scale(1, 1); ctx.beginPath(); ctx.ellipse(-2.6, -1, 3.2 * f + 0.6, 2.6, -0.5, 0, 7); ctx.ellipse(2.6, -1, 3.2 * f + 0.6, 2.6, 0.5, 0, 7); ctx.fill(); ctx.fillStyle = '#2a2030'; ctx.fillRect(-0.5, -2, 1, 5); ctx.restore();
      }
    }
    if (slot >= 2 && w !== 'rain' && (mid === 'riverside' || mid === 'shrine' || mid === 'square')) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (const ff of fireflies) {
        const fx = (ff.x + Math.sin(t * 0.4 + ff.ph) * 45 + t * ff.sp * 0.5) % VW;
        const fy = ff.y + Math.cos(t * 0.6 + ff.ph * 1.3) * 25 + Math.sin(t * 1.8 + ff.ph) * 8;
        const pulse = 0.4 + 0.6 * Math.max(0, Math.sin(t * 2.5 + ff.ph));
        if (pulse > 0.05) {
          const ffGrad = ctx.createRadialGradient(fx, fy, 1, fx, fy, 10 * ff.sz);
          ffGrad.addColorStop(0, 'rgba(215,255,140,' + (0.95 * pulse) + ')');
          ffGrad.addColorStop(0.3, 'rgba(160,240,90,' + (0.45 * pulse) + ')');
          ffGrad.addColorStop(1, 'rgba(160,240,90,0)');
          ctx.fillStyle = ffGrad; ctx.fillRect(fx - 10 * ff.sz, fy - 10 * ff.sz, 20 * ff.sz, 20 * ff.sz);
          ctx.fillStyle = 'rgba(255,255,230,' + pulse + ')'; ctx.beginPath(); ctx.arc(fx, fy, 1.2 * ff.sz, 0, 7); ctx.fill();
        }
      }
      ctx.restore();
    }
    if (mid === 'beach' && w !== 'rain') {
      ctx.save(); ctx.globalCompositeOperation = 'screen';
      for (const sp of seaSpray) {
        sp.x = (sp.x + sp.vx * dt + VW) % VW; sp.y = sp.y + sp.vy * dt;
        if (sp.y < 180) { sp.y = VH - 40 - Math.random() * 80; sp.x = Math.random() * VW; }
        const spark = 0.3 + 0.4 * Math.sin(t * 4 + sp.ph);
        ctx.fillStyle = 'rgba(220,245,255,' + spark + ')'; ctx.beginPath(); ctx.arc(sp.x, sp.y, 1.2, 0, 7); ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function lightning(ctx, world, m, slot, w) {
    if (m.indoor || w !== 'rain') { flash = 0; return; }
    const dt = 1 / 60; nextFlash -= dt;
    if (nextFlash <= 0) { flash = 1; nextFlash = 12 + Math.random() * 18; if (TS.Audio && TS.Audio.thunder) setTimeout(() => TS.Audio.thunder(), 500 + Math.random() * 900); }
    if (flash > 0) { const k = flash > 0.7 ? flash : Math.max(0, Math.sin(flash * 18) * flash); ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = 'rgba(200,215,255,' + 0.55 * k + ')'; ctx.fillRect(0, 0, VW, VH); ctx.restore(); flash -= dt * 2.2; }
  }

  function windowGlow(ctx, glows, slot) {
    if (slot < 2 || !glows.length) return;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    glows.forEach((q) => {
      const r = 46 * q.sc, gr = ctx.createRadialGradient(q.x, q.y, 2, q.x, q.y, r); gr.addColorStop(0, 'rgba(255,190,90,' + (slot === 3 ? 0.55 : 0.32) + ')'); gr.addColorStop(1, 'rgba(255,150,60,0)'); ctx.fillStyle = gr; ctx.fillRect(q.x - r, q.y - r, r * 2, r * 2);
      const sp = ctx.createLinearGradient(0, q.y + 10 * q.sc, 0, q.y + 40 * q.sc); sp.addColorStop(0, 'rgba(255,190,90,' + (slot === 3 ? 0.22 : 0.12) + ')'); sp.addColorStop(1, 'rgba(255,170,70,0)');   // light spilling onto the ground
      ctx.fillStyle = sp; ctx.beginPath(); ctx.moveTo(q.x - 12 * q.sc, q.y + 12 * q.sc); ctx.lineTo(q.x + 12 * q.sc, q.y + 12 * q.sc); ctx.lineTo(q.x + 26 * q.sc, q.y + 40 * q.sc); ctx.lineTo(q.x - 26 * q.sc, q.y + 40 * q.sc); ctx.closePath(); ctx.fill();
    });
    ctx.restore();
  }

  // ---------------------------------------------------------------- draw
  const lowA = mk(VW / 2, VH / 2), lowB = mk(VW / 4, VH / 4), tilt = mk(VW, VH), tmp = mk(VW, VH);
  const parts = [], glows = [];
  for (let i = 0; i < 48; i++) parts.push({ x: Math.random() * VW, y: Math.random() * VH, ph: Math.random() * 6.28, sp: 6 + Math.random() * 14 });

  function draw(world) {
    const ctx = world.ctx, m = world.map; if (!m) return;
    S_.ext_proj = null; S_.hz = null;
    const Pm = prepare(m), g = TS.GameState, slot = g.slot, w = g.weather(), p = world.p;
    // ---- camera
    const px = (p.moving ? p.x + (p.fx - p.x) * p.t : p.x) * TILE + 16, py = (p.moving ? p.y + (p.fy - p.y) * p.t : p.y) * TILE + 29;
    const Z = Math.max(0.86, Math.min(1.5, (VW * 0.9) / Pm.mw)); S_.Z = Z;
    const half = VW / (2 * Z);
    S_.camX = Pm.mw <= half * 2 ? Pm.mw / 2 : Math.max(half, Math.min(Pm.mw - half, px));
    const lo = Math.min(Pm.mh / 2, 250), hi = Math.max(Pm.mh - 110, Pm.mh / 2);
    S_.camY = Pm.mh <= 380 ? Pm.mh / 2 + 10 : Math.max(lo, Math.min(hi, py));
    world.offset = { x: 0, y: 0 };

    S_.ext = (m.indoor || m.id === 'rooftop') ? 0 : 230;
    backdrop(ctx, world, m, slot, w);
    skyDeco(ctx, world, m, slot, w, horizonY());

    // ---- ground (perspective strips); water & fountain animate on the dyn canvas
    const dg = Pm.dyn.getContext('2d'); dg.drawImage(Pm.ground, 0, 0); A().drawWater(dg, m, 0, 0, world.time);
    const top = Math.floor(horizonY()), bottom = VH, EXT = S_.ext;
    for (let sy = top; sy < bottom; sy += 2) {
      const d0 = invD(sy), d1 = invD(sy + 2), wy0 = S_.camY + d0;
      if (wy0 >= Pm.mh && !EXT) break;
      if (wy0 < -EXT) continue;
      const wy = Math.max(0, Math.min(Pm.mh - 1, wy0));
      const s = 1 + KP * ((d0 + d1) / 2), srcW = VW / (Z * s), sx0 = S_.camX - srcW / 2, sh = Math.max(0.5, d1 - d0);
      const ax = Math.max(0, sx0), bx = Math.min(Pm.mw, sx0 + srcW); if (bx <= ax) continue;
      const k = VW / srcW, sH = Math.max(0.5, Math.min(sh, Pm.mh - wy)), dx0 = (ax - sx0) * k, dx1 = (bx - sx0) * k;
      if (EXT) {   // continue the edge pixels outwards so the world has no visible border
        if (dx0 > 0.5) ctx.drawImage(Pm.dyn, ax, wy, 1, sH, 0, sy, dx0 + 1, 2.5);
        if (dx1 < VW - 0.5) ctx.drawImage(Pm.dyn, bx - 1, wy, 1, sH, dx1 - 1, sy, VW - dx1 + 1, 2.5);
      }
      ctx.drawImage(Pm.dyn, ax, wy, bx - ax, sH, dx0, sy, (bx - ax) * k, 2.5);
    }
    if (EXT) {   // fade the extension into soft forest so it reads as distant woodland
      const f = m.indoor ? null : (slot === 3 ? '18,40,36' : slot === 2 ? '58,74,58' : '52,104,66');
      const edgeTop = proj(0, 0).y, gT = ctx.createLinearGradient(0, top, 0, Math.max(top + 1, edgeTop));
      gT.addColorStop(0, 'rgba(' + f + ',.92)'); gT.addColorStop(1, 'rgba(' + f + ',.35)'); ctx.fillStyle = gT; ctx.fillRect(0, top, VW, Math.max(0, edgeTop - top));
      const lx = proj(0, Pm.mh / 2).x, rx = proj(Pm.mw, Pm.mh / 2).x;
      if (lx > 0) { const g2 = ctx.createLinearGradient(0, 0, lx, 0); g2.addColorStop(0, 'rgba(' + f + ',.85)'); g2.addColorStop(1, 'rgba(' + f + ',.1)'); ctx.fillStyle = g2; ctx.fillRect(0, edgeTop, lx, VH - edgeTop); }
      if (rx < VW) { const g3 = ctx.createLinearGradient(rx, 0, VW, 0); g3.addColorStop(0, 'rgba(' + f + ',.1)'); g3.addColorStop(1, 'rgba(' + f + ',.85)'); ctx.fillStyle = g3; ctx.fillRect(rx, edgeTop, VW - rx, VH - edgeTop); }
    }
    cloudShadows(ctx, world, m, slot, w, Pm); groundWeather(ctx, world, m, slot, w, Pm);
    // aerial perspective: far ground fades towards the sky colour
    { const hz = horizonY(), hg = ctx.createLinearGradient(0, hz, 0, hz + 170); const sk = m.indoor ? SKY_IN : SKY[slot]; hg.addColorStop(0, sk[1]); hg.addColorStop(1, 'rgba(0,0,0,0)'); ctx.save(); ctx.globalAlpha = m.indoor ? 0.35 : 0.5; ctx.fillStyle = hg; ctx.fillRect(0, hz, VW, 170); ctx.restore(); }

    // ---- depth-sorted billboards
    const list = []; glows.length = 0;
    const pRect = (() => { const q = proj(px, py), sc = Z * q.s * SPR; return { x0: q.x - 16 * sc, x1: q.x + 16 * sc, y0: q.y - 50 * sc, y1: q.y }; })();
    for (const it of Pm.items) list.push(it);
    const ent = (id, e, key, fn) => list.push({ ent: true, key, draw: fn });
    world.ambient.forEach((a) => {
      const nid = (a.npc && a.npc.id) || a.id || 'villager';
      const ary = a.ry == null || isNaN(a.ry) ? a.y : a.ry;
      ent('npc', a, ary * TILE + 29 + 0.5, () => entity(ctx, world, a, nid, { colors: { body: (a.npc && a.npc.color) || '#999', hair: '#4a3b2f', npcId: nid }, npc: a.npc }, false, a));
    });
    (world.critters || []).forEach((c) => ent('c', c, c.y * TILE + 0.4, () => critterAt(ctx, c)));
    world.heroines.forEach((h) => {
      const hry = h.ry == null || isNaN(h.ry) ? h.y : h.ry;
      ent('h', h, hry * TILE + 29 + 0.6, () => entity(ctx, world, h, h.id, {}, true, h));
    });
    list.push({ ent: true, key: py + 0.7, draw: () => entityAt(ctx, px, py, 'player', p.dir, p.moving ? p.step : 0, {}) });
    list.sort((a, b) => a.key - b.key);
    const pat = roofPattern(ctx);
    for (const it of list) {
      if (it.ent) { it.draw(); continue; }
      if (it.wall) { wallDraw(ctx, it, pat, slot, pRect, py); continue; }
      const q = proj(it.cx, it.foot), sc = Z * q.s * (it.sc || 1) * 0.94;
      if (q.x < -60 || q.x > VW + 60 || q.y < -90 || q.y - it.h * sc > VH) continue;
      ctx.drawImage(it.img, Math.round(q.x - it.w * sc / 2), Math.round(q.y - it.h * sc + 2 * sc), Math.ceil(it.w * sc), Math.ceil(it.h * sc));
    }
    world._lampScreen = Pm.lamps.map(([x, y, z]) => { const q = proj(x, y, z); return [q.x, q.y, q.s]; });

    // ---- life: fireflies at dusk, pollen/petals/butterflies by day, dust indoors
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const night = slot >= 2 && !m.indoor && w !== 'rain', n = night ? 40 : 0;
    for (let i = 0; i < n; i++) { const q = parts[i], t = world.time; const x = (q.x + Math.sin(t * 0.4 + q.ph) * 24 + t * 3) % VW, y = (q.y + Math.sin(t * 0.7 + q.ph * 2) * 14 - ((t * q.sp * 0.2) % 60)) % VH; const a = 0.35 + 0.5 * Math.abs(Math.sin(t * 1.3 + q.ph)); ctx.fillStyle = 'rgba(255,230,120,' + a + ')'; ctx.beginPath(); ctx.arc(x, (y + VH) % VH, 1.8, 0, 7); ctx.fill(); ctx.fillStyle = 'rgba(255,220,100,' + a * 0.18 + ')'; ctx.beginPath(); ctx.arc(x, (y + VH) % VH, 7, 0, 7); ctx.fill(); }
    ctx.restore();
    lifeAndMotes(ctx, world, m, slot, w);
    fogBands(ctx, world, m, slot, w);
    godRays(ctx, world, m, slot, w, horizonY());

    // ---- grade / lights, then bloom + tilt-shift
    world._drawAtmosphere(ctx);
    windowGlow(ctx, glows, slot);
    lightning(ctx, world, m, slot, w);
    post(ctx, slot);

    // ---- crisp overlays (after the post-processing so they stay sharp)
    overlays(ctx, world, Pm);
  }

  function entityAt(ctx, wx, wy, id, dir, step, opts) {
    const q = proj(wx, wy), sc = Z_() * q.s * SPR;
    if (q.x < -50 || q.x > VW + 50) return;
    ctx.save(); ctx.translate(q.x, q.y); ctx.scale(sc, sc); A().drawSprite(ctx, id, 0, 0, dir, step, opts); ctx.restore();
  }
  const Z_ = () => S_.Z;
  function entity(ctx, world, e, id, opts, heroine, ref) { entityAt(ctx, (e.rx == null ? e.x : e.rx) * TILE + 16, (e.ry == null ? e.y : e.ry) * TILE + 29, id, e.dir, e.mv ? e.stepT : 0, opts); }
  function critterAt(ctx, c) {
    const lift = TS.Living.lift(c) * TILE, q = proj(c.x * TILE, c.y * TILE + 10), sc = Z_() * q.s * 1.1;
    if (q.x < -50 || q.x > VW + 50) return;
    const img = TS.Living.sprite(c);
    if (lift) { ctx.save(); ctx.globalAlpha = 0.25; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(q.x, q.y, 8 * sc, 3 * sc, 0, 0, 7); ctx.fill(); ctx.restore(); }
    else { ctx.save(); ctx.globalAlpha = 0.28; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(q.x, q.y - 1, 9 * sc, 3 * sc, 0, 0, 7); ctx.fill(); ctx.restore(); }
    ctx.drawImage(img, q.x - 24 * sc, q.y - 36 * sc - lift * q.s * Z_(), 48 * sc, 40 * sc);
  }

  function wallDraw(ctx, it, pat, slot, pRect, py) {
    const Z = S_.Z, x0 = it.tx * TILE, x1 = x0 + TILE, y0 = it.ty * TILE, y1 = y0 + TILE;
    const bl = proj(x0, y1, 0), br = proj(x1, y1, 0);
    const tl = proj(x0, y0, it.h), tr = proj(x1, y0, it.h), bl2 = proj(x0, y1, it.h), br2 = proj(x1, y1, it.h);
    const minY = Math.min(tl.y, tr.y), maxY = bl.y;
    if (br.x < -40 || bl.x > VW + 40 || maxY < -20 || minY > VH) return;
    // see-through when the player is hidden behind this block
    let alpha = 1;
    if (py < it.key - 1 || it.door) {
      const rx0 = Math.min(tl.x, bl.x), rx1 = Math.max(tr.x, br.x);
      if (pRect.x1 > rx0 && pRect.x0 < rx1 && pRect.y1 > minY && pRect.y0 < maxY && py < (it.ty + 1) * TILE) alpha = 0.32;
    }
    ctx.save(); ctx.globalAlpha = alpha;
    if (it.faceVisible) {
      if (it.win && slot >= 2) glows.push({ x: bl.x + 16 * (br.x - bl.x) / 32, y: bl2.y + 21 * (bl.y - bl2.y) / it.h, sc: (br.x - bl.x) / 32 });
      const face = faceCanvas(it.h, it.door ? 'door' : 'wall', it.win, slot >= 2, it.v);
      ctx.drawImage(face, Math.floor(bl.x), Math.floor(bl2.y), Math.ceil(br.x - bl.x) + 1, Math.ceil(bl.y - bl2.y) + 1);
    }
    // roof (flat quad at height h); overlapped a little so neighbouring tiles leave no seams
    const e = 0.7;
    ctx.beginPath(); ctx.moveTo(tl.x - e, tl.y - e); ctx.lineTo(tr.x + e, tr.y - e); ctx.lineTo(br2.x + e, br2.y + e); ctx.lineTo(bl2.x - e, bl2.y + e); ctx.closePath();
    if (it.cap) { ctx.fillStyle = '#b79f84'; ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1; ctx.stroke(); }
    else { ctx.fillStyle = pat.p; ctx.fill(); }
    const grd = ctx.createLinearGradient(0, tl.y, 0, bl2.y); grd.addColorStop(0, 'rgba(255,230,190,.16)'); grd.addColorStop(1, 'rgba(0,0,30,.22)'); ctx.fillStyle = grd; ctx.fill();
    ctx.restore();
  }

  function post(ctx, slot) {
    // punchier colour: overlay the frame on itself
    { const tg = tmp.getContext('2d'); tg.globalCompositeOperation = 'source-over'; tg.drawImage(ctx.canvas, 0, 0); ctx.save(); ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = 0.22; ctx.drawImage(tmp, 0, 0); ctx.restore(); }
    // bloom: bright areas bleed
    const a = lowA.getContext('2d'), b = lowB.getContext('2d');
    a.imageSmoothingEnabled = true; b.imageSmoothingEnabled = true;
    a.globalCompositeOperation = 'source-over'; a.drawImage(ctx.canvas, 0, 0, VW / 2, VH / 2);
    b.globalCompositeOperation = 'source-over'; b.drawImage(lowA, 0, 0, VW / 4, VH / 4);
    // tilt-shift: blurred copy masked to the top and bottom bands
    const t = tilt.getContext('2d'); t.globalCompositeOperation = 'source-over'; t.clearRect(0, 0, VW, VH); t.imageSmoothingEnabled = true; t.drawImage(lowB, 0, 0, VW, VH);
    t.globalCompositeOperation = 'destination-in';
    const mg = t.createLinearGradient(0, 0, 0, VH); mg.addColorStop(0, 'rgba(0,0,0,1)'); mg.addColorStop(0.07, 'rgba(0,0,0,0)'); mg.addColorStop(0.93, 'rgba(0,0,0,0)'); mg.addColorStop(1, 'rgba(0,0,0,1)'); t.fillStyle = mg; t.fillRect(0, 0, VW, VH);
    ctx.save(); ctx.globalAlpha = 0.45; ctx.drawImage(tilt, 0, 0); ctx.restore();
    // bloom: squared (highlights only) low-res copy added back
    b.globalCompositeOperation = 'multiply'; b.drawImage(lowB, 0, 0);
    b.globalCompositeOperation = 'source-over';
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = slot === 3 ? 0.6 : slot === 2 ? 0.38 : 0.1; ctx.imageSmoothingEnabled = true; ctx.drawImage(lowB, 0, 0, VW, VH); ctx.restore();
  }

  function bubble(ctx, b, x, y, t) {
    ctx.save(); ctx.font = '12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const words = String(b.text).split(' '); const lines = []; let cur = '';
    for (const w of words) { if (ctx.measureText(cur + ' ' + w).width > 150 && cur) { lines.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; } lines.push(cur);
    const wd = Math.max.apply(null, lines.map((l) => ctx.measureText(l).width)) + 16, h = lines.length * 15 + 10;
    const a = Math.min(1, b.t * 3, (3.6 - b.t) * 5 + 0.2), by = y - h - 6 + (1 - Math.min(1, (3.6 - b.t) * 6)) * 5;
    ctx.globalAlpha = Math.max(0, a); ctx.fillStyle = 'rgba(255,252,244,.96)'; ctx.strokeStyle = 'rgba(40,30,50,.7)'; ctx.lineWidth = 1.5;
    A().roundRect(ctx, x - wd / 2, by, wd, h, 8); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 5, by + h - 0.5); ctx.lineTo(x, by + h + 6); ctx.lineTo(x + 5, by + h - 0.5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#2a2230'; lines.forEach((l, i) => ctx.fillText(l, x, by + 5 + 7.5 + i * 15));
    ctx.restore();
  }

  function overlays(ctx, world, Pm) {
    if (world.noHud) return;
    const Z = S_.Z;
    // hotspot badges
    const glyph = { shop: '$', run: '+', swim: '+', book: '+', sign: 'i', chat: '+', star: '*', cat: '*', shirt: '$', bed: 'z' };
    for (const hs of world.map.hotspots || []) {
      if (!TS.Flow.hotspotVisible(hs)) continue;
      const q = proj((hs.x + hs.w / 2) * TILE, hs.y * TILE + 10, 26), cy = q.y - 4 + Math.sin(world.time * 3 + hs.x) * 2, sc = Math.max(0.8, Z * q.s);
      if (q.x < -20 || q.x > VW + 20) continue;
      ctx.fillStyle = hs.entries && hs.entries.some((e) => e.kind === 'shop') ? '#ffcf4a' : hs.entries ? '#7ad07a' : '#a8c4ff';
      ctx.beginPath(); ctx.arc(q.x, cy, 8 * sc, 0, 7); ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#2a2230'; ctx.font = 'bold ' + Math.round(11 * sc) + 'px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(glyph[hs.icon] || '?', q.x, cy + 1);
    }
    // collectible sparkles (the 3D renderer draws its own depth-tested sprites)
    if (!S_.ext_proj && TS.Collect) for (const it of TS.Collect.visible(world.mapId)) {
      const q = proj((it.x + 0.5) * TILE, (it.y + 0.5) * TILE + 6, 8); if (q.x < -20 || q.x > VW + 20) continue;
      const sc = Math.max(0.8, Z * q.s) * (0.85 + 0.25 * Math.sin(world.time * 4 + it.x + it.y)), cy = q.y - 6 + Math.sin(world.time * 2.2 + it.x) * 2;
      const gr = ctx.createRadialGradient(q.x, cy, 0, q.x, cy, 14 * sc); gr.addColorStop(0, 'rgba(255,250,220,.95)'); gr.addColorStop(1, 'rgba(255,200,80,0)'); ctx.fillStyle = gr; ctx.fillRect(q.x - 14 * sc, cy - 14 * sc, 28 * sc, 28 * sc);
      ctx.fillStyle = '#fffbe8'; ctx.beginPath(); ctx.moveTo(q.x, cy - 8 * sc); ctx.lineTo(q.x + 2 * sc, cy - 2 * sc); ctx.lineTo(q.x + 8 * sc, cy); ctx.lineTo(q.x + 2 * sc, cy + 2 * sc); ctx.lineTo(q.x, cy + 8 * sc); ctx.lineTo(q.x - 2 * sc, cy + 2 * sc); ctx.lineTo(q.x - 8 * sc, cy); ctx.lineTo(q.x - 2 * sc, cy - 2 * sc); ctx.closePath(); ctx.fill();
    }
    // names + markers
    world.heroines.forEach((h) => {
      const q = proj(h.x * TILE + 16, h.y * TILE + 29), sc = Z * q.s * SPR, c = TS.Data.characters[h.id], name = TS.Data.t(c, 'name');
      ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      const wd = ctx.measureText(name).width + 10, ny = q.y - 52 * sc - 6;
      ctx.fillStyle = 'rgba(20,16,30,.78)'; A().roundRect(ctx, q.x - wd / 2, ny - 11, wd, 14, 6); ctx.fill(); ctx.fillStyle = c.color || '#fff'; ctx.fillText(name, q.x, ny);
      if (TS.Flow.hasMarker(h.id)) { const b = Math.sin(world.time * 5) * 3, my = ny - 20 + b; ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(q.x, my, 9, 0, 7); ctx.fill(); ctx.strokeStyle = '#6b4a00'; ctx.lineWidth = 2; ctx.stroke(); ctx.fillStyle = '#5a3a00'; ctx.font = 'bold 14px sans-serif'; ctx.textBaseline = 'middle'; ctx.fillText('!', q.x, my + 1); }
    });
    const pp = world.p; const pq = proj(pp.x * TILE + 16, pp.y * TILE + 29);
    world.ambient.forEach((a) => {
      const arx = a.rx == null || isNaN(a.rx) ? a.x : a.rx;
      const ary = a.ry == null || isNaN(a.ry) ? a.y : a.ry;
      const d = Math.abs(pp.x - arx) + Math.abs(pp.y - ary); if (d > 3 && !a.bubble) return;
      const q = proj(arx * TILE + 16, ary * TILE + 29), sc = Z * q.s * SPR, name = TS.Strings.get(a.npc._k + '.name', a.npc.name);
      ctx.font = '11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; const wd = ctx.measureText(name).width + 10, ny = q.y - 50 * sc - 4;
      if (d <= 3) { ctx.fillStyle = 'rgba(20,16,30,.65)'; A().roundRect(ctx, q.x - wd / 2, ny - 11, wd, 14, 6); ctx.fill(); ctx.fillStyle = '#e8e4f0'; ctx.fillText(name, q.x, ny); }
      if (a.bubble && q.x > -40) bubble(ctx, a.bubble, q.x, d <= 3 ? ny - 16 : ny, world.time);
    });
    // focus arrow
    if (world.focus) {
      const f = world.focus; let fx, fy;
      if (f.type === 'hotspot') { fx = (f.hs.x + f.hs.w / 2) * TILE; fy = f.hs.y * TILE + 8; } else { fx = (f.e.rx == null ? f.e.x : f.e.rx) * TILE + 16; fy = (f.e.ry == null ? f.e.y : f.e.ry) * TILE - 14; }
      const q = proj(fx, fy, f.type === 'hotspot' ? 34 : 56), by = q.y - 4 + Math.sin(world.time * 6) * 2;
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#222'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(q.x - 6, by - 6); ctx.lineTo(q.x + 6, by - 6); ctx.lineTo(q.x, by + 3); ctx.closePath(); ctx.stroke(); ctx.fill();
    }
  }

  TS.R25 = {
    draw, prepare, proj, reset() { for (const k in prep) delete prep[k]; },
    // pieces reused by the real-3D renderer (Render3D.js)
    shared: { S_, SKY, SKY_IN, backdrop, skyDeco, godRays, lifeAndMotes, lightning, windowGlow, fogBands, overlays, faceCanvas, roofPattern, treeCanvas, lampCanvas },
  };
})(typeof window !== 'undefined' ? window : globalThis);
