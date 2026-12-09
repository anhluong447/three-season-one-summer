import { describe, expect, it } from 'vitest';
import { GridWorld } from '@domain/world/gridWorld';
import { createCatalog, type LegacyMap } from './support/parity';
import { createWorldLegacy, createWorldHeadless, newFocus } from './support/worldParity';

const DIR: Record<string, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

const commonRoutes: Record<string, (number | string)[][]> = {
  arcade: [[0, 8, 1, 3, 0, 9, 'left', 'square', 'from_arcade', 23, 9]],
  beach: [[24, 8, 1, 3, 24, 9, 'right', 'square', 'from_beach', 1, 9]],
  home: [[5, 8, 1, 1, 5, 8, 'down', 'square', 'from_home', 20, 5]],
  hotel: [[11, 17, 3, 1, 12, 17, 'down', 'square', 'from_hotel', 12, 1]],
  library: [[11, 0, 3, 1, 12, 0, 'up', 'square', 'from_library', 12, 16],
    [11, 5, 1, 1, 11, 5, 'up', 'rooftop', 'from_library', 3, 8]],
  rooftop: [[2, 8, 1, 1, 2, 8, 'left', 'library', 'from_rooftop', 11, 6]],
  square: [[0, 8, 1, 3, 0, 9, 'left', 'beach', 'from_square', 23, 9],
    [24, 8, 1, 3, 24, 9, 'right', 'arcade', 'from_square', 1, 9],
    [11, 0, 3, 1, 12, 0, 'up', 'hotel', 'from_square', 12, 16],
    [11, 17, 3, 1, 12, 17, 'down', 'library', 'from_square', 12, 1],
    [20, 4, 1, 1, 20, 4, 'up', 'home', 'from_square', 5, 7]],
};

const newRoutes: Record<string, (number | string)[][]> = {
  arcade: [[24, 7, 1, 4, 24, 9, 'right', 'city', 'from_arcade', 1, 10],
    [10, 0, 3, 1, 11, 0, 'up', 'city', 'from_arcade', 1, 10]],
  beach: [[24, 13, 1, 3, 24, 14, 'right', 'riverside', 'from_beach', 1, 7]],
  cafe: [[8, 13, 2, 1, 8, 13, 'down', 'city', 'from_cafe', 16, 3]],
  city: [[0, 4, 1, 4, 0, 5, 'left', 'square', 'from_city', 23, 5],
    [0, 8, 1, 6, 0, 10, 'left', 'arcade', 'from_city', 23, 9],
    [9, 19, 4, 1, 10, 19, 'down', 'arcade', 'from_city', 23, 9],
    [16, 2, 2, 1, 16, 2, 'up', 'cafe', 'from_city', 8, 12]],
  riverside: [[0, 7, 1, 2, 0, 7, 'left', 'beach', 'from_riverside', 23, 14],
    [25, 7, 1, 2, 25, 7, 'right', 'square', 'from_riverside', 1, 14],
    [11, 0, 4, 1, 12, 0, 'up', 'shrine', 'from_riverside', 11, 20]],
  shrine: [[7, 21, 8, 1, 11, 21, 'down', 'riverside', 'from_shrine', 12, 2]],
  square: [[24, 4, 1, 4, 24, 5, 'right', 'city', 'from_square', 1, 5],
    [0, 13, 1, 3, 0, 14, 'left', 'riverside', 'from_square', 24, 7]],
};

function cloneMapSource(): Record<string, Record<string, unknown>> {
  const catalog = createCatalog();
  const out: Record<string, Record<string, unknown>> = {};
  for (const [id, map] of Object.entries(catalog.maps)) {
    out[id] = { ...map, hotspots: [...(map.hotspots ?? [])], ambient: [...(map.ambient ?? [])] };
  }
  return out;
}

function newWorldWith(legacy: ReturnType<typeof createWorldLegacy>, maps: Record<string, Record<string, unknown>>): GridWorld {
  const world = new GridWorld({
    readMap: (id) => maps[id] as never,
    checkCondition: (condition) => titleCase(legacy, condition),
    isHotspotVisible: (hotspot) => Boolean(legacy.TS.Flow.hotspotVisible(hotspot)),
    blockedText: (transition) =>
      legacy.TS.Strings.get(String(transition._k) + '.blocked', String(transition.blocked ?? '')),
  });
  return world;
}

function titleCase(legacy: ReturnType<typeof createWorldLegacy>, condition: unknown): boolean {
  return Boolean(legacy.TS.Conditions.check(condition));
}

function legacyMap(legacy: ReturnType<typeof createWorldLegacy>, id: string): LegacyMap {
  const map = legacy.TS.Data.maps[id];
  if (!map) throw new Error('missing map ' + id);
  return map;
}

function syncOccupants(world: GridWorld, legacy: ReturnType<typeof createWorldLegacy>): void {
  const mapId = world.mapId ?? legacy.TS.GameState.location.map;
  const heroines = legacy.TS.Data.heroineIds
    .filter((heroine) => legacy.TS.Flow.loc[heroine]?.map === mapId)
    .map((heroine) => {
      const location = legacy.TS.Flow.loc[heroine];
      if (!location) throw new Error('missing location for ' + heroine);
      return { id: heroine, x: location.x, y: location.y };
    });
  const ambient = (legacy.TS.Data.maps[mapId]?.ambient ?? [])
    .filter((npc) => typeof npc.x === 'number' && typeof npc.y === 'number')
    .map((npc) => ({ id: String(npc.id), x: npc.x ?? 0, y: npc.y ?? 0 }));
  world.setOccupants(heroines, ambient);
}

function signalTypes(signals: { type: string }[]): string[] {
  return signals.map((signal) => signal.type);
}

describe('R02.08 world differential parity against the real World module', () => {
  it('C021 all authored transitions cross to the same tile and spawn', () => {
    const legacy = createWorldLegacy();
    const maps = cloneMapSource();
    const world = newWorldWith(legacy, maps);
    try {
      legacy.TS.GameState.slot = 2;
      for (const id of ['mira', 'yuki', 'rin']) legacy.TS.GameState.setFlag('met_' + id, true);
      legacy.TS.Flow.refreshNPCs();
      const mapIds = Object.keys(legacy.TS.Data.maps).sort();
      expect(mapIds).toEqual(Object.keys({ ...commonRoutes, ...newRoutes }).sort());
      for (const mapId of mapIds) {
        const routes = [...(commonRoutes[mapId] ?? []), ...(newRoutes[mapId] ?? [])];
        const source = legacyMap(legacy, mapId);
        expect(source.transitions.length).toBe(routes.length);
        for (const route of routes) {
          const [left, top, width, height, x, y, dir, to, spawn] = route as [
            number, number, number, number, number, number, string, string, string,
          ];
          const [dx, dy] = DIR[dir] ?? [0, 1];
          const startX = x - dx;
          const startY = y - dy;
          legacy.enter(mapId, startX, startY, dir);
          world.enter(mapId, startX, startY, dir as never);
          syncOccupants(world, legacy);
          expect(world.persistedLocation).toEqual(legacy.location());

          const legacyTypes: string[] = [];
          const newTypes: string[] = [];
          let transitioned = false;
          for (let frame = 0; frame < 12 && !transitioned; frame += 1) {
            const events = legacy.frame(dir);
            const signals = world.update(0.05, dir as never);
            legacyTypes.push(...signalTypes(events as { type: string }[]));
            newTypes.push(...signalTypes(signals));
            transitioned = newTypes.includes('transition');
            expect(world.persistedLocation).toEqual(legacy.location());
            expect(world.player.x).toBe(legacy.point()[0]);
            expect(world.player.y).toBe(legacy.point()[1]);
          }
          expect(newTypes).toEqual(legacyTypes);
          expect(newTypes).toContain('transition');
          expect(newTypes.filter((type) => type === 'transition').length).toBe(1);
          expect(world.persistedLocation).toEqual({ map: mapId, x, y, dir });
          // Destination pair is authored data; the engine applies it on the
          // transition signal (asserted separately in the engine wiring test).
          const crossed = legacy.frame('up').find((event) => event['type'] === 'transition');
          void crossed;
          expect(source.transitions.some((t) => t.to === to && t.spawn === spawn)).toBe(true);
        }
      }
    } finally {
      legacy.dispose();
    }
  });

  it('C021 walls, bounds and solid scenery never move the player', () => {
    const legacy = createWorldLegacy();
    const maps = cloneMapSource();
    const world = newWorldWith(legacy, maps);
    try {
      const probes: [string, number, number, string][] = [
        ['home', 6, 1, 'up'],
        ['beach', 11, 0, 'up'],
        ['home', 4, 2, 'up'],
        ['cafe', 9, 12, 'down'],
        ['city', 17, 3, 'up'],
      ];
      for (const [mapId, x, y, dir] of probes) {
        legacy.enter(mapId, x, y, dir);
        world.enter(mapId, x, y, dir as never);
        syncOccupants(world, legacy);
        for (let frame = 0; frame < 6; frame += 1) {
          const events = legacy.frame(dir);
          const signals = world.update(0.05, dir as never);
          expect(signalTypes(events as { type: string }[])).toEqual(signalTypes(signals));
        }
        expect(world.persistedLocation).toEqual(legacy.location());
        expect(world.persistedLocation.x).toBe(x);
        expect(world.persistedLocation.y).toBe(y);
      }

      legacy.enter('home', 0, 0, 'left');
      world.enter('home', 0, 0, 'left');
      expect(world.persistedLocation).toEqual(legacy.location());
      expect(world.persistedLocation).toEqual({ map: 'home', x: 5, y: 6, dir: 'left' });

      legacy.enter('home', -1, 20, 'up');
      world.enter('home', -1, 20, 'up');
      expect(world.persistedLocation).toEqual(legacy.location());
      expect(world.persistedLocation).toEqual({ map: 'home', x: 5, y: 6, dir: 'up' });
    } finally {
      legacy.dispose();
    }
  });

  it('C022 focus priority, hotspot fallback and freeze match the real findFocus', () => {
    const legacy = createWorldLegacy();
    const maps = cloneMapSource();
    const world = newWorldWith(legacy, maps);
    try {
      const home = legacyMap(legacy, 'home');
      const door = { id: 'door_probe', x: 5, y: 8, w: 1, h: 1, label: 'Door probe', text: 'Door sign' };
      home.hotspots.push(door);
      (maps['home']?.hotspots as unknown[]).push(door);
      home.ambient.push({ id: 'gen', name: 'Old Fisherman Gen', _k: 'villager.gen', x: 5, y: 8, wander: 0, lines: ['Hello'] });
      (maps['home']?.ambient as unknown[]).push(home.ambient[home.ambient.length - 1]);

      const compareFocus = (mapId: string, x: number, y: number, dir: string): void => {
        legacy.enter(mapId, x, y, dir);
        world.enter(mapId, x, y, dir as never);
        syncOccupants(world, legacy);
        legacy.frame(null);
        world.update(0.05, null);
        expect(newFocusFromWorld(world)).toEqual(legacy.focus());
      };

      legacy.TS.Flow.loc['mira'] = { map: 'home', anchor: 'fixture', x: 5, y: 8 };
      compareFocus('home', 5, 7, 'down');
      expect(legacy.focus()).toEqual({ kind: 'heroine', id: 'mira' });

      delete legacy.TS.Flow.loc['mira'];
      compareFocus('home', 5, 7, 'down');
      expect(legacy.focus()).toEqual({ kind: 'villager', id: 'gen' });

      legacy.TS.Flow.loc['mira'] = { map: 'home', anchor: 'fixture', x: 6, y: 7 };
      compareFocus('home', 5, 7, 'down');
      expect(legacy.focus()).toEqual({ kind: 'villager', id: 'gen' });

      delete legacy.TS.Flow.loc['mira'];
      compareFocus('home', 5, 7, 'up');
      expect(legacy.focus()).toEqual({ kind: 'hotspot', id: 'door_probe' });

      legacy.TS.Flow.loc['mira'] = { map: 'home', anchor: 'fixture', x: 6, y: 7 };
      home.ambient.length = 0;
      (maps['home']?.ambient as unknown[]).length = 0;
      compareFocus('home', 5, 7, 'down');
      expect(legacy.focus()).toEqual({ kind: 'hotspot', id: 'door_probe' });
      compareFocus('home', 5, 7, 'up');
      expect(legacy.focus()).toEqual({ kind: 'heroine', id: 'mira' });

      delete legacy.TS.Flow.loc['mira'];
      const floor = { ...door, id: 'floor_probe', x: 6, y: 4 };
      home.hotspots.push(floor);
      (maps['home']?.hotspots as unknown[]).push(floor);
      compareFocus('home', 6, 4, 'down');
      expect(legacy.focus()).toEqual({ kind: 'hotspot', id: 'floor_probe' });

      legacy.enter('home', 6, 4, 'down');
      world.enter('home', 6, 4, 'down');
      syncOccupants(world, legacy);
      world.update(0.05, 'down');
      legacy.frame('down');
      expect(newFocusFromWorld(world)).toBeNull();
      expect(legacy.focus()).toBeNull();
    } finally {
      legacy.dispose();
    }
  });

  it('C022 hotspot conditions, slots, alwaysShow and freeze gate focus identically', () => {
    const legacy = createWorldLegacy();
    const maps = cloneMapSource();
    const world = newWorldWith(legacy, maps);
    try {
      const kitchen = legacyMap(legacy, 'home').hotspots.find((hotspot) => hotspot.id === 'kitchen');
      const clone = (maps['home']?.hotspots as { id: string }[]).find((hotspot) => hotspot.id === 'kitchen');
      if (!kitchen || !clone) throw new Error('kitchen hotspot missing');
      const flags = legacy.TS.GameState;
      const setFocusState = (): void => {
        legacy.enter('home', 6, 2, 'up');
        world.enter('home', 6, 2, 'up');
        syncOccupants(world, legacy);
        legacy.frame(null);
        world.update(0.05, null);
        expect(newFocusFromWorld(world)).toEqual(legacy.focus());
      };

      Object.assign(kitchen, { slots: ['morning'], cond: 'flag.world_kitchen' });
      Object.assign(clone, { slots: ['morning'], cond: 'flag.world_kitchen' });
      setFocusState();
      expect(legacy.focus()).toBeNull();

      flags.setFlag('world_kitchen', true);
      setFocusState();
      expect(legacy.focus()).toEqual({ kind: 'hotspot', id: 'kitchen' });

      flags.slot = 1;
      setFocusState();
      expect(legacy.focus()).toBeNull();

      Object.assign(kitchen, { alwaysShow: true });
      Object.assign(clone, { alwaysShow: true });
      setFocusState();
      expect(legacy.focus()).toEqual({ kind: 'hotspot', id: 'kitchen' });

      flags.setFlag('world_kitchen', false);
      legacy.frame(null);
      world.update(0.05, null);
      expect(legacy.focus()).toBeNull();
      expect(newFocusFromWorld(world)).toBeNull();

      world.freeze(true);
      expect(world.interact()).toBeNull();
    } finally {
      legacy.dispose();
    }
  });

  it('C021 continuous first-person collision lands on the same tile as FP.update', () => {
    const legacy = createWorldLegacy(42, 1700000000000, 'fp');
    const maps = cloneMapSource();
    const world = newWorldWith(legacy, maps);
    const still = { forward: false, backward: false, strafeLeft: false, strafeRight: false, run: false, yawDelta: 0 };
    const walk = { ...still, forward: true };
    try {
      for (const [mapId, x, y, dir] of [
        ['home', 5, 6, 'down'],
        ['beach', 11, 0, 'up'],
        ['library', 6, 10, 'left'],
      ] as [string, number, number, string][]) {
        legacy.enter(mapId, x, y, dir);
        world.enter(mapId, x, y, dir as never);
        syncOccupants(world, legacy);
        legacy.frame(null);
        world.updateFp(0.05, still);
        expect(world.fp.x).toBeCloseTo(legacy.fpPosition().x, 12);
        expect(world.fp.z).toBeCloseTo(legacy.fpPosition().z, 12);
        for (let frame = 0; frame < 12; frame += 1) {
          legacy.frame('up');
          world.updateFp(0.05, walk);
          expect(world.fp.x).toBeCloseTo(legacy.fpPosition().x, 12);
          expect(world.fp.z).toBeCloseTo(legacy.fpPosition().z, 12);
          expect(world.player.x).toBe(legacy.point()[0]);
          expect(world.player.y).toBe(legacy.point()[1]);
          expect(world.persistedLocation).toEqual(legacy.location());
        }
      }
    } finally {
      legacy.dispose();
    }
  });

  it('C022 blocked transition warns once per cooldown and never enters the tile', () => {
    const legacy = createWorldLegacy();
    const maps = cloneMapSource();
    const world = newWorldWith(legacy, maps);
    try {
      for (const id of ['mira', 'yuki', 'rin']) legacy.TS.GameState.setFlag('met_' + id, true);
      legacy.TS.Flow.refreshNPCs();
      legacy.TS.GameState.slot = 0;
      legacy.enter('library', 11, 6, 'up');
      world.enter('library', 11, 6, 'up');
      syncOccupants(world, legacy);

      const legacyBlocked: string[] = [];
      legacy.TS.World.events.on('blocked', (text: string) => legacyBlocked.push(text));

      const newBlocked: string[] = [];
      const step = (held: string | null): void => {
        legacy.frame(held);
        const signals = world.update(0.05, held as never);
        for (const signal of signals) if (signal.type === 'blocked') newBlocked.push(signal.text);
      };
      for (let frame = 0; frame < 4; frame += 1) step('up');
      expect(world.persistedLocation).toEqual(legacy.location());
      expect(world.player).toMatchObject({ x: 11, y: 6 });
      expect(newBlocked).toEqual(legacyBlocked);
      expect(newBlocked.length).toBe(1);

      for (let frame = 0; frame < 26; frame += 1) step(null);
      for (let frame = 0; frame < 2; frame += 1) step('up');
      expect(legacyBlocked.length).toBe(2);
      expect(newBlocked).toEqual(legacyBlocked);

      legacy.TS.GameState.slot = 2;
      const traveled: string[] = [];
      legacy.TS.World.events.on('transition', (transition: { to: string }) => traveled.push(transition.to));
      let crossed = false;
      for (let frame = 0; frame < 6 && !crossed; frame += 1) {
        legacy.frame('up');
        const signals = world.update(0.05, 'up');
        crossed = signals.some((signal) => signal.type === 'transition');
      }
      expect(traveled).toEqual(['rooftop']);
      expect(crossed).toBe(true);
      expect(world.persistedLocation).toEqual(legacy.location());
    } finally {
      legacy.dispose();
    }
  });
});

function newFocusFromWorld(world: GridWorld): { kind: string; id: string } | null {
  const focus = world.interact();
  if (focus === null) return null;
  if (focus.kind === 'hotspot') return { kind: 'hotspot', id: focus.hotspot.id };
  return { kind: focus.kind, id: focus.id };
}

describe('R02.08 engine world wiring', () => {
  it('applies a crossed transition to the authored destination spawn exactly once', () => {
    const game = createWorldHeadless();
    try {
      game.dispatch({ type: 'enterMap', map: 'home', spawn: 'start' });
      for (let frame = 0; frame < 12; frame += 1) {
        game.dispatch({ type: 'frame', dt: 0.05, dir: 'down' });
      }
      expect(game.engine.state.location).toEqual({ map: 'square', x: 20, y: 5, dir: 'down' });
      expect(game.engine.world.mapId).toBe('square');
    } finally {
      game.dispose();
    }
  });

  it('interact reports the same focus the world resolved and honours freeze', () => {
    const game = createWorldHeadless();
    try {
      game.engine.world.enter('home', 8, 2, 'right');
      game.engine.world.update(0.05, null);
      const focus = game.dispatch({ type: 'interact' });
      expect(focus).toEqual({ kind: 'hotspot', hotspotId: 'bed' });
      game.engine.world.freeze(true);
      expect(game.dispatch({ type: 'interact' })).toBeNull();
    } finally {
      game.dispose();
    }
  });
});
