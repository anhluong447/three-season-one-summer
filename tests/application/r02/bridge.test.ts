import { describe, expect, it } from 'vitest';
import { createGame } from '@application/session/createGame';
import { EngineRuntime } from '@application/game/engineRuntime';
import { createMemoryStorage } from '@application/save/saveStore';
import { LEGACY_ACTIONS, createLegacyUiBridge } from '@presentation/legacy/uiBridge';
import { createCatalog } from './support/parity';

function setup(): {
  runtime: EngineRuntime;
  session: ReturnType<typeof createGame>;
  bridge: ReturnType<typeof createLegacyUiBridge>;
} {
  const catalog = createCatalog();
  const runtime = new EngineRuntime({
    catalog,
    now: () => 1700000000000,
    storage: createMemoryStorage(),
    capture: () => 'data:image/jpeg;base64,AAAA',
  });
  const session = createGame({ runtime, sessionId: 'bridge-test' });
  const bridge = createLegacyUiBridge({ session });
  return { runtime, session, bridge };
}

function settleIntro(bridge: ReturnType<typeof createLegacyUiBridge>): void {
  for (let step = 0; step < 100; step += 1) {
    if (bridge.viewState().phase === 'exploration') return;
    bridge.dispatch('dialogue.advance');
  }
  throw new Error('intro did not settle');
}

describe('R02.11 MVI legacy bridge (C034/C035)', () => {
  it('classifies every audited legacy action and keeps one writer per command', () => {
    const { bridge, session } = setup();
    try {
      let revision = session.getSnapshot()?.revision ?? 0;
      for (const [action, spec] of Object.entries(LEGACY_ACTIONS)) {
        if (spec.className === 'READ' || spec.className === 'VISUAL_ONLY' || spec.className === 'DEFERRED') {
          const result = bridge.dispatch(action);
          expect(result.className).toBe(spec.className);
          expect(result.dispatched).toBe(false);
          expect(session.getSnapshot()?.revision ?? 0).toBe(revision);
        }
      }

      const started = bridge.dispatch('title.newGame', { name: 'Bridge', seed: 42 });
      expect(started.result?.status).toBe('accepted');
      expect(bridge.viewState().phase).toBe('dialogue');
      expect(bridge.viewState().inputBlocked).toBe(true);
      expect(bridge.viewState().dialogue).toMatchObject({ kind: 'intro' });
      expect(bridge.viewState().dialogue?.view?.type).toBe('line');
      expect(bridge.viewState().minigame).toBeNull();
      expect(bridge.viewState().world?.mapId).toBe('home');
      expect(bridge.dispatch('world.move', { dir: 'down' }).reason).toBe('modal');
      const modalRevision = session.getSnapshot()?.revision ?? 0;
      expect(bridge.dispatch('album.remove', { id: 'none' }).reason).toBe('wrong-phase');
      expect(session.getSnapshot()?.revision ?? 0).toBe(modalRevision);
      settleIntro(bridge);
      expect(bridge.viewState().phase).toBe('exploration');
      expect(bridge.viewState().inputBlocked).toBe(false);
      expect(bridge.viewState().dialogue).toBeNull();

      revision = session.getSnapshot()?.revision ?? 0;
      for (let frame = 0; frame < 5; frame += 1) {
        expect(bridge.dispatch('world.move', { dir: 'up', dt: 0.05 }).result?.status).toBe('accepted');
      }
      expect(session.getSnapshot()?.location).toMatchObject({ map: 'home', y: 5 });
      expect(session.getSnapshot()?.revision ?? 0).toBeGreaterThan(revision + 4);

      const talk = bridge.dispatch('talk.start', { heroineId: 'nobody' });
      expect(talk.result?.status).toBe('rejected');
      expect(talk.result?.reason).toBe('unknown-heroine');

      const before = session.getSnapshot()?.revision;
      bridge.dispatch('settings.lang', { lang: 'vi' });
      expect(session.getSnapshot()?.revision).toBe(before);

      const photo = bridge.dispatch('world.photo');
      expect(photo.result?.status).toBe('accepted');
      expect(photo.result?.events.map((event) => event.type)).toEqual(['photoSaved']);
      const saved = photo.result?.events[0];
      if (saved === undefined || saved.type !== 'photoSaved') throw new Error('no photo');
      expect(bridge.dispatch('album.remove', { id: 'missing' }).reason).toBe('unknown-photo');

      const removed = bridge.dispatch('album.remove', { id: saved.photoId });
      expect(removed.result?.status).toBe('accepted');
      expect(removed.result?.events).toEqual([
        { type: 'photoRemoved', photoId: saved.photoId },
      ]);
      expect(session.getSnapshot()?.photos).toEqual([]);

      const freePickup = bridge.dispatch('collectible.pickup', { collectibleId: 'shell_1' });
      expect(freePickup.result?.status).toBe('rejected');
      expect(freePickup.result?.reason).toBe('not-present');

      expect(
        bridge.dispatch('world.enter', { mapId: 'beach', spawn: 'default' }).result?.reason,
      ).toBe('unreachable-map');
      expect(
        bridge.dispatch('world.enter', { mapId: 'square', spawn: 'from_home' }).result?.status,
      ).toBe('accepted');
      expect(
        bridge.dispatch('world.enter', { mapId: 'beach', spawn: 'from_square' }).result?.status,
      ).toBe('accepted');
      expect(session.getSnapshot()?.location.map).toBe('beach');
      // Visible but far: the authored position gates the pickup.
      expect(
        bridge.dispatch('collectible.pickup', { collectibleId: 'shell_1' }).result?.reason,
      ).toBe('not-present');
      const walk = (dir: string, count: number): void => {
        for (let index = 0; index < count; index += 1) {
          expect(bridge.dispatch('world.move', { dir, dt: 0.01 }).result?.status).toBe('accepted');
          expect(bridge.dispatch('world.move', { dt: 1 }).result?.status).toBe('accepted');
        }
      };
      // Beach from_square (23,9) -> shell_1's tile (9,10), around decor/NPCs.
      walk('down', 5);
      walk('left', 9);
      walk('up', 4);
      walk('left', 3);
      walk('down', 1);
      walk('left', 2);
      walk('up', 1);
      expect(
        bridge.dispatch('collectible.pickup', { collectibleId: 'shell_1' }).result?.status,
      ).toBe('accepted');
      expect(session.getSnapshot()?.collected['shell_1']).toBeDefined();
      expect(
        bridge.dispatch('world.interact', { kind: 'hotspot', hotspotId: 'track_start' }).result
          ?.reason,
      ).toBe('not-present');
      expect(
        bridge.dispatch('world.interact', { kind: 'villager', villagerId: 'sora' }).result?.reason,
      ).toBe('not-present');
      expect(
        bridge.dispatch('world.interact', { kind: 'heroine', heroineId: 'mira' }).result?.reason,
      ).toBe('not-present');
      expect(bridge.dispatch('world.interact', { kind: 'heroine', heroineId: 'nobody' }).reason).toBe(
        'unknown-heroine',
      );
      expect(
        bridge.dispatch('world.interact', { kind: 'villager', villagerId: 'nobody' }).reason,
      ).toBe('unknown-villager');
      expect(bridge.dispatch('world.interact', { hotspotId: 'nope' }).reason).toBe(
        'unknown-hotspot',
      );
    } finally {
      bridge.dispose();
      session.dispose();
    }
  });

  it('snapshots are frozen copies and cannot be used to write state', () => {
    const { bridge, session } = setup();
    try {
      bridge.dispatch('title.newGame', { name: 'Frozen', seed: 42 });
      settleIntro(bridge);
      const snapshot = session.getSnapshot();
      expect(snapshot).not.toBeNull();
      if (!snapshot) return;
      expect(Object.isFrozen(snapshot)).toBe(true);
      const projection = session.projection();
      expect(Object.isFrozen(projection)).toBe(true);
      expect(Object.isFrozen(projection?.world)).toBe(true);
      const money = snapshot.money;
      expect(() => {
        (snapshot as unknown as { money: number }).money = money + 100;
      }).toThrow(TypeError);
      expect(session.getSnapshot()?.money).toBe(money);
      expect(bridge.viewState().money).toBe(money);
    } finally {
      bridge.dispose();
      session.dispose();
    }
  });

  it('binds one subscription, survives repeated connect and releases on dispose', () => {
    const { bridge, session } = setup();
    try {
      const updates: number[] = [];
      bridge.subscribe((snapshot) => updates.push(snapshot?.revision ?? -1));
      bridge.connect();
      bridge.connect();
      bridge.dispatch('title.newGame', { name: 'Lifecycle', seed: 42 });
      settleIntro(bridge);
      const count = updates.length;
      expect(count).toBeGreaterThan(0);
      expect(new Set(updates).size).toBe(count);

      bridge.dispose();
      expect(bridge.disposed).toBe(true);
      bridge.dispose();
      const after = updates.length;
      expect(bridge.dispatch('advanceDialogue').dispatched).toBe(false);
      expect(bridge.dispatch('advanceDialogue').reason).toBe('disposed');
      expect(updates.length).toBe(after);
      expect(session.getSnapshot()?.phase).toBe('exploration');
    } finally {
      bridge.dispose();
      session.dispose();
    }
  });

  it('save/load through the bridge uses the session store and keeps title flow', () => {
    const { bridge, session } = setup();
    try {
      bridge.dispatch('title.newGame', { name: 'Saver', seed: 42 });
      settleIntro(bridge);
      expect(bridge.saveList().map((entry) => entry.slot)).toEqual(['auto', 1, 2, 3]);
      expect(bridge.saveList().every((entry) => entry.exists === false)).toBe(true);
      expect(bridge.dispatch('save.write', { slot: 1 }).result?.status).toBe('accepted');
      const list = bridge.dispatch('save.list');
      expect(list.className).toBe('READ');
      expect(list.dispatched).toBe(false);
      expect(bridge.saveList().find((entry) => entry.slot === 1)?.exists).toBe(true);
      expect(bridge.dispatch('save.write', { slot: 2 }).result?.status).toBe('accepted');
      expect(bridge.dispatch('save.load', { slot: 1 }).result?.status).toBe('accepted');
      expect(session.getSnapshot()?.playerName).toBe('Saver');
      expect(bridge.dispatch('save.write', { slot: 9 }).reason).toBe('invalid-payload');
      expect(bridge.dispatch('title.load', { slot: 'auto' }).result?.status).toBe('rejected');

      // Return to title keeps the saves and allows Continue on the newest one.
      const returned = bridge.dispatch('title.toTitle');
      expect(returned.result?.status).toBe('accepted');
      expect(returned.result?.events).toEqual([{ type: 'returnedToTitle' }]);
      expect(bridge.viewState().phase).toBe('title');
      expect(session.getSnapshot()).toBeNull();
      expect(bridge.saveList().filter((entry) => entry.exists).length).toBe(2);

      const continued = bridge.dispatch('title.continue');
      expect(continued.result?.status).toBe('accepted');
      expect(bridge.viewState().phase).not.toBe('title');
      expect(session.getSnapshot()?.playerName).toBe('Saver');
    } finally {
      bridge.dispose();
      session.dispose();
    }
  });

  it('refuses malformed facade payloads and drives first-person input', () => {
    const { bridge, session } = setup();
    try {
      bridge.dispatch('title.newGame', { name: 'Walker', seed: 42 });
      settleIntro(bridge);
      const revision = session.getSnapshot()?.revision;

      const malformed: readonly (readonly [string, unknown])[] = [
        ['title.newGame', null],
        ['world.move', null],
        ['world.fpMove', null],
        ['world.fpMove', []],
        ['dialogue.choose', { index: 'one' }],
        ['world.interact', null],
        ['world.appointment', null],
      ];
      for (const [action, payload] of malformed) {
        const refused = bridge.dispatch(action, payload as never);
        expect(refused.dispatched, action).toBe(false);
        expect(refused.reason, action).toBe('invalid-payload');
      }
      expect(session.getSnapshot()?.revision).toBe(revision);

      expect(bridge.dispatch('world.fpMode', { active: true }).result?.status).toBe('accepted');
      expect(bridge.viewState().world?.firstPerson).toBe(true);
      expect(bridge.viewState().world?.fp).not.toBeNull();
      const moved = bridge.dispatch('world.fpMove', {
        dt: 0.1,
        forward: true,
        run: true,
        yawDelta: 0.25,
      });
      expect(moved.result?.status).toBe('accepted');
      expect(bridge.dispatch('world.fpMove', { dt: -1, forward: true }).reason).toBe(
        'invalid-payload',
      );
      expect(bridge.dispatch('world.fpMode', { active: 'yes' }).reason).toBe('invalid-payload');
      expect(bridge.dispatch('world.appointment', { id: 'none' }).result?.reason).toBe(
        'unknown-promise',
      );
    } finally {
      bridge.dispose();
      session.dispose();
    }
  });

  it('drives a native minigame through press, tick and skip', () => {
    const { bridge, session } = setup();
    try {
      bridge.dispatch('title.newGame', { name: 'Angler', seed: 42 });
      settleIntro(bridge);
      const started = bridge.dispatch('activity.start', { activityId: 'fishing' });
      expect(started.result?.status).toBe('accepted');
      expect(bridge.viewState().phase).toBe('minigame');
      expect(bridge.viewState().minigame?.game).toBe('fishing');
      expect(bridge.viewState().minigame?.view?.game).toBe('fishing');

      expect(bridge.dispatch('minigame.press').result?.status).toBe('accepted');
      expect(bridge.dispatch('minigame.tick', { dt: 0.1 }).result?.status).toBe('accepted');
      expect(bridge.viewState().minigame?.state).toBe('wait');
      expect(bridge.dispatch('minigame.skip').result?.status).toBe('accepted');
      expect(bridge.viewState().phase).toBe('dialogue');
      expect(session.getSnapshot()?.inventory['fish_minnow']).toBe(1);
      expect(session.getSnapshot()?.flags['last_minigame_tier']).toBe(1);
      // The facade cannot submit a presentation-chosen tier.
      expect(bridge.dispatch('dialogue.minigameResult', { tier: 2 }).reason).toContain(
        'native machine',
      );
    } finally {
      bridge.dispose();
      session.dispose();
    }
  });
});
