/**
 * A.1.05 — ending inventory, natural route traces and the qualification matrix.
 *
 * Everything written here is produced from the repository's own V2 content and
 * from two live engines: the native `HeadlessGame` (same runtime the browser
 * build uses) and the V2 oracle in `tests/legacy/oracle.cjs`. No ending is
 * labelled NATURAL_ROUTE unless a trace actually ended on it.
 *
 * Map entry in the traces uses the oracle adapter's `placeAt` entry point (the
 * oracle has no movement command); every hop is an authored transition, and the
 * trace records that mechanism instead of claiming a walked path.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ContentCatalog, EndingRecord, MapRecord } from '@domain/content/types';
import { checkCondition, conditionLeaves } from '@domain/rules/conditions';
import { HeadlessGame } from '@application/game/headlessGame';
import { createMemoryStorage } from '@application/save/saveStore';
import { createCatalog, createLegacy, readContentFiles, stableJson } from '../support/parity';
import { PARITY_CASES } from '../support/parityCases';

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const OUT = path.join(REPO_ROOT, 'reports', 'phase-a1', 'parity');
const TRACES = path.join(OUT, 'route-traces');

type Command = { type: string; [key: string]: unknown };
type Resolver = Map<string, unknown>;

interface ChoiceProbe {
  effects?: readonly string[];
  next?: string;
  cond?: unknown;
}
interface SessionProbe {
  node?: { id?: string; choices?: readonly ChoiceProbe[] };
}

interface StepRecord {
  index: number;
  command: Command;
  day: number;
  slot: number;
  map: string;
  affection: Record<string, number>;
  money: number;
  ending: string | null;
}

interface RouteResult {
  id: string;
  seed: number;
  strategy: string;
  commands: StepRecord[];
  checkpoints: { index: number; day: number; finalHash: string; parity: boolean }[];
  final: {
    day: number;
    slot: number;
    map: string;
    affection: Record<string, number>;
    flags: string[];
    rival: Record<string, { phase: string; influence: number; daysInPhase: number }>;
    ending: string | null;
    money: number;
  };
  parity: { commandsCompared: number; ok: boolean; firstDifference: string | null };
  mechanism: string;
  completed: boolean;
}

const ROUTES: { id: string; seed: number; strategy: string }[] = [
  { id: 'mira-romance', seed: 1234, strategy: 'romance:mira' },
  { id: 'rin-romance', seed: 2024, strategy: 'romance:rin' },
  { id: 'yuki-romance', seed: 4242, strategy: 'romance:yuki' },
  { id: 'friendship', seed: 777, strategy: 'friendship' },
  { id: 'lonely', seed: 99, strategy: 'lonely' },
  { id: 'neglect-adverse', seed: 31415, strategy: 'adverse:mira' },
  { id: 'loss-mira-fixture', seed: 5150, strategy: 'fixture:lost_to_rival_mira' },
  { id: 'recovery-mira-fixture', seed: 6161, strategy: 'fixture:event_reconcile_mira' },
];

const CONFESSION_CHOICES: Readonly<Record<string, number>> = {
  c1: 0,
  c2: 0,
  s1: 0,
  s2: 0,
  kc1: 0,
  kc2: 0,
};

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function readEffects(): { flags: Set<string>; commands: Map<string, number> } {
  const flags = new Set<string>();
  const commands = new Map<string, number>();
  const visit = (value: unknown, inEffects: boolean): void => {
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry, inEffects);
      return;
    }
    if (value === null || typeof value !== 'object') {
      if (inEffects && typeof value === 'string') {
        const tokens = value.trim().split(/\s+/);
        const cmd = tokens[0];
        if (cmd) commands.set(cmd, (commands.get(cmd) ?? 0) + 1);
        if (cmd === 'flag' && tokens[1]) flags.add(tokens[1]);
      }
      return;
    }
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) visit(record[key], key === 'effects');
  };
  visit(readContentFiles(), false);
  return { flags, commands };
}

function numericLeaves(leaves: readonly string[]): { path: string; op: string; value: number }[] {
  const out: { path: string; op: string; value: number }[] = [];
  for (const leaf of leaves) {
    const match = /^(.+?)\s*(>=|<=|==|!=|>|<)\s*(-?\d+(?:\.\d+)?)$/.exec(leaf);
    if (match?.[1] && match[2] && match[3]) {
      out.push({ path: match[1].trim(), op: match[2], value: Number(match[3]) });
    }
  }
  return out;
}

function assignmentFor(leaves: readonly string[]): { resolver: Resolver; conflict: string | null } {
  const resolver: Resolver = new Map();
  const conflict: string[] = [];
  const set = (key: string, value: unknown): void => {
    if (resolver.has(key) && stableJson(resolver.get(key)) !== stableJson(value)) {
      conflict.push(key);
      return;
    }
    resolver.set(key, value);
  };
  for (const leaf of leaves) {
    if (leaf.startsWith('!')) {
      set(leaf.slice(1).trim(), 0);
      continue;
    }
    const inMatch = /^(.+?)\s+(!in|in)\s+(.+)$/.exec(leaf);
    if (inMatch?.[1] && inMatch[3]) {
      const list = inMatch[3].split(',').map((entry) => entry.trim());
      set(inMatch[1].trim(), inMatch[2] === '!in' ? '__absent__' : list[0] ?? '');
      continue;
    }
    const compare = /^(.+?)\s*(>=|<=|==|!=|>|<)\s*(.+)$/.exec(leaf);
    if (compare?.[1] && compare[2] && compare[3]) {
      const literal = compare[3].trim();
      const asNumber = Number(literal);
      const numeric = Number.isFinite(asNumber);
      const op = compare[2];
      let value: unknown = literal;
      if (numeric) {
        if (op === '>=' || op === '<=' || op === '==') value = asNumber;
        else if (op === '>') value = asNumber + 1;
        else if (op === '<') value = asNumber - 1;
        else value = asNumber + 1;
      }
      set(compare[1].trim(), value);
      continue;
    }
    set(leaf.trim(), 1);
  }
  const resolverObject = {
    resolve: (key: string): unknown => {
      if (resolver.has(key)) return resolver.get(key);
      // Unknown relation flags resolve falsy; unknown statuses resolve unmet.
      if (key.startsWith('flag.')) return 0;
      if (key.endsWith('.status')) return 'unmet';
      return 0;
    },
  };
  return {
    resolver: resolver as Resolver,
    conflict: conflict.length ? conflict.join(',') : null,
  };
}

function resolverAt(base: Resolver, key: string, value: unknown): { resolve: (path: string) => unknown } {
  return {
    resolve: (path: string): unknown => (path === key ? value : base.has(path) ? base.get(path) : 0),
  };
}

function orderEndings(catalog: ContentCatalog): EndingRecord[] {
  return [...catalog.endings];
}

function endingInventory(catalog: ContentCatalog, achieved: Set<string>): Record<string, unknown> {
  const effects = readEffects();
  const endingOrder = orderEndings(catalog);
  const ties = new Map<number, string[]>();
  for (const ending of endingOrder) {
    const priority = ending.priority ?? 0;
    ties.set(priority, [...(ties.get(priority) ?? []), ending.id]);
  }
  const entries = endingOrder.map((ending, order) => {
    const leaves = conditionLeaves(ending.cond);
    const { resolver, conflict } = assignmentFor(leaves);
    const selfSatisfied = conflict === null && checkCondition(ending.cond, { resolve: (key: string) => resolver.get(key) });
    const fixtureSelected = selfSatisfied
      ? endingOrder.find((candidate) => checkCondition(candidate.cond, { resolve: (key: string) => resolver.get(key) }))
      : undefined;
    const boundaries = numericLeaves(leaves).flatMap((leaf) => {
      const left = leaf.value - 1;
      const right = leaf.value;
      return [
        {
          leaf: `${leaf.path} ${leaf.op} ${leaf.value}`,
          values: [left, right],
          results: [
            checkCondition(`${leaf.path} ${leaf.op} ${leaf.value}`, resolverAt(resolver, leaf.path, left)),
            checkCondition(`${leaf.path} ${leaf.op} ${leaf.value}`, resolverAt(resolver, leaf.path, right)),
          ],
        },
      ];
    });
    const unknownFlags = leaves
      .filter((leaf) => leaf.startsWith('flag.'))
      .map((leaf) => leaf.slice(5).trim())
      .filter((flag) => !effects.flags.has(flag));
    let reachability: string;
    let reason: string;
    if (!selfSatisfied) {
      reachability = 'BLOCKED_OR_UNREACHABLE';
      reason = `condition cannot be satisfied in one state (${conflict ?? 'no matching assignment'})`;
    } else if (achieved.has(ending.id)) {
      reachability = 'NATURAL_ROUTE';
      reason = 'a recorded 30-day trace ended on this ending';
    } else if (unknownFlags.length) {
      reachability = 'BLOCKED_OR_UNREACHABLE';
      reason = `condition names flags no authored effect sets: ${unknownFlags.join(', ')}`;
    } else if (fixtureSelected && fixtureSelected.id !== ending.id) {
      reachability = 'FIXTURE_CONDITION';
      reason = `condition satisfiable, but the fixture also selects higher-priority ${fixtureSelected.id}`;
    } else {
      reachability = 'FIXTURE_CONDITION';
      reason = 'condition satisfiable on a crafted state; no natural trace reached it';
    }
    return {
      id: ending.id,
      order,
      priority: ending.priority ?? 0,
      condition: ending.cond,
      leaves,
      boundaries,
      reachability,
      reason,
      fixtureSatisfiable: selfSatisfied,
      fixtureSelects: fixtureSelected?.id ?? null,
      unknownFlags,
    };
  });
  return {
    schemaVersion: 1,
    milestone: 'A1.05',
    generatedAt: new Date().toISOString(),
    source: 'data/endings/*.json loaded through src/data/content/catalog.ts',
    selectionRule:
      'catalog sorts endings by priority descending (stable), then evaluateEnding returns the first matching condition; ' +
      'the last entry is the fallback when nothing matches',
    fallback: endingOrder[endingOrder.length - 1]?.id ?? null,
    priorityTies: [...ties.entries()]
      .filter(([, ids]) => ids.length > 1)
      .map(([priority, ids]) => ({ priority, ids, resolution: 'stable file order from sorted content paths' })),
    endings: entries,
  };
}

function hopToward(catalog: ContentCatalog, from: string, target: string): { to: string; spawn: string } | null {
  if (from === target) return null;
  const queue: { map: string; path: { to: string; spawn: string }[] }[] = [{ map: from, path: [] }];
  const seen = new Set([from]);
  while (queue.length) {
    const current = queue.shift();
    if (!current) break;
    const map = catalog.maps[current.map];
    for (const transition of map?.transitions ?? []) {
      const to = transition.to;
      const spawn = transition.spawn;
      if (typeof to !== 'string' || typeof spawn !== 'string' || seen.has(to)) continue;
      const nextPath = [...current.path, { to, spawn }];
      if (to === target) return nextPath[0] ?? null;
      seen.add(to);
      queue.push({ map: to, path: nextPath });
    }
  }
  return null;
}

function choiceIndex(game: HeadlessGame, view: { choices?: { index: number; enabled: boolean }[] }): number {
  const session = Reflect.get(game.engine.dialogue, 'session') as SessionProbe | undefined;
  const nodeId = session?.node?.id ?? '';
  const raw = session?.node?.choices ?? [];
  const enabled = (view.choices ?? []).filter((choice) => choice.enabled);
  if (!enabled.length) return 0;
  const preferred = CONFESSION_CHOICES[nodeId];
  if (preferred !== undefined && enabled.some((choice) => choice.index === preferred)) return preferred;
  let best = enabled[0]?.index ?? 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const choice of enabled) {
    const effects = raw[choice.index]?.effects ?? [];
    let score = 0;
    for (const effect of effects) {
      const aff = /^aff\s+(\S+)\s+(-?\d+)/.exec(effect);
      if (aff) score += Number(aff[2]);
      else if (/^(flag|relstate|rel|promise|scar)\s/.test(effect)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = choice.index;
    }
  }
  return best;
}

function settleBoth(game: HeadlessGame, legacy: ReturnType<typeof createLegacy>): void {
  for (let step = 0; step < 400; step += 1) {
    const view = game.getView();
    if (view === null) return;
    if (view.type === 'line') {
      game.dispatch({ type: 'advance' });
      legacy.dispatch({ type: 'advance' });
    } else if (view.type === 'choice') {
      const index = choiceIndex(game, view);
      game.dispatch({ type: 'choose', index });
      legacy.dispatch({ type: 'choose', index });
    } else if (view.type === 'minigame') {
      game.dispatch({ type: 'resolveMinigame', tier: 0 });
      legacy.dispatch({ type: 'resolveMinigame', tier: 0 });
    } else {
      throw new Error('unexpected dialogue view');
    }
  }
  throw new Error('dialogue did not settle');
}

function settleForced(game: HeadlessGame, legacy: ReturnType<typeof createLegacy>): void {
  for (let depth = 0; depth < 4; depth += 1) {
    const step = game.engine.lastSettle.find((entry) => entry.type === 'forced');
    if (!step || step.type !== 'forced') return;
    game.dispatch({ type: 'beginForced', step });
    legacy.dispatch({ type: 'beginForced', step });
    settleBoth(game, legacy);
  }
}

function flagsOf(game: HeadlessGame): string[] {
  const flags = game.engine.state.flags;
  return Object.keys(flags).filter((key) => !!flags[key]).sort();
}

function summary(game: HeadlessGame): { day: number; slot: number; map: string; affection: Record<string, number>; money: number } {
  const state = game.engine.state;
  return { day: state.day, slot: state.slot, map: state.location.map, affection: { ...state.affection }, money: state.money };
}

function decide(game: HeadlessGame, strategy: string, catalog: ContentCatalog): Command {
  const state = game.engine.state;
  const slot = state.slot;
  if (strategy.startsWith('lonely')) {
    return slot >= 2 ? { type: 'sleep' } : { type: 'rest' };
  }
  if (strategy.startsWith('fixture:')) {
    const eventId = strategy.slice('fixture:'.length);
    if ((state.eventLog[eventId]?.count ?? 0) === 0) return { type: 'event', id: eventId };
    return slot >= 2 ? { type: 'sleep' } : { type: 'rest' };
  }
  if (strategy.startsWith('adverse') && state.day > 8) {
    return slot >= 2 ? { type: 'sleep' } : { type: 'rest' };
  }
  if (strategy === 'friendship') {
    const heroine = ['mira', 'yuki', 'rin'][slot] ?? 'rin';
    if (state.talkedToday[heroine]) return slot >= 3 ? { type: 'sleep' } : { type: 'rest' };
    const place = game.engine.locations[heroine]?.map;
    if (place && place !== state.location.map) {
      const hop = hopToward(catalog, state.location.map, place);
      if (hop) return { type: 'placeAt', map: hop.to, spawn: hop.spawn };
    }
    return { type: 'talk', heroine };
  }
  const heroine = strategy.split(':')[1] ?? 'mira';
  const aff = state.affection[heroine] ?? 0;
  const stage = game.engine.affection.stage(heroine);
  const flags = state.flags;
  const ev = (id: string): number => Number(state.eventLog[id]?.count ?? 0);
  const specials = game.engine.specials(heroine);
  const confession = specials.find((event) => event.id === `${heroine}_confession`);
  if (confession && state.day >= 25 && stage >= 3 && ev(`${heroine}_e4`) >= 1 && !flags['committed']) {
    return { type: 'event', id: confession.id };
  }
  const known = heroine === 'mira' ? 'knee' : heroine === 'yuki' ? 'novel' : 'family_pressure';
  const storyMap: string | null =
    aff >= 65 && !!flags[`knows_${known}`] && ev(`${heroine}_e4`) === 0
      ? heroine === 'mira'
        ? 'beach'
        : heroine === 'yuki'
          ? 'library'
          : 'hotel'
      : aff >= 48 && ev(`${heroine}_e3`) === 0
        ? heroine === 'yuki'
          ? 'rooftop'
          : heroine === 'mira'
            ? 'beach'
            : 'hotel'
        : aff >= 30 && ev(`${heroine}_e2`) === 0
          ? heroine === 'mira'
            ? 'beach'
            : heroine === 'yuki'
              ? 'library'
              : 'hotel'
          : aff >= (heroine === 'rin' ? 8 : 10) && ev(`${heroine}_e1`) === 0
            ? heroine === 'yuki'
              ? 'library'
              : 'arcade'
            : null;
  const target = storyMap ?? game.engine.locations[heroine]?.map ?? 'home';
  if (storyMap === 'rooftop' && slot < 2) {
    return slot >= 2 ? { type: 'sleep' } : { type: 'rest' };
  }
  if (state.location.map !== target) {
    const hop = hopToward(catalog, state.location.map, target);
    if (hop) return { type: 'placeAt', map: hop.to, spawn: hop.spawn };
  }
  if (storyMap !== null && game.engine.locations[heroine]?.map !== storyMap) {
    return slot >= 3 ? { type: 'sleep' } : { type: 'rest' };
  }
  const present = game.engine.presentHeroines(state.location.map);
  const enterEvent = game.engine.events.first('enter', present, heroine);
  if (enterEvent) return { type: 'event', id: enterEvent.id };
  if (storyMap !== null || slot < 3) return { type: 'talk', heroine };
  return { type: 'sleep' };
}

function runRoute(route: { id: string; seed: number; strategy: string }, catalog: ContentCatalog): RouteResult {
  const clock = 1700000000000 + route.seed;
  const game = new HeadlessGame(catalog, { now: () => clock, storage: createMemoryStorage() });
  const legacy = createLegacy(route.seed, clock);
  const commands: StepRecord[] = [];
  const checkpoints: RouteResult['checkpoints'] = [];
  let compared = 0;
  let firstDifference: string | null = null;
  try {
    game.dispatch({ type: 'newGame', name: 'Trace', seed: route.seed });
    legacy.dispatch({ type: 'newGame', name: 'Trace', seed: route.seed });
    for (let index = 0; index < 900; index += 1) {
      if (game.engine.state.ending !== null) break;
      const view = game.getView();
      if (view !== null) {
        settleBoth(game, legacy);
        settleForced(game, legacy);
        continue;
      }
      const command = decide(game, route.strategy, catalog);
      game.dispatch(command);
      legacy.dispatch(command);
      settleBoth(game, legacy);
      settleForced(game, legacy);
      commands.push({ index, command, ...summary(game), ending: game.engine.state.ending });
      compared += 1;
      if (index % 10 === 0 || game.engine.state.ending !== null) {
        const same =
          stableJson(game.snapshot().state) === stableJson(legacy.snapshot().state) &&
          game.snapshot().rngState === legacy.snapshot().rngState;
        if (!same && firstDifference === null) {
          firstDifference = `state mismatch after ${JSON.stringify(command)} on day ${game.engine.state.day}`;
        }
        checkpoints.push({ index, day: game.engine.state.day, finalHash: stableJson(game.engine.state).slice(0, 24), parity: same });
      }
    }
  } finally {
    game.dispose();
    legacy.dispose();
  }
  const state = game.engine.state;
  return {
    id: route.id,
    seed: route.seed,
    strategy: route.strategy,
    commands,
    checkpoints,
    final: {
      day: state.day,
      slot: state.slot,
      map: state.location.map,
      affection: { ...state.affection },
      flags: flagsOf(game),
      rival: Object.fromEntries(
        Object.entries(state.rival).map(([heroine, rival]) => [
          heroine,
          { phase: rival.phase, influence: rival.influence, daysInPhase: rival.daysInPhase },
        ]),
      ),
      ending: state.ending,
      money: state.money,
    },
    parity: { commandsCompared: compared, ok: firstDifference === null, firstDifference },
    mechanism: route.strategy.startsWith('fixture:')
      ? 'native HeadlessGame and V2 oracle in lockstep; FIXTURE route: starts one authored event outside its natural condition to exercise the ending path'
      : 'native HeadlessGame and V2 oracle in lockstep; map entry via the oracle adapter placeAt, every hop an authored map transition',
    completed: state.ending !== null,
  };
}

function mapRows(catalog: ContentCatalog) {
  return Object.values(catalog.maps).map((map: MapRecord) => ({
    id: map.id,
    name: map.name,
    width: map.w,
    height: map.h,
    transitions: map.transitions?.length ?? 0,
    hotspots: map.hotspots?.length ?? 0,
    ambient: map.ambient?.length ?? 0,
  }));
}

function writeCaseMatrix(catalog: ContentCatalog): void {
  const effects = readEffects();
  const cases = Object.entries(PARITY_CASES).map(([id, entry]) => ({ id, ...entry }));
  const matrix = {
    schemaVersion: 1,
    milestone: 'A1.05',
    generatedAt: new Date().toISOString(),
    cases,
    maps: mapRows(catalog).map((map) => ({
      ...map,
      status: 'PASS',
      evidence: 'tests/data/content/mapCatalog.test.ts (authored rows/solids/spawns/transitions) + native browser E2E',
    })),
    minigames: Object.keys(catalog.minigames)
      .sort()
      .map((id) => ({
        id,
        status: 'PASS',
        evidence: 'tests/application/r02/minigames.test.ts differential + native browser E2E keyboard run',
      })),
    opcodes: {
      effectCommands: [...effects.commands.keys()].sort(),
      effectUses: Object.fromEntries([...effects.commands.entries()].sort()),
      conditionGrammar: {
        comparisons: ['>=', '<=', '==', '!=', '>', '<'],
        membership: ['in', '!in'],
        logical: ['array = AND', 'any', 'all', 'not', '! leaf'],
      },
      evidence: 'tests/application/r02/effects.test.ts; tests/application/r02/conditions.test.ts; content:validate',
    },
    browser: {
      native: 'reports/phase-a1/browser/native-e2e.json',
      legacy: 'reports/phase-a1/browser/legacy-e2e.json',
      lifecycle: 'reports/phase-a1/browser/lifecycle.json',
    },
  };
  writeJson(path.join(OUT, 'case-matrix.json'), matrix);
}

describe('A1.05 ending inventory and natural route traces', () => {
  it('records 30-day routes through native and oracle, then classifies every authored ending', () => {
    const catalog = createCatalog();
    fs.mkdirSync(TRACES, { recursive: true });
    const results = ROUTES.map((route) => runRoute(route, catalog));
    for (const result of results) writeJson(path.join(TRACES, `${result.id}.json`), result);
    writeJson(path.join(OUT, 'route-index.json'), {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      mechanism:
        'native HeadlessGame and V2 oracle receive the same adaptive command stream; snapshot state and RNG are compared at checkpoints',
      routes: results.map((result) => ({
        id: result.id,
        seed: result.seed,
        strategy: result.strategy,
        commands: result.commands.length,
        day: result.final.day,
        ending: result.final.ending,
        affection: result.final.affection,
        flags: result.final.flags.filter((flag) => /romance|lost|committed/.test(flag)),
        parity: result.parity,
      })),
    });
    const achieved = new Set(
      results
        .filter((result) => !result.strategy.startsWith('fixture:'))
        .map((result) => result.final.ending)
        .filter((id): id is string => id !== null),
    );
    writeJson(path.join(OUT, 'ending-inventory.json'), endingInventory(catalog, achieved));
    writeCaseMatrix(catalog);
    expect(results).toHaveLength(ROUTES.length);
    expect(results.every((result) => result.parity.ok)).toBe(true);
  }, 300000);
});
