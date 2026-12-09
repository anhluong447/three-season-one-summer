import { describe, expect, it } from 'vitest';

import type { GameSession } from '../../src/application/session/createGame';
import { createGame } from '../../src/application/session/createGame';
import type { SessionDiagnostic, SessionUpdate } from '../../src/application/session/createGame';
import type { CommandResult, GameSnapshot } from '../../src/domain/session/contracts';
import { FakeRuntime } from './support/fakeRuntime';

interface Harness {
  readonly runtime: FakeRuntime;
  readonly session: GameSession;
  readonly updates: SessionUpdate[];
}

function boot(seed = 7, sessionId = 'test-session'): Harness {
  const runtime = new FakeRuntime();
  const session = createGame({ runtime, sessionId });
  const updates: SessionUpdate[] = [];
  session.subscribe((update) => updates.push(update));
  const result = session.dispatch({ type: 'start', playerName: 'Alex', seed });
  expect(result.status).toBe('accepted');
  return { runtime, session, updates };
}

function snapshotOf(session: GameSession): GameSnapshot {
  const snapshot = session.getSnapshot();
  if (snapshot === null) throw new Error('expected a live snapshot');
  return snapshot;
}

function playToEnding(session: GameSession): void {
  for (let step = 0; step < 400; step += 1) {
    const snapshot = snapshotOf(session);
    if (snapshot.phase === 'ending') return;
    if (snapshot.phase === 'exploration') {
      session.dispatch({ type: 'talk', heroineId: 'mira' });
    } else if (snapshot.phase === 'dialogue') {
      session.dispatch({ type: 'advanceDialogue' });
    } else {
      throw new Error(`unexpected phase ${snapshot.phase}`);
    }
  }
  throw new Error('session never reached an ending');
}

describe('createGame start and snapshots', () => {
  it('exposes the V2 state shape as a versioned immutable snapshot', () => {
    const { session } = boot();
    const snapshot = snapshotOf(session);

    expect(snapshot.sessionId).toBe('test-session');
    expect(snapshot.revision).toBe(1);
    expect(snapshot.phase).toBe('exploration');
    expect(snapshot.version).toBe(2);
    expect(snapshot.playerName).toBe('Alex');
    expect(snapshot.day).toBe(1);
    expect(snapshot.slot).toBe(0);
    expect(snapshot.money).toBe(40);
    expect(snapshot.location).toEqual({ map: 'home', x: 5, y: 6, dir: 'down' });
    expect(Object.keys(snapshot.affection).sort()).toEqual(['mira', 'rin', 'yuki']);
    expect(snapshot.relationship.mira?.trust).toBe(50);
    expect(snapshot.rival.mira?.phase).toBe('dormant');
    expect(snapshot.ending).toBeNull();
    expect(snapshot.forecast.length).toBeGreaterThan(30);
  });

  it('freezes the snapshot and every nested record', () => {
    const { session } = boot();
    const snapshot = snapshotOf(session);

    for (const value of [
      snapshot,
      snapshot.stats,
      snapshot.affection,
      snapshot.relationship,
      snapshot.relationship.mira,
      snapshot.relationship.mira?.scars,
      snapshot.journal,
      snapshot.forecast,
      snapshot.location,
      snapshot.knowledge.schedule,
    ]) {
      expect(Object.isFrozen(value)).toBe(true);
    }

    expect(Reflect.set(snapshot, 'day', 9)).toBe(false);
    expect(Reflect.set(snapshot.stats, 'charm', 9)).toBe(false);
    expect(Reflect.set(snapshot.location, 'map', 'beach')).toBe(false);
    expect(snapshot.day).toBe(1);
    expect(snapshot.stats.charm).toBe(0);
    expect(snapshot.location.map).toBe('home');
  });

  it('does not share mutable state with the runtime', () => {
    const { runtime, session } = boot();

    runtime.renamePlayer('Changed');
    expect(snapshotOf(session).playerName).toBe('Alex');

    const result = session.dispatch({ type: 'save', slot: 1 });
    expect(result.status).toBe('accepted');
    expect(snapshotOf(session).playerName).toBe('Changed');
  });
});

describe('command ordering and settlement', () => {
  it('runs commands synchronously in call order and versions each accepted command', () => {
    const { runtime, session } = boot();

    const talk = session.dispatch({ type: 'talk', heroineId: 'mira' });
    expect(talk.status).toBe('accepted');
    expect(talk.version).toBe(2);
    expect(talk.events.map((event) => event.type)).toEqual([
      'affectionChanged',
      'dialogueStarted',
    ]);
    expect(talk.events[0]).toEqual({
      type: 'affectionChanged',
      heroineId: 'mira',
      value: 1,
      delta: 1,
    });

    const advance = session.dispatch({ type: 'advanceDialogue' });
    expect(advance.status).toBe('accepted');
    expect(advance.version).toBe(3);
    expect(advance.events.map((event) => event.type)).toEqual([
      'dialogueEnded',
      'slotAdvanced',
    ]);
    expect(advance.effects).toEqual([]);
    expect(runtime.commands).toEqual(['start', 'talk', 'advanceDialogue']);
    expect(snapshotOf(session).slot).toBe(1);
    expect(snapshotOf(session).phase).toBe('exploration');
  });

  it('keeps event order and emits an autosave effect at the day boundary', () => {
    const { runtime, session } = boot();

    for (let slot = 0; slot < 4; slot += 1) {
      session.dispatch({ type: 'talk', heroineId: 'mira' });
      const advance = session.dispatch({ type: 'advanceDialogue' });
      expect(advance.status).toBe('accepted');
      if (slot < 3) {
        expect(advance.effects).toEqual([]);
      } else {
        expect(advance.events.map((event) => event.type)).toEqual([
          'dialogueEnded',
          'slotAdvanced',
        ]);
        expect(advance.effects).toEqual([{ type: 'autosave', slot: 'auto' }]);
      }
    }

    const snapshot = snapshotOf(session);
    expect(snapshot.day).toBe(2);
    expect(snapshot.slot).toBe(0);
    expect(snapshot.playSlots).toBe(4);
    expect(runtime.savedSlots).toContain('auto');
  });

  it('leaves rejected commands out of the runtime call log', () => {
    const { runtime, session, updates } = boot();
    session.dispatch({ type: 'save', slot: 2 });
    expect(updates.length).toBe(2);

    const rejected = session.dispatch({ type: 'talk', heroineId: 'nobody' });
    expect(rejected.status).toBe('rejected');
    expect(rejected.reason).toBe('unknown-heroine');
    expect(runtime.commands).toEqual(['start', 'save', 'talk']);
    expect(updates.length).toBe(2);
    expect(snapshotOf(session).revision).toBe(2);
  });

  it('notifies subscribers in dispatch order with the matching snapshot', () => {
    const { session, updates } = boot();
    session.dispatch({ type: 'talk', heroineId: 'mira' });
    session.dispatch({ type: 'advanceDialogue' });

    expect(updates.map((update) => update.result?.version)).toEqual([1, 2, 3]);
    expect(updates.map((update) => update.snapshot?.revision)).toEqual([1, 2, 3]);
    expect(updates[0]?.events.map((event) => event.type)).toEqual(['sessionStarted']);
    expect(updates[1]?.events.map((event) => event.type)).toEqual([
      'affectionChanged',
      'dialogueStarted',
    ]);
    expect(updates[2]?.events.map((event) => event.type)).toEqual([
      'dialogueEnded',
      'slotAdvanced',
    ]);
    expect(updates[2]?.snapshot?.slot).toBe(1);
  });

  it('applies exploration commands through the injected runtime', () => {
    const { runtime, session } = boot();
    runtime.seedItem('tea', 1);

    const entered = session.dispatch({ type: 'enter', mapId: 'beach', spawn: 'default' });
    expect(entered.events).toEqual([
      { type: 'locationChanged', location: { map: 'beach', x: 2, y: 3, dir: 'down' } },
    ]);
    expect(snapshotOf(session).location.map).toBe('beach');

    const bought = session.dispatch({ type: 'buy', shopId: 'general', itemId: 'tea' });
    expect(bought.status).toBe('accepted');
    expect(snapshotOf(session).money).toBe(37);
    expect(snapshotOf(session).inventory.tea).toBe(2);

    const gift = session.dispatch({ type: 'gift', heroineId: 'mira', itemId: 'tea' });
    expect(gift.events.map((event) => event.type)).toEqual([
      'itemChanged',
      'affectionChanged',
      'dialogueStarted',
    ]);
    expect(snapshotOf(session).inventory.tea).toBe(1);
    expect(snapshotOf(session).giftedToday.mira).toBe(true);

    expect(session.dispatch({ type: 'choose', optionIndex: 0 }).status).toBe('accepted');
    expect(session.dispatch({ type: 'advanceDialogue' }).status).toBe('accepted');

    const activity = session.dispatch({ type: 'activity', activityId: 'read_books' });
    expect(activity.events.map((event) => event.type)).toEqual([
      'statChanged',
      'dialogueStarted',
    ]);
    expect(snapshotOf(session).stats.intellect).toBe(1);
    session.dispatch({ type: 'advanceDialogue' });

    const collected = session.dispatch({ type: 'collectible', collectibleId: 'shell' });
    expect(collected.events).toEqual([
      { type: 'collectibleCollected', collectibleId: 'shell' },
    ]);
    expect(snapshotOf(session).collected.shell).toEqual({ day: 1, slot: 1 });
    expect(session.dispatch({ type: 'collectible', collectibleId: 'shell' }).reason).toBe(
      'already-collected',
    );

    const photo = session.dispatch({ type: 'photo' });
    expect(photo.events).toEqual([{ type: 'photoSaved', photoId: 'photo_1' }]);
    expect(snapshotOf(session).photos).toHaveLength(1);

    expect(
      session.dispatch({
        type: 'interact',
        target: { kind: 'heroine', heroineId: 'mira' },
      }).status,
    ).toBe('accepted');
  });
});

describe('phase gating', () => {
  it('rejects commands before a game starts and notifies nobody', () => {
    const runtime = new FakeRuntime();
    const session = createGame({ runtime, sessionId: 'title' });
    const updates: SessionUpdate[] = [];
    session.subscribe((update) => updates.push(update));

    const result = session.dispatch({ type: 'talk', heroineId: 'mira' });
    expect(result.status).toBe('rejected');
    expect(result.reason).toBe('not-started');
    expect(result.version).toBe(0);
    expect(session.getSnapshot()).toBeNull();
    expect(runtime.commands).toEqual([]);
    expect(updates).toEqual([]);
  });

  it('rejects duplicate start and dialogue-only commands outside dialogue', () => {
    const { runtime, session } = boot();

    expect(session.dispatch({ type: 'start', playerName: 'Again', seed: 1 }).reason).toBe(
      'already-started',
    );
    expect(session.dispatch({ type: 'choose', optionIndex: 0 }).reason).toBe('wrong-phase');
    expect(session.dispatch({ type: 'advanceDialogue' }).reason).toBe('wrong-phase');

    session.dispatch({ type: 'talk', heroineId: 'mira' });
    expect(snapshotOf(session).phase).toBe('dialogue');
    expect(session.dispatch({ type: 'talk', heroineId: 'yuki' }).reason).toBe('wrong-phase');
    expect(session.dispatch({ type: 'save', slot: 1 }).reason).toBe('wrong-phase');
    expect(session.dispatch({ type: 'enter', mapId: 'beach', spawn: 'default' }).reason).toBe(
      'wrong-phase',
    );
    expect(runtime.commands).toEqual(['start', 'talk']);
  });

  it('accepts only load and restart in the ending phase', () => {
    const { runtime, session } = boot();
    playToEnding(session);
    const ending = snapshotOf(session);
    expect(ending.phase).toBe('ending');
    expect(ending.ending).toBe('ending_default');

    const commandsBefore = runtime.commands.length;
    expect(session.dispatch({ type: 'talk', heroineId: 'mira' }).reason).toBe('ended');
    expect(runtime.commands.length).toBe(commandsBefore);

    const restarted = session.dispatch({ type: 'start', playerName: 'Nova', seed: 9 });
    expect(restarted.status).toBe('accepted');
    expect(snapshotOf(session).phase).toBe('exploration');
    expect(snapshotOf(session).playerName).toBe('Nova');
    expect(snapshotOf(session).ending).toBeNull();
  });

  it('requires minigame input, tick or skip once a minigame phase is active', () => {
    const { session } = boot();
    const activity = session.dispatch({ type: 'activity', activityId: 'fishing' });
    expect(activity.status).toBe('accepted');
    expect(snapshotOf(session).phase).toBe('minigame');

    expect(session.dispatch({ type: 'talk', heroineId: 'mira' }).reason).toBe('wrong-phase');
    const resolved = session.dispatch({ type: 'minigameSkip' });
    expect(resolved.status).toBe('accepted');
    expect(snapshotOf(session).phase).toBe('dialogue');
  });
});

describe('port failures', () => {
  it('reports a throwing runtime, preserves the snapshot, and recovers', () => {
    const { runtime, session } = boot();
    const before = snapshotOf(session);
    const updates: SessionUpdate[] = [];
    session.subscribe((update) => updates.push(update));

    runtime.failNextDispatch('storage offline');
    const failed = session.dispatch({ type: 'save', slot: 1 });

    expect(failed.status).toBe('rejected');
    expect(failed.reason).toBe('runtime-error');
    expect(failed.error?.message).toContain('storage offline');
    expect(failed.version).toBe(before.revision);
    expect(session.getSnapshot()).toBe(before);
    expect(updates).toEqual([]);
    expect(session.diagnostics().map((diagnostic) => diagnostic.kind)).toEqual([
      'runtime-error',
    ]);

    const recovered = session.dispatch({ type: 'save', slot: 1 });
    expect(recovered.status).toBe('accepted');
    expect(recovered.version).toBe(before.revision + 1);
  });

  it('treats a missing post-dispatch snapshot as invalid state', () => {
    const { runtime, session } = boot();
    const before = snapshotOf(session);

    runtime.breakNextSnapshot();
    const result = session.dispatch({ type: 'save', slot: 1 });

    expect(result.status).toBe('rejected');
    expect(result.reason).toBe('invalid-state');
    expect(result.version).toBe(before.revision);
    expect(session.getSnapshot()).toBe(before);

    const retry = session.dispatch({ type: 'save', slot: 1 });
    expect(retry.status).toBe('accepted');
    expect(retry.version).toBe(before.revision + 1);
  });

  it('maps a rejection without a reason to invalid-payload', () => {
    const { runtime, session } = boot();
    runtime.rejectNextWithNullReason();

    const result = session.dispatch({ type: 'save', slot: 1 });
    expect(result.status).toBe('rejected');
    expect(result.reason).toBe('invalid-payload');
    expect(result.version).toBe(1);
  });
});

describe('listener ordering and failures', () => {
  it('installs each snapshot before notifying listeners', () => {
    const runtime = new FakeRuntime();
    const session = createGame({ runtime, sessionId: 'install-order' });
    const observations: { revision: number; live: boolean; phase: string | null }[] = [];
    session.subscribe((update) => {
      const live = session.getSnapshot();
      observations.push({
        revision: update.snapshot?.revision ?? -1,
        live: live === update.snapshot,
        phase: live?.phase ?? null,
      });
    });

    session.dispatch({ type: 'start', playerName: 'Alex', seed: 7 });
    session.dispatch({ type: 'talk', heroineId: 'mira' });

    expect(observations).toEqual([
      { revision: 1, live: true, phase: 'exploration' },
      { revision: 2, live: true, phase: 'dialogue' },
    ]);
    expect(session.getSnapshot()?.revision).toBe(2);
  });

  it('rejects commands issued re-entrantly from a listener', () => {
    const { runtime, session } = boot();
    const nestedResults: CommandResult[] = [];
    let nestedCalls = 0;

    session.subscribe(() => {
      if (nestedCalls > 0) return;
      nestedCalls += 1;
      nestedResults.push(session.dispatch({ type: 'save', slot: 3 }));
    });

    const outer = session.dispatch({ type: 'save', slot: 2 });
    expect(outer.status).toBe('accepted');
    expect(nestedResults.length).toBe(1);
    const nested = nestedResults[0];
    expect(nested?.status).toBe('rejected');
    expect(nested?.reason).toBe('reentrant-dispatch');
    expect(nested?.version).toBe(2);
    expect(runtime.commands).toEqual(['start', 'save']);
    expect(snapshotOf(session).revision).toBe(2);
  });

  it('isolates listener exceptions and records them', () => {
    const runtime = new FakeRuntime();
    const reported: SessionDiagnostic[] = [];
    const session = createGame({
      runtime,
      sessionId: 'listener-errors',
      onListenerError: (diagnostic) => reported.push(diagnostic),
    });
    expect(session.dispatch({ type: 'start', playerName: 'Alex', seed: 7 }).status).toBe(
      'accepted',
    );
    const received: SessionUpdate[] = [];

    expect(session.diagnostics()).toEqual([]);
    session.subscribe(() => {
      throw new Error('view blew up');
    });
    session.subscribe((update) => received.push(update));

    const result = session.dispatch({ type: 'save', slot: 1 });
    expect(result.status).toBe('accepted');
    expect(received.length).toBe(1);
    expect(session.diagnostics().map((diagnostic) => diagnostic.kind)).toEqual([
      'listener-error',
    ]);
    expect(session.diagnostics()[0]?.message).toBe('view blew up');
    expect(reported).toEqual([{ kind: 'listener-error', message: 'view blew up' }]);
  });
});

describe('lifecycle and isolation', () => {
  it('stops notifying after unsubscribe and cleans up the runtime on dispose', () => {
    const { runtime, session } = boot();
    const updates: SessionUpdate[] = [];
    const unsubscribe = session.subscribe((update) => updates.push(update));

    expect(session.dispatch({ type: 'save', slot: 1 }).status).toBe('accepted');
    expect(updates.length).toBe(1);

    unsubscribe();
    expect(session.dispatch({ type: 'save', slot: 2 }).status).toBe('accepted');
    expect(updates.length).toBe(1);

    session.dispose();
    expect(runtime.unsubscribeCalls).toBe(1);
    expect(runtime.disposeCalls).toBe(1);
    expect(session.getSnapshot()).toBeNull();

    const afterDispose = session.dispatch({ type: 'save', slot: 3 });
    expect(afterDispose.status).toBe('rejected');
    expect(afterDispose.reason).toBe('disposed');
    expect(runtime.commands).toEqual(['start', 'save', 'save']);

    session.dispose();
    expect(runtime.disposeCalls).toBe(1);
  });

  it('does not deliver out-of-band runtime facts after dispose', () => {
    const { runtime, session } = boot();
    const updates: SessionUpdate[] = [];
    session.subscribe((update) => updates.push(update));

    runtime.emit({ type: 'journalEntryAdded', key: 'note', title: 'A note' });
    expect(updates.length).toBe(1);
    expect(updates[0]?.result).toBeNull();
    expect(updates[0]?.events).toEqual([
      { type: 'journalEntryAdded', key: 'note', title: 'A note' },
    ]);
    expect(snapshotOf(session).revision).toBe(1);

    session.dispose();
    runtime.emit({ type: 'journalEntryAdded', key: 'late', title: 'Late' });
    expect(updates.length).toBe(1);
  });

  it('keeps sessions isolated and gives each its own runtime ownership', () => {
    const first = boot(11, 'first');
    const second = boot(22, 'second');

    first.session.dispatch({ type: 'talk', heroineId: 'mira' });
    expect(snapshotOf(first.session).affection.mira).toBe(1);
    expect(snapshotOf(second.session).affection.mira).toBe(0);
    expect(first.session.getSnapshot()).not.toBe(second.session.getSnapshot());

    first.session.dispose();
    expect(first.runtime.disposeCalls).toBe(1);
    expect(second.runtime.disposeCalls).toBe(0);
    expect(second.session.getSnapshot()?.sessionId).toBe('second');
  });

  it('adopts a snapshot that the runtime already holds', () => {
    const seeded = new FakeRuntime();
    seeded.dispatch({ type: 'start', playerName: 'Loaded', seed: 3 });
    const session = createGame({ runtime: seeded, sessionId: 'preloaded' });

    const snapshot = snapshotOf(session);
    expect(snapshot.revision).toBe(1);
    expect(snapshot.playerName).toBe('Loaded');
    expect(snapshot.phase).toBe('exploration');

    expect(session.dispatch({ type: 'start', playerName: 'Again', seed: 4 }).reason).toBe(
      'already-started',
    );
  });
});

describe('save and load commands', () => {
  it('loads a stored save and publishes the loaded slot', () => {
    const { session } = boot();
    session.dispatch({ type: 'save', slot: 1 });
    session.dispatch({ type: 'buy', shopId: 'general', itemId: 'tea' });
    expect(snapshotOf(session).money).toBe(37);

    const loaded = session.dispatch({ type: 'load', slot: 1 });
    expect(loaded.status).toBe('accepted');
    expect(loaded.events).toEqual([{ type: 'sessionLoaded', slot: 1 }]);
    expect(snapshotOf(session).money).toBe(40);
  });

  it('loads before start and rejects missing saves', () => {
    const source = new FakeRuntime();
    source.dispatch({ type: 'start', playerName: 'Stored', seed: 5 });
    const stored = source.snapshot();
    if (stored === null) throw new Error('expected a seeded snapshot');

    const runtime = new FakeRuntime();
    runtime.storeSave(2, stored.state, 'exploration');
    const session = createGame({ runtime, sessionId: 'load-first' });

    const missing = session.dispatch({ type: 'load', slot: 3 });
    expect(missing.status).toBe('rejected');
    expect(missing.reason).toBe('load-failed');
    expect(session.getSnapshot()).toBeNull();

    const loaded = session.dispatch({ type: 'load', slot: 2 });
    expect(loaded.status).toBe('accepted');
    expect(loaded.version).toBe(1);
    expect(snapshotOf(session).playerName).toBe('Stored');
    expect(snapshotOf(session).phase).toBe('exploration');
  });
});
