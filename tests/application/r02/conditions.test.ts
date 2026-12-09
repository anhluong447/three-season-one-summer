import { describe, expect, it } from 'vitest';
import { checkCondition, validateCondition } from '@domain/rules/conditions';
import { createHeadless, createLegacyGame } from './support/parity';

function resolveBoth(path: string) {
  const legacy = createLegacyGame();
  const headless = createHeadless();
  return { legacy, headless, leg: legacy.TS.GameState, new: headless.engine };
}

describe('R02.03 condition grammar parity', () => {
  it('matches nested AND/OR/NOT, coercion, in/!in, paths and truthiness', () => {
    const { legacy, headless, leg, new: engine } = resolveBoth('x');
    leg.day = 12;
    engine.state.day = 12;
    leg.slot = 2;
    engine.state.slot = 2;
    engine.state.forecast[12] = 'rain';
    leg.forecast[12] = 'rain';
    leg.affection.mira = 35;
    engine.state.affection.mira = 35;
    leg.flags.met_mira = true;
    engine.state.flags.met_mira = true;
    leg.flags.n = 0;
    engine.state.flags.n = 0;
    leg.stats.charm = 4;
    engine.state.stats.charm = 4;

    const cases: unknown[] = [
      'day >= 10',
      'day > 12',
      'slot == evening',
      'slotIndex != 2',
      'weather in sunny,rain',
      'weather !in sunny,cloudy',
      'aff.mira >= 30',
      'aff.mira < affTotal',
      'affMax >= aff.mira',
      'flag.met_mira',
      '!flag.met_mira',
      'flag.n',
      '!flag.n',
      'stat.charm == 4',
      'weekday in sat,sun',
      'loc == home',
      ['day >= 10', 'flag.met_mira'],
      { any: ['day > 20', 'aff.mira == 35'] },
      { all: ['day >= 10', { not: 'flag.met_mira' }] },
      { all: ['day >= 10', { any: ['slot == evening', 'money > 1000'] }] },
      null,
      '',
      true,
      false,
      '',
    ];
    for (const condition of cases) {
      expect(engine.checkCondition(condition)).toBe(legacy.TS.Conditions.check(condition));
    }
    legacy.dispose();
    headless.dispose();
  });

  it('matches validate() errors for valid and malformed leaves', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    const cases = [
      'day >= 1',
      'bogus >= 1',
      'aff.mira >= 1',
      'aff >= 1',
      'aff.mira in ',
      'money == ',
      '!flag.x',
      'day > day',
      'present.mira',
      'rel.mira.has_scar.broken_promise',
      'scar.mira.broken_promise.repaired',
    ];
    for (const expression of cases) {
      expect(validateCondition(expression)).toBe(legacy.TS.Conditions.validate(expression));
    }
    legacy.dispose();
    headless.dispose();
  });
});
