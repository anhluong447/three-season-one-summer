/** Heroine schedules, occupancy and NPC routines (`Flow.refreshNPCs`, `NPCScheduleManager`). */

import type { ContentCatalog } from '../content/types';
import type { GameState } from '../session/state';
import type { PromiseService } from '../relationship/promise';

export interface NpcLocation {
  map: string;
  anchor: string;
  x: number;
  y: number;
}

export interface ScheduleHost {
  readonly state: GameState;
  readonly catalog: ContentCatalog;
  readonly promise: PromiseService;
  warn(message: string): void;
  checkCondition(condition: unknown): boolean;
}

const NEIGHBORS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];

const TOWN_NPCS = [
  'gen',
  'bo',
  'ume',
  'lan',
  'rei',
  'pip',
  'sora',
  'hana',
  'taro',
  'mina',
  'ota',
  'oka',
  'hayashi',
  'sunbather',
];

export function resolvePlace(host: ScheduleHost, heroine: string): string | null {
  const state = host.state;
  const due = host.promise
    .list('accepted')
    .find(
      (promise) =>
        promise.owner === heroine &&
        promise.dueDay === state.day &&
        (promise.slots ?? []).indexOf(state.slotName()) >= 0,
    );
  if (due?.place) {
    const map = host.catalog.maps[due.place];
    if (map) {
      const anchor = map.anchors ? Object.keys(map.anchors)[0] : undefined;
      if (anchor && map.anchors?.[anchor]) return due.place + '/' + anchor;
    }
  }

  const schedule = host.catalog.schedules[heroine];
  if (!schedule) return null;
  for (const rule of schedule.rules ?? []) {
    if (host.checkCondition(rule.when)) return rule.place ?? null;
  }
  return schedule.default?.[state.slotName()] ?? null;
}

export function refreshNpcs(host: ScheduleHost): Record<string, NpcLocation> {
  const locations: Record<string, NpcLocation> = {};
  const taken: Record<string, boolean> = {};
  const positionKey = (map: string, x: number, y: number): string => map + ':' + x + ',' + y;

  for (const heroine of host.catalog.heroineIds) {
    const place = resolvePlace(host, heroine);
    if (!place) continue;
    const [mapId, anchor] = place.split('/');
    if (!mapId) continue;
    const map = host.catalog.maps[mapId];
    const anchorPosition = anchor ? map?.anchors?.[anchor] : undefined;
    if (!map || !anchorPosition) {
      host.warn('schedule: bad place ' + place + ' for ' + heroine);
      continue;
    }
    let [x, y] = anchorPosition;
    if (taken[positionKey(mapId, x, y)]) {
      const neighbor = NEIGHBORS.map(([dx, dy]) => [x + (dx ?? 0), y + (dy ?? 0)] as const).find(
        ([candidateX, candidateY]) =>
          map.solid?.[candidateY]?.[candidateX] === false && !taken[positionKey(mapId, candidateX, candidateY)],
      );
      if (neighbor) {
        x = neighbor[0];
        y = neighbor[1];
      }
    }
    taken[positionKey(mapId, x, y)] = true;
    locations[heroine] = { map: mapId, anchor: anchor ?? '', x, y };
  }
  recordSightings(host, locations);
  return locations;
}

export function isPresent(
  host: ScheduleHost,
  locations: Readonly<Record<string, NpcLocation>>,
  heroine: string,
  map?: string,
): boolean {
  const location = locations[heroine];
  return !!location && location.map === (map || host.state.location.map);
}

export function presentHeroines(
  host: ScheduleHost,
  locations: Readonly<Record<string, NpcLocation>>,
  map?: string,
): string[] {
  const here = map || host.state.location.map;
  return host.catalog.heroineIds.filter((heroine) => isPresent(host, locations, heroine, here));
}

export function recordSightings(
  host: ScheduleHost,
  locations: Readonly<Record<string, NpcLocation>>,
): void {
  const state = host.state;
  const here = state.location.map;
  for (const heroine of presentHeroines(host, locations, here)) {
    const location = locations[heroine];
    if (!location) continue;
    const key = state.weekday() + '.' + state.slotName();
    state.knowledge.schedule[heroine] = state.knowledge.schedule[heroine] ?? {};
    state.knowledge.schedule[heroine]![key] = {
      map: location.map,
      anchor: location.anchor,
      weather: state.weather(),
    };
  }
}

export interface NpcScheduleSlotResult {
  map?: string | undefined;
  x?: number | undefined;
  y?: number | undefined;
  dir?: string | undefined;
  activity?: string | undefined;
  dialogue?: string | undefined;
}

export function getNpcSchedule(
  catalog: ContentCatalog,
  npcId: string,
  slot: number | string,
  weather: string,
): NpcScheduleSlotResult | null {
  const data = catalog.npcSchedules[npcId];
  if (!data) return null;
  const slotKey = typeof slot === 'number' ? (['morning', 'afternoon', 'evening', 'night'][slot] ?? 'morning') : slot;
  const weatherKey = weather === 'rain' ? 'rain' : 'default';
  const group = data[weatherKey]?.[slotKey] ?? data.default?.[slotKey];
  return group ?? null;
}

export function getActiveNpcsForMap(
  catalog: ContentCatalog,
  mapId: string,
  slot: number,
  weather: string,
): { id: string; x?: number | undefined; y?: number | undefined; dir?: string | undefined; activity?: string | undefined; dialogue?: string | undefined }[] {
  const active: {
    id: string;
    x?: number | undefined;
    y?: number | undefined;
    dir?: string | undefined;
    activity?: string | undefined;
    dialogue?: string | undefined;
  }[] = [];
  for (const npcId of TOWN_NPCS) {
    if (!catalog.npcSchedules[npcId]) continue;
    const schedule = getNpcSchedule(catalog, npcId, slot, weather);
    if (schedule?.map === mapId) {
      active.push({
        id: npcId,
        x: schedule.x,
        y: schedule.y,
        dir: schedule.dir || 'down',
        activity: schedule.activity,
        dialogue: schedule.dialogue,
      });
    }
  }
  return active;
}
