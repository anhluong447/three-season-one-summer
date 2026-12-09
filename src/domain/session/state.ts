/**
 * Persistent playthrough state and its codec, ported from `js/core/GameState.js`.
 *
 * The class exposes the same field names as the legacy singleton so the rule
 * ports read like the source. It owns no I/O: the clock is injected, and the
 * new-day pipeline is a callback supplied by the engine.
 */

import { Mulberry32 } from '../shared/rng';
import { clamp, deepClone } from '../shared/util';

export const SLOT_NAMES = ['morning', 'afternoon', 'evening', 'night'] as const;
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export const STAT_NAMES = ['charm', 'intellect', 'fitness'] as const;

export type SlotName = (typeof SLOT_NAMES)[number];
export type Weekday = (typeof WEEKDAYS)[number];
export type StatName = (typeof STAT_NAMES)[number];
export type FlagValue = boolean | number | string;

export interface GridLocationState {
  map: string;
  x: number;
  y: number;
  dir: string;
}

export interface ScarState {
  [key: string]: unknown;
  id: string;
  name: string;
  severity: number;
  originDay: number;
  acknowledged: boolean;
  repairStepIndex: number;
  steps: string[];
  repaired: boolean;
  residualImpact: number;
}

export interface RelationshipStateData {
  [key: string]: unknown;
  trust: number;
  security: number;
  resentment: number;
  commitment: string;
  status: string;
  scars: ScarState[];
  lastMeaningfulContactDay: number | null;
  neglectDays: number;
  lastRepairedDay: number | null;
}

export interface RivalStateData {
  [key: string]: unknown;
  phase: string;
  interest: number;
  influence: number;
  intel: string[];
  strategy: string;
  lastActionDay: number | null;
  warningCount: number;
  confrontationOutcome: string | null;
  daysInPhase: number;
  warningDay?: number | null;
  cooldownUntilDay?: number;
  lastDeescalatedDay?: number | null;
  lastAction?: string | null;
  lastActionDays?: Record<string, number>;
}

export interface MeaningfulContactData {
  count: number;
  lastDay: number | null;
  history: { day: number; slot: number; kind: string; actionId: string }[];
  processedActions: Record<string, boolean>;
}

export interface PromiseRecordData {
  [key: string]: unknown;
  id: string;
  owner: string;
  title?: string;
  desc?: string;
  dueDay?: number | undefined;
  slots?: readonly string[] | undefined;
  place?: string | undefined;
  targetEvent?: string | undefined;
  importance?: string | undefined;
  offerFromDay?: number | undefined;
  offerUntilDay?: number | undefined;
  effectsOnComplete?: readonly string[] | undefined;
  effectsOnMiss?: readonly string[] | undefined;
  effectsOnCancel?: readonly string[] | undefined;
  status: string;
  createdDay: number;
  acceptedDay: number | null;
  resolvedDay?: number;
  hasConflict: boolean;
  cancelReason?: string;
  sourceAction?: string;
  history?: { id: string; status: string; day: number }[];
}

export interface PromiseLedgerData {
  byId: Record<string, PromiseRecordData>;
  history: { id: string; status: string; day: number }[];
}

export interface RumorRecordData {
  [key: string]: unknown;
  id: string;
  templateId: string;
  origin?: string | undefined;
  subjects: string[];
  claim?: string | undefined;
  truth: string;
  sourceNpc?: string | undefined;
  strength: number;
  createdDay: number;
  expiresDay: number;
  heardBy: string[];
  believedBy: string[];
  resolved: boolean;
  debunked: boolean;
  text?: string | undefined;
}

export interface RumorLedgerData {
  active: RumorRecordData[];
  knownByPlayer: string[];
  history: { day: number; type: string; id: string }[];
}

export interface MemoryRecordData {
  id: string;
  name: string;
  desc: string;
  heroine: string | null;
  day: number;
  slot: number;
  witnessed: boolean;
  participants: string[];
}

export interface MemoryLedgerData {
  recorded: MemoryRecordData[];
  scars: Record<string, Record<string, ScarState>>;
}

export interface JournalEntry {
  key: string | null;
  day: number;
  slot: number;
  type: string | null;
  title: string | undefined;
  text: string | undefined;
}

export interface EventLogEntry {
  count: number;
  lastDay: number;
  lastSlot: number;
}

export interface ScheduleSighting {
  map: string;
  anchor: string;
  weather: string;
}

export interface KnowledgeState {
  schedule: Record<string, Record<string, ScheduleSighting>>;
  bio: Record<string, unknown>;
  gifts: Record<string, Record<string, string>>;
}

export interface GameStateData {
  version: number;
  playerName: string;
  day: number;
  slot: number;
  money: number;
  stats: Record<StatName, number>;
  affection: Record<string, number>;
  relationship: Record<string, RelationshipStateData>;
  rival: Record<string, RivalStateData>;
  promises: PromiseLedgerData;
  rumors: RumorLedgerData;
  memories: MemoryLedgerData;
  meaningfulContact: Record<string, MeaningfulContactData>;
  flags: Record<string, FlagValue>;
  inventory: Record<string, number>;
  journal: JournalEntry[];
  forecast: (string | null)[];
  location: GridLocationState;
  seen: Record<string, number>;
  eventLog: Record<string, EventLogEntry>;
  talkCount: Record<string, number>;
  talkedToday: Record<string, number>;
  giftedToday: Record<string, boolean>;
  outingLast: Record<string, number>;
  friends: Record<string, number>;
  npcChat: Record<string, number>;
  collected: Record<string, unknown>;
  photos: Record<string, unknown>[];
  knowledge: KnowledgeState;
  ending: string | null;
  playSlots: number;
  rngState: number;
}

export interface GameConfigView {
  days?: number;
  startDay?: number;
  startWeekday?: number;
  startMoney?: number;
  startMap?: string;
  statCap?: number;
  initialAffection?: number;
  stageThresholds?: readonly number[];
  giftDeltas?: Readonly<Record<string, number>>;
  weatherWeights?: Readonly<Record<string, number>>;
  forcedWeather?: Readonly<Record<string, string>>;
}

const DEFAULT_STATS: Record<StatName, number> = { charm: 0, intellect: 0, fitness: 0 };

export function cloneJournalEntry(entry: JournalEntry): JournalEntry {
  return {
    key: entry.key,
    day: entry.day,
    slot: entry.slot,
    type: entry.type,
    title: entry.title,
    text: entry.text,
  };
}

export class GameState {
  [key: string]: unknown;

  version = 1;
  playerName = 'Alex';
  day = 1;
  slot = 0;
  money = 0;
  stats: Record<StatName, number> = { ...DEFAULT_STATS };
  affection: Record<string, number> = {};
  relationship: Record<string, RelationshipStateData> = {};
  rival: Record<string, RivalStateData> = {};
  promises: PromiseLedgerData = { byId: {}, history: [] };
  rumors: RumorLedgerData = { active: [], knownByPlayer: [], history: [] };
  memories: MemoryLedgerData = { recorded: [], scars: { mira: {}, yuki: {}, rin: {} } };
  meaningfulContact: Record<string, MeaningfulContactData> = {};
  flags: Record<string, FlagValue> = {};
  inventory: Record<string, number> = {};
  journal: JournalEntry[] = [];
  forecast: (string | null)[] = [];
  location: GridLocationState = { map: 'home', x: 5, y: 6, dir: 'down' };
  seen: Record<string, number> = {};
  eventLog: Record<string, EventLogEntry> = {};
  talkCount: Record<string, number> = {};
  talkedToday: Record<string, number> = {};
  giftedToday: Record<string, boolean> = {};
  outingLast: Record<string, number> = {};
  friends: Record<string, number> = {};
  npcChat: Record<string, number> = {};
  collected: Record<string, unknown> = {};
  photos: Record<string, unknown>[] = [];
  knowledge: KnowledgeState = { schedule: {}, bio: {}, gifts: {} };
  ending: string | null = null;
  playSlots = 0;
  rngState = 1;
  rng = new Mulberry32(1);

  readonly config: GameConfigView;
  readonly heroineIds: readonly string[];
  private readonly now: () => number;

  constructor(config: GameConfigView, heroineIds: readonly string[], now: () => number) {
    this.config = config;
    this.heroineIds = heroineIds;
    this.now = now;
  }

  defaults(): GameStateData {
    const cfg = this.config;
    const initialAffection = cfg.initialAffection !== undefined ? cfg.initialAffection : 0;
    const affection: Record<string, number> = {};
    const relationship: Record<string, RelationshipStateData> = {};
    const rival: Record<string, RivalStateData> = {};
    for (const heroine of this.heroineIds) {
      affection[heroine] = initialAffection;
      relationship[heroine] = {
        trust: 50,
        security: 50,
        resentment: 0,
        commitment: 'none',
        status: 'unmet',
        scars: [],
        lastMeaningfulContactDay: null,
        neglectDays: 0,
        lastRepairedDay: null,
      };
      rival[heroine] = {
        phase: 'dormant',
        interest: 0,
        influence: 0,
        intel: [],
        strategy: 'none',
        lastActionDay: null,
        warningCount: 0,
        confrontationOutcome: null,
        daysInPhase: 0,
      };
    }
    return {
      version: 2,
      playerName: 'Alex',
      day: cfg.startDay || 1,
      slot: 0,
      money: cfg.startMoney !== undefined ? cfg.startMoney : 60,
      stats: { ...DEFAULT_STATS },
      affection,
      relationship,
      rival,
      promises: { byId: {}, history: [] },
      rumors: { active: [], knownByPlayer: [], history: [] },
      memories: { recorded: [], scars: { mira: {}, yuki: {}, rin: {} } },
      meaningfulContact: {},
      flags: {},
      inventory: {},
      journal: [],
      forecast: [],
      location: { map: cfg.startMap || 'home', x: 5, y: 6, dir: 'down' },
      seen: {},
      eventLog: {},
      talkCount: {},
      talkedToday: {},
      giftedToday: {},
      outingLast: {},
      friends: {},
      npcChat: {},
      collected: {},
      photos: [],
      knowledge: { schedule: {}, bio: {}, gifts: {} },
      ending: null,
      playSlots: 0,
      rngState: 1,
    };
  }

  /**
   * Start a fresh playthrough. `spawn` is the start-map `spawns.start` anchor;
   * the caller resolves it from the catalog so this module stays content-free.
   */
  newGame(name?: string, seed?: number, spawn?: readonly [number, number]): void {
    const defaults = this.defaults();
    Object.assign(this, defaults);
    this.playerName = (name || 'Alex').trim().slice(0, 14) || 'Alex';
    const actualSeed = seed === undefined ? this.now() & 0x7fffffff : seed;
    this.rng = new Mulberry32(actualSeed);
    this.rngState = this.rng.state;
    this.buildForecast();
    if (spawn) {
      this.location.x = spawn[0];
      this.location.y = spawn[1];
    }
  }

  buildForecast(): void {
    const cfg = this.config;
    const days = cfg.days || 30;
    const forced = cfg.forcedWeather || {};
    this.forecast = [];
    for (let day = 1; day <= days + 1; day++) {
      const forcedWeather = forced[String(day)];
      this.forecast[day] =
        forcedWeather !== undefined
          ? forcedWeather
          : this.rng.weighted(cfg.weatherWeights || { sunny: 0.5, cloudy: 0.3, rain: 0.2 });
    }
    this.rngState = this.rng.state;
  }

  deserialize(obj?: unknown): void {
    const defaults = this.defaults();
    const source: Record<string, unknown> =
      obj !== null && typeof obj === 'object' ? (obj as Record<string, unknown>) : {};
    const self = this as Record<string, unknown>;
    for (const key of Object.keys(defaults)) {
      self[key] = source[key] !== undefined ? deepClone(source[key]) : deepClone(defaults[key as keyof GameStateData]);
    }
    const src = source as Partial<GameStateData>;
    this.stats = Object.assign({ ...DEFAULT_STATS }, src.stats || {});
    this.affection = Object.assign(defaults.affection, src.affection || {});
    this.relationship = Object.assign(defaults.relationship, src.relationship || {});
    this.rival = Object.assign(defaults.rival, src.rival || {});
    this.promises = Object.assign(defaults.promises, src.promises || {});
    this.rumors = Object.assign(defaults.rumors, src.rumors || {});
    this.memories = Object.assign(defaults.memories, src.memories || {});
    this.meaningfulContact = Object.assign(defaults.meaningfulContact, src.meaningfulContact || {});
    this.knowledge = Object.assign({ schedule: {}, bio: {}, gifts: {} }, src.knowledge || {});
    this.location = Object.assign(defaults.location, src.location || {});
    this.rng = new Mulberry32(src.rngState || 1);
    if (!Array.isArray(this.forecast) || this.forecast.length < 2) this.buildForecast();
    this.slot = clamp(Number(this.slot) || 0, 0, 3);
    this.day = Math.max(1, Number(this.day) || 1);
  }

  serialize(): GameStateData {
    this.rngState = this.rng.state;
    return {
      version: this.version,
      playerName: this.playerName,
      day: this.day,
      slot: this.slot,
      money: this.money,
      stats: deepClone(this.stats),
      affection: deepClone(this.affection),
      relationship: deepClone(this.relationship),
      rival: deepClone(this.rival),
      promises: deepClone(this.promises),
      rumors: deepClone(this.rumors),
      memories: deepClone(this.memories),
      meaningfulContact: deepClone(this.meaningfulContact),
      flags: deepClone(this.flags),
      inventory: deepClone(this.inventory),
      journal: deepClone(this.journal),
      forecast: deepClone(this.forecast),
      location: deepClone(this.location),
      seen: deepClone(this.seen),
      eventLog: deepClone(this.eventLog),
      talkCount: deepClone(this.talkCount),
      talkedToday: deepClone(this.talkedToday),
      giftedToday: deepClone(this.giftedToday),
      outingLast: deepClone(this.outingLast),
      friends: deepClone(this.friends),
      npcChat: deepClone(this.npcChat),
      collected: deepClone(this.collected),
      photos: deepClone(this.photos),
      knowledge: deepClone(this.knowledge),
      ending: this.ending,
      playSlots: this.playSlots,
      rngState: this.rngState,
    };
  }

  slotName(): SlotName {
    return SLOT_NAMES[this.slot] ?? 'morning';
  }

  weekdayIndex(): number {
    const start = this.config.startWeekday || 0;
    return (start + this.day - 1) % 7;
  }

  weekday(): Weekday {
    return WEEKDAYS[this.weekdayIndex()] ?? 'mon';
  }

  weather(day?: number): string {
    return this.forecast[day || this.day] || 'sunny';
  }

  daysTotal(): number {
    return this.config.days || 30;
  }

  /** Move the clock one slot. Pure state change; the engine runs the rest. */
  stepSlot(onNewDay?: (day: number) => void): { newDay: boolean; over: boolean } {
    this.playSlots++;
    this.slot++;
    let newDay = false;
    if (this.slot > 3) {
      this.slot = 0;
      this.day++;
      newDay = true;
      this.talkedToday = {};
      this.giftedToday = {};
      onNewDay?.(this.day);
    }
    const over = this.day > this.daysTotal();
    return { newDay, over };
  }

  flag(name: string): FlagValue {
    const value = this.flags[name];
    return value === undefined ? false : value;
  }

  countItem(id: string): number {
    return this.inventory[id] || 0;
  }
}
