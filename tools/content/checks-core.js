/* tools/content/checks-core.js  —  R00.03 shared checks: conditions, effects, duplicates, heroines */
'use strict';

const L = require('./lib');
const Inv = require('./inventory');

class Issues {
  constructor() {
    this.list = [];
    this.seen = new Set();
    this.firstMessage = new Map();
  }

  add(severity, code, family, message, ref) {
    const base = `${code}|${ref || message}`;
    // Keep the historical code+field key for the first finding so baselines
    // stay valid, but never mask a distinct message at the same field: suffix it.
    const key = this.seen.has(base) && this.firstMessage.get(base) !== message ? `${base}|${message}` : base;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    if (!this.firstMessage.has(base)) this.firstMessage.set(base, message);
    this.list.push({ key, severity, code, family, message, ref: ref || null });
  }

  error(code, family, message, ref) { this.add('error', code, family, message, ref); }
  warn(code, family, message, ref) { this.add('warning', code, family, message, ref); }
  info(code, family, message, ref) { this.add('info', code, family, message, ref); }
}

function isObject(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function isInt(value) { return typeof value === 'number' && Number.isInteger(value); }

function buildIndexes(ctx) {
  const TS = ctx.TS;
  const D = TS.Data;
  const art = D.art || {};
  const expressionNames = (() => {
    try {
      const source = L.readSource('js/game/ExpressionPortraits.js');
      const names = new Set(['neutral']);
      const re = /map:\s*\{([^}]*)\}/g;
      let match;
      while ((match = re.exec(source))) {
        const keyRe = /([A-Za-z_]+)\s*:/g;
        let keyMatch;
        while ((keyMatch = keyRe.exec(match[1]))) names.add(keyMatch[1]);
      }
      return names;
    } catch (e) { return new Set(['neutral', 'happy', 'angry', 'shy', 'sad', 'blush', 'serious']); }
  })();
  const ambientIds = new Set();
  for (const map of Object.values(D.maps)) for (const ambient of map.ambient || []) ambientIds.add(ambient.id);

  return {
    TS, D, art,
    heroineIds: new Set(D.heroineIds),
    mapIds: new Set(Object.keys(D.maps)),
    dialogueIds: new Set(Object.keys(D.dialogues)),
    eventIds: new Set(D.events.map((event) => event.id)),
    itemIds: new Set(Object.keys(D.items)),
    activityIds: new Set(Object.keys(D.activities)),
    shopIds: new Set(Object.keys(D.shops)),
    journalIds: new Set(Object.keys(D.journal)),
    endingIds: new Set(D.endings.map((ending) => ending.id)),
    minigameNames: new Set(Object.keys(D.minigames)),
    promiseIds: new Set(Object.keys(D.promises || {})),
    rumorIds: new Set(Object.keys(D.rumor_templates || {})),
    memoryIds: new Set(Object.keys((D.memories && D.memories.memories) || {})),
    scarIds: new Set(Object.keys((D.memories && D.memories.scars) || {})),
    collectibleIds: new Set(((D.collectibles && D.collectibles.items) || []).map((item) => item.id)),
    collectibleSetIds: new Set(Object.keys((D.collectibles && D.collectibles.sets) || {})),
    villagerIds: new Set(Object.keys(D.villagers || {}).filter((id) => !['levels', 'levelNames', 'gen'].includes(id))),
    audioKeys: new Set(Object.keys(art.audio || {}).filter((key) => key[0] !== '_')),
    backgroundKeys: new Set(Object.keys(art.backgrounds || {}).filter((key) => key[0] !== '_')),
    slots: new Set(TS.GameState.SLOTS),
    weekdays: new Set(TS.GameState.WEEKDAYS),
    stats: new Set(TS.GameState.STATS),
    weather: new Set(Object.keys((D.config && D.config.weatherWeights) || {})),
    statuses: new Set(TS.RelationshipManager.STATUSES || []),
    phases: new Set(TS.RivalManager.PHASES || []),
    promiseStatuses: new Set(['none', 'offered', 'accepted', 'completed', 'missed', 'canceled', 'expired']),
    expressionNames,
    ambientIds,
    npcScheduleIds: new Set(Object.keys(D.npc_schedules || {})),
    fxNames: new Set(L.fxNames()),
    proceduralTracks: new Set(L.proceduralTracks()),
    sfxTones: new Set(['confirm', 'cancel', 'hit', 'perfect', 'miss', 'text', 'heart', 'coin', 'error', 'go', 'shutter']),
  };
}

function walkRaw(ctx, visit) {
  for (const [relPath, value] of Object.entries(ctx.raw)) traverse(value, `data/${relPath}#`, visit);
}

function traverse(value, trail, visit) {
  visit(value, trail);
  if (Array.isArray(value)) {
    value.forEach((item, index) => traverse(item, `${trail}[${index}]`, visit));
  } else if (isObject(value)) {
    for (const [key, item] of Object.entries(value)) traverse(item, `${trail}.${key}`, visit);
  }
}

// ---------------------------------------------------------------- conditions
function literalValues(rhs) {
  if (rhs === undefined || rhs === null) return [];
  if (Array.isArray(rhs)) return rhs.slice();
  if (isObject(rhs)) return 'v' in rhs ? [rhs.v] : [];
  return [rhs];
}

function checkConditionShape(issues, cond, ref) {
  if (cond === undefined || cond === null || typeof cond === 'string' || typeof cond === 'boolean') return;
  if (Array.isArray(cond)) { cond.forEach((item) => checkConditionShape(issues, item, ref)); return; }
  if (!isObject(cond)) { issues.error('condition.shape', 'content', `condition is not a string/array/object: ${JSON.stringify(cond)}`, ref); return; }
  const keys = Object.keys(cond);
  const known = keys.filter((key) => ['any', 'all', 'not'].includes(key));
  if (!known.length) { issues.error('condition.shape', 'content', `unknown condition object ${JSON.stringify(keys)}`, ref); return; }
  if (keys.length > 1) issues.warn('condition.shape', 'content', `condition object mixes keys ${JSON.stringify(keys)}`, ref);
  for (const key of known) {
    if (key === 'not') {
      if (Array.isArray(cond.not)) issues.warn('condition.shape', 'content', '"not" should wrap one condition, not an array', ref);
      checkConditionShape(issues, cond.not, ref);
    } else if (!Array.isArray(cond[key])) {
      issues.error('condition.shape', 'content', `"${key}" must be an array`, ref);
    } else {
      cond[key].forEach((item) => checkConditionShape(issues, item, ref));
    }
  }
}

function checkPathRef(issues, ctx, idx, pathExpr, expr, ref) {
  const TS = ctx.TS;
  const parts = pathExpr.split('.');
  const fail = (message) => issues.error('condition.reference', 'content', `${message} in "${expr}"`, ref);
  const warn = (message) => issues.warn('condition.reference', 'content', `${message} in "${expr}"`, ref);

  switch (parts[0]) {
    case 'aff': case 'hearts': case 'talks': case 'present': case 'stage':
      if (!idx.heroineIds.has(parts[1])) fail(`unknown heroine "${parts[1]}"`);
      break;
    case 'stat':
      if (!idx.stats.has(parts[1])) fail(`unknown stat "${parts[1]}"`);
      break;
    case 'item':
      if (!idx.itemIds.has(parts[1])) fail(`unknown item "${parts[1]}"`);
      break;
    case 'ev':
      if (!idx.eventIds.has(parts[1])) fail(`unknown event "${parts[1]}"`);
      break;
    case 'flag':
      break;
    case 'seen':
      if (!idx.dialogueIds.has(parts[1])) warn(`seen.<dialogue> references unknown dialogue "${parts[1]}"`);
      break;
    case 'rel':
      if (!idx.heroineIds.has(parts[1])) fail(`unknown heroine "${parts[1]}"`);
      if (parts[2] === 'has_scar' && !idx.scarIds.has(parts[3])) fail(`unknown scar "${parts[3]}"`);
      break;
    case 'rival':
      if (!idx.heroineIds.has(parts[1])) fail(`unknown heroine "${parts[1]}"`);
      break;
    case 'promise':
      if (parts[1] !== 'has_conflict' && !idx.promiseIds.has(parts[1])) fail(`unknown promise "${parts[1]}"`);
      break;
    case 'rumor':
      if (!idx.rumorIds.has(parts[1])) fail(`unknown rumor template "${parts[1]}"`);
      break;
    case 'memory':
      if (!idx.memoryIds.has(parts[1])) fail(`unknown memory "${parts[1]}"`);
      break;
    case 'scar':
      if (!idx.heroineIds.has(parts[1])) fail(`unknown heroine "${parts[1]}"`);
      if (!idx.scarIds.has(parts[2])) fail(`unknown scar "${parts[2]}"`);
      break;
    default:
      if (!TS.Conditions.ROOT_VARS.test(pathExpr) && !TS.Conditions.PATH_VARS.test(pathExpr)) fail(`unknown variable "${pathExpr}"`);
  }
}

function checkCondition(issues, ctx, idx, cond, ref, flagsRead) {
  if (cond === undefined || cond === null || typeof cond === 'boolean') return;
  checkConditionShape(issues, cond, ref);
  for (const leaf of L.conditionLeaves(cond)) {
    if (typeof leaf !== 'string') continue;
    const syntax = ctx.TS.Conditions.validate(leaf);
    if (syntax) { issues.error('condition.invalid', 'content', syntax, ref); continue; }
    const parsed = ctx.TS.Conditions.parse(leaf);
    checkPathRef(issues, ctx, idx, parsed.lhs, leaf, ref);
    if (parsed.rhs && parsed.rhs.path) checkPathRef(issues, ctx, idx, parsed.rhs.path, leaf, ref);

    const lhs = parsed.lhs;
    const parts = lhs.split('.');
    const values = literalValues(parsed.rhs).map((value) => String(value));
    const enumError = (message) => issues.error('condition.enum', 'content', `${message} in "${leaf}"`, ref);

    if (lhs === 'slot') {
      for (const value of values) if (!idx.slots.has(value)) enumError(`invalid slot "${value}"`);
    } else if (lhs === 'weekday') {
      for (const value of values) if (!idx.weekdays.has(value)) enumError(`invalid weekday "${value}"`);
    } else if (lhs === 'weather') {
      for (const value of values) if (idx.weather.size && !idx.weather.has(value)) enumError(`invalid weather "${value}"`);
    } else if (lhs === 'loc') {
      for (const value of values) if (!idx.mapIds.has(value)) enumError(`loc compared to unknown map "${value}"`);
    } else if (lhs === 'slotIndex') {
      for (const value of values) if (value !== '' && (Number(value) < 0 || Number(value) > 3)) enumError(`slotIndex out of range "${value}"`);
    } else if (parts[0] === 'rel' && parts[2] === 'status') {
      for (const value of values) if (!idx.statuses.has(value)) enumError(`invalid relationship status "${value}"`);
    } else if (parts[0] === 'rival' && parts[2] === 'phase') {
      for (const value of values) if (!idx.phases.has(value)) enumError(`invalid rival phase "${value}"`);
    } else if (parts[0] === 'promise' && parts[2] === 'status') {
      for (const value of values) if (!idx.promiseStatuses.has(value)) enumError(`invalid promise status "${value}"`);
    }

    if (parts[0] === 'flag') flagsRead.add(parts[1]);
  }
}

// ---------------------------------------------------------------- effects
function checkEffect(issues, ctx, idx, effect, ref, effectStats, flagWrites) {
  if (typeof effect !== 'string' || !effect.trim()) {
    issues.error('effect.type', 'content', `effect is not a non-empty string: ${JSON.stringify(effect)}`, ref);
    return;
  }
  const TS = ctx.TS;
  const command = effect.trim().split(/\s+/)[0];
  const stat = effectStats[command] || (effectStats[command] = { count: 0, samples: [] });
  stat.count++;
  if (stat.samples.length < 8 && !stat.samples.includes(ref)) stat.samples.push(ref);

  const generic = TS.Effects.validate(effect, TS.Data);
  if (generic) { issues.error('effect.invalid', 'content', generic, ref); return; }
  let parsed;
  try { parsed = TS.Effects.parse(effect); } catch (e) { return; }
  const args = parsed.args;

  switch (parsed.cmd) {
    case 'flag': case 'unflag': case 'inc':
      if (!args[0]) issues.error('effect.flag', 'content', `empty flag name in "${effect}"`, ref);
      else flagWrites.add(args[0]);
      if (parsed.cmd === 'inc' && args[1] !== undefined && isNaN(Number(args[1]))) issues.error('effect.inc', 'content', `inc amount is not a number in "${effect}"`, ref);
      break;
    case 'tag': {
      const character = TS.Data.characters[args[0]];
      if (character && !(character.tagWeights && Object.prototype.hasOwnProperty.call(character.tagWeights, args[1]))) {
        issues.warn('effect.tag-unknown', 'content', `tag "${args[1]}" is not weighted for ${args[0]}; runtime falls back to weight 1`, ref);
      }
      break;
    }
    case 'toast':
      if (!TS.Strings.has(args[0])) issues.warn('effect.toast-string', 'content', `toast key "${args[0]}" is not a registered string`, ref);
      break;
    case 'sfx': case 'bgm': {
      const key = args[0];
      const track = String(key).replace(/^bgm_/, '');
      const known = parsed.cmd === 'sfx'
        ? idx.audioKeys.has(key) || idx.sfxTones.has(key)
        : idx.audioKeys.has(key) || idx.proceduralTracks.has(track);
      if (!known) issues.warn('effect.audio-key', 'content', `${parsed.cmd} key "${key}" has no art.audio entry and no synthesized fallback`, ref);
      break;
    }
    case 'fx':
      if (idx.fxNames.size && !idx.fxNames.has(args[0])) issues.warn('effect.fx', 'content', `fx "${args[0]}" is not implemented in js/game/FX.js`, ref);
      break;
    case 'rel':
      if (['trust', 'security', 'resentment'].indexOf(args[1]) < 0) issues.error('effect.rel-field', 'content', `unknown relationship field "${args[1]}" in "${effect}"`, ref);
      break;
    case 'relstate':
      if (!idx.statuses.has(args[1])) issues.error('effect.relstate', 'content', `unknown relationship status "${args[1]}" in "${effect}"`, ref);
      break;
    case 'scar':
      if (!idx.scarIds.has(args[1])) issues.error('effect.scar', 'content', `unknown scar "${args[1]}" in "${effect}"`, ref);
      break;
    case 'promise':
      if (!idx.promiseIds.has(args[0])) issues.error('effect.promise', 'content', `unknown promise "${args[0]}" in "${effect}"`, ref);
      if (['offer', 'accept', 'decline', 'complete', 'cancel'].indexOf(args[1]) < 0) {
        issues.error('effect.promise', 'content', `unknown promise action "${args[1]}" in "${effect}"`, ref);
      }
      break;
    case 'rival': {
      if (!TS.Data.characters[args[0]]) { issues.error('effect.rival', 'content', `unknown heroine "${args[0]}"`, ref); break; }
      const op = args[1];
      if (['influence', 'phase', 'intel', 'confrontation', 'confrontation_win', 'confrontation_loss'].indexOf(op) < 0) {
        issues.warn('effect.rival', 'content', `unknown rival action "${op}" in "${effect}"`, ref);
      } else if (op === 'phase' && !idx.phases.has(args[2])) {
        issues.error('effect.rival', 'content', `unknown rival phase "${args[2]}" in "${effect}"`, ref);
      } else if (op === 'influence' && isNaN(Number(args[2]))) {
        issues.error('effect.rival', 'content', `rival influence delta is not a number in "${effect}"`, ref);
      }
      break;
    }
    case 'rumor':
      if (['spawn', 'debunk', 'learn'].indexOf(args[0]) < 0) {
        issues.warn('effect.rumor', 'content', `unknown rumor action "${args[0]}" in "${effect}"`, ref);
      } else if (!idx.rumorIds.has(args[1])) {
        issues.error('effect.rumor', 'content', `unknown rumor template "${args[1]}" in "${effect}"`, ref);
      }
      break;
    case 'memory':
      if (!idx.memoryIds.has(args[1])) issues.error('effect.memory', 'content', `unknown memory "${args[1]}" in "${effect}"`, ref);
      break;
    case 'repair':
      if (!idx.scarIds.has(args[1])) issues.error('effect.repair', 'content', `unknown scar "${args[1]}" in "${effect}"`, ref);
      break;
    case 'goto': {
      const map = TS.Data.maps[args[0]];
      if (!map || !map.spawns || !map.spawns[args[1]]) issues.error('effect.goto', 'content', `unknown spawn "${args[1]}" on map "${args[0]}"`, ref);
      break;
    }
    case 'ending':
      if (!idx.endingIds.has(args[0])) issues.error('effect.ending', 'content', `unknown ending "${args[0]}"`, ref);
      break;
    default:
      break;
  }
}

// ---------------------------------------------------------------- duplicates
function checkDuplicates(issues, ctx) {
  const owners = { dialogue: {}, event: {}, item: {}, map: {}, ending: {}, character: {}, collectible: {}, 'collectible-set': {}, schedule: {} };
  for (const [fileRel, value] of Object.entries(ctx.raw)) {
    const family = Inv.familyOfRel(fileRel);
    const collect = (bucket, id) => { if (id) (owners[bucket][id] = owners[bucket][id] || []).push(fileRel); };
    if (family === 'dialogue') for (const id of Object.keys(value)) collect('dialogue', id);
    else if (family === 'events') for (const event of (Array.isArray(value) ? value : [value])) collect('event', event && event.id);
    else if (family === 'items') for (const id of Object.keys(value)) collect('item', id);
    else if (family === 'maps') collect('map', value && value.id);
    else if (family === 'endings') for (const ending of (Array.isArray(value) ? value : [value])) collect('ending', ending && ending.id);
    else if (family === 'characters') collect('character', value && value.id);
    else if (family === 'schedules') collect('schedule', (value && value.heroine) || fileRel.split('/').pop().replace(/\.json$/, ''));
    else if (family === 'collectibles') {
      for (const item of (value && value.items) || []) collect('collectible', item && item.id);
      for (const id of Object.keys((value && value.sets) || {})) collect('collectible-set', id);
    }
  }
  const labels = {
    dialogue: 'dialogue id', event: 'event id', item: 'item id', map: 'map id',
    ending: 'ending id', character: 'character id', collectible: 'collectible id', 'collectible-set': 'collectible set', schedule: 'schedule heroine',
  };
  for (const [bucket, map] of Object.entries(owners)) {
    for (const [id, files] of Object.entries(map)) {
      if (files.length > 1) issues.error(`duplicate.${bucket}`, bucket === 'event' ? 'events' : bucket, `duplicate ${labels[bucket]} "${id}" in ${files.join(', ')}`, id);
    }
  }
  for (const map of Object.values(ctx.TS.Data.maps)) {
    for (const field of ['hotspots', 'ambient']) {
      const counts = new Map();
      for (const entry of map[field] || []) counts.set(entry.id, (counts.get(entry.id) || 0) + 1);
      for (const [id, n] of counts) {
        if (n > 1) {
          const code = field === 'hotspots' ? 'duplicate.hotspot' : 'duplicate.ambient';
          const severity = field === 'hotspots' ? 'error' : 'warning';
          issues.add(severity, code, 'maps', `${field.slice(0, -1)} "${id}" appears ${n} times on ${map.id}`, `${map.id}.${id}`);
        }
      }
    }
  }
}

// ---------------------------------------------------------------- heroines
function checkCharacters(issues, ctx, idx) {
  const D = ctx.TS.Data;
  const orders = new Map();
  const outingIds = new Map();
  const itemTags = new Set();
  for (const item of Object.values(D.items)) for (const tag of item.tags || []) itemTags.add(tag);

  for (const id of D.heroineIds) {
    const character = D.characters[id];
    if (!character.id) issues.error('character.id', 'characters', `character ${id} has no id`, id);
    if (!character.name) issues.warn('character.name', 'characters', `character ${id} has no name`, id);
    if (character.order !== undefined) {
      if (orders.has(character.order)) issues.warn('character.order', 'characters', `heroines ${orders.get(character.order)} and ${id} share order ${character.order}`, id);
      else orders.set(character.order, id);
    }
    if ((character.stageNames || []).length !== 3) issues.warn('character.stage-names', 'characters', `${id} has ${(character.stageNames || []).length} stage names (expected 3)`, id);
    if ((character.nicknames || []).length !== 3) issues.warn('character.nicknames', 'characters', `${id} has ${(character.nicknames || []).length} nicknames (expected 3)`, id);
    for (const stage of Object.keys(character.talkPools || {})) {
      for (const dialogueId of character.talkPools[stage]) {
        if (!idx.dialogueIds.has(dialogueId)) issues.error('character.talk-dialogue', 'characters', `${id} talk pool ${stage} references unknown dialogue "${dialogueId}"`, `${id}.${stage}.${dialogueId}`);
      }
    }
    for (const outing of character.outings || []) {
      if (!outing.id) issues.error('character.outing-id', 'characters', `${id} has an outing without id`, id);
      else if (outingIds.has(outing.id)) issues.error('character.outing-duplicate', 'characters', `outing id "${outing.id}" is used by ${outingIds.get(outing.id)} and ${id}`, outing.id);
      else outingIds.set(outing.id, id);
      if (!idx.dialogueIds.has(outing.dialogue)) issues.error('character.outing-dialogue', 'characters', `${id} outing "${outing.id}" references unknown dialogue "${outing.dialogue}"`, `${id}.${outing.id}`);
      for (const slot of outing.slots || []) if (!idx.slots.has(slot)) issues.error('character.outing-slot', 'characters', `${id} outing "${outing.id}" has invalid slot "${slot}"`, `${id}.${outing.id}`);
    }
    for (const itemId of (character.likes || []).concat(character.dislikes || [])) {
      if (!idx.itemIds.has(itemId)) issues.error('character.item', 'characters', `${id} references unknown item "${itemId}"`, `${id}.${itemId}`);
    }
    for (const itemId of Object.keys(character.itemLines || {})) {
      if (!idx.itemIds.has(itemId)) issues.error('character.item', 'characters', `${id} itemLines references unknown item "${itemId}"`, `${id}.${itemId}`);
      else if (!(character.likes || []).includes(itemId) && !(character.dislikes || []).includes(itemId)) {
        issues.info('character.item-line', 'characters', `${id} itemLines entry "${itemId}" only renders for love/dislike, but the item is neither`, `${id}.${itemId}`);
      }
    }
    for (const tag of (character.likeTags || []).concat(character.dislikeTags || [])) {
      if (!itemTags.has(tag)) issues.info('character.unmatched-tag', 'characters', `${id} gift tag "${tag}" matches no item tag`, `${id}.${tag}`);
    }
    for (const level of Object.keys(character.giftReactions || {})) {
      if (['love', 'like', 'neutral', 'dislike'].indexOf(level) < 0) issues.error('character.gift-level', 'characters', `${id} has unknown gift reaction level "${level}"`, `${id}.${level}`);
    }
  }
}

module.exports = {
  Issues, buildIndexes, walkRaw, checkCondition, checkEffect,
  checkDuplicates, checkCharacters, isObject, isInt,
};
