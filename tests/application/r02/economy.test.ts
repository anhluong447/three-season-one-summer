import { describe, expect, it } from 'vitest';
import { createHeadless, createLegacyGame, stableJson } from './support/parity';

function pair() {
  const legacy = createLegacyGame();
  const headless = createHeadless();
  return { legacy, headless, leg: legacy.TS.GameState, engine: headless.engine };
}

describe('R02.04 economy and journal parity', () => {
  it('C010 money floor, stat cap, inventory boundaries and journal dedupe', () => {
    const { legacy, headless, leg, engine } = pair();
    leg.money = 5;
    engine.state.money = 5;
    leg.addMoney(-10);
    engine.addMoney(-10);
    expect(engine.state.money).toBe(leg.money);
    expect(engine.state.money).toBe(0);

    leg.addStat('charm', 99);
    engine.addStat('charm', 99);
    leg.addStat('fitness', -99);
    engine.addStat('fitness', -99);
    leg.addStat('luck', 1);
    engine.addStat('luck', 1);

    leg.addItem('skewers', 2);
    engine.addItem('skewers', 2);
    expect(engine.removeItem('skewers', 5)).toBe(leg.removeItem('skewers', 5));
    expect(engine.removeItem('skewers', 2)).toBe(leg.removeItem('skewers', 2));
    expect(engine.state.inventory['skewers']).toBeUndefined();
    leg.addItem('nope', 1);
    engine.addItem('nope', 1);

    const entry = { key: 'dup_key', title: 'Title', text: 'Text', type: 'manual' };
    leg.addJournal(entry);
    leg.addJournal(entry);
    engine.addJournal(entry);
    engine.addJournal(entry);

    expect(stableJson(headless.getState())).toBe(stableJson(leg.serialize()));
    expect(headless.getWarnings()).toEqual(legacy.getWarnings());
    legacy.dispose();
    headless.dispose();
  });

  it('C010 shop rejects unknown, out-of-stock and insufficient funds', () => {
    const { legacy, headless, leg, engine } = pair();
    leg.money = 0;
    engine.state.money = 0;
    expect(stableJson(engine.buy('street_food', 'skewers'))).toBe(
      stableJson(legacy.TS.Flow.buy('street_food', 'skewers')),
    );
    expect(stableJson(engine.buy('nope', 'skewers'))).toBe(
      stableJson(legacy.TS.Flow.buy('nope', 'skewers')),
    );
    expect(stableJson(engine.buy('street_food', 'gold_watch'))).toBe(
      stableJson(legacy.TS.Flow.buy('street_food', 'gold_watch')),
    );
    leg.money = 100;
    engine.state.money = 100;
    expect(stableJson(engine.buy('street_food', 'skewers'))).toBe(
      stableJson(legacy.TS.Flow.buy('street_food', 'skewers')),
    );
    expect(stableJson(headless.getState())).toBe(stableJson(leg.serialize()));
    legacy.dispose();
    headless.dispose();
  });
});
