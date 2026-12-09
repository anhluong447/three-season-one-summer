/**
 * Pure world simulation: tile movement, collision, focus and transitions.
 *
 * Ports the gameplay half of `js/game/World.js` and the movement half of
 * `js/game/FirstPerson.js` without canvas, audio, entities' cosmetics or
 * timers. The grid stays authoritative: continuous first-person simulation
 * only reports the tile it lands on.
 *
 * Legacy behaviour preserved verbatim:
 *   - one step per press, 6.2 tiles/second, and an unusable target tile first
 *     persists the new facing;
 *   - a closed transition blocks the step and repeats its warning at most once
 *     every 1.2 seconds of world time;
 *   - a crossed transition stops the frame before focus is recomputed;
 *   - focus order: facing entity, facing hotspot, then heroines on the other
 *     three sides, then hotspots on those sides, then the current tile;
 *   - entering an unusable cell recovers to `default`, `start` or the first
 *     authored spawn, warning on unknown maps.
 */

import type { MapHotspot, MapRecord, MapTransition } from '../content/types';
import type { GridDirection } from './coordinates';
import { DIRECTION_YAW, GRID_STEP, yawToDirection } from './coordinates';
import { rectContains, resolveRecoverySpawn } from './mapSpatial';

export const GRID_SPEED_TILES_PER_SECOND = 6.2;
export const FP_WALK_SPEED = 4.4;
export const FP_RUN_SPEED = 6.8;
export const FP_RADIUS = 0.3;
export const FP_ENTITY_RADIUS = 0.62;
export const BLOCKED_WARNING_COOLDOWN = 1.2;

export interface WorldEntity {
  id: string;
  x: number;
  y: number;
}

export type WorldFocus =
  | { readonly kind: 'heroine'; readonly id: string; readonly x: number; readonly y: number }
  | { readonly kind: 'villager'; readonly id: string; readonly x: number; readonly y: number }
  | { readonly kind: 'hotspot'; readonly hotspot: MapHotspot };

export type WorldSignal =
  | { readonly type: 'arrived'; readonly x: number; readonly y: number }
  | { readonly type: 'transition'; readonly transition: MapTransition }
  | { readonly type: 'blocked'; readonly text: string; readonly transition: MapTransition }
  | { readonly type: 'entered'; readonly mapId: string };

export interface GridWorldOptions {
  readonly readMap: (mapId: string) => MapRecord | undefined;
  /** `Conditions.check` for transition gates and item conditions. */
  readonly checkCondition?: (condition: unknown) => boolean;
  /** `Flow.hotspotVisible`: condition plus slot gate. */
  readonly isHotspotVisible?: (hotspot: MapHotspot) => boolean;
  /** Localized blocked message for a gated transition. */
  readonly blockedText?: (transition: MapTransition) => string;
  readonly warn?: (message: string) => void;
}

export interface WorldPlayerState {
  x: number;
  y: number;
  fx: number;
  fy: number;
  dir: GridDirection;
  moving: boolean;
  t: number;
}

function numberField(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function regionOf(record: unknown): { x: number; y: number; w: number; h: number } {
  const value = record as Record<string, unknown>;
  return {
    x: numberField(value['x']),
    y: numberField(value['y']),
    w: numberField(value['w']),
    h: numberField(value['h']),
  };
}

function isDirection(value: unknown): value is GridDirection {
  return value === 'up' || value === 'down' || value === 'left' || value === 'right';
}

export class GridWorld {
  readonly options: GridWorldOptions;
  mapId: string | null = null;
  map: MapRecord | null = null;
  heroines: WorldEntity[] = [];
  ambient: WorldEntity[] = [];
  time = 0;
  frozen = false;
  focus: WorldFocus | null = null;
  fp = { x: 1.5, z: 1.5, yaw: 0, pitch: 0 };

  private playerState: WorldPlayerState = {
    x: 1,
    y: 1,
    fx: 1,
    fy: 1,
    dir: 'down',
    moving: false,
    t: 0,
  };
  private bumpAt = Number.NEGATIVE_INFINITY;
  private lastFpMap: string | null = null;
  /** What `GameState.location` holds: only written where legacy calls `_sync`. */
  private persisted = { map: 'home', x: 1, y: 1, dir: 'down' as GridDirection };

  constructor(options: GridWorldOptions) {
    this.options = options;
  }

  get player(): WorldPlayerState {
    return { ...this.playerState };
  }

  get persistedLocation(): { map: string; x: number; y: number; dir: string } {
    return { ...this.persisted };
  }

  /** `World._sync`: copy live player state into the persisted location. */
  private syncLocation(): void {
    const p = this.playerState;
    this.persisted = { map: this.mapId ?? 'home', x: p.x, y: p.y, dir: p.dir };
  }

  setOccupants(heroines: readonly WorldEntity[], ambient: readonly WorldEntity[]): void {
    this.heroines = heroines.map((entity) => ({ ...entity }));
    this.ambient = ambient.map((entity) => ({ ...entity }));
  }

  private check(condition: unknown): boolean {
    return this.options.checkCondition === undefined ? true : this.options.checkCondition(condition);
  }

  private warn(message: string): void {
    this.options.warn?.(message);
  }

  private isVisible(hotspot: MapHotspot): boolean {
    return this.options.isHotspotVisible === undefined || this.options.isHotspotVisible(hotspot);
  }

  private blockedText(transition: MapTransition): string {
    if (this.options.blockedText !== undefined) return this.options.blockedText(transition);
    return transition.blocked ?? '';
  }

  /** `World.enter`: never leaves the player inside a wall. */
  enter(mapId: string, x: number, y: number, dir: GridDirection): boolean {
    const map = this.options.readMap(mapId);
    if (!map) {
      this.warn('World.enter: unknown map ' + mapId);
      return false;
    }
    this.map = map;
    this.mapId = mapId;
    // A tile coordinate is an integer cell. A fractional position (for example
    // a hand-edited save) must recover through the spawn path instead of
    // indexing past `solid` and landing inside a wall.
    const free = (xx: number, yy: number): boolean =>
      Number.isInteger(xx) &&
      Number.isInteger(yy) &&
      xx >= 0 &&
      yy >= 0 &&
      xx < (map.w ?? 0) &&
      yy < (map.h ?? 0) &&
      map.solid?.[yy]?.[xx] !== true;
    if (!free(x, y)) {
      const spawns: Record<string, { x: number; y: number }> = {};
      for (const [key, point] of Object.entries(map.spawns ?? {})) {
        if (Array.isArray(point) && point.length === 2) spawns[key] = { x: point[0], y: point[1] };
      }
      const recovery = resolveRecoverySpawn(spawns);
      if (recovery === null) {
        this.warn('World.enter: map ' + mapId + ' has no usable spawn');
        return false;
      }
      x = recovery.point.x;
      y = recovery.point.y;
    }
    this.playerState = { x, y, fx: x, fy: y, dir: isDirection(dir) ? dir : 'down', moving: false, t: 0 };
    this.syncLocation();
    this.resetFp();
    // A previous map's focus must never survive entry into a new map.
    this.focus = null;
    return true;
  }

  teleport(x: number, y: number, dir?: GridDirection): void {
    const current = this.playerState;
    this.playerState = {
      ...current,
      x,
      y,
      fx: x,
      fy: y,
      moving: false,
      t: 0,
      ...(dir === undefined ? {} : { dir }),
    };
    this.syncLocation();
    this.resetFp();
    this.focus = null;
  }

  /** Recompute focus after occupants for a newly entered map are synced. */
  refreshFocus(): void {
    this.focus = this.frozen || this.playerState.moving ? null : this.findFocus();
  }

  freeze(frozen: boolean): void {
    this.frozen = frozen;
    if (frozen) this.focus = null;
  }

  entityAt(x: number, y: number):
    | { readonly kind: 'heroine'; readonly id: string }
    | { readonly kind: 'villager'; readonly id: string }
    | null {
    for (const entity of this.heroines) {
      if (entity.x === x && entity.y === y) return { kind: 'heroine', id: entity.id };
    }
    for (const entity of this.ambient) {
      if (entity.x === x && entity.y === y) return { kind: 'villager', id: entity.id };
    }
    return null;
  }

  hotspotAt(x: number, y: number): MapHotspot | null {
    for (const hotspot of this.map?.hotspots ?? []) {
      if (this.isVisible(hotspot) && rectContains(regionOf(hotspot), x, y)) {
        return hotspot;
      }
    }
    return null;
  }

  transitionAt(x: number, y: number): MapTransition | null {
    for (const transition of this.map?.transitions ?? []) {
      if (rectContains(regionOf(transition), x, y)) {
        return transition;
      }
    }
    return null;
  }

  walkable(x: number, y: number): boolean {
    const map = this.map;
    if (!map) return false;
    if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
    if (x < 0 || y < 0 || x >= (map.w ?? 0) || y >= (map.h ?? 0)) return false;
    if (map.solid?.[y]?.[x] === true) return false;
    return this.entityAt(x, y) === null;
  }

  /** Exact `World.findFocus` priority. */
  findFocus(): WorldFocus | null {
    const p = this.playerState;
    if (!this.map || p.moving) return null;
    const dirs: GridDirection[] = [p.dir];
    for (const direction of ['up', 'down', 'left', 'right'] as const) {
      if (direction !== p.dir) dirs.push(direction);
    }
    for (let index = 0; index < dirs.length; index += 1) {
      const direction = dirs[index] ?? 'down';
      const step = GRID_STEP[direction];
      const x = p.x + step.x;
      const y = p.y + step.y;
      const entity = this.entityAt(x, y);
      if (entity && (index === 0 || entity.kind === 'heroine')) {
        return { ...entity, x, y };
      }
      if (index === 0) {
        const hotspot = this.hotspotAt(x, y);
        if (hotspot) return { kind: 'hotspot', hotspot };
      }
    }
    for (const direction of dirs) {
      const step = GRID_STEP[direction];
      const hotspot = this.hotspotAt(p.x + step.x, p.y + step.y);
      if (hotspot) return { kind: 'hotspot', hotspot };
    }
    const standing = this.hotspotAt(p.x, p.y);
    return standing === null ? null : { kind: 'hotspot', hotspot: standing };
  }

  /** Grid frame, mirroring `World.update` after the presentation layers. */
  update(dt: number, heldDir: GridDirection | null): WorldSignal[] {
    this.time += dt;
    const signals: WorldSignal[] = [];
    if (!this.map) return signals;
    const p = this.playerState;
    if (this.frozen) {
      this.focus = null;
      return signals;
    }
    if (p.moving) {
      p.t += dt * GRID_SPEED_TILES_PER_SECOND;
      if (p.t >= 1) {
        this.playerState = { ...p, t: 0, x: p.fx, y: p.fy, moving: false };
        this.syncLocation();
        signals.push({ type: 'arrived', x: this.playerState.x, y: this.playerState.y });
        const transition = this.transitionAt(this.playerState.x, this.playerState.y);
        if (transition && !this.frozen) {
          signals.push({ type: 'transition', transition });
          return signals;
        }
        this.focus = null;
        this.tryStart(heldDir, signals);
      }
    } else {
      this.tryStart(heldDir, signals);
    }
    this.focus = this.frozen || this.playerState.moving ? null : this.findFocus();
    return signals;
  }

  /** `World._tryStart`: facing, wall check, transition gate, then step. */
  private tryStart(heldDir: GridDirection | null, signals: WorldSignal[]): void {
    if (heldDir === null) return;
    const p = this.playerState;
    this.playerState = { ...p, dir: heldDir };
    const step = GRID_STEP[heldDir];
    const nx = this.playerState.x + step.x;
    const ny = this.playerState.y + step.y;
    if (!this.walkable(nx, ny)) {
      this.syncLocation();
      return;
    }
    const transition = this.transitionAt(nx, ny);
    if (transition && !this.check(transition.cond)) {
      if (this.time - this.bumpAt > BLOCKED_WARNING_COOLDOWN) {
        this.bumpAt = this.time;
        signals.push({ type: 'blocked', text: this.blockedText(transition), transition });
      }
      return;
    }
    this.playerState = { ...this.playerState, fx: nx, fy: ny, moving: true, t: 0 };
  }

  interact(): WorldFocus | null {
    return this.focus;
  }

  // ------------------------------------------------------- first-person probe

  resetFp(): void {
    const p = this.playerState;
    const map = this.map;
    if (this.lastFpMap === this.mapId && Math.floor(this.fp.x) === p.x && Math.floor(this.fp.z) === p.y) return;
    this.lastFpMap = this.mapId;
    this.fp.x = p.x + 0.5;
    this.fp.z = p.y + 0.5;
    this.fp.pitch = 0;
    const cx = map ? (map.w ?? 0) / 2 : this.fp.x;
    const cz = map ? (map.h ?? 0) / 2 : this.fp.z;
    const dx = cx - this.fp.x;
    const dz = cz - this.fp.z;
    this.fp.yaw =
      Math.hypot(dx, dz) > 2 ? Math.atan2(dx, -dz) : DIRECTION_YAW[p.dir];
  }

  private blockedTile(tx: number, ty: number, signals: WorldSignal[]): boolean {
    const map = this.map;
    if (!map) return true;
    if (tx < 0 || ty < 0 || tx >= (map.w ?? 0) || ty >= (map.h ?? 0)) return true;
    if (map.solid?.[ty]?.[tx] === true) return true;
    const transition = this.transitionAt(tx, ty);
    if (transition && !this.check(transition.cond)) {
      if (this.time - this.bumpAt > BLOCKED_WARNING_COOLDOWN) {
        this.bumpAt = this.time;
        signals.push({ type: 'blocked', text: this.blockedText(transition), transition });
      }
      return true;
    }
    return false;
  }

  /** Continuous FP movement with radius collision, ported from `FP._move`. */
  private moveFp(dx: number, dz: number, signals: WorldSignal[]): void {
    let x = this.fp.x;
    let z = this.fp.z;
    if (dx !== 0) {
      const nx = x + dx;
      const edge = nx + (dx > 0 ? FP_RADIUS : -FP_RADIUS);
      const tx = Math.floor(edge);
      let hit = false;
      for (let ty = Math.floor(z - FP_RADIUS + 0.001); ty <= Math.floor(z + FP_RADIUS - 0.001); ty += 1) {
        if (this.blockedTile(tx, ty, signals)) hit = true;
      }
      x = hit ? (dx > 0 ? tx - FP_RADIUS - 0.001 : tx + 1 + FP_RADIUS + 0.001) : nx;
    }
    if (dz !== 0) {
      const nz = z + dz;
      const edge = nz + (dz > 0 ? FP_RADIUS : -FP_RADIUS);
      const ty = Math.floor(edge);
      let hit = false;
      for (let tx = Math.floor(x - FP_RADIUS + 0.001); tx <= Math.floor(x + FP_RADIUS - 0.001); tx += 1) {
        if (this.blockedTile(tx, ty, signals)) hit = true;
      }
      z = hit ? (dz > 0 ? ty - FP_RADIUS - 0.001 : ty + 1 + FP_RADIUS + 0.001) : nz;
    }
    for (const entity of [...this.heroines, ...this.ambient]) {
      const ex = entity.x + 0.5;
      const ez = entity.y + 0.5;
      const ddx = x - ex;
      const ddz = z - ez;
      const distance = Math.hypot(ddx, ddz);
      if (distance < FP_ENTITY_RADIUS && distance > 0.0001) {
        x = ex + (ddx / distance) * FP_ENTITY_RADIUS;
        z = ez + (ddz / distance) * FP_ENTITY_RADIUS;
      }
    }
    this.fp.x = x;
    this.fp.z = z;
  }

  /**
   * One first-person frame. Look input is a yaw delta in radians; the caller
   * (presentation) owns pointer sensitivity.
   */
  updateFp(
    dt: number,
    input: { forward: boolean; backward: boolean; strafeLeft: boolean; strafeRight: boolean; run: boolean; yawDelta: number },
  ): WorldSignal[] {
    const signals: WorldSignal[] = [];
    if (!this.map || this.frozen) {
      this.focus = null;
      return signals;
    }
    this.time += dt;
    const p = this.playerState;
    this.fp.yaw += input.yawDelta;
    this.fp.yaw = (((this.fp.yaw + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    const forward = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
    const strafe = (input.strafeRight ? 1 : 0) - (input.strafeLeft ? 1 : 0);
    const speed = input.run ? FP_RUN_SPEED : FP_WALK_SPEED;
    const diagonal = forward !== 0 && strafe !== 0 ? 0.7071 : 1;
    const sin = Math.sin(this.fp.yaw);
    const cos = Math.cos(this.fp.yaw);
    const dx = (forward * sin + strafe * cos) * speed * diagonal * dt;
    const dz = (-forward * cos + strafe * sin) * speed * diagonal * dt;
    if (dx !== 0 || dz !== 0) {
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.2));
      for (let index = 0; index < steps; index += 1) this.moveFp(dx / steps, dz / steps, signals);
    }
    const tx = Math.floor(this.fp.x);
    const ty = Math.floor(this.fp.z);
    this.playerState = { ...p, dir: yawToDirection(this.fp.yaw), moving: false };
    if (tx !== p.x || ty !== p.y) {
      this.playerState = { ...this.playerState, x: tx, y: ty, fx: tx, fy: ty };
      this.syncLocation();
      signals.push({ type: 'arrived', x: tx, y: ty });
      const transition = this.transitionAt(tx, ty);
      if (transition && !this.frozen) {
        signals.push({ type: 'transition', transition });
        this.focus = null;
        return signals;
      }
    }
    this.focus = this.findFpFocus();
    return signals;
  }

  /** Crosshair focus, ported from `FP._focus`. */
  findFpFocus(): WorldFocus | null {
    if (!this.map) return null;
    const fx = Math.sin(this.fp.yaw);
    const fz = -Math.cos(this.fp.yaw);
    let best: WorldEntity | null = null;
    let bestKind: 'heroine' | 'villager' = 'heroine';
    let bestScore = Number.POSITIVE_INFINITY;
    for (const [kind, list] of [
      ['heroine', this.heroines],
      ['villager', this.ambient],
    ] as const) {
      for (const entity of list) {
        const dx = entity.x + 0.5 - this.fp.x;
        const dz = entity.y + 0.5 - this.fp.z;
        const distance = Math.hypot(dx, dz);
        if (distance > 2.7) continue;
        const angle =
          distance < 0.2 ? 0 : Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / distance)));
        if (angle > 0.6) continue;
        const score = angle * 2 + distance * 0.3;
        if (score < bestScore) {
          bestScore = score;
          best = entity;
          bestKind = kind;
        }
      }
    }
    if (best) return { kind: bestKind, id: best.id, x: best.x, y: best.y };
    for (let t = 0.2; t <= 2.2; t += 0.2) {
      const tx = Math.floor(this.fp.x + fx * t);
      const ty = Math.floor(this.fp.z + fz * t);
      const hotspot = this.hotspotAt(tx, ty);
      if (hotspot) return { kind: 'hotspot', hotspot };
      if (
        tx < 0 ||
        ty < 0 ||
        tx >= (this.map.w ?? 0) ||
        ty >= (this.map.h ?? 0) ||
        this.map.solid?.[ty]?.[tx] === true
      ) {
        break;
      }
    }
    const standing = this.hotspotAt(this.playerState.x, this.playerState.y);
    return standing === null ? null : { kind: 'hotspot', hotspot: standing };
  }

  /** Tile-centered continuous player position used by pickup and photo logic. */
  center(): { x: number; y: number } {
    const p = this.playerState;
    return { x: (p.moving ? p.x + (p.fx - p.x) * p.t : p.x) + 0.5, y: (p.moving ? p.y + (p.fy - p.y) * p.t : p.y) + 0.5 };
  }
}
