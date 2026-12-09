import { describe, expect, it } from 'vitest';
import { cloneJournalEntry } from '@domain/session/state';
import { createHeadless, createLegacyGame, stableJson } from './support/parity';

const SEEDS = [0, 1, 42, 123456, 0x7fffffff, 0x80000000, 0xffffffff, -1];

describe('R02.02 state codec and time', () => {
  it('builds identical forecast arrays, including forced weather days', () => {
    for (const seed of SEEDS) {
      const legacy = createLegacyGame(seed);
      const headless = createHeadless(seed);
      expect(stableJson(headless.getState().forecast)).toBe(stableJson(legacy.snapshot().state?.forecast));
      const forecast = headless.getState().forecast;
      expect(forecast[10]).toBe('sunny');
      expect(forecast[20]).toBe('sunny');
      expect(forecast[30]).toBe('sunny');
      legacy.dispose();
      headless.dispose();
    }
  });

  it('round-trips the full state and restores the next RNG output', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    const rawLegacy = JSON.stringify(legacy.TS.GameState.serialize());
    const rawHeadless = JSON.stringify(headless.getState());
    legacy.TS.GameState.deserialize(JSON.parse(rawLegacy));
    headless.engine.state.deserialize(JSON.parse(rawHeadless));
    expect(stableJson(headless.engine.state.serialize())).toBe(
      stableJson(legacy.TS.GameState.serialize()),
    );
    for (let draw = 0; draw < 50; draw++) {
      expect(headless.engine.state.rng.next()).toBe(legacy.TS.GameState.rng.next());
    }
    legacy.dispose();
    headless.dispose();
  });

  it('rebuilds a missing forecast and clamps slot/day like the oracle', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    const legacyPayload = legacy.TS.GameState.serialize();
    delete (legacyPayload as Record<string, unknown>)['forecast'];
    (legacyPayload as Record<string, unknown>)['slot'] = 9;
    (legacyPayload as Record<string, unknown>)['day'] = 0;
    legacy.TS.GameState.deserialize(legacyPayload);
    headless.engine.state.deserialize(legacyPayload);
    expect(headless.engine.state.slot).toBe(3);
    expect(headless.engine.state.day).toBe(1);
    expect(stableJson(headless.getState().forecast)).toBe(
      stableJson(legacy.TS.GameState.serialize()['forecast']),
    );
    legacy.dispose();
    headless.dispose();
  });

  it('serializes only default keys plus dynamic nested values', () => {
    const headless = createHeadless();
    headless.engine.state.knowledge.schedule['mira'] = {
      'mon.morning': { map: 'beach', anchor: 'track', weather: 'sunny' },
    };
    headless.engine.state.flags['custom_dynamic'] = 7;
    headless.engine.state.promises.byId['custom'] = {
      id: 'custom',
      owner: 'mira',
      status: 'accepted',
      createdDay: 1,
      acceptedDay: 1,
      hasConflict: false,
    };
    const serialized = headless.getState();
    expect(serialized.flags['custom_dynamic']).toBe(7);
    expect(serialized.promises.byId['custom']?.status).toBe('accepted');
    expect(serialized.knowledge.schedule['mira']?.['mon.morning']?.anchor).toBe('track');
    headless.dispose();
  });

  it('records a settlement trace with hashes and a save attempt', () => {
    const headless = createHeadless();
    headless.engine.state.slot = 2;
    headless.dispatch({ type: 'sleep' });
    while (headless.getView()) headless.dispatch({ type: 'advance' });
    const trace = headless.traces[headless.traces.length - 1];
    expect(trace?.action).toBe('advance');
    expect(trace?.accepted).toBe(true);
    expect(trace?.preHash).not.toBe(trace?.postHash);
    const settlement = trace?.settlement ?? [];
    expect(settlement.some((step) => step.type === 'autosave')).toBe(true);
    expect(trace?.saveAttempt).toEqual({ slot: 'auto', ok: false });
    expect(trace?.rngState).toBe(headless.engine.state.rng.state);
    headless.dispose();
  });

  it('keeps journal entry shape stable', () => {
    const entry = { key: null, day: 1, slot: 0, type: null, title: 't', text: 'x' };
    expect(cloneJournalEntry(entry)).toEqual(entry);
  });
});
