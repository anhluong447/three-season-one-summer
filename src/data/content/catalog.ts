/**
 * Content ingress: sorted merge, deterministic enrichment, localization and
 * cross-reference validation (`js/core/DataStore.js`).
 *
 * Input is the flat `{ 'characters/mira.json': {...} }` map produced by the
 * data directory. Records are deep-cloned before enrichment so the caller's
 * objects are never mutated and authored text stays byte-identical.
 */

import type {
  ActivityRecord,
  CharacterRecord,
  ContentCatalog,
  ContentLoadResult,
  DialogueGraph,
  DialogueNode,
  EndingRecord,
  EventRecord,
  GameConfig,
  ItemRecord,
  JournalRecord,
  MapRecord,
  MemoriesContent,
  NpcScheduleRecord,
  PromiseTemplate,
  RelationshipProfile,
  RivalAction,
  RumorTemplate,
  ScheduleRecord,
  ShopRecord,
  TileRecord,
  VillagerRecord,
  VillagersContent,
  VillagerNetwork,
  CollectiblesContent,
} from '@domain/content/types';
import { Localization } from '@domain/content/localization';

export class ContentError extends Error {
  readonly diagnostics: readonly string[];

  constructor(diagnostics: readonly string[]) {
    super('content validation failed: ' + diagnostics.join('; '));
    this.name = 'ContentError';
    this.diagnostics = diagnostics;
  }
}

type RawRecord = Record<string, unknown>;

function isRecord(value: unknown): value is RawRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

function stringField(record: RawRecord, field: string): string | undefined {
  const value = record[field];
  return typeof value === 'string' ? value : undefined;
}

function recordOf<T>(value: unknown): Record<string, T> {
  return isRecord(value) ? (value as Record<string, T>) : {};
}

function registerRecord(
  localization: Localization,
  record: { _k?: string; [key: string]: unknown } | undefined,
  fields: readonly string[],
): void {
  if (!record?._k) return;
  for (const field of fields) {
    const value = record[field];
    if (typeof value === 'string') localization.register(record._k + '.' + field, value);
  }
}

export function loadContent(files: Readonly<Record<string, unknown>>): ContentLoadResult {
  if (!isRecord(files)) throw new ContentError(['content bundle must be an object of path -> JSON record']);
  const diagnostics: string[] = [];
  const source = JSON.parse(JSON.stringify(files)) as RawRecord;

  const localization = new Localization();
  const characters: Record<string, CharacterRecord> = {};
  const dialogues: Record<string, DialogueGraph> = {};
  const events: EventRecord[] = [];
  const items: Record<string, ItemRecord> = {};
  const schedules: Record<string, ScheduleRecord> = {};
  const maps: Record<string, MapRecord> = {};
  const endings: EndingRecord[] = [];
  const minigames: Record<string, unknown> = {};
  const root: Record<string, unknown> = {};

  const duplicateErrors: string[] = [];
  const seen = {
    dialogue: new Map<string, string>(),
    event: new Map<string, string>(),
    item: new Map<string, string>(),
    character: new Map<string, string>(),
    map: new Map<string, string>(),
    ending: new Map<string, string>(),
  };
  const claim = (kind: keyof typeof seen, id: string, path: string): void => {
    const previous = seen[kind].get(id);
    if (previous !== undefined) duplicateErrors.push(`duplicate ${kind} id "${id}" in ${path} (already in ${previous})`);
    else seen[kind].set(id, path);
  };

  for (const path of Object.keys(source).sort()) {
    const value = source[path];
    const parts = path.split('/');
    const directory = parts.length > 1 ? parts[0] : '';
    const name = (parts[parts.length - 1] ?? '').replace(/\.json$/, '');
    if (!isRecord(value) && !Array.isArray(value)) {
      duplicateErrors.push(`content record is not an object: ${path}`);
      continue;
    }
    if (Array.isArray(value)) {
      if (directory !== 'events' && directory !== 'endings') {
        duplicateErrors.push(`content record is not an object: ${path}`);
        continue;
      }
      if (directory === 'events') {
        for (const entry of value) {
          if (!isRecord(entry)) {
            duplicateErrors.push(`event is not an object: ${path}`);
            continue;
          }
          const id = stringField(entry, 'id');
          if (!id) {
            duplicateErrors.push(`event record has no id: ${path}`);
            continue;
          }
          claim('event', id, path);
          entry._file = path;
          events.push(entry as EventRecord);
        }
      } else {
        for (const entry of value) {
          if (!isRecord(entry)) {
            duplicateErrors.push(`ending is not an object: ${path}`);
            continue;
          }
          const id = stringField(entry, 'id');
          if (!id) {
            duplicateErrors.push(`ending record has no id: ${path}`);
            continue;
          }
          claim('ending', id, path);
          endings.push(entry as EndingRecord);
        }
      }
      continue;
    }
    switch (directory) {
      case '':
        root[name] = value;
        break;
      case 'characters': {
        const id = stringField(value, 'id');
        if (!id) {
          duplicateErrors.push(`character record has no id: ${path}`);
          break;
        }
        claim('character', id, path);
        characters[id] = value as CharacterRecord;
        break;
      }
      case 'dialogue':
        for (const id of Object.keys(value)) {
          const graph = value[id];
          if (!isRecord(graph)) {
            duplicateErrors.push(`dialogue is not an object: ${path}#${id}`);
            continue;
          }
          claim('dialogue', id, path);
          graph.id = id;
          graph._file = path;
          dialogues[id] = graph as DialogueGraph;
        }
        break;
      case 'events':
        for (const entry of asArray(value)) {
          if (!isRecord(entry)) {
            duplicateErrors.push(`event is not an object: ${path}`);
            continue;
          }
          const id = stringField(entry, 'id');
          if (!id) {
            duplicateErrors.push(`event record has no id: ${path}`);
            continue;
          }
          claim('event', id, path);
          entry._file = path;
          events.push(entry as EventRecord);
        }
        break;
      case 'items':
        for (const id of Object.keys(value)) {
          const entry = value[id];
          if (!isRecord(entry)) {
            duplicateErrors.push(`item is not an object: ${path}#${id}`);
            continue;
          }
          claim('item', id, path);
          items[id] = { id, ...entry } as ItemRecord;
        }
        break;
      case 'schedules': {
        const heroine = stringField(value, 'heroine');
        if (!heroine) {
          duplicateErrors.push(`schedule record has no heroine: ${path}`);
          break;
        }
        schedules[heroine] = value as ScheduleRecord;
        break;
      }
      case 'maps': {
        const id = stringField(value, 'id');
        if (!id) {
          duplicateErrors.push(`map record has no id: ${path}`);
          break;
        }
        claim('map', id, path);
        maps[id] = value as MapRecord;
        break;
      }
      case 'endings':
        for (const entry of asArray(value)) {
          if (!isRecord(entry)) {
            duplicateErrors.push(`ending is not an object: ${path}`);
            continue;
          }
          const id = stringField(entry, 'id');
          if (!id) {
            duplicateErrors.push(`ending record has no id: ${path}`);
            continue;
          }
          claim('ending', id, path);
          endings.push(entry as EndingRecord);
        }
        break;
      case 'minigames':
        minigames[name] = value;
        break;
      case 'strings':
        if (name.startsWith('_')) break;
        if (name === 'ui') {
          for (const key of Object.keys(value)) {
            const text = value[key];
            if (typeof text === 'string') localization.register(key, text);
          }
        } else {
          const table: Record<string, string> = {};
          for (const key of Object.keys(value)) {
            const text = value[key];
            if (typeof text === 'string') table[key] = text;
          }
          localization.loadTable(name, table);
        }
        break;
      default:
        diagnostics.push('Data: unknown folder ' + path);
        break;
    }
  }

  const errors: string[] = [...duplicateErrors];
  if (errors.length) throw new ContentError(errors);

  const config = (root['config'] as GameConfig | undefined) ?? {};

  const heroineIds = Object.keys(characters).sort((a, b) => {
    const orderA = characters[a]?.order;
    const orderB = characters[b]?.order;
    if (orderA !== undefined && orderB !== undefined && orderA !== orderB) return orderA - orderB;
    return a < b ? -1 : 1;
  });

  const eventsById: Record<string, EventRecord> = {};
  const collectibleContent =
    (root['collectibles'] as CollectiblesContent | undefined) ?? { items: [], sets: {} };

  for (const id of heroineIds) {
    const character = characters[id];
    if (!character) continue;
    character._k = 'char.' + id;
    registerRecord(localization, character, ['name', 'title']);
    (character.bio ?? []).forEach((entry, index) => {
      entry._k = character._k + '.bio.' + index;
      if (typeof entry.text === 'string') localization.register(entry._k + '.text', entry.text);
    });
    (character.stageNames ?? []).forEach((text, index) =>
      localization.register(character._k + '.stage.' + index, text),
    );
    (character.nicknames ?? []).forEach((text, index) =>
      localization.register(character._k + '.nick.' + index, text),
    );
    for (const level of Object.keys(character.giftReactions ?? {})) {
      (character.giftReactions?.[level] ?? []).forEach((text, index) =>
        localization.register(character._k + '.gift.' + level + '.' + index, text),
      );
    }
    for (const item of Object.keys(character.itemLines ?? {})) {
      const text = character.itemLines?.[item];
      if (typeof text === 'string') localization.register(character._k + '.itemline.' + item, text);
    }
    for (const stage of Object.keys(character.idleLines ?? {})) {
      (character.idleLines?.[stage] ?? []).forEach((text, index) =>
        localization.register(character._k + '.idle.' + stage + '.' + index, text),
      );
    }
    (character.outings ?? []).forEach((outing) => {
      outing._k = character._k + '.outing.' + outing.id;
      if (typeof outing.label === 'string') localization.register(outing._k + '.label', outing.label);
      if (typeof outing.desc === 'string') localization.register(outing._k + '.desc', outing.desc);
    });
  }

  for (const id of Object.keys(dialogues)) {
    const graph = dialogues[id];
    if (!graph) continue;
    for (const nodeId of Object.keys(graph.nodes ?? {})) {
      const node = graph.nodes[nodeId];
      if (!node) continue;
      node._k = id + '.' + nodeId;
      if (typeof node.text === 'string') localization.register(node._k + '.text', node.text);
      (node.choices ?? []).forEach((choice, index) => {
        choice._k = node._k + '.c' + index;
        if (typeof choice.text === 'string') localization.register(choice._k + '.text', choice.text);
        if (typeof choice.lockedHint === 'string') localization.register(choice._k + '.hint', choice.lockedHint);
      });
    }
  }

  for (const event of events) {
    eventsById[event.id] = event;
    event._k = 'event.' + event.id;
    if (typeof event.menuLabel === 'string') localization.register(event._k + '.menuLabel', event.menuLabel);
    if (event.journal && typeof event.journal === 'object') {
      if (typeof event.journal.title === 'string') localization.register(event._k + '.jtitle', event.journal.title);
      if (typeof event.journal.text === 'string') localization.register(event._k + '.jtext', event.journal.text);
    }
  }

  for (const id of Object.keys(items)) {
    const item = items[id];
    if (!item) continue;
    item._k = 'item.' + id;
    registerRecord(localization, item, ['name', 'desc']);
  }

  const shops = recordOf<ShopRecord>(root['shops']);
  for (const id of Object.keys(shops)) {
    const shop = shops[id];
    if (!shop) continue;
    shop._k = 'shop.' + id;
    registerRecord(localization, shop, ['name', 'greeting']);
  }

  const activities = recordOf<ActivityRecord>(root['activities']);
  for (const id of Object.keys(activities)) {
    const activity = activities[id];
    if (!activity) continue;
    activity._k = 'act.' + id;
    registerRecord(localization, activity, ['label', 'desc']);
    (activity.flavor ?? []).forEach((text, index) =>
      localization.register(activity._k + '.flavor.' + index, text),
    );
    for (const tier of Object.keys(activity.results ?? {})) {
      const result = activity.results?.[tier];
      if (result?.text !== undefined) localization.register(activity._k + '.res.' + tier + '.text', result.text);
    }
  }

  const journal = recordOf<JournalRecord>(root['journal']);
  for (const id of Object.keys(journal)) {
    const entry = journal[id];
    if (!entry) continue;
    entry._k = 'journal.' + id;
    registerRecord(localization, entry, ['title', 'text']);
  }

  for (const ending of endings) {
    ending._k = 'ending.' + ending.id;
    if (typeof ending.title === 'string') localization.register(ending._k + '.title', ending.title);
    (ending.epilogue ?? []).forEach((paragraph, index) =>
      localization.register(ending._k + '.epilogue.' + index, paragraph),
    );
  }
  endings.sort((a, b) => (b.priority || 0) - (a.priority || 0));

  const cooking = minigames['cooking'];
  if (isRecord(cooking) && isRecord(cooking['recipes'])) {
    for (const recipeId of Object.keys(cooking['recipes'])) {
      const recipe = cooking['recipes'][recipeId];
      if (!isRecord(recipe)) continue;
      if (typeof recipe['title'] === 'string') localization.register('mg.cook.' + recipeId + '.title', recipe['title']);
      const steps = Array.isArray(recipe['steps']) ? recipe['steps'] : [];
      steps.forEach((step: unknown, index: number) => {
        if (isRecord(step) && typeof step['label'] === 'string') {
          localization.register('mg.cook.' + recipeId + '.step.' + index, step['label']);
        }
      });
    }
  }

  for (const item of collectibleContent.items ?? []) {
    if (typeof item.name === 'string') localization.register('collect.' + item.id + '.name', item.name);
    if (typeof item.desc === 'string') localization.register('collect.' + item.id + '.desc', item.desc);
  }
  for (const setId of Object.keys(collectibleContent.sets ?? {})) {
    const set = collectibleContent.sets?.[setId];
    if (!set) continue;
    if (typeof set.name === 'string') localization.register('collect.set.' + setId + '.name', set.name);
    if (typeof set.hint === 'string') localization.register('collect.set.' + setId + '.hint', set.hint);
    (set.rewards ?? []).forEach((reward, index) => {
      if (typeof reward.text === 'string') localization.register('collect.set.' + setId + '.r' + index, reward.text);
    });
  }

  const rawVillagers = recordOf<unknown>(root['villagers']);
  const members: Record<string, VillagerRecord> = {};
  for (const id of Object.keys(rawVillagers)) {
    if (id === 'levels' || id === 'levelNames') continue;
    const villager = rawVillagers[id];
    if (!isRecord(villager)) continue;
    members[id] = villager as VillagerRecord;
    const key = 'villager.' + id;
    (members[id]?.chat ?? []).forEach((line, index) => {
      if (line.text !== undefined) localization.register(key + '.chat.' + index, line.text);
    });
    const favor = members[id]?.favor;
    if (favor) {
      if (typeof favor.ask === 'string') localization.register(key + '.favor.ask', favor.ask);
      if (typeof favor.hint === 'string') localization.register(key + '.favor.hint', favor.hint);
      if (typeof favor.done === 'string') localization.register(key + '.favor.done', favor.done);
    }
    (members[id]?.gossip ?? []).forEach((line, index) => {
      if (line.text !== undefined) localization.register(key + '.gossip.' + index, line.text);
    });
    if (typeof members[id]?.bond?.text === 'string') {
      localization.register(key + '.bond', members[id]?.bond?.text);
    }
  }
  const levelNames = Array.isArray(rawVillagers['levelNames'])
    ? (rawVillagers['levelNames'] as string[])
    : [];
  const levels = Array.isArray(rawVillagers['levels']) ? (rawVillagers['levels'] as number[]) : [0, 2, 5, 9];
  levelNames.forEach((text, index) => localization.register('friend.' + index, text));
  const villagers: VillagersContent = { levels, levelNames, members };

  const ambient = isRecord(root['ambient']) ? root['ambient'] : {};
  if (isRecord(ambient['barks'])) {
    for (const key of Object.keys(ambient['barks'])) {
      const barks = ambient['barks'][key];
      if (!Array.isArray(barks)) continue;
      barks.forEach((text, index) => {
        if (typeof text === 'string') localization.register('ambient.barks.' + key + '.' + index, text);
      });
    }
  }

  const memoriesContent = isRecord(root['memories']) ? root['memories'] : {};
  const memories: MemoriesContent = {
    memories: recordOf(memoriesContent['memories']),
    scars: recordOf(memoriesContent['scars']),
  };
  for (const scarId of Object.keys(memories.scars)) {
    const scar = memories.scars[scarId];
    if (scar && typeof scar.name === 'string') localization.register('scar.' + scarId + '.name', scar.name);
  }

  const decor = recordOf<unknown>(root['decor']);
  const tiles = recordOf<TileRecord>(root['tiles']);
  for (const id of Object.keys(maps)) {
    const map = maps[id];
    if (!map) continue;
    map._k = 'map.' + id;
    if (typeof map.name === 'string') localization.register(map._k + '.name', map.name);
    if (!Array.isArray(map.rows) || map.rows.length === 0 || typeof map.rows[0] !== 'string') {
      errors.push('map ' + id + ' has no rows');
      continue;
    }
    map.w = map.rows[0].length;
    map.h = map.rows.length;
    map.solid = map.rows.map((row: string) =>
      Array.from(row).map((tile: string) => (tiles[tile] ? !!tiles[tile].solid : true)),
    );
    const decorations = decor[id];
    if (Array.isArray(decorations)) {
      for (const entry of decorations) {
        if (!isRecord(entry) || !entry['solid']) continue;
        const width = typeof entry['w'] === 'number' ? entry['w'] : 1;
        const height = typeof entry['h'] === 'number' ? entry['h'] : 1;
        const x = typeof entry['x'] === 'number' ? entry['x'] : 0;
        const y = typeof entry['y'] === 'number' ? entry['y'] : 0;
        const x0 = Math.round(x - width / 2);
        const y0 = Math.round(y - height / 2);
        for (let yy = y0; yy < y0 + height; yy++) {
          for (let xx = x0; xx < x0 + width; xx++) {
            if (map.solid[yy]?.[xx] !== undefined) map.solid[yy]![xx] = true;
          }
        }
      }
    }
    (map.hotspots ?? []).forEach((hotspot) => {
      hotspot._k = map._k + '.hs.' + hotspot.id;
      registerRecord(localization, hotspot, ['label', 'text']);
    });
    (map.ambient ?? []).forEach((area) => {
      area._k = map._k + '.amb.' + area.id;
      (area.barks ?? []).forEach((text, index) =>
        localization.register(area._k + '.bark.' + index, text),
      );
      registerRecord(localization, area, ['name']);
      (area.lines ?? []).forEach((line, index) => {
        const text = typeof line === 'string' ? line : line.text;
        if (text !== undefined) localization.register(area._k + '.line.' + index, text);
      });
    });
    (map.transitions ?? []).forEach((transition, index) => {
      transition._k = map._k + '.tr.' + index;
      if (typeof transition.blocked === 'string') {
        localization.register(transition._k + '.blocked', transition.blocked);
      }
    });
  }

  if (errors.length) throw new ContentError(errors);

  validateReferences(dialogues, events, maps, schedules, errors);
  if (errors.length) throw new ContentError(errors);

  const catalog: ContentCatalog = {
    config,
    tiles,
    art: recordOf<unknown>(root['art']),
    journal,
    activities,
    shops,
    characters,
    dialogues,
    events,
    eventsById,
    items,
    schedules,
    maps,
    endings,
    minigames,
    heroineIds,
    villagers,
    npcSchedules: recordOf<NpcScheduleRecord>(root['npc_schedules']),
    memories,
    promises: recordOf<PromiseTemplate>(root['promises']),
    rumorTemplates: recordOf<RumorTemplate>(root['rumor_templates']),
    rivalActions: recordOf<RivalAction>(root['rival_actions']),
    villagerNetwork: {
      edges: villagerEdges(root['villager_network']),
    },
    relationshipProfiles: recordOf<RelationshipProfile>(root['relationship_profiles']),
    collectibles: collectibleContent,
    localization,
    t: (obj, field, fallback) => {
      if (!obj) return fallback ?? '';
      const own = obj[field];
      return localization.get(
        (obj._k ?? '') + '.' + field,
        typeof own === 'string' ? own : fallback,
      );
    },
    itemName: (id) => {
      const item = items[id];
      return item ? catalog.t(item, 'name') : id;
    },
    item: (id) => items[id],
    heroine: (id) => characters[id],
  };

  return { catalog, diagnostics };
}

function villagerEdges(value: unknown): VillagerNetwork['edges'] {
  if (!isRecord(value) || !Array.isArray(value['edges'])) return [];
  return value['edges'].filter((edge): edge is VillagerNetwork['edges'][number] => isRecord(edge));
}

function validateReferences(
  dialogues: Record<string, DialogueGraph>,
  events: readonly EventRecord[],
  maps: Record<string, MapRecord>,
  schedules: Record<string, ScheduleRecord>,
  errors: string[],
): void {
  for (const [id, graph] of Object.entries(dialogues)) {
    const nodes = graph.nodes ?? {};
    if (!nodes[graph.start || 'start']) errors.push(`dialogue ${id}: missing start node ${graph.start || 'start'}`);
    for (const [nodeId, node] of Object.entries(nodes)) {
      if (!node) continue;
      checkNext(id, nodeId, node, nodes, errors);
      for (const branch of node.branch ?? []) checkTarget(id, nodeId, branch.next, nodes, errors);
      for (const choice of node.choices ?? []) checkTarget(id, nodeId, choice.next, nodes, errors);
      if (node.call && !dialogues[node.call]) errors.push(`dialogue ${id}/${nodeId}: missing call ${node.call}`);
    }
  }
  for (const event of events) {
    if (!dialogues[event.dialogue]) errors.push(`event ${event.id}: missing dialogue ${event.dialogue}`);
    if (typeof event.trigger !== 'string') errors.push(`event ${event.id}: missing trigger`);
  }
  for (const [heroine, schedule] of Object.entries(schedules)) {
    for (const place of [
      ...(schedule.rules ?? []).map((rule) => rule.place),
      ...Object.values(schedule.default ?? {}),
    ]) {
      if (!place) continue;
      const [mapId, anchor] = place.split('/');
      if (!mapId || !maps[mapId]) {
        errors.push(`schedule ${heroine}: missing map in place ${place}`);
        continue;
      }
      if (anchor && !maps[mapId]?.anchors?.[anchor]) {
        errors.push(`schedule ${heroine}: missing anchor in place ${place}`);
      }
    }
  }
}

function checkNext(
  dialogueId: string,
  nodeId: string,
  node: DialogueNode,
  nodes: Readonly<Record<string, DialogueNode>>,
  errors: string[],
): void {
  if (typeof node.next === 'string') checkTarget(dialogueId, nodeId, node.next, nodes, errors);
  checkTarget(dialogueId, nodeId, node.else, nodes, errors);
}

function checkTarget(
  dialogueId: string,
  nodeId: string,
  target: string | undefined,
  nodes: Readonly<Record<string, DialogueNode>>,
  errors: string[],
): void {
  if (target && !nodes[target]) {
    errors.push(`dialogue ${dialogueId}/${nodeId}: missing node ${target}`);
  }
}
