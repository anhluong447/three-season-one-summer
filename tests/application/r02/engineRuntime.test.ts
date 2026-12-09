import { describe, expect, it } from 'vitest';

import { EngineRuntime } from '@application/game/engineRuntime';
import { createGame } from '@application/session/createGame';
import type { GameSession, SessionUpdate } from '@application/session/createGame';
import type { StoragePort } from '@application/save/saveStore';
import type { GameCommand, GameSnapshot } from '@domain/session/contracts';
import { PHASE_COMMAND_ALLOWLIST, SESSION_PHASES } from '@domain/session/contracts';
import { createCatalog } from './support/parity';

interface CountingStorage {
  readonly storage: StoragePort;
  readonly writes: { count: number };
}

function countingStorage(): CountingStorage {
  const data = new Map<string, string>();
  const writes = { count: 0 };
  return {
    writes,
    storage: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => {
        writes.count += 1;
        data.set(key, value);
      },
      removeItem: (key) => {
        data.delete(key);
      },
    },
  };
}

interface Harness {
  readonly runtime: EngineRuntime;
  readonly session: GameSession;
  readonly writes: { count: number };
}

function harness(
  options: {
    readonly capture?: () => string | null;
    readonly catalog?: ReturnType<typeof createCatalog>;
  } = {},
): Harness {
  const storage = countingStorage();
  const runtime = new EngineRuntime({
    catalog: options.catalog ?? createCatalog(),
    now: () => 1700000000000,
    storage: storage.storage,
    capture: options.capture ?? (() => 'data:image/jpeg;base64,AAAA'),
    random: () => 0.5,
  });
  const session = createGame({ runtime, sessionId: 'runtime-contract' });
  return { runtime, session, writes: storage.writes };
}

function snapshotOf(session: GameSession): GameSnapshot {
  const snapshot = session.getSnapshot();
  if (snapshot === null) throw new Error('expected a live snapshot');
  return snapshot;
}

function settleIntro(session: GameSession): void {
  for (let step = 0; step < 100; step += 1) {
    const snapshot = snapshotOf(session);
    if (snapshot.phase !== 'dialogue') return;
    expect(session.dispatch({ type: 'advanceDialogue' }).status).toBe('accepted');
  }
  throw new Error('intro did not settle');
}

function boot(game: Pick<Harness, 'runtime' | 'session'>): void {
  const started = game.session.dispatch({ type: 'start', playerName: 'Ada', seed: 42 });
  expect(started.status).toBe('accepted');
  settleIntro(game.session);
}

interface ModalSteps {
  readonly choices: number;
  readonly minigames: number;
}

function settleModal(runtime: EngineRuntime, session: GameSession): ModalSteps {
  const steps = { choices: 0, minigames: 0 };
  for (let step = 0; step < 200; step += 1) {
    const phase = snapshotOf(session).phase;
    if (phase !== 'dialogue' && phase !== 'minigame') return steps;
    if (phase === 'minigame') {
      expect(session.dispatch({ type: 'minigameSkip' }).status).toBe('accepted');
      steps.minigames += 1;
      continue;
    }
    const view = runtime.projection()?.dialogue?.view ?? null;
    if (view?.type === 'choice') {
      const choice = view.choices.find((entry) => entry.enabled);
      if (choice === undefined) throw new Error('no enabled choice');
      expect(session.dispatch({ type: 'choose', optionIndex: choice.index }).status).toBe('accepted');
      steps.choices += 1;
    } else if (view?.type === 'line') {
      expect(session.dispatch({ type: 'advanceDialogue' }).status).toBe('accepted');
    } else {
      throw new Error(`unexpected dialogue view ${view?.type ?? 'null'}`);
    }
  }
  throw new Error('dialogue did not settle');
}

function reachBeach(session: GameSession): void {
  expect(session.dispatch({ type: 'enter', mapId: 'square', spawn: 'from_home' }).status).toBe(
    'accepted',
  );
  expect(session.dispatch({ type: 'enter', mapId: 'beach', spawn: 'from_square' }).status).toBe(
    'accepted',
  );
}

/** Complete tile steps: start the step, then finish it. */
function walk(session: GameSession, direction: 'up' | 'down' | 'left' | 'right', count: number): void {
  for (let index = 0; index < count; index += 1) {
    expect(session.dispatch({ type: 'move', dt: 0.01, direction }).status).toBe('accepted');
    expect(session.dispatch({ type: 'move', dt: 1, direction: null }).status).toBe('accepted');
  }
}

/** From beach `from_square` (23,9) to shell_1's tile (9,10), around decor/NPCs. */
function walkToShell1(session: GameSession): void {
  walk(session, 'down', 5);
  walk(session, 'left', 9);
  walk(session, 'up', 4);
  walk(session, 'left', 3);
  walk(session, 'down', 1);
  walk(session, 'left', 2);
  walk(session, 'up', 1);
}

describe('EngineRuntime ownership and projections', () => {
  it('keeps the mutable game private and only exposes frozen projections', () => {
    // Static consumer check: `game` is not part of the public type either.
    type RuntimeGameMember = 'game' extends keyof EngineRuntime ? true : false;
    const hasGameMember: RuntimeGameMember = false;
    expect(hasGameMember).toBe(false);

    const { runtime, session } = harness();
    try {
      expect('game' in runtime).toBe(false);
      expect(Object.keys(runtime)).not.toContain('game');
      expect(Reflect.get(runtime, 'game')).toBeUndefined();
      expect(runtime.projection()).toBeNull();

      expect(session.dispatch({ type: 'start', playerName: 'Ada', seed: 42 }).status).toBe(
        'accepted',
      );
      const projection = runtime.projection();
      expect(projection).not.toBeNull();
      if (projection === null) return;
      expect(projection).not.toBe(runtime.projection());
      expect(Object.isFrozen(projection)).toBe(true);
      expect(Object.isFrozen(projection.world)).toBe(true);
      expect(Object.isFrozen(projection.world.location)).toBe(true);
      expect(Object.isFrozen(projection.dialogue)).toBe(true);
      const view = projection.dialogue?.view;
      expect(view).not.toBeNull();
      if (view === null || view === undefined) return;
      expect(Object.isFrozen(view)).toBe(true);
      if (view.type === 'choice') {
        expect(Object.isFrozen(view.choices)).toBe(true);
      }

      const before = snapshotOf(session);
      expect(Reflect.set(projection.world.location, 'map', 'beach')).toBe(false);
      expect(Reflect.set(projection, 'minigame', null)).toBe(false);
      expect(Reflect.set(view, 'speaker', 'tampered')).toBe(false);
      expect(snapshotOf(session)).toBe(before);
      expect(snapshotOf(session).location.map).toBe('home');
    } finally {
      session.dispose();
    }
  });

  it('reports the actual dialogue, world and minigame instead of placeholders', () => {
    const { runtime, session } = harness();
    try {
      session.dispatch({ type: 'start', playerName: 'Ada', seed: 42 });
      const opening = runtime.projection();
      expect(opening?.dialogue).toMatchObject({ dialogueId: '_inline', kind: 'intro' });
      expect(opening?.dialogue?.nodeId).toBe('n0');
      expect(opening?.dialogue?.view?.type).toBe('line');
      expect(opening?.world.mapId).toBe('home');
      expect(opening?.world.location).toEqual(snapshotOf(session).location);
      expect(opening?.world.firstPerson).toBe(false);
      expect(opening?.minigame).toBeNull();

      settleIntro(session);
      expect(runtime.projection()?.dialogue).toBeNull();

      expect(session.dispatch({ type: 'activity', activityId: 'fishing' }).status).toBe(
        'accepted',
      );
      expect(snapshotOf(session).phase).toBe('minigame');
      expect(runtime.projection()?.minigame).not.toBeNull();
      expect(runtime.projection()?.minigame?.game).toBe('fishing');

      expect(session.dispatch({ type: 'minigameSkip' }).status).toBe('accepted');
      expect(snapshotOf(session).phase).toBe('dialogue');
      expect(runtime.projection()?.minigame).toBeNull();
      expect(runtime.projection()?.dialogue?.kind).toBe('activity');
    } finally {
      session.dispose();
    }
  });
});

describe('EngineRuntime reachable commands', () => {
  it('accepts the exploration commands the native engine exposes end to end', () => {
    const { runtime, session } = harness();
    try {
      boot({ runtime, session });
      expect(session.dispatch({ type: 'move', dt: 0.05, direction: 'down' }).status).toBe(
        'accepted',
      );
      reachBeach(session);

      // The regression target: a hotspot authored on this map but not in the
      // current focus is far away and must not be accepted as an interaction.
      const distant = [
        { kind: 'heroine', heroineId: 'mira' },
        { kind: 'villager', villagerId: 'sora' },
        { kind: 'hotspot', hotspotId: 'track_start' },
      ] as const;
      for (const target of distant) {
        const refusedTarget = session.dispatch({ type: 'interact', target });
        expect(refusedTarget.status, target.kind).toBe('rejected');
        expect(refusedTarget.reason, target.kind).toBe('not-present');
      }

      const bought = session.dispatch({ type: 'buy', shopId: 'beach_stall', itemId: 'taiyaki' });
      expect(bought.status).toBe('accepted');
      expect(snapshotOf(session).inventory['taiyaki']).toBe(1);

      const gift = session.dispatch({ type: 'gift', heroineId: 'mira', itemId: 'taiyaki' });
      expect(gift.status).toBe('accepted');
      expect(snapshotOf(session).phase).toBe('dialogue');
      settleModal(runtime, session);

      const talk = session.dispatch({ type: 'talk', heroineId: 'mira' });
      expect(talk.status).toBe('accepted');
      const talkSteps = settleModal(runtime, session);
      expect(talkSteps.choices).toBeGreaterThan(0);

      // The authored menu gate is the only authority: a morning outing is
      // unavailable once the talk spent the slot, while the afternoon outing
      // the character unlocks becomes available.
      expect(
        session.dispatch({ type: 'outing', heroineId: 'mira', outingId: 'mira_jog' }).reason,
      ).toBe('wrong-phase');
      const outing = session.dispatch({ type: 'outing', heroineId: 'mira', outingId: 'mira_crawl' });
      expect(outing.status).toBe('accepted');
      settleModal(runtime, session);

      const activity = session.dispatch({ type: 'activity', activityId: 'fishing' });
      expect(activity.status).toBe('accepted');
      expect(snapshotOf(session).phase).toBe('minigame');
      expect(settleModal(runtime, session).minigames).toBe(1);

      const sleep = session.dispatch({ type: 'sleep' });
      expect(sleep.status).toBe('accepted');
      settleModal(runtime, session);
      expect(snapshotOf(session).day).toBe(2);

      const rest = session.dispatch({ type: 'rest' });
      expect(rest.status).toBe('accepted');
      settleModal(runtime, session);
      expect(snapshotOf(session).phase).toBe('exploration');
    } finally {
      session.dispose();
    }
  });
});

describe('EngineRuntime rejection purity', () => {
  it('never changes state, revision, randomness or storage for rejected commands', () => {
    const { runtime, session, writes } = harness();
    try {
      boot({ runtime, session });
      const before = snapshotOf(session);
      const beforeJson = JSON.stringify(before);
      const writesBefore = writes.count;

      const rejected: GameCommand[] = [
        { type: 'talk', heroineId: 'nobody' },
        { type: 'talk', heroineId: 'mira' },
        { type: 'gift', heroineId: 'nobody', itemId: 'tea' },
        { type: 'gift', heroineId: 'mira', itemId: 'no-such-item' },
        { type: 'gift', heroineId: 'mira', itemId: 'taiyaki' },
        { type: 'outing', heroineId: 'nobody', outingId: 'walk' },
        { type: 'outing', heroineId: 'mira', outingId: 'no-such-outing' },
        { type: 'outing', heroineId: 'mira', outingId: 'mira_jog' },
        { type: 'activity', activityId: 'no-such-activity' },
        { type: 'activity', activityId: 'tea_waiter' },
        { type: 'activity', activityId: 'cook_stew' },
        { type: 'sleep' },
        { type: 'buy', shopId: 'no-such-shop', itemId: 'tea' },
        { type: 'buy', shopId: 'general', itemId: 'no-such-item' },
        { type: 'enter', mapId: 'no-such-map', spawn: 'default' },
        { type: 'enter', mapId: 'beach', spawn: 'default' },
        { type: 'enter', mapId: 'square', spawn: 'nowhere' },
        { type: 'move', dt: -1, direction: null },
        { type: 'minigameInput', value: 0 },
        { type: 'minigameTick', dt: 1 },
        { type: 'minigameSkip' },
        { type: 'interact', target: { kind: 'heroine', heroineId: 'nobody' } },
        { type: 'interact', target: { kind: 'heroine', heroineId: 'mira' } },
        { type: 'interact', target: { kind: 'villager', villagerId: 'nobody' } },
        { type: 'interact', target: { kind: 'hotspot', hotspotId: 'no-such-hotspot' } },
        { type: 'collectible', collectibleId: 'no-such-collectible' },
        { type: 'collectible', collectibleId: 'shell_1' },
        { type: 'removePhoto', photoId: 'no-such-photo' },
        { type: 'save', slot: 9 as never },
      ];

      for (const command of rejected) {
        const result = session.dispatch(command);
        expect(result.status, command.type).toBe('rejected');
        expect(result.version, command.type).toBe(before.revision);
        expect(result.events).toEqual([]);
        expect(result.effects).toEqual([]);
        expect(session.getSnapshot(), command.type).toBe(before);
      }

      expect(JSON.stringify(session.getSnapshot())).toBe(beforeJson);
      expect(snapshotOf(session).rngState).toBe(before.rngState);
      expect(writes.count).toBe(writesBefore);
    } finally {
      session.dispose();
    }
  });

  it('refuses commands the authored world does not expose', () => {
    const { runtime, session } = harness();
    try {
      boot({ runtime, session });
      const before = snapshotOf(session);

      const cases: readonly [GameCommand, string][] = [
        [{ type: 'enter', mapId: 'beach', spawn: 'default' }, 'unreachable-map'],
        [{ type: 'enter', mapId: 'square', spawn: 'nowhere' }, 'unknown-map'],
        [{ type: 'collectible', collectibleId: 'shell_1' }, 'not-present'],
        [{ type: 'minigameSkip' }, 'wrong-phase'],
      ];
      for (const [command, reason] of cases) {
        const result = session.dispatch(command);
        expect(result.status, command.type).toBe('rejected');
        expect(result.reason, command.type).toBe(reason);
        expect(result.version, command.type).toBe(before.revision);
        expect(session.getSnapshot(), command.type).toBe(before);
      }

      // An arbitrary presentation-supplied tier is no longer a command at all;
      // a caller casting one in is refused before it can touch the engine.
      const outOfBand = runtime.dispatch({
        type: 'minigameResult',
        tier: 2,
      } as unknown as GameCommand);
      expect(outOfBand.accepted).toBe(false);
      expect(outOfBand.reason).toBe('invalid-payload');
      expect(outOfBand.events).toEqual([]);
      expect(session.getSnapshot()).toBe(before);
      expect(snapshotOf(session).rngState).toBe(before.rngState);
    } finally {
      session.dispose();
    }
  });

  it('moves only across authored transitions and collects only map-local items', () => {
    const { runtime, session } = harness();
    try {
      boot({ runtime, session });

      const square = session.dispatch({ type: 'enter', mapId: 'square', spawn: 'from_home' });
      expect(square.status).toBe('accepted');
      expect(square.events).toEqual([
        { type: 'locationChanged', location: { map: 'square', x: 20, y: 5, dir: 'down' } },
      ]);
      expect(snapshotOf(session).location.map).toBe('square');

      // A door only accepts its authored arrival spawn; free placement on an
      // otherwise reachable map is refused, and a collectible is only available
      // on the map that authors it.
      expect(session.dispatch({ type: 'enter', mapId: 'beach', spawn: 'default' }).reason).toBe(
        'unreachable-map',
      );
      expect(session.dispatch({ type: 'collectible', collectibleId: 'shell_1' }).reason).toBe(
        'not-present',
      );

      const beach = session.dispatch({ type: 'enter', mapId: 'beach', spawn: 'from_square' });
      expect(beach.status).toBe('accepted');
      expect(beach.events).toEqual([
        { type: 'locationChanged', location: { map: 'beach', x: 23, y: 9, dir: 'down' } },
      ]);

      // The authored map position is authoritative: a visible item across the
      // map is refused until the player walks within the pickup radius.
      expect(session.dispatch({ type: 'collectible', collectibleId: 'shell_1' }).reason).toBe(
        'not-present',
      );
      walkToShell1(session);
      const collected = session.dispatch({ type: 'collectible', collectibleId: 'shell_1' });
      expect(collected.status).toBe('accepted');
      expect(collected.events).toEqual([
        { type: 'collectibleCollected', collectibleId: 'shell_1' },
      ]);
      expect(snapshotOf(session).collected['shell_1']).toEqual({ day: 1, slot: 0 });
      expect(
        session.dispatch({ type: 'collectible', collectibleId: 'shell_1' }).reason,
      ).toBe('already-collected');
    } finally {
      session.dispose();
    }
  });

  it('rejects start twice without resetting the playthrough', () => {
    const { runtime, session } = harness();
    try {
      boot({ runtime, session });
      const before = snapshotOf(session);

      const outcome = runtime.dispatch({ type: 'start', playerName: 'Mallory', seed: 7 });
      expect(outcome.accepted).toBe(false);
      expect(outcome.reason).toBe('already-started');
      expect(outcome.events).toEqual([]);
      expect(outcome.effects).toEqual([]);
      expect(session.getSnapshot()).toBe(before);

      const early = harness();
      try {
        expect(early.runtime.snapshot()).toBeNull();
        const notStarted = early.runtime.dispatch({ type: 'talk', heroineId: 'mira' });
        expect(notStarted.accepted).toBe(false);
        expect(notStarted.reason).toBe('not-started');
        expect(early.runtime.snapshot()).toBeNull();
      } finally {
        early.session.dispose();
      }
    } finally {
      session.dispose();
    }
  });
});

describe('EngineRuntime event delivery', () => {
  it('publishes one update per command and never repeats facts through subscribe', () => {
    const { runtime, session } = harness();
    try {
      const updates: SessionUpdate[] = [];
      session.subscribe((update) => updates.push(update));
      let outOfBand = 0;
      runtime.subscribe(() => {
        outOfBand += 1;
      });

      boot({ runtime, session });
      for (const update of updates) {
        expect(update.result).not.toBeNull();
        expect(update.events).toBe(update.result?.events);
      }

      const before = updates.length;
      const photo = session.dispatch({ type: 'photo' });
      expect(photo.status).toBe('accepted');
      expect(updates.length).toBe(before + 1);
      expect(updates[before]?.result).toBe(photo);
      expect(updates[before]?.events).toBe(photo.events);
      expect(Object.isFrozen(photo)).toBe(true);
      expect(Reflect.set(photo, 'status', 'rejected')).toBe(false);
      expect(photo.status).toBe('accepted');
      expect(Object.isFrozen(updates[before])).toBe(true);
      expect(Object.isFrozen(updates[before]?.events)).toBe(true);
      expect(photo.events.map((event) => event.type)).toEqual(['photoSaved']);
      expect(outOfBand).toBe(0);

      const entered = session.dispatch({ type: 'enter', mapId: 'square', spawn: 'from_home' });
      expect(entered.status).toBe('accepted');
      expect(entered.events.map((event) => event.type)).toEqual(['locationChanged']);
      expect(session.dispatch({ type: 'enter', mapId: 'beach', spawn: 'from_square' }).status).toBe(
        'accepted',
      );
      // Visible on this map but ~14 tiles away: not in pickup range.
      expect(session.dispatch({ type: 'collectible', collectibleId: 'shell_1' }).reason).toBe(
        'not-present',
      );
      walkToShell1(session);
      const collected = session.dispatch({ type: 'collectible', collectibleId: 'shell_1' });
      expect(collected.status).toBe('accepted');
      expect(collected.events).toEqual([
        { type: 'collectibleCollected', collectibleId: 'shell_1' },
      ]);
      expect(snapshotOf(session).collected['shell_1']).toEqual({ day: 1, slot: 0 });
    } finally {
      session.dispose();
    }
  });

  it('installs the snapshot before listeners run and blocks re-entrant dispatch', () => {
    const { runtime, session } = harness();
    try {
      const seen: { readonly same: boolean; readonly revision: number; readonly reentrant: string | null }[] = [];
      session.subscribe((update) => {
        const current = session.getSnapshot();
        const reentrant =
          update.result === null ? null : session.dispatch({ type: 'photo' }).reason;
        seen.push({
          same: current === update.snapshot,
          revision: update.snapshot?.revision ?? -1,
          reentrant,
        });
      });

      boot({ runtime, session });
      expect(seen.length).toBeGreaterThan(0);
      for (const entry of seen) {
        expect(entry.same).toBe(true);
        expect(entry.reentrant).toBe('reentrant-dispatch');
      }
      const revisions = seen.map((entry) => entry.revision);
      expect(revisions).toEqual([...revisions].sort((left, right) => left - right));
      expect(revisions[0]).toBe(1);
    } finally {
      session.dispose();
    }
  });
});

describe('EngineRuntime phase contract', () => {
  it('freezes the exported phase tables and every command list', () => {
    expect(Object.isFrozen(SESSION_PHASES)).toBe(true);
    expect(Object.isFrozen(PHASE_COMMAND_ALLOWLIST)).toBe(true);
    for (const phase of SESSION_PHASES) {
      expect(Object.isFrozen(PHASE_COMMAND_ALLOWLIST[phase]), phase).toBe(true);
    }
    expect(() =>
      (PHASE_COMMAND_ALLOWLIST.exploration as GameCommand['type'][]).push('start'),
    ).toThrow(TypeError);
    expect(PHASE_COMMAND_ALLOWLIST.exploration).not.toContain('start');
  });
});

describe('EngineRuntime authored interaction menus', () => {
  it('opens the home hotspot menu with real rest/sleep commands and a save picker', () => {
    const { runtime, session } = harness();
    try {
      boot({ runtime, session });
      // Home start (5,6) -> (5,3) -> (9,3), facing the bed at (9,2).
      walk(session, 'up', 3);
      walk(session, 'right', 4);
      expect(session.dispatch({ type: 'move', dt: 0.01, direction: 'up' }).status).toBe('accepted');
      expect(session.dispatch({ type: 'move', dt: 1, direction: null }).status).toBe('accepted');
      expect(runtime.projection()?.world.focus).toEqual({ kind: 'hotspot', hotspotId: 'bed' });

      const opened = session.dispatch({
        type: 'interact',
        target: { kind: 'hotspot', hotspotId: 'bed' },
      });
      expect(opened.status).toBe('accepted');
      const event = opened.events.find((entry) => entry.type === 'menuOpened');
      if (event === undefined || event.type !== 'menuOpened') throw new Error('no menu event');
      expect(event.menu).toMatchObject({ kind: 'hotspot', targetId: 'bed' });
      expect(Object.isFrozen(event.menu)).toBe(true);
      expect(Object.isFrozen(event.menu.options)).toBe(true);

      const menu = runtime.projection()?.world.menu;
      if (menu === null || menu === undefined) throw new Error('no projected menu');
      expect(menu.kind).toBe('hotspot');
      expect(Object.isFrozen(menu)).toBe(true);
      const byId = (id: string): (typeof menu.options)[number] => {
        const option = menu.options.find((entry) => entry.id === id);
        if (option === undefined) throw new Error('missing option ' + id);
        return option;
      };
      expect(byId('rest').action).toEqual({ kind: 'command', command: { type: 'rest' } });
      expect(byId('sleep').action).toEqual({ kind: 'command', command: { type: 'sleep' } });
      expect(byId('save').action).toEqual({ kind: 'picker', picker: 'save' });
      expect(byId('save').enabled).toBe(true);

      const restAction = byId('rest').action;
      const rest = session.dispatch(
        restAction.kind === 'command' ? restAction.command : { type: 'rest' },
      );
      expect(rest.status).toBe('accepted');
      // The menu is transient: another command closes it.
      expect(runtime.projection()?.world.menu).toBeNull();
    } finally {
      session.dispose();
    }
  });

  it('opens the focused heroine menu with the authored talk command', () => {
    const { runtime, session } = harness();
    try {
      boot({ runtime, session });
      reachBeach(session);
      // (23,9) -> (19,9) -> (19,4) -> (16,4); Mira is (15,4), facing left.
      walk(session, 'left', 4);
      walk(session, 'up', 5);
      walk(session, 'left', 3);
      expect(runtime.projection()?.world.focus).toEqual({ kind: 'heroine', id: 'mira' });

      const opened = session.dispatch({
        type: 'interact',
        target: { kind: 'heroine', heroineId: 'mira' },
      });
      expect(opened.status).toBe('accepted');
      const menu = runtime.projection()?.world.menu;
      if (menu === null || menu === undefined) throw new Error('no menu');
      expect(menu).toMatchObject({ kind: 'heroine', targetId: 'mira' });
      const talk = menu.options.find((option) => option.id === 'talk');
      if (talk === undefined) throw new Error('no talk option');
      expect(talk.action).toEqual({
        kind: 'command',
        command: { type: 'talk', heroineId: 'mira' },
      });
      expect(talk.enabled).toBe(true);
      const talked = session.dispatch(
        talk.action.kind === 'command' ? talk.action.command : { type: 'talk', heroineId: 'mira' },
      );
      expect(talked.status).toBe('accepted');
      expect(snapshotOf(session).phase).toBe('dialogue');
      expect(runtime.projection()?.world.menu).toBeNull();
    } finally {
      session.dispose();
    }
  });

  it('opens the focused villager menu and runs the authored chat command', () => {
    const { runtime, session } = harness();
    try {
      boot({ runtime, session });
      reachBeach(session);
      // (23,9) -> (23,14) -> (11,14); Sora is (10,14), facing left.
      walk(session, 'down', 5);
      walk(session, 'left', 12);
      expect(runtime.projection()?.world.focus).toEqual({ kind: 'villager', id: 'sora' });

      const opened = session.dispatch({
        type: 'interact',
        target: { kind: 'villager', villagerId: 'sora' },
      });
      expect(opened.status).toBe('accepted');
      const menu = runtime.projection()?.world.menu;
      if (menu === null || menu === undefined) throw new Error('no menu');
      expect(menu).toMatchObject({ kind: 'villager', targetId: 'sora' });
      const chat = menu.options.find((option) => option.id === 'chat');
      if (chat === undefined) throw new Error('no chat option');
      expect(chat.action).toEqual({
        kind: 'command',
        command: { type: 'npcChat', villagerId: 'sora' },
      });
      const chatted = session.dispatch(
        chat.action.kind === 'command'
          ? chat.action.command
          : { type: 'npcChat', villagerId: 'sora' },
      );
      expect(chatted.status).toBe('accepted');
      expect(runtime.projection()?.dialogue?.kind).toBe('npc');
    } finally {
      session.dispose();
    }
  });
});

describe('EngineRuntime removePhoto command', () => {
  it('removes an album photo through the session with a revision and typed event', () => {
    const { runtime, session } = harness();
    try {
      boot({ runtime, session });
      const photo = session.dispatch({ type: 'photo' });
      expect(photo.status).toBe('accepted');
      const saved = photo.events.find((event) => event.type === 'photoSaved');
      if (saved === undefined || saved.type !== 'photoSaved') throw new Error('no photo');
      expect(snapshotOf(session).photos).toHaveLength(1);

      const revision = snapshotOf(session).revision;
      const removed = session.dispatch({ type: 'removePhoto', photoId: saved.photoId });
      expect(removed.status).toBe('accepted');
      expect(removed.version).toBe(revision + 1);
      expect(removed.events).toEqual([{ type: 'photoRemoved', photoId: saved.photoId }]);
      expect(snapshotOf(session).photos).toEqual([]);

      const before = snapshotOf(session);
      const again = session.dispatch({ type: 'removePhoto', photoId: saved.photoId });
      expect(again.status).toBe('rejected');
      expect(again.reason).toBe('unknown-photo');
      expect(again.version).toBe(before.revision);
      expect(session.getSnapshot()).toBe(before);
    } finally {
      session.dispose();
    }
  });
});

describe('EngineRuntime save and load', () => {
  it('versions accepted saves and loads, and rejects a missing slot without touching storage', () => {
    const { runtime, session, writes } = harness();
    try {
      boot({ runtime, session });
      const stored = session.dispatch({ type: 'save', slot: 1 });
      expect(stored.status).toBe('accepted');
      expect(stored.events).toEqual([]);
      expect(writes.count).toBe(1);

      const afterSave = snapshotOf(session);
      expect(session.dispatch({ type: 'rest' }).status).toBe('accepted');
      settleIntro(session);
      expect(snapshotOf(session).slot).not.toBe(afterSave.slot);

      const loaded = session.dispatch({ type: 'load', slot: 1 });
      expect(loaded.status).toBe('accepted');
      expect(loaded.events).toEqual([{ type: 'sessionLoaded', slot: 1 }]);
      expect(loaded.version).toBeGreaterThan(afterSave.revision);
      expect(snapshotOf(session).slot).toBe(afterSave.slot);

      const before = snapshotOf(session);
      const writesBefore = writes.count;
      const missing = session.dispatch({ type: 'load', slot: 3 });
      expect(missing.status).toBe('rejected');
      expect(missing.reason).toBe('load-failed');
      expect(missing.version).toBe(before.revision);
      expect(session.getSnapshot()).toBe(before);
      expect(writes.count).toBe(writesBefore);
    } finally {
      session.dispose();
    }
  });

  it('rejects a save from a modal phase without writing', () => {
    const { runtime, session, writes } = harness();
    try {
      session.dispatch({ type: 'start', playerName: 'Ada', seed: 42 });
      expect(snapshotOf(session).phase).toBe('dialogue');
      const before = snapshotOf(session);
      const result = session.dispatch({ type: 'save', slot: 1 });
      expect(result.status).toBe('rejected');
      expect(result.reason).toBe('wrong-phase');
      expect(session.getSnapshot()).toBe(before);
      expect(writes.count).toBe(0);
    } finally {
      session.dispose();
    }
  });

  it('disposes once and then rejects reads and commands', () => {
    const { runtime, session } = harness();
    expect(runtime.subscribe(() => undefined)).toBeTypeOf('function');
    session.dispose();
    expect(session.getSnapshot()).toBeNull();
    expect(session.projection()).toBeNull();
    expect(runtime.projection()).toBeNull();
    expect(runtime.dispatch({ type: 'save', slot: 1 }).reason).toBe('disposed');
    expect(runtime.snapshot()).toBeNull();
  });
});

interface SyntheticActivity {
  readonly label: string;
  readonly _k: string;
  readonly minigame: { readonly game: string; readonly params?: Readonly<Record<string, unknown>> };
  readonly results: Readonly<Record<string, { readonly text: string }>>;
}

function catalogWithActivities(
  definitions: Readonly<Record<string, SyntheticActivity>>,
): ReturnType<typeof createCatalog> {
  const catalog = createCatalog();
  const activities = catalog.activities as Record<string, SyntheticActivity>;
  for (const [id, definition] of Object.entries(definitions)) activities[id] = definition;
  return catalog;
}

function resultText(): { readonly text: string } {
  return { text: 'Result.' };
}

describe('EngineRuntime minigame machines', () => {
  it('drives input, tick and skip for all five authored machines and settles once', () => {
    const catalog = catalogWithActivities({
      test_race: {
        label: 'Test race',
        _k: 'activity.test_race',
        minigame: { game: 'race', params: { speed: 1 } },
        results: { '0': resultText(), '1': resultText(), '2': resultText() },
      },
      test_quiz: {
        label: 'Test quiz',
        _k: 'activity.test_quiz',
        minigame: { game: 'quiz', params: { rounds: 1 } },
        results: { '0': resultText(), '1': resultText(), '2': resultText() },
      },
      test_piano: {
        label: 'Test piano',
        _k: 'activity.test_piano',
        minigame: { game: 'piano', params: {} },
        results: { '0': resultText(), '1': resultText(), '2': resultText() },
      },
      test_fishing: {
        label: 'Test fishing',
        _k: 'activity.test_fishing',
        minigame: { game: 'fishing', params: {} },
        results: { '0': resultText(), '1': resultText(), '2': resultText() },
      },
      test_cooking: {
        label: 'Test cooking',
        _k: 'activity.test_cooking',
        minigame: { game: 'cooking', params: { recipe: 'bento' } },
        results: { '0': resultText(), '1': resultText(), '2': resultText() },
      },
    });

    const cases: readonly {
      readonly activity: string;
      readonly game: string;
      readonly tier: number;
      readonly commands: readonly GameCommand[];
      readonly reward?: string;
    }[] = [
      { activity: 'test_race', game: 'race', tier: 1, commands: [{ type: 'minigameInput' }, { type: 'minigameSkip' }] },
      { activity: 'test_quiz', game: 'quiz', tier: 1, commands: [{ type: 'minigameSkip' }] },
      {
        activity: 'test_piano',
        game: 'piano',
        tier: 0,
        commands: [
          { type: 'minigameTick', dt: 100 },
          { type: 'minigameTick', dt: 100 },
        ],
      },
      {
        activity: 'test_fishing',
        game: 'fishing',
        tier: 1,
        commands: [{ type: 'minigameSkip' }],
        reward: 'fish_minnow',
      },
      {
        activity: 'test_cooking',
        game: 'cooking',
        tier: 1,
        commands: [{ type: 'minigameTick', dt: 100 }, { type: 'minigameSkip' }],
      },
    ];

    for (const testCase of cases) {
      const { session, runtime } = harness({ catalog });
      try {
        boot({ runtime, session });
        const started = session.dispatch({ type: 'activity', activityId: testCase.activity });
        expect(started.status, testCase.game).toBe('accepted');
        expect(snapshotOf(session).phase, testCase.game).toBe('minigame');
        expect(runtime.projection()?.minigame?.game, testCase.game).toBe(testCase.game);
        expect(runtime.projection()?.minigame?.finished, testCase.game).toBe(false);

        for (const command of testCase.commands) {
          const step = session.dispatch(command);
          expect(step.status, `${testCase.game}:${command.type}`).toBe('accepted');
        }

        expect(snapshotOf(session).phase, testCase.game).toBe('dialogue');
        expect(snapshotOf(session).flags['last_minigame_tier'], testCase.game).toBe(testCase.tier);
        expect(snapshotOf(session).flags['best_' + testCase.game], testCase.game).toBe(
          testCase.tier,
        );
        if (testCase.reward !== undefined) {
          expect(snapshotOf(session).inventory[testCase.reward], testCase.game).toBe(1);
        }

        const settled = snapshotOf(session);
        const again = session.dispatch({ type: 'minigameSkip' });
        expect(again.status, testCase.game).toBe('rejected');
        expect(again.reason, testCase.game).toBe('wrong-phase');
        expect(session.getSnapshot(), testCase.game).toBe(settled);
        if (testCase.reward !== undefined) {
          expect(snapshotOf(session).inventory[testCase.reward], testCase.game).toBe(1);
        }
      } finally {
        session.dispose();
      }
    }
  });

  it('cannot claim tier 2 for cook_bento without playing the machine', () => {
    const { runtime, session } = harness();
    try {
      boot({ runtime, session });
      expect(session.dispatch({ type: 'activity', activityId: 'cook_bento' }).status).toBe(
        'accepted',
      );
      expect(snapshotOf(session).phase).toBe('minigame');
      expect(runtime.projection()?.minigame).toMatchObject({ game: 'cooking', state: 'intro' });

      for (let tick = 0; tick < 12; tick += 1) {
        expect(session.dispatch({ type: 'minigameTick', dt: 0.1 }).status).toBe('accepted');
      }
      expect(runtime.projection()?.minigame).toMatchObject({ state: 'intro', finished: false });

      const before = snapshotOf(session);
      const arbitrary = session.dispatch({
        type: 'minigameResult',
        tier: 2,
      } as unknown as GameCommand);
      expect(arbitrary.status).toBe('rejected');
      expect(arbitrary.reason).toBe('invalid-payload');
      expect(session.getSnapshot()).toBe(before);
      expect(snapshotOf(session).flags['last_minigame_tier']).toBeUndefined();

      expect(session.dispatch({ type: 'minigameSkip' }).status).toBe('accepted');
      expect(snapshotOf(session).flags['last_minigame_tier']).toBe(1);
      expect(snapshotOf(session).inventory['homemade_bento']).toBe(1);
      expect(snapshotOf(session).stats.charm).toBe(0);

      expect(session.dispatch({ type: 'minigameSkip' }).reason).toBe('wrong-phase');
      expect(snapshotOf(session).inventory['homemade_bento']).toBe(1);
    } finally {
      session.dispose();
    }
  });

  it('rejects an out-of-range quiz answer or piano lane without mutating the machine', () => {
    const catalog = catalogWithActivities({
      test_quiz: {
        label: 'Test quiz',
        _k: 'activity.test_quiz',
        minigame: { game: 'quiz', params: { rounds: 1 } },
        results: { '0': resultText(), '1': resultText(), '2': resultText() },
      },
      test_piano: {
        label: 'Test piano',
        _k: 'activity.test_piano',
        minigame: { game: 'piano', params: {} },
        results: { '0': resultText(), '1': resultText(), '2': resultText() },
      },
    });

    const quiz = harness({ catalog });
    try {
      boot(quiz);
      expect(quiz.session.dispatch({ type: 'activity', activityId: 'test_quiz' }).status).toBe(
        'accepted',
      );
      const before = snapshotOf(quiz.session);
      const invalid = quiz.session.dispatch({ type: 'minigameInput', value: 99 });
      expect(invalid.status).toBe('rejected');
      expect(invalid.reason).toBe('invalid-payload');
      expect(quiz.session.getSnapshot()).toBe(before);
      const view = quiz.runtime.projection()?.minigame?.view;
      if (view === null || view === undefined || view.game !== 'quiz') throw new Error('quiz view');
      expect(view.locked).toBe(false);
      expect(view.correct).toBe(0);
      expect(view.remaining).toBeGreaterThan(0);
      const missing = quiz.session.dispatch({ type: 'minigameInput' });
      expect(missing.status).toBe('rejected');
      expect(missing.reason).toBe('invalid-payload');
      expect(quiz.session.getSnapshot()).toBe(before);
      expect(quiz.session.dispatch({ type: 'minigameInput', value: 0 }).status).toBe('accepted');
      const answered = quiz.runtime.projection()?.minigame?.view;
      if (answered === null || answered === undefined || answered.game !== 'quiz') {
        throw new Error('quiz view');
      }
      expect(answered.locked).toBe(true);
    } finally {
      quiz.session.dispose();
    }

    const piano = harness({ catalog });
    try {
      boot(piano);
      expect(piano.session.dispatch({ type: 'activity', activityId: 'test_piano' }).status).toBe(
        'accepted',
      );
      const before = snapshotOf(piano.session);
      const invalid = piano.session.dispatch({ type: 'minigameInput', value: 9 });
      expect(invalid.status).toBe('rejected');
      expect(invalid.reason).toBe('invalid-payload');
      expect(piano.session.getSnapshot()).toBe(before);
      const missing = piano.session.dispatch({ type: 'minigameInput' });
      expect(missing.status).toBe('rejected');
      expect(missing.reason).toBe('invalid-payload');
      expect(piano.session.getSnapshot()).toBe(before);
      expect(piano.session.dispatch({ type: 'minigameInput', value: 1 }).status).toBe('accepted');
    } finally {
      piano.session.dispose();
    }
  });
});

describe('EngineRuntime runtime authority', () => {
  it('rejects direct runtime dispatch during the intro without touching state or storage', () => {
    const { runtime, session, writes } = harness();
    try {
      expect(session.dispatch({ type: 'start', playerName: 'Ada', seed: 42 }).status).toBe(
        'accepted',
      );
      expect(snapshotOf(session).phase).toBe('dialogue');
      const before = runtime.snapshot();
      if (before === null) throw new Error('expected a runtime snapshot');
      const beforeJson = JSON.stringify(before.state);
      const commands: GameCommand[] = [
        { type: 'activity', activityId: 'fishing' },
        { type: 'save', slot: 1 },
        { type: 'move', dt: 1, direction: 'down' },
        { type: 'rest' },
        { type: 'minigameSkip' },
        { type: 'removePhoto', photoId: 'missing' },
      ];
      for (const command of commands) {
        const outcome = runtime.dispatch(command);
        expect(outcome.accepted, command.type).toBe(false);
        expect(outcome.reason, command.type).toBe('wrong-phase');
        expect(outcome.events, command.type).toEqual([]);
        expect(outcome.effects, command.type).toEqual([]);
      }
      const after = runtime.snapshot();
      if (after === null) throw new Error('expected a runtime snapshot');
      expect(JSON.stringify(after.state)).toBe(beforeJson);
      expect(after.phase).toBe('dialogue');
      expect(writes.count).toBe(0);
    } finally {
      session.dispose();
    }
  });
});

describe('EngineRuntime interaction focus', () => {
  it('rejects a far authored hotspot instead of accepting a no-op', () => {
    const { runtime, session } = harness();
    try {
      boot({ runtime, session });
      reachBeach(session);
      const before = snapshotOf(session);
      const result = session.dispatch({
        type: 'interact',
        target: { kind: 'hotspot', hotspotId: 'track_start' },
      });
      expect(result.status).toBe('rejected');
      expect(result.reason).toBe('not-present');
      expect(session.getSnapshot()).toBe(before);
      expect(result.events).toEqual([]);
    } finally {
      session.dispose();
    }
  });

  it('clears the previous map focus on entry', () => {
    const { runtime, session } = harness();
    try {
      boot({ runtime, session });
      reachBeach(session);
      // Walk down and onto the beach sign so it is the actual focus.
      expect(session.dispatch({ type: 'move', dt: 0.01, direction: 'down' }).status).toBe(
        'accepted',
      );
      expect(session.dispatch({ type: 'move', dt: 1, direction: null }).status).toBe('accepted');
      expect(session.dispatch({ type: 'move', dt: 0.01, direction: 'left' }).status).toBe(
        'accepted',
      );
      expect(session.dispatch({ type: 'move', dt: 1, direction: null }).status).toBe('accepted');
      expect(runtime.projection()?.world.focus).toEqual({
        kind: 'hotspot',
        hotspotId: 'sign_riverside',
      });

      expect(session.dispatch({ type: 'enter', mapId: 'square', spawn: 'from_beach' }).status).toBe(
        'accepted',
      );
      expect(runtime.projection()?.world.focus).not.toEqual({
        kind: 'hotspot',
        hotspotId: 'sign_riverside',
      });
    } finally {
      session.dispose();
    }
  });

  it('runs authored hotspot text and rejects inert signage', () => {
    const { runtime, session } = harness();
    try {
      boot({ runtime, session });
      // Home start (5,6) -> (5,1) -> (5,2) -> (3,2); the desk is the adjacent
      // authored text hotspot on the left.
      const walk = (direction: 'up' | 'down' | 'left' | 'right'): void => {
        expect(session.dispatch({ type: 'move', dt: 0.01, direction }).status).toBe('accepted');
        expect(session.dispatch({ type: 'move', dt: 1, direction: null }).status).toBe('accepted');
      };
      for (let step = 0; step < 5; step += 1) walk('up');
      walk('down');
      walk('left');
      walk('left');
      expect(runtime.projection()?.world.focus).toEqual({ kind: 'hotspot', hotspotId: 'desk' });
      const looked = session.dispatch({
        type: 'interact',
        target: { kind: 'hotspot', hotspotId: 'desk' },
      });
      expect(looked.status).toBe('accepted');
      expect(runtime.projection()?.dialogue?.kind).toBe('look');
      settleModal(runtime, session);

      // Cafe's exit_door is authored signage: it is the focus when entering
      // from the city spawn, but it has no text, effects or entries.
      expect(session.dispatch({ type: 'enter', mapId: 'square', spawn: 'from_home' }).status).toBe(
        'accepted',
      );
      expect(session.dispatch({ type: 'enter', mapId: 'city', spawn: 'from_square' }).status).toBe(
        'accepted',
      );
      expect(session.dispatch({ type: 'enter', mapId: 'cafe', spawn: 'from_city' }).status).toBe(
        'accepted',
      );
      expect(runtime.projection()?.world.focus).toEqual({
        kind: 'hotspot',
        hotspotId: 'exit_door',
      });
      const before = snapshotOf(session);
      const inert = session.dispatch({
        type: 'interact',
        target: { kind: 'hotspot', hotspotId: 'exit_door' },
      });
      expect(inert.status).toBe('rejected');
      expect(inert.reason).toBe('invalid-state');
      expect(session.getSnapshot()).toBe(before);
    } finally {
      session.dispose();
    }
  });
});

describe('EngineRuntime photo identity', () => {
  it('keeps ids unique across delete, recapture and save/load under a fixed clock', () => {
    const { runtime, session } = harness();
    try {
      boot({ runtime, session });
      const first = session.dispatch({ type: 'photo' });
      const second = session.dispatch({ type: 'photo' });
      expect(session.dispatch({ type: 'save', slot: 1 }).status).toBe('accepted');
      const idOf = (result: ReturnType<GameSession['dispatch']>): string => {
        const saved = result.events.find((event) => event.type === 'photoSaved');
        if (saved === undefined || saved.type !== 'photoSaved') throw new Error('no photo');
        return saved.photoId;
      };
      const idA = idOf(first);
      const idB = idOf(second);
      expect(idA).not.toBe(idB);

      expect(session.dispatch({ type: 'removePhoto', photoId: idA }).status).toBe('accepted');
      const third = session.dispatch({ type: 'photo' });
      const idC = idOf(third);
      expect(idC).not.toBe(idB);
      expect(snapshotOf(session).photos.map((photo) => photo.id)).toEqual([idB, idC]);

      expect(session.dispatch({ type: 'removePhoto', photoId: idC }).status).toBe('accepted');
      expect(snapshotOf(session).photos.map((photo) => photo.id)).toEqual([idB]);

      expect(session.dispatch({ type: 'save', slot: 2 }).status).toBe('accepted');
      expect(session.dispatch({ type: 'load', slot: 2 }).status).toBe('accepted');
      expect(snapshotOf(session).photos.map((photo) => photo.id)).toEqual([idB]);
      const fourth = session.dispatch({ type: 'photo' });
      const idD = idOf(fourth);
      expect(idD).not.toBe(idB);
      // A deleted id never comes back: the counter is persisted with the save.
      expect([idA, idB, idC]).not.toContain(idD);
      expect(snapshotOf(session).photos.map((photo) => photo.id)).toEqual([idB, idD]);
      expect(snapshotOf(session).flags['photoSeq']).toBe(4);

      expect(session.dispatch({ type: 'removePhoto', photoId: idB }).status).toBe('accepted');
      const fifth = session.dispatch({ type: 'photo' });
      const idE = idOf(fifth);
      expect([idA, idB, idC, idD]).not.toContain(idE);
    } finally {
      session.dispose();
    }
  });
});

describe('EngineRuntime fact immutability', () => {
  it('publishes frozen effects as well as frozen events', () => {
    const { runtime, session } = harness();
    try {
      boot({ runtime, session });
      for (let rest = 0; rest < 2; rest += 1) {
        expect(session.dispatch({ type: 'rest' }).status).toBe('accepted');
        settleModal(runtime, session);
      }
      expect(session.dispatch({ type: 'sleep' }).status).toBe('accepted');
      const effects: ReturnType<GameSession['dispatch']>['effects'][number][] = [];
      for (let step = 0; step < 30; step += 1) {
        const phase = snapshotOf(session).phase;
        if (phase !== 'dialogue') break;
        const advanced = session.dispatch({ type: 'advanceDialogue' });
        effects.push(...advanced.effects);
      }
      const autosave = effects.find((effect) => effect.type === 'autosave');
      if (autosave === undefined) throw new Error('expected an autosave effect');
      expect(Object.isFrozen(autosave)).toBe(true);
      expect(Reflect.set(autosave, 'type', 'tampered')).toBe(false);
      expect(autosave.type).toBe('autosave');
    } finally {
      session.dispose();
    }
  });

  it('prevents a first listener from mutating facts the second listener sees', () => {
    const { runtime, session } = harness();
    try {
      const observed: string[] = [];
      session.subscribe((update) => {
        for (const event of update.events) {
          Reflect.set(event, 'type', 'tampered');
          if (event.type === 'locationChanged') {
            Reflect.set(event.location, 'map', 'tampered');
          }
        }
      });
      session.subscribe((update) => {
        for (const event of update.events) {
          if (event.type === 'locationChanged') observed.push(event.location.map);
          else observed.push(event.type);
        }
      });

      boot({ runtime, session });
      const entered = session.dispatch({ type: 'enter', mapId: 'square', spawn: 'from_home' });
      expect(entered.status).toBe('accepted');
      expect(observed.filter((entry) => entry === 'tampered')).toEqual([]);
      expect(observed).toContain('square');

      const direct = runtime.dispatch({ type: 'enter', mapId: 'home', spawn: 'from_square' });
      expect(direct.accepted).toBe(true);
      const fact = direct.events.find((event) => event.type === 'locationChanged');
      if (fact === undefined || fact.type !== 'locationChanged') throw new Error('no location');
      expect(Reflect.set(fact, 'type', 'tampered')).toBe(false);
      expect(Reflect.set(fact.location, 'map', 'tampered')).toBe(false);
      expect(fact.location.map).toBe('home');
    } finally {
      session.dispose();
    }
  });
});

describe('EngineRuntime A1-1 contract completion', () => {
  it('rejects a malformed command object without throwing or touching state', () => {
    const { runtime, session, writes } = harness();
    try {
      boot({ runtime, session });
      const before = snapshotOf(session);
      const beforeJson = JSON.stringify(before);
      const writesBefore = writes.count;
      const malformed: unknown[] = [null, undefined, 7, 'talk', [], {}, { type: 'nope' }, { type: 1 }];

      for (const command of malformed) {
        const result = session.dispatch(command as GameCommand);
        expect(result.status).toBe('rejected');
        expect(result.reason).toBe('invalid-payload');
        expect(result.version).toBe(before.revision);
        expect(session.getSnapshot()).toBe(before);
      }

      for (const command of malformed) {
        const direct = runtime.dispatch(command as GameCommand);
        expect(direct.accepted).toBe(false);
        expect(direct.reason).toBe('invalid-payload');
        expect(direct.events).toEqual([]);
      }

      expect(JSON.stringify(session.getSnapshot())).toBe(beforeJson);
      expect(writes.count).toBe(writesBefore);
    } finally {
      session.dispose();
    }
  });

  it('keeps the authored menu open across a rejected command and closes it on acceptance', () => {
    const { runtime, session } = harness();
    try {
      boot({ runtime, session });
      reachBeach(session);
      walk(session, 'left', 4);
      walk(session, 'up', 5);
      walk(session, 'left', 3);
      expect(runtime.projection()?.world.focus).toEqual({ kind: 'heroine', id: 'mira' });

      const opened = session.dispatch({
        type: 'interact',
        target: { kind: 'heroine', heroineId: 'mira' },
      });
      expect(opened.status).toBe('accepted');
      const menu = runtime.projection()?.world.menu;
      expect(menu).toMatchObject({ kind: 'heroine', targetId: 'mira' });
      const revision = snapshotOf(session).revision;

      const rejected = session.dispatch({
        type: 'gift',
        heroineId: 'mira',
        itemId: 'no-such-item',
      });
      expect(rejected.status).toBe('rejected');
      expect(rejected.reason).toBe('unknown-item');
      expect(snapshotOf(session).revision).toBe(revision);
      expect(runtime.projection()?.world.menu).toEqual(menu);

      const accepted = session.dispatch({ type: 'save', slot: 2 });
      expect(accepted.status).toBe('accepted');
      expect(runtime.projection()?.world.menu).toBeNull();
    } finally {
      session.dispose();
    }
  });

  it('lists and continues saves, and returns to the title without settlement', () => {
    const { runtime, session } = harness();
    try {
      // A fresh page can offer Continue before any playthrough exists.
      expect(session.dispatch({ type: 'continueGame' })).toMatchObject({
        status: 'rejected',
        reason: 'load-failed',
      });
      boot({ runtime, session });
      expect(session.saveList().map((entry) => entry.slot)).toEqual(['auto', 1, 2, 3]);
      expect(session.saveList().every((entry) => entry.exists === false)).toBe(true);
      expect(session.latestSave()).toBeNull();

      const advanced = snapshotOf(session);
      expect(session.dispatch({ type: 'save', slot: 2 }).status).toBe('accepted');
      const listed = session.saveList().find((entry) => entry.slot === 2);
      expect(listed?.exists).toBe(true);
      expect(listed?.meta).toMatchObject({ name: 'Ada', slot: advanced.slot });
      expect(session.latestSave()?.slot).toBe(2);
      expect(Object.isFrozen(session.saveList())).toBe(true);
      expect(Object.isFrozen(listed)).toBe(true);

      const revisionBeforeTitle = snapshotOf(session).revision;
      const returned = session.dispatch({ type: 'returnToTitle' });
      expect(returned.status).toBe('accepted');
      expect(returned.events).toEqual([{ type: 'returnedToTitle' }]);
      expect(returned.version).toBe(revisionBeforeTitle + 1);
      expect(session.getSnapshot()).toBeNull();
      expect(session.projection()).toBeNull();
      expect(runtime.projection()).toBeNull();
      expect(session.dispatch({ type: 'rest' }).reason).toBe('wrong-phase');

      const continued = session.dispatch({ type: 'continueGame' });
      expect(continued.status).toBe('accepted');
      expect(continued.events).toEqual([{ type: 'sessionLoaded', slot: 2 }]);
      expect(snapshotOf(session).phase).toBe('exploration');
      expect(snapshotOf(session).revision).toBe(continued.version);
      expect(returned.version).toBe(continued.version - 1);
    } finally {
      session.dispose();
    }
  });

  it('aborts an active dialogue on return-to-title and accepts a fresh start', () => {
    const { runtime, session } = harness();
    try {
      expect(session.dispatch({ type: 'start', playerName: 'Ada', seed: 42 }).status).toBe(
        'accepted',
      );
      expect(snapshotOf(session).phase).toBe('dialogue');

      const returned = session.dispatch({ type: 'returnToTitle' });
      expect(returned.status).toBe('accepted');
      expect(session.getSnapshot()).toBeNull();
      expect(session.dispatch({ type: 'advanceDialogue' }).reason).toBe('wrong-phase');

      const restarted = session.dispatch({ type: 'start', playerName: 'Bo', seed: 7 });
      expect(restarted.status).toBe('accepted');
      expect(snapshotOf(session).playerName).toBe('Bo');
      expect(snapshotOf(session).phase).toBe('dialogue');
    } finally {
      session.dispose();
    }
  });

  it('drives first-person input and projects camera state', () => {
    const { runtime, session } = harness();
    try {
      boot({ runtime, session });
      expect(runtime.projection()?.world.fp).toBeNull();

      expect(session.dispatch({ type: 'setFirstPerson', active: true }).status).toBe('accepted');
      const opening = runtime.projection()?.world;
      expect(opening?.firstPerson).toBe(true);
      expect(opening?.fp).toMatchObject({ pitch: 0 });
      const yaw = opening?.fp?.yaw ?? 0;

      const frame = {
        type: 'moveFirstPerson',
        dt: 0.2,
        forward: true,
        backward: false,
        strafeLeft: false,
        strafeRight: false,
        run: false,
        yawDelta: 0.5,
      } as const;
      expect(session.dispatch(frame).status).toBe('accepted');
      expect(runtime.projection()?.world.fp?.yaw).not.toBe(yaw);

      const revision = snapshotOf(session).revision;
      for (const bad of [
        { ...frame, dt: -1 },
        { ...frame, dt: Number.NaN },
        { ...frame, forward: 'yes' as never },
        { ...frame, yawDelta: Number.POSITIVE_INFINITY },
      ]) {
        const rejected = session.dispatch(bad);
        expect(rejected.status).toBe('rejected');
        expect(rejected.reason).toBe('invalid-payload');
      }
      expect(snapshotOf(session).revision).toBe(revision);

      expect(session.dispatch({ type: 'setFirstPerson', active: 'yes' as never }).reason).toBe(
        'invalid-payload',
      );
      expect(session.dispatch({ type: 'setFirstPerson', active: false }).status).toBe('accepted');
      expect(runtime.projection()?.world.fp).toBeNull();
    } finally {
      session.dispose();
    }
  });

  it('validates appointment ids and exposes no mutable engine state', () => {
    const { runtime, session } = harness();
    try {
      boot({ runtime, session });
      expect(Object.getOwnPropertyNames(runtime)).toEqual([]);
      expect(Reflect.get(runtime, 'game')).toBeUndefined();
      expect(Reflect.get(runtime, 'menu')).toBeUndefined();

      const revision = snapshotOf(session).revision;
      expect(session.dispatch({ type: 'attendAppointment', promiseId: 'none' })).toMatchObject({
        status: 'rejected',
        reason: 'unknown-promise',
      });
      expect(session.dispatch({ type: 'attendAppointment', promiseId: 4 as never }).reason).toBe(
        'invalid-payload',
      );
      expect(snapshotOf(session).revision).toBe(revision);

      const snapshot = snapshotOf(session);
      expect(Reflect.set(snapshot, 'money', 999)).toBe(false);
      expect(Reflect.set(snapshot.location, 'map', 'beach')).toBe(false);
      expect(snapshotOf(session).money).not.toBe(999);
      expect(snapshotOf(session).location.map).toBe('home');
    } finally {
      session.dispose();
    }
  });
});
