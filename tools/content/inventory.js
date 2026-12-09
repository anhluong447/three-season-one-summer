/* tools/content/inventory.js  —  R00.03 content inventory + graphs
 *
 * Run: node tools/content/inventory.js
 * Out: reports/phase-a/r00/content-inventory.json
 *      reports/phase-a/r00/content-inventory.md
 *      reports/phase-a/r00/content-graphs.json
 *
 * Counts are measured from the files; nothing here hardcodes expected totals.
 * Raw parsed JSON is kept separate from the `_k` / `_file` runtime indexes that
 * the real DataStore derives, so the inventory can name both.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const L = require('./lib');

// Keys the runtime passes to Effects.run(); `effectsOnBelief` is a heroine ->
// relationship-delta map and is not an effect list.
const EFFECT_LIST_KEYS = new Set(['effects', 'effectsOnComplete', 'effectsOnMiss', 'effectsOnCancel']);

const FAMILY_ORDER = [
  'config', 'tiles', 'characters', 'maps', 'decor', 'ambient', 'items', 'shops',
  'activities', 'journal', 'minigames', 'dialogue', 'events', 'endings',
  'promises', 'rival_actions', 'rumor_templates', 'relationship_profiles',
  'schedules', 'npc_schedules', 'villagers', 'villager_network', 'collectibles',
  'memories', 'strings',
];

function familyOfRel(fileRel) {
  const parts = fileRel.split('/');
  return parts.length > 1 ? parts[0] : parts[0].replace(/\.json$/, '');
}

function sourceAttribution(ctx) {
  const filesByFamily = {};
  const itemFile = {};
  const mapFile = {};
  const characterFile = {};
  const dialogueFile = {};
  const eventFile = {};
  const endingFile = {};

  for (const fileRel of Object.keys(ctx.raw)) {
    const fam = familyOfRel(fileRel);
    (filesByFamily[fam] = filesByFamily[fam] || []).push(fileRel);
    const value = ctx.raw[fileRel];
    const relPath = `data/${fileRel}`;
    if (fam === 'items') {
      for (const id of Object.keys(value)) itemFile[id] = relPath;
    } else if (fam === 'maps') {
      if (value && value.id) mapFile[value.id] = relPath;
    } else if (fam === 'characters') {
      if (value && value.id) characterFile[value.id] = relPath;
    } else if (fam === 'dialogue') {
      for (const id of Object.keys(value)) {
        dialogueFile[id] = relPath;
      }
    } else if (fam === 'events') {
      for (const e of (Array.isArray(value) ? value : [value])) if (e && e.id) eventFile[e.id] = relPath;
    } else if (fam === 'endings') {
      for (const e of (Array.isArray(value) ? value : [value])) if (e && e.id) endingFile[e.id] = relPath;
    }
  }
  for (const list of Object.values(filesByFamily)) list.sort();
  return { filesByFamily, itemFile, mapFile, characterFile, dialogueFile, eventFile, endingFile };
}

function nodeKind(node) {
  if (!node) return 'missing';
  if (node.branch) return 'branch';
  if (node.call) return 'call';
  if (node.minigame) return 'minigame';
  if (node.choices) return 'choice';
  if (node.text !== undefined) return 'line';
  if (node.end) return 'end';
  return 'effects';
}

/** Follows the real DialogueManager precedence (branch > call > minigame > choices > text > effects/end). */
function nodeEdges(node) {
  const out = [];
  if (!node) return out;
  if (node.branch) {
    for (const branch of node.branch) if (branch.next) out.push({ to: branch.next, kind: 'branch' });
    if (node.else) out.push({ to: node.else, kind: 'branch-else' });
    return out;
  }
  if (node.call) {
    if (node.next) out.push({ to: node.next, kind: 'call-return' });
    return out;
  }
  if (node.minigame) {
    for (const [tier, to] of Object.entries(node.next || {})) if (to) out.push({ to, kind: `minigame-${tier}` });
    return out;
  }
  if (node.choices) {
    node.choices.forEach((choice, index) => {
      if (choice.next) out.push({ to: choice.next, kind: `choice-${index}` });
    });
    return out;
  }
  if (node.next) out.push({ to: node.next, kind: node.text !== undefined ? 'line' : 'flow' });
  return out;
}

function reachableNodes(dialogue) {
  const nodes = (dialogue && dialogue.nodes) || {};
  const start = dialogue.start || 'start';
  const seen = new Set();
  const queue = [start];
  while (queue.length) {
    const id = queue.pop();
    if (seen.has(id) || !nodes[id]) continue;
    seen.add(id);
    for (const edge of nodeEdges(nodes[id])) queue.push(edge.to);
  }
  return seen;
}

/** Tarjan SCCs; returns cycles (SCC size > 1 or self-loop). */
function cyclesIn(nodeIds, edgesOf) {
  const index = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const cycles = [];
  let counter = 0;
  const strong = (v) => {
    index.set(v, counter); low.set(v, counter); counter++;
    stack.push(v); onStack.add(v);
    for (const w of edgesOf(v)) {
      if (!index.has(w)) { strong(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (onStack.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
    }
    if (low.get(v) === index.get(v)) {
      const comp = [];
      let w;
      do { w = stack.pop(); onStack.delete(w); comp.push(w); } while (w !== v);
      if (comp.length > 1 || edgesOf(v).includes(v)) cycles.push(comp.sort());
    }
  };
  for (const id of nodeIds) if (!index.has(id)) strong(id);
  return cycles;
}

function dialogueGraph(id, dialogue) {
  const nodes = dialogue.nodes || {};
  const nodeIds = Object.keys(nodes);
  const edges = [];
  const edgesByKind = {};
  for (const nid of nodeIds) {
    for (const edge of nodeEdges(nodes[nid])) {
      edges.push({ from: nid, to: edge.to, kind: edge.kind, missing: !nodes[edge.to] });
      edgesByKind[edge.kind] = (edgesByKind[edge.kind] || 0) + 1;
    }
  }
  const reachable = reachableNodes(dialogue);
  const unreachable = nodeIds.filter((nid) => !reachable.has(nid)).sort();
  const terminals = nodeIds.filter((nid) => nodeKind(nodes[nid]) === 'end'
    || (nodeKind(nodes[nid]) === 'line' && !nodes[nid].next)
    || (nodeKind(nodes[nid]) === 'effects' && !nodes[nid].next)).sort();
  const calls = nodeIds.filter((nid) => nodes[nid] && nodes[nid].call)
    .map((nid) => ({ node: nid, dialogue: nodes[nid].call }));
  const cycles = cyclesIn(nodeIds, (nid) => nodeEdges(nodes[nid]).map((e) => e.to));
  return {
    nodes: nodeIds.length,
    edges: edges.length,
    edgesByKind,
    start: dialogue.start || 'start',
    startExists: !!nodes[dialogue.start || 'start'],
    terminals,
    unreachable,
    cycles,
    calls,
  };
}

function mapReachability(TS) {
  const start = (TS.Data.config || {}).startMap || 'home';
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const id = queue.pop();
    const map = TS.Data.maps[id];
    if (!map) continue;
    for (const transition of map.transitions || []) {
      if (!seen.has(transition.to) && TS.Data.maps[transition.to]) {
        seen.add(transition.to);
        queue.push(transition.to);
      }
    }
  }
  return {
    start,
    reachable: [...seen].sort(),
    unreachable: Object.keys(TS.Data.maps).filter((id) => !seen.has(id)).sort(),
  };
}

function mapGraph(TS) {
  const nodes = [];
  const edges = [];
  for (const id of Object.keys(TS.Data.maps).sort()) {
    const map = TS.Data.maps[id];
    nodes.push({ id, name: map.name, indoor: !!map.indoor, w: map.w, h: map.h, bgm: map.bgm });
    (map.transitions || []).forEach((transition, index) => {
      edges.push({
        from: id,
        to: transition.to,
        spawn: transition.spawn || null,
        kind: 'transition',
        index,
        rect: { x: transition.x, y: transition.y, w: transition.w || 1, h: transition.h || 1 },
        missingSpawn: !(TS.Data.maps[transition.to] && TS.Data.maps[transition.to].spawns
          && TS.Data.maps[transition.to].spawns[transition.spawn]),
      });
    });
  }
  const rooftop = edges.filter((e) => (e.from === 'rooftop' && e.to === 'library')
    || (e.from === 'library' && e.to === 'rooftop'));
  return {
    nodes,
    edges,
    links: edges.map((e) => `${e.from} -> ${e.to}${e.spawn ? ' (spawn ' + e.spawn + ')' : ''}`),
    rooftopLibraryLinks: rooftop,
    mermaid: ['graph LR']
      .concat(nodes.map((n) => `  ${n.id}["${n.name}"]`))
      .concat(edges.map((e) => `  ${e.from} -->|${e.spawn || 'default'}| ${e.to}`)),
    dot: ['digraph maps {', '  rankdir=LR;']
      .concat(nodes.map((n) => `  ${n.id} [label="${n.name}"];`))
      .concat(edges.map((e) => `  ${e.from} -> ${e.to} [label="${e.spawn || 'default'}"];`))
      .concat(['}']),
  };
}

function dialogueGraphs(TS) {
  const perDialogue = {};
  const calls = [];
  for (const id of Object.keys(TS.Data.dialogues).sort()) {
    const graph = dialogueGraph(id, TS.Data.dialogues[id]);
    perDialogue[id] = graph;
    for (const call of graph.calls) calls.push({ from: id, node: call.node, to: call.dialogue });
  }
  const dialogueIds = Object.keys(TS.Data.dialogues);
  const callCycles = cyclesIn(dialogueIds, (id) => {
    const g = perDialogue[id];
    return g ? g.calls.map((c) => c.dialogue).filter((target) => TS.Data.dialogues[target]) : [];
  });
  const totals = {
    dialogues: dialogueIds.length,
    nodes: Object.values(perDialogue).reduce((sum, g) => sum + g.nodes, 0),
    edges: Object.values(perDialogue).reduce((sum, g) => sum + g.edges, 0),
    unreachableNodes: Object.values(perDialogue).reduce((sum, g) => sum + g.unreachable.length, 0),
    cycles: Object.values(perDialogue).reduce((sum, g) => sum + g.cycles.length, 0),
    callEdges: calls.length,
  };
  const edgesByKind = {};
  for (const g of Object.values(perDialogue)) {
    for (const [kind, n] of Object.entries(g.edgesByKind)) edgesByKind[kind] = (edgesByKind[kind] || 0) + n;
  }
  return { totals, edgesByKind, calls, callCycles, perDialogue };
}

function eventGraph(TS) {
  const byTrigger = { meet: [], menu: [], enter: [], forced: [] };
  const prerequisites = [];
  const promiseLinks = [];
  const dialogues = new Set();
  for (const event of TS.Data.events) {
    if (byTrigger[event.trigger]) byTrigger[event.trigger].push(event.id);
    dialogues.add(event.dialogue);
    for (const leaf of L.conditionLeaves(event.cond)) {
      const parsed = TS.Conditions.parse(leaf);
      if (parsed.lhs && parsed.lhs.startsWith('ev.')) {
        prerequisites.push({ event: event.id, requires: parsed.lhs.slice(3), expr: leaf });
      }
    }
  }
  for (const [id, promise] of Object.entries(TS.Data.promises || {})) {
    promiseLinks.push({ promise: id, event: promise.targetEvent || null });
  }
  return {
    byTrigger,
    counts: Object.fromEntries(Object.entries(byTrigger).map(([k, v]) => [k, v.length])),
    prerequisites,
    promiseLinks,
    dialogues: [...dialogues].filter(Boolean).sort(),
  };
}

function saveInventory(ctx) {
  const schema = ctx.saveSchema || {};
  return {
    stateVersion: schema.stateVersion,
    migration: schema.migration,
    payload: schema.payload,
    slots: schema.slots,
    stateFields: schema.stateFields,
    metaFields: schema.metaFields,
    photos: {
      max: L.maxPhotos(),
      subjectIds: ctx.TS ? ctx.TS.Data.heroineIds.slice() : [],
      recordFields: ['id', 'day', 'slot', 'map', 'place', 'who', 'img'],
      source: 'js/game/Collect.js',
    },
    sources: {
      defaults: schema.defaultsSource,
      meta: schema.metaSource,
      migration: schema.migration && schema.migration.source,
    },
  };
}

function artInventory(ctx) {
  const art = (ctx.TS && ctx.TS.Data.art) || {};
  const checkPath = (relPath) => (relPath ? L.sourceExists(relPath) : null);
  const slots = (obj) => Object.fromEntries(Object.entries(obj || {})
    .filter(([key]) => key[0] !== '_')
    .map(([key, value]) => [key, value === null ? { configured: false } : { configured: true, path: value, exists: checkPath(value) }]));
  const backgrounds = Object.fromEntries(Object.entries(art.backgrounds || {})
    .filter(([key]) => key[0] !== '_')
    .map(([key, value]) => [key, {
      colors: value && Array.isArray(value.colors) ? value.colors : null,
      image: value && value.image ? value.image : null,
      imageExists: value && value.image ? checkPath(value.image) : null,
    }]));
  const audio = Object.fromEntries(Object.entries(art.audio || {})
    .filter(([key]) => key[0] !== '_')
    .map(([key, value]) => [key, value ? { configured: true, path: value, exists: checkPath(value) } : { configured: false }]));
  const embedded = (() => {
    try {
      const stat = fs.statSync(path.join(L.ROOT, 'js/game/EmbeddedArt.js'));
      return { path: 'js/game/EmbeddedArt.js', bytes: stat.size };
    } catch (e) { return null; }
  })();
  return {
    readme: art._readme || null,
    sprites: slots(art.sprites),
    portraits: slots(art.portraits),
    tiles: slots(art.tiles),
    backgrounds,
    audio,
    heroineColors: art.heroineColors || {},
    embedded,
    configuredCounts: {
      sprites: Object.values(slots(art.sprites)).filter((v) => v.configured).length,
      portraits: Object.values(slots(art.portraits)).filter((v) => v.configured).length,
      tiles: Object.values(slots(art.tiles)).filter((v) => v.configured).length,
      backgrounds: Object.values(backgrounds).filter((v) => v.image).length,
      audio: Object.values(audio).filter((v) => v.configured).length,
    },
  };
}

function stringsInventory(ctx) {
  const TS = ctx.TS;
  const defaults = TS.Strings.defaults;
  const vi = TS.Strings.tables.vi || {};
  const defaultKeys = Object.keys(defaults);
  const viKeys = Object.keys(vi);
  const dialogueIds = new Set(Object.keys(TS.Data.dialogues));
  const familyOfKey = (key) => {
    if (key.startsWith('ui.')) return 'ui';
    const first = key.split('.')[0];
    if (dialogueIds.has(first)) return 'dialogue';
    const prefixes = ['char', 'item', 'event', 'act', 'journal', 'ending', 'collect', 'villager', 'ambient', 'map', 'mg', 'friend', 'scar'];
    for (const prefix of prefixes) if (key.startsWith(prefix + '.')) return prefix;
    return 'other';
  };
  const group = (keys) => {
    const out = {};
    for (const key of keys) {
      const fam = familyOfKey(key);
      out[fam] = (out[fam] || 0) + 1;
    }
    return out;
  };
  const missing = defaultKeys.filter((key) => vi[key] === undefined);
  const extra = viKeys.filter((key) => defaults[key] === undefined);
  const dynamicPatterns = L.dynamicStringPatterns();
  const isDynamicKey = (key) => dynamicPatterns.some((pattern) => key.startsWith(pattern.prefix)
    && key.endsWith(pattern.suffix) && key.length > pattern.prefix.length + pattern.suffix.length);
  const extraDynamic = extra.filter(isDynamicKey);
  const extraStale = extra.filter((key) => !isDynamicKey(key));
  const empty = viKeys.filter((key) => !String(vi[key] === undefined ? '' : vi[key]).trim());
  const identical = viKeys.filter((key) => defaults[key] !== undefined && String(defaults[key]) === String(vi[key]));
  const placeholderCounts = {};
  for (const text of Object.values(defaults).concat(Object.values(vi))) {
    const matches = String(text).match(/\{\w+\}/g) || [];
    for (const match of matches) placeholderCounts[match] = (placeholderCounts[match] || 0) + 1;
  }
  return {
    keys: {
      defaults: defaultKeys.length,
      ui: Object.keys(TS.Strings.defaults).filter((k) => k.startsWith('ui.')).length,
      vi: viKeys.length,
      viFileKeys: Object.keys((ctx.raw['strings/vi.json'] || {})).length,
    },
    byFamily: group(defaultKeys),
    locales: {
      available: TS.Strings.languages(),
      loadedTables: Object.keys(TS.Strings.tables),
      vi: {
        present: viKeys.length,
        missing: missing.length,
        missingByFamily: group(missing),
        missingKeys: missing.slice().sort(),
        extra: extra.length,
        extraByFamily: group(extra),
        extraDynamic: extraDynamic.length,
        extraDynamicKeys: extraDynamic.sort(),
        extraStale: extraStale.length,
        extraStaleKeys: extraStale.sort(),
        emptyValues: empty.sort(),
        identicalToEnglish: identical.length,
        fallbackPolicy: 'Strings.get falls back to the inline English default when a vi key is absent: intentional fallback, not a lookup error.',
      },
    },
    placeholders: {
      counts: placeholderCounts,
      knownTokens: ['player', 'nick', 'heroine', 'day', 'money', 'weekday', 'weather', 'name', 'n', 'max', 'd', 'slot', 'lvl', 'item'],
    },
  };
}


function referenceInventory(ctx) {
  const effects = {};
  const expressions = {};
  const conditionRefs = [];
  const byVariable = {};
  let leaves = 0;
  const visit = (value, trail) => {
    if (Array.isArray(value)) { value.forEach((item, index) => visit(item, `${trail}[${index}]`)); return; }
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      const path = `${trail}.${key}`;
      if (key === 'cond' || key === 'when') {
        for (const leaf of L.conditionLeaves(item)) {
          if (typeof leaf !== 'string') continue;
          leaves++;
          expressions[leaf] = (expressions[leaf] || 0) + 1;
          const token = leaf.trim().split(/\s+/)[0];
          byVariable[token] = (byVariable[token] || 0) + 1;
          if (conditionRefs.length < 60) conditionRefs.push({ expression: leaf, path });
        }
      }
      if (EFFECT_LIST_KEYS.has(key) && item) {
        const list = Array.isArray(item) ? item : key === 'effects' ? [item] : [];
        list.forEach((effect, index) => {
          if (typeof effect !== 'string') return;
          const command = effect.trim().split(/\s+/)[0];
          const entry = effects[command] || (effects[command] = { count: 0, samples: [] });
          entry.count++;
          if (entry.samples.length < 8) entry.samples.push({ effect, path: Array.isArray(item) ? `${path}[${index}]` : path });
        });
      }
      visit(item, path);
    }
  };
  for (const [relPath, value] of Object.entries(ctx.raw)) visit(value, `data/${relPath}`);
  const runtimeFlags = L.runtimeFlagWrites();
  return {
    effects: Object.fromEntries(Object.entries(effects).sort(([a], [b]) => (a < b ? -1 : 1))),
    effectTotal: Object.values(effects).reduce((sum, entry) => sum + entry.count, 0),
    conditions: {
      leaves,
      distinct: Object.keys(expressions).length,
      byVariable: Object.fromEntries(Object.entries(byVariable).sort(([a], [b]) => (a < b ? -1 : 1))),
      expressions: Object.fromEntries(Object.entries(expressions).sort(([a], [b]) => (a < b ? -1 : 1))),
      samples: conditionRefs,
    },
    flags: {
      runtimeLiterals: runtimeFlags.literal,
      runtimePrefixes: runtimeFlags.prefixes,
      note: 'Condition-read flags and data-written flags are cross-checked in content-validation.json.',
    },
  };
}

function buildInventory(ctx) {
  const TS = ctx.TS;
  const sources = sourceAttribution(ctx);
  const Data = TS.Data;
  const strings = stringsInventory(ctx);

  const characters = Data.heroineIds.map((id) => {
    const c = Data.characters[id];
    const talkPools = {};
    for (const [stage, ids] of Object.entries(c.talkPools || {})) talkPools[stage] = ids.slice();
    return {
      id,
      order: c.order,
      name: c.name,
      title: c.title,
      file: sources.characterFile[id] || null,
      gifts: {
        likes: (c.likes || []).slice(),
        dislikes: (c.dislikes || []).slice(),
        likeTags: (c.likeTags || []).slice(),
        dislikeTags: (c.dislikeTags || []).slice(),
        tagWeights: Object.assign({}, c.tagWeights || {}),
      },
      talkPools,
      outings: (c.outings || []).map((outing) => ({
        id: outing.id,
        label: outing.label,
        dialogue: outing.dialogue,
        slots: outing.slots || [],
        cost: outing.cost || 0,
        cooldown: outing.cooldown,
        cond: outing.cond,
      })),
      idleLineStages: Object.keys(c.idleLines || {}),
      giftReactionLevels: Object.keys(c.giftReactions || {}),
      itemLines: Object.keys(c.itemLines || {}),
      stageNames: (c.stageNames || []).length,
      nicknames: (c.nicknames || []).length,
      bioParagraphs: (c.bio || []).length,
    };
  });

  const mapRecords = Object.keys(Data.maps).sort().map((id) => {
    const map = Data.maps[id];
    const tilesUsed = [...new Set((map.rows || []).join(''))].sort();
    return {
      id,
      name: map.name,
      file: sources.mapFile[id] || null,
      bgm: map.bgm,
      indoor: !!map.indoor,
      w: map.w,
      h: map.h,
      rows: map.rows.slice(),
      rowWidths: [...new Set(map.rows.map((row) => row.length))],
      tilesUsed,
      spawns: Object.assign({}, map.spawns || {}),
      anchors: Object.assign({}, map.anchors || {}),
      transitions: (map.transitions || []).map((t, index) => ({
        index,
        x: t.x,
        y: t.y,
        w: t.w || 1,
        h: t.h || 1,
        to: t.to,
        spawn: t.spawn || null,
        blocked: t.blocked || null,
      })),
      hotspots: (map.hotspots || []).map((h) => ({
        id: h.id,
        x: h.x,
        y: h.y,
        w: h.w || 1,
        h: h.h || 1,
        label: h.label,
        icon: h.icon || null,
        model: h.model || null,
        cond: h.cond,
        slots: h.slots || null,
        alwaysShow: !!h.alwaysShow,
        hasText: h.text !== undefined,
        entries: (h.entries || []).map((e) => ({ kind: e.kind, id: e.id || null })),
      })),
      ambient: (map.ambient || []).map((a) => ({
        id: a.id,
        name: a.name,
        x: a.x,
        y: a.y,
        lines: (a.lines || []).length,
        barks: (a.barks || []).length,
      })),
      hotspotCount: (map.hotspots || []).length,
      transitionCount: (map.transitions || []).length,
      anchorCount: Object.keys(map.anchors || {}).length,
      spawnCount: Object.keys(map.spawns || {}).length,
    };
  });
  // decor counts must come from raw decor, not the map object
  const decorRaw = ctx.raw['decor.json'] || {};
  for (const record of mapRecords) record.decor = (decorRaw[record.id] || []).length;

  const dialogues = Object.keys(Data.dialogues).sort().map((id) => {
    const dialogue = Data.dialogues[id];
    const graph = dialogueGraph(id, dialogue);
    const kindCounts = {};
    const nodeIds = [];
    for (const [nid, node] of Object.entries(dialogue.nodes || {})) {
      nodeIds.push(nid);
      const kind = nodeKind(node);
      kindCounts[kind] = (kindCounts[kind] || 0) + 1;
    }
    return {
      id,
      file: dialogue._file ? `data/${dialogue._file}` : sources.dialogueFile[id] || null,
      start: dialogue.start || 'start',
      heroine: dialogue.heroine || null,
      bg: dialogue.bg || null,
      cond: dialogue.cond,
      nodes: nodeIds.length,
      nodeIds,
      kindCounts,
      choices: Object.values(dialogue.nodes || {}).reduce((sum, node) => sum + ((node.choices || []).length), 0),
      edges: graph.edges,
      terminals: graph.terminals.length,
      unreachable: graph.unreachable,
      cycles: graph.cycles,
      calls: graph.calls,
      reachableNodes: graph.nodes - graph.unreachable.length,
    };
  });

  const events = L.sortById(Data.events.map((event) => ({
    id: event.id,
    file: event._file ? `data/${event._file}` : sources.eventFile[event.id] || null,
    trigger: event.trigger,
    dialogue: event.dialogue,
    heroine: event.heroine || null,
    stage: event.stage === undefined ? null : event.stage,
    place: event.place || null,
    cond: event.cond === undefined ? null : event.cond,
    priority: event.priority === undefined ? 0 : event.priority,
    slotCost: event.slotCost === undefined ? 1 : event.slotCost,
    journal: event.journal === undefined ? null : event.journal,
    finale: !!event.finale,
    repeatable: !!event.repeatable,
    cooldown: event.cooldown === undefined ? null : event.cooldown,
    random: !!event.random,
    chance: event.chance === undefined ? null : event.chance,
    menuLabel: event.menuLabel === undefined ? null : event.menuLabel,
  })));

  const endings = Data.endings.map((ending) => ({
    id: ending.id,
    file: sources.endingFile[ending.id] || null,
    title: ending.title,
    cond: ending.cond,
    priority: ending.priority === undefined ? 0 : ending.priority,
    bg: ending.bg || null,
    epilogueParagraphs: (ending.epilogue || []).length,
  }));

  const itemIds = Object.keys(Data.items).sort();
  const items = itemIds.map((id) => {
    const item = Data.items[id];
    const affinity = {};
    for (const heroine of Data.heroineIds) affinity[heroine] = TS.Affection.giftLevel(heroine, id);
    return {
      id,
      file: sources.itemFile[id] || null,
      name: item.name,
      desc: item.desc,
      price: item.price,
      tags: item.tags || [],
      icon: item.icon || null,
      giftAffinity: affinity,
    };
  });

  const activities = Object.keys(Data.activities).map((id) => {
    const activity = Data.activities[id];
    return {
      id,
      label: activity.label,
      desc: activity.desc,
      slots: activity.slots || [],
      cond: activity.cond,
      price: activity.price || 0,
      earn: activity.earn || 0,
      stat: activity.stat || {},
      flag: activity.flag || null,
      consume: activity.consume || {},
      slotsCost: activity.slots_cost === undefined ? 1 : activity.slots_cost,
      minigame: activity.minigame || null,
      results: activity.results ? Object.keys(activity.results) : [],
      flavor: (activity.flavor || []).length,
    };
  }).sort((a, b) => (a.id < b.id ? -1 : 1));

  const shops = Object.keys(Data.shops).sort().map((id) => {
    const shop = Data.shops[id];
    return { id, name: shop.name, greeting: shop.greeting, stock: (shop.stock || []).slice() };
  });

  const journal = Object.keys(Data.journal).sort().map((id) => {
    const entry = Data.journal[id];
    return { id, title: entry.title, text: entry.text };
  });

  const minigames = {};
  for (const name of Object.keys(Data.minigames).sort()) {
    const game = Data.minigames[name];
    const base = { file: `data/minigames/${name}.json`, readme: game._readme || null };
    if (name === 'quiz') base.records = { questions: (game.questions || []).length, keys: Object.keys(game) };
    else if (name === 'cooking') base.records = { recipes: Object.keys(game.recipes || {}) };
    else if (name === 'fishing') base.records = { fish: (game.fish || []).map((f) => f.id), casts: game.casts };
    else if (name === 'piano') base.records = { songs: Object.keys(game.songs || {}) };
    else if (name === 'race') base.records = { rounds: game.rounds, base: game.miraBase };
    else base.records = { keys: Object.keys(game) };
    minigames[name] = base;
  }

  const promises = {};
  for (const [id, promise] of Object.entries(Data.promises || {})) {
    promises[id] = {
      owner: promise.owner,
      dueDay: promise.dueDay,
      slots: promise.slots || [],
      place: promise.place || null,
      targetEvent: promise.targetEvent || null,
      offerFromDay: promise.offerFromDay,
      offerUntilDay: promise.offerUntilDay,
      importance: promise.importance || null,
      effects: {
        complete: (promise.effectsOnComplete || []).length,
        miss: (promise.effectsOnMiss || []).length,
        cancel: (promise.effectsOnCancel || []).length,
      },
    };
  }

  const rivalActions = Object.keys(Data.rival_actions || {}).sort().map((id) => {
    const action = Data.rival_actions[id];
    return { id, allowedPhases: action.allowedPhases || [], requiresIntel: action.requiresIntel || null };
  });

  const rumors = Object.keys(Data.rumor_templates || {}).sort().map((id) => {
    const rumor = Data.rumor_templates[id];
    return { id, sourceNpc: rumor.sourceNpc || null, subjects: rumor.subjects || [], truth: rumor.truth || null };
  });

  const relationshipProfiles = Object.keys(Data.relationship_profiles || {}).sort().map((id) => {
    const profile = Data.relationship_profiles[id];
    return {
      id,
      defaults: profile.defaults || {},
      traits: Object.keys(profile.traits || {}),
      descriptions: Object.keys(profile.descriptions || {}),
    };
  });

  const schedules = {};
  for (const [heroine, schedule] of Object.entries(Data.schedules || {})) {
    schedules[heroine] = {
      default: schedule.default || {},
      rules: (schedule.rules || []).map((rule) => ({ when: rule.when, place: rule.place })),
    };
  }

  const npcSchedules = {};
  for (const [npc, groups] of Object.entries(Data.npc_schedules || {})) {
    const flat = {};
    for (const [group, slots] of Object.entries(groups || {})) {
      flat[group] = Object.fromEntries(Object.entries(slots).map(([slot, value]) => [slot, {
        map: value.map, x: value.x, y: value.y, dir: value.dir, activity: value.activity, dialogue: value.dialogue,
      }]));
    }
    npcSchedules[npc] = flat;
  }

  const villagerIds = Object.keys(Data.villagers || {}).filter((id) => !['levels', 'levelNames', 'gen'].includes(id)).sort();
  const villagers = villagerIds.map((id) => {
    const villager = Data.villagers[id];
    return {
      id,
      file: 'data/villagers.json',
      name: villager.name || null,
      likes: villager.likes || [],
      chatLevels: (villager.chat || []).map((c) => c.level),
      gossipLevels: (villager.gossip || []).map((c) => c.level),
      favor: villager.favor ? { item: villager.favor.item, effects: villager.favor.effects || [] } : null,
      bond: villager.bond ? { effects: villager.bond.effects || [] } : null,
    };
  });
  const villagerNetwork = (Data.villager_network && Data.villager_network.edges) || [];

  const collectibleSets = Data.collectibles ? Data.collectibles.sets || {} : {};
  const collectibleItems = Data.collectibles ? Data.collectibles.items || [] : [];
  const collectibles = {
    sets: Object.keys(collectibleSets).sort().map((id) => ({
      id,
      name: collectibleSets[id].name,
      hint: collectibleSets[id].hint,
      rewards: (collectibleSets[id].rewards || []).map((r) => ({ need: r.need, effects: r.effects || [] })),
      itemCount: collectibleItems.filter((item) => item.set === id).length,
    })),
    items: collectibleItems.map((item) => ({
      id: item.id, set: item.set, name: item.name, map: item.map, x: item.x, y: item.y, icon: item.icon || null,
    })),
  };

  const memories = {
    memories: Object.keys((Data.memories && Data.memories.memories) || {}).sort(),
    scars: Object.keys((Data.memories && Data.memories.scars) || {}).sort().map((id) => {
      const scar = Data.memories.scars[id];
      return { id, severity: scar.severity, maxRepairSteps: scar.maxRepairSteps, repairSteps: scar.repairSteps || [] };
    }),
  };

  const tiles = Object.keys(Data.tiles || {}).sort().map((id) => ({
    id, name: Data.tiles[id].name, solid: !!Data.tiles[id].solid, deco: Data.tiles[id].deco || null, anim: Data.tiles[id].anim || null,
  }));

  const decor = {};
  for (const [mapId, entries] of Object.entries(decorRaw)) {
    decor[mapId] = {
      count: entries.length,
      solid: entries.filter((e) => e.solid).length,
      models: [...new Set(entries.map((e) => e.m || e.type).filter(Boolean))].sort(),
      entries: entries.map((e) => (e && e.type
        ? { type: e.type, x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2, h: e.h, lights: !!e.lights }
        : { m: e.m, x: e.x, y: e.y, solid: !!e.solid, r: e.r, w: e.w, h: e.h, hy: e.hy })),
    };
  }

  const ambientRaw = ctx.raw['ambient.json'] || { barks: {}, critters: {} };
  const ambient = {
    barks: Object.fromEntries(Object.entries(ambientRaw.barks || {}).map(([group, lines]) => [group, { count: lines.length, samples: lines.slice(0, 3) }])),
    critters: ambientRaw.critters || {},
    mapNpcs: Object.fromEntries(Object.keys(Data.maps).sort().map((id) => [id, (Data.maps[id].ambient || []).map((a) => ({
      id: a.id, name: a.name, x: a.x, y: a.y, lines: (a.lines || []).length, barks: (a.barks || []).length,
    }))])),
  };

  const inventory = {
    schemaVersion: 1,
    milestone: 'R00',
    task: 'R00.03 — content audit',
    generator: {
      command: 'node tools/content/inventory.js',
      tools: ['tools/content/lib.js', 'tools/content/inventory.js'],
      dataLayerModules: ctx.loadedModules,
      method: 'Real core data layer (DataStore/Conditions/Effects/GameState) executed in a vm context without DOM, clock or storage; the context is a convenience wrapper, not a security boundary, because it runs the checkout\'s own JavaScript with full host privileges.',
    },
    generatedAt: new Date().toISOString(),
    sourceModel: {
      raw: 'data/**/*.json parsed from disk and hashed before any mutation; derived fields are never written back.',
      runtime: 'TS.Data built by the real core data layer (util/Strings/Conditions/DataStore/GameState/Effects/managers) in a vm context; `_k` and `_file` exist only on these copies.',
      caveat: 'The vm data layer is not the R00.04 runtime oracle: no Flow/EventManager/DialogueManager session is started and no game state advances. The vm is not a sandbox: audit only a trusted checkout.',
    },
    baseline: {
      repository: L.repositoryRevision(),
      contentSource: {
        path: 'data/**/*.json',
        fileCount: ctx.fileCount,
        bytes: ctx.bytes,
        aggregateSha256: ctx.contentHash,
      },
      sourceManifest: (() => {
        const manifest = L.sourceManifest();
        if (!manifest) return { found: false };
        const manifestHash = manifest.content && manifest.content.hash;
        return {
          found: true,
          path: `${L.REPORT_DIR}/source-manifest.json`,
          milestone: manifest.milestone,
          task: manifest.task,
          revisionHead: manifest.revision && manifest.revision.head,
          contentFileCount: manifest.content && manifest.content.fileCount,
          contentHash: manifestHash,
          matchesCurrentContent: manifestHash === ctx.contentHash,
          matchesCurrentFileCount: !!manifest.content && manifest.content.fileCount === ctx.fileCount,
        };
      })(),
      historicalArtifacts: L.historicalArtifacts(),
      contentDirty: L.repositoryRevision().dataDirty,
    },
    counts: {
      files: ctx.fileCount,
      bytes: ctx.bytes,
      families: Object.fromEntries(FAMILY_ORDER.map((family) => [family, {
        files: (sources.filesByFamily[family] || []).length,
        records: 0,
      }])),
      characters: characters.length,
      maps: mapRecords.length,
      dialogue: dialogues.length,
      dialogueNodes: dialogues.reduce((sum, d) => sum + d.nodes, 0),
      events: events.length,
      endings: endings.length,
      items: items.length,
      shops: shops.length,
      activities: activities.length,
      journal: journal.length,
      minigames: Object.keys(minigames).length,
      promises: Object.keys(promises).length,
      rivalActions: rivalActions.length,
      rumorTemplates: rumors.length,
      relationshipProfiles: relationshipProfiles.length,
      schedules: Object.keys(schedules).length,
      npcSchedules: Object.keys(npcSchedules).length,
      villagers: villagers.length,
      villagerNetworkEdges: villagerNetwork.length,
      collectibleSets: collectibles.sets.length,
      collectibleItems: collectibles.items.length,
      memories: memories.memories.length,
      scars: memories.scars.length,
      tiles: tiles.length,
      decorMaps: Object.keys(decor).length,
      decorEntries: Object.values(decor).reduce((sum, d) => sum + d.count, 0),
      stringsDefaults: strings.keys.defaults,
      stringsVi: strings.keys.vi,
    },
    files: ctx.files.map((file) => ({ ...file, family: familyOfRel(file.path.slice('data/'.length)) })),
    families: {
      characters,
      maps: mapRecords,
      dialogue: dialogues,
      events,
      endings,
      items,
      shops,
      activities,
      journal,
      minigames,
      promises,
      rival_actions: rivalActions,
      rumor_templates: rumors,
      relationship_profiles: relationshipProfiles,
      schedules,
      npc_schedules: npcSchedules,
      villagers,
      villager_network: villagerNetwork,
      collectibles,
      memories,
      tiles,
      decor,
      ambient,
      config: Data.config,
      strings: {
        uiKeys: Object.keys(ctx.raw['strings/ui.json'] || {}).length,
        viKeys: Object.keys(ctx.raw['strings/vi.json'] || {}).length,
        ...strings,
      },
    },
    references: referenceInventory(ctx),
    assets: {
      art: artInventory(ctx),
      audio: { synthesizedTracks: L.proceduralTracks(), swapTableSource: 'data/art.json#audio' },
    },
    save: saveInventory(ctx),
    indexes: {
      runtime: {
        heroines: Data.heroineIds,
        maps: Object.keys(Data.maps).sort(),
        dialogues: Object.keys(Data.dialogues).sort(),
        events: [...new Set(Data.events.map((event) => event.id))].sort(),
        items: itemIds,
        activities: Object.keys(Data.activities),
        shops: Object.keys(Data.shops),
        endings: Data.endings.map((e) => e.id),
        schedules: Object.keys(Data.schedules).sort(),
        minigames: Object.keys(Data.minigames).sort(),
        stringsKeys: strings.keys.defaults,
      },
      derivedMetadata: {
        counts: {
          characterK: Data.heroineIds.length,
          mapK: Object.keys(Data.maps).length,
          dialogueNodeK: dialogues.reduce((sum, script) => sum + script.nodes, 0),
          eventK: Data.events.length,
          itemK: itemIds.length,
          activityK: Object.keys(Data.activities).length,
          shopK: Object.keys(Data.shops).length,
          journalK: Object.keys(Data.journal).length,
          endingK: Data.endings.length,
          hotspotK: Object.values(Data.maps).reduce((sum, map) => sum + (map.hotspots || []).length, 0),
          ambientK: Object.values(Data.maps).reduce((sum, map) => sum + (map.ambient || []).length, 0),
          dialogueFiles: [...new Set(dialogues.map((script) => script.file).filter(Boolean))].length,
        },
        samples: {
          characters: Data.heroineIds.map((id) => Data.characters[id]._k),
          maps: Object.keys(Data.maps).sort().map((id) => Data.maps[id]._k),
          events: Data.events.slice(0, 3).map((e) => e._k),
          items: itemIds.slice(0, 3).map((id) => Data.items[id]._k),
          dialogueNodes: dialogues.slice(0, 3).map((script) => `${script.id}.${script.start}`),
        },
        note: 'Raw JSON is parsed and hashed without derived fields; `_k`/`_file` are added only on the runtime TS.Data copies. Counts above are complete; sample lists are representative.',
      },
    },
    load: {
      warnings: ctx.loadWarnings,
      errors: ctx.loadError ? [ctx.loadError.message] : [],
      parseErrors: ctx.parseErrors,
      duplicateJsonKeys: ctx.duplicateKeys,
    },
  };

  // family file-level record counts for the summary table
  for (const family of FAMILY_ORDER) {
    const entry = inventory.counts.families[family];
    if (!entry) continue;
    if (family === 'characters') entry.records = characters.length;
    else if (family === 'maps') entry.records = mapRecords.length;
    else if (family === 'dialogue') entry.records = dialogues.length;
    else if (family === 'events') entry.records = events.length;
    else if (family === 'endings') entry.records = endings.length;
    else if (family === 'items') entry.records = items.length;
    else if (family === 'shops') entry.records = shops.length;
    else if (family === 'activities') entry.records = activities.length;
    else if (family === 'journal') entry.records = journal.length;
    else if (family === 'minigames') entry.records = Object.keys(minigames).length;
    else if (family === 'promises') entry.records = Object.keys(promises).length;
    else if (family === 'rival_actions') entry.records = rivalActions.length;
    else if (family === 'rumor_templates') entry.records = rumors.length;
    else if (family === 'relationship_profiles') entry.records = relationshipProfiles.length;
    else if (family === 'schedules') entry.records = Object.keys(schedules).length;
    else if (family === 'npc_schedules') entry.records = Object.keys(npcSchedules).length;
    else if (family === 'villagers') entry.records = villagers.length;
    else if (family === 'villager_network') entry.records = villagerNetwork.length;
    else if (family === 'collectibles') entry.records = collectibles.sets.length + collectibles.items.length;
    else if (family === 'memories') entry.records = memories.memories.length + memories.scars.length;
    else if (family === 'tiles') entry.records = tiles.length;
    else if (family === 'decor') entry.records = Object.values(decor).reduce((sum, d) => sum + d.count, 0);
    else if (family === 'ambient') entry.records = Object.values(ambient.mapNpcs).reduce((sum, list) => sum + list.length, 0) + Object.keys(ambient.barks).length + Object.values(ambient.critters).reduce((sum, list) => sum + list.length, 0);
    else if (family === 'config') entry.records = 1;
    else if (family === 'strings') entry.records = strings.keys.defaults;
  }

  const graphs = {
    schemaVersion: 1,
    milestone: 'R00',
    task: 'R00.03 — content graphs',
    generatedAt: new Date().toISOString(),
    contentHash: ctx.contentHash,
    maps: mapGraph(TS),
    mapReachability: mapReachability(TS),
    dialogue: dialogueGraphs(TS),
    events: eventGraph(TS),
    save: saveInventory(ctx),
    eventTeleports: TS.Data.events.filter((event) => event.place).map((event) => ({
      event: event.id,
      map: event.place.map,
      spawn: event.place.spawn || null,
      mapExists: !!TS.Data.maps[event.place.map],
      spawnExists: !!(TS.Data.maps[event.place.map] && TS.Data.maps[event.place.map].spawns && TS.Data.maps[event.place.map].spawns[event.place.spawn]),
    })),
    transitions: (() => {
      const edges = [];
      for (const [heroine, schedule] of Object.entries(Data.schedules || {})) {
        const places = [];
        for (const rule of schedule.rules || []) if (rule.place) places.push({ from: 'rule', place: rule.place, when: rule.when });
        for (const [slot, place] of Object.entries(schedule.default || {})) places.push({ from: 'default:' + slot, place, when: null });
        for (const place of places) {
          const [map, anchor] = String(place.place).split('/');
          edges.push({ heroine, kind: place.from, when: place.when, place: place.place, map, anchor, mapExists: !!Data.maps[map], anchorExists: !!(Data.maps[map] && Data.maps[map].anchors && Data.maps[map].anchors[anchor]) });
        }
      }
      return edges;
    })(),
  };

  return { inventory, graphs, sources };
}

function writeInventoryArtifacts(ctx, built) {
  const { inventory, graphs } = built;
  const written = [];
  written.push(L.writeJson(`${L.REPORT_DIR}/content-inventory.json`, inventory));
  written.push(L.writeJson(`${L.REPORT_DIR}/content-graphs.json`, graphs));
  written.push(writeMarkdown(inventory, graphs));
  return written;
}

function writeMarkdown(inventory, graphs) {
  const c = inventory.counts;
  const lines = [];
  lines.push('# R00.03 Content Inventory');
  lines.push('');
  lines.push(`Generated by \`${inventory.generator.command}\` on ${inventory.generatedAt}.`);
  lines.push('');
  lines.push('## Baseline');
  lines.push('');
  lines.push(`- Repository HEAD: \`${inventory.baseline.repository.head || 'unknown'}\` (${inventory.baseline.repository.branch || '?'})`);
  lines.push(`- Content source: \`${inventory.baseline.contentSource.path}\` — ${inventory.baseline.contentSource.fileCount} files, ${inventory.baseline.contentSource.bytes} bytes`);
  lines.push(`- Content aggregate SHA-256: \`${inventory.baseline.contentSource.aggregateSha256}\``);
  const manifest = inventory.baseline.sourceManifest;
  if (manifest.found) {
    lines.push(`- source-manifest.json content hash: \`${manifest.contentHash}\` (${manifest.matchesCurrentContent ? 'matches' : 'DIFFERS'})`);
  } else {
    lines.push('- source-manifest.json: not found');
  }
  lines.push('- Historical artifacts (hashed, never parsed by this tool):');
  for (const artifact of inventory.baseline.historicalArtifacts) {
    lines.push(`  - \`${artifact.path}\` — ${artifact.bytes} bytes, SHA-256 \`${artifact.sha256}\`; ${artifact.role}`);
  }
  lines.push('');
  lines.push('## Counts');
  lines.push('');
  lines.push('| Family | Files | Records |');
  lines.push('| --- | ---: | ---: |');
  for (const [family, entry] of Object.entries(c.families)) {
    lines.push(`| ${family} | ${entry.files} | ${entry.records} |`);
  }
  lines.push(`| **dialogue nodes** | — | ${c.dialogueNodes} |`);
  lines.push('');
  lines.push('## Content shape');
  lines.push('');
  lines.push(`- Heroines in runtime order: ${inventory.indexes.runtime.heroines.map((h) => `\`${h}\``).join(', ')}`);
  lines.push(`- Maps: ${inventory.indexes.runtime.maps.map((m) => `\`${m}\``).join(', ')}`);
  lines.push(`- Dialogue records: ${c.dialogue}; nodes: ${c.dialogueNodes}; events: ${c.events}; endings: ${c.endings}`);
  lines.push(`- Items: ${c.items}; shops: ${c.shops}; activities: ${c.activities}; minigames: ${c.minigames}`);
  lines.push(`- Collectibles: ${c.collectibleSets} sets / ${c.collectibleItems} items; villagers: ${c.villagers}; network edges: ${c.villagerNetworkEdges}`);
  lines.push(`- Strings: ${c.stringsDefaults} English defaults, ${c.stringsVi} Vietnamese overrides`);
  lines.push('');
  lines.push('## Strings');
  lines.push('');
  const vi = inventory.families.strings.locales.vi;
  lines.push(`- Missing vi keys: ${vi.missing} (intentional English fallback, listed in JSON by family)`);
  lines.push(`- Extra vi keys with no default: ${vi.extra} total — ${vi.extraStale} stale (cannot be selected under the current key scheme) and ${vi.extraDynamic} dynamic overrides (code-built keys such as map.<id>.kicker or villager.<id>.name).`);
  lines.push(`- Empty vi values: ${vi.emptyValues.length}; identical to English: ${vi.identicalToEnglish}`);
  lines.push('');
  lines.push('## References');
  lines.push('');
  const refs = inventory.references;
  const effectSummary = Object.entries(refs.effects).sort((a, b) => b[1].count - a[1].count).map(([cmd, entry]) => `${cmd}:${entry.count}`).join(', ');
  const variableGroups = {};
  for (const [token, n] of Object.entries(refs.conditions.byVariable)) {
    const group = token.replace(/^!/, '').split('.')[0];
    variableGroups[group] = (variableGroups[group] || 0) + n;
  }
  const variableSummary = Object.entries(variableGroups).sort((a, b) => b[1] - a[1]).map(([group, n]) => group + ':' + n).join(', ');
  lines.push(`- Conditions: ${refs.conditions.leaves} leaf expressions, ${refs.conditions.distinct} distinct; variable groups: ${variableSummary}.`);
  lines.push(`- Effects: ${refs.effectTotal} total across ${Object.keys(refs.effects).length} commands (${effectSummary}).`);
  lines.push(`- Runtime flag literals: ${refs.flags.runtimeLiterals.length}; dynamic prefixes: ${refs.flags.runtimePrefixes.join(', ')}.`);
  lines.push('');
  lines.push('## Save schema');
  lines.push('');
  const save = inventory.save;
  lines.push(`- State version: ${save.stateVersion}; V1 migration target: ${save.migration.toVersion}`);
  lines.push(`- State fields: ${save.stateFields.length} (\`${save.stateFields.map((f) => f.name).join('`, `')}\`)`);
  lines.push(`- Payload fields: \`${save.payload.fields.join('`, `')}\`; meta fields: \`${save.metaFields.join('`, `')}\``);
  lines.push(`- Slots: manual ${JSON.stringify(save.slots.manual)} + \`${save.slots.auto}\`; photo cap: ${save.photos.max}`);
  lines.push('');
  lines.push('## Graphs');
  lines.push('');
  const map = graphs.maps;
  lines.push(`- Map transitions: ${map.edges.length} edges across ${map.nodes.length} maps. Rooftop/library links: ${map.rooftopLibraryLinks.length}.`);
  lines.push(`- Map reachability from \`${graphs.mapReachability.start}\`: ${graphs.mapReachability.reachable.length}/${map.nodes.length} maps; unreachable: ${graphs.mapReachability.unreachable.join(', ') || 'none'}.`);
  lines.push(`- Dialogue graph: ${graphs.dialogue.totals.dialogues} dialogues, ${graphs.dialogue.totals.nodes} nodes, ${graphs.dialogue.totals.edges} edges, ${graphs.dialogue.totals.unreachableNodes} unreachable nodes.`);
  lines.push(`- Event triggers: meet ${graphs.events.counts.meet}, menu ${graphs.events.counts.menu}, enter ${graphs.events.counts.enter}, forced ${graphs.events.counts.forced}.`);
  lines.push('');
  lines.push('## Verification commands');
  lines.push('');
  lines.push('```');
  lines.push('node tools/content/inventory.js');
  lines.push('node tools/content/validate.js');
  lines.push('```');
  lines.push('');
  lines.push('Mermaid map graph:');
  lines.push('');
  lines.push('```mermaid');
  lines.push(...map.mermaid.slice(0, 80));
  lines.push('```');
  lines.push('');
  return L.writeText(`${L.REPORT_DIR}/content-inventory.md`, lines.join('\n') + '\n');
}

function main() {
  const ctx = L.loadContent();
  if (ctx.loadError) {
    console.error('Data layer failed to load:', ctx.loadError.message);
    process.exitCode = 1;
    return;
  }
  const built = buildInventory(ctx);
  const written = writeInventoryArtifacts(ctx, built);
  const c = built.inventory.counts;
  console.log(`Content: ${c.files} files, ${c.bytes} bytes, sha256 ${ctx.contentHash.slice(0, 12)}...`);
  console.log(`  ${c.characters} heroines, ${c.maps} maps, ${c.dialogue} dialogues/${c.dialogueNodes} nodes, ${c.events} events, ${c.endings} endings`);
  console.log(`  ${c.items} items, ${c.shops} shops, ${c.activities} activities, ${c.collectibleItems} collectibles, ${c.villagers} villagers`);
  console.log(`  strings: ${c.stringsDefaults} en, ${c.stringsVi} vi; save v${built.inventory.save.stateVersion}`);
  if (ctx.parseErrors.length || ctx.duplicateKeys.length) {
    console.error(`  parse errors: ${ctx.parseErrors.length}; duplicate JSON keys: ${ctx.duplicateKeys.length}`);
    process.exitCode = 1;
  }
  console.log('Wrote:\n  ' + written.join('\n  '));
}

if (require.main === module) main();

module.exports = {
  buildInventory,
  writeInventoryArtifacts,
  nodeKind,
  nodeEdges,
  dialogueGraph,
  familyOfRel,
  FAMILY_ORDER,
};
