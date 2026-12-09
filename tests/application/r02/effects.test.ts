import { describe, expect, it } from 'vitest';
import { validateEffect } from '@domain/rules/effects';
import { createCatalog, createHeadless, createLegacyGame, stableJson } from './support/parity';

const EFFECTS = [
  'aff mira 3',
  'tag mira challenge 2',
  'tag mira unknownTag 1',
  'flag test true',
  'flag num 3',
  'inc num 2',
  'unflag test',
  'give skewers 2',
  'take skewers 1',
  'take taiyaki 1',
  'stat charm 2',
  'stat fitness 99',
  'money 15',
  'money -1000',
  'time 2',
  'know mira skewers',
  'journal arrival',
  'toast ui.reasonLocked',
  'goto square default',
  'rel mira trust 5',
  'rel mira resentment 2',
  'relstate mira acquaintance',
  'scar mira broken_promise 1',
  'rival mira intel mira_training',
  'rival mira influence 10',
  'rival mira phase courting',
  'rumor spawn rumor_mira_injury',
  'rumor learn rumor_mira_injury',
  'memory record mira_dawn_training',
  'repair mira broken_promise',
  'promise promise_mira_clinic_01 offer',
  'fx fireworks',
  'sfx click',
  'bgm_bogus',
  'ending ending_friendship',
];

describe('R02.03 effect parser and execution parity', () => {
  it('matches every implemented opcode in order', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    legacy.dispatch({ type: 'placeAt', map: 'square', spawn: 'default' });
    headless.dispatch({ type: 'placeAt', map: 'square', spawn: 'default' });

    legacy.TS.Effects.run(EFFECTS);
    headless.engine.runEffects(EFFECTS);
    expect(stableJson(headless.getState())).toBe(
      stableJson(legacy.TS.GameState.serialize()),
    );
    expect(stableJson(headless.engine.pending)).toBe(stableJson(legacy.TS.Flow.pending));
    expect(headless.getWarnings()).toEqual(legacy.getWarnings());
    legacy.dispose();
    headless.dispose();
  });

  it('matches warnings and leaves state untouched for invalid input', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    const bad = ['', 'nope x', 'aff mira', 'give not_an_item 1', 'stat luck 1', 'goto nowhere default', 'journal nope'];
    legacy.TS.Effects.run(bad);
    headless.engine.runEffects(bad);
    expect(stableJson(headless.getState())).toBe(stableJson(legacy.TS.GameState.serialize()));
    expect(headless.getWarnings()).toEqual(legacy.getWarnings());
    expect(headless.getWarnings().length).toBeGreaterThan(0);
    legacy.dispose();
    headless.dispose();
  });

  it('reports validation errors with the legacy messages', () => {
    const legacy = createLegacyGame();
    const catalog = createCatalog();
    const cases = ['aff mira 2', 'aff ghost 2', 'give skewers 1', 'give nope 1', 'goto square default', 'goto beach nope', 'ending ending_friendship', 'ending nope', 'journal arrival', 'journal nope', 'stat luck 1', 'promise nope offer'];
    for (const effect of cases) {
      expect(validateEffect(effect, catalog)).toBe(legacy.TS.Effects.validate(effect));
    }
    legacy.dispose();
  });
});
