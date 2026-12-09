'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { setImmediate } = require('node:timers/promises');
const { test } = require('node:test');
const vm = require('node:vm');
const { createLegacySession } = require('./oracle.cjs');
const P = require('../../tools/lib/project.js');
const { published, historicalCandidates: [historical] } = require('../../legacy/original/pointers.json');

const WORLD_MODULES = new Set(['FirstPerson', 'Living', 'Collect', 'Input', 'World', 'UI', 'Screens']
  .map((name) => `js/game/${name}.js`));
const DIR = { up: [0, -1, 0], down: [0, 1, Math.PI], left: [-1, 0, -Math.PI / 2], right: [1, 0, Math.PI / 2] };
const KEY = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const SEED = 65;
const CLOCK = 1700000000000;

async function loadArtifact(pin) {
  const bytes = pin.revision
    ? execFileSync('git', ['show', `${pin.revision}:${pin.path}`], { cwd: P.ROOT, maxBuffer: 16 * 1024 * 1024 })
    : fs.readFileSync(path.join(P.ROOT, pin.path));
  assert.equal(P.sha256(bytes), pin.sha256, 'original artifact identity');
  const { parseLegacy } = await import('../../tools/migration/extract-legacy.mjs');
  const { data, scripts } = parseLegacy(bytes, pin.path);
  const modules = scripts.filter((s) => s.role === 'module');
  const core = modules.filter(({ path: name }) => (name.startsWith('js/core/') && name !== 'js/core/AudioManager.js') || name === 'js/main.js');
  const world = modules.filter(({ path: name }) => WORLD_MODULES.has(name));
  assert.deepEqual(new Set(world.map((s) => s.path)), WORLD_MODULES, 'world extension module availability');
  return {
    historical: !pin.revision,
    core: {
      dataJson: JSON.stringify(data),
      scripts: core.map(({ path: filename, code }) => ({ filename, script: new vm.Script(code, { filename }) })),
      revision: {
        source: pin.revision ? `${pin.revision}:${pin.path}` : pin.path,
        htmlSha256: pin.sha256,
        recordCount: Object.keys(data).length,
        contentSha256: P.stableHash(data),
        oracleModulesSha256: P.stableHash(core.map((s) => [s.path, P.sha256(s.code)])),
      },
    },
    world,
  };
}

// Only host capabilities used by the selected paths; no layout, canvas, audio engine,
// pointer lock, or frame driver. A new host and a new legacy realm back each probe.
class Element {
  constructor() {
    this.children = [];
    this.className = '';
    this.style = {};
    this.dataset = {};
    this.classList = {
      contains: (name) => this.className.split(/\s+/).includes(name),
      toggle: (name, force = !this.classList.contains(name)) => {
        const classes = new Set(this.className.split(/\s+/).filter(Boolean));
        if (force) classes.add(name); else classes.delete(name);
        this.className = [...classes].join(' ');
        return force;
      },
      add: (name) => this.classList.toggle(name, true),
      remove: (name) => this.classList.toggle(name, false),
    };
  }
  set textContent(text) {
    this.text = text;
    for (const child of this.children) child.parentNode = null;
    this.children.length = 0;
  }
  get textContent() { return this.children.length ? this.children.map((child) => child.textContent).join('') : this.text ?? ''; }
  get firstChild() { return this.children[0]; }
  addEventListener() {} // pointer events on constructed elements are outside this probe
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  removeChild(child) { this.children.splice(this.children.indexOf(child), 1); child.parentNode = null; }
  remove() { this.parentNode.removeChild(this); }
}

function worldSession(t, artifact, view = 'grid') {
  const session = createLegacySession(artifact.core, SEED, CLOCK);
  t.after(() => session.dispose());
  const { TS } = session;
  const listeners = new Map();
  const timers = [];
  let now = 0;
  const installHost = TS.Save.save.constructor('host', `
    Object.assign(globalThis, {
      Node: host.Node, addEventListener: host.addEventListener, setTimeout: host.setTimeout,
      performance: { now: () => host.now() },
    });
    document.createElement = () => new Node();
  `);
  installHost({
    Node: Element,
    addEventListener(type, callback) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(callback);
    },
    setTimeout(callback, delay) { timers.push({ at: now + delay, callback }); },
    now: () => now,
  });
  const realm = TS.Save.save.constructor;
  for (const { path: filename, code } of artifact.world) realm(`${code}\n//# sourceURL=${filename}`)();
  TS.Audio.settings = { gfx: view === 'fp' ? '3d' : 'flat', view };
  // Historical FP.active() additionally asks the renderer for WebGL capability.
  // Advertise it for this non-rendering probe; no controller/renderer code is replaced.
  if (view === 'fp' && artifact.historical) TS.R3D = { available: () => true };
  TS.Strings.setLang('en');
  session.dispatch({ type: 'newGame', name: 'World Oracle' });
  TS.Input.init();
  TS.UI.init(new Element());
  TS.UI.mode = 'game';
  TS.Input.events.on('press', (action) => TS.UI.press(action));
  const { World, Input, UI, GameState: g } = TS;
  function key(type, code) {
    for (const callback of listeners.get(type) || []) callback({ code, preventDefault() {} });
  }
  function tap(code) { key('keydown', code); key('keyup', code); }
  const frame = (dt = 0.05) => World.update(dt, UI.isWorldActive() ? Input : null);
  function enter(map, x, y, dir) {
    World.enter(map, x, y, dir);
    if (view === 'fp') TS.FP.yaw = DIR[dir][2]; // initial camera angle, not a movement shortcut
    assert.equal(TS.FP.active(), view === 'fp', 'requested movement controller is active');
    frame(0);
  }
  function hold(dir, frames = 6) {
    const code = view === 'fp' ? 'KeyW' : KEY[dir];
    key('keydown', code);
    for (let i = 0; i < frames; i++) frame();
    key('keyup', code);
  }
  async function advanceTimers(ms) {
    const until = now + ms;
    while (timers.length) {
      timers.sort((a, b) => a.at - b.at);
      if (timers[0].at > until) break;
      const timer = timers.shift();
      now = timer.at;
      timer.callback();
      await setImmediate(); // let nested legacy async fades schedule their next timer
    }
    now = until;
  }
  return { TS, session, World, UI, g, enter, frame, hold, tap, advanceTimers };
}

// Reviewed vectors, independent of the implementation's transitionAt/spawnPos.
// Rectangle, first arrival tile, movement direction, destination/spawn name and destination tile.
const commonRoutes = {
  arcade: [[0, 8, 1, 3, 0, 9, 'left', 'square', 'from_arcade', 23, 9]],
  beach: [[24, 8, 1, 3, 24, 9, 'right', 'square', 'from_beach', 1, 9]],
  home: [[5, 8, 1, 1, 5, 8, 'down', 'square', 'from_home', 20, 5]],
  hotel: [[11, 17, 3, 1, 12, 17, 'down', 'square', 'from_hotel', 12, 1]],
  library: [[11, 0, 3, 1, 12, 0, 'up', 'square', 'from_library', 12, 16],
    [11, 5, 1, 1, 11, 5, 'up', 'rooftop', 'from_library', 3, 8]],
  rooftop: [[2, 8, 1, 1, 2, 8, 'left', 'library', 'from_rooftop', 11, 6]],
  square: [[0, 8, 1, 3, 0, 9, 'left', 'beach', 'from_square', 23, 9],
    [24, 8, 1, 3, 24, 9, 'right', 'arcade', 'from_square', 1, 9],
    [11, 0, 3, 1, 12, 0, 'up', 'hotel', 'from_square', 12, 16],
    [11, 17, 3, 1, 12, 17, 'down', 'library', 'from_square', 12, 1],
    [20, 4, 1, 1, 20, 4, 'up', 'home', 'from_square', 5, 7]],
};
const newRoutes = {
  arcade: [[24, 7, 1, 4, 24, 9, 'right', 'city', 'from_arcade', 1, 10],
    [10, 0, 3, 1, 11, 0, 'up', 'city', 'from_arcade', 1, 10]],
  beach: [[24, 13, 1, 3, 24, 14, 'right', 'riverside', 'from_beach', 1, 7]],
  cafe: [[8, 13, 2, 1, 8, 13, 'down', 'city', 'from_cafe', 16, 3]],
  city: [[0, 4, 1, 4, 0, 5, 'left', 'square', 'from_city', 23, 5],
    [0, 8, 1, 6, 0, 10, 'left', 'arcade', 'from_city', 23, 9],
    [9, 19, 4, 1, 10, 19, 'down', 'arcade', 'from_city', 23, 9],
    [16, 2, 2, 1, 16, 2, 'up', 'cafe', 'from_city', 8, 12]],
  riverside: [[0, 7, 1, 2, 0, 7, 'left', 'beach', 'from_riverside', 23, 14],
    [25, 7, 1, 2, 25, 7, 'right', 'square', 'from_riverside', 1, 14],
    [11, 0, 4, 1, 12, 0, 'up', 'shrine', 'from_riverside', 11, 20]],
  shrine: [[7, 21, 8, 1, 11, 21, 'down', 'riverside', 'from_shrine', 12, 2]],
  square: [[24, 4, 1, 4, 24, 5, 'right', 'city', 'from_square', 1, 5],
    [0, 13, 1, 3, 0, 14, 'left', 'riverside', 'from_square', 24, 7]],
};

function point(h) { return [h.World.p.x, h.World.p.y]; }
function location(h) { const { map, x, y, dir } = h.g.location; return [map, x, y, dir]; }
function prepareTravel(h, slot = 2) {
  h.g.slot = slot;
  // Finished introductions keep the probe about travel, not cutscene rendering.
  for (const id of ['mira', 'yuki', 'rin']) h.g.setFlag(`met_${id}`, true);
  h.TS.Flow.refreshNPCs();
}

async function transitionMatrix(t, artifact, v2, view) {
  const h = worldSession(t, artifact, view);
  prepareTravel(h);
  const { TS, World, UI } = h;
  const events = [];
  World.events.on('arrived', (...xy) => events.push(['arrived', ...xy]));
  World.events.on('transition', (tr) => events.push(['transition', tr]));
  World.events.on('entered', (id) => events.push(['entered', id]));
  const maps = Object.keys(TS.Data.maps).sort();
  assert.deepEqual(maps, [...new Set([...Object.keys(commonRoutes), ...Object.keys(v2 ? newRoutes : {})])].sort());
  for (const map of maps) {
    const routes = [...commonRoutes[map] || [], ...(v2 ? newRoutes[map] || [] : [])];
    const source = TS.Data.maps[map];
    assert.equal(source.transitions.length, routes.length, `${map}: all authored rectangles covered`);
    for (const [index, route] of routes.entries()) {
      const [left, top, width, height, x, y, dir, to, spawn, sx, sy] = route;
      const label = `${view}: ${map}[${x},${y}] → ${to}/${spawn}`;
      const [dx, dy] = DIR[dir];
      const expected = source.transitions[index];
      assert.deepEqual([expected.x, expected.y, expected.w, expected.h, expected.to, expected.spawn],
        [left, top, width, height, to, spawn], label);
      h.enter(map, x - dx, y - dy, dir);
      assert.deepEqual(location(h), [map, x - dx, y - dy, dir], `${label}: approach coordinates`);
      for (let yy = 0; yy < source.h; yy++) for (let xx = 0; xx < source.w; xx++) {
        const inside = xx >= left && xx < left + width && yy >= top && yy < top + height;
        assert.equal(World.transitionAt(xx, yy) === expected, inside, `${label}: rectangle at ${xx},${yy}`);
      }
      events.length = 0;
      h.hold(dir);
      assert.deepEqual(events, [['arrived', x, y], ['transition', expected]], `${label}: one crossing in arrival order`);
      assert.deepEqual(location(h), [map, x, y, dir], `${label}: persisted source coordinates during fade-out`);
      assert.equal(UI.busy, true, label);
      assert.equal(World.frozen, true, label);
      assert.equal(World.interact(), null, `${label}: transition clears focus`);
      h.tap('KeyE');
      assert.equal(UI.top(), undefined, `${label}: cannot open an interaction during transfer`);
      await h.advanceTimers(200);
      assert.deepEqual(events.slice(2), [['entered', to]], `${label}: one entry only after the source crossing`);
      assert.deepEqual(point(h), [sx, sy], `${label}: exact destination spawn`);
      assert.deepEqual(location(h), [to, sx, sy, 'down'], `${label}: persisted destination and initial direction`);
      assert.equal(World.map.solid[sy][sx], false, `${label}: destination is not a wall`);
      assert.equal(World.frozen, true, `${label}: still frozen during fade-in`);
      await h.advanceTimers(220);
      assert.equal(World.frozen, false, label);
      assert.equal(UI.isWorldActive(), true, label);
    }
  }
}

async function stairGate(t, artifact, view) {
  const h = worldSession(t, artifact, view);
  const { TS, World, UI } = h;
  prepareTravel(h, 0);
  const blocked = [], traveled = [];
  World.events.on('blocked', (text) => blocked.push(text));
  World.events.on('transition', (tr) => traveled.push(tr.to));
  h.enter('library', 11, 6, 'up');
  h.hold('up');
  h.hold('up');
  assert.deepEqual(point(h), [11, 6], 'closed stair never enters its trigger tile');
  assert.deepEqual(traveled, []);
  assert.deepEqual(blocked, ['The stairwell door is locked until the evening.']);
  assert.match(UI.toastBox.firstChild.textContent, /locked until the evening/);
  for (let i = 0; i < 26; i++) h.frame();
  h.hold('up');
  assert.equal(blocked.length, 2, 'warning can recur after its cooldown');
  prepareTravel(h, 2);
  h.hold('up');
  assert.deepEqual(traveled, ['rooftop']);
  await h.advanceTimers(420);
  assert.deepEqual(location(h), ['rooftop', 3, 8, 'down']);
  assert.equal(World.frozen, false);
  assert.equal(TS.DM.active, false);
}

function collisionCases(t, artifact, v2, view) {
  const h = worldSession(t, artifact, view);
  const { World } = h;
  const probes = [
    ['home', 6, 1, 'up', 'wall'],
    ['beach', 11, 0, 'up', 'world bounds from walkable sand'],
    ['home', 4, 2, 'up', 'solid wardrobe on a floor tile'],
  ];
  if (v2) probes.push(['cafe', 9, 12, 'down', 'wall within an authored exit rectangle'],
    ['city', 17, 3, 'up', 'wall within an authored exit rectangle']);
  for (const [map, x, y, dir, label] of probes) {
    const crossed = [];
    const unsubscribe = World.events.on('transition', (target) => crossed.push(target));
    h.enter(map, x, y, dir);
    assert.deepEqual(point(h), [x, y], label);
    h.hold(dir);
    assert.deepEqual(point(h), [x, y], label);
    assert.deepEqual(crossed, [], label);
    unsubscribe();
  }
  h.enter('home', 0, 0, 'left');
  assert.deepEqual(location(h), ['home', 5, 6, 'left'], 'solid requested entry falls back to home spawn');
  h.enter('home', -1, 20, 'up');
  assert.deepEqual(location(h), ['home', 5, 6, 'up'], 'out-of-bounds entry falls back to home spawn');
}

function hotspotCases(t, artifact, view) {
  const h = worldSession(t, artifact, view);
  const { TS, World, UI, g } = h;
  // The shipped V1 and V2 hotspots are unconditional. Vary only fixture records.
  const kitchen = TS.Data.maps.home.hotspots.find((hs) => hs.id === 'kitchen');
  Object.assign(kitchen, { slots: ['morning'], cond: 'flag.world_kitchen' });
  h.enter('home', 6, 2, 'up');
  const focus = () => World.interact()?.hs?.id ?? null;
  assert.equal(focus(), null, 'condition false in the matching slot');
  h.tap('KeyE');
  assert.equal(UI.top(), undefined);
  g.setFlag('world_kitchen', true);
  h.frame(0);
  assert.equal(focus(), 'kitchen', 'condition and matching slot expose interaction');
  g.slot = 1;
  h.frame(0);
  assert.equal(focus(), null, 'condition true does not bypass slot');
  kitchen.alwaysShow = true;
  h.frame(0);
  assert.equal(focus(), 'kitchen', 'alwaysShow bypasses the slot filter');
  g.setFlag('world_kitchen', false);
  h.frame(0);
  assert.equal(focus(), null, 'alwaysShow does not bypass the condition');
  g.setFlag('world_kitchen', true);
  h.frame(0);
  World.freeze(true);
  assert.equal(focus(), null, 'freeze clears an existing focus synchronously');
  h.hold('down');
  h.tap('KeyE');
  assert.deepEqual(point(h), [6, 2]);
  assert.equal(UI.top(), undefined, 'confirm cannot use a cleared focus');
  World.freeze(false);
  h.frame(0);
  g.money = 0;
  h.tap('KeyE');
  assert.equal(UI.top().panel.children[0].textContent, 'Kitchenette');
  const menu = UI.top();
  assert.equal(menu.items.length, 4);
  assert.equal(menu.listEl.firstChild.classList.contains('disabled'), true, 'the bento row is rendered disabled at zero coins');
  assert.match(menu.items[0].reason, /not enough coins/i);
  h.tap('KeyE');
  assert.equal(UI.top(), menu, 'confirm on a disabled row leaves the menu open');
  assert.equal(TS.DM.active, false, 'disabled row does not start dialogue');
  assert.equal(g.money, 0);
  assert.equal(g.slot, 1);
  assert.equal(UI.isWorldActive(), false);
  h.hold('down');
  assert.deepEqual(point(h), [6, 2], 'modal routes movement away from the world');
  h.tap('Escape');
  assert.equal(UI.isWorldActive(), true);

  h.enter('home', 2, 3, 'up');
  assert.equal(focus(), 'desk');
  h.tap('KeyE');
  assert.equal(TS.DM.session.opts.kind, 'look');
  assert.match(TS.DM.view.text, /postcard/i);
  assert.equal(World.frozen, true, 'real look dialogue freezes the world');
}

async function focusCases(t, artifact, view) {
  const h = worldSession(t, artifact, view);
  const { TS, World, UI } = h;
  prepareTravel(h);
  const home = TS.Data.maps.home;
  // Co-locate a heroine, an authentic villager id and a hotspot on the authored door.
  // Slot/condition tests above use genuine hotspot coordinates; this fixture isolates priority.
  const door = { id: 'door_probe', x: 5, y: 8, w: 1, h: 1, label: 'Door probe', text: 'Door sign' };
  home.hotspots.push(door);
  home.ambient.push({ id: 'gen', name: 'Old Fisherman Gen', _k: 'villager.gen', x: 5, y: 8, wander: 0, lines: ['Hello'] });
  TS.Flow.loc.mira = { map: 'home', anchor: 'fixture', x: 5, y: 8 };
  const chosen = () => {
    const f = World.interact();
    return f && [f.type, f.id ?? f.npc?.id ?? f.hs.id];
  };
  h.enter('home', 5, 7, 'down');
  assert.deepEqual(chosen(), ['heroine', 'mira'], 'heroine wins an exact tie against a villager and a hotspot');
  h.hold('down');
  assert.deepEqual(point(h), [5, 7], 'entity collision wins over entry on a transition tile');
  delete TS.Flow.loc.mira;
  h.enter('home', 5, 7, 'down');
  assert.deepEqual(chosen(), ['npc', 'gen'], 'faced villager wins over an overlapping hotspot');
  h.tap('KeyE');
  assert.match(UI.top().panel.textContent, /Gen/);
  h.tap('Escape');

  if (view === 'grid') {
    TS.Flow.loc.mira = { map: 'home', anchor: 'fixture', x: 6, y: 7 };
    h.enter('home', 5, 7, 'down');
    assert.deepEqual(chosen(), ['npc', 'gen'], 'faced villager beats side heroine');
    delete TS.Flow.loc.mira;
    h.enter('home', 5, 7, 'up');
    assert.deepEqual(chosen(), ['hotspot', door.id], 'off-axis villager does not prevent adjacent hotspot fallback');
    TS.Flow.loc.mira = { map: 'home', anchor: 'fixture', x: 6, y: 7 };
    home.ambient.length = 0;
    h.enter('home', 5, 7, 'down');
    assert.deepEqual(chosen(), ['hotspot', door.id], 'faced hotspot beats side heroine');
    h.enter('home', 5, 7, 'up');
    assert.deepEqual(chosen(), ['heroine', 'mira'], 'side heroine beats side hotspot');
    delete TS.Flow.loc.mira;
    const floor = { ...door, id: 'floor_probe', x: 6, y: 4 };
    home.hotspots.push(floor);
    h.enter('home', 6, 4, 'down');
    assert.deepEqual(chosen(), ['hotspot', floor.id], 'standing on a hotspot is the final grid fallback');
    h.hold('down', 1);
    assert.equal(chosen(), null, 'starting a grid step clears focus before arrival');
    home.hotspots.pop();
  } else {
    TS.Flow.loc.mira = { map: 'home', anchor: 'fixture', x: 5, y: 6 };
    h.enter('home', 5, 7, 'down');
    assert.deepEqual(chosen(), ['npc', 'gen'], 'crosshair ignores a heroine behind the player');
    home.ambient.length = 0;
    delete TS.Flow.loc.mira;
  }
  h.enter('home', 5, 7, 'down');
  assert.deepEqual(chosen(), ['hotspot', door.id], 'hotspot can be focused; transition itself is not a confirm target');
  h.hold('down');
  assert.equal(chosen(), null);
  await h.advanceTimers(420);
  assert.deepEqual(location(h), ['square', 20, 5, 'down']);
}

function collectibleVisibility(t, artifact, view) {
  const h = worldSession(t, artifact, view);
  const { TS, World, g } = h;
  const { Collect } = TS;
  const visible = (map) => Array.from(Collect.visible(map), (it) => it.id);
  const star = Collect.data().items.find(({ id }) => id === 'star_1');
  assert.deepEqual(visible('home'), ['postcard_1']);
  assert.deepEqual(visible('rooftop'), ['postcard_6']);
  assert.equal(visible('hotel').includes('star_4'), false);
  h.enter('rooftop', 6, 2, 'down');
  assert.equal(Collect.has(star.id), false, 'standing on a hidden item does not pick it up');
  g.slot = 3;
  assert.deepEqual(visible('rooftop'), ['postcard_6', 'star_1', 'star_2']);
  World.freeze(true);
  h.frame();
  assert.equal(Collect.has(star.id), false, 'frozen frame does not collect an eligible item');
  World.freeze(false);
  h.enter('rooftop', 6, 3, 'up');
  assert.equal(Collect.has(star.id), false, 'distance of one tile is outside either pickup radius');
  h.hold('up', 4);
  assert.deepEqual(structuredClone(g.collected[star.id]), { day: 1, slot: 3 });
  assert.deepEqual(visible('rooftop'), ['postcard_6', 'star_2']);
  assert.equal(Collect.count('stars'), 1);
  assert.equal(Collect.count('postcards'), 0);
  g.forecast[g.day] = 'rain';
  assert.equal(visible('hotel').includes('star_4'), true, 'rain item follows game weather');
  g.day = 2;
  // Still night on the next day: ownership, not the slot gate, must prevent the pickup.
  h.enter('rooftop', 6, 2, 'down');
  Collect.pickup(star); // lower-level duplicate guard, independent of visibility filtering
  assert.deepEqual(structuredClone(g.collected[star.id]), { day: 1, slot: 3 });
  assert.equal(Collect.owned(), 1);
}

async function collectibleRewards(t, artifact) {
  const h = worldSession(t, artifact);
  const { TS, g, session } = h;
  const { Collect } = TS;
  prepareTravel(h, 3);
  g.forecast[g.day] = 'rain';
  const initial = structuredClone({ money: g.money, inventory: g.inventory, journal: g.journal, stats: g.stats });
  const sets = { shells: [6, 3, 6], flowers: [6, 3, 6], postcards: [6, 3, 6], stars: [5, 3, 5] };
  const byId = new Map(Collect.data().items.map((it) => [it.id, it]));
  const flags = [];
  const coinRewards = { shell_3: 30, postcard_6: 40, star_5: 160 };
  let coins = initial.money;
  let owned = 0;
  assert.equal(Collect.total(), 23);
  for (const [set, [total, firstReward, secondReward]] of Object.entries(sets)) {
    const prefix = { shells: 'shell', flowers: 'flower', postcards: 'postcard', stars: 'star' }[set];
    const keys = [`cset_${set}_0`, `cset_${set}_1`];
    flags.push(...keys);
    for (let count = 1; count <= total; count++) {
      const id = `${prefix}_${count}`;
      const it = byId.get(id);
      assert.ok(it, id);
      assert.equal(Collect.has(id), false, id);
      // Positioning at each item is explicit setup. Pickup itself is World.update, not a state write.
      h.enter(it.map, it.x, it.y, 'down');
      assert.deepEqual(point(h), [it.x, it.y], `${id} is on an enterable tile`);
      assert.deepEqual(structuredClone(g.collected[id]), { day: 1, slot: 3 }, id);
      assert.equal(Collect.owned(), ++owned, id);
      assert.equal(Collect.count(set), count, id);
      assert.equal(Collect.visible(it.map).some((item) => item.id === id), false, id);
      assert.equal(!!g.flags[keys[0]], count >= firstReward, id);
      assert.equal(!!g.flags[keys[1]], count >= secondReward, id);
      assert.equal(!!g.flags.cset_all, id === 'star_5', id);
      coins += coinRewards[id] ?? 0;
      assert.equal(g.money, coins, `${id}: coins change only on the authored thresholds and completion`);
    }
  }
  assert.deepEqual(Object.keys(g.flags).filter((k) => k.startsWith('cset_')).sort(), ['cset_all', ...flags].sort());
  assert.equal(g.money, initial.money + 230);
  assert.deepEqual(structuredClone(g.stats), { fitness: initial.stats.fitness + 2, charm: initial.stats.charm + 2, intellect: initial.stats.intellect + 2 });
  assert.deepEqual(structuredClone(g.inventory), { ...initial.inventory, sports_drink: 1, bookmark: 1, bouquet: 1 });
  assert.deepEqual(structuredClone(g.journal), initial.journal, 'shipped collectibles write no journal entries');
  for (const [heroine, item] of [['mira', 'wristband'], ['yuki', 'bookmark'], ['rin', 'plush_cat']]) {
    assert.equal(g.knowledge.gifts[heroine][item], 'love', `${heroine} preference unlocked by postcard set`);
  }
  await h.advanceTimers(1800); // run delayed toast callbacks, without asserting browser timing
  const save = session.exportSave();
  assert.ok(save);
  const restored = worldSession(t, artifact);
  assert.equal(restored.session.importSave(save), true);
  assert.equal(restored.TS.Collect.owned(), 23);
  assert.deepEqual(structuredClone(restored.g.collected), structuredClone(g.collected));
  const shell = byId.get('shell_3');
  restored.enter(shell.map, shell.x, shell.y, 'down');
  restored.TS.Collect.pickup(restored.TS.Collect.data().items.find((it) => it.id === shell.id));
  assert.equal(restored.g.money, initial.money + 230, 'restore and revisit cannot re-award a set or the completion bonus');
  assert.deepEqual(structuredClone(restored.g.inventory), structuredClone(g.inventory));
}

for (const [label, pin] of [['V2 published', published], ['V1 historical', historical]]) {
  const v2 = pin === published;
  test(label, { skip: !v2 && !fs.existsSync(path.join(P.ROOT, pin.path)) ? 'pinned V1 backup absent' : false }, async (t) => {
    const artifact = await loadArtifact(pin);
    for (const view of ['grid', 'fp']) {
      await t.test(`C021 ${view}: all authored transitions in the real World/UI`, (t) => transitionMatrix(t, artifact, v2, view));
      await t.test(`C021 ${view}: walls, scenery, bounds and bad entry coordinates`, (t) => collisionCases(t, artifact, v2, view));
      await t.test(`C021/C022 ${view}: rooftop gate blocks, warns, then opens`, (t) => stairGate(t, artifact, view));
      await t.test(`C022 ${view}: hotspot conditions, freeze, confirm and modal`, (t) => hotspotCases(t, artifact, view));
      await t.test(`C022 ${view}: entity, hotspot and transition priority`, (t) => focusCases(t, artifact, view));
      await t.test(`C023 ${view}: pickup conditions, radius, freeze and duplicate guard`, (t) => collectibleVisibility(t, artifact, view));
    }
    await t.test('C023: all 23 pickups, thresholds, rewards and save/restore', (t) => collectibleRewards(t, artifact));
  });
}
