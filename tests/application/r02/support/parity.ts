import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { loadContent } from '@data/content/catalog';
import { HeadlessGame } from '@application/game/headlessGame';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const DATA_ROOT = path.join(REPO_ROOT, 'data');

export interface LegacySnapshot {
  state: Record<string, unknown> | null;
  rngState: number;
  dialogue: { id: string; graphId: string; nodeId: string | null; opts: Record<string, unknown> } | null;
  view: AnyView;
  pending: { slots: number; goto: unknown; ending: unknown };
  location: { map: string; x: number; y: number; dir: string };
  npc: Record<string, { map: string; anchor: string; x: number; y: number }>;
  settlement: Record<string, unknown>[];
  eventLog: Record<string, { count: number; lastDay: number; lastSlot: number }>;
  events: unknown[];
}

export interface LegacySession {
  TS: LegacyApi;
  dispatch(command: { type: string; [key: string]: unknown }): unknown;
  snapshot(): LegacySnapshot;
  getView(): AnyView;
  getWarnings(): string[];
  drainEvents(): unknown[];
  dispose(): void;
}

export interface LegacyHotspot {
  id: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  [key: string]: unknown;
}

export interface LegacyAmbient {
  id: string;
  x?: number;
  y?: number;
  [key: string]: unknown;
}

export interface LegacyTransition {
  to: string;
  spawn: string;
  [key: string]: unknown;
}

export interface LegacyMap {
  rows: string[];
  solid: boolean[][];
  anchors: Record<string, [number, number]>;
  spawns: Record<string, [number, number]>;
  transitions: LegacyTransition[];
  hotspots: LegacyHotspot[];
  ambient: LegacyAmbient[];
  [key: string]: unknown;
}

export interface LegacyState {
  day: number;
  slot: number;
  playSlots: number;
  money: number;
  flags: Record<string, unknown>;
  affection: Record<string, number>;
  relationship: Record<string, Record<string, unknown>>;
  rival: Record<string, Record<string, unknown>>;
  inventory: Record<string, number>;
  journal: Record<string, unknown>[];
  stats: Record<string, number>;
  forecast: (string | null)[];
  location: { map: string; x: number; y: number; dir: string };
  knowledge: Record<string, Record<string, unknown>>;
  eventLog: Record<string, { count: number; lastDay: number; lastSlot: number }>;
  ending: string | null;
  seen: Record<string, number>;
  talkCount: Record<string, number>;
  talkedToday: Record<string, number>;
  giftedToday: Record<string, boolean>;
  promise: Record<string, unknown>;
  rumors: Record<string, unknown>;
  memories: Record<string, unknown>;
  meaningfulContact: Record<string, unknown>;
  npcChat: Record<string, number>;
  collected: Record<string, { day: number; slot: number }>;
  photos: Record<string, unknown>[];
  friends: Record<string, number>;
  rng: { s: number; next(): number; state?: number };
  stepSlot(): { newDay: boolean; over: boolean };
  setFlag(name: string, value?: unknown): void;
  clearFlag(name: string): void;
  flag(name: string): unknown;
  serialize(): Record<string, unknown>;
  deserialize(value: unknown): void;
  addJournal(entry: Record<string, unknown>): void;
  addMoney(value: number): void;
  addStat(name: string, amount: number): void;
  addItem(id: string, amount?: number): void;
  removeItem(id: string, amount?: number): boolean;
}

export interface LegacyFlow {
  loc: Record<string, { map: string; anchor: string; x: number; y: number }>;
  pending: { slots: number; goto: unknown; ending: unknown };
  lastSettle: Record<string, unknown>[];
  isPresent(heroine: string, map?: string): boolean;
  presentHeroines(map?: string): string[];
  knownSchedule(heroine: string): Record<string, unknown>;
  refreshNPCs(): void;
  resolvePlace(heroine: string): string | null;
  startTalk(heroine: string): boolean;
  giveGift(heroine: string, item: string): Record<string, unknown>;
  startOuting(heroine: string, outing: unknown): boolean;
  doActivity(id: string): boolean;
  buy(shop: string, item: string): Record<string, unknown>;
  rest(): boolean;
  sleep(): boolean;
  startEvent(event: unknown): boolean;
  beginForced(step: unknown): boolean;
  placeAt(map: string, spawn: string): void;
  specials(heroine: string): Record<string, unknown>[];
  hasMarker(heroine: string): boolean;
  autoEvent(): unknown;
  npcChat(npc: unknown): Record<string, unknown>;
  npcGift(npc: unknown, item: string): Record<string, unknown> | null;
  npcFavor(id: string): Record<string, unknown> | null;
  npcFavorAsk(id: string): string;
  npcFavorDone(id: string): Record<string, unknown> | null;
  npcGossip(id: string): Record<string, unknown> | null;
  npcGossipTake(id: string): string | null;
  addFriend(id: string, amount: number): string[];
  friendLevel(id: string): number;
  recordMeaningfulContact(heroine: string, kind: string, day?: number, slot?: number): void;
  hotspotVisible(hotspot: unknown): boolean;
  [key: string]: unknown;
}

export interface LegacyRng {
  s: number;
  next(): number;
  int(n: number): number;
  pick<T>(arr: readonly T[]): T | undefined;
  weighted(map: Record<string, number>): string;
}

export interface LegacyApi {
  RNG: new (seed?: number) => LegacyRng;
  GameState: LegacyState;
  Flow: LegacyFlow;
  World: {
    p: { x: number; y: number };
    ambient: unknown[];
    events: { on<T extends unknown[]>(name: string, handler: (...args: T) => void): () => void };
    enter(map: string, x: number, y: number, dir: string): void;
    update(dt: number, input: unknown): void;
    interact(): Record<string, unknown> | null;
  };
  Data: {
    config: Record<string, unknown>;
    characters: Record<string, Record<string, unknown>>;
    dialogues: Record<string, Record<string, unknown>>;
    events: Record<string, unknown>[];
    eventsById: Record<string, Record<string, unknown>>;
    items: Record<string, Record<string, unknown>>;
    schedules: Record<string, Record<string, unknown>>;
    maps: Record<string, LegacyMap>;
    endings: Record<string, unknown>[];
    heroineIds: string[];
    villagers: Record<string, unknown>;
    npc_schedules: Record<string, unknown>;
    memories: Record<string, unknown>;
    promises: Record<string, unknown>;
    [key: string]: unknown;
  };
  Conditions: { check(condition: unknown, ctx?: unknown): boolean; validate(expr: unknown): string | null; parse(expr: string): unknown };
  Effects: { run(list: unknown, ctx?: unknown): void; validate(effect: unknown): string | null };
  Strings: {
    setLang(lang: string): void;
    get(key: string, fallback?: string): string;
    languages(): string[];
    lang: string;
    defaults: Record<string, string>;
    tables: Record<string, Record<string, string>>;
  };
  Save: { save(slot: string | number): boolean; load(slot: string | number): boolean; list(): Record<string, unknown>[]; remove(slot: string | number): void; _key(slot: string | number): string };
  DM: { view: Record<string, unknown> | null; start(id: string, opts?: unknown): unknown; advance(): void; choose(index: number): void; resolveMinigame(tier: number): void; abort(): void; active: boolean; _tokens(text: string, speaker: string): string };
  NPCScheduleManager: { getSchedule(id: string, day: number, slot: number | string, weather: string): Record<string, unknown> | null };
  Events: { first(trigger: string, present?: string[], heroine?: string): Record<string, unknown> | null; available(trigger: string, present?: string[], heroine?: string): Record<string, unknown>[]; roll(event: unknown): number; canRun(event: unknown, present?: string[]): boolean; markRun(event: unknown): void; record(id: string): Record<string, unknown> | null };
  Endings: { evaluate(): string | null; paragraphs(ending: Record<string, unknown>): string[] };
  Affection: { stage(heroine: string): number; hearts(heroine: string): number; add(heroine: string, delta: number, ctx?: unknown): number; addTag(heroine: string, tag: string, base: number, ctx?: unknown): number; giftLevel(heroine: string, item: string): string };
  RelationshipManager: {
    get(heroine: string): Record<string, unknown>;
    apply(heroine: string, deltas: Record<string, number>, cause?: string, context?: unknown): unknown;
    transition(heroine: string, status: string, cause?: string): void;
    dailyTick(day: number): void;
  };
  RivalManager: {
    get(heroine: string): Record<string, unknown>;
    setPhase(heroine: string, phase: string, cause?: string, day?: number): void;
    resolveConfrontation(heroine: string, outcome: string, day?: number): void;
    recordMeaningfulContact(heroine: string, kind: string, day?: number, slot?: number): void;
    dailyTick(day: number): void;
  };
  MemoryManager: Record<string, unknown>;
  PromiseManager: Record<string, unknown>;
  RumorManager: Record<string, unknown>;
  Platform: { storage: { getItem(key: string): string | null } };
  [key: string]: unknown;
}

function walk(directory: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.name.endsWith('.json')) out.push(full);
  }
  return out;
}

export function readContentFiles(): Record<string, unknown> {
  const files: Record<string, unknown> = {};
  for (const file of walk(DATA_ROOT)) {
    const relative = path.relative(DATA_ROOT, file).split(path.sep).join('/');
    files[relative] = JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  return files;
}

export function createCatalog() {
  return loadContent(readContentFiles()).catalog;
}

export function createLegacy(seed = 42, clock = 1700000000000): LegacySession {
  const oracle = require('../../../legacy/oracle.cjs') as {
    createLegacySession: (content: unknown, seed: number, clock: number) => LegacySession;
  };
  return oracle.createLegacySession(undefined, seed, clock);
}

export function createLegacyGame(seed = 42, clock = 1700000000000): LegacySession {
  const legacy = createLegacy(seed, clock);
  legacy.dispatch({ type: 'newGame', name: 'Ada', seed });
  return legacy;
}

export function createHeadless(seed = 42, clock = 1700000000000): HeadlessGame {
  const game = new HeadlessGame(createCatalog(), { now: () => clock });
  game.dispatch({ type: 'newGame', name: 'Ada', seed });
  return game;
}

export function legacySend(session: LegacySession, type: string, props: Record<string, unknown> = {}): unknown {
  return session.dispatch({ type, ...props });
}

export function driveTo(
  getView: () => { type: string; choices?: { index: number; enabled: boolean }[] } | null,
  send: (type: string, props?: Record<string, unknown>) => unknown,
  stop: (view: { type: string } | null) => boolean,
  max = 200,
): void {
  for (let index = 0; index < max; index++) {
    const view = getView();
    if (stop(view)) return;
    if (!view) throw new Error('dialogue ended before checkpoint');
    if (view.type === 'line') send('advance');
    else if (view.type === 'choice') {
      const choice = view.choices?.find((entry) => entry.enabled);
      if (!choice) throw new Error('no enabled choice');
      send('choose', { index: choice.index });
    } else if (view.type === 'minigame') send('resolveMinigame', { tier: 0 });
    else throw new Error('unexpected view ' + view.type);
  }
  throw new Error('dialogue did not settle');
}

export interface ViewLike {
  type: string;
  text?: string;
  speaker?: string;
  name?: string;
  prompt?: string | null;
  choices?: { index: number; text: string; enabled: boolean; hint: string | null }[];
  game?: string;
  params?: Record<string, unknown>;
  nodeId?: string;
  node?: unknown;
}

export type AnyView = ViewLike | null;

export function stableJson(value: unknown): string {
  const norm = (input: unknown): unknown => {
    if (input === null || typeof input !== 'object') return input;
    if (Array.isArray(input)) return input.map(norm);
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(input as Record<string, unknown>).sort()) {
      out[key] = norm((input as Record<string, unknown>)[key]);
    }
    return out;
  };
  return JSON.stringify(norm(value));
}

export function normalizeView(view: AnyView): Record<string, unknown> | null {
  if (!view) return null;
  const out: Record<string, unknown> = { type: view.type };
  if (view.type === 'line') {
    out.speaker = view.speaker;
    out.name = view.name;
    out.text = view.text;
  } else if (view.type === 'choice') {
    out.speaker = view.speaker;
    out.name = view.name;
    out.prompt = view.prompt ?? null;
    out.choices = (view.choices ?? []).map((choice) => ({
      index: choice.index,
      text: choice.text,
      enabled: choice.enabled,
      hint: choice.hint,
    }));
  } else {
    out.game = view.game;
    out.params = view.params ?? {};
  }
  return out;
}

export function assertParity(
  expect: typeof import('vitest').expect,
  legacy: LegacySession,
  headless: HeadlessGame,
): void {
  const legacySnapshot = legacy.snapshot();
  const headlessSnapshot = headless.snapshot();
  expect(stableJson(headlessSnapshot.state)).toBe(stableJson(legacySnapshot.state));
  expect(headlessSnapshot.rngState).toBe(legacySnapshot.rngState);
  expect(stableJson(headlessSnapshot.dialogue)).toBe(
    stableJson(
      legacySnapshot.dialogue
        ? {
            id: legacySnapshot.dialogue.id,
            graphId: legacySnapshot.dialogue.graphId,
            nodeId: legacySnapshot.dialogue.nodeId,
            opts: legacySnapshot.dialogue.opts,
          }
        : null,
    ),
  );
  expect(stableJson(headlessSnapshot.pending)).toBe(stableJson(legacySnapshot.pending));
  expect(stableJson(headlessSnapshot.location)).toBe(stableJson(legacySnapshot.location));
  expect(stableJson(headlessSnapshot.npc)).toBe(stableJson(legacySnapshot.npc));
  expect(stableJson(headlessSnapshot.settlement)).toBe(stableJson(legacySnapshot.settlement));
  expect(stableJson(headlessSnapshot.eventLog)).toBe(stableJson(legacySnapshot.eventLog));
  expect(stableJson(normalizeView(headless.getView() as AnyView))).toBe(
    stableJson(normalizeView(legacy.getView() as AnyView)),
  );
  expect(headless.getWarnings()).toEqual(legacy.getWarnings());
}
