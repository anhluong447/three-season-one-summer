/**
 * Spatial rule tests. Spawn fallback chains and rectangle semantics are
 * derived from `js/core/Flow.js#spawnPos`, `js/game/World.js#enter` and the
 * hotspot/transition lookups in `World.js`.
 */
import { describe, expect, it } from 'vitest';
import {
  SPAWN_FALLBACK_KEYS,
  SPAWN_RECOVERY_KEYS,
  findAnchor,
  findRegionAt,
  gridSizeOf,
  rectContains,
  resolveRecoverySpawn,
  resolveSpawn,
  type GridRect,
} from '../../../src/domain/world/mapSpatial';

const at = (x: number, y: number) => ({ x, y });

describe('resolveSpawn', () => {
  it('prefers the requested authored spawn key', () => {
    const spawns = {
      default: at(20, 5),
      festival: at(12, 12),
      from_home: at(20, 5),
    };
    expect(resolveSpawn(spawns, 'festival')).toEqual({ key: 'festival', point: at(12, 12) });
    expect(resolveSpawn(spawns, 'from_home')).toEqual({ key: 'from_home', point: at(20, 5) });
  });

  it('falls back through default, start, from_square then from_library', () => {
    const withStart = { start: at(5, 6), from_square: at(3, 3) };
    expect(resolveSpawn(withStart, 'missing')).toEqual({ key: 'start', point: at(5, 6) });

    const withFromSquare = { from_square: at(3, 3), from_library: at(7, 9) };
    expect(resolveSpawn(withFromSquare, 'missing')).toEqual({
      key: 'from_square',
      point: at(3, 3),
    });

    const withFromLibrary = { from_library: at(7, 9), festival_door: at(1, 1) };
    expect(resolveSpawn(withFromLibrary, 'missing')).toEqual({
      key: 'from_library',
      point: at(7, 9),
    });
  });

  it('uses authored insertion order when no known key matches', () => {
    const spawns = { pier: at(1, 2), shore: at(3, 4) };
    expect(resolveSpawn(spawns)).toEqual({ key: 'pier', point: at(1, 2) });
    expect(resolveSpawn(spawns, 'shore')).toEqual({ key: 'shore', point: at(3, 4) });
  });

  it('returns null for an empty table instead of inventing a position', () => {
    expect(resolveSpawn({})).toBeNull();
    expect(resolveSpawn({}, 'default')).toBeNull();
  });

  it('ignores inherited object properties when keys are untrusted', () => {
    expect(resolveSpawn({}, 'toString')).toBeNull();
    expect(resolveSpawn({}, 'constructor')).toBeNull();
    expect(findAnchor({}, 'toString')).toBeNull();
  });

  it('keeps the documented fallback order', () => {
    expect(SPAWN_FALLBACK_KEYS).toEqual(['default', 'start', 'from_square', 'from_library']);
  });
});

describe('resolveRecoverySpawn', () => {
  it('never uses from_square or from_library, matching World.enter', () => {
    expect(resolveRecoverySpawn({ from_square: at(3, 3), from_library: at(7, 9) })).toEqual({
      key: 'from_square',
      point: at(3, 3),
    });
    expect(resolveRecoverySpawn({ default: at(20, 5), from_square: at(3, 3) })).toEqual({
      key: 'default',
      point: at(20, 5),
    });
    expect(resolveRecoverySpawn({ start: at(5, 6), from_library: at(7, 9) })).toEqual({
      key: 'start',
      point: at(5, 6),
    });
    expect(SPAWN_RECOVERY_KEYS).toEqual(['default', 'start']);
  });

  it('returns null when the map authored no spawns', () => {
    expect(resolveRecoverySpawn({})).toBeNull();
  });
});

describe('rectContains', () => {
  it('uses half-open bounds and includes the far edge cell only', () => {
    const beachGate: GridRect = { x: 0, y: 8, w: 1, h: 3 };
    expect(rectContains(beachGate, 0, 8)).toBe(true);
    expect(rectContains(beachGate, 0, 10)).toBe(true);
    expect(rectContains(beachGate, 0, 11)).toBe(false);
    expect(rectContains(beachGate, 1, 8)).toBe(false);
    expect(rectContains(beachGate, -1, 8)).toBe(false);
  });

  it('handles wide rectangles without inclusive-width off-by-one', () => {
    const hotelDoor: GridRect = { x: 11, y: 0, w: 3, h: 1 };
    expect(rectContains(hotelDoor, 11, 0)).toBe(true);
    expect(rectContains(hotelDoor, 13, 0)).toBe(true);
    expect(rectContains(hotelDoor, 14, 0)).toBe(false);
    expect(rectContains(hotelDoor, 11, 1)).toBe(false);
  });
});

describe('findRegionAt', () => {
  it('returns the first authored region that contains the cell', () => {
    const regions = [
      { id: 'outer', x: 0, y: 0, w: 5, h: 5 },
      { id: 'inner', x: 2, y: 2, w: 1, h: 1 },
    ];
    expect(findRegionAt(regions, 0, 0)?.id).toBe('outer');
    expect(findRegionAt(regions, 2, 2)?.id).toBe('outer');
    expect(findRegionAt(regions, 9, 9)).toBeNull();
  });

  it('preserves authored order rather than preferring the smallest region', () => {
    const regions = [
      { id: 'inner', x: 2, y: 2, w: 1, h: 1 },
      { id: 'outer', x: 0, y: 0, w: 5, h: 5 },
    ];
    expect(findRegionAt(regions, 2, 2)?.id).toBe('inner');
  });

  it('returns null for an empty region list', () => {
    expect(findRegionAt([], 0, 0)).toBeNull();
  });
});

describe('findAnchor', () => {
  it('returns the authored point without neighbour guessing', () => {
    const anchors = { fountain: at(13, 9), bench: at(14, 6) };
    expect(findAnchor(anchors, 'fountain')).toEqual(at(13, 9));
    expect(findAnchor(anchors, 'bench')).toEqual(at(14, 6));
  });

  it('returns null for an unknown anchor', () => {
    expect(findAnchor({ fountain: at(13, 9) }, 'missing')).toBeNull();
    expect(findAnchor({}, 'fountain')).toBeNull();
  });
});

describe('gridSizeOf', () => {
  it('derives width from the first row and height from the row count', () => {
    expect(gridSizeOf(['bbb', 'fff', 'bbb'])).toEqual({ width: 3, height: 3 });
    expect(gridSizeOf(['bbbbbbbbbbbb'])).toEqual({ width: 12, height: 1 });
  });

  it('reports an empty grid rather than throwing', () => {
    expect(gridSizeOf([])).toEqual({ width: 0, height: 0 });
  });
});
