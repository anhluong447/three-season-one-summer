'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const P = require('../../tools/lib/project.js');

const DEFAULT_NOW = 1700000000000;
const HISTORICAL_ARTIFACT = 'Three Seasons_ One Summer.html.pre_overhaul_bak';
const IMPORT_SLOT = '__oracle_import__';
const HISTORICAL_SHA256 = 'a5e89196edf3e80129981b5439f716ee477126c39453c05647adcc463a602392';

// A VM for trusted repository scripts, not a security boundary for downloaded code.
// No Node modules, network APIs, DOM boot, timers, audio engine or renderer run in it.
const STUBS = Object.freeze({
  clock: 'Date() and zero-argument new Date() / Date.now() use the supplied clock; Date parsing and explicit constructors use the real realm Date.',
  random: 'Math.random delegates to a separate seeded legacy TS.RNG; GameState.rng is unmodified and independent.',
  storage: 'An explicitly supplied synchronous Storage adapter, or an isolated string-valued in-memory adapter per session.',
  document: 'readyState=loading; only the DOMContentLoaded registration is recorded, never fired. Game.boot and the UI loop are not run.',
  console: 'Warnings are captured by the original TS.warn in TS.warnings (quiet mode).',
  mainUI: 'Minimal UI fields and call recorders for Game.newGame/loadSlot: popAll, showHUD, toast, afterArrive. No DOM or real UI subscriptions/freeze handling.',
  mainWorld: 'Only calls to freeze and enter are observed. No canvas; Flow uses its real DOM-free location branch. No collision, movement or World event behavior.',
  audio: 'Only requested bgm/sfx keys are recorded; AudioManager (Web Audio) is not loaded.',
  fx: 'Only requested fireworks are recorded through the supported FX method; no particles or renderer.',
  minigames: 'Not loaded or stubbed. A test supplies a result tier through the real DM.resolveMinigame; no scoring or timing parity is claimed.',
});

function createMemoryStorage() {
  const entries = new Map();
  return {
    getItem: (key) => entries.get(String(key)) ?? null,
    setItem: (key, value) => { entries.set(String(key), String(value)); },
    removeItem: (key) => { entries.delete(String(key)); },
  };
}

const isCore = (name) => name.startsWith('js/core/') && name !== 'js/core/AudioManager.js';
const selected = (name) => isCore(name) || name === 'js/main.js';
const compile = ({ path: filename, code }) => ({ filename, script: new vm.Script(code, { filename }) });

function baselineFrom(files, modules, source) {
  const dataJson = JSON.stringify(files);
  return {
    dataJson,
    scripts: modules.map(compile),
    revision: {
      ...source,
      recordCount: Object.keys(files).length,
      contentSha256: P.stableHash(files),
      oracleModulesSha256: P.stableHash(modules.map(({ path, code }) => [path, P.sha256(code)])),
    },
  };
}

let current;
function loadCurrentContent() {
  if (!current) {
    const files = P.readContentFiles();
    const modules = P.moduleOrder().filter(selected).map((name) => ({ path: name, code: fs.readFileSync(path.join(P.ROOT, name), 'utf8') }));
    current = baselineFrom(files, modules, { source: 'data/ + js/ (tools/modules.json order)' });
  }
  return current;
}

async function loadHistoricalContent(filename = path.join(P.ROOT, HISTORICAL_ARTIFACT)) {
  const raw = fs.readFileSync(filename);
  const htmlSha256 = P.sha256(raw);
  if (htmlSha256 !== HISTORICAL_SHA256) throw new Error(`Historical V1 artifact checksum mismatch: ${path.basename(filename)}`);
  const { parseLegacy } = await import('../../tools/migration/extract-legacy.mjs');
  const { data: files, scripts } = parseLegacy(raw, filename);
  const modules = scripts.filter((s) => s.role === 'module' && selected(s.path));
  for (const name of ['util', 'Strings', 'Conditions', 'DataStore', 'GameState', 'AffectionManager', 'Effects', 'DialogueManager', 'EventManager', 'SaveManager', 'EndingManager', 'Flow']) {
    if (!modules.some((s) => s.path === `js/core/${name}.js`)) throw new Error(`Historical bundle lacks js/core/${name}.js`);
  }
  if (!modules.some((s) => s.path === 'js/main.js')) throw new Error('Historical bundle lacks js/main.js');
  return baselineFrom(files, modules, { source: path.basename(filename), htmlSha256 });
}

function createLegacySession(content, seed, clock = DEFAULT_NOW, storage = createMemoryStorage()) {
  const baseline = content?.scripts ? content : loadCurrentContent();
  const custom = content && content !== baseline;
  const revision = custom ? {
    ...baseline.revision,
    source: `${baseline.revision.source} with custom records`,
    recordCount: Object.keys(content).length,
    contentSha256: P.stableHash(content),
  } : baseline.revision;
  const now = typeof clock === 'number' ? () => clock : () => clock.now();
  const observedEvents = [];
  const emit = (type, ...args) => { observedEvents.push({ type, args: structuredClone(args) }); };
  const context = vm.createContext({
    localStorage: storage,
    oracleNow: now,
    document: {
      readyState: 'loading',
      addEventListener(type) {
        if (type !== 'DOMContentLoaded') throw new Error(`Unexpected DOM listener: ${type}`);
        emit('dom.register', type);
      },
    },
  });
  vm.runInContext(`
    window = globalThis;
    {
      const RealDate = Date, now = oracleNow;
      Date = new Proxy(RealDate, {
        apply: () => new RealDate(now()).toString(),
        construct: (target, args, ctor) => Reflect.construct(target, args.length ? args : [now()], ctor),
        get: (target, key, receiver) => key === 'now' ? now : Reflect.get(target, key, receiver),
      });
    }
    delete oracleNow;
  `, context);
  for (const module of baseline.scripts) if (isCore(module.filename)) module.script.runInContext(context);

  let TS = context.TS;
  TS.quiet = true;
  // DataStore adds keys/derived fields in place; parse into each VM's own realm.
  context.oracleData = custom ? JSON.stringify(content) : baseline.dataJson;
  vm.runInContext('TS.Data.loadFiles(JSON.parse(oracleData)); delete oracleData;', context);
  const mathRng = new TS.RNG(seed === undefined ? now() : seed);
  context.oracleRandom = () => mathRng.next();
  vm.runInContext('Math.random = oracleRandom; delete oracleRandom;', context);

  TS.Audio = { bgm: (key) => emit('audio.bgm', key), sfx: (key) => emit('audio.sfx', key) };
  TS.FX = { fireworks: () => emit('fx.fireworks') };
  TS.UI = {
    hud: {}, popAll: () => emit('ui.popAll'), showHUD: (show) => emit('ui.showHUD', show),
    toast: (text, kind) => emit('ui.toast', text, kind), afterArrive: () => emit('ui.afterArrive'),
  };
  TS.World = {
    freeze(frozen) { this.frozen = frozen; emit('world.freeze', frozen); },
    enter: (...args) => emit('world.enter', ...args),
  };
  baseline.scripts.find((module) => module.filename === 'js/main.js').script.runInContext(context);

  const unsubscribe = [];
  let initialized = false;
  unsubscribe.push(TS.GameState.events.on('reset', () => { initialized = true; }));
  for (const [key, events] of [
    ['GameState', [
      'reset', 'slot', 'day_tick', 'toast', 'affection', 'relationship_change', 'relationship_status_change',
      'kaito_action', 'kaito_intel_learned', 'rival_phase_change',
      'promise_offered', 'promise_accepted', 'promise_declined', 'promise_canceled', 'promise_completed', 'promise_missed',
      'rumor_spawned', 'rumor_learned_by_player', 'rumor_debunked', 'rumor_expired',
      'memory_recorded', 'scar_added', 'scar_repaired',
    ]],
    ['DM', ['view', 'end']], ['Flow', ['settled']],
  ]) {
    for (const event of events) unsubscribe.push(TS[key].events.on(event, (...args) => emit(`${key}.${event}`, ...args)));
  }
  TS.Flow.init();
  const saveStorage = TS.Platform?.storage ?? storage;
  const active = () => {
    if (!TS) throw new Error('Legacy session is disposed');
    return TS;
  };

  // Names are adapter inputs, not new gameplay rules. Event/dialogue/location calls
  // are fixture entry points, not assertions that the world UI would permit them.
  const actions = {
    newGame: ({ name, seed: override = seed }) => { TS.Flow.newGame(name, override); },
    mainNewGame: ({ name }) => TS.Game.newGame(name),
    mainLoad: ({ slot }) => TS.Game.loadSlot(slot),
    locale: ({ lang }) => TS.Strings.setLang(lang),
    advance: () => TS.DM.advance(),
    choose: ({ index }) => TS.DM.choose(index),
    resolveMinigame: ({ tier, info }) => TS.DM.resolveMinigame(tier, info),
    abort: () => TS.DM.abort(),
    dialogue: ({ id, opts }) => !!TS.DM.start(id, opts),
    talk: ({ heroine }) => TS.Flow.startTalk(heroine),
    gift: ({ heroine, item }) => TS.Flow.giveGift(heroine, item),
    outing: ({ heroine, id }) => TS.Flow.startOuting(heroine, TS.Data.characters[heroine].outings.find((o) => o.id === id)),
    activity: ({ id }) => TS.Flow.doActivity(id),
    buy: ({ shop, item }) => TS.Flow.buy(shop, item),
    rest: () => TS.Flow.rest(),
    sleep: () => TS.Flow.sleep(),
    event: ({ id }) => TS.Flow.startEvent(TS.Data.eventsById[id]),
    beginForced: ({ step }) => TS.Flow.beginForced(step),
    placeAt: ({ map, spawn }) => TS.Flow.placeAt(map, spawn),
    save: ({ slot }) => TS.Save.save(slot),
    load: ({ slot }) => TS.Save.load(slot),
    listSaves: () => TS.Save.list(),
    removeSave: ({ slot }) => TS.Save.remove(slot),
    readSave: ({ slot }) => saveStorage.getItem(TS.Save._key(slot)),
  };
  return {
    get TS() { return active(); }, // explicit fixture setup/probes; not the differential interface
    get revision() { active(); return structuredClone(revision); },
    dispatch(command) {
      active();
      if (!Object.hasOwn(actions, command.type)) throw new Error(`Unknown legacy command: ${command.type}`);
      return structuredClone(actions[command.type](command));
    },
    snapshot() {
      active();
      const { GameState: g, DM, Flow } = TS;
      const { session } = DM;
      return structuredClone({
        state: initialized ? g.serialize() : null, rngState: g.rng.s >>> 0, mathRngState: mathRng.s >>> 0,
        dialogue: session && { id: session.id, graphId: session.d.id, nodeId: session.nodeId, opts: session.opts },
        view: DM.view, pending: Flow.pending, location: g.location, npc: Flow.loc, settlement: Flow.lastSettle,
        eventLog: g.eventLog, events: observedEvents,
      });
    },
    getView() { return structuredClone(active().DM.view); },
    getWarnings() { return [...active().warnings]; },
    exportSave(slot = 1) {
      const { Save } = active();
      return Save.save(slot) ? saveStorage.getItem(Save._key(slot)) : null;
    },
    importSave(payload) {
      const { Save } = active();
      const key = Save._key(IMPORT_SLOT), previous = saveStorage.getItem(key);
      saveStorage.setItem(key, payload);
      try { return Save.load(IMPORT_SLOT); }
      finally {
        if (previous === null) saveStorage.removeItem(key);
        else saveStorage.setItem(key, previous);
      }
    },
    drainEvents() { active(); return observedEvents.splice(0); },
    dispose() {
      if (!TS) return;
      TS.DM.abort();
      for (const cancel of unsubscribe.splice(0)) cancel();
      observedEvents.length = 0;
      TS = null;
    },
  };
}

module.exports = { createLegacySession, createMemoryStorage, loadHistoricalContent, STUBS };
