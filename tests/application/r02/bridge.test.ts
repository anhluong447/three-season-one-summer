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
  const bridge = createLegacyUiBridge({
    session,
    album: {
      remove: (id) => runtime.game.engine.removePhoto(id),
    },
  });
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
    const { bridge, session, runtime } = setup();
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
      expect(bridge.dispatch('world.move', { dir: 'down' }).reason).toBe('modal');
      settleIntro(bridge);
      expect(bridge.viewState().phase).toBe('exploration');
      expect(bridge.viewState().inputBlocked).toBe(false);

      revision = session.getSnapshot()?.revision ?? 0;
      for (let frame = 0; frame < 5; frame += 1) {
        expect(bridge.dispatch('world.move', { dir: 'up', dt: 0.05 }).result?.status).toBe('accepted');
      }
      expect(runtime.game.engine.state.location).toMatchObject({ map: 'home', y: 5 });
      expect(session.getSnapshot()?.revision ?? 0).toBeGreaterThan(revision + 4);
      expect(session.getSnapshot()?.location).toMatchObject({ map: 'home', y: 5 });

      const talk = bridge.dispatch('talk.start', { heroineId: 'nobody' });
      expect(talk.result?.status).toBe('rejected');
      expect(talk.result?.reason).toBe('unknown-heroine');

      const before = session.getSnapshot()?.revision;
      bridge.dispatch('settings.lang', { lang: 'vi' });
      expect(session.getSnapshot()?.revision).toBe(before);
      expect(bridge.dispatch('title.toTitle').reason).toContain('command contract');

      expect(bridge.dispatch('album.remove', { id: 'missing' }).reason).toBe('unknown-photo');
      expect(bridge.dispatch('world.enter', { mapId: 'beach', spawn: 'default' }).result?.status).toBe('accepted');
      expect(runtime.game.engine.state.location.map).toBe('beach');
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
      expect(bridge.dispatch('save.write', { slot: 1 }).result?.status).toBe('accepted');
      const list = bridge.dispatch('save.list');
      expect(list.className).toBe('READ');
      expect(list.dispatched).toBe(false);
      expect(bridge.dispatch('save.write', { slot: 2 }).result?.status).toBe('accepted');
      expect(bridge.dispatch('save.load', { slot: 1 }).result?.status).toBe('accepted');
      expect(session.getSnapshot()?.playerName).toBe('Saver');
      expect(bridge.dispatch('save.write', { slot: 9 }).reason).toBe('invalid-payload');
      expect(bridge.dispatch('title.load', { slot: 'auto' }).result?.status).toBe('rejected');
      expect(bridge.viewState().phase).not.toBe('title');
    } finally {
      bridge.dispose();
      session.dispose();
    }
  });
});
