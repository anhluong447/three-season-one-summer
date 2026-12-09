/**
 * Authored-content tests against the real `data/` tree.
 *
 * These load the same JSON the game ships (11 maps, tiles, decor, config), so
 * they fail on real content regressions rather than on synthetic fixtures:
 * identifiers, dimensions, spawns, anchors, transitions, hotspots, static
 * collision and immutability.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  MapContentError,
  UnknownMapError,
  createMapCatalog,
  isSolidCell,
  isWalkableCell,
  tileCharAt,
  type MapCatalog,
  type MapDocument,
  type MapTransition,
} from '../../../src/data/content/mapCatalog';

const DATA_DIR = fileURLToPath(new URL('../../../data/', import.meta.url));
const MAP_DIR = join(DATA_DIR, 'maps');

function readJson(relativePath: string): unknown {
  return JSON.parse(readFileSync(join(DATA_DIR, relativePath), 'utf8')) as unknown;
}

const mapFiles = readdirSync(MAP_DIR)
  .filter((file) => file.endsWith('.json'))
  .sort();

const rawMaps: readonly unknown[] = mapFiles.map((file) =>
  JSON.parse(readFileSync(join(MAP_DIR, file), 'utf8')) as unknown,
);

const TILES = readJson('tiles.json') as Readonly<Record<string, unknown>>;
const DECOR = readJson('decor.json') as Readonly<Record<string, readonly unknown[]>>;
const START_MAP = (readJson('config.json') as { readonly startMap: string }).startMap;

const catalog: MapCatalog = createMapCatalog({
  maps: rawMaps,
  tiles: TILES,
  decor: DECOR,
  startMapId: START_MAP,
});

const AUTHORED_IDS = [
  'arcade',
  'beach',
  'cafe',
  'city',
  'home',
  'hotel',
  'library',
  'riverside',
  'rooftop',
  'shrine',
  'square',
] as const;

function map(id: string): MapDocument {
  return catalog.require(id);
}

describe('authored map catalog', () => {
  it('indexes every authored map exactly once, preserving IDs', () => {
    expect(mapFiles).toHaveLength(11);
    expect(catalog.mapIds).toEqual([...AUTHORED_IDS]);
    expect(catalog.maps.map((document) => document.id)).toEqual([...AUTHORED_IDS]);
    for (const id of AUTHORED_IDS) {
      expect(catalog.has(id)).toBe(true);
      expect(catalog.get(id)?.id).toBe(id);
    }
  });

  it('uses config startMap as the start map', () => {
    expect(START_MAP).toBe('home');
    expect(catalog.startMapId).toBe('home');
    expect(catalog.start()?.id).toBe('home');
  });

  it('derives width and height from the authored rows for every map', () => {
    for (const raw of rawMaps) {
      const authored = raw as { readonly id: string; readonly rows: readonly string[] };
      const document = map(authored.id);
      const [firstRow] = authored.rows;
      expect(document.height).toBe(authored.rows.length);
      expect(document.width).toBe(firstRow?.length ?? -1);
      expect(document.rows).toEqual(authored.rows);
      expect(document.solid).toHaveLength(document.height);
      for (const row of document.solid) expect(row).toHaveLength(document.width);
    }
  });

  it('keeps the authored dimensions of the shipped maps', () => {
    expect({ width: map('home').width, height: map('home').height }).toEqual({
      width: 12,
      height: 9,
    });
    expect({ width: map('square').width, height: map('square').height }).toEqual({
      width: 25,
      height: 18,
    });
    expect({ width: map('city').width, height: map('city').height }).toEqual({
      width: 26,
      height: 20,
    });
    expect({ width: map('shrine').width, height: map('shrine').height }).toEqual({
      width: 24,
      height: 22,
    });
  });

  it('preserves the authored row order and characters', () => {
    expect(map('square').rows[0]).toBe('tttttttttttpppttttttttttt');
    expect(map('home').rows[8]).toBe('bbbbbdbbbbbb');
  });

  it('keeps an unauthored tile character solid, like the legacy loader', () => {
    const synthetic = createMapCatalog({
      maps: [{ id: 'odd', name: 'Odd', rows: ['pZ'], spawns: {} }],
      tiles: { p: { solid: false } },
    });
    expect(synthetic.isSolidAt('odd', 0, 0)).toBe(false);
    expect(synthetic.isSolidAt('odd', 1, 0)).toBe(true);
  });
});

describe('spawns', () => {
  it('resolves a named spawn on the real square map', () => {
    expect(catalog.spawn('square', 'from_home')).toEqual({
      mapId: 'square',
      key: 'from_home',
      point: { x: 20, y: 5 },
    });
    expect(catalog.spawn('home', 'start')).toEqual({
      mapId: 'home',
      key: 'start',
      point: { x: 5, y: 6 },
    });
    expect(catalog.spawn('beach', 'from_riverside')).toEqual({
      mapId: 'beach',
      key: 'from_riverside',
      point: { x: 23, y: 14 },
    });
  });

  it('falls back to default for an unknown spawn key, including inherited names', () => {
    expect(catalog.spawn('square', 'toString')).toEqual({
      mapId: 'square',
      key: 'default',
      point: { x: 20, y: 5 },
    });
    expect(catalog.spawn('square', 'not_a_spawn')).toEqual({
      mapId: 'square',
      key: 'default',
      point: { x: 20, y: 5 },
    });
  });

  it('uses the World.enter recovery order for unusable positions', () => {
    expect(catalog.recoverySpawn('square')).toEqual({
      mapId: 'square',
      key: 'default',
      point: { x: 20, y: 5 },
    });
    expect(catalog.recoverySpawn('home')).toEqual({
      mapId: 'home',
      key: 'default',
      point: { x: 5, y: 6 },
    });
  });

  it('resolves authored anchors and returns null for unknown ones', () => {
    expect(catalog.anchor('square', 'fountain')).toEqual({
      mapId: 'square',
      key: 'fountain',
      point: { x: 13, y: 9 },
    });
    expect(catalog.anchor('library', 'tea_table')).toEqual({
      mapId: 'library',
      key: 'tea_table',
      point: { x: 19, y: 12 },
    });
    expect(catalog.anchor('square', 'missing')).toBeNull();
    expect(catalog.anchor('home', 'bed')).toBeNull();
  });

  it('returns null when a map authored no spawns at all', () => {
    const synthetic = createMapCatalog({ maps: [{ id: 'bare', name: 'Bare', rows: ['p'] }] });
    expect(synthetic.spawn('bare')).toBeNull();
    expect(synthetic.recoverySpawn('bare')).toBeNull();
  });
});

describe('transitions', () => {
  it('finds all authored transitions of the square map', () => {
    expect(map('square').transitions.map((transition) => transition.to)).toEqual([
      'beach',
      'arcade',
      'hotel',
      'library',
      'home',
      'city',
      'riverside',
    ]);
  });

  it('uses half-open rectangles at map edges and doors', () => {
    expect(catalog.transitionAt('square', 0, 8)?.to).toBe('beach');
    expect(catalog.transitionAt('square', 0, 10)?.to).toBe('beach');
    expect(catalog.transitionAt('square', 0, 11)).toBeNull();
    expect(catalog.transitionAt('square', 1, 8)).toBeNull();

    expect(catalog.transitionAt('square', 11, 0)?.to).toBe('hotel');
    expect(catalog.transitionAt('square', 13, 0)?.to).toBe('hotel');
    expect(catalog.transitionAt('square', 14, 0)).toBeNull();
  });

  it('preserves transition spawn targets and identifiers', () => {
    const gate = catalog.transitionAt('square', 0, 8);
    expect(gate).toEqual(
      expect.objectContaining({ to: 'beach', spawn: 'from_square', x: 0, y: 8, w: 1, h: 3 }),
    );
    expect(catalog.transitionAt('square', 20, 4)?.to).toBe('home');
  });

  it('preserves condition and blocked text of the library stairwell', () => {
    const stairwell = catalog.transitionAt('library', 11, 5) as MapTransition;
    expect(stairwell.to).toBe('rooftop');
    expect(stairwell.spawn).toBe('from_library');
    expect(stairwell.cond).toEqual(['slotIndex >= 2']);
    expect(stairwell.blocked).toBe('The stairwell door is locked until the evening.');
    expect(catalog.transitionAt('library', 12, 5)).toBeNull();
  });
});

describe('hotspots', () => {
  it('finds an authored hotspot and preserves its identifier', () => {
    expect(catalog.hotspotAt('square', 20, 7)?.id).toBe('sign_city');
    expect(catalog.hotspotAt('square', 20, 7)?.messageKey).toBe('square.sign_city');
    expect(catalog.hotspotAt('square', 21, 7)).toBeNull();
    expect(catalog.hotspotAt('square', 0, 0)).toBeNull();
  });

  it('preserves ordered hotspot entries', () => {
    expect(catalog.hotspotAt('home', 9, 2)?.entries).toEqual([
      { kind: 'rest', id: null },
      { kind: 'sleep', id: null },
      { kind: 'save', id: null },
    ]);
    expect(catalog.hotspotAt('square', 15, 12)?.entries).toEqual([
      { kind: 'activity', id: 'socialize' },
    ]);
  });

  it('preserves hotspot effects', () => {
    expect(catalog.hotspotAt('hotel', 21, 13)?.effects).toEqual(['flag petted_garden_cat']);
  });

  it('covers multi-tile hotspots', () => {
    expect(catalog.hotspotAt('home', 9, 2)?.id).toBe('bed');
    expect(catalog.hotspotAt('home', 10, 2)?.id).toBe('bed');
    expect(catalog.hotspotAt('home', 11, 2)).toBeNull();
    expect(catalog.hotspotAt('home', 9, 3)).toBeNull();
  });
});

describe('static collision', () => {
  it('marks authored solid tiles solid and paths walkable', () => {
    expect(catalog.isSolidAt('square', 0, 0)).toBe(true);
    expect(catalog.isWalkableAt('square', 1, 1)).toBe(true);
    expect(catalog.isWalkableAt('square', 11, 0)).toBe(true);
    expect(catalog.isWalkableAt('home', 5, 8)).toBe(true);
    expect(catalog.isSolidAt('beach', 0, 0)).toBe(true);
  });

  it('lets authored solid decor block walkable tiles', () => {
    // Square: clocktower decor at (8.5, 3.5) blocks tile (8, 3) whose tile is grass.
    expect(tileCharAt(map('square'), 8, 3)).toBe('g');
    expect(catalog.isSolidAt('square', 8, 3)).toBe(true);

    // Home: sofa decor at (1.4, 5) with h = 2 blocks (1, 4) and (1, 5).
    expect(tileCharAt(map('home'), 1, 4)).toBe('f');
    expect(catalog.isSolidAt('home', 1, 4)).toBe(true);
    expect(catalog.isSolidAt('home', 1, 5)).toBe(true);
    expect(catalog.isWalkableAt('home', 1, 3)).toBe(true);
    expect(catalog.isWalkableAt('home', 2, 4)).toBe(true);

    // Beach: boat decor at (10.5, 10) with h = 2 blocks sand tiles (10, 9) and (10, 10).
    expect(tileCharAt(map('beach'), 10, 9)).toBe('s');
    expect(catalog.isSolidAt('beach', 10, 9)).toBe(true);
    expect(catalog.isSolidAt('beach', 10, 10)).toBe(true);
    expect(catalog.isWalkableAt('beach', 10, 8)).toBe(true);
  });

  it('treats out-of-bounds cells as solid and outside the tile lookup', () => {
    expect(catalog.isSolidAt('home', -1, 0)).toBe(true);
    expect(catalog.isSolidAt('home', 12, 0)).toBe(true);
    expect(catalog.isSolidAt('home', 0, 9)).toBe(true);
    expect(catalog.tileAt('home', -1, 0)).toBeNull();
    expect(catalog.tileAt('home', 12, 0)).toBeNull();
  });

  it('exposes the authored tile char and its derived solidity', () => {
    expect(catalog.tileAt('square', 0, 0)).toEqual({ char: 't', solid: true });
    expect(catalog.tileAt('square', 1, 1)).toEqual({ char: 'g', solid: false });
    expect(catalog.tileAt('home', 5, 8)).toEqual({ char: 'd', solid: false });
    expect(isSolidCell(map('beach'), 0, 0)).toBe(true);
    expect(isWalkableCell(map('beach'), 7, 1)).toBe(true);
  });
});

describe('immutability', () => {
  const readOnly = <T extends object>(value: T): T => value;

  it('freezes the catalog and every map projection', () => {
    expect(Object.isFrozen(catalog)).toBe(true);
    expect(Object.isFrozen(catalog.mapIds)).toBe(true);
    expect(Object.isFrozen(catalog.maps)).toBe(true);

    for (const document of catalog.maps) {
      expect(Object.isFrozen(document)).toBe(true);
      expect(Object.isFrozen(document.rows)).toBe(true);
      expect(Object.isFrozen(document.solid)).toBe(true);
      for (const row of document.solid) expect(Object.isFrozen(row)).toBe(true);
      expect(Object.isFrozen(document.spawns)).toBe(true);
      expect(Object.isFrozen(document.anchors)).toBe(true);
      expect(Object.isFrozen(document.transitions)).toBe(true);
      expect(Object.isFrozen(document.hotspots)).toBe(true);
      for (const hotspot of document.hotspots) {
        expect(Object.isFrozen(hotspot)).toBe(true);
        expect(Object.isFrozen(hotspot.entries)).toBe(true);
      }
      for (const transition of document.transitions) {
        expect(Object.isFrozen(transition)).toBe(true);
      }
    }
  });

  it('rejects mutation of the projected data', () => {
    const document = map('home');
    expect(() => {
      (readOnly(document) as { id: string }).id = 'attic';
    }).toThrow(TypeError);
    expect(() => {
      (document.rows as string[])[0] = 'zzzzzzzzzzzz';
    }).toThrow(TypeError);
    expect(() => {
      (document.spawns as Record<string, { x: number; y: number }>).default = { x: 0, y: 0 };
    }).toThrow(TypeError);
    expect(() => {
      (catalog.mapIds as string[]).push('attic');
    }).toThrow(TypeError);

    expect(document.id).toBe('home');
    expect(document.rows[0]).toBe('bbbbbbbbbbbb');
    expect(document.spawns.default).toEqual({ x: 5, y: 6 });
    expect(catalog.mapIds).toHaveLength(11);
  });

  it('does not alias the authored input objects', () => {
    const raw = {
      id: 'copy',
      name: 'Copy',
      rows: ['pp'],
      spawns: { default: [1, 0] },
      anchors: { spot: [1, 0] },
      transitions: [],
      hotspots: [{ id: 'sign', label: 'Sign', x: 0, y: 0, w: 1, h: 1 }],
      ambient: [],
    };
    const built = createMapCatalog({ maps: [raw] });
    raw.rows[0] = 'bb';
    raw.spawns.default[0] = 0;
    (raw.hotspots[0] as { label: string }).label = 'Changed';

    expect(built.require('copy').rows[0]).toBe('pp');
    expect(built.require('copy').spawns.default).toEqual({ x: 1, y: 0 });
    expect(built.require('copy').hotspots[0]?.label).toBe('Sign');
  });
});

describe('unknown map policy', () => {
  it('reports absence for has/get and throws for required queries', () => {
    expect(catalog.has('atlantis')).toBe(false);
    expect(catalog.get('atlantis')).toBeUndefined();

    expect(() => catalog.require('atlantis')).toThrow(UnknownMapError);
    try {
      catalog.require('atlantis');
      throw new Error('expected require to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(UnknownMapError);
      const unknown = error as UnknownMapError;
      expect(unknown.mapId).toBe('atlantis');
      expect(unknown.available).toEqual([...AUTHORED_IDS]);
    }

    for (const query of [
      () => catalog.spawn('atlantis'),
      () => catalog.recoverySpawn('atlantis'),
      () => catalog.anchor('atlantis', 'fountain'),
      () => catalog.transitionAt('atlantis', 0, 0),
      () => catalog.hotspotAt('atlantis', 0, 0),
      () => catalog.tileAt('atlantis', 0, 0),
      () => catalog.isSolidAt('atlantis', 0, 0),
      () => catalog.isWalkableAt('atlantis', 0, 0),
    ]) {
      expect(query).toThrow(UnknownMapError);
    }
  });
});

describe('content validation', () => {
  const tiny = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: 'tiny',
    name: 'Tiny',
    rows: ['ppp', 'ppp'],
    spawns: { default: [1, 1] },
    ...overrides,
  });

  function issuesOf(build: () => unknown): readonly string[] {
    try {
      build();
    } catch (error) {
      expect(error).toBeInstanceOf(MapContentError);
      return (error as MapContentError).issues;
    }
    throw new Error('expected the catalog to reject the content');
  }

  it('rejects duplicate map IDs', () => {
    const issues = issuesOf(() => createMapCatalog({ maps: [tiny(), tiny()] }));
    expect(issues.join('\n')).toContain('duplicate map id "tiny"');
  });

  it('rejects spawn and anchor cells outside the map', () => {
    const issues = issuesOf(() =>
      createMapCatalog({
        maps: [
          tiny({
            spawns: { default: [1, 1], edge: [3, 1] },
            anchors: { hole: [0, -1] },
          }),
        ],
      }),
    );
    expect(issues.join('\n')).toContain('maps[0].spawns.edge: 3,1 is outside the 3x2 map');
    expect(issues.join('\n')).toContain('maps[0].anchors.hole: 0,-1 is outside the 3x2 map');
  });

  it('rejects malformed rows and rectangles', () => {
    const issues = issuesOf(() =>
      createMapCatalog({
        maps: [
          tiny({
            rows: ['ppp', 'pp'],
            hotspots: [{ id: 'sign', label: 'Sign', x: 2, y: 0, w: 2, h: 1 }],
          }),
        ],
      }),
    );
    const joined = issues.join('\n');
    expect(joined).toContain('maps[0].rows[1]: row length 2 differs from 3');
    expect(joined).toContain('maps[0].hotspots[0]: x + w = 4 exceeds width 3');
  });

  it('rejects dangling transition targets and spawn keys', () => {
    const missingTarget = issuesOf(() =>
      createMapCatalog({
        maps: [
          tiny({
            transitions: [{ x: 0, y: 0, w: 1, h: 1, to: 'nowhere', spawn: 'default' }],
          }),
        ],
      }),
    );
    expect(missingTarget.join('\n')).toContain('target map does not exist');

    const missingSpawn = issuesOf(() =>
      createMapCatalog({
        maps: [
          tiny({
            transitions: [{ x: 0, y: 0, w: 1, h: 1, to: 'other', spawn: 'side_door' }],
          }),
          { id: 'other', name: 'Other', rows: ['ppp', 'ppp'], spawns: { default: [0, 0] } },
        ],
      }),
    );
    expect(missingSpawn.join('\n')).toContain('target has no spawn "side_door"');
  });

  it('rejects unknown start maps, hotspot kinds and duplicate hotspot IDs', () => {
    expect(issuesOf(() => createMapCatalog({ maps: [tiny()], startMapId: 'nowhere' })).join('\n')).toContain(
      'startMapId: "nowhere" is not an authored map',
    );

    const badKind = issuesOf(() =>
      createMapCatalog({
        maps: [
          tiny({
            hotspots: [
              { id: 'sign', label: 'Sign', x: 0, y: 0, w: 1, h: 1, entries: [{ kind: 'teleport' }] },
            ],
          }),
        ],
      }),
    );
    expect(badKind.join('\n')).toContain('unknown hotspot entry kind "teleport"');

    const duplicateHotspot = issuesOf(() =>
      createMapCatalog({
        maps: [
          tiny({
            hotspots: [
              { id: 'sign', label: 'Sign', x: 0, y: 0, w: 1, h: 1 },
              { id: 'sign', label: 'Sign again', x: 1, y: 0, w: 1, h: 1 },
            ],
          }),
        ],
      }),
    );
    expect(duplicateHotspot.join('\n')).toContain('duplicate hotspot id "sign"');
  });

  it('reports every problem at once instead of the first', () => {
    const issues = issuesOf(() =>
      createMapCatalog({
        maps: [
          tiny({ rows: ['pp', 'pp'], spawns: { default: [5, 5] } }),
          tiny({ id: 'tiny2', spawns: { default: [-1, 0] } }),
        ],
      }),
    );
    expect(issues.length).toBeGreaterThanOrEqual(2);
  });
});

describe('authored map reachability', () => {
  it('connects all 11 authored maps from the start map through real transitions', () => {
    const seen = new Set<string>([START_MAP]);
    const queue = [START_MAP];
    while (queue.length > 0) {
      const current = queue.shift();
      if (current === undefined) break;
      for (const transition of catalog.require(current).transitions) {
        const target = transition.to;
        if (target === undefined) continue;
        const destination = catalog.require(target);
        // Every authored transition must name a spawn the destination defines.
        expect(destination.spawns?.[transition.spawn ?? 'default'], `${current} -> ${target}`).toBeDefined();
        if (!seen.has(target)) {
          seen.add(target);
          queue.push(target);
        }
      }
    }
    expect([...seen].sort()).toEqual([...AUTHORED_IDS].sort());
    expect(seen.size).toBe(11);
  });
});
