/**
 * Collectibles and photo album rules, ported from `js/game/Collect.js`.
 *
 * The canvas screenshot itself stays presentation-owned: `snapPhoto` receives a
 * capture port and reports failure instead of inventing success. Everything the
 * save file keeps — stamps, set thresholds, album metadata, once-per-day
 * affection — is decided here.
 */

import type { CollectibleItem, CollectibleSet, CollectiblesContent } from '../content/types';

export const PHOTO_LIMIT = 30;
export const GRID_PICKUP_RADIUS = 0.75;
export const FP_PICKUP_RADIUS = 0.95;
export const PHOTO_GRID_RANGE = 7;
export const PHOTO_FP_RANGE = 9;
export const PHOTO_FP_CONE = 0.55;

export interface CollectionState {
  collected: Record<string, unknown>;
  flags: Record<string, boolean | number | string>;
}

export interface CollectionStamp {
  day: number;
  slot: number;
}

export interface SetRewardGain {
  readonly setId: string;
  readonly index: number;
  readonly need: number;
  readonly effects: readonly string[];
  readonly text: string | undefined;
}

export interface PickupOutcome {
  readonly accepted: boolean;
  readonly item: CollectibleItem | null;
  readonly stamp: CollectionStamp | null;
  readonly rewards: readonly SetRewardGain[];
  readonly completedSetBonus: boolean;
  readonly count: number;
  readonly setTotal: number;
}

export interface PhotoInput {
  readonly state: { photos: unknown[]; flags: Record<string, boolean | number | string> };
  readonly mapId: string;
  readonly place: string;
  readonly who: string | null;
  readonly image: string;
  readonly day: number;
  readonly slot: number;
  readonly now: number;
}

export interface PhotoRecordShape {
  id: string;
  day: number;
  slot: number;
  map: string;
  place: string;
  who: string | null;
  img: string;
}

export interface PhotoOutcome {
  readonly photo: PhotoRecordShape;
  /** True when the day's first photo of this heroine awards affection. */
  readonly firstOfDay: boolean;
  readonly flagKey: string | null;
}

export class CollectService {
  readonly items: readonly CollectibleItem[];
  readonly sets: Readonly<Record<string, CollectibleSet>>;

  constructor(content: CollectiblesContent) {
    this.items = content.items ?? [];
    this.sets = content.sets ?? {};
  }

  setIds(): string[] {
    return Object.keys(this.sets);
  }

  itemsOfSet(setId: string): CollectibleItem[] {
    return this.items.filter((item) => item.set === setId);
  }

  item(id: string): CollectibleItem | undefined {
    return this.items.find((entry) => entry.id === id);
  }

  has(state: CollectionState, id: string): boolean {
    return state.collected[id] !== undefined;
  }

  count(state: CollectionState, setId: string): number {
    return this.itemsOfSet(setId).filter((item) => this.has(state, item.id)).length;
  }

  total(): number {
    return this.items.length;
  }

  owned(state: CollectionState): number {
    return this.items.filter((item) => this.has(state, item.id)).length;
  }

  /** Visible on this map right now: authored map match, not owned, condition true. */
  visible(
    state: CollectionState,
    mapId: string,
    checkCondition: (condition: unknown) => boolean,
  ): CollectibleItem[] {
    return this.items.filter(
      (item) => item.map === mapId && !this.has(state, item.id) && (item.cond === undefined || checkCondition(item.cond)),
    );
  }

  /**
   * Legacy `Collect.pickup`. Caller applies effects and the all-sets bonus.
   * Returns the authored threshold rewards crossed by this pickup.
   */
  pickup(state: CollectionState, item: CollectibleItem, day: number, slot: number): PickupOutcome {
    const setId = item.set ?? '';
    if (state.collected[item.id] !== undefined) {
      return {
        accepted: false,
        item,
        stamp: null,
        rewards: [],
        completedSetBonus: false,
        count: this.count(state, setId),
        setTotal: this.itemsOfSet(setId).length,
      };
    }
    state.collected[item.id] = { day, slot };
    const count = this.count(state, setId);
    const setTotal = this.itemsOfSet(setId).length;
    const rewards: SetRewardGain[] = [];
    const rewardsOfSet = this.sets[setId]?.rewards ?? [];
    rewardsOfSet.forEach((reward, index) => {
      const key = 'cset_' + setId + '_' + index;
      if ((reward.need ?? 0) <= count && state.flags[key] === undefined) {
        state.flags[key] = true;
        rewards.push({
          setId,
          index,
          need: reward.need ?? 0,
          effects: reward.effects ?? [],
          text: reward.text,
        });
      }
    });
    const completedSetBonus = this.owned(state) === this.total() && state.flags['cset_all'] === undefined;
    if (completedSetBonus) state.flags['cset_all'] = true;
    return { accepted: true, item, stamp: { day, slot }, rewards, completedSetBonus, count, setTotal };
  }

  /** Pick up every visible item within the legacy radius of the player centre. */
  pickNear(
    state: CollectionState,
    mapId: string,
    center: { x: number; y: number },
    day: number,
    slot: number,
    checkCondition: (condition: unknown) => boolean,
    firstPerson: boolean,
  ): PickupOutcome[] {
    const outcomes: PickupOutcome[] = [];
    for (const item of this.visible(state, mapId, checkCondition)) {
      if (!inPickupRange(item, center, firstPerson)) continue;
      outcomes.push(this.pickup(state, item, day, slot));
    }
    return outcomes;
  }
}

/**
 * Legacy `Collect.update` radius test. The authored item position is tile
 * based; the caller supplies the tile-centred player position (or the
 * continuous first-person position).
 */
export function inPickupRange(
  item: CollectibleItem,
  center: { x: number; y: number },
  firstPerson: boolean,
): boolean {
  const radius = firstPerson ? FP_PICKUP_RADIUS : GRID_PICKUP_RADIUS;
  const dx = (item.x ?? 0) + 0.5 - center.x;
  const dy = (item.y ?? 0) + 0.5 - center.y;
  return Math.hypot(dx, dy) < radius;
}

export interface PhotoSubjectOptions {
  readonly heroines: readonly { id: string; x: number; y: number; rx?: number; ry?: number }[];
  readonly player: { x: number; y: number };
  readonly firstPerson: { x: number; z: number; yaw: number } | null;
}

/** Legacy `Photo.subject`: nearest heroine in front of the camera. */
export function photoSubject(options: PhotoSubjectOptions): string | null {
  let best: string | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const heroine of options.heroines) {
    const hx = (heroine.rx === undefined ? heroine.x : heroine.rx) + 0.5;
    const hy = (heroine.ry === undefined ? heroine.y : heroine.ry) + 0.5;
    let distance: number;
    let ok: boolean;
    if (options.firstPerson) {
      const dx = hx - options.firstPerson.x;
      const dz = hy - options.firstPerson.z;
      distance = Math.hypot(dx, dz);
      const cosine =
        distance === 0
          ? 0
          : (dx * Math.sin(options.firstPerson.yaw) - dz * Math.cos(options.firstPerson.yaw)) / distance;
      ok = distance < PHOTO_FP_RANGE && distance > 0.2 && Math.acos(Math.max(-1, Math.min(1, cosine))) < PHOTO_FP_CONE;
    } else {
      distance = Math.hypot(hx - options.player.x - 0.5, hy - options.player.y - 0.5);
      ok = distance < PHOTO_GRID_RANGE;
    }
    if (ok && distance < bestDistance) {
      bestDistance = distance;
      best = heroine.id;
    }
  }
  return best;
}

/**
 * Append one album record. The record ID is a non-negative millisecond stamp
 * plus a persisted counter (`flags.photoSeq`), separated so the two parts can
 * never be re-read ambiguously (`12`+`3` vs `1`+`23`). The counter never moves
 * backwards when a photo is deleted and travels with the save, so a deleted id
 * cannot come back after delete/recapture or after save/load. The uniqueness
 * loop still guards ids written by older builds that never stored a counter.
 */
export function recordPhoto(input: PhotoInput): PhotoOutcome {
  const photos = input.state.photos as PhotoRecordShape[];
  const stamp = Number.isFinite(input.now)
    ? Math.abs(Math.trunc(input.now)) % 1e9
    : 0;
  const base = String(stamp);
  const stored = input.state.flags['photoSeq'];
  const start =
    typeof stored === 'number' && Number.isFinite(stored) && stored >= 0
      ? Math.floor(stored)
      : photos.length;
  let counter = start;
  let id = base + '-' + String(counter);
  while (photos.some((photo) => photo.id === id)) {
    counter += 1;
    id = base + '-' + String(counter);
  }
  input.state.flags['photoSeq'] = counter + 1;
  const photo: PhotoRecordShape = {
    id,
    day: input.day,
    slot: input.slot,
    map: input.mapId,
    place: input.place,
    who: input.who,
    img: input.image,
  };
  photos.push(photo);
  while (photos.length > PHOTO_LIMIT) photos.shift();
  const flagKey = input.who === null ? null : 'photo_' + input.who + '_' + input.day;
  const firstOfDay = flagKey !== null && input.state.flags[flagKey] === undefined;
  if (flagKey !== null) input.state.flags[flagKey] = true;
  return { photo, firstOfDay, flagKey };
}

export function removePhoto(state: { photos: unknown[] }, id: string): boolean {
  const photos = state.photos as PhotoRecordShape[];
  const index = photos.findIndex((photo) => photo.id === id);
  if (index < 0) return false;
  photos.splice(index, 1);
  return true;
}
