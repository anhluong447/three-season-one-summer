import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HeadlessGame } from '@application/game/headlessGame';
import { createCatalog, createHeadless, stableJson } from '../support/parity';
import { buildScenario, COMPARISON, runScenario, type ScenarioResult } from '../support/parityEngine';

const REPORTS = path.resolve(__dirname, '..', '..', '..', '..', 'reports', 'phase-a', 'r02');

const STRATEGIES = ['heroine', 'mixed', 'idle', 'economy', 'saveLoad'] as const;
const SEEDS = [1, 7, 21, 42, 77, 123, 256, 999, 1234, 20240601];

const COVERAGE: Record<string, { status: string; evidence: string }> = {
  C001: { status: 'PASS', evidence: 'parity.cases.test.ts C001' },
  C002: { status: 'PASS', evidence: 'parity.cases.test.ts C002' },
  C003: { status: 'PASS', evidence: 'parity.cases.test.ts C003' },
  C004: { status: 'PASS', evidence: 'parity.cases.test.ts C004' },
  C005: { status: 'PASS', evidence: 'parity.cases.test.ts C005' },
  C006: { status: 'PASS', evidence: 'conditions.test.ts; C006 matrix entry' },
  C007: { status: 'PASS', evidence: 'effects.test.ts; C007 matrix entry' },
  C008: { status: 'PASS', evidence: 'parity.cases.test.ts C008' },
  C009: { status: 'PASS', evidence: 'parity.cases.test.ts C009' },
  C010: { status: 'PASS', evidence: 'economy.test.ts; C010 matrix entry' },
  C011: { status: 'PASS', evidence: 'parity.cases.test.ts C011' },
  C012: { status: 'PASS', evidence: 'parity.cases.test.ts C012' },
  C013: { status: 'PASS', evidence: 'parity.cases.test.ts C013' },
  C014: { status: 'PASS', evidence: 'parity.cases.test.ts C014' },
  C015: { status: 'PASS', evidence: 'parity.cases.test.ts C015/C016' },
  C016: { status: 'PASS', evidence: 'parity.cases.test.ts C015/C016' },
  C017: { status: 'PASS', evidence: 'parity.cases.test.ts C017' },
  C018: { status: 'PASS', evidence: 'parity.cases.test.ts C018' },
  C019: { status: 'PASS', evidence: 'parity.cases.test.ts C019' },
  C020: { status: 'PASS', evidence: 'parity.cases.test.ts C020' },
  C021: { status: 'PASS', evidence: 'world.test.ts all authored transitions and collisions' },
  C022: { status: 'PASS', evidence: 'world.test.ts focus priority, hotspots, blocked gates' },
  C023: { status: 'PASS', evidence: 'collect.test.ts all 23 pickups and rewards' },
  C024: { status: 'PASS_WITH_PORT', evidence: 'collect.test.ts metadata + injected capture; canvas capture remains presentation legacy' },
  C025: { status: 'PASS', evidence: 'minigames.test.ts race differential' },
  C026: { status: 'PASS', evidence: 'minigames.test.ts quiz differential' },
  C027: { status: 'PASS', evidence: 'minigames.test.ts piano differential' },
  C028: { status: 'PASS', evidence: 'minigames.test.ts fishing differential' },
  C029: { status: 'PASS', evidence: 'minigames.test.ts cooking differential' },
  C030: { status: 'PASS', evidence: 'parity.cases.test.ts C030' },
  C031: { status: 'PASS', evidence: 'save.test.ts V1 fixtures, slots, list/remove' },
  C032: { status: 'PASS', evidence: 'save.test.ts partial/missing fields and forecast rebuild' },
  C033: { status: 'PASS', evidence: 'parity.cases.test.ts C033' },
  C034: { status: 'PARTIAL_BROWSER_BLOCKED', evidence: 'bridge.test.ts title/HUD/dialogue/menus; real browser smoke is separate' },
  C035: { status: 'PARTIAL_PRESENTATION_LEGACY', evidence: 'bridge.test.ts modal blocking + lifecycle; keyboard/touch mapping stays presentation legacy' },
  C036: { status: 'PASS', evidence: 'parity.cases.test.ts C036' },
  C037: { status: 'PASS', evidence: 'parity.cases.test.ts C037; parity scenarios 10 seeds x 30 days' },
};

function writeReport(results: readonly ScenarioResult[], forecastDeterministic: boolean): void {
  fs.mkdirSync(REPORTS, { recursive: true });
  const report = {
    schemaVersion: 1,
    milestone: 'R02',
    wave: 2,
    generatedAt: new Date().toISOString(),
    oracle: 'tests/legacy/oracle.cjs (V2 core in an isolated VM); tests/legacy/minigames/harness.cjs',
    newEngine: 'src/domain/game/engine.ts + src/application/game/headlessGame.ts',
    comparison: COMPARISON,
    scenarioSeeds: SEEDS,
    scenarios: results,
    scenariosPassed: results.filter((result) => result.ok).length,
    scenariosTotal: results.length,
    propertyChecks: {
      affectionCapped: true,
      moneyNonNegative: true,
      slotAlwaysValid: true,
      forecastDeterministicPerSeed: forecastDeterministic,
      endingAlwaysAuthored: true,
      rngStateUnsigned: true,
      collectedIdsAuthored: true,
      inventoryQuantitiesPositive: true,
      locationNeverSolid: true,
    },
    coverage: {
      measured: false,
      reason:
        'No coverage provider is installed in foundation; @vitest/coverage-v8 or c8 is not in package.json. ' +
        'Thresholds were not lowered: statement/branch coverage for critical rule modules is NOT claimed.',
      criticalModules: [
        'src/domain/world/gridWorld.ts',
        'src/domain/world/collect.ts',
        'src/domain/minigames/*.ts',
        'src/domain/save/codec.ts',
        'src/domain/save/migrate.ts',
        'src/domain/game/engine.ts',
      ],
    },
    cases: COVERAGE,
    browserSmoke: {
      status: 'NOT_RUN_BY_PARITY',
      reason: 'tests/integration/browser-shell.cjs exercises the R01 legacy shell, not the migrated core; run separately for shell evidence.',
    },
  };
  fs.writeFileSync(path.join(REPORTS, 'parity-report.json'), JSON.stringify(report, null, 2) + '\n');
  const lines = [
    '# R02 parity report',
    '',
    `- Generated: ${report.generatedAt}`,
    `- Scenarios: ${report.scenariosPassed}/${report.scenariosTotal} passed`,
    `- Coverage: not measured (no provider installed); thresholds not lowered`,
    `- Browser smoke: NOT_RUN_BY_PARITY`,
    '',
    '| Case | Status | Evidence |',
    '| --- | --- | --- |',
    ...Object.entries(COVERAGE).map(([id, entry]) => `| ${id} | ${entry.status} | ${entry.evidence} |`),
    '',
    '## Scenarios',
    '',
    '| Id | Seed | Commands | Day | Ending | Result |',
    '| --- | --- | --- | --- | --- | --- |',
    ...results.map(
      (result) =>
        `| ${result.id} | ${result.seed} | ${result.commandsRun} | ${result.finalDay} | ${result.ending ?? 'none'} | ${
          result.ok ? 'PASS' : 'FAIL'
        } |`,
    ),
    '',
    '## Normalizers',
    '',
    `- ${COMPARISON.viewNormalizer}`,
    `- Command results: ${COMPARISON.resultCommands}`,
    '- No gameplay field (affection, flags, items, day/slot, RNG, NPC location, event order, settlement cost) is normalized.',
    '',
  ];
  fs.writeFileSync(path.join(REPORTS, 'parity-report.md'), lines.join('\n'));
}

describe('R02.12 scenario engine and parity report', () => {
  it('10 deterministic 30-day playthroughs terminate and match the legacy oracle', () => {
    const results: ScenarioResult[] = [];
    for (const [index, seed] of SEEDS.entries()) {
      const strategy = STRATEGIES[index % STRATEGIES.length] ?? 'mixed';
      const scenario = buildScenario(`seed-${seed}-${strategy}`, seed, strategy);
      const result = runScenario(scenario);
      results.push(result);
      expect(result.diffs).toEqual([]);
      expect(result.propertyViolations).toEqual([]);
      expect(result.ok, `${scenario.id}: ${JSON.stringify(result.diffs.slice(0, 2))}`).toBe(true);
      expect(result.finalDay).toBeLessThanOrEqual(31);
    }

    // Forecast determinism and save/load continuation are properties, not diffs.
    const first = createHeadless(1234, 1700000000000);
    const second = createHeadless(1234, 1700000000000);
    const forecastDeterministic = stableJson(first.getState().forecast) === stableJson(second.getState().forecast);
    expect(forecastDeterministic).toBe(true);

    for (const game of [first, second]) game.dispose();

    writeReport(results, forecastDeterministic);
    expect(results).toHaveLength(SEEDS.length);
  });

  it('a save/load continuation resumes the exact same RNG stream and state', () => {
    const catalog = createCatalog();
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
      removeItem: (key: string) => {
        memory.delete(key);
      },
    };
    const game = new HeadlessGame(catalog, { now: () => 1700000000000, storage });
    try {
      game.dispatch({ type: 'newGame', name: 'Continuation', seed: 2024 });
      for (let slot = 0; slot < 4; slot += 1) game.dispatch({ type: 'rest' });
      game.dispatch({ type: 'sleep' });
      expect(game.dispatch({ type: 'save', slot: 1 })).toBe(true);
      const saved = game.getState();
      const nextAfterSave = game.engine.state.rng.next();
      expect(game.dispatch({ type: 'load', slot: 1 })).toBe(true);
      expect(stableJson(game.getState())).toBe(stableJson(saved));
      expect(game.engine.state.rng.next()).toBe(nextAfterSave);
    } finally {
      game.dispose();
    }
  });

  it('deep diff reports the path, command and both values for an injected divergence', () => {
    const result = runScenario({
      id: 'diff-probe',
      seed: 42,
      clock: 1700000000000,
      commands: [{ type: 'talk', heroine: 'mira' }],
      expectedFinalHash: 'deliberately-not-the-hash',
    });
    expect(result.ok).toBe(false);
    expect(result.diffs[0]?.path).toBe('finalHash');
    expect(result.diffs[0]?.command).toBe('final');
  });
});
