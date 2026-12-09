/**
 * Coordinate contract tests.
 *
 * The expected values are derived from the legacy renderers, not from this
 * implementation: first person enters a tile at `grid + 0.5`
 * (`js/game/FirstPerson.js`), the 2D canvas centers a tile at
 * `grid * 32 + 16` (`js/game/World.js`), and collision floors world positions.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WORLD_SCALE,
  DIRECTION_COMPASS_DEGREES,
  DIRECTION_FORWARD,
  DIRECTION_YAW,
  GRID_STEP,
  LEGACY_TILE_PX,
  canvasPxToGrid,
  directionToCompassDegrees,
  directionToForward,
  directionToYaw,
  gridCornerToWorld,
  gridToCanvasPx,
  gridToWorld,
  isInsideGrid,
  isWorldInsideGrid,
  normalizeYaw,
  worldToGrid,
  yawToDirection,
  type GridDirection,
  type GridPoint,
  type WorldScale,
} from '../../../src/domain/world/coordinates';

const HOME_SIZE = { width: 12, height: 9 } as const;
const DIRECTIONS: readonly GridDirection[] = ['up', 'down', 'left', 'right'];

describe('legacy constants', () => {
  it('keeps the 32 px tile size and unit world scale', () => {
    expect(LEGACY_TILE_PX).toBe(32);
    expect(DEFAULT_WORLD_SCALE).toEqual({ metersPerTile: 1, originX: 0, originZ: 0 });
  });

  it('keeps the legacy grid step table', () => {
    expect(GRID_STEP).toEqual({
      up: { x: 0, y: -1 },
      down: { x: 0, y: 1 },
      left: { x: -1, y: 0 },
      right: { x: 1, y: 0 },
    });
  });
});

describe('gridToWorld', () => {
  it('maps a tile to its center in world units', () => {
    expect(gridToWorld({ x: 5, y: 6 })).toEqual({ x: 5.5, y: 0, z: 6.5 });
  });

  it('maps the origin tile to the first quadrant', () => {
    expect(gridToWorld({ x: 0, y: 0 })).toEqual({ x: 0.5, y: 0, z: 0.5 });
  });

  it('does not clamp negative or out-of-bounds cells', () => {
    expect(gridToWorld({ x: -3, y: -1 })).toEqual({ x: -2.5, y: 0, z: -0.5 });
    expect(gridToWorld({ x: 99, y: 42 })).toEqual({ x: 99.5, y: 0, z: 42.5 });
  });

  it('applies metersPerTile and the origin offset consistently', () => {
    const scale: WorldScale = { metersPerTile: 2, originX: 10, originZ: -4 };
    expect(gridToWorld({ x: 3, y: 4 }, scale)).toEqual({ x: 17, y: 0, z: 5 });
  });

  it('exposes the tile corner distinct from the center', () => {
    expect(gridCornerToWorld({ x: 5, y: 6 })).toEqual({ x: 5, y: 0, z: 6 });
    expect(gridCornerToWorld({ x: -1, y: 2 }, { metersPerTile: 4, originX: 1, originZ: 0 })).toEqual(
      { x: -3, y: 0, z: 8 },
    );
  });

  it('rejects non-positive and non-finite scales', () => {
    expect(() => gridToWorld({ x: 0, y: 0 }, { metersPerTile: 0, originX: 0, originZ: 0 })).toThrow(
      RangeError,
    );
    expect(() =>
      gridToWorld({ x: 0, y: 0 }, { metersPerTile: Number.NaN, originX: 0, originZ: 0 }),
    ).toThrow(RangeError);
    expect(() => gridToWorld({ x: Number.NaN, y: 0 })).toThrow(RangeError);
  });
});

describe('worldToGrid', () => {
  it('floors continuous positions into the containing cell', () => {
    expect(worldToGrid({ x: 5.5, z: 6.5 })).toEqual({ x: 5, y: 6 });
    expect(worldToGrid({ x: 5, z: 6 })).toEqual({ x: 5, y: 6 });
    expect(worldToGrid({ x: 5.999, z: 6.999 })).toEqual({ x: 5, y: 6 });
    expect(worldToGrid({ x: 6, z: 7 })).toEqual({ x: 6, y: 7 });
  });

  it('floors negative positions to negative cells', () => {
    expect(worldToGrid({ x: -0.001, z: -1.5 })).toEqual({ x: -1, y: -2 });
    expect(worldToGrid({ x: -1, z: -1 })).toEqual({ x: -1, y: -1 });
  });

  it('round-trips authored cells including the far edge', () => {
    const points: readonly GridPoint[] = [
      { x: 0, y: 0 },
      { x: HOME_SIZE.width - 1, y: HOME_SIZE.height - 1 },
      { x: -4, y: 11 },
      { x: 400, y: -7 },
    ];
    for (const point of points) {
      expect(worldToGrid(gridToWorld(point))).toEqual(point);
    }
  });

  it('round-trips under a scaled, offset mapping', () => {
    const scale: WorldScale = { metersPerTile: 0.5, originX: -8, originZ: 12 };
    for (const point of [
      { x: 0, y: 0 },
      { x: 3, y: -2 },
      { x: 24, y: 17 },
    ]) {
      expect(worldToGrid(gridToWorld(point, scale), scale)).toEqual(point);
    }
  });

  it('treats a map-edge position as the first cell outside the grid', () => {
    const outside = worldToGrid(gridCornerToWorld({ x: HOME_SIZE.width, y: HOME_SIZE.height }));
    expect(outside).toEqual({ x: 12, y: 9 });
    expect(isInsideGrid(HOME_SIZE, outside)).toBe(false);
    expect(isInsideGrid(HOME_SIZE, { x: 11, y: 8 })).toBe(true);
  });

  it('reports world containment from the containing cell', () => {
    expect(isWorldInsideGrid(HOME_SIZE, { x: 0.0, z: 0.0 })).toBe(true);
    expect(isWorldInsideGrid(HOME_SIZE, { x: 11.999, z: 8.999 })).toBe(true);
    expect(isWorldInsideGrid(HOME_SIZE, { x: 12, z: 8 })).toBe(false);
    expect(isWorldInsideGrid(HOME_SIZE, { x: -0.001, z: 4 })).toBe(false);
  });

  it('honours the origin offset when testing containment', () => {
    const scale: WorldScale = { metersPerTile: 2, originX: 10, originZ: -4 };
    expect(isWorldInsideGrid(HOME_SIZE, { x: 10, z: -4 }, scale)).toBe(true);
    expect(isWorldInsideGrid(HOME_SIZE, { x: 33.999, z: 13.999 }, scale)).toBe(true);
    expect(isWorldInsideGrid(HOME_SIZE, { x: 34, z: 14 }, scale)).toBe(false);
  });

  it('rejects non-finite world positions', () => {
    expect(() => worldToGrid({ x: Number.POSITIVE_INFINITY, z: 0 })).toThrow(RangeError);
  });
});

describe('canvas pixels', () => {
  it('centers authored tiles like the 2D renderer', () => {
    expect(gridToCanvasPx({ x: 0, y: 0 })).toEqual({ x: 16, y: 16 });
    expect(gridToCanvasPx({ x: 11, y: 8 })).toEqual({ x: 368, y: 272 });
  });

  it('floors pixels back to cells, including negatives', () => {
    expect(canvasPxToGrid({ x: 16, y: 16 })).toEqual({ x: 0, y: 0 });
    expect(canvasPxToGrid({ x: 31.999, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(canvasPxToGrid({ x: 32, y: 32 })).toEqual({ x: 1, y: 1 });
    expect(canvasPxToGrid({ x: -1, y: -32 })).toEqual({ x: -1, y: -1 });
  });

  it('round-trips every home cell at the legacy tile size', () => {
    for (let y = 0; y < HOME_SIZE.height; y += 1) {
      for (let x = 0; x < HOME_SIZE.width; x += 1) {
        const point = gridToCanvasPx({ x, y });
        expect(canvasPxToGrid(point)).toEqual({ x, y });
      }
    }
  });

  it('rejects invalid tile sizes', () => {
    expect(() => gridToCanvasPx({ x: 0, y: 0 }, 0)).toThrow(RangeError);
    expect(() => canvasPxToGrid({ x: 0, y: 0 }, -32)).toThrow(RangeError);
  });
});

describe('facing and yaw', () => {
  it('keeps the legacy yaw table', () => {
    expect(DIRECTION_YAW).toEqual({
      up: 0,
      right: Math.PI / 2,
      down: Math.PI,
      left: -Math.PI / 2,
    });
    for (const direction of DIRECTIONS) {
      expect(directionToYaw(direction)).toBe(DIRECTION_YAW[direction]);
    }
  });

  it('maps facing to compass degrees clockwise from north', () => {
    expect(DIRECTION_COMPASS_DEGREES.up).toBe(0);
    expect(directionToCompassDegrees('right')).toBe(90);
    expect(directionToCompassDegrees('down')).toBe(180);
    expect(directionToCompassDegrees('left')).toBe(270);
  });

  it('maps facing to a world forward vector where up is -Z', () => {
    expect(DIRECTION_FORWARD.up).toEqual({ x: 0, z: -1 });
    expect(directionToForward('right')).toEqual({ x: 1, z: 0 });
    expect(directionToForward('down')).toEqual({ x: 0, z: 1 });
    expect(directionToForward('left')).toEqual({ x: -1, z: 0 });
  });

  it('recovers the legacy quadrant thresholds exactly', () => {
    expect(yawToDirection(0)).toBe('up');
    expect(yawToDirection(Math.PI / 4)).toBe('right');
    expect(yawToDirection(Math.PI / 4 - 1e-9)).toBe('up');
    expect(yawToDirection(Math.PI / 2)).toBe('right');
    expect(yawToDirection(Math.PI * 0.75)).toBe('down');
    expect(yawToDirection(Math.PI)).toBe('down');
    expect(yawToDirection(Math.PI * 1.25)).toBe('left');
    expect(yawToDirection(Math.PI * 1.75)).toBe('up');
    expect(yawToDirection(-Math.PI / 4)).toBe('up');
    expect(yawToDirection(-Math.PI / 2)).toBe('left');
    expect(yawToDirection(-Math.PI * 0.75)).toBe('left');
  });

  it('wraps yaw beyond one turn', () => {
    expect(yawToDirection(Math.PI * 2)).toBe('up');
    expect(yawToDirection(Math.PI * 2 + Math.PI / 2)).toBe('right');
    expect(yawToDirection(-Math.PI * 2 - Math.PI / 2)).toBe('left');
    expect(normalizeYaw(Math.PI)).toBe(-Math.PI);
    expect(normalizeYaw(-Math.PI)).toBe(-Math.PI);
    expect(normalizeYaw(3 * Math.PI)).toBe(-Math.PI);
    expect(normalizeYaw(Math.PI / 2)).toBeCloseTo(Math.PI / 2, 12);
  });

  it('round-trips every facing through yaw', () => {
    for (const direction of DIRECTIONS) {
      expect(yawToDirection(directionToYaw(direction))).toBe(direction);
    }
  });

  it('rejects non-finite yaw values', () => {
    expect(() => yawToDirection(Number.NaN)).toThrow(RangeError);
    expect(() => normalizeYaw(Number.NEGATIVE_INFINITY)).toThrow(RangeError);
  });
});
