/* ============================================================================
 * mapSpatial.ts — pure grid queries over authored map data.
 *
 * Legacy behaviour these functions reproduce (no reinterpretation):
 *   - `js/core/Flow.js#spawnPos`: `spawns[key] || spawns.default || spawns.start
 *     || spawns.from_square || spawns.from_library || first spawn value`.
 *   - `js/game/World.js#enter`: a requested position that is not free recovers
 *     with `spawns.default || spawns.start || first spawn key`.
 *   - Hotspots and transitions are rectangles tested with
 *     `x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h`.
 *
 * Nothing here mutates authored data, knows about the renderer, or resolves
 * string IDs: identifiers are returned exactly as authored.
 * ========================================================================== */

import { type GridPoint, type GridSize } from './coordinates';

/** Axis-aligned rectangle in tile cells; `w`/`h` are extents, not inclusive bounds. */
export interface GridRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A resolved spawn: the key that actually matched and its grid point. */
export interface SpawnResolution {
  readonly key: string;
  readonly point: GridPoint;
}

/**
 * Named-spawn fallback order for transitions, teleports and events.
 * Mirrors `Flow.spawnPos` exactly, including the legacy-only
 * `from_square` and `from_library` fallbacks.
 */
export const SPAWN_FALLBACK_KEYS: readonly string[] = Object.freeze([
  'default',
  'start',
  'from_square',
  'from_library',
]);

/**
 * Recovery order for an unusable requested position.
 * Mirrors `World.enter`, which never falls back to `from_square`.
 */
export const SPAWN_RECOVERY_KEYS: readonly string[] = Object.freeze(['default', 'start']);

function lookup(
  table: Readonly<Record<string, GridPoint>>,
  key: string,
): GridPoint | null {
  if (!Object.hasOwn(table, key)) return null;
  const point = table[key];
  return point === undefined ? null : point;
}

function firstEntry(
  table: Readonly<Record<string, GridPoint>>,
): { readonly key: string; readonly point: GridPoint } | null {
  for (const key of Object.keys(table)) {
    const point = table[key];
    if (point !== undefined) return { key, point };
  }
  return null;
}

/**
 * Resolve a named spawn with the legacy `Flow.spawnPos` chain.
 * A missing map spawn table or an empty table resolves to `null`; the legacy
 * `{ x: 1, y: 1 }` literal is a caller-level default, not content.
 */
export function resolveSpawn(
  spawns: Readonly<Record<string, GridPoint>>,
  requestedKey?: string,
): SpawnResolution | null {
  if (requestedKey !== undefined) {
    const requested = lookup(spawns, requestedKey);
    if (requested) return { key: requestedKey, point: requested };
  }
  for (const key of SPAWN_FALLBACK_KEYS) {
    const point = lookup(spawns, key);
    if (point) return { key, point };
  }
  return firstEntry(spawns);
}

/** Resolve the position used when a requested tile is not free (`World.enter`). */
export function resolveRecoverySpawn(
  spawns: Readonly<Record<string, GridPoint>>,
): SpawnResolution | null {
  for (const key of SPAWN_RECOVERY_KEYS) {
    const point = lookup(spawns, key);
    if (point) return { key, point };
  }
  return firstEntry(spawns);
}

/** Half-open rectangle containment: the cell `(x + w, y)` is outside. */
export function rectContains(rect: GridRect, x: number, y: number): boolean {
  return x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h;
}

/** First region containing the cell, preserving authored order (legacy `find`). */
export function findRegionAt<T extends GridRect>(
  regions: readonly T[],
  x: number,
  y: number,
): T | null {
  for (const region of regions) {
    if (rectContains(region, x, y)) return region;
  }
  return null;
}

/** Named anchor lookup; unknown keys resolve to `null` without guessing a neighbour. */
export function findAnchor(
  anchors: Readonly<Record<string, GridPoint>>,
  anchorKey: string,
): GridPoint | null {
  return lookup(anchors, anchorKey);
}

/** Grid dimensions derived from authored rows. */
export function gridSizeOf(rows: readonly string[]): GridSize {
  const firstRow = rows[0];
  return { width: firstRow === undefined ? 0 : firstRow.length, height: rows.length };
}
