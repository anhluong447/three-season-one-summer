/* tools/content/checks-world.js  —  R00.03 map/dialogue/event/save/asset checks */
'use strict';

const L = require('./lib');
const Inv = require('./inventory');
const { isObject, isInt } = require('./checks-core');

function pointInBounds(map, point) {
  return Array.isArray(point) && point.length === 2 && isInt(point[0]) && isInt(point[1])
    && point[0] >= 0 && point[0] < map.w && point[1] >= 0 && point[1] < map.h;
}

function checkMaps(issues, ctx, idx, graphs) {
  const D = ctx.TS.Data;
  const tileIds = new Set(Object.keys(D.tiles || {}));

  for (const id of Object.keys(D.maps)) {
    const map = D.maps[id];
    if (map.id !== id) issues.error('map.id', 'maps', `map key "${id}" does not match map.id "${map.id}"`, id);
    if (!map.name) issues.warn('map.name', 'maps', `map ${id} has no name`, id);
    if (!idx.audioKeys.has(map.bgm) && !idx.proceduralTracks.has(String(map.bgm || '').replace(/^bgm_/, ''))) {
      issues.warn('map.bgm', 'maps', `map ${id} bgm "${map.bgm}" has neither an art.audio entry nor a synthesized track`, id);
    }
    if (!Array.isArray(map.rows) || !map.rows.length) { issues.error('map.rows', 'maps', `map ${id} has no rows`, id); continue; }
    const widths = new Set(map.rows.map((row) => row.length));
    if (widths.size > 1) issues.error('map.row-width', 'maps', `map ${id} rows have mixed widths ${[...widths].join(', ')}`, id);
    for (let y = 0; y < map.rows.length; y++) {
      const row = map.rows[y];
      if (typeof row !== 'string' || !row) { issues.error('map.row', 'maps', `map ${id} row ${y} is empty`, `${id}.${y}`); continue; }
      for (const ch of row) {
        if (!tileIds.has(ch)) issues.error('map.tile', 'maps', `map ${id} row ${y} uses unknown tile "${ch}"`, `${id}.${y}.${ch}`);
      }
    }
    if (!map.spawns || !Object.keys(map.spawns).length) issues.error('map.spawns', 'maps', `map ${id} has no spawn points`, id);
    else if (!map.spawns.default) issues.warn('map.spawn-default', 'maps', `map ${id} has no "default" spawn`, id);
    for (const [name, point] of Object.entries(map.spawns || {})) {
      if (!pointInBounds(map, point)) issues.error('map.spawn', 'maps', `map ${id} spawn "${name}" is not an in-bounds [x,y]`, `${id}.${name}`);
    }
    for (const [name, point] of Object.entries(map.anchors || {})) {
      if (!pointInBounds(map, point)) issues.error('map.anchor', 'maps', `map ${id} anchor "${name}" is not an in-bounds [x,y]`, `${id}.${name}`);
      else if (map.solid && map.solid[point[1]] && map.solid[point[1]][point[0]]) {
        issues.info('map.anchor-solid', 'maps', `map ${id} anchor "${name}" sits on a solid tile (service counters/tables are intentional)`, `${id}.${name}`);
      }
    }
    (map.transitions || []).forEach((transition, index) => {
      const ref = `${id}.transitions[${index}]`;
      if (!transition.to || !D.maps[transition.to]) issues.error('map.transition-map', 'maps', `map ${id} transition ${index} targets unknown map "${transition.to}"`, ref);
      if (!transition.spawn) issues.warn('map.transition-spawn', 'maps', `map ${id} transition ${index} has no spawn`, ref);
      else if (D.maps[transition.to] && (!D.maps[transition.to].spawns || !D.maps[transition.to].spawns[transition.spawn])) {
        issues.warn('map.transition-spawn', 'maps', `map ${id} transition ${index} targets missing spawn "${transition.spawn}" on ${transition.to}`, ref);
      }
      const w = transition.w || 1, h = transition.h || 1;
      if (!isInt(transition.x) || !isInt(transition.y) || !isInt(w) || !isInt(h)) issues.error('map.transition-rect', 'maps', `map ${id} transition ${index} has invalid rect`, ref);
      else if (transition.x < 0 || transition.y < 0 || transition.x + w > map.w || transition.y + h > map.h) {
        issues.warn('map.transition-rect', 'maps', `map ${id} transition ${index} rect is partly out of bounds`, ref);
      }
    });
    (map.hotspots || []).forEach((hotspot) => {
      const ref = `${id}.hotspot.${hotspot.id || '?'}`;
      if (!hotspot.id) issues.error('map.hotspot-id', 'maps', `map ${id} has a hotspot without id`, ref);
      if (!hotspot.label) issues.warn('map.hotspot-label', 'maps', `map ${id} hotspot ${hotspot.id} has no label`, ref);
      const w = hotspot.w || 1, h = hotspot.h || 1;
      if (!isInt(hotspot.x) || !isInt(hotspot.y)) issues.error('map.hotspot-rect', 'maps', `map ${id} hotspot ${hotspot.id} has non-integer x/y`, ref);
      else if (hotspot.x < 0 || hotspot.y < 0 || hotspot.x + w > map.w || hotspot.y + h > map.h) {
        issues.warn('map.hotspot-rect', 'maps', `map ${id} hotspot ${hotspot.id} is partly out of bounds`, ref);
      }
      if (!hotspot.entries && hotspot.text === undefined && !hotspot.effects) {
        issues.info('map.hotspot-inert', 'maps', `map ${id} hotspot ${hotspot.id} has only a label (signage); interacting is a no-op`, ref);
      }
      for (const entry of hotspot.entries || []) {
        if (entry.kind === 'activity') {
          if (!idx.activityIds.has(entry.id)) issues.error('map.hotspot-activity', 'maps', `map ${id} hotspot ${hotspot.id} references unknown activity "${entry.id}"`, ref);
        } else if (entry.kind === 'shop') {
          if (!idx.shopIds.has(entry.id)) issues.error('map.hotspot-shop', 'maps', `map ${id} hotspot ${hotspot.id} references unknown shop "${entry.id}"`, ref);
        } else if (['rest', 'sleep', 'save'].indexOf(entry.kind) < 0) {
          issues.warn('map.hotspot-entry', 'maps', `map ${id} hotspot ${hotspot.id} has unknown entry kind "${entry.kind}"`, ref);
        }
      }
      for (const slot of hotspot.slots || []) if (!idx.slots.has(slot)) issues.warn('map.hotspot-slot', 'maps', `map ${id} hotspot ${hotspot.id} has invalid slot "${slot}"`, ref);
    });
    (map.ambient || []).forEach((ambient, index) => {
      const ref = `${id}.ambient[${index}]`;
      if (!ambient.id) issues.error('map.ambient-id', 'maps', `map ${id} ambient ${index} has no id`, ref);
      for (const line of ambient.lines || []) {
        if (isObject(line) && line.text === undefined) issues.warn('map.ambient-line', 'maps', `map ${id} ambient ${ambient.id} line has no text`, ref);
      }
    });
  }

  for (const [mapId, entries] of Object.entries(ctx.raw['decor.json'] || {})) {
    if (!D.maps[mapId]) issues.warn('decor.map', 'decor', `decor references unknown map "${mapId}"`, mapId);
    const map = D.maps[mapId];
    entries.forEach((entry, index) => {
      const ref = `${mapId}.decor[${index}]`;
      if (!entry || typeof entry !== 'object') { issues.warn('decor.entry', 'decor', `decor entry ${index} on ${mapId} is not an object`, ref); return; }
      if (entry.type) {
        if (entry.type !== 'bunting') issues.info('decor.type', 'decor', `decor entry ${index} on ${mapId} uses unvalidated type "${entry.type}"`, ref);
        if (map) {
          for (const [xKey, yKey] of [['x1', 'y1'], ['x2', 'y2']]) {
            const x = entry[xKey], y = entry[yKey];
            if (typeof x !== 'number' || typeof y !== 'number' || x < 0 || y < 0 || x > map.w || y > map.h) {
              issues.warn('decor.bounds', 'decor', `decor ${entry.type} ${index} on ${mapId} endpoint ${xKey}/${yKey} is outside the map`, ref);
            }
          }
        }
        return;
      }
      if (typeof entry.m !== 'string' || !entry.m) issues.warn('decor.model', 'decor', `decor entry ${index} on ${mapId} has no model`, ref);
      if (map && (typeof entry.x !== 'number' || typeof entry.y !== 'number' || entry.x < 0 || entry.y < 0 || entry.x > map.w || entry.y > map.h)) {
        issues.warn('decor.bounds', 'decor', `decor entry ${index} on ${mapId} is outside the map`, ref);
      }
    });
  }
  for (const id of graphs.mapReachability.unreachable) {
    issues.info('map.unreachable', 'maps', `map "${id}" is not reachable from ${graphs.mapReachability.start} via transitions`, id);
  }
}

function checkDialogues(issues, ctx, idx, graphs) {
  const D = ctx.TS.Data;
  const referenced = new Set();
  for (const event of D.events) if (event.dialogue) referenced.add(event.dialogue);
  for (const character of Object.values(D.characters)) {
    for (const pool of Object.values(character.talkPools || {})) for (const id of pool) referenced.add(id);
    for (const outing of character.outings || []) if (outing.dialogue) referenced.add(outing.dialogue);
  }
  for (const script of Object.values(D.dialogues)) {
    for (const node of Object.values(script.nodes || {})) if (node.call) referenced.add(node.call);
  }

  for (const id of Object.keys(D.dialogues)) {
    const script = D.dialogues[id];
    const nodes = script.nodes || {};
    if (!script.start) issues.warn('dialogue.start', 'dialogue', `${id} has no start node; runtime assumes "start"`, id);
    if (!nodes[script.start || 'start']) issues.error('dialogue.start-missing', 'dialogue', `${id} start node "${script.start || 'start'}" does not exist`, id);
    if (!Object.keys(nodes).length) issues.error('dialogue.empty', 'dialogue', `${id} has no nodes`, id);
    if (script.heroine && !idx.heroineIds.has(script.heroine)) issues.error('dialogue.heroine', 'dialogue', `${id} has unknown heroine "${script.heroine}"`, id);
    if (script.bg && !idx.backgroundKeys.has(script.bg)) issues.warn('dialogue.bg', 'dialogue', `${id} background "${script.bg}" is not in data/art.json backgrounds`, id);

    for (const [nid, node] of Object.entries(nodes)) {
      const ref = `${id}.${nid}`;
      if (!isObject(node)) { issues.error('dialogue.node', 'dialogue', `${ref} is not an object`, ref); continue; }
      const kind = Inv.nodeKind(node);
      if (kind === 'missing') issues.error('dialogue.node', 'dialogue', `${ref} is empty`, ref);
      if (kind === 'choice' && !(node.choices || []).length) issues.warn('dialogue.choice-empty', 'dialogue', `${ref} has an empty choices array`, ref);
      if (node.speaker && !idx.heroineIds.has(node.speaker) && ['narrator', 'player'].indexOf(node.speaker) < 0 && !String(node.speaker).startsWith('npc:')) {
        issues.warn('dialogue.speaker', 'dialogue', `${ref} speaker "${node.speaker}" is not a heroine/narrator/player/npc:name`, ref);
      }
      if (node.expr && !idx.expressionNames.has(node.expr)) issues.warn('dialogue.expr', 'dialogue', `${ref} expression "${node.expr}" is not in the portrait expression maps`, ref);
      if (node.bg && !idx.backgroundKeys.has(node.bg)) issues.warn('dialogue.bg', 'dialogue', `${ref} background "${node.bg}" is not in data/art.json backgrounds`, ref);
      if (node.minigame) {
        if (!idx.minigameNames.has(node.minigame)) issues.error('dialogue.minigame', 'dialogue', `${ref} references unknown minigame "${node.minigame}"`, ref);
        const params = node.params || {};
        if (node.minigame === 'piano' && params.song && !(D.minigames.piano.songs || {})[params.song]) issues.error('dialogue.minigame-song', 'dialogue', `${ref} references unknown piano song "${params.song}"`, ref);
        if (node.minigame === 'cooking' && params.recipe && !(D.minigames.cooking.recipes || {})[params.recipe]) issues.error('dialogue.minigame-recipe', 'dialogue', `${ref} references unknown cooking recipe "${params.recipe}"`, ref);
        if (node.minigame === 'quiz' && params.rounds !== undefined) {
          const questions = (D.minigames.quiz.questions || []).length;
          if (params.rounds > questions) issues.warn('dialogue.minigame-rounds', 'dialogue', `${ref} asks ${params.rounds} quiz rounds but only ${questions} questions exist`, ref);
        }
        for (const tier of Object.keys(node.next || {})) {
          if (['0', '1', '2'].indexOf(tier) < 0) issues.warn('dialogue.minigame-tier', 'dialogue', `${ref} has unknown minigame tier "${tier}"`, ref);
        }
      }
      if (node.call && !idx.dialogueIds.has(node.call)) issues.error('dialogue.call', 'dialogue', `${ref} calls unknown dialogue "${node.call}"`, ref);
      for (const edge of Inv.nodeEdges(node)) {
        if (!nodes[edge.to]) issues.error('dialogue.edge', 'dialogue', `${ref} points to missing node "${edge.to}" (${edge.kind})`, ref);
      }
      for (const choice of node.choices || []) {
        if (choice.text === undefined) issues.warn('dialogue.choice-text', 'dialogue', `${ref} has a choice without text`, ref);
        if (choice.lockedHint !== undefined && typeof choice.lockedHint !== 'string') issues.warn('dialogue.locked-hint', 'dialogue', `${ref} lockedHint is not a string`, ref);
      }
    }

    const graph = graphs.dialogue.perDialogue[id];
    if (graph) {
      for (const nid of graph.unreachable) issues.info('dialogue.unreachable-node', 'dialogue', `${id}.${nid} is not reachable from start "${graph.start}"`, `${id}.${nid}`);
      for (const cycle of graph.cycles) issues.info('dialogue.cycle', 'dialogue', `${id} has node cycle ${cycle.join(' -> ')}`, `${id}.${cycle.join('|')}`);
    }
    if (!referenced.has(id)) issues.info('dialogue.orphan', 'dialogue', `${id} is not referenced by an event, talk pool, outing or call`, id);
  }

  for (const cycle of graphs.dialogue.callCycles) {
    issues.warn('dialogue.call-cycle', 'dialogue', `dialogue call cycle: ${cycle.join(' -> ')}`, cycle.join('|'));
  }
}

function checkEvents(issues, ctx, idx) {
  const TS = ctx.TS;
  const finale = [];
  for (const event of TS.Data.events) {
    const ref = `event.${event.id}`;
    if (!event.id) { issues.error('event.id', 'events', 'event without id', (event._file || '?') + ':' + TS.Data.events.indexOf(event)); continue; }
    if (['meet', 'menu', 'enter', 'forced'].indexOf(event.trigger) < 0) issues.error('event.trigger', 'events', `${event.id} has invalid trigger "${event.trigger}"`, ref);
    if (event.dialogue && !idx.dialogueIds.has(event.dialogue)) issues.error('event.dialogue', 'events', `${event.id} references unknown dialogue "${event.dialogue}"`, ref);
    if (!event.dialogue) issues.error('event.dialogue', 'events', `${event.id} has no dialogue`, ref);
    if (event.heroine && !idx.heroineIds.has(event.heroine)) issues.error('event.heroine', 'events', `${event.id} has unknown heroine "${event.heroine}"`, ref);
    if (event.place) {
      const map = TS.Data.maps[event.place.map];
      if (!map) issues.error('event.place', 'events', `${event.id} teleports to unknown map "${event.place.map}"`, ref);
      else if (event.place.spawn && (!map.spawns || !map.spawns[event.place.spawn])) issues.warn('event.place', 'events', `${event.id} teleports to unknown spawn "${event.place.spawn}" on ${event.place.map}`, ref);
    }
    if (event.finale) finale.push(event.id);
    if (event.trigger === 'menu' && !event.menuLabel) issues.error('event.menu-label', 'events', `${event.id} is a menu event without menuLabel; the heroine menu would show an undefined label`, ref);
    if (event.random !== undefined) {
      if (event.trigger !== 'forced') issues.warn('event.random-trigger', 'events', `${event.id} is random but its trigger is "${event.trigger}" (random rolls are made for forced events)`, ref);
      if (event.chance === undefined) issues.warn('event.random-chance', 'events', `${event.id} is random without a chance`, ref);
      else if (typeof event.chance !== 'number' || event.chance < 0 || event.chance > 1) issues.error('event.chance', 'events', `${event.id} chance ${event.chance} is outside 0..1`, ref);
    }
    if (event.cooldown !== undefined && !event.repeatable) issues.info('event.cooldown', 'events', `${event.id} sets cooldown but is not repeatable; ready() returns false after the first run`, ref);
    if (event.slotCost !== undefined && (typeof event.slotCost !== 'number' || event.slotCost < 0)) issues.error('event.slot-cost', 'events', `${event.id} has invalid slotCost`, ref);
    if (event.journal) {
      if (typeof event.journal === 'string') {
        if (!idx.journalIds.has(event.journal)) issues.error('event.journal', 'events', `${event.id} journal key "${event.journal}" is unknown`, ref);
      } else if (isObject(event.journal)) {
        if (event.journal.title === undefined || event.journal.text === undefined) issues.warn('event.journal', 'events', `${event.id} journal object needs title and text`, ref);
      } else issues.warn('event.journal', 'events', `${event.id} journal is neither a key nor an object`, ref);
    }
  }
  if (finale.length > 1) issues.warn('event.finale', 'events', `multiple finale events: ${finale.join(', ')}`, finale.join(','));
}

function checkEndings(issues, idx) {
  const priorities = new Map();
  const unconditioned = [];
  for (const ending of idx.D.endings) {
    const ref = `ending.${ending.id}`;
    if (!ending.id) { issues.error('ending.id', 'endings', 'ending without id', ending._file || '?'); continue; }
    if (!ending.title) issues.warn('ending.title', 'endings', `${ending.id} has no title`, ref);
    if (ending.bg && !idx.backgroundKeys.has(ending.bg)) issues.warn('ending.bg', 'endings', `${ending.id} background "${ending.bg}" is not in data/art.json backgrounds`, ref);
    if ((ending.epilogue || []).length === 0) issues.warn('ending.epilogue', 'endings', `${ending.id} has no epilogue paragraphs`, ref);
    const priority = ending.priority === undefined ? 0 : ending.priority;
    if (priorities.has(priority)) issues.info('ending.priority', 'endings', `${ending.id} shares priority ${priority} with ${priorities.get(priority)}`, ref);
    else priorities.set(priority, ending.id);
    if (ending.cond === undefined || ending.cond === null || (Array.isArray(ending.cond) && ending.cond.length === 0)) unconditioned.push(ending.id);
  }
  if (!unconditioned.length) issues.warn('ending.fallback', 'endings', 'no unconditional ending exists; Endings.evaluate still falls back to the last entry', 'endings');
}

function checkActivities(issues, idx) {
  const D = idx.D;
  for (const [id, activity] of Object.entries(D.activities)) {
    const ref = `activity.${id}`;
    if (!activity.label) issues.warn('activity.label', 'activities', `${id} has no label`, ref);
    for (const slot of activity.slots || []) if (!idx.slots.has(slot)) issues.error('activity.slot', 'activities', `${id} has invalid slot "${slot}"`, ref);
    for (const stat of Object.keys(activity.stat || {})) if (!idx.stats.has(stat)) issues.error('activity.stat', 'activities', `${id} modifies unknown stat "${stat}"`, ref);
    for (const itemId of Object.keys(activity.consume || {})) {
      if (!idx.itemIds.has(itemId)) issues.error('activity.consume', 'activities', `${id} consumes unknown item "${itemId}"`, ref);
      if (typeof activity.consume[itemId] !== 'number' || activity.consume[itemId] <= 0) issues.error('activity.consume', 'activities', `${id} consume count for "${itemId}" is not positive`, ref);
    }
    if (activity.minigame) {
      if (!idx.minigameNames.has(activity.minigame.game)) issues.error('activity.minigame', 'activities', `${id} references unknown minigame "${activity.minigame.game}"`, ref);
      const params = activity.minigame.params || {};
      if (activity.minigame.game === 'cooking' && params.recipe && !(D.minigames.cooking.recipes || {})[params.recipe]) {
        issues.error('activity.recipe', 'activities', `${id} references unknown cooking recipe "${params.recipe}"`, ref);
      }
      for (const tier of ['0', '1', '2']) {
        if (!(activity.results || {})[tier]) issues.warn('activity.result', 'activities', `${id} has no result text for minigame tier ${tier} (Flow falls back)`, `${ref}.result.${tier}`);
      }
    } else if (!(activity.flavor || []).length) {
      issues.warn('activity.flavor', 'activities', `${id} has no flavor lines`, ref);
    }
  }
  for (const [id, shop] of Object.entries(D.shops)) {
    const ref = `shop.${id}`;
    if (!shop.name) issues.warn('shop.name', 'shops', `${id} has no name`, ref);
    if (!Array.isArray(shop.stock) || !shop.stock.length) issues.warn('shop.stock', 'shops', `${id} has no stock`, ref);
    const seen = new Set();
    for (const itemId of shop.stock || []) {
      if (!idx.itemIds.has(itemId)) issues.error('shop.item', 'shops', `${id} stocks unknown item "${itemId}"`, ref);
      if (seen.has(itemId)) issues.warn('shop.stock-duplicate', 'shops', `${id} stocks "${itemId}" more than once`, ref);
      seen.add(itemId);
    }
  }
}

function checkMinigames(issues, idx) {
  const D = idx.D;
  const quiz = D.minigames.quiz;
  if (quiz) {
    (quiz.questions || []).forEach((question, index) => {
      const ref = `minigame.quiz[${index}]`;
      if (!question.q) issues.warn('minigame.quiz', 'minigames', `quiz question ${index} has no text`, ref);
      if (!Array.isArray(question.a) || question.a.length < 2) issues.error('minigame.quiz', 'minigames', `quiz question ${index} needs at least two answers`, ref);
      if (!isInt(question.correct) || question.correct < 0 || question.correct >= (question.a || []).length) issues.error('minigame.quiz', 'minigames', `quiz question ${index} correct index is out of range`, ref);
    });
  }
  for (const [id, recipe] of Object.entries((D.minigames.cooking && D.minigames.cooking.recipes) || {})) {
    const ref = `minigame.cooking.${id}`;
    if (!recipe.title) issues.warn('minigame.cooking', 'minigames', `recipe ${id} has no title`, ref);
    if (!(recipe.steps || []).length) issues.error('minigame.cooking', 'minigames', `recipe ${id} has no steps`, ref);
    (recipe.steps || []).forEach((step, index) => {
      if (!step.label) issues.warn('minigame.cooking', 'minigames', `recipe ${id} step ${index} has no label`, ref);
      if (typeof step.speed !== 'number' || step.speed <= 0) issues.error('minigame.cooking', 'minigames', `recipe ${id} step ${index} speed is invalid`, ref);
      if (typeof step.zone !== 'number' || step.zone <= 0 || step.zone > 1) issues.error('minigame.cooking', 'minigames', `recipe ${id} step ${index} zone is outside 0..1`, ref);
    });
  }
  ((D.minigames.fishing && D.minigames.fishing.fish) || []).forEach((fish, index) => {
    const ref = `minigame.fishing[${index}]`;
    if (!fish.id) issues.warn('minigame.fishing', 'minigames', `fish ${index} has no id`, ref);
    for (const key of ['w', 'speed', 'zone', 'value']) {
      if (typeof fish[key] !== 'number' || fish[key] <= 0) issues.error('minigame.fishing', 'minigames', `fish ${fish.id || index} ${key} is not positive`, ref);
    }
    if (fish.zone > 1) issues.error('minigame.fishing', 'minigames', `fish ${fish.id || index} zone > 1`, ref);
  });
  for (const [id, song] of Object.entries((D.minigames.piano && D.minigames.piano.songs) || {})) {
    const ref = `minigame.piano.${id}`;
    if (!song.title) issues.warn('minigame.piano', 'minigames', `song ${id} has no title`, ref);
    if (typeof song.bpm !== 'number' || song.bpm <= 0) issues.error('minigame.piano', 'minigames', `song ${id} bpm is invalid`, ref);
    (song.notes || []).forEach((note, index) => {
      if (!Array.isArray(note) || note.length !== 2 || typeof note[0] !== 'number' || !isInt(note[1]) || note[1] < 0 || note[1] > 3) {
        issues.error('minigame.piano', 'minigames', `song ${id} note ${index} is not [beat, lane 0-3]`, ref);
      }
    });
  }
  const race = D.minigames.race;
  if (race && (!isInt(race.rounds) || race.rounds < 1)) issues.error('minigame.race', 'minigames', 'race rounds is not a positive integer', 'minigame.race');
}

function checkPromises(issues, ctx, idx) {
  const D = ctx.TS.Data;
  for (const [id, promise] of Object.entries(D.promises || {})) {
    const ref = `promise.${id}`;
    if (!idx.heroineIds.has(promise.owner)) issues.error('promise.owner', 'promises', `${id} has unknown owner "${promise.owner}"`, ref);
    if (!isInt(promise.dueDay) || promise.dueDay < 1) issues.error('promise.due-day', 'promises', `${id} dueDay is not a positive integer`, ref);
    for (const slot of promise.slots || []) if (!idx.slots.has(slot)) issues.error('promise.slot', 'promises', `${id} has invalid slot "${slot}"`, ref);
    if (promise.place && !idx.mapIds.has(promise.place)) issues.error('promise.place', 'promises', `${id} has unknown place "${promise.place}"`, ref);
    if (promise.offerFromDay !== undefined && promise.offerUntilDay !== undefined && promise.offerFromDay > promise.offerUntilDay) {
      issues.warn('promise.offer-window', 'promises', `${id} offer window starts after it ends`, ref);
    }
    if (promise.offerUntilDay !== undefined && promise.dueDay !== undefined && promise.offerUntilDay >= promise.dueDay) {
      issues.warn('promise.offer-window', 'promises', `${id} can be offered on/after its due day`, ref);
    }
    if (promise.targetEvent) {
      if (!idx.eventIds.has(promise.targetEvent)) issues.error('promise.target-event', 'promises', `${id} targets unknown event "${promise.targetEvent}"`, ref);
      else {
        const event = D.eventsById[promise.targetEvent];
        if (event) {
          if (event.heroine && promise.owner && event.heroine !== promise.owner) issues.warn('promise.owner-match', 'promises', `${id} owner ${promise.owner} but event ${event.id} belongs to ${event.heroine}`, ref);
          if (event.place && promise.place && event.place.map !== promise.place) issues.warn('promise.place-match', 'promises', `${id} place ${promise.place} but event ${event.id} teleports to ${event.place.map}`, ref);
        }
      }
    } else issues.warn('promise.target-event', 'promises', `${id} has no targetEvent; attendance cannot complete it`, ref);
  }
}

function checkWorldData(issues, ctx, idx) {
  const D = ctx.TS.Data;
  const solidTiles = new Set(Object.entries(D.tiles || {}).filter(([, tile]) => tile.solid).map(([id]) => id));
  for (const [tileId, tile] of Object.entries(D.tiles || {})) {
    if (!tile.name) issues.warn('tile.name', 'tiles', `tile "${tileId}" has no name`, tileId);
    if (typeof tile.color !== 'string' || !/^#[0-9a-fA-F]{3,8}$/.test(tile.color)) issues.warn('tile.color', 'tiles', `tile "${tileId}" has an invalid color`, tileId);
  }

  const npcDialogueValues = new Set();
  for (const [npcId, groups] of Object.entries(D.npc_schedules || {})) {
    for (const [group, slots] of Object.entries(groups || {})) {
      if (['default', 'rain'].indexOf(group) < 0) issues.warn('npc.group', 'npc_schedules', `${npcId} has unknown weather group "${group}"`, `${npcId}.${group}`);
      for (const [slot, entry] of Object.entries(slots || {})) {
        const ref = `${npcId}.${group}.${slot}`;
        if (!idx.slots.has(slot)) issues.warn('npc.slot', 'npc_schedules', `${npcId}.${group} has unknown slot "${slot}"`, ref);
        const map = D.maps[entry.map];
        if (!map) { issues.error('npc.map', 'npc_schedules', `${ref} references unknown map "${entry.map}"`, ref); continue; }
        if (!isInt(entry.x) || !isInt(entry.y) || entry.x < 0 || entry.y < 0 || entry.x >= map.w || entry.y >= map.h) {
          issues.error('npc.bounds', 'npc_schedules', `${ref} position is outside ${entry.map}`, ref);
        } else if (solidTiles.has(map.rows[entry.y][entry.x])) {
          issues.warn('npc.solid', 'npc_schedules', `${ref} stands on solid tile "${map.rows[entry.y][entry.x]}"`, ref);
        }
        if (['up', 'down', 'left', 'right'].indexOf(entry.dir) < 0) issues.warn('npc.dir', 'npc_schedules', `${ref} has invalid dir "${entry.dir}"`, ref);
        if (entry.dialogue) npcDialogueValues.add(entry.dialogue);
      }
    }
    if (!idx.villagerIds.has(npcId) && !idx.heroineIds.has(npcId) && npcId !== 'kaito') {
      issues.info('npc.identity', 'npc_schedules', `${npcId} has a schedule but no villagers.json or character entry`, npcId);
    }
  }
  if (npcDialogueValues.size) {
    issues.info('npc.dialogue-unused', 'npc_schedules', `${npcDialogueValues.size} distinct npc_schedules.dialogue labels are stored on npcObj but never read by js/`, 'npc_schedules.dialogue');
  }

  for (const [id, villager] of Object.entries(D.villagers || {})) {
    if (['levels', 'levelNames', 'gen'].indexOf(id) >= 0) continue;
    const ref = `villager.${id}`;
    for (const itemId of villager.likes || []) if (!idx.itemIds.has(itemId)) issues.error('villager.like', 'villagers', `${id} likes unknown item "${itemId}"`, ref);
    for (const [index, line] of (villager.chat || []).entries()) {
      if (!isInt(line.level) || line.level < 0 || line.level > 3) issues.warn('villager.chat-level', 'villagers', `${id} chat ${index} level is outside 0..3`, ref);
    }
    for (const [index, line] of (villager.gossip || []).entries()) {
      if (!isInt(line.level) || line.level < 0 || line.level > 3) issues.warn('villager.gossip-level', 'villagers', `${id} gossip ${index} level is outside 0..3`, ref);
    }
    if (villager.favor && !idx.itemIds.has(villager.favor.item)) issues.error('villager.favor-item', 'villagers', `${id} favor needs unknown item "${villager.favor.item}"`, ref);
    if (!villager.name) issues.warn('villager.name', 'villagers', `${id} has no name`, ref);
    if (!idx.npcScheduleIds.has(id) && !idx.ambientIds.has(id)) {
      issues.info('villager.unplaced', 'villagers', `${id} has no map ambient entry and no npc_schedules entry, so there is no world NPC to interact with`, id);
    }
  }
  for (const ambientId of idx.ambientIds) {
    if (!D.villagers || !D.villagers[ambientId]) issues.info('villager.ambient-only', 'villagers', `ambient NPC "${ambientId}" has no villagers.json entry (cannot befriend/gift)`, ambientId);
  }

  for (const edge of (D.villager_network && D.villager_network.edges) || []) {
    const ref = `villager_network.${edge.from}->${edge.to}`;
    const known = (id) => idx.villagerIds.has(id) || idx.heroineIds.has(id) || id === 'kaito';
    if (!known(edge.from)) issues.error('network.from', 'villager_network', `edge source "${edge.from}" is not a villager, heroine or kaito`, ref);
    if (!known(edge.to)) issues.error('network.to', 'villager_network', `edge target "${edge.to}" is not a villager, heroine or kaito`, ref);
    if (edge.location && !idx.mapIds.has(edge.location)) issues.error('network.location', 'villager_network', `edge location "${edge.location}" is unknown`, ref);
    if (typeof edge.weight !== 'number' || edge.weight <= 0) issues.warn('network.weight', 'villager_network', `edge weight "${edge.weight}" is invalid`, ref);
  }

  const sets = (D.collectibles && D.collectibles.sets) || {};
  const collectibles = (D.collectibles && D.collectibles.items) || [];
  for (const [setId, set] of Object.entries(sets)) {
    const count = collectibles.filter((item) => item.set === setId).length;
    for (const reward of set.rewards || []) {
      if (!isInt(reward.need) || reward.need < 1) issues.error('collectible.reward', 'collectibles', `${setId} reward need ${reward.need} is invalid`, `collectible.${setId}`);
      else if (reward.need > count) issues.warn('collectible.reward', 'collectibles', `${setId} reward needs ${reward.need} but the set has ${count} items`, `collectible.${setId}`);
    }
  }
  for (const item of collectibles) {
    const ref = `collectible.${item.id}`;
    if (!sets[item.set]) issues.error('collectible.set', 'collectibles', `${item.id} references unknown set "${item.set}"`, ref);
    const map = D.maps[item.map];
    if (!map) issues.error('collectible.map', 'collectibles', `${item.id} is placed on unknown map "${item.map}"`, ref);
    else if (!isInt(item.x) || !isInt(item.y) || item.x < 0 || item.y < 0 || item.x >= map.w || item.y >= map.h) {
      issues.warn('collectible.bounds', 'collectibles', `${item.id} position is outside ${item.map}`, ref);
    }
  }

  for (const [id, memory] of Object.entries((D.memories && D.memories.memories) || {})) {
    if (memory.id && memory.id !== id) issues.warn('memory.id', 'memories', `memory key "${id}" does not match id "${memory.id}"`, id);
    if (memory.heroine && memory.heroine !== 'all' && !idx.heroineIds.has(memory.heroine)) issues.warn('memory.heroine', 'memories', `memory "${id}" has unknown heroine "${memory.heroine}"`, id);
  }
  for (const [id, scar] of Object.entries((D.memories && D.memories.scars) || {})) {
    if (scar.id && scar.id !== id) issues.warn('scar.id', 'memories', `scar key "${id}" does not match id "${scar.id}"`, id);
    if (!Array.isArray(scar.repairSteps) || !scar.repairSteps.length) issues.warn('scar.repair', 'memories', `scar "${id}" has no repair steps`, id);
  }

  for (const [heroine, schedule] of Object.entries(D.schedules || {})) {
    if (!idx.heroineIds.has(heroine)) issues.error('schedule.heroine', 'schedules', `schedule for unknown heroine "${heroine}"`, heroine);
    if (schedule.heroine && schedule.heroine !== heroine) issues.warn('schedule.heroine', 'schedules', `schedule "${heroine}" declares heroine "${schedule.heroine}"`, heroine);
    const checkPlace = (place, ref) => {
      if (!place) return;
      const [mapId, anchor] = String(place).split('/');
      if (!D.maps[mapId]) issues.error('schedule.place', 'schedules', `${ref} references unknown map "${mapId}"`, ref);
      else if (!anchor || !D.maps[mapId].anchors || !D.maps[mapId].anchors[anchor]) issues.error('schedule.anchor', 'schedules', `${ref} references missing anchor "${anchor}" on ${mapId}`, ref);
    };
    for (const [slot, place] of Object.entries(schedule.default || {})) {
      if (!idx.slots.has(slot)) issues.warn('schedule.slot', 'schedules', `${heroine} default has invalid slot "${slot}"`, heroine);
      checkPlace(place, `${heroine}.default.${slot}`);
    }
    for (const [index, rule] of (schedule.rules || []).entries()) checkPlace(rule.place, `${heroine}.rules[${index}]`);
  }
  for (const heroine of idx.heroineIds) {
    if (!D.schedules[heroine]) issues.warn('schedule.missing', 'schedules', `heroine "${heroine}" has no schedule`, heroine);
    if (!D.relationship_profiles || !D.relationship_profiles[heroine]) issues.warn('profile.missing', 'relationship_profiles', `heroine "${heroine}" has no relationship profile`, heroine);
  }
  for (const [id, profile] of Object.entries(D.relationship_profiles || {})) {
    if (!idx.heroineIds.has(id)) issues.warn('profile.heroine', 'relationship_profiles', `profile for unknown heroine "${id}"`, id);
    if (profile.defaults && profile.defaults.status && !idx.statuses.has(profile.defaults.status)) issues.error('profile.status', 'relationship_profiles', `${id} default status "${profile.defaults.status}" is invalid`, id);
    for (const field of ['trust', 'security', 'resentment']) {
      if (profile.defaults && typeof profile.defaults[field] !== 'number') issues.warn('profile.defaults', 'relationship_profiles', `${id}.defaults.${field} is not a number`, id);
    }
    for (const [trait, value] of Object.entries(profile.traits || {})) {
      if (typeof value !== 'number') issues.warn('profile.traits', 'relationship_profiles', `${id}.traits.${trait} is not a number`, id);
    }
    for (const [name, text] of Object.entries(profile.descriptions || {})) {
      if (typeof text !== 'string' || !text.trim()) issues.warn('profile.descriptions', 'relationship_profiles', `${id}.descriptions.${name} is empty`, id);
    }
  }
  for (const [id, action] of Object.entries(D.rival_actions || {})) {
    for (const phase of action.allowedPhases || []) if (!idx.phases.has(phase)) issues.error('rival.phase', 'rival_actions', `${id} allows unknown phase "${phase}"`, id);
    for (const heroine of Object.keys(action.requiresIntel || {})) if (!idx.heroineIds.has(heroine)) issues.warn('rival.intel', 'rival_actions', `${id} requires intel for unknown heroine "${heroine}"`, id);
    for (const heroine of Object.keys(action.journalEntry || {})) if (!idx.heroineIds.has(heroine)) issues.warn('rival.journal', 'rival_actions', `${id} journalEntry targets unknown heroine "${heroine}"`, id);
    for (const field of ['cost', 'cooldownDays', 'baseUtility', 'influenceGain', 'interestGain']) {
      if (action[field] !== undefined && (typeof action[field] !== 'number' || action[field] < 0)) issues.warn('rival.numeric', 'rival_actions', `${id}.${field} is not a non-negative number`, id);
    }
  }
  for (const [id, rumor] of Object.entries(D.rumor_templates || {})) {
    const ref = `rumor_template.${id}`;
    if (rumor.sourceNpc && !idx.villagerIds.has(rumor.sourceNpc) && !idx.ambientIds.has(rumor.sourceNpc) && rumor.sourceNpc !== 'kaito') {
      issues.warn('rumor.source', 'rumor_templates', `${id} sourceNpc "${rumor.sourceNpc}" is not a villager/ambient NPC`, ref);
    }
    for (const subject of rumor.subjects || []) {
      if (!idx.heroineIds.has(subject) && subject !== 'player' && subject !== 'kaito') issues.warn('rumor.subject', 'rumor_templates', `${id} subject "${subject}" is unknown`, ref);
    }
    for (const [heroine, effect] of Object.entries(rumor.effectsOnBelief || {})) {
      if (!idx.heroineIds.has(heroine)) issues.error('rumor.effect', 'rumor_templates', `${id} belief effects target unknown heroine "${heroine}"`, ref);
      for (const [field, value] of Object.entries(effect || {})) {
        if (['trust', 'security', 'resentment'].indexOf(field) < 0) issues.warn('rumor.effect', 'rumor_templates', `${id} belief effect uses unknown field "${field}"`, ref);
        else if (typeof value !== 'number') issues.warn('rumor.effect', 'rumor_templates', `${id} belief effect ${field} is not a number`, ref);
      }
    }
  }
}

function checkStrings(issues, ctx, idx) {
  const TS = ctx.TS;
  const defaults = TS.Strings.defaults;
  const vi = TS.Strings.tables.vi || {};
  const defaultKeys = Object.keys(defaults);
  const viKeys = Object.keys(vi);
  const extra = viKeys.filter((key) => defaults[key] === undefined);
  const empty = viKeys.filter((key) => !String(vi[key] === undefined ? '' : vi[key]).trim());
  const familyOf = (key) => {
    if (key.startsWith('ui.')) return 'ui';
    if (idx.dialogueIds.has(key.split('.')[0])) return 'dialogue';
    for (const prefix of ['char', 'item', 'event', 'act', 'journal', 'ending', 'collect', 'villager', 'ambient', 'map', 'mg', 'friend', 'scar']) {
      if (key.startsWith(prefix + '.')) return prefix;
    }
    return 'other';
  };
  const dynamicPatterns = L.dynamicStringPatterns();
  const isDynamicKey = (key) => dynamicPatterns.some((pattern) => key.startsWith(pattern.prefix)
    && key.endsWith(pattern.suffix) && key.length > pattern.prefix.length + pattern.suffix.length);
  const grouped = {};
  const dynamicGrouped = {};
  for (const key of extra) {
    const family = familyOf(key);
    const bucket = isDynamicKey(key) ? dynamicGrouped : grouped;
    (bucket[family] = bucket[family] || []).push(key);
  }
  for (const [family, keys] of Object.entries(grouped)) {
    issues.warn('locale.vi-extra', 'strings', `${keys.length} vi keys in "${family}" have no English default: ${keys.slice(0, 6).join(', ')}${keys.length > 6 ? ', …' : ''}`, `vi.extra.${family}`);
  }
  for (const [family, keys] of Object.entries(dynamicGrouped)) {
    issues.info('locale.vi-dynamic', 'strings', `${keys.length} vi keys in "${family}" override a code-built key (not registered as a default): ${keys.slice(0, 6).join(', ')}`, `vi.dynamic.${family}`);
  }
  for (const key of empty) issues.warn('locale.vi-empty', 'strings', `vi value for "${key}" is empty`, key);

  const placeholderTokens = new Set();
  for (const text of Object.values(defaults).concat(Object.values(vi))) {
    for (const match of String(text).match(/\{\w+\}/g) || []) placeholderTokens.add(match);
  }
  const known = new Set(['{player}', '{nick}', '{heroine}', '{day}', '{money}', '{weekday}', '{weather}', '{name}', '{n}', '{max}', '{d}', '{slot}', '{lvl}', '{item}']);
  const unknown = [...placeholderTokens].filter((token) => !known.has(token)).sort();
  if (unknown.length) issues.info('locale.placeholder', 'strings', `interpolation tokens seen in strings: ${unknown.join(', ')} (ui strings format extra tokens; dialogue tokens are player/nick/heroine/day/money/weekday/weather).`, 'strings.placeholders');

  const missingByFamily = {};
  for (const key of defaultKeys) if (vi[key] === undefined) missingByFamily[familyOf(key)] = (missingByFamily[familyOf(key)] || 0) + 1;
  const missingTotal = Object.values(missingByFamily).reduce((sum, n) => sum + n, 0);
  issues.info('locale.vi-missing', 'strings', `${missingTotal} English keys have no vi value and fall back to English by design (${Object.entries(missingByFamily).map(([f, n]) => f + ':' + n).join(', ')})`, 'vi.missing');
}

function checkSave(issues, ctx) {
  const save = ctx.saveSchema;
  if (!save) { issues.error('save.schema', 'save', 'save schema could not be introspected', 'save'); return; }
  if (save.stateVersion !== save.migration.toVersion) issues.error('save.version', 'save', `GameState.defaults version ${save.stateVersion} differs from SaveManager migrate target ${save.migration.toVersion}`, 'save.version');
  if (save.migration.sourceDeclaredVersion !== null && save.migration.sourceDeclaredVersion !== save.migration.toVersion) {
    issues.error('save.version', 'save', `SaveManager declares VERSION ${save.migration.sourceDeclaredVersion} but migrateSave produces ${save.migration.toVersion}`, 'save.version');
  }
  if (!save.migration.toVersion) issues.warn('save.migration', 'save', 'V1 save migration target could not be determined', 'save.migration');
  for (const field of ['meta', 'state', 'flowLocation']) if (save.payload.fields.indexOf(field) < 0) issues.error('save.payload', 'save', `save payload is missing "${field}"`, 'save.payload');
  for (const field of ['version', 'savedAt', 'name', 'day', 'slot', 'place', 'hearts']) if (save.metaFields.indexOf(field) < 0) issues.error('save.meta', 'save', `save meta is missing "${field}"`, 'save.meta');
  if (L.maxPhotos() === null) issues.warn('save.photo-cap', 'save', 'photo album cap could not be read from js/game/Collect.js', 'save.photos');
}

function checkAssets(issues, ctx) {
  const art = ctx.TS.Data.art || {};
  for (const group of ['sprites', 'portraits', 'tiles']) {
    for (const [key, value] of Object.entries(art[group] || {})) {
      if (key[0] === '_') continue;
      if (value && typeof value === 'string' && !L.sourceExists(value)) issues.warn('asset.path', 'art', `${group}.${key} points to missing file "${value}"`, `art.${group}.${key}`);
    }
  }
  for (const [key, value] of Object.entries(art.audio || {})) {
    if (key[0] === '_') continue;
    if (value && typeof value === 'string' && !L.sourceExists(value)) issues.warn('asset.path', 'art', `audio.${key} points to missing file "${value}"`, `art.audio.${key}`);
  }
  for (const [key, value] of Object.entries(art.backgrounds || {})) {
    if (key[0] === '_') continue;
    if (value && value.image && !L.sourceExists(value.image)) issues.warn('asset.path', 'art', `backgrounds.${key}.image points to missing file "${value.image}"`, `art.backgrounds.${key}`);
  }
  const configured = (obj) => Object.entries(obj || {}).filter(([key, value]) => key[0] !== '_' && value && typeof value === 'string').length;
  const summary = {
    spritesConfigured: configured(art.sprites),
    portraitsConfigured: configured(art.portraits),
    tilesConfigured: configured(art.tiles),
    backgroundsConfigured: Object.values(art.backgrounds || {}).filter((value) => value && value.image).length,
    audioConfigured: configured(art.audio),
    note: 'Unset (null) art/audio slots are placeholders by design; only configured paths are checked.',
  };
  issues.info('asset.placeholders', 'art', `asset slots configured — sprites ${summary.spritesConfigured}, portraits ${summary.portraitsConfigured}, tiles ${summary.tilesConfigured}, backgrounds ${summary.backgroundsConfigured}, audio ${summary.audioConfigured}`, 'art');
  return summary;
}

function checkConfig(issues, idx) {
  const cfg = idx.D.config || {};
  const ref = 'config';
  if (!isInt(cfg.days) || cfg.days < 1) issues.error('config.days', 'config', 'config.days is not a positive integer', ref);
  if (!isInt(cfg.startDay) || cfg.startDay < 1) issues.warn('config.start-day', 'config', 'config.startDay is not a positive integer', ref);
  if (typeof cfg.startMoney !== 'number' || cfg.startMoney < 0) issues.warn('config.start-money', 'config', 'config.startMoney is invalid', ref);
  if (!isInt(cfg.startWeekday) || cfg.startWeekday < 0 || cfg.startWeekday > 6) issues.warn('config.start-weekday', 'config', 'config.startWeekday is outside 0..6', ref);
  if (typeof cfg.statCap !== 'number' || cfg.statCap <= 0) issues.warn('config.stat-cap', 'config', 'config.statCap is invalid', ref);
  if (!Array.isArray(cfg.stageThresholds) || cfg.stageThresholds.length !== 3 || !cfg.stageThresholds.every((v) => typeof v === 'number')) {
    issues.error('config.thresholds', 'config', 'config.stageThresholds must be three numbers', ref);
  } else if (!(cfg.stageThresholds[0] <= cfg.stageThresholds[1] && cfg.stageThresholds[1] <= cfg.stageThresholds[2])) {
    issues.error('config.thresholds', 'config', 'config.stageThresholds must be ascending', ref);
  }
  for (const level of ['love', 'like', 'neutral', 'dislike']) {
    if (!cfg.giftDeltas || typeof cfg.giftDeltas[level] !== 'number') issues.warn('config.gift-deltas', 'config', `config.giftDeltas.${level} is missing`, ref);
  }
  if (!cfg.weatherWeights || typeof cfg.weatherWeights !== 'object') issues.warn('config.weather', 'config', 'config.weatherWeights is missing', ref);
  else {
    const total = Object.values(cfg.weatherWeights).reduce((sum, value) => sum + Number(value || 0), 0);
    if (Math.abs(total - 1) > 0.01) issues.warn('config.weather', 'config', `config.weatherWeights sum to ${total}, not 1`, ref);
  }
  if (cfg.forcedWeather) {
    for (const [day, weather] of Object.entries(cfg.forcedWeather)) {
      if (!isInt(Number(day)) || Number(day) < 1 || Number(day) > (cfg.days || 30)) issues.warn('config.forced-weather', 'config', `config.forcedWeather day "${day}" is outside the run`, ref);
      if (idx.weather.size && !idx.weather.has(weather)) issues.warn('config.forced-weather', 'config', `config.forcedWeather day ${day} uses unknown weather "${weather}"`, ref);
    }
  }
  if (!Array.isArray(cfg.slotLabels) || cfg.slotLabels.length !== 4) issues.warn('config.slots', 'config', 'config.slotLabels should have four entries', ref);
  if (cfg.startMap && !idx.mapIds.has(cfg.startMap)) issues.error('config.start-map', 'config', `config.startMap "${cfg.startMap}" is unknown`, ref);
  else if (cfg.startMap && idx.D.maps[cfg.startMap] && idx.D.maps[cfg.startMap].spawns && idx.D.maps[cfg.startMap].spawns.start) {
    if (!pointInBounds(idx.D.maps[cfg.startMap], idx.D.maps[cfg.startMap].spawns.start)) issues.error('config.start-spawn', 'config', 'config start spawn is out of bounds', ref);
  }
}

function checkAmbientGlobal(issues, ctx, idx) {
  const ambient = ctx.raw['ambient.json'] || {};
  for (const [group, lines] of Object.entries(ambient.barks || {})) {
    if (!Array.isArray(lines)) { issues.error('ambient.barks', 'ambient', `ambient.barks.${group} is not an array`, `barks.${group}`); continue; }
    lines.forEach((line, index) => {
      if (typeof line !== 'string' || !line.trim()) issues.warn('ambient.barks', 'ambient', `ambient.barks.${group}[${index}] is not a non-empty string`, `barks.${group}[${index}]`);
    });
  }
  for (const [mapId, critters] of Object.entries(ambient.critters || {})) {
    const map = idx.D.maps[mapId];
    if (!map) { issues.error('ambient.critters-map', 'ambient', `ambient.critters references unknown map "${mapId}"`, `critters.${mapId}`); continue; }
    (critters || []).forEach((critter, index) => {
      const ref = `critters.${mapId}[${index}]`;
      if (!critter || typeof critter.kind !== 'string') issues.warn('ambient.critter', 'ambient', `${ref} has no kind`, ref);
      if (!isInt(critter.x) || !isInt(critter.y) || critter.x < 0 || critter.y < 0 || critter.x >= map.w || critter.y >= map.h) {
        issues.warn('ambient.critter', 'ambient', `${ref} is outside ${mapId}`, ref);
      }
    });
  }
}

module.exports = {
  checkMaps, checkDialogues, checkEvents, checkEndings, checkActivities,
  checkMinigames, checkPromises, checkWorldData, checkStrings, checkSave, checkAssets,
  checkConfig, checkAmbientGlobal,
};
