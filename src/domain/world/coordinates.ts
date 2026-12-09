/* ============================================================================
 * coordinates.ts — the one contract between the gameplay grid and 3D world space.
 *
 * Derived from the legacy renderers, not invented:
 *   - `js/game/World.js`: `TILE = 32`, movement steps `up [0,-1]`, `down [0,1]`,
 *     `left [-1,0]`, `right [1,0]`; a tile is drawn at `x * TILE + 16`.
 *   - `js/game/FirstPerson.js`: on enter/teleport `x = gridX + 0.5`,
 *     `z = gridY + 0.5`; tile collision probes `Math.floor(x)`; `YAW` is
 *     `up 0, right PI/2, down PI, left -PI/2`; forward is `(sin yaw, -cos yaw)`.
 *   - `js/game/Render3D.js`: ground spans the map from the origin corner with
 *     objects at `x + 0.5, z + 0.5`; the camera sits at `(fp.x, y, fp.z)` with
 *     `rotation.set(pitch, -yaw, 0)`.
 *
 * Consequences encoded here:
 *   - Grid cell (x, y) covers the half-open square [x, x+1) x [y, y+1).
 *   - The grid corner (0, 0) is world (0, 0); +X is grid right (east),
 *     +Z is grid down (south), +Y is up.
 *   - The canonical grid -> world mapping is the tile CENTER, matching the
 *     first-person spawn point and every 3D object placement.
 *   - One legacy world unit is one tile. `metersPerTile` only rescales for
 *     Phase B; it never reinterprets saved grid coordinates.
 *   - Facing 0 rad points "up" (north, -Z); yaw increases clockwise seen from
 *     above, exactly like the legacy `YAW` table.
 *
 * The gameplay grid stays authoritative: a renderer or collider never defines
 * walkability by mesh presence, and saves keep grid integers unchanged.
 * ========================================================================== */

/** Legacy 2D canvas tile size in pixels (`js/game/World.js`, `data/config.json`). */
export const LEGACY_TILE_PX = 32;

export type GridDirection = 'up' | 'down' | 'left' | 'right';

/** Integer cell address in a map's tile grid. */
export interface GridPoint {
  readonly x: number;
  readonly y: number;
}

/** Continuous 3D position in world units; Y is up, floor is Y = 0. */
export interface WorldPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Tile grid extent of one map. Cells are `[0, width) x [0, height)`. */
export interface GridSize {
  readonly width: number;
  readonly height: number;
}

/**
 * Linear mapping from the grid plane to world space.
 * `metersPerTile` is a presentation/Phase B scale, never a save format.
 */
export interface WorldScale {
  readonly metersPerTile: number;
  readonly originX: number;
  readonly originZ: number;
}

/** Legacy scale: one world unit per tile, origin at the map corner. */
export const DEFAULT_WORLD_SCALE: WorldScale = Object.freeze({
  metersPerTile: 1,
  originX: 0,
  originZ: 0,
});

/** Grid neighbour offsets, identical to legacy `DV`. */
export const GRID_STEP: Readonly<Record<GridDirection, GridPoint>> = Object.freeze({
  up: Object.freeze({ x: 0, y: -1 }),
  down: Object.freeze({ x: 0, y: 1 }),
  left: Object.freeze({ x: -1, y: 0 }),
  right: Object.freeze({ x: 1, y: 0 }),
});

/** Facing yaw in radians around +Y, identical to legacy `YAW`. */
export const DIRECTION_YAW: Readonly<Record<GridDirection, number>> = Object.freeze({
  up: 0,
  right: Math.PI / 2,
  down: Math.PI,
  left: -Math.PI / 2,
});

/** Unit forward vector per facing, in world (X, Z) and independent of scale. */
export const DIRECTION_FORWARD: Readonly<
  Record<GridDirection, { readonly x: number; readonly z: number }>
> = Object.freeze({
  up: Object.freeze({ x: 0, z: -1 }),
  right: Object.freeze({ x: 1, z: 0 }),
  down: Object.freeze({ x: 0, z: 1 }),
  left: Object.freeze({ x: -1, z: 0 }),
});

/** Compass bearing clockwise from north (-Z): up 0, right 90, down 180, left 270. */
export const DIRECTION_COMPASS_DEGREES: Readonly<Record<GridDirection, number>> = Object.freeze({
  up: 0,
  right: 90,
  down: 180,
  left: 270,
});

function assertFinite(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number, received ${String(value)}`);
  }
}

function assertScale(scale: WorldScale): void {
  assertFinite(scale.metersPerTile, 'metersPerTile');
  if (scale.metersPerTile <= 0) {
    throw new RangeError(`metersPerTile must be > 0, received ${scale.metersPerTile}`);
  }
  assertFinite(scale.originX, 'originX');
  assertFinite(scale.originZ, 'originZ');
}

/** World position of a tile's center — the spawn/anchor convention. */
export function gridToWorld(
  point: GridPoint,
  scale: WorldScale = DEFAULT_WORLD_SCALE,
): WorldPoint {
  assertScale(scale);
  assertFinite(point.x, 'grid x');
  assertFinite(point.y, 'grid y');
  return {
    x: (point.x + 0.5) * scale.metersPerTile + scale.originX,
    y: 0,
    z: (point.y + 0.5) * scale.metersPerTile + scale.originZ,
  };
}

/** World position of a tile's minimum corner; use for extents and bounds, not spawns. */
export function gridCornerToWorld(
  point: GridPoint,
  scale: WorldScale = DEFAULT_WORLD_SCALE,
): WorldPoint {
  assertScale(scale);
  assertFinite(point.x, 'grid x');
  assertFinite(point.y, 'grid y');
  return {
    x: point.x * scale.metersPerTile + scale.originX,
    y: 0,
    z: point.y * scale.metersPerTile + scale.originZ,
  };
}

/**
 * Cell containing a continuous world position. Uses `Math.floor`, like legacy
 * first-person collision, so exact tile boundaries belong to the higher cell
 * and negative coordinates floor to -1 and below (out of the map).
 */
export function worldToGrid(
  point: Pick<WorldPoint, 'x' | 'z'>,
  scale: WorldScale = DEFAULT_WORLD_SCALE,
): GridPoint {
  assertScale(scale);
  assertFinite(point.x, 'world x');
  assertFinite(point.z, 'world z');
  return {
    x: Math.floor((point.x - scale.originX) / scale.metersPerTile),
    y: Math.floor((point.z - scale.originZ) / scale.metersPerTile),
  };
}

/** Legacy 2D canvas center of a tile: `(x + 0.5) * tileSize`. */
export function gridToCanvasPx(
  point: GridPoint,
  tileSize: number = LEGACY_TILE_PX,
): { readonly x: number; readonly y: number } {
  assertFinite(tileSize, 'tileSize');
  if (tileSize <= 0) throw new RangeError(`tileSize must be > 0, received ${tileSize}`);
  assertFinite(point.x, 'grid x');
  assertFinite(point.y, 'grid y');
  return { x: (point.x + 0.5) * tileSize, y: (point.y + 0.5) * tileSize };
}

/** Cell under a legacy 2D canvas pixel position. */
export function canvasPxToGrid(
  point: { readonly x: number; readonly y: number },
  tileSize: number = LEGACY_TILE_PX,
): GridPoint {
  assertFinite(tileSize, 'tileSize');
  if (tileSize <= 0) throw new RangeError(`tileSize must be > 0, received ${tileSize}`);
  assertFinite(point.x, 'canvas x');
  assertFinite(point.y, 'canvas y');
  return { x: Math.floor(point.x / tileSize), y: Math.floor(point.y / tileSize) };
}

/**
 * True when the value is an integer cell inside `[0, width) x [0, height)`.
 * Fractional positions are not cells; map them first with `worldToGrid`.
 */
export function isInsideGrid(size: GridSize, point: GridPoint): boolean {
  return (
    Number.isInteger(point.x) &&
    Number.isInteger(point.y) &&
    point.x >= 0 &&
    point.y >= 0 &&
    point.x < size.width &&
    point.y < size.height
  );
}

/** Whether a continuous world position lands inside the map's tile grid. */
export function isWorldInsideGrid(
  size: GridSize,
  point: Pick<WorldPoint, 'x' | 'z'>,
  scale: WorldScale = DEFAULT_WORLD_SCALE,
): boolean {
  return isInsideGrid(size, worldToGrid(point, scale));
}

/** Normalize radians to `[-PI, PI)`, the range legacy first-person keeps. */
export function normalizeYaw(radians: number): number {
  assertFinite(radians, 'yaw');
  const turn = Math.PI * 2;
  return (((radians + Math.PI) % turn) + turn) % turn - Math.PI;
}

/**
 * Facing for a yaw, using the legacy first-person thresholds verbatim:
 * `< PI/4` or `>= 7PI/4` is up, then right, down, left.
 */
export function yawToDirection(radians: number): GridDirection {
  assertFinite(radians, 'yaw');
  const turn = Math.PI * 2;
  // Wrap into [0, 2PI) without losing exact answer boundaries: a bare `%`
  // perturbs values such as PI * 0.75 by one ulp and flips the quadrant.
  const yaw = radians >= 0 && radians < turn ? radians : radians - Math.floor(radians / turn) * turn;
  if (yaw < Math.PI / 4 || yaw >= Math.PI * 1.75) return 'up';
  if (yaw < Math.PI * 0.75) return 'right';
  if (yaw < Math.PI * 1.25) return 'down';
  return 'left';
}

/** Yaw in radians for a grid facing; up is 0 and increases clockwise from above. */
export function directionToYaw(direction: GridDirection): number {
  return DIRECTION_YAW[direction];
}

/** Compass bearing in degrees for a grid facing. */
export function directionToCompassDegrees(direction: GridDirection): number {
  return DIRECTION_COMPASS_DEGREES[direction];
}

/** Unit forward vector in world (X, Z) for a facing. */
export function directionToForward(
  direction: GridDirection,
): { readonly x: number; readonly z: number } {
  return DIRECTION_FORWARD[direction];
}
