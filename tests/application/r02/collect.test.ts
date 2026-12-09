import { describe, expect, it } from 'vitest';
import { HeadlessGame } from '@application/game/headlessGame';
import { CollectService, photoSubject, recordPhoto, removePhoto, PHOTO_LIMIT } from '@domain/world/collect';
import { createCatalog, stableJson } from './support/parity';
import { createCollectLegacy } from './support/collectParity';

function newGame(): HeadlessGame {
  const game = new HeadlessGame(createCatalog(), { now: () => 1700000000000, capture: () => 'data:image/jpeg;base64,AAAA' });
  game.dispatch({ type: 'newGame', name: 'Collector', seed: 42 });
  return game;
}

function snapshot(game: HeadlessGame): Record<string, unknown> {
  const state = game.getState();
  return {
    collected: state.collected,
    flags: state.flags,
    money: state.money,
    inventory: state.inventory,
    stats: state.stats,
    gifts: state.knowledge.gifts,
  };
}

describe('R02.09 collectibles differential parity (C023)', () => {
  it('visibility, every pickup, thresholds, inventory, preferences and the full-set bonus', () => {
    const legacy = createCollectLegacy();
    const game = newGame();
    try {
      const state = game.engine.state;
      const service = game.engine.collect;
      const data = legacy.TS.Data.collectibles as { items: { id: string }[] };
      for (const mapId of Object.keys(legacy.TS.Data.maps)) {
        expect(service.visible({ collected: state.collected, flags: state.flags }, mapId, (condition) => game.engine.checkCondition(condition)).map((item) => item.id)).toEqual(
          legacy.visible(mapId),
        );
      }
      state.slot = 3;
      legacy.TS.GameState.slot = 3;
      expect(service.visible({ collected: state.collected, flags: state.flags }, 'rooftop', (condition) => game.engine.checkCondition(condition)).map((item) => item.id)).toEqual(
        legacy.visible('rooftop'),
      );
      state.slot = 0;
      legacy.TS.GameState.slot = 0;
      const forecast = state.forecast[state.day];
      state.forecast[state.day] = 'rain';
      legacy.TS.GameState.forecast[state.day] = 'rain';
      expect(service.visible({ collected: state.collected, flags: state.flags }, 'hotel', (condition) => game.engine.checkCondition(condition)).map((item) => item.id)).toEqual(
        legacy.visible('hotel'),
      );
      state.forecast[state.day] = forecast ?? 'sunny';

      expect(data.items.length).toBe(23);
      for (const record of data.items) {
        const item = service.item(record.id);
        if (!item) throw new Error('missing item ' + record.id);
        legacy.pickup(record.id);
        const outcome = service.pickup(
          { collected: state.collected, flags: state.flags },
          item,
          state.day,
          state.slot,
        );
        expect(outcome.accepted).toBe(true);
        for (const reward of outcome.rewards) game.engine.runEffects(reward.effects);
        if (outcome.completedSetBonus) game.engine.addMoney(100);
        expect(stableJson(snapshot(game))).toBe(
          stableJson({
            collected: legacy.TS.GameState.collected,
            flags: legacy.TS.GameState.flags,
            money: legacy.TS.GameState.money,
            inventory: legacy.TS.GameState.inventory,
            stats: legacy.TS.GameState.stats,
            gifts: legacy.TS.GameState.knowledge.gifts,
          }),
        );
        // The lower-level duplicate guard is independent of visibility.
        expect(
          service.pickup(
            { collected: state.collected, flags: state.flags },
            item,
            state.day,
            state.slot,
          ).accepted,
        ).toBe(false);
      }
      expect(service.owned({ collected: state.collected, flags: state.flags })).toBe(23);
      expect(state.flags['cset_all']).toBe(true);

      const save = JSON.stringify(snapshot(game));
      const restored = newGame();
      try {
        const payload = JSON.parse(save) as { collected: Record<string, unknown> };
        restored.engine.state.collected = payload.collected;
        const first = restored.engine.collect.item('shell_1');
        if (!first) throw new Error('missing shell_1');
        expect(
          restored.engine.collect.pickup(
            { collected: restored.engine.state.collected, flags: restored.engine.state.flags },
            first,
            restored.engine.state.day,
            restored.engine.state.slot,
          ).accepted,
        ).toBe(false);
      } finally {
        restored.dispose();
      }
    } finally {
      legacy.dispose();
      game.dispose();
    }
  });

  it('pickup radius, freeze and slot gates follow the legacy contract', () => {
    const game = newGame();
    try {
      const engine = game.engine;
      engine.enterMap('rooftop', 'default');
      engine.world.update(0.05, null);
      const star = engine.collect.item('star_1');
      if (!star) throw new Error('missing star_1');
      engine.world.enter('rooftop', star.x ?? 0, star.y ?? 0, 'down');
      engine.world.freeze(true);
      engine.frame(0.05, null);
      expect(engine.state.collected[star.id]).toBeUndefined();
      engine.world.freeze(false);
      engine.world.update(0.05, null);
      // Collect runs at frame start; the state below is read through a frame.
      engine.frame(0.05, null);
      expect(engine.state.collected[star.id]).toBeUndefined();
      engine.state.slot = 3;
      engine.frame(0.05, null);
      expect(engine.state.collected[star.id]).toEqual({ day: 1, slot: 3 });
      engine.frame(0.05, null);
      expect(engine.state.collected[star.id]).toEqual({ day: 1, slot: 3 });
    } finally {
      game.dispose();
    }
  });
});

describe('R02.09 photo metadata and capture port (C024)', () => {
  it('subject selection uses nearest heroine in range and the FP cone', () => {
    const heroines = [
      { id: 'mira', x: 5, y: 4 },
      { id: 'yuki', x: 5, y: 3 },
    ];
    expect(photoSubject({ heroines, player: { x: 5, y: 6 }, firstPerson: null })).toBe('mira');
    expect(photoSubject({ heroines: [{ id: 'mira', x: 20, y: 20 }], player: { x: 5, y: 6 }, firstPerson: null })).toBeNull();
    expect(
      photoSubject({
        heroines: [{ id: 'mira', x: 5, y: 3 }],
        player: { x: 5, y: 6 },
        firstPerson: { x: 5.5, z: 6.5, yaw: 0 },
      }),
    ).toBe('mira');
    expect(
      photoSubject({
        heroines: [{ id: 'mira', x: 5, y: 3 }],
        player: { x: 5, y: 6 },
        firstPerson: { x: 5.5, z: 6.5, yaw: Math.PI },
      }),
    ).toBeNull();
  });

  it('recordPhoto keeps legacy metadata, caps the album and reports the day flag once', () => {
    const state: { photos: { id: string }[]; flags: Record<string, boolean | number | string> } = {
      photos: [],
      flags: {},
    };
    const first = recordPhoto({
      state,
      mapId: 'home',
      place: 'Your Room',
      who: 'mira',
      image: 'data:image/jpeg;base64,AAAA',
      day: 2,
      slot: 1,
      now: 1700000000123,
    });
    expect(first.photo).toEqual({
      id: '123-0',
      day: 2,
      slot: 1,
      map: 'home',
      place: 'Your Room',
      who: 'mira',
      img: 'data:image/jpeg;base64,AAAA',
    });
    expect(first.firstOfDay).toBe(true);
    const second = recordPhoto({
      state,
      mapId: 'home',
      place: 'Your Room',
      who: 'mira',
      image: 'x',
      day: 2,
      slot: 1,
      now: 1700000000123,
    });
    expect(second.firstOfDay).toBe(false);
    for (let index = 0; index < PHOTO_LIMIT + 5; index += 1) {
      recordPhoto({ state, mapId: 'home', place: 'Your Room', who: null, image: 'x', day: 2, slot: 1, now: 1 });
    }
    expect(state.photos.length).toBe(PHOTO_LIMIT);
    const id = state.photos[0]?.id;
    if (id === undefined) throw new Error('album empty');
    expect(removePhoto(state, id)).toBe(true);
    expect(removePhoto(state, id)).toBe(false);
  });

  it('photo ids separate the stamp from the counter and survive clock edges', () => {
    const state: { photos: { id: string }[]; flags: Record<string, boolean | number | string> } = {
      photos: [],
      flags: {},
    };
    // `12` + `3` and `1` + `23` used to produce the same id.
    const a = recordPhoto({
      state,
      mapId: 'home',
      place: 'Your Room',
      who: null,
      image: 'x',
      day: 2,
      slot: 1,
      now: 12,
    });
    const b = recordPhoto({
      state,
      mapId: 'home',
      place: 'Your Room',
      who: null,
      image: 'x',
      day: 2,
      slot: 1,
      now: 1,
    });
    expect(a.photo.id).not.toBe(b.photo.id);
    expect(a.photo.id).toBe('12-0');
    expect(b.photo.id).toBe('1-1');

    // A non-finite or full-period clock stamp cannot collide or name a NaN id.
    const c = recordPhoto({
      state,
      mapId: 'home',
      place: 'Your Room',
      who: null,
      image: 'x',
      day: 2,
      slot: 1,
      now: 1_000_000_000,
    });
    const d = recordPhoto({
      state,
      mapId: 'home',
      place: 'Your Room',
      who: null,
      image: 'x',
      day: 2,
      slot: 1,
      now: Number.NaN,
    });
    expect(c.photo.id).toBe('0-2');
    expect(d.photo.id).toBe('0-3');
    expect(new Set(state.photos.map((photo) => photo.id)).size).toBe(state.photos.length);
    expect(state.photos.every((photo) => !photo.id.includes('NaN'))).toBe(true);
  });

  it('engine capture failure saves nothing; success writes one album record', () => {
    const catalog = createCatalog();
    let image: string | null = null;
    const game = new HeadlessGame(catalog, {
      now: () => 1700000000000,
      capture: () => image,
    });
    try {
      game.dispatch({ type: 'newGame', name: 'Photo', seed: 42 });
      game.dispatch({ type: 'setFirstPerson', active: false });
      expect(game.dispatch({ type: 'photo' })).toBe(false);
      expect(game.getState().photos.length).toBe(0);

      image = 'data:image/jpeg;base64,BBBB';
      game.engine.world.setOccupants([{ id: 'mira', x: 5, y: 5 }], []);
      expect(game.dispatch({ type: 'photo' })).toBe(true);
      const photos = game.getState().photos as { who: string | null }[];
      expect(photos.length).toBe(1);
      expect(photos[0]?.who).toBe('mira');
      expect(game.getState().flags['photo_mira_1']).toBe(true);
      const firstAffection = game.getState().affection['mira'];
      game.dispatch({ type: 'photo' });
      expect(game.getState().affection['mira']).toBe(firstAffection);
      expect(game.getState().photos.length).toBe(2);
    } finally {
      game.dispose();
    }
  });
});
