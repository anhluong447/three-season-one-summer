import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HeadlessGame } from '@application/game/headlessGame';
import { createMemoryStorage, SaveStore, type StoragePort } from '@application/save/saveStore';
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
