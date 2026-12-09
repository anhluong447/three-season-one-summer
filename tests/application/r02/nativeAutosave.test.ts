import { describe, expect, it } from 'vitest';

import { EngineRuntime } from '@application/game/engineRuntime';
import { createGame } from '@application/session/createGame';
import type { StoragePort } from '@application/save/saveStore';
import { createCatalog } from './support/parity';

interface CountingStorage {
  readonly storage: StoragePort;
  readonly keys: string[];
}

function countingStorage(): CountingStorage {
  const data = new Map<string, string>();
  const keys: string[] = [];
  return {
    keys,
    storage: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => {
        keys.push(key);
        data.set(key, value);
      },
      removeItem: (key) => {
        data.delete(key);
      },
    },
  };
}

function harness(): {
  runtime: EngineRuntime;
  session: ReturnType<typeof createGame>;
  keys: string[];
} {
  const storage = countingStorage();
  const catalog = createCatalog();
  let runtime: EngineRuntime;
  runtime = new EngineRuntime({
    catalog,
    now: () => 1700000000000,
    storage: storage.storage,
    autosave: () => runtime.autosaveSlot(),
  });
  const session = createGame({ runtime, sessionId: 'native-autosave' });
  return { runtime, session, keys: storage.keys };
}

describe('native day-rollover autosave (A1-2)', () => {
  it('writes the autosave slot through the same save command after a game starts', () => {
    const { runtime, session, keys } = harness();
    try {
      expect(runtime.autosaveSlot()).toBe(false);
      expect(keys).toEqual([]);

      expect(session.dispatch({ type: 'start', playerName: 'Autosave', seed: 7 }).status).toBe(
        'accepted',
      );
      expect(runtime.autosaveSlot()).toBe(true);
      expect(keys).toEqual(['threeSeasons.renaissance.save.auto']);

      const auto = session.saveList().find((entry) => entry.slot === 'auto');
      expect(auto?.exists).toBe(true);
      expect(auto?.meta?.name).toBe('Autosave');
      expect(auto?.meta?.day).toBe(1);
    } finally {
      session.dispose();
    }
  });

  it('refuses to write after dispose and leaves the stored slot untouched', () => {
    const { runtime, session, keys } = harness();
    session.dispatch({ type: 'start', playerName: 'Closed', seed: 11 });
    expect(runtime.autosaveSlot()).toBe(true);
    const writes = keys.length;

    session.dispose();
    expect(runtime.autosaveSlot()).toBe(false);
    expect(keys.length).toBe(writes);
  });
});
