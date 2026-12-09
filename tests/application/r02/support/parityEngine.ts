/**
 * Shared differential scenario engine.
 *
 * A scenario is `{id, seed, clock, commands}`. Both adapters receive the same
 * commands in the same order and are compared after every dispatch. Only fields
 * whose difference is presentation-only are normalized; see `COMPARISON`.
 */

import { HeadlessGame } from '@application/game/headlessGame';
import { createMemoryStorage } from '@application/save/saveStore';
import type { HeadlessSnapshot } from '@application/game/headlessGame';
import type { AnyView, LegacySession, LegacySnapshot } from './parity';
import { createCatalog, createLegacy, normalizeView, stableJson } from './parity';

export interface ScenarioCommand {
  readonly type: string;
  readonly [key: string]: unknown;
}

export interface Scenario {
  readonly id: string;
  readonly seed: number;
  readonly clock: number;
  readonly commands: readonly ScenarioCommand[];
  /** Optional pinned final state hash; a mismatch is a diff. */
  readonly expectedFinalHash?: string;
}

export interface DiffEntry {
  readonly commandIndex: number;
  readonly command: string;
  readonly path: string;
  readonly legacy: unknown;
  readonly next: unknown;
}

export interface ScenarioResult {
  readonly id: string;
  readonly seed: number;
  readonly commandsRun: number;
  readonly ok: boolean;
  readonly diffs: readonly DiffEntry[];
  readonly finalDay: number | null;
  readonly finalSlot: number | null;
  readonly ending: string | null;
  readonly finalHash: string | null;
  readonly propertyViolations: readonly string[];
}

/**
 * Fields compared exactly: state, RNG state, dialogue identity/options,
 * pending settlement, location, NPC positions, settlement steps, event log,
 * normalized dialogue view and warnings.
 *
 * Normalizers (the complete list):
 *   - the legacy view's raw `node` object is dropped; `nodeId` identifies it.
 *   - command return values are compared only for state-changing commands,
 *     not for `listSaves`/`exportSave`/`readSave` (store shapes, not rules).
 * Nothing about affection, flags, items, day/slot, RNG, NPC location, event
 * order or settlement cost is normalized away.
 */
export const COMPARISON = Object.freeze({
  fields: [
    'state',
    'rngState',
    'dialogue',
    'pending',
    'location',
    'npc',
    'settlement',
    'eventLog',
    'view',
    'warnings',
  ],
  viewNormalizer: 'drop legacy raw dialogue node',
  resultCommands: 'all state-changing commands; listSaves/exportSave/readSave excluded',
});

const RESULT_EXCLUDED = new Set(['listSaves', 'exportSave', 'readSave']);

function diffValues(
  legacy: unknown,
  next: unknown,
  path: string,
  commandIndex: number,
  command: string,
  out: DiffEntry[],
): void {
  if (out.length >= 25) return;
  if (legacy === next) return;
  if (typeof legacy === 'number' && typeof next === 'number' && Number.isNaN(legacy) && Number.isNaN(next)) {
    return;
  }
  if (
    legacy === null ||
    next === null ||
    typeof legacy !== 'object' ||
    typeof next !== 'object'
  ) {
    out.push({ commandIndex, command, path, legacy, next });
    return;
  }
  if (Array.isArray(legacy) !== Array.isArray(next)) {
    out.push({ commandIndex, command, path, legacy, next });
    return;
  }
  if (Array.isArray(legacy) && Array.isArray(next)) {
    if (legacy.length !== next.length) {
      out.push({ commandIndex, command, path: `${path}.length`, legacy: legacy.length, next: next.length });
    }
    const length = Math.max(legacy.length, next.length);
    for (let index = 0; index < length; index += 1) {
      diffValues(legacy[index], next[index], `${path}[${index}]`, commandIndex, command, out);
    }
    return;
  }
  const left = legacy as Record<string, unknown>;
  const right = next as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if (!Object.hasOwn(left, key) || !Object.hasOwn(right, key)) {
      out.push({
        commandIndex,
        command,
        path: `${path}.${key}`,
        legacy: left[key],
        next: right[key],
      });
      continue;
    }
    diffValues(left[key], right[key], `${path}.${key}`, commandIndex, command, out);
  }
}

function comparableSnapshot(
  snapshot: LegacySnapshot | HeadlessSnapshot,
  legacy: boolean,
): Record<string, unknown> {
  const view = legacy ? (snapshot as LegacySnapshot).view : (snapshot as HeadlessSnapshot).view;
  return {
    state: snapshot.state,
    rngState: snapshot.rngState,
    dialogue: snapshot.dialogue,
    pending: snapshot.pending,
    location: snapshot.location,
    npc: snapshot.npc,
    settlement: snapshot.settlement,
    eventLog: snapshot.eventLog,
    view: normalizeView(view as AnyView),
  };
}

function properties(game: HeadlessGame): string[] {
  const state = game.engine.state;
  const violations: string[] = [];
  for (const [heroine, value] of Object.entries(state.affection)) {
    if (!Number.isFinite(value) || value < 0 || value > 100) violations.push(`affection.${heroine}=${value}`);
  }
  if (!Number.isFinite(state.money) || state.money < 0) violations.push(`money=${state.money}`);
  if (!Number.isInteger(state.slot) || state.slot < 0 || state.slot > 3) violations.push(`slot=${state.slot}`);
  if (!Number.isInteger(state.day) || state.day < 1) violations.push(`day=${state.day}`);
  if (state.ending !== null && !game.engine.catalog.endings.some((ending) => ending.id === state.ending)) {
    violations.push(`ending=${state.ending}`);
  }
  const rng = state.rng.state;
  if (!Number.isInteger(rng) || rng < 0 || rng > 0xffffffff) violations.push(`rngState=${rng}`);
  const items = new Set(game.engine.collect.items.map((item) => item.id));
  for (const id of Object.keys(state.collected)) {
    if (!items.has(id)) violations.push(`collected=${id}`);
  }
  const map = game.engine.catalog.maps[state.location.map];
  if (!map) violations.push(`location.map=${state.location.map}`);
  else if (map.solid?.[state.location.y]?.[state.location.x] === true) {
    violations.push(`location.solid=${state.location.map}:${state.location.x},${state.location.y}`);
  }
  for (const [id, count] of Object.entries(state.inventory)) {
    if (!Number.isFinite(count) || count <= 0) violations.push(`inventory.${id}=${count}`);
    if (!game.engine.catalog.items[id]) violations.push(`inventory.unknown=${id}`);
  }
  return violations;
}

/** Drive dialogue and minigame views for both adapters until neither is waiting. */
function settle(legacy: LegacySession, game: HeadlessGame): void {
  for (let step = 0; step < 300; step += 1) {
    const view = legacy.getView() as AnyView;
    if (!view) return;
    if (view.type === 'line') {
      legacy.dispatch({ type: 'advance' });
      game.dispatch({ type: 'advance' });
    } else if (view.type === 'choice') {
      const option = view.choices?.find((entry) => entry.enabled);
      if (!option) throw new Error('no enabled choice');
      legacy.dispatch({ type: 'choose', index: option.index });
      game.dispatch({ type: 'choose', index: option.index });
    } else if (view.type === 'minigame') {
      legacy.dispatch({ type: 'resolveMinigame', tier: 0 });
      game.dispatch({ type: 'resolveMinigame', tier: 0 });
    } else {
      throw new Error('unexpected dialogue view');
    }
  }
  throw new Error('dialogue did not settle');
}

function settleForced(legacy: LegacySession, game: HeadlessGame, diffs: DiffEntry[], index: number, command: string): void {
  for (let depth = 0; depth < 3; depth += 1) {
    const step = game.engine.lastSettle.find((entry) => entry.type === 'forced');
    if (!step || step.type !== 'forced') return;
    const legacyStep = legacy.snapshot().settlement.find((entry) => entry['type'] === 'forced');
    if (!legacyStep) {
      diffs.push({ commandIndex: index, command, path: 'settlement.forced', legacy: null, next: step });
      return;
    }
    legacy.dispatch({ type: 'beginForced', step: legacyStep });
    game.dispatch({ type: 'beginForced', step: legacyStep });
    settle(legacy, game);
  }
}

export function runScenario(scenario: Scenario): ScenarioResult {
  const catalog = createCatalog();
  const legacy = createLegacy(scenario.seed, scenario.clock);
  const game = new HeadlessGame(catalog, { now: () => scenario.clock, storage: createMemoryStorage() });
  const diffs: DiffEntry[] = [];
  let commandsRun = 0;
  let violations: string[] = [];
  try {
    legacy.dispatch({ type: 'newGame', name: 'Scenario', seed: scenario.seed });
    game.dispatch({ type: 'newGame', name: 'Scenario', seed: scenario.seed });
    for (let index = 0; index < scenario.commands.length; index += 1) {
      const command = scenario.commands[index];
      if (!command) break;
      if (game.engine.state.ending !== null) break;
      commandsRun += 1;
      const legacyResult = legacy.dispatch(command);
      const nextResult = game.dispatch(command);
      if (!RESULT_EXCLUDED.has(command.type) && stableJson(legacyResult) !== stableJson(nextResult)) {
        diffValues(legacyResult, nextResult, 'result', index, command.type, diffs);
      }
      settle(legacy, game);
      settleForced(legacy, game, diffs, index, command.type);
      const legacySnapshot = legacy.snapshot();
      const nextSnapshot = game.snapshot();
      diffValues(
        comparableSnapshot(legacySnapshot, true),
        comparableSnapshot(nextSnapshot, false),
        'snapshot',
        index,
        command.type,
        diffs,
      );
      if (stableJson(legacy.getWarnings()) !== stableJson(game.getWarnings())) {
        diffValues(legacy.getWarnings(), game.getWarnings(), 'warnings', index, command.type, diffs);
      }
      violations = properties(game);
      if (violations.length > 0 || diffs.length > 0) break;
    }
    const state = game.engine.state;
    const finalHash = stableJson(state);
    if (scenario.expectedFinalHash !== undefined && scenario.expectedFinalHash !== finalHash) {
      diffs.push({
        commandIndex: commandsRun,
        command: 'final',
        path: 'finalHash',
        legacy: scenario.expectedFinalHash,
        next: finalHash,
      });
    }
    return {
      id: scenario.id,
      seed: scenario.seed,
      commandsRun,
      ok: diffs.length === 0 && violations.length === 0,
      diffs,
      finalDay: state.day,
      finalSlot: state.slot,
      ending: state.ending,
      finalHash,
      propertyViolations: violations,
    };
  } finally {
    legacy.dispose();
    game.dispose();
  }
}

/** 30-day command script, deterministic per seed and strategy. */
export function buildScenario(id: string, seed: number, strategy: 'heroine' | 'mixed' | 'idle' | 'economy' | 'saveLoad'): Scenario {
  const patterns: ScenarioCommand[][] = [
    [
      { type: 'talk', heroine: 'mira' },
      { type: 'talk', heroine: 'yuki' },
      { type: 'talk', heroine: 'rin' },
      { type: 'rest' },
      { type: 'sleep' },
    ],
    [
      { type: 'activity', id: 'fishing' },
      { type: 'rest' },
      { type: 'rest' },
      { type: 'sleep' },
    ],
    [
      { type: 'buy', shop: 'street_food', item: 'skewers' },
      { type: 'gift', heroine: 'mira', item: 'skewers' },
      { type: 'rest' },
      { type: 'sleep' },
    ],
    [
      { type: 'talk', heroine: 'mira' },
      { type: 'activity', id: 'read_books' },
      { type: 'rest' },
      { type: 'sleep' },
    ],
  ];
  const selected: ScenarioCommand[] = [];
  if (strategy === 'idle') {
    for (let day = 0; day < 31; day += 1) {
      selected.push({ type: 'rest' }, { type: 'rest' }, { type: 'sleep' });
    }
  } else if (strategy === 'economy') {
    for (let day = 0; day < 31; day += 1) {
      selected.push({ type: 'buy', shop: 'street_food', item: 'skewers' });
      selected.push({ type: 'activity', id: 'run_laps' });
      selected.push({ type: 'buy', shop: 'general_store', item: 'wristband' });
      selected.push({ type: 'rest' }, { type: 'sleep' });
    }
  } else {
    for (let day = 0; day < 31; day += 1) {
      const pattern = patterns[(day + (strategy === 'mixed' ? 1 : 0)) % patterns.length] ?? patterns[0] ?? [];
      selected.push(...pattern.map((command) => ({ ...command })));
      if (strategy === 'saveLoad') {
        selected.push({ type: 'save', slot: 1 });
        if (day === 10) selected.push({ type: 'load', slot: 1 });
      }
    }
  }
  return { id, seed, clock: 1700000000000 + seed, commands: selected };
}
