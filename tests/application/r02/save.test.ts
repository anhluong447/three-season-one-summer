import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EngineRuntime } from '@application/game/engineRuntime';
import { HeadlessGame } from '@application/game/headlessGame';
import { createMemoryStorage, SaveStore, type StoragePort } from '@application/save/saveStore';
import { createGame, type GameSession } from '@application/session/createGame';
import type { MapRecord } from '@domain/content/types';
import { GameState, type GameStateData } from '@domain/session/state';
import { decodeEnvelope, saveKey, legacySaveKey, RENAISSANCE_SAVE_PREFIX } from '@domain/save/codec';
import { createCatalog, stableJson, createHeadless } from './support/parity';

const FIXTURES = path.resolve(__dirname, '..', '..', 'legacy', 'fixtures');
const catalog = createCatalog();
const CLOCK = 1767225600000;

function fixture(kind: 'v1' | 'v2', name: string): {
  raw: string;
  slot: string | number;
  expected: Record<string, Record<string, unknown>>;
  mutation?: string;
} {
  const file = path.join(FIXTURES, kind, name + '.json');
  const record = JSON.parse(fs.readFileSync(file, 'utf8')) as {
    raw: string;
    slot: string | number;
    expected: Record<string, Record<string, unknown>>;
    mutation?: string;
  };
  return record;
}

function normalized(migrated: Record<string, unknown>): GameStateData {
  const probe = new GameState(catalog.config, catalog.heroineIds, () => CLOCK);
  probe.deserialize(migrated);
  return probe.serialize();
}

function storeFor(raw: string | null, slot: string | number = 1, maxBytes?: number): SaveStore {
  return new SaveStore({
    storage: createMemoryStorage(raw === null ? {} : { [legacySaveKey(slot as 'auto' | 1 | 2 | 3)]: raw }),
    heroineIds: catalog.heroineIds,
    ...(maxBytes === undefined ? {} : { maxBytes }),
  });
}

describe('R02.10 V1/V2 save compatibility (C031/C032)', () => {
  it('every real V1 writer fixture loads, migrates and normalizes like the legacy oracle', () => {
    const files = fs.readdirSync(path.join(FIXTURES, 'v1')).filter((name) => name.endsWith('.json'));
    let checked = 0;
    for (const file of files) {
      const record = fixture('v1', file.replace(/\.json$/, ''));
      const slot = (record.slot === 'auto' ? 'auto' : record.slot) as 'auto' | 1 | 2 | 3;
      const store = storeFor(record.raw, slot);
      const loaded = store.load(slot);
      const expected = record.expected['v2FromV1'] as {
        loadOk?: boolean;
        state?: Record<string, unknown>;
      };
      if (expected.loadOk === false) {
        expect(loaded.ok).toBe(false);
        continue;
      }
      expect(loaded.ok).toBe(true);
      if (!loaded.ok) continue;
      expect(loaded.promoted).toBe(true);
      expect(loaded.state.version).toBe(2);
      expect(stableJson(normalized(loaded.state))).toBe(stableJson(expected.state));
      // The legacy payload is never rewritten by a load.
      if (record.raw.includes('"version":1')) expect(store.exportPayload(slot)).toContain('"version":1');
      checked += 1;
    }
    expect(checked).toBeGreaterThan(5);
  });

  it('rejects corrupt, shapeless and missing-state payloads without inventing a save', () => {
    const cases: [string, string][] = [
      ['v1_variant_corrupt_json', 'invalid-json'],
      ['v1_variant_invalid_shape', 'missing-state'],
      ['v1_variant_missing_state', 'missing-state'],
    ];
    for (const [name, reason] of cases) {
      const record = fixture('v1', name);
      const loaded = storeFor(record.raw).load(1);
      expect(loaded.ok).toBe(false);
      if (!loaded.ok) expect(loaded.reason).toBe(reason);
    }
  });

  it('current V2 fixtures round-trip through the new namespace unchanged', () => {
    const files = fs.readdirSync(path.join(FIXTURES, 'v2')).filter((name) => name.endsWith('.json'));
    for (const file of files) {
      const record = fixture('v2', file.replace(/\.json$/, ''));
      const slot = (record.slot === 'auto' ? 'auto' : record.slot) as 'auto' | 1 | 2 | 3;
      const loaded = storeFor(record.raw, slot).load(slot);
      expect(loaded.ok).toBe(true);
      if (!loaded.ok) continue;
      const expected = record.expected['v2'] as { state?: Record<string, unknown> };
      expect(stableJson(normalized(loaded.state))).toBe(stableJson(expected.state));

      const memory = createMemoryStorage({ [legacySaveKey(slot)]: record.raw });
      const store = new SaveStore({ storage: memory, heroineIds: catalog.heroineIds });
      expect(store.save(slot, loaded.state, loaded.meta).ok).toBe(true);
      expect(memory.getItem(saveKey(slot))).not.toBeNull();
      expect(memory.getItem(legacySaveKey(slot))).toBe(record.raw);
      const again = store.load(slot);
      expect(again.ok).toBe(true);
      if (again.ok) expect(stableJson(again.state)).toBe(stableJson(loaded.state));
      expect(saveKey(slot).startsWith(RENAISSANCE_SAVE_PREFIX)).toBe(true);
    }
  });

  it('a rejected load leaves the live session untouched and keeps playing', () => {
    const game = new HeadlessGame(catalog, { now: () => CLOCK, storage: createMemoryStorage() });
    try {
      game.dispatch({ type: 'newGame', name: 'Safe', seed: 42 });
      const before = stableJson(game.getState());
      const failure = game.engine.applyLoadedState({ version: 2, day: 4, location: { map: 'nowhere', x: 1, y: 1 } });
      expect(failure).toBe('unknown-map');
      expect(stableJson(game.getState())).toBe(before);
      expect(game.dispatch({ type: 'load', slot: 2 })).toBe(false);
      expect(stableJson(game.getState())).toBe(before);
    } finally {
      game.dispose();
    }
  });

  it('four slots, autosave, list/remove and RNG continuation after a load', () => {
    const memory = createMemoryStorage();
    const game = new HeadlessGame(catalog, { now: () => CLOCK, storage: memory });
    try {
      game.dispatch({ type: 'newGame', name: 'Slots', seed: 123 });
      expect(game.dispatch({ type: 'save', slot: 1 })).toBe(true);
      expect(game.dispatch({ type: 'save', slot: 'auto' })).toBe(true);
      expect(game.dispatch({ type: 'save', slot: 3 })).toBe(true);
      const entries = game.dispatch({ type: 'listSaves' }) as { slot: string | number; exists: boolean; meta?: { name: string; place: string; hearts: number[] } }[];
      expect(entries.map((entry) => [entry.slot, entry.exists])).toEqual([
        ['auto', true],
        [1, true],
        [2, false],
        [3, true],
      ]);
      expect(entries[1]?.meta?.name).toBe('Slots');
      expect(entries[1]?.meta?.place).toBe('Your Room');
      expect(entries[1]?.meta?.hearts).toHaveLength(3);

      const next = game.engine.state.rng.next();
      expect(game.dispatch({ type: 'load', slot: 1 })).toBe(true);
      expect(game.engine.state.rng.next()).toBe(next);

      expect(game.dispatch({ type: 'removeSave', slot: 1 })).toBe(true);
      const after = game.dispatch({ type: 'listSaves' }) as { slot: string | number; exists: boolean }[];
      expect(after.find((entry) => entry.slot === 1)?.exists).toBe(false);
      expect(after.find((entry) => entry.slot === 'auto')?.exists).toBe(true);
    } finally {
      game.dispose();
    }
  });

  it('hides deleted native and legacy slots without changing legacy bytes, including corrupt slots', () => {
    const legacy = fixture('v2', 'v2_fresh_slot1').raw;
    for (const [native, old] of [[null, null], [legacy, null], [null, legacy], [legacy, legacy], ['{broken', legacy]] as const) {
      const initial: Record<string, string> = {};
      if (native !== null) initial[saveKey(1)] = native;
      if (old !== null) initial[legacySaveKey(1)] = old;
      const memory = createMemoryStorage(initial);
      const store = new SaveStore({ storage: memory, heroineIds: catalog.heroineIds });
      if (native === '{broken') expect(store.load(1)).toEqual({ ok: false, reason: 'invalid-json' });
      expect(store.remove(1)).toEqual({ ok: true });
      expect(store.remove(1)).toEqual({ ok: true });
      expect(store.load(1)).toEqual({ ok: false, reason: 'empty' });
      expect(store.list().find((entry) => entry.slot === 1)).toEqual({ slot: 1, exists: false });
      expect(store.hasAny()).toBe(false);
      expect(store.exportPayload(1)).toBeNull();
      expect(store.exportLegacyPayload(1)).toBe(old);
      expect(memory.getItem(legacySaveKey(1))).toBe(old);
      const imported = store.importPayload(legacy);
      expect(imported.ok).toBe(true);
      if (imported.ok) {
        expect(store.save(1, imported.state, imported.meta)).toEqual({ ok: true });
        expect(store.load(1).ok).toBe(true);
        expect(memory.getItem(legacySaveKey(1))).toBe(old);
      }
    }
  });

  it('reports failed deletion and leaves both copies intact', () => {
    const legacy = fixture('v2', 'v2_fresh_slot1').raw;
    for (const failure of ['quota', 'denied'] as const) {
      const memory = createMemoryStorage({ [saveKey(1)]: legacy, [legacySaveKey(1)]: legacy });
      const storage: StoragePort = {
        getItem: (key) => memory.getItem(key),
        setItem: () => { throw new Error(failure === 'quota' ? 'QuotaExceededError' : 'SecurityError'); },
        removeItem: (key) => memory.removeItem(key),
      };
      const store = new SaveStore({ storage, heroineIds: catalog.heroineIds });
      expect(store.remove(1)).toEqual({ ok: false, reason: failure === 'quota' ? 'quota' : 'storage-denied' });
      expect(memory.getItem(saveKey(1))).toBe(legacy);
      expect(memory.getItem(legacySaveKey(1))).toBe(legacy);
      const game = new HeadlessGame(catalog, { storage });
      expect(game.dispatch({ type: 'removeSave', slot: 1 })).toBe(false);
      game.dispose();
    }
  });

  it('storage failures and bounds never corrupt or invent a save', () => {
    let fail: 'quota' | 'denied' | null = null;
    const base = createMemoryStorage();
    const storage: StoragePort = {
      getItem: (key) => base.getItem(key),
      setItem: (key, value) => {
        if (fail === 'quota') throw new Error('QuotaExceededError: quota exceeded');
        if (fail === 'denied') throw new Error('SecurityError: access denied');
        base.setItem(key, value);
      },
      removeItem: (key) => base.removeItem(key),
    };
    const store = new SaveStore({ storage, heroineIds: catalog.heroineIds, maxBytes: 4096 });
    const state = new GameState(catalog.config, catalog.heroineIds, () => CLOCK);
    state.newGame('Storage', 42);
    const meta = {
      version: 2,
      savedAt: CLOCK,
      name: 'Storage',
      day: 1,
      slot: 0,
      place: 'Your Room',
      hearts: [0, 0, 0],
    };
    const first = store.save(1, state.serialize(), meta);
    expect(first.ok).toBe(true);
    const previous = base.getItem(saveKey(1));
    fail = 'quota';
    expect(store.save(1, state.serialize(), meta)).toEqual({ ok: false, reason: 'quota' });
    expect(base.getItem(saveKey(1))).toBe(previous);
    fail = 'denied';
    expect(store.save(1, state.serialize(), meta)).toEqual({ ok: false, reason: 'storage-denied' });
    fail = null;

    expect(store.importPayload('{broken')).toEqual({ ok: false, reason: 'invalid-json' });
    expect(store.importPayload(JSON.stringify({ meta: {}, state: { version: 99, location: { map: 'home', x: 1, y: 1 } } }))).toEqual({
      ok: false,
      reason: 'future-version',
    });
    const polluted = JSON.parse('{"meta":{},"state":{"version":2,"__proto__":{"x":1},"location":{"map":"home","x":1,"y":1}}}') as unknown;
    expect(store.importPayload(JSON.stringify(polluted))).toEqual({ ok: false, reason: 'prototype-key' });
    let deep: Record<string, unknown> = { version: 2, location: { map: 'home', x: 1, y: 1 } };
    for (let index = 0; index < 40; index += 1) deep = { nested: deep };
    expect(store.importPayload(JSON.stringify({ meta: {}, state: deep }))).toEqual({ ok: false, reason: 'too-deep' });
    expect(store.importPayload(JSON.stringify({ meta: {}, state: { version: 2, location: { map: 'home', x: 1, y: 1 } }, padding: 'x'.repeat(5000) }))).toEqual({
      ok: false,
      reason: 'too-large',
    });
  });

  it('import/export is explicit, bounded and does not duplicate event rewards', () => {
    const source = createMemoryStorage();
    const a = new HeadlessGame(catalog, { now: () => CLOCK, storage: source });
    const b = new HeadlessGame(catalog, { now: () => CLOCK, storage: createMemoryStorage() });
    try {
      a.dispatch({ type: 'newGame', name: 'Export', seed: 77 });
      expect(a.dispatch({ type: 'save', slot: 2 })).toBe(true);
      const payload = a.dispatch({ type: 'exportSave', slot: 2 }) as string;
      expect(typeof payload).toBe('string');
      expect(b.dispatch({ type: 'importSave', payload })).toBe(true);
      expect(stableJson(b.getState())).toBe(stableJson(a.getState()));
      expect(b.dispatch({ type: 'importSave', payload: payload.replace('"state":{"version":2', '"state":{"version":3') })).toBe(false);
      const before = stableJson(b.getState());
      const eventCount = b.engine.state.eventLog['e_mira_first']?.count ?? 0;
      expect(b.dispatch({ type: 'importSave', payload })).toBe(true);
      expect(b.engine.state.eventLog['e_mira_first']?.count ?? 0).toBe(eventCount);
      expect(stableJson(b.getState())).toBe(before);
    } finally {
      a.dispose();
      b.dispose();
    }
  });

  it('decoded state reports future versions and prefixed keys explicitly', () => {
    expect(saveKey(1)).toBe('threeSeasons.renaissance.save.1');
    expect(legacySaveKey('auto')).toBe('threeSeasons.save.auto');
    const decoded = decodeEnvelope(JSON.stringify({ meta: {}, state: { version: 3 } }), {
      heroineIds: catalog.heroineIds,
    });
    expect(decoded).toEqual({ ok: false, reason: 'future-version' });
  });
});

const VALID_LOCATION = { map: 'home', x: 5, y: 6, dir: 'down' } as const;

function envelope(state: Record<string, unknown>): string {
  return JSON.stringify({ meta: { version: 2 }, state, flowLocation: null });
}

function countingStorage(initial?: Readonly<Record<string, string>>): {
  readonly storage: StoragePort;
  readonly writes: { count: number };
} {
  const memory = createMemoryStorage(initial);
  const writes = { count: 0 };
  return {
    writes,
    storage: {
      getItem: (key) => memory.getItem(key),
      setItem: (key, value) => {
        writes.count += 1;
        memory.setItem(key, value);
      },
      removeItem: (key) => memory.removeItem(key),
    },
  };
}

function snapshotOf(session: GameSession): NonNullable<ReturnType<GameSession['getSnapshot']>> {
  const snapshot = session.getSnapshot();
  if (snapshot === null) throw new Error('expected a live snapshot');
  return snapshot;
}

function settleIntro(session: GameSession): void {
  for (let step = 0; step < 100; step += 1) {
    if (snapshotOf(session).phase !== 'dialogue') return;
    expect(session.dispatch({ type: 'advanceDialogue' }).status).toBe('accepted');
  }
  throw new Error('intro did not settle');
}

function sessionHarness(initial?: Readonly<Record<string, string>>): {
  readonly session: GameSession;
  readonly writes: { count: number };
} {
  const counted = countingStorage(initial);
  const runtime = new EngineRuntime({
    catalog,
    now: () => CLOCK,
    storage: counted.storage,
  });
  return { session: createGame({ runtime, sessionId: 'load-purity' }), writes: counted.writes };
}

/** Transient engine surfaces a rejected load must leave untouched. */
function engineTransients(game: HeadlessGame): string {
  return stableJson({
    pending: game.engine.pending,
    settlement: game.engine.lastSettle,
    dialogue: game.engine.dialogue.snapshotSession(),
    warnings: game.getWarnings(),
  });
}

/**
 * A save that passes envelope decoding but violates the normalized contract:
 * `load` must reject it, `list` must call it corrupt, and the engine must never
 * commit it. The first entry is the reported defect (`photos: 1`).
 */
const MALFORMED_STATES: readonly (readonly [string, Record<string, unknown>])[] = [
  ['photos as a scalar', { version: 2, photos: 1, location: VALID_LOCATION }],
  ['photos with a null entry', { version: 2, photos: [null], location: VALID_LOCATION }],
  ['relationship entry without scars', { version: 2, relationship: { mira: {} }, location: VALID_LOCATION }],
  ['scar without steps', { version: 2, relationship: { mira: { scars: [{ id: 's' }] } }, location: VALID_LOCATION }],
  ['rival entry without intel', { version: 2, rival: { mira: {} }, location: VALID_LOCATION }],
  [
    'promise without effect arrays',
    { version: 2, promises: { byId: { p1: { id: 'p1' } }, history: [] }, location: VALID_LOCATION },
  ],
  [
    'rumor without subject arrays',
    { version: 2, rumors: { active: [{}], knownByPlayer: [], history: [] }, location: VALID_LOCATION },
  ],
  ['memory without participants', { version: 2, memories: { recorded: [{ id: 'm' }] }, location: VALID_LOCATION }],
  ['journal with a null entry', { version: 2, journal: [null], location: VALID_LOCATION }],
  ['event log with a null entry', { version: 2, eventLog: { e: null }, location: VALID_LOCATION }],
  ['collected with a null entry', { version: 2, collected: { shell_1: null }, location: VALID_LOCATION }],
  [
    'knowledge schedule as null',
    { version: 2, knowledge: { schedule: null, bio: {}, gifts: {} }, location: VALID_LOCATION },
  ],
  [
    'meaningful contact without history',
    { version: 2, meaningfulContact: { mira: { count: 1 } }, location: VALID_LOCATION },
  ],
  ['location as a string', { version: 2, location: 'home' }],
  ['location with a non-numeric x', { version: 2, location: { map: 'home', x: '5', y: 6, dir: 'down' } }],
  ['player name as a number', { version: 2, playerName: 5, location: VALID_LOCATION }],
  ['flag with an object value', { version: 2, flags: { k: {} }, location: VALID_LOCATION }],
];

describe('R02.11 load contract validation and rejection purity', () => {
  it('rejects malformed nested payloads in both namespaces and lists them as corrupt', () => {
    for (const [label, state] of MALFORMED_STATES) {
      for (const namespace of ['native', 'legacy'] as const) {
        const key = namespace === 'native' ? saveKey(2) : legacySaveKey(2);
        const counted = countingStorage({ [key]: envelope(state) });
        const store = new SaveStore({ storage: counted.storage, heroineIds: catalog.heroineIds });
        expect(store.load(2), `${label} (${namespace})`).toEqual({ ok: false, reason: 'invalid-shape' });
        expect(store.list().find((entry) => entry.slot === 2), `${label} (${namespace})`).toEqual({
          slot: 2,
          exists: false,
          corrupt: true,
        });
        expect(store.hasAny()).toBe(false);
        expect(counted.writes.count, `${label} (${namespace})`).toBe(0);
      }
    }
  });

  it('keeps valid V1 partial and missing-field payloads loadable, listable and engine-loadable', () => {
    const names = [
      'v1_variant_missing_fields',
      'v1_variant_partial_nested',
      'v1_variant_no_forecast',
      'v1_variant_unknown_fields',
    ];
    for (const name of names) {
      const record = fixture('v1', name);
      const slot = (record.slot === 'auto' ? 'auto' : record.slot) as 'auto' | 1 | 2 | 3;
      const store = storeFor(record.raw, slot);
      const loaded = store.load(slot);
      expect(loaded.ok, name).toBe(true);
      if (!loaded.ok) continue;
      expect(store.list().find((entry) => entry.slot === slot)?.exists, name).toBe(true);
      const game = new HeadlessGame(catalog, { now: () => CLOCK, storage: createMemoryStorage() });
      try {
        expect(game.engine.applyLoadedState(loaded.state), name).toBeNull();
        expect(Array.isArray(game.engine.state.photos), name).toBe(true);
        expect(game.dispatch({ type: 'rest' }), name).not.toBe(false);
      } finally {
        game.dispose();
      }
    }
  });

  it('validates the normalized contract on a probe before touching live state, RNG or the world', () => {
    const base = createCatalog();
    const sealed: MapRecord = { id: 'sealed', rows: ['bb', 'bb'] };
    const sealedCatalog = { ...base, maps: { ...base.maps, sealed } };
    const game = new HeadlessGame(sealedCatalog, { now: () => CLOCK, storage: createMemoryStorage() });
    try {
      game.dispatch({ type: 'newGame', name: 'Probe', seed: 5 });
      const before = stableJson(game.getState());
      const rngBefore = game.engine.state.rng.state;
      const transientsBefore = engineTransients(game);
      const cases: readonly Record<string, unknown>[] = [
        { version: 2, photos: 1, location: VALID_LOCATION },
        { version: 2, relationship: { mira: {} }, location: VALID_LOCATION },
        { version: 2, location: { map: 'home', x: '5', y: 6, dir: 'down' } },
        { version: 2, location: { map: 'sealed', x: 0, y: 0, dir: 'down' } },
      ];
      for (const state of cases) {
        expect(game.engine.applyLoadedState(state), JSON.stringify(state)).not.toBeNull();
        expect(stableJson(game.getState()), JSON.stringify(state)).toBe(before);
        expect(game.engine.state.rng.state, JSON.stringify(state)).toBe(rngBefore);
        expect(engineTransients(game), JSON.stringify(state)).toBe(transientsBefore);
      }
      // The next valid action runs on the untouched engine, not a poisoned one.
      expect(game.dispatch({ type: 'rest' })).not.toBe(false);
    } finally {
      game.dispose();
    }
  });

  it('a rejected slot load never mutates live state or consumes randomness in either namespace', () => {
    for (const namespace of ['native', 'legacy'] as const) {
      const key = namespace === 'native' ? saveKey(2) : legacySaveKey(2);
      const counted = countingStorage({
        [key]: envelope({ version: 2, photos: 1, location: VALID_LOCATION }),
      });
      const game = new HeadlessGame(catalog, { now: () => CLOCK, storage: counted.storage });
      const control = new HeadlessGame(catalog, { now: () => CLOCK, storage: createMemoryStorage() });
      try {
        game.dispatch({ type: 'newGame', name: 'Purity', seed: 9 });
        control.dispatch({ type: 'newGame', name: 'Purity', seed: 9 });
        const before = stableJson(game.getState());
        const rngBefore = game.engine.state.rng.state;
        const transientsBefore = engineTransients(game);
        expect(game.dispatch({ type: 'load', slot: 2 }), namespace).toBe(false);
        expect(stableJson(game.getState()), namespace).toBe(before);
        expect(game.engine.state.rng.state, namespace).toBe(rngBefore);
        expect(engineTransients(game), namespace).toBe(transientsBefore);
        expect(counted.writes.count, namespace).toBe(0);
        expect(game.dispatch({ type: 'rest' }), namespace).not.toBe(false);
        expect(control.dispatch({ type: 'rest' }), namespace).not.toBe(false);
        expect(stableJson(game.getState()), namespace).toBe(stableJson(control.getState()));
      } finally {
        game.dispose();
        control.dispose();
      }
    }
  });

  it('a session rejected load leaves the live engine playable and identical to a control session', () => {
    for (const namespace of ['native', 'legacy'] as const) {
      const key = namespace === 'native' ? saveKey(2) : legacySaveKey(2);
      const injected = sessionHarness({
        [key]: envelope({ version: 2, photos: 1, location: VALID_LOCATION }),
      });
      const control = sessionHarness();
      try {
        for (const harness of [injected, control]) {
          expect(harness.session.dispatch({ type: 'start', playerName: 'Ada', seed: 42 }).status, namespace).toBe(
            'accepted',
          );
          settleIntro(harness.session);
        }
        const before = stableJson(snapshotOf(injected.session));
        const writesBefore = injected.writes.count;
        const rejected = injected.session.dispatch({ type: 'load', slot: 2 });
        expect(rejected.status, namespace).toBe('rejected');
        expect(rejected.reason, namespace).toBe('load-failed');
        expect(stableJson(snapshotOf(injected.session)), namespace).toBe(before);
        expect(injected.writes.count, namespace).toBe(writesBefore);
        // A later valid action proves the engine itself, not only the cached
        // session snapshot, survived the rejection.
        expect(injected.session.dispatch({ type: 'rest' }).status, namespace).toBe('accepted');
        expect(control.session.dispatch({ type: 'rest' }).status, namespace).toBe('accepted');
        settleIntro(injected.session);
        settleIntro(control.session);
        expect(stableJson(snapshotOf(injected.session)), namespace).toBe(
          stableJson(snapshotOf(control.session)),
        );
        expect(snapshotOf(injected.session).rngState, namespace).toBe(snapshotOf(control.session).rngState);
      } finally {
        injected.session.dispose();
        control.session.dispose();
      }
    }
  });
});

/**
 * Hostile payloads that decode structurally but cannot be played: typed numeric
 * fields, incomplete relationship records and unusable gift knowledge. Every
 * case must reject in both namespaces, leave the bytes alone and leave a live
 * engine untouched.
 */
const HOSTILE_TYPED_FIELDS: readonly (readonly [string, Record<string, unknown>])[] = [
  ['day as an object', { day: { toString: 1, valueOf: 1 } }],
  ['money as an object', { money: { toString: 1, valueOf: 1 } }],
  ['slot as an array', { slot: [1] }],
  ['stat as an object', { stats: { charm: { valueOf: 1 } } }],
  ['relationship as an array', { relationship: [] }],
  ['rival as a string', { rival: 'rival' }],
  ['promises as an array', { promises: [] }],
];

const MALFORMED_V2_FIELDS: readonly (readonly [string, Record<string, unknown>])[] = [
  ['day as a numeric string', { day: '3' }],
  ['money as an object', { money: { toString: 1, valueOf: 1 } }],
  ['slot as an array', { slot: [1] }],
  ['stat as a string', { stats: { charm: '4' } }],
];

const COMPLETE_RELATIONSHIP = {
  trust: 50,
  security: 50,
  resentment: 0,
  commitment: 'none',
  status: 'unmet',
  scars: [] as unknown[],
  lastMeaningfulContactDay: null,
  neglectDays: 0,
  lastRepairedDay: null,
};

const MALFORMED_RELATIONSHIPS: readonly (readonly [string, Record<string, unknown>])[] = [
  ['missing every scalar member', { scars: [] }],
  [
    'missing the scar list',
    {
      trust: 50,
      security: 50,
      resentment: 0,
      commitment: 'none',
      status: 'unmet',
      lastMeaningfulContactDay: null,
      neglectDays: 0,
      lastRepairedDay: null,
    },
  ],
  ['missing an explicit nullable member', { ...COMPLETE_RELATIONSHIP, lastRepairedDay: undefined }],
];

const MALFORMED_GIFTS: readonly (readonly [string, Record<string, unknown>])[] = [
  ['a string entry', { mira: 'love' }],
  ['an array entry', { mira: [] }],
  ['a null entry', { mira: null }],
  ['an object level', { mira: { wristband: {} } }],
  ['an array level', { mira: { wristband: [] } }],
];

describe('R02.12 hostile values, save validation and catalog consistency', () => {
  it('rejects typed fields without running coercion or touching either namespace', () => {
    for (const version of [1, 2] as const) {
      for (const [label, fields] of HOSTILE_TYPED_FIELDS) {
        const state = { version, ...fields, location: VALID_LOCATION };
        const raw = envelope(state);
        expect(decodeEnvelope(raw, { heroineIds: catalog.heroineIds }), `${label} v${version}`).toEqual({
          ok: false,
          reason: 'invalid-shape',
        });
        for (const namespace of ['native', 'legacy'] as const) {
          const key = namespace === 'native' ? saveKey(2) : legacySaveKey(2);
          const counted = countingStorage({ [key]: raw });
          const store = new SaveStore({ storage: counted.storage, heroineIds: catalog.heroineIds });
          expect(store.load(2), `${label} v${version} (${namespace})`).toEqual({ ok: false, reason: 'invalid-shape' });
          expect(store.list().find((entry) => entry.slot === 2), `${label} v${version} (${namespace})`).toEqual({
            slot: 2,
            exists: false,
            corrupt: true,
          });
          expect(counted.writes.count, `${label} v${version} (${namespace})`).toBe(0);
          expect(counted.storage.getItem(key), `${label} v${version} (${namespace})`).toBe(raw);
        }
      }
    }
  });

  it('keeps the shipped V1 numeric-string tolerance after rejecting typed values', () => {
    const loaded = storeFor(
      envelope({
        version: 1,
        day: '4',
        slot: '2',
        money: '70',
        stats: { charm: '3' },
        location: VALID_LOCATION,
      }),
    ).load(1);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(loaded.promoted).toBe(true);
    expect(loaded.state.day).toBe(4);
    expect(loaded.state.slot).toBe(2);
    expect(loaded.state.money).toBe(70);
    expect((loaded.state.stats as Record<string, unknown>)['charm']).toBe(3);
  });

  it('rejects malformed V2 fields on the encoded form before migration coerces them', () => {
    for (const [label, fields] of MALFORMED_V2_FIELDS) {
      const state = { version: 2, ...fields, location: VALID_LOCATION };
      expect(decodeEnvelope(envelope(state), { heroineIds: catalog.heroineIds }), label).toEqual({
        ok: false,
        reason: 'invalid-shape',
      });
      const counted = countingStorage({ [saveKey(2)]: envelope(state) });
      const store = new SaveStore({ storage: counted.storage, heroineIds: catalog.heroineIds });
      expect(store.load(2), label).toEqual({ ok: false, reason: 'invalid-shape' });
      expect(counted.writes.count, label).toBe(0);

      const game = new HeadlessGame(catalog, { now: () => CLOCK, storage: createMemoryStorage() });
      try {
        game.dispatch({ type: 'newGame', name: 'Before', seed: 21 });
        const before = stableJson(game.getState());
        expect(game.engine.applyLoadedState(state), label).toBe('invalid-state');
        expect(stableJson(game.getState()), label).toBe(before);
      } finally {
        game.dispose();
      }
    }
  });

  it('requires every scalar member and the scar list of a supplied relationship record', () => {
    const complete = { version: 2, relationship: { mira: COMPLETE_RELATIONSHIP }, location: VALID_LOCATION };
    const accepted = new HeadlessGame(catalog, { now: () => CLOCK, storage: createMemoryStorage() });
    try {
      expect(accepted.engine.applyLoadedState(complete)).toBeNull();
    } finally {
      accepted.dispose();
    }

    for (const [label, relationship] of MALFORMED_RELATIONSHIPS) {
      const state = { version: 2, relationship: { mira: relationship }, location: VALID_LOCATION };
      expect(decodeEnvelope(envelope(state), { heroineIds: catalog.heroineIds }), label).toEqual({
        ok: false,
        reason: 'invalid-shape',
      });
      const counted = countingStorage({ [legacySaveKey(2)]: envelope(state) });
      const store = new SaveStore({ storage: counted.storage, heroineIds: catalog.heroineIds });
      expect(store.load(2), label).toEqual({ ok: false, reason: 'invalid-shape' });
      expect(counted.writes.count, label).toBe(0);

      const game = new HeadlessGame(catalog, { now: () => CLOCK, storage: createMemoryStorage() });
      try {
        game.dispatch({ type: 'newGame', name: 'Before', seed: 22 });
        const before = stableJson(game.getState());
        expect(game.engine.applyLoadedState(state), label).toBe('invalid-state');
        expect(stableJson(game.getState()), label).toBe(before);
      } finally {
        game.dispose();
      }
    }
  });

  it('rejects gift knowledge entries later gameplay could not write through', () => {
    for (const [label, gifts] of MALFORMED_GIFTS) {
      const state = { version: 2, knowledge: { gifts }, location: VALID_LOCATION };
      expect(decodeEnvelope(envelope(state), { heroineIds: catalog.heroineIds }), label).toEqual({
        ok: false,
        reason: 'invalid-shape',
      });
      const counted = countingStorage({ [saveKey(2)]: envelope(state) });
      const store = new SaveStore({ storage: counted.storage, heroineIds: catalog.heroineIds });
      expect(store.load(2), label).toEqual({ ok: false, reason: 'invalid-shape' });
      expect(store.list().find((entry) => entry.slot === 2), label).toEqual({
        slot: 2,
        exists: false,
        corrupt: true,
      });
      expect(counted.writes.count, label).toBe(0);
    }

    for (const gifts of [{ mira: 2 }, { mira: { wristband: 'love' } }, { mira: { wristband: 2 } }]) {
      const state = { version: 2, knowledge: { gifts }, location: VALID_LOCATION };
      const decoded = decodeEnvelope(envelope(state), { heroineIds: catalog.heroineIds });
      expect(decoded.ok, JSON.stringify(gifts)).toBe(true);
      const game = new HeadlessGame(catalog, { now: () => CLOCK, storage: createMemoryStorage() });
      try {
        expect(game.engine.applyLoadedState(state), JSON.stringify(gifts)).toBeNull();
      } finally {
        game.dispose();
      }
    }
  });


  it('loads the legacy partial gift level unchanged and keeps later gifting writable', () => {
    const record = fixture('v1', 'v1_variant_partial_nested');
    const memory = createMemoryStorage({ [legacySaveKey(1)]: record.raw });
    const store = new SaveStore({ storage: memory, heroineIds: catalog.heroineIds });
    const loaded = store.load(1);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect((loaded.state.knowledge as { gifts: Record<string, unknown> }).gifts['mira']).toBe(2);
    expect(memory.getItem(legacySaveKey(1))).toBe(record.raw);

    // Promoting the preserved level into the new namespace must stay loadable.
    expect(store.save(1, loaded.state, loaded.meta)).toEqual({ ok: true });
    const persisted = store.load(1);
    expect(persisted.ok).toBe(true);
    if (!persisted.ok) return;
    expect((persisted.state.knowledge as { gifts: Record<string, unknown> }).gifts['mira']).toBe(2);
    expect(memory.getItem(legacySaveKey(1))).toBe(record.raw);

    const game = new HeadlessGame(catalog, { now: () => CLOCK, storage: memory });
    try {
      expect(game.engine.applyLoadedState(persisted.state)).toBeNull();
      expect(game.engine.state.knowledge.gifts['mira']).toBe(2);
      const session = createGame({ runtime: new EngineRuntime({ catalog, now: () => CLOCK, storage: memory }) });
      try {
        expect(session.dispatch({ type: 'load', slot: 1 }).status).toBe('accepted');
        expect(session.getSnapshot()?.knowledge.gifts['mira']).toBe(2);
      } finally {
        session.dispose();
      }
      const itemId = Object.keys(catalog.items)[0] as string;
      game.engine.addItem(itemId, 1);
      expect(game.engine.giveGift('mira', itemId).ok).toBe(true);
      expect(typeof game.engine.state.knowledge.gifts['mira']).toBe('object');
    } finally {
      game.dispose();
    }
  });

  it('refuses to write a state load rejects and keeps the previous valid save', () => {
    const source = fixture('v2', 'v2_fresh_slot1');
    const loaded = new SaveStore({
      storage: createMemoryStorage({ [legacySaveKey(1)]: source.raw }),
      heroineIds: catalog.heroineIds,
    }).load(1);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;

    const counted = countingStorage();
    const store = new SaveStore({ storage: counted.storage, heroineIds: catalog.heroineIds });
    expect(store.save(1, loaded.state, loaded.meta)).toEqual({ ok: true });
    const previous = counted.storage.getItem(saveKey(1));
    expect(counted.writes.count).toBe(1);

    const rejectedStates: readonly Record<string, unknown>[] = [
      { ...loaded.state, photos: 1 },
      { ...loaded.state, day: '3' },
      { ...loaded.state, day: { toString: 1, valueOf: 1 } },
      { ...loaded.state, relationship: { mira: { scars: [] } } },
      { ...loaded.state, knowledge: { gifts: { mira: 'love' } } },
    ];
    for (const state of rejectedStates) {
      expect(store.save(1, state, loaded.meta), JSON.stringify(state).slice(0, 80)).toEqual({
        ok: false,
        reason: 'invalid-shape',
      });
      expect(counted.storage.getItem(saveKey(1))).toBe(previous);
      expect(counted.writes.count).toBe(1);
    }
    expect(store.load(1).ok).toBe(true);
  });

  it('keeps list, load and import catalog-consistent for unknown maps and blocked tiles', () => {
    const base = createCatalog();
    const sealed: MapRecord = {
      id: 'sealed',
      rows: ['bb', 'bb'],
      w: 2,
      h: 2,
      solid: [[true, true], [true, true]],
      spawns: {},
    };
    const sealedCatalog = { ...base, maps: { ...base.maps, sealed } };
    const unknownMap = envelope({ version: 2, location: { map: 'nowhere', x: 1, y: 1, dir: 'down' } });
    const blockedTile = envelope({ version: 2, location: { map: 'sealed', x: 0, y: 0, dir: 'down' } });

    for (const [label, payload, reason] of [
      ['unknown map', unknownMap, 'unknown-map'],
      ['blocked tile', blockedTile, 'blocked-location'],
    ] as const) {
      const memory = createMemoryStorage({ [saveKey(2)]: payload });
      const game = new HeadlessGame(sealedCatalog, { now: () => CLOCK, storage: memory });
      try {
        const entries = game.dispatch({ type: 'listSaves' });
        if (!Array.isArray(entries)) throw new Error('listSaves did not return entries');
        expect(entries.find((entry: { slot: string | number }) => entry.slot === 2), label)
          .toEqual({ slot: 2, exists: false, corrupt: true });
        expect(game.dispatch({ type: 'load', slot: 2 }), label).toBe(false);
        expect(game.dispatch({ type: 'importSave', payload }), label).toBe(false);
        expect(memory.getItem(saveKey(2)), label).toBe(payload);

        const store = new SaveStore({
          storage: memory,
          heroineIds: sealedCatalog.heroineIds,
          validateState: (state) => {
            const failure = game.engine.validateLoadedState(state);
            if (failure === null) return null;
            if (failure === 'unknown-map') return 'unknown-map';
            return failure === 'invalid-location' ? 'blocked-location' : 'invalid-shape';
          },
        });
        expect(store.load(2), label).toEqual({ ok: false, reason });
      } finally {
        game.dispose();
      }
    }
  });

  it('refuses to save an unknown map or blocked tile over a valid slot', () => {
    const base = createCatalog();
    const sealed: MapRecord = {
      id: 'sealed',
      rows: ['bb', 'bb'],
      w: 2,
      h: 2,
      solid: [[true, true], [true, true]],
      spawns: {},
    };
    const sealedCatalog = { ...base, maps: { ...base.maps, sealed } };
    const memory = createMemoryStorage();
    const game = new HeadlessGame(sealedCatalog, { now: () => CLOCK, storage: memory });
    try {
      game.dispatch({ type: 'newGame', name: 'Catalog', seed: 11 });
      expect(game.dispatch({ type: 'save', slot: 1 })).toBe(true);
      const previous = memory.getItem(saveKey(1));
      const state = game.getState();
      for (const [label, location] of [
        ['unknown map', { map: 'nowhere', x: 1, y: 1, dir: 'down' }],
        ['blocked tile', { map: 'sealed', x: 0, y: 0, dir: 'down' }],
      ] as const) {
        game.dispatch({ type: 'deserialize', state: { ...state, location } });
        expect(game.dispatch({ type: 'save', slot: 1 }), label).toBe(false);
        expect(memory.getItem(saveKey(1)), label).toBe(previous);
      }
      expect(game.dispatch({ type: 'load', slot: 1 })).toBe(true);
    } finally {
      game.dispose();
    }
  });

  it('keeps every real V1/V2 writer fixture listed and loadable through the game store', () => {
    let checked = 0;
    for (const kind of ['v1', 'v2'] as const) {
      for (const file of fs.readdirSync(path.join(FIXTURES, kind)).filter((name) => name.endsWith('.json'))) {
        const record = fixture(kind, file.replace(/\.json$/, ''));
        const expected = (kind === 'v1' ? record.expected['v2FromV1'] : record.expected['v2']) as {
          loadOk?: boolean;
        };
        if (expected.loadOk === false) continue;
        const slot = (record.slot === 'auto' ? 'auto' : record.slot) as 'auto' | 1 | 2 | 3;
        const key = kind === 'v1' ? legacySaveKey(slot) : saveKey(slot);
        const memory = createMemoryStorage({ [key]: record.raw });
        const game = new HeadlessGame(catalog, { now: () => CLOCK, storage: memory });
        try {
          const entry = (game.dispatch({ type: 'listSaves' }) as { slot: string | number; exists: boolean }[]).find(
            (candidate) => candidate.slot === slot,
          );
          expect(entry?.exists, `${kind}/${file}`).toBe(true);
          expect(game.dispatch({ type: 'load', slot }), `${kind}/${file}`).toBe(true);
          expect(memory.getItem(key), `${kind}/${file}`).toBe(record.raw);
        } finally {
          game.dispose();
        }
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(10);
  });
});

const COMPLETE_META = {
  version: 2,
  savedAt: CLOCK,
  name: 'Test Player',
  day: 1,
  slot: 1,
  place: 'Your Room',
  hearts: [] as number[],
};

/** V2 values `migrateSaveState` clamps: only the repaired copy would be valid. */
const INCONSISTENT_V2_VALUES: readonly (readonly [string, Record<string, unknown>])[] = [
  ['negative money', { money: -5 }],
  ['day before one', { day: 0 }],
  ['fractional slot', { slot: 1.5 }],
  ['slot above three', { slot: 4 }],
  ['stat above the cap', { stats: { charm: 11 } }],
  ['stat below zero', { stats: { fitness: -1 } }],
];

/** V1 containers migration would replace with a default instead of reading. */
const MALFORMED_V1_CONTAINERS: readonly (readonly [string, Record<string, unknown>])[] = [
  ['flags as a string', { flags: 'met_mira' }],
  ['inventory as a number', { inventory: 3 }],
  ['stats as a string', { stats: 'charm' }],
  ['affection as an array', { affection: [] }],
  ['journal as an object', { journal: {} }],
  ['photos as an object', { photos: {} }],
  ['knowledge as a number', { knowledge: 1 }],
];

const COMPLETE_RIVAL = {
  phase: 'dormant',
  interest: 0,
  influence: 0,
  intel: [] as string[],
  strategy: 'none',
  lastActionDay: null as number | null,
  warningCount: 0,
  confrontationOutcome: null as string | null,
  daysInPhase: 0,
};

const RIVAL_MEMBERS = [
  'phase',
  'interest',
  'influence',
  'intel',
  'strategy',
  'lastActionDay',
  'warningCount',
  'confrontationOutcome',
  'daysInPhase',
] as const;

const COMPLETE_RUMOR = {
  id: 'rumor_1',
  templateId: 'template_1',
  subjects: ['mira'],
  truth: 'true',
  strength: 50,
  createdDay: 1,
  expiresDay: 7,
  heardBy: ['rin'],
  believedBy: [] as string[],
  resolved: false,
  debunked: false,
};

const RUMOR_MEMBERS = [
  'id',
  'templateId',
  'subjects',
  'truth',
  'strength',
  'createdDay',
  'expiresDay',
  'heardBy',
  'believedBy',
  'resolved',
  'debunked',
] as const;

function withoutKey(record: Record<string, unknown>, key: string): Record<string, unknown> {
  const copy = { ...record };
  delete copy[key];
  return copy;
}

describe('R02.13 repair rejection, consumer records and fractional tiles', () => {
  it('rejects V2 values migration would rewrite and keeps the previous bytes', () => {
    const previous = envelope({ version: 2, location: VALID_LOCATION });
    for (const [label, fields] of INCONSISTENT_V2_VALUES) {
      const state = { version: 2, ...fields, location: VALID_LOCATION };
      expect(decodeEnvelope(envelope(state), { heroineIds: catalog.heroineIds }), label).toEqual({
        ok: false,
        reason: 'invalid-shape',
      });
      const memory = createMemoryStorage({ [saveKey(1)]: previous });
      const store = new SaveStore({ storage: memory, heroineIds: catalog.heroineIds });
      expect(store.save(1, state, COMPLETE_META), label).toEqual({ ok: false, reason: 'invalid-shape' });
      expect(memory.getItem(saveKey(1)), label).toBe(previous);
      // The rejected write never replaced the slot a load still accepts.
      expect(store.load(1).ok, label).toBe(true);
    }
  });

  it('rejects a malformed V1 container instead of defaulting it', () => {
    for (const [label, fields] of MALFORMED_V1_CONTAINERS) {
      const state = { version: 1, ...fields, location: VALID_LOCATION };
      expect(decodeEnvelope(envelope(state), { heroineIds: catalog.heroineIds }), label).toEqual({
        ok: false,
        reason: 'invalid-shape',
      });
      const counted = countingStorage({ [legacySaveKey(1)]: envelope(state) });
      const store = new SaveStore({ storage: counted.storage, heroineIds: catalog.heroineIds });
      expect(store.load(1), label).toEqual({ ok: false, reason: 'invalid-shape' });
      expect(store.list().find((entry) => entry.slot === 1), label).toEqual({
        slot: 1,
        exists: false,
        corrupt: true,
      });
      expect(counted.writes.count, label).toBe(0);
    }
    // Absent containers keep the legacy defaults the fixtures pin.
    const sparse = storeFor(envelope({ version: 1, day: '3', location: VALID_LOCATION })).load(1);
    expect(sparse.ok).toBe(true);
    if (!sparse.ok) return;
    expect(sparse.state.flags).toEqual(expect.objectContaining({ lost_mira: false, near_rin: false }));
    expect(sparse.state.journal).toEqual([]);
  });

  it('requires the rival members its manager reads and computes on', () => {
    const accepted = new HeadlessGame(catalog, { now: () => CLOCK, storage: createMemoryStorage() });
    try {
      expect(
        accepted.engine.applyLoadedState({ version: 2, rival: { mira: COMPLETE_RIVAL }, location: VALID_LOCATION }),
      ).toBeNull();
    } finally {
      accepted.dispose();
    }

    for (const key of RIVAL_MEMBERS) {
      const rival = withoutKey(COMPLETE_RIVAL, key);
      const state = { version: 2, rival: { mira: rival }, location: VALID_LOCATION };
      expect(decodeEnvelope(envelope(state), { heroineIds: catalog.heroineIds }), key).toEqual({
        ok: false,
        reason: 'invalid-shape',
      });
      const game = new HeadlessGame(catalog, { now: () => CLOCK, storage: createMemoryStorage() });
      try {
        game.dispatch({ type: 'newGame', name: 'Before', seed: 31 });
        const before = stableJson(game.getState());
        expect(game.engine.applyLoadedState(state), key).toBe('invalid-state');
        expect(stableJson(game.getState()), key).toBe(before);
      } finally {
        game.dispose();
      }
    }

    for (const [label, rival] of [
      ['influence as a numeric string', { ...COMPLETE_RIVAL, influence: '60' }],
      ['daysInPhase as null', { ...COMPLETE_RIVAL, daysInPhase: null }],
      ['lastActionDays with a non-numeric day', { ...COMPLETE_RIVAL, lastActionDays: { tease: '3' } }],
    ] as const) {
      const state = { version: 2, rival: { mira: rival }, location: VALID_LOCATION };
      expect(decodeEnvelope(envelope(state), { heroineIds: catalog.heroineIds }), label).toEqual({
        ok: false,
        reason: 'invalid-shape',
      });
    }
  });

  it('requires the rumor members its manager spreads, expires and scales', () => {
    const state = {
      version: 2,
      rumors: { active: [COMPLETE_RUMOR], knownByPlayer: ['mira'], history: [] },
      location: VALID_LOCATION,
    };
    expect(decodeEnvelope(envelope(state), { heroineIds: catalog.heroineIds }).ok).toBe(true);
    const accepted = new HeadlessGame(catalog, { now: () => CLOCK, storage: createMemoryStorage() });
    try {
      expect(accepted.engine.applyLoadedState(state)).toBeNull();
    } finally {
      accepted.dispose();
    }

    for (const key of RUMOR_MEMBERS) {
      const rumor = withoutKey(COMPLETE_RUMOR, key);
      const broken = { version: 2, rumors: { active: [rumor] }, location: VALID_LOCATION };
      expect(decodeEnvelope(envelope(broken), { heroineIds: catalog.heroineIds }), key).toEqual({
        ok: false,
        reason: 'invalid-shape',
      });
      const store = storeFor(envelope(broken), 2);
      expect(store.load(2), key).toEqual({ ok: false, reason: 'invalid-shape' });
    }

    for (const [label, rumor] of [
      ['expiresDay as a numeric string', { ...COMPLETE_RUMOR, expiresDay: '7' }],
      ['heardBy with a null neighbour', { ...COMPLETE_RUMOR, heardBy: [null] }],
      ['strength as null', { ...COMPLETE_RUMOR, strength: null }],
    ] as const) {
      const broken = { version: 2, rumors: { active: [rumor] }, location: VALID_LOCATION };
      expect(decodeEnvelope(envelope(broken), { heroineIds: catalog.heroineIds }), label).toEqual({
        ok: false,
        reason: 'invalid-shape',
      });
    }
  });

  it('recovers a fractional saved tile to an authored spawn and refuses fractional steps', () => {
    const state = { version: 2, location: { map: 'home', x: 2.5, y: 3, dir: 'down' } };
    // A fractional tile is still loadable, exactly like a wall or map edge.
    expect(decodeEnvelope(envelope(state), { heroineIds: catalog.heroineIds }).ok).toBe(true);
    const game = new HeadlessGame(catalog, { now: () => CLOCK, storage: createMemoryStorage() });
    try {
      expect(game.engine.applyLoadedState(state)).toBeNull();
      const location = game.engine.state.location;
      expect(location.map).toBe('home');
      expect(Number.isInteger(location.x)).toBe(true);
      expect(Number.isInteger(location.y)).toBe(true);
      expect(location).toEqual({ map: 'home', x: 5, y: 6, dir: 'down' });
      expect(game.engine.world.walkable(2.5, 3)).toBe(false);
      expect(game.engine.world.walkable(location.x, location.y)).toBe(true);
      // The stored state now holds the recovered integer tile, not the input.
      expect(game.dispatch({ type: 'sleep' })).not.toBeUndefined();
      expect(Number.isInteger(game.engine.state.location.x)).toBe(true);
    } finally {
      game.dispose();
    }
  });
});

/**
 * A1-4: a decoded value must describe a state the rules can produce. The
 * engines clamp these on every write, so a finite-but-invalid save can only be
 * a state a load would silently rewrite.
 */
describe('A1-4 gameplay numeric bounds and promise slots', () => {
  const INVALID_BOUNDS: readonly (readonly [string, Record<string, unknown>])[] = [
    ['fractional day', { day: 1.5 }],
    ['day beyond the schedule', { day: 1_000_000 }],
    ['fractional money', { money: 12.5 }],
    ['negative affection', { affection: { mira: -1 } }],
    ['affection above the cap', { affection: { mira: 101 } }],
    ['fractional affection', { affection: { mira: 12.5 } }],
    ['negative inventory', { inventory: { tea: -1 } }],
    ['fractional inventory', { inventory: { tea: 1.5 } }],
    ['inventory above the count bound', { inventory: { tea: 1000 } }],
    ['fractional play slots', { playSlots: 1.5 }],
    ['play slots beyond the schedule', { playSlots: 1_000_000 }],
    ['fractional rng state', { rngState: 1.5 }],
    ['rng state above 32 bits', { rngState: 2 ** 32 }],
    ['fractional stat', { stats: { charm: 2.5 } }],
    [
      'relationship value above the cap',
      { relationship: { mira: { ...COMPLETE_RELATIONSHIP, trust: 101 } } },
    ],
  ];

  it('rejects finite values outside their gameplay bounds', () => {
    for (const [label, fields] of INVALID_BOUNDS) {
      const state = { version: 2, ...fields, location: VALID_LOCATION };
      expect(decodeEnvelope(envelope(state), { heroineIds: catalog.heroineIds }), label).toEqual({
        ok: false,
        reason: 'invalid-shape',
      });
      const counted = countingStorage({ [saveKey(1)]: envelope(state) });
      const store = new SaveStore({ storage: counted.storage, heroineIds: catalog.heroineIds });
      expect(store.load(1), label).toEqual({ ok: false, reason: 'invalid-shape' });
      expect(store.list().find((entry) => entry.slot === 1)?.corrupt, label).toBe(true);
      expect(counted.writes.count, label).toBe(0);
    }
  });

  it('accepts the exact inclusive bounds', () => {
    const state = {
      version: 2,
      day: 31,
      money: 0,
      stats: { charm: 10, intellect: 0, fitness: 10 },
      affection: { mira: 100, yuki: 0 },
      inventory: { tea: 999, nothing: 0 },
      relationship: {
        mira: {
          ...COMPLETE_RELATIONSHIP,
          trust: 100,
          security: 0,
          resentment: 100,
        },
      },
      playSlots: 124,
      rngState: 0xffffffff,
      location: VALID_LOCATION,
    };
    expect(decodeEnvelope(envelope(state), { heroineIds: catalog.heroineIds }).ok).toBe(true);
  });

  const promiseRecord = (
    slots: unknown,
  ): Record<string, unknown> => ({
    id: 'p1',
    owner: 'mira',
    status: 'accepted',
    createdDay: 1,
    acceptedDay: 1,
    hasConflict: false,
    effectsOnComplete: [],
    effectsOnMiss: [],
    effectsOnCancel: [],
    slots,
  });

  it('rejects unbounded, unknown or duplicate promise slot arrays', () => {
    const invalid: readonly (readonly [string, unknown])[] = [
      ['more slots than the vocabulary', ['morning', 'afternoon', 'evening', 'night', 'morning']],
      ['an unknown slot name', ['dawn']],
      ['a non-string slot', [1]],
      ['the same slot twice', ['evening', 'evening']],
      ['a non-array value', 'evening'],
    ];
    for (const [label, slots] of invalid) {
      const state = {
        version: 2,
        promises: { byId: { p1: promiseRecord(slots) }, history: [] },
        location: VALID_LOCATION,
      };
      expect(decodeEnvelope(envelope(state), { heroineIds: catalog.heroineIds }), label).toEqual({
        ok: false,
        reason: 'invalid-shape',
      });
    }
    const valid = {
      version: 2,
      promises: { byId: { p1: promiseRecord(['morning', 'night']) }, history: [] },
      location: VALID_LOCATION,
    };
    expect(decodeEnvelope(envelope(valid), { heroineIds: catalog.heroineIds }).ok).toBe(true);
  });

  it('rejects a malformed V1 flag migration would delete before validation', () => {
    // `lost_*` deletes `romance_*` during promotion; the malformed value must be
    // visible to validation before that rewrite.
    const deleted = {
      version: 1,
      flags: { lost_mira: true, romance_mira: { nested: true } },
      location: VALID_LOCATION,
    };
    expect(decodeEnvelope(envelope(deleted), { heroineIds: catalog.heroineIds })).toEqual({
      ok: false,
      reason: 'invalid-shape',
    });
    const counted = countingStorage({ [legacySaveKey(1)]: envelope(deleted) });
    const store = new SaveStore({ storage: counted.storage, heroineIds: catalog.heroineIds });
    expect(store.load(1)).toEqual({ ok: false, reason: 'invalid-shape' });

    // A primitive supplied flag is still promoted exactly as the source does.
    const valid = {
      version: 1,
      flags: { lost_mira: true, romance_mira: true },
      location: VALID_LOCATION,
    };
    const loaded = decodeEnvelope(envelope(valid), { heroineIds: catalog.heroineIds });
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    const flags = loaded.state.flags as Record<string, unknown>;
    expect(flags['romance_mira']).toBeUndefined();
    expect(flags['lost_mira']).toBe(true);
  });
});
