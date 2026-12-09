/* ============================================================================
 * mapCatalog.ts — immutable projection of the authored map JSON.
 *
 * The catalog parses and validates `data/maps/*.json` once, derives static
 * collision exactly like `js/core/DataStore.js` (tile `solid` flags, unknown
 * tile characters solid, solid decor footprints blocking their tiles), and
 * answers map/spawn/anchor/transition/hotspot queries without touching the
 * DOM, the filesystem or the legacy globals.
 *
 * Legacy facts preserved here:
 *   - `rows[y][x]` is the tile character; `width = rows[0].length`,
 *     `height = rows.length`.
 *   - Map, spawn, anchor, transition, hotspot and ambient identifiers are
 *     returned verbatim; nothing is renamed, slugified or regenerated.
 *   - Spawn fallback chains are the ones in `Flow.spawnPos` and
 *     `World.enter` (see `src/domain/world/mapSpatial.ts`).
 *   - Hotspots and transitions are half-open rectangles in tile cells.
 *   - Static collision only: living NPC/heroine occupancy is dynamic state and
 *     is never part of authored content.
 * ========================================================================== */

import {
  type GridDirection,
  type GridPoint,
  type GridSize,
  isInsideGrid,
} from '../../domain/world/coordinates';
import {
  findAnchor,
  findRegionAt,
  gridSizeOf,
  resolveRecoverySpawn,
  resolveSpawn,
  type GridRect,
  type SpawnResolution,
} from '../../domain/world/mapSpatial';

/* ------------------------------------------------------------------ errors */

/** Authored map content failed validation; every issue is reported at once. */
export class MapContentError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Invalid map content:\n- ${issues.join('\n- ')}`);
    this.name = 'MapContentError';
    this.issues = Object.freeze([...issues]);
  }
}

/** A catalog query named a map ID that was never authored. */
export class UnknownMapError extends Error {
  readonly mapId: string;
  readonly available: readonly string[];

  constructor(mapId: string, available: readonly string[]) {
    super(`Unknown map "${mapId}"; authored maps: ${available.join(', ') || '(none)'}`);
    this.name = 'UnknownMapError';
    this.mapId = mapId;
    this.available = Object.freeze([...available]);
  }
}

/* ------------------------------------------------------------------- types */

export type HotspotEntryKind = 'rest' | 'sleep' | 'save' | 'activity' | 'shop';

export interface MapHotspotEntry {
  readonly kind: HotspotEntryKind;
  /** Activity/shop identifier when the entry names one. */
  readonly id: string | null;
}

export interface MapHotspot extends GridRect {
  readonly id: string;
  readonly label: string;
  readonly icon: string | null;
  readonly text: string | null;
  readonly model: string | null;
  readonly entries: readonly MapHotspotEntry[];
  readonly effects: readonly string[];
  /** Legacy localization key (`_k`) when the authored hotspot declares one. */
  readonly messageKey: string | null;
}

export interface MapTransition extends GridRect {
  readonly to: string;
  readonly spawn: string;
  readonly cond: readonly string[];
  readonly blocked: string | null;
}

export interface AmbientLine {
  readonly text: string;
  readonly cond: readonly string[];
}

export interface MapAmbient {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly color: string | null;
  readonly dir: GridDirection | null;
  readonly wander: number | null;
  readonly lines: readonly AmbientLine[];
}

/** One authored map; every field is frozen and safe to share. */
export interface MapDocument extends GridSize {
  readonly id: string;
  readonly name: string;
  readonly bgm: string | null;
  readonly indoor: boolean;
  readonly rows: readonly string[];
  readonly spawns: Readonly<Record<string, GridPoint>>;
  readonly anchors: Readonly<Record<string, GridPoint>>;
  readonly transitions: readonly MapTransition[];
  readonly hotspots: readonly MapHotspot[];
  readonly ambient: readonly MapAmbient[];
  /** Static collision grid, `[y][x]`; includes authored tile and decor solids. */
  readonly solid: readonly (readonly boolean[])[];
}

export interface MapTile {
  readonly char: string;
  readonly solid: boolean;
}

/** A spawn plus the map it belongs to and the key that matched. */
export interface CatalogSpawn extends SpawnResolution {
  readonly mapId: string;
}

/** An anchor plus the map it belongs to. */
export interface CatalogAnchor {
  readonly mapId: string;
  readonly key: string;
  readonly point: GridPoint;
}

export interface MapCatalogInput {
  /** Raw parsed `data/maps/*.json` documents. */
  readonly maps: readonly unknown[];
  /** Raw `data/tiles.json`; used for static collision only. */
  readonly tiles?: Readonly<Record<string, unknown>>;
  /** Raw `data/decor.json`; solid footprints block their authored tiles. */
  readonly decor?: Readonly<Record<string, readonly unknown[]>>;
  /** Raw `data/config.json` `startMap`; must exist when provided. */
  readonly startMapId?: string;
}

export interface MapCatalog {
  readonly mapIds: readonly string[];
  readonly maps: readonly MapDocument[];
  readonly startMapId: string | null;
  has(mapId: string): boolean;
  get(mapId: string): MapDocument | undefined;
  /** Throws `UnknownMapError` for an unauthored ID. */
  require(mapId: string): MapDocument;
  start(): MapDocument | null;
  spawn(mapId: string, spawnKey?: string): CatalogSpawn | null;
  recoverySpawn(mapId: string): CatalogSpawn | null;
  anchor(mapId: string, anchorKey: string): CatalogAnchor | null;
  transitionAt(mapId: string, x: number, y: number): MapTransition | null;
  hotspotAt(mapId: string, x: number, y: number): MapHotspot | null;
  tileAt(mapId: string, x: number, y: number): MapTile | null;
  /** Static collision; cells outside the map are solid. */
  isSolidAt(mapId: string, x: number, y: number): boolean;
  isWalkableAt(mapId: string, x: number, y: number): boolean;
}

const HOTSPOT_ENTRY_KINDS: ReadonlySet<string> = new Set([
  'rest',
  'sleep',
  'save',
  'activity',
  'shop',
]);

const DIRECTIONS: ReadonlySet<string> = new Set(['up', 'down', 'left', 'right']);

/* ---------------------------------------------------------------- parsing */

type RawRecord = Record<string, unknown>;

function isRecord(value: unknown): value is RawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

class Issues {
  private readonly messages: string[] = [];

  add(path: string, message: string): null {
    this.messages.push(`${path}: ${message}`);
    return null;
  }

  throwIfAny(): void {
    if (this.messages.length > 0) throw new MapContentError(this.messages);
  }
}

function readString(
  record: RawRecord,
  field: string,
  path: string,
  issues: Issues,
  optional = false,
): string | null {
  const value = record[field];
  if (value === undefined) {
    if (!optional) issues.add(`${path}.${field}`, 'is required');
    return null;
  }
  if (typeof value !== 'string') {
    issues.add(`${path}.${field}`, `expected a string, received ${typeof value}`);
    return null;
  }
  if (!optional && value.length === 0) issues.add(`${path}.${field}`, 'must not be empty');
  return value;
}

function readBoolean(
  record: RawRecord,
  field: string,
  path: string,
  issues: Issues,
  fallback: boolean,
): boolean {
  const value = record[field];
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') {
    issues.add(`${path}.${field}`, `expected a boolean, received ${typeof value}`);
    return fallback;
  }
  return value;
}

function readNumber(
  record: RawRecord,
  field: string,
  path: string,
  issues: Issues,
  options: { readonly integer?: boolean; readonly min?: number; readonly optional?: boolean } = {},
): number | null {
  const value = record[field];
  if (value === undefined) {
    if (!options.optional) issues.add(`${path}.${field}`, 'is required');
    return null;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    issues.add(`${path}.${field}`, 'expected a finite number');
    return null;
  }
  if (options.integer && !Number.isInteger(value)) {
    issues.add(`${path}.${field}`, 'expected an integer');
    return null;
  }
  if (options.min !== undefined && value < options.min) {
    issues.add(`${path}.${field}`, `must be >= ${options.min}`);
    return null;
  }
  return value;
}

function readStringArray(value: unknown, path: string, issues: Issues): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    issues.add(path, 'expected an array of strings');
    return [];
  }
  const items: readonly unknown[] = value;
  const result: string[] = [];
  items.forEach((item, index) => {
    if (typeof item === 'string') result.push(item);
    else issues.add(`${path}[${index}]`, 'expected a string');
  });
  return result;
}

function readPoint(
  value: unknown,
  path: string,
  issues: Issues,
  size: GridSize,
): GridPoint | null {
  if (!Array.isArray(value) || value.length !== 2) {
    return issues.add(path, 'expected an [x, y] pair');
  }
  const rawX: unknown = value[0];
  const rawY: unknown = value[1];
  if (!isInteger(rawX) || !isInteger(rawY)) {
    return issues.add(path, 'expected integer [x, y] cells');
  }
  const point: GridPoint = Object.freeze({ x: rawX, y: rawY });
  if (!isInsideGrid(size, point)) {
    issues.add(path, `${rawX},${rawY} is outside the ${size.width}x${size.height} map`);
  }
  return point;
}

function readPointTable(
  value: unknown,
  path: string,
  issues: Issues,
  size: GridSize,
): Readonly<Record<string, GridPoint>> {
  if (value === undefined) return Object.freeze({});
  if (!isRecord(value)) {
    issues.add(path, 'expected an object of named [x, y] cells');
    return Object.freeze({});
  }
  const entries: [string, GridPoint][] = [];
  for (const key of Object.keys(value)) {
    if (key.length === 0) {
      issues.add(path, 'has an empty key');
      continue;
    }
    const point = readPoint(value[key], `${path}.${key}`, issues, size);
    if (point) entries.push([key, point]);
  }
  return Object.freeze(Object.fromEntries(entries));
}

function readRect(
  record: RawRecord,
  path: string,
  issues: Issues,
  size: GridSize,
): GridRect | null {
  const x = readNumber(record, 'x', path, issues, { integer: true, min: 0 });
  const y = readNumber(record, 'y', path, issues, { integer: true, min: 0 });
  const w = readNumber(record, 'w', path, issues, { integer: true, min: 1 });
  const h = readNumber(record, 'h', path, issues, { integer: true, min: 1 });
  if (x === null || y === null || w === null || h === null) return null;
  if (x + w > size.width) issues.add(path, `x + w = ${x + w} exceeds width ${size.width}`);
  if (y + h > size.height) issues.add(path, `y + h = ${y + h} exceeds height ${size.height}`);
  return Object.freeze({ x, y, w, h });
}

function readTransitions(
  value: unknown,
  path: string,
  issues: Issues,
  size: GridSize,
): readonly MapTransition[] {
  if (value === undefined) return Object.freeze([]);
  if (!Array.isArray(value)) {
    issues.add(path, 'expected an array of transitions');
    return Object.freeze([]);
  }
  const transitions: MapTransition[] = [];
  const items: readonly unknown[] = value;
  items.forEach((item, index) => {
    const itemPath = `${path}[${index}]`;
    if (!isRecord(item)) {
      issues.add(itemPath, 'expected an object');
      return;
    }
    const rect = readRect(item, itemPath, issues, size);
    const to = readString(item, 'to', itemPath, issues);
    const spawn = readString(item, 'spawn', itemPath, issues);
    const cond = readStringArray(item.cond, `${itemPath}.cond`, issues);
    const blocked = readString(item, 'blocked', itemPath, issues, true);
    if (!rect || to === null || spawn === null) return;
    transitions.push(
      Object.freeze({
        ...rect,
        to,
        spawn,
        cond: Object.freeze(cond),
        blocked,
      }),
    );
  });
  return Object.freeze(transitions);
}

function readHotspotEntries(
  value: unknown,
  path: string,
  issues: Issues,
): readonly MapHotspotEntry[] {
  if (value === undefined) return Object.freeze([]);
  if (!Array.isArray(value)) {
    issues.add(path, 'expected an array of entries');
    return Object.freeze([]);
  }
  const entries: MapHotspotEntry[] = [];
  const items: readonly unknown[] = value;
  items.forEach((item, index) => {
    const itemPath = `${path}[${index}]`;
    if (!isRecord(item)) {
      issues.add(itemPath, 'expected an object');
      return;
    }
    const kind = readString(item, 'kind', itemPath, issues);
    if (kind === null) return;
    if (!HOTSPOT_ENTRY_KINDS.has(kind)) {
      issues.add(`${itemPath}.kind`, `unknown hotspot entry kind "${kind}"`);
      return;
    }
    const id = readString(item, 'id', itemPath, issues, true);
    entries.push(Object.freeze({ kind: kind as HotspotEntryKind, id }));
  });
  return Object.freeze(entries);
}

function readHotspots(
  value: unknown,
  path: string,
  issues: Issues,
  size: GridSize,
): readonly MapHotspot[] {
  if (value === undefined) return Object.freeze([]);
  if (!Array.isArray(value)) {
    issues.add(path, 'expected an array of hotspots');
    return Object.freeze([]);
  }
  const hotspots: MapHotspot[] = [];
  const seen = new Set<string>();
  const items: readonly unknown[] = value;
  items.forEach((item, index) => {
    const itemPath = `${path}[${index}]`;
    if (!isRecord(item)) {
      issues.add(itemPath, 'expected an object');
      return;
    }
    const rect = readRect(item, itemPath, issues, size);
    const id = readString(item, 'id', itemPath, issues);
    const label = readString(item, 'label', itemPath, issues);
    const icon = readString(item, 'icon', itemPath, issues, true);
    const text = readString(item, 'text', itemPath, issues, true);
    const model = readString(item, 'model', itemPath, issues, true);
    const messageKey = readString(item, '_k', itemPath, issues, true);
    const entries = readHotspotEntries(item.entries, `${itemPath}.entries`, issues);
    const effects = readStringArray(item.effects, `${itemPath}.effects`, issues);
    if (id !== null) {
      if (seen.has(id)) issues.add(`${itemPath}.id`, `duplicate hotspot id "${id}"`);
      seen.add(id);
    }
    if (!rect || id === null || label === null) return;
    hotspots.push(
      Object.freeze({
        ...rect,
        id,
        label,
        icon,
        text,
        model,
        entries,
        effects: Object.freeze(effects),
        messageKey,
      }),
    );
  });
  return Object.freeze(hotspots);
}

function readAmbientLines(
  value: unknown,
  path: string,
  issues: Issues,
): readonly AmbientLine[] {
  if (value === undefined) return Object.freeze([]);
  if (!Array.isArray(value)) {
    issues.add(path, 'expected an array of lines');
    return Object.freeze([]);
  }
  const lines: AmbientLine[] = [];
  const items: readonly unknown[] = value;
  items.forEach((item, index) => {
    const itemPath = `${path}[${index}]`;
    if (typeof item === 'string') {
      lines.push(Object.freeze({ text: item, cond: Object.freeze([]) }));
      return;
    }
    if (!isRecord(item)) {
      issues.add(itemPath, 'expected a string or a { text, cond } object');
      return;
    }
    const text = readString(item, 'text', itemPath, issues);
    if (text === null) return;
    const cond = readStringArray(item.cond, `${itemPath}.cond`, issues);
    lines.push(Object.freeze({ text, cond: Object.freeze(cond) }));
  });
  return Object.freeze(lines);
}

function readAmbient(
  value: unknown,
  path: string,
  issues: Issues,
  size: GridSize,
): readonly MapAmbient[] {
  if (value === undefined) return Object.freeze([]);
  if (!Array.isArray(value)) {
    issues.add(path, 'expected an array of ambient NPCs');
    return Object.freeze([]);
  }
  const ambient: MapAmbient[] = [];
  const items: readonly unknown[] = value;
  items.forEach((item, index) => {
    const itemPath = `${path}[${index}]`;
    if (!isRecord(item)) {
      issues.add(itemPath, 'expected an object');
      return;
    }
    const id = readString(item, 'id', itemPath, issues);
    const name = readString(item, 'name', itemPath, issues);
    const x = readNumber(item, 'x', itemPath, issues, { integer: true, min: 0 });
    const y = readNumber(item, 'y', itemPath, issues, { integer: true, min: 0 });
    const color = readString(item, 'color', itemPath, issues, true);
    const rawDir = readString(item, 'dir', itemPath, issues, true);
    const wander = readNumber(item, 'wander', itemPath, issues, {
      integer: true,
      min: 0,
      optional: true,
    });
    const lines = readAmbientLines(item.lines, `${itemPath}.lines`, issues);
    let dir: GridDirection | null = null;
    if (rawDir !== null) {
      if (DIRECTIONS.has(rawDir)) dir = rawDir as GridDirection;
      else issues.add(`${itemPath}.dir`, `unknown direction "${rawDir}"`);
    }
    if (x !== null && y !== null) {
      const point: GridPoint = { x, y };
      if (!isInsideGrid(size, point)) {
        issues.add(itemPath, `${x},${y} is outside the ${size.width}x${size.height} map`);
      }
    }
    if (id === null || name === null || x === null || y === null) return;
    ambient.push(Object.freeze({ id, name, x, y, color, dir, wander, lines }));
  });
  return Object.freeze(ambient);
}

/* --------------------------------------------------------------- collision */

function buildSolidGrid(
  rows: readonly string[],
  size: GridSize,
  tiles: Readonly<Record<string, unknown>>,
  decorForMap: readonly unknown[],
): readonly (readonly boolean[])[] {
  const solidRows: boolean[][] = rows.map((row) =>
    Array.from(row, (char) => {
      const tile = tiles[char];
      // Legacy `DataStore`: an unauthored tile character is solid.
      return isRecord(tile) ? Boolean(tile.solid) : true;
    }),
  );
  // Legacy `DataStore`: every solid decor footprint blocks its rounded tiles.
  for (const decor of decorForMap) {
    if (!isRecord(decor)) continue;
    if (!decor.solid) continue;
    const x = decor.x;
    const y = decor.y;
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
      continue;
    }
    const width = typeof decor.w === 'number' ? decor.w : 1;
    const height = typeof decor.h === 'number' ? decor.h : 1;
    const x0 = Math.round(x - width / 2);
    const y0 = Math.round(y - height / 2);
    for (let yy = y0; yy < y0 + height; yy += 1) {
      for (let xx = x0; xx < x0 + width; xx += 1) {
        if (xx < 0 || yy < 0 || xx >= size.width || yy >= size.height) continue;
        const solidRow = solidRows[yy];
        if (solidRow === undefined) continue;
        solidRow[xx] = true;
      }
    }
  }
  return Object.freeze(solidRows.map((row) => Object.freeze(row)));
}

/* ------------------------------------------------------------ map document */

function readRows(value: unknown, path: string, issues: Issues): readonly string[] {
  if (!Array.isArray(value) || value.length === 0) {
    issues.add(path, 'expected a non-empty array of tile rows');
    return Object.freeze([]);
  }
  const rows: string[] = [];
  let width = -1;
  const items: readonly unknown[] = value;
  items.forEach((row, index) => {
    if (typeof row !== 'string') {
      issues.add(`${path}[${index}]`, 'expected a tile row string');
      return;
    }
    if (width === -1) width = row.length;
    else if (row.length !== width) {
      issues.add(`${path}[${index}]`, `row length ${row.length} differs from ${width}`);
    }
    rows.push(row);
  });
  if (rows.length === 0) return Object.freeze([]);
  return Object.freeze(rows);
}

function parseMapDocument(
  raw: unknown,
  path: string,
  issues: Issues,
  tiles: Readonly<Record<string, unknown>>,
  decor: Readonly<Record<string, readonly unknown[]>>,
): MapDocument | null {
  if (!isRecord(raw)) return issues.add(path, 'expected a map object');
  const id = readString(raw, 'id', path, issues);
  if (id === null) return null;
  const name = readString(raw, 'name', path, issues);
  const bgm = readString(raw, 'bgm', path, issues, true);
  const indoor = readBoolean(raw, 'indoor', path, issues, false);
  const rows = readRows(raw.rows, `${path}.rows`, issues);
  if (rows.length === 0) return null;
  const size = gridSizeOf(rows);
  const spawns = readPointTable(raw.spawns, `${path}.spawns`, issues, size);
  const anchors = readPointTable(raw.anchors, `${path}.anchors`, issues, size);
  const transitions = readTransitions(raw.transitions, `${path}.transitions`, issues, size);
  const hotspots = readHotspots(raw.hotspots, `${path}.hotspots`, issues, size);
  const ambient = readAmbient(raw.ambient, `${path}.ambient`, issues, size);
  const solid = buildSolidGrid(rows, size, tiles, Object.hasOwn(decor, id) ? decor[id] ?? [] : []);
  if (name === null) return null;
  return Object.freeze({
    id,
    name,
    bgm,
    indoor,
    rows,
    ...size,
    spawns,
    anchors,
    transitions,
    hotspots,
    ambient,
    solid,
  });
}

function validateCrossMap(
  documents: readonly MapDocument[],
  issues: Issues,
): void {
  const byId = new Map(documents.map((document) => [document.id, document]));
  for (const document of documents) {
    for (const transition of document.transitions) {
      const target = byId.get(transition.to);
      if (!target) {
        issues.add(
          `map "${document.id}" transition to "${transition.to}"`,
          'target map does not exist',
        );
        continue;
      }
      if (!Object.hasOwn(target.spawns, transition.spawn)) {
        issues.add(
          `map "${document.id}" transition to "${transition.to}"`,
          `target has no spawn "${transition.spawn}"`,
        );
      }
    }
  }
}

/* -------------------------------------------------------------- pure helpers */

/** Authored tile character, or `null` outside the map. */
export function tileCharAt(map: MapDocument, x: number, y: number): string | null {
  if (!isInsideGrid(map, { x, y })) return null;
  const row = map.rows[y];
  if (row === undefined) return null;
  return row[x] ?? null;
}

/** Static solidity; cells outside the map are solid, matching legacy collision. */
export function isSolidCell(map: MapDocument, x: number, y: number): boolean {
  if (!isInsideGrid(map, { x, y })) return true;
  const row = map.solid[y];
  return row === undefined ? true : row[x] === true;
}

/** Static walkability (authored collision only; dynamic occupancy is separate). */
export function isWalkableCell(map: MapDocument, x: number, y: number): boolean {
  return !isSolidCell(map, x, y);
}

/* ------------------------------------------------------------------ catalog */

/**
 * Build an immutable catalog from parsed map JSON.
 * Validation is total: every problem is collected and thrown as one
 * `MapContentError` so authored content never loads half-indexed.
 */
export function createMapCatalog(input: MapCatalogInput): MapCatalog {
  const issues = new Issues();
  const tiles: Readonly<Record<string, unknown>> = isRecord(input.tiles) ? input.tiles : {};
  if (input.tiles !== undefined && !isRecord(input.tiles)) {
    issues.add('tiles', 'expected an object of tile definitions');
  }
  let decor: Readonly<Record<string, readonly unknown[]>> = {};
  if (input.decor !== undefined) {
    if (!isRecord(input.decor)) {
      issues.add('decor', 'expected an object keyed by map id');
    } else {
      const entries: [string, readonly unknown[]][] = [];
      for (const mapId of Object.keys(input.decor)) {
        const value = input.decor[mapId];
        if (!Array.isArray(value)) {
          issues.add(`decor.${mapId}`, 'expected an array of decor entries');
          continue;
        }
        entries.push([mapId, Object.freeze([...value])]);
      }
      decor = Object.freeze(Object.fromEntries(entries));
    }
  }

  const documents: MapDocument[] = [];
  const byId = new Map<string, MapDocument>();
  const rawMaps: readonly unknown[] = Array.isArray(input.maps) ? input.maps : [];
  if (!Array.isArray(input.maps)) issues.add('maps', 'expected an array of map documents');
  rawMaps.forEach((raw, index) => {
    const document = parseMapDocument(raw, `maps[${index}]`, issues, tiles, decor);
    if (!document) return;
    if (byId.has(document.id)) {
      issues.add(`maps[${index}].id`, `duplicate map id "${document.id}"`);
      return;
    }
    byId.set(document.id, document);
    documents.push(document);
  });
  validateCrossMap(documents, issues);
  if (input.startMapId !== undefined && !byId.has(input.startMapId)) {
    issues.add('startMapId', `"${input.startMapId}" is not an authored map`);
  }
  issues.throwIfAny();

  const mapIds = Object.freeze(documents.map((document) => document.id));
  const maps = Object.freeze([...documents]);
  const startMapId = input.startMapId ?? null;
  const startDocument = startMapId === null ? null : byId.get(startMapId) ?? null;

  const requireMap = (mapId: string): MapDocument => {
    const document = byId.get(mapId);
    if (!document) throw new UnknownMapError(mapId, mapIds);
    return document;
  };

  const catalog: MapCatalog = {
    mapIds,
    maps,
    startMapId,
    has: (mapId) => byId.has(mapId),
    get: (mapId) => byId.get(mapId),
    require: requireMap,
    start: () => startDocument,
    spawn: (mapId, spawnKey) => {
      const document = requireMap(mapId);
      const resolution = resolveSpawn(document.spawns, spawnKey);
      return resolution === null ? null : Object.freeze({ mapId, ...resolution });
    },
    recoverySpawn: (mapId) => {
      const document = requireMap(mapId);
      const resolution = resolveRecoverySpawn(document.spawns);
      return resolution === null ? null : Object.freeze({ mapId, ...resolution });
    },
    anchor: (mapId, anchorKey) => {
      const document = requireMap(mapId);
      const point = findAnchor(document.anchors, anchorKey);
      return point === null ? null : Object.freeze({ mapId, key: anchorKey, point });
    },
    transitionAt: (mapId, x, y) =>
      findRegionAt(requireMap(mapId).transitions, x, y),
    hotspotAt: (mapId, x, y) => findRegionAt(requireMap(mapId).hotspots, x, y),
    tileAt: (mapId, x, y) => {
      const document = requireMap(mapId);
      const char = tileCharAt(document, x, y);
      if (char === null) return null;
      return Object.freeze({ char, solid: isSolidCell(document, x, y) });
    },
    isSolidAt: (mapId, x, y) => isSolidCell(requireMap(mapId), x, y),
    isWalkableAt: (mapId, x, y) => isWalkableCell(requireMap(mapId), x, y),
  };
  return Object.freeze(catalog);
}
