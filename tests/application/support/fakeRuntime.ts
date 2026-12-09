/**
 * Stateful runtime double for application tests.
 *
 * It implements the same port the legacy bridge implements, with V2-shaped
 * default state and real command semantics for the paths the session contract
 * covers. It is intentionally small: it is not a gameplay oracle, and the
 * legacy parity suite remains the authority for rules.
 */

import type {
  ApplicationEffect,
  CommandRejectionCode,
  GameCommand,
  GameEvent,
  GameStateData,
  GridLocation,
  RelationshipState,
  RivalState,
  SaveSlot,
  SessionPhase,
  SlotIndex,
  StatName,
  Weather,
} from '../../../src/domain/session/contracts';
import type {
  LegacyRuntime,
  RuntimeCommandOutcome,
  RuntimeEventListener,
  RuntimeSnapshot,
  Unsubscribe,
} from '../../../src/application/ports/runtime';

type MutableGameState = { -readonly [K in keyof GameStateData]: GameStateData[K] };

const HEROINES = ['mira', 'yuki', 'rin'] as const;
const MAP_SPAWNS: Readonly<Record<string, Readonly<Record<string, readonly [number, number]>>>> = {
  home: { start: [5, 6], default: [5, 6] },
  beach: { default: [2, 3] },
  library: { default: [4, 2] },
};
const ITEM_PRICES: Readonly<Record<string, number>> = { tea: 3, flower: 5, book: 8 };
const SHOPS: Readonly<Record<string, readonly string[]>> = {
  general: ['tea', 'flower'],
  bookshop: ['book'],
};
const OUTINGS: Readonly<Record<string, readonly string[]>> = {
  mira: ['beach_run'],
  yuki: ['library_tea'],
  rin: ['arcade_round'],
};
const OUTING_COST = 5;
const VILLAGERS = ['lan', 'kenji'];
const HOTSPOTS = ['fountain'];
const COLLECTIBLES = ['shell', 'sea_glass'];

interface ActivitySpec {
  readonly stat: StatName | null;
  readonly delta: number;
  readonly price: number;
  readonly minigame: boolean;
}

const ACTIVITIES: Readonly<Record<string, ActivitySpec>> = {
  run_laps: { stat: 'fitness', delta: 1, price: 0, minigame: false },
  read_books: { stat: 'intellect', delta: 1, price: 0, minigame: false },
  style_up: { stat: 'charm', delta: 1, price: 5, minigame: false },
  fishing: { stat: null, delta: 0, price: 0, minigame: true },
};

function nextSlot(slot: SlotIndex): SlotIndex {
  switch (slot) {
    case 0:
      return 1;
    case 1:
      return 2;
    case 2:
      return 3;
    case 3:
      return 0;
  }
}

function weatherFromIndex(index: number): Weather {
  switch (((index % 3) + 3) % 3) {
    case 0:
      return 'sunny';
    case 1:
      return 'cloudy';
    default:
      return 'rain';
  }
}

function accepted(
  events: readonly GameEvent[] = [],
  effects: readonly ApplicationEffect[] = [],
): RuntimeCommandOutcome {
  return { accepted: true, reason: null, events, effects };
}

function refused(reason: CommandRejectionCode): RuntimeCommandOutcome {
  return { accepted: false, reason, events: [], effects: [] };
}

export class FakeRuntime implements LegacyRuntime {
  readonly commands: GameCommand['type'][] = [];
  readonly savedSlots: SaveSlot[] = [];
  disposeCalls = 0;
  unsubscribeCalls = 0;

  private state: MutableGameState | null = null;
  private phase: SessionPhase = 'title';
  private listeners = new Set<RuntimeEventListener>();
  private dispatchFailure: string | null = null;
  private nullReasonOnce = false;
  private breakSnapshotOnce = false;
  private pendingSlotCost = 0;
  private dialogueId: string | null = null;
  private saves = new Map<SaveSlot, { state: GameStateData; phase: SessionPhase }>();
  private presentHeroines = new Set<string>(HEROINES);
  private photoCount = 0;

  snapshot(): RuntimeSnapshot | null {
    if (this.breakSnapshotOnce) {
      this.breakSnapshotOnce = false;
      return null;
    }
    return this.state === null ? null : { phase: this.phase, state: this.state };
  }

  dispatch(command: GameCommand): RuntimeCommandOutcome {
    this.commands.push(command.type);
    if (this.dispatchFailure !== null) {
      const message = this.dispatchFailure;
      this.dispatchFailure = null;
      throw new Error(message);
    }
    if (this.nullReasonOnce) {
      this.nullReasonOnce = false;
      return { accepted: false, reason: null, events: [], effects: [] };
    }
    return this.apply(command);
  }

  subscribe(listener: RuntimeEventListener): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.unsubscribeCalls += 1;
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.disposeCalls += 1;
    this.listeners.clear();
  }

  /** Out-of-band fact, as legacy subsystems occasionally publish. */
  emit(event: GameEvent): void {
    for (const listener of Array.from(this.listeners)) listener(event);
  }

  failNextDispatch(message: string): void {
    this.dispatchFailure = message;
  }

  rejectNextWithNullReason(): void {
    this.nullReasonOnce = true;
  }

  breakNextSnapshot(): void {
    this.breakSnapshotOnce = true;
  }

  /** Mutates the live backing state after a snapshot was handed out. */
  renamePlayer(name: string): void {
    if (this.state !== null) this.state.playerName = name;
  }

  seedItem(itemId: string, count: number): void {
    if (this.state === null) return;
    this.state.inventory = { ...this.state.inventory, [itemId]: count };
  }

  setPresentHeroines(ids: readonly string[]): void {
    this.presentHeroines = new Set(ids);
  }

  adopt(state: GameStateData, phase: SessionPhase): void {
    this.state = { ...state };
    this.phase = phase;
  }

  storeSave(slot: SaveSlot, state: GameStateData, phase: SessionPhase): void {
    this.saves.set(slot, { state: { ...state }, phase });
  }

  private weatherFor(day: number): Weather {
    const forecast = this.state === null ? null : this.state.forecast[day];
    return forecast ?? 'sunny';
  }

  private createState(playerName: string, seed: number): MutableGameState {
    const affection: Record<string, number> = {};
    const relationship: Record<string, RelationshipState> = {};
    const rival: Record<string, RivalState> = {};
    for (const heroine of HEROINES) {
      affection[heroine] = 0;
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
        warningDay: null,
        confrontationOutcome: null,
        daysInPhase: 0,
      };
    }
    const forecast: (Weather | null)[] = [null];
    for (let day = 1; day <= 31; day += 1) forecast[day] = weatherFromIndex(seed + day);

    return {
      version: 2,
      playerName: playerName.trim().slice(0, 14) || 'Alex',
      day: 1,
      slot: 0,
      money: 40,
      stats: { charm: 0, intellect: 0, fitness: 0 },
      affection,
      relationship,
      rival,
      promises: { byId: {}, history: [] },
      rumors: { active: [], knownByPlayer: [], history: [] },
      memories: { recorded: [], scars: {} },
      meaningfulContact: {},
      flags: {},
      inventory: {},
      journal: [],
      forecast,
      location: { map: 'home', x: 5, y: 6, dir: 'down' },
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
      rngState: seed >>> 0,
    };
  }

  private settleSlots(
    count: number,
    events: GameEvent[],
    effects: ApplicationEffect[],
  ): void {
    for (let i = 0; i < count; i += 1) {
      const state = this.state;
      if (state === null) return;
      const newDay = state.slot === 3;
      const slot: SlotIndex = newDay ? 0 : nextSlot(state.slot);
      const day = newDay ? state.day + 1 : state.day;
      state.day = day;
      state.slot = slot;
      state.playSlots += 1;
      if (newDay) {
        state.talkedToday = {};
        state.giftedToday = {};
      }
      if (day > 30) {
        state.ending = 'ending_default';
        this.phase = 'ending';
        events.push({ type: 'endingReached', endingId: 'ending_default' });
        return;
      }
      events.push({ type: 'slotAdvanced', day, slot, weather: this.weatherFor(day), newDay });
      if (newDay) {
        effects.push({ type: 'autosave', slot: 'auto' });
        this.savedSlots.push('auto');
        this.storeSave('auto', state, this.phase);
      }
    }
  }

  private closeDialogue(events: GameEvent[], effects: ApplicationEffect[]): RuntimeCommandOutcome {
    const dialogueId = this.dialogueId ?? '';
    this.dialogueId = null;
    this.phase = 'exploration';
    events.push({ type: 'dialogueEnded', dialogueId });
    const cost = this.pendingSlotCost;
    this.pendingSlotCost = 0;
    this.settleSlots(cost, events, effects);
    return accepted(events, effects);
  }

  private apply(command: GameCommand): RuntimeCommandOutcome {
    if (command.type === 'start') {
      this.state = this.createState(command.playerName, command.seed);
      this.phase = 'exploration';
      this.pendingSlotCost = 0;
      this.dialogueId = null;
      return accepted([{ type: 'sessionStarted', day: 1, slot: 0 }]);
    }

    if (command.type === 'load') {
      const save = this.saves.get(command.slot);
      if (save === undefined) return refused('load-failed');
      this.state = { ...save.state };
      this.phase = save.phase;
      this.pendingSlotCost = 0;
      this.dialogueId = null;
      return accepted([{ type: 'sessionLoaded', slot: command.slot }]);
    }

    const state = this.state;
    if (state === null) return refused('not-started');

    switch (command.type) {
      case 'talk': {
        if (this.phase !== 'exploration') return refused('wrong-phase');
        if (!HEROINES.some((heroine) => heroine === command.heroineId)) {
          return refused('unknown-heroine');
        }
        const heroine = command.heroineId;
        const before = state.affection[heroine] ?? 0;
        const value = Math.min(100, before + 1);
        state.affection = { ...state.affection, [heroine]: value };
        state.talkCount = { ...state.talkCount, [heroine]: (state.talkCount[heroine] ?? 0) + 1 };
        state.talkedToday = {
          ...state.talkedToday,
          [heroine]: (state.talkedToday[heroine] ?? 0) + 1,
        };
        const relationship = state.relationship[heroine];
        if (relationship !== undefined && relationship.status === 'unmet') {
          state.relationship = {
            ...state.relationship,
            [heroine]: { ...relationship, status: 'acquaintance' },
          };
        }
        this.phase = 'dialogue';
        this.pendingSlotCost = 1;
        this.dialogueId = `talk_${heroine}`;
        return accepted([
          { type: 'affectionChanged', heroineId: heroine, value, delta: value - before },
          { type: 'dialogueStarted', dialogueId: this.dialogueId, kind: 'talk' },
        ]);
      }

      case 'gift': {
        if (this.phase !== 'exploration') return refused('wrong-phase');
        if (!HEROINES.some((heroine) => heroine === command.heroineId)) {
          return refused('unknown-heroine');
        }
        if (!Object.hasOwn(ITEM_PRICES, command.itemId)) return refused('unknown-item');
        const heroine = command.heroineId;
        const count = state.inventory[command.itemId] ?? 0;
        if (count <= 0) return refused('no-such-item');
        if (state.giftedToday[heroine] === true) return refused('already-gifted');
        const remaining = count - 1;
        const inventory = { ...state.inventory };
        if (remaining > 0) inventory[command.itemId] = remaining;
        else delete inventory[command.itemId];
        state.inventory = inventory;
        state.giftedToday = { ...state.giftedToday, [heroine]: true };
        const before = state.affection[heroine] ?? 0;
        const value = Math.min(100, before + 4);
        state.affection = { ...state.affection, [heroine]: value };
        state.knowledge = {
          ...state.knowledge,
          gifts: {
            ...state.knowledge.gifts,
            [heroine]: {
              ...(state.knowledge.gifts[heroine] ?? {}),
              [command.itemId]: 'like',
            },
          },
        };
        this.phase = 'dialogue';
        this.pendingSlotCost = 0;
        this.dialogueId = `gift_${heroine}`;
        return accepted([
          {
            type: 'itemChanged',
            itemId: command.itemId,
            count: remaining,
            delta: -1,
          },
          { type: 'affectionChanged', heroineId: heroine, value, delta: 4 },
          { type: 'dialogueStarted', dialogueId: this.dialogueId, kind: 'gift' },
        ]);
      }

      case 'outing': {
        if (this.phase !== 'exploration') return refused('wrong-phase');
        if (!HEROINES.some((heroine) => heroine === command.heroineId)) {
          return refused('unknown-heroine');
        }
        const outings = OUTINGS[command.heroineId] ?? [];
        if (!outings.some((outing) => outing === command.outingId)) {
          return refused('unknown-outing');
        }
        if (state.money < OUTING_COST) return refused('not-enough-money');
        state.money -= OUTING_COST;
        state.outingLast = { ...state.outingLast, [command.outingId]: state.day };
        this.phase = 'dialogue';
        this.pendingSlotCost = 1;
        this.dialogueId = `outing_${command.outingId}`;
        return accepted([
          { type: 'moneyChanged', value: state.money, delta: -OUTING_COST },
          { type: 'dialogueStarted', dialogueId: this.dialogueId, kind: 'outing' },
        ]);
      }

      case 'activity': {
        if (this.phase !== 'exploration') return refused('wrong-phase');
        const spec = ACTIVITIES[command.activityId];
        if (spec === undefined) return refused('unknown-activity');
        if (state.money < spec.price) return refused('not-enough-money');
        const events: GameEvent[] = [];
        if (spec.price > 0) {
          state.money -= spec.price;
          events.push({ type: 'moneyChanged', value: state.money, delta: -spec.price });
        }
        if (spec.stat !== null && spec.delta !== 0) {
          const stat = spec.stat;
          const before = state.stats[stat];
          const value = Math.max(0, Math.min(10, before + spec.delta));
          state.stats = { ...state.stats, [stat]: value };
          events.push({ type: 'statChanged', stat, value, delta: value - before });
        }
        this.pendingSlotCost = 1;
        if (spec.minigame) {
          this.phase = 'minigame';
          this.dialogueId = null;
          return accepted(events);
        }
        this.phase = 'dialogue';
        this.dialogueId = `activity_${command.activityId}`;
        events.push({ type: 'dialogueStarted', dialogueId: this.dialogueId, kind: 'activity' });
        return accepted(events);
      }

      case 'buy': {
        if (this.phase !== 'exploration') return refused('wrong-phase');
        const stock = SHOPS[command.shopId];
        if (stock === undefined) return refused('unknown-shop');
        if (!stock.some((item) => item === command.itemId)) return refused('unknown-item');
        const price = ITEM_PRICES[command.itemId];
        if (price === undefined) return refused('unknown-item');
        if (state.money < price) return refused('not-enough-money');
        state.money -= price;
        const count = (state.inventory[command.itemId] ?? 0) + 1;
        state.inventory = { ...state.inventory, [command.itemId]: count };
        return accepted([
          { type: 'moneyChanged', value: state.money, delta: -price },
          { type: 'itemChanged', itemId: command.itemId, count, delta: 1 },
        ]);
      }

      case 'rest': {
        if (this.phase !== 'exploration') return refused('wrong-phase');
        this.phase = 'dialogue';
        this.pendingSlotCost = 1;
        this.dialogueId = '_inline_rest';
        return accepted([{ type: 'dialogueStarted', dialogueId: this.dialogueId, kind: 'rest' }]);
      }

      case 'sleep': {
        if (this.phase !== 'exploration') return refused('wrong-phase');
        if (state.slot < 2) return refused('wrong-phase');
        this.phase = 'dialogue';
        this.pendingSlotCost = 4 - state.slot;
        this.dialogueId = '_inline_sleep';
        return accepted([{ type: 'dialogueStarted', dialogueId: this.dialogueId, kind: 'rest' }]);
      }

      case 'enter': {
        if (this.phase !== 'exploration') return refused('wrong-phase');
        const spawns = MAP_SPAWNS[command.mapId];
        if (spawns === undefined) return refused('unknown-map');
        const spawn = spawns[command.spawn] ?? spawns.default;
        if (spawn === undefined) return refused('unknown-map');
        const location: GridLocation = {
          map: command.mapId,
          x: spawn[0],
          y: spawn[1],
          dir: 'down',
        };
        state.location = location;
        return accepted([{ type: 'locationChanged', location }]);
      }

      case 'interact': {
        if (this.phase !== 'exploration') return refused('wrong-phase');
        const target = command.target;
        if (target.kind === 'heroine') {
          if (!HEROINES.some((heroine) => heroine === target.heroineId)) {
            return refused('unknown-heroine');
          }
          if (!this.presentHeroines.has(target.heroineId)) return refused('not-present');
          return accepted();
        }
        if (target.kind === 'villager') {
          return VILLAGERS.some((villager) => villager === target.villagerId)
            ? accepted()
            : refused('unknown-villager');
        }
        return HOTSPOTS.some((hotspot) => hotspot === target.hotspotId)
          ? accepted()
          : refused('unknown-hotspot');
      }

      case 'minigameResult': {
        if (this.phase !== 'minigame') return refused('wrong-phase');
        if (command.tier !== 0 && command.tier !== 1 && command.tier !== 2) {
          return refused('invalid-option');
        }
        this.phase = 'dialogue';
        this.dialogueId = `minigame_result_${command.tier}`;
        return accepted([
          { type: 'dialogueStarted', dialogueId: this.dialogueId, kind: 'activity' },
        ]);
      }

      case 'collectible': {
        if (this.phase !== 'exploration') return refused('wrong-phase');
        if (!COLLECTIBLES.some((item) => item === command.collectibleId)) {
          return refused('unknown-collectible');
        }
        if (state.collected[command.collectibleId] !== undefined) {
          return refused('already-collected');
        }
        state.collected = {
          ...state.collected,
          [command.collectibleId]: { day: state.day, slot: state.slot },
        };
        return accepted([
          { type: 'collectibleCollected', collectibleId: command.collectibleId },
        ]);
      }

      case 'photo': {
        if (this.phase !== 'exploration') return refused('wrong-phase');
        this.photoCount += 1;
        const id = `photo_${this.photoCount}`;
        state.photos = [
          ...state.photos,
          {
            id,
            day: state.day,
            slot: state.slot,
            map: state.location.map,
            place: state.location.map,
            who: null,
            img: null,
          },
        ];
        return accepted([{ type: 'photoSaved', photoId: id }]);
      }

      case 'save': {
        if (this.phase !== 'exploration') return refused('wrong-phase');
        this.savedSlots.push(command.slot);
        this.storeSave(command.slot, state, this.phase);
        return accepted();
      }

      case 'advanceDialogue':
      case 'choose': {
        if (this.phase !== 'dialogue') return refused('wrong-phase');
        if (command.type === 'choose') {
          if (
            !Number.isInteger(command.optionIndex) ||
            command.optionIndex < 0
          ) {
            return refused('invalid-option');
          }
          return accepted();
        }
        return this.closeDialogue([], []);
      }

      default:
        return refused('invalid-payload');
    }
  }
}
