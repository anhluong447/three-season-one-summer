import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HeadlessGame } from '@application/game/headlessGame';
import { createCatalog, createHeadless, stableJson } from '../support/parity';
import { buildScenario, COMPARISON, runScenario, type ScenarioResult } from '../support/parityEngine';
import { PARITY_CASES as COVERAGE } from '../support/parityCases';

const REPORTS = path.resolve(__dirname, '..', '..', '..', '..', 'reports', 'phase-a', 'r02');

const STRATEGIES = ['heroine', 'mixed', 'idle', 'economy', 'saveLoad'] as const;
const SEEDS = [1, 7, 21, 42, 77, 123, 256, 999, 1234, 20240601];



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
        'This R02 parity test does not run a provider. A1.05 installs @vitest/coverage-v8 in foundation and ' +
        'writes reports/phase-a1/parity/coverage-summary.json from npm run test:coverage.',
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
    `- Coverage: see reports/phase-a1/parity/coverage-summary.json (npm run test:coverage)`,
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
