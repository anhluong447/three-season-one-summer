import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { EngineRuntime } from '@application/game/engineRuntime';
import { createGame, type GameSession } from '@application/session/createGame';
import type { StoragePort } from '@application/save/saveStore';
import { legacySaveKey, saveKey } from '@domain/save/codec';
import { createCatalog } from './support/parity';

const FIXTURES = path.resolve(__dirname, '..', '..', 'legacy', 'fixtures');
const CLOCK = 1767225600000;

function legacyFixture(): string {
  const record = JSON.parse(
    fs.readFileSync(path.join(FIXTURES, 'v2', 'v2_fresh_slot1.json'), 'utf8'),
  ) as { raw: string };
  return record.raw;
}

interface Harness {
  readonly session: GameSession;
  readonly storage: StoragePort;
  readonly data: Map<string, string>;
  dispose(): void;
}

function harness(initial: Readonly<Record<string, string>> = {}): Harness {
  const data = new Map<string, string>(Object.entries(initial));
  const storage: StoragePort = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
  const runtime = new EngineRuntime({
    catalog: createCatalog(),
    now: () => CLOCK,
    random: () => 0.5,
    capture: () => 'data:image/jpeg;base64,AAAA',
    storage,
  });
  const session = createGame({ runtime, sessionId: 'wave3-save' });
  return {
    session,
    storage,
    data,
    dispose: () => session.dispose(),
  };
}

function settleIntro(session: GameSession): void {
  for (let step = 0; step < 100; step += 1) {
    const snapshot = session.getSnapshot();
    if (snapshot === null || snapshot.phase !== 'dialogue') return;
    expect(session.dispatch({ type: 'advanceDialogue' }).status).toBe('accepted');
  }
  throw new Error('intro did not settle');
}

function boot(session: GameSession): void {
  expect(session.dispatch({ type: 'start', playerName: 'Ada', seed: 42 }).status).toBe('accepted');
  settleIntro(session);
}

describe('A1.03/A1.04 native save UI commands', () => {
  it('deletes a native slot with a tombstone and never touches legacy bytes', () => {
    const legacy = legacyFixture();
    const game = harness({ [legacySaveKey(1)]: legacy, [saveKey(1)]: legacy });
    try {
      boot(game.session);
      expect(game.session.dispatch({ type: 'save', slot: 1 }).status).toBe('accepted');
      const before = game.data.get(legacySaveKey(1));
      expect(game.session.dispatch({ type: 'deleteSave', slot: 1 }).status).toBe('accepted');
      expect(game.data.get(legacySaveKey(1))).toBe(before);
      expect(game.session.saveList()[1]?.exists).toBe(false);
      // A second delete is an idempotent native-key transition.
      expect(game.session.dispatch({ type: 'deleteSave', slot: 1 }).status).toBe('accepted');
      expect(game.data.get(legacySaveKey(1))).toBe(before);
    } finally {
      game.dispose();
    }

    // A new session on the same storage sees no save and cannot resurrect the
    // untouched legacy copy.
    const reopened = harness(Object.fromEntries(game.data));
    try {
      expect(reopened.session.latestSave()).toBeNull();
      expect(reopened.session.dispatch({ type: 'load', slot: 1 }).status).toBe('rejected');
      expect(reopened.data.get(legacySaveKey(1))).toBe(legacy);
    } finally {
      reopened.dispose();
    }
  });

  it('deletes from the title without starting a playthrough', () => {
    const game = harness({ [saveKey(2)]: legacyFixture() });
    try {
      expect(game.session.getSnapshot()).toBeNull();
      expect(game.session.dispatch({ type: 'deleteSave', slot: 2 }).status).toBe('accepted');
      expect(game.session.saveList()[2]?.exists).toBe(false);
    } finally {
      game.dispose();
    }
  });

  it('exports portable JSON and round-trips it through import without writing', () => {
    const source = harness();
    let payload = '';
    try {
      boot(source.session);
      expect(source.session.dispatch({ type: 'save', slot: 1 }).status).toBe('accepted');
      payload = source.session.exportSave(1) ?? '';
      expect(payload.length).toBeGreaterThan(0);
      expect(source.session.exportSave(2)).toBeNull();
    } finally {
      source.dispose();
    }

    const target = harness();
    try {
      expect(target.session.dispatch({ type: 'importSave', payload }).status).toBe('accepted');
      const snapshot = target.session.getSnapshot();
      expect(snapshot?.day).toBe(1);
      expect(snapshot?.playerName).toBe('Ada');
      expect(target.data.size).toBe(0);
      // Promotion happens only on an explicit save.
      expect(target.session.dispatch({ type: 'save', slot: 2 }).status).toBe('accepted');
      expect(target.data.has(saveKey(2))).toBe(true);
      expect(target.session.exportSave(2)).toBe(payload);
    } finally {
      target.dispose();
    }
  });

  it('rejects malformed or future import payloads without changing state', () => {
    const game = harness();
    try {
      boot(game.session);
      const before = game.session.getSnapshot();
      expect(game.session.dispatch({ type: 'importSave', payload: '' }).reason).toBe(
        'invalid-payload',
      );
      const cases = [
        'not json',
        '{"meta":{},"state":{}}',
        JSON.stringify({ meta: {}, state: { version: 99 } }),
      ];
      for (const payload of cases) {
        const result = game.session.dispatch({ type: 'importSave', payload });
        expect(result.status, payload.slice(0, 24)).toBe('rejected');
        expect(result.reason, payload.slice(0, 24)).toBe('load-failed');
        expect(game.session.getSnapshot()).toBe(before);
      }
    } finally {
      game.dispose();
    }
  });

  it('refuses deletion while a dialogue is active and keeps the slot', () => {
    const game = harness();
    try {
      expect(game.session.dispatch({ type: 'start', playerName: 'Ada', seed: 42 }).status).toBe(
        'accepted',
      );
      expect(game.session.getSnapshot()?.phase).toBe('dialogue');
      expect(game.session.dispatch({ type: 'deleteSave', slot: 1 }).status).toBe('rejected');
    } finally {
      game.dispose();
    }
  });
});
