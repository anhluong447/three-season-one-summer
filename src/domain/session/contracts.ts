/**
 * Persistent session model and command contract for the V2 game.
 *
 * These types mirror the fields that `js/core/GameState.serialize()` writes for
 * V2 saves. Legacy string IDs (heroines, maps, items) are preserved at the
 * boundary; nothing here converts them.
 *
 * The module is DOM-free and Node-free. It must stay import-free so the domain
 * layer keeps its dependency rule.
 */

export const SLOT_NAMES = Object.freeze(['morning', 'afternoon', 'evening', 'night'] as const);
export type SlotName = (typeof SLOT_NAMES)[number];

export const SLOT_INDEXES = Object.freeze([0, 1, 2, 3] as const);
export type SlotIndex = (typeof SLOT_INDEXES)[number];

export const WEEKDAYS = Object.freeze(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const);
export type Weekday = (typeof WEEKDAYS)[number];

export const WEATHERS = Object.freeze(['sunny', 'cloudy', 'rain'] as const);
export type Weather = (typeof WEATHERS)[number];

export const STAT_NAMES = Object.freeze(['charm', 'intellect', 'fitness'] as const);
export type StatName = (typeof STAT_NAMES)[number];

export const GRID_DIRECTIONS = Object.freeze(['up', 'down', 'left', 'right'] as const);
export type GridDirection = (typeof GRID_DIRECTIONS)[number];

/** Manual slots 1-3 plus the autosave slot, matching `SaveManager.SLOTS`. */
export const SAVE_SLOTS = Object.freeze(['auto', 1, 2, 3] as const);
export type SaveSlot = (typeof SAVE_SLOTS)[number];

/**
 * Session phases from the command contract. `settling` is transient: a runtime
 * resolves settlement inside a dispatch and exposes a stable phase afterwards.
 * `title` means no playthrough has started.
 */
export const SESSION_PHASES = Object.freeze([
  'title',
  'exploration',
  'dialogue',
  'minigame',
  'settling',
  'ending',
] as const);
export type SessionPhase = (typeof SESSION_PHASES)[number];

export type RelationshipStatus =
  | 'unmet'
  | 'acquaintance'
  | 'close'
  | 'dating'
  | 'strained'
  | 'broken'
  | 'reconciling'
  | 'reconciled'
  | 'tentative'
  | 'closure'
  | 'lost';

export type Commitment = 'none' | 'exclusive';

export type RivalPhase =
  | 'dormant'
  | 'observing'
  | 'courting'
  | 'threatening'
  | 'fractured'
  | 'won'
  | 'withdrawn';

export type PromiseStatus =
  | 'offered'
  | 'accepted'
  | 'declined'
  | 'completed'
  | 'missed'
  | 'canceled'
  | 'expired';

export type GiftLevel = 'love' | 'like' | 'neutral' | 'dislike';

export type FlagValue = boolean | number | string;

export interface GridLocation {
  readonly map: string;
  readonly x: number;
  readonly y: number;
  readonly dir: GridDirection;
}

export interface MemoryScar {
  readonly id: string;
  readonly name: string;
  readonly severity: number;
  readonly originDay: number;
  readonly acknowledged: boolean;
  readonly repairStepIndex: number;
  readonly steps: readonly string[];
  readonly repaired: boolean;
  readonly residualImpact: number;
}

export interface RelationshipState {
  readonly trust: number;
  readonly security: number;
  readonly resentment: number;
  readonly commitment: Commitment;
  readonly status: RelationshipStatus;
  readonly scars: readonly MemoryScar[];
  readonly lastMeaningfulContactDay: number | null;
  readonly neglectDays: number;
  readonly lastRepairedDay: number | null;
}

export interface RivalState {
  readonly phase: RivalPhase;
  readonly interest: number;
  readonly influence: number;
  readonly intel: readonly string[];
  readonly strategy: string;
  readonly lastActionDay: number | null;
  readonly warningCount: number;
  readonly warningDay: number | null;
  readonly confrontationOutcome: string | null;
  readonly daysInPhase: number;
}

export interface PromiseRecord {
  readonly id: string;
  readonly owner: string;
  readonly title: string;
  readonly desc: string;
  readonly dueDay: number;
  readonly slots: readonly SlotName[];
  readonly place: string;
  readonly targetEvent: string;
  readonly importance: string;
  readonly offerFromDay: number;
  readonly offerUntilDay: number;
  readonly effectsOnComplete: readonly string[];
  readonly effectsOnMiss: readonly string[];
  readonly effectsOnCancel: readonly string[];
  readonly status: PromiseStatus;
  readonly createdDay: number;
  readonly acceptedDay: number | null;
  readonly resolvedDay: number | null;
  readonly hasConflict: boolean;
  readonly cancelReason: string | null;
}

export interface PromiseHistoryEntry {
  readonly id: string;
  readonly status: PromiseStatus;
  readonly day: number;
}

export interface PromiseLedger {
  readonly byId: Readonly<Record<string, PromiseRecord>>;
  readonly history: readonly PromiseHistoryEntry[];
}

export interface RumorRecord {
  readonly id: string;
  readonly templateId: string;
  readonly origin: string;
  readonly subjects: readonly string[];
  readonly claim: string;
  readonly truth: string;
  readonly sourceNpc: string;
  readonly strength: number;
  readonly createdDay: number;
  readonly expiresDay: number;
  readonly heardBy: readonly string[];
  readonly believedBy: readonly string[];
  readonly resolved: boolean;
  readonly debunked: boolean;
}

export interface RumorHistoryEntry {
  readonly day: number;
  readonly type: string;
  readonly id: string;
}

export interface RumorLedger {
  readonly active: readonly RumorRecord[];
  readonly knownByPlayer: readonly string[];
  readonly history: readonly RumorHistoryEntry[];
}

export interface MemoryRecord {
  readonly id: string;
  readonly name: string;
  readonly desc: string;
  readonly heroine: string | null;
  readonly day: number;
  readonly slot: SlotIndex;
  readonly witnessed: boolean;
  readonly participants: readonly string[];
}

export interface MemoryLedger {
  readonly recorded: readonly MemoryRecord[];
  readonly scars: Readonly<Record<string, Readonly<Record<string, MemoryScar>>>>;
}

export interface MeaningfulContactEntry {
  readonly day: number;
  readonly slot: SlotIndex;
  readonly kind: string;
  readonly actionId: string;
}

export interface MeaningfulContact {
  readonly count: number;
  readonly lastDay: number | null;
  readonly history: readonly MeaningfulContactEntry[];
  readonly processedActions: Readonly<Record<string, boolean>>;
}

export interface JournalEntry {
  readonly key: string | null;
  readonly day: number;
  readonly slot: SlotIndex;
  readonly type: string | null;
  readonly title: string;
  readonly text: string;
}

export interface EventLogEntry {
  readonly count: number;
  readonly lastDay: number;
  readonly lastSlot: SlotIndex;
}

export interface ScheduleSighting {
  readonly map: string;
  readonly anchor: string;
  readonly weather: Weather;
}

export interface KnowledgeState {
  readonly schedule: Readonly<Record<string, Readonly<Record<string, ScheduleSighting>>>>;
  /** Reserved legacy slot; V2 does not write biography facts yet. */
  readonly bio: Readonly<Record<string, string>>;
  readonly gifts: Readonly<Record<string, Readonly<Record<string, GiftLevel>>>>;
}

export interface CollectionStamp {
  readonly day: number;
  readonly slot: SlotIndex;
}

export interface PhotoRecord {
  readonly id: string;
  readonly day: number;
  readonly slot: SlotIndex;
  readonly map: string;
  readonly place: string;
  readonly who: string | null;
  readonly img: string | null;
}

/** Persistent playthrough state; the exact V2 save shape, without render data. */
export interface GameStateData {
  readonly version: number;
  readonly playerName: string;
  readonly day: number;
  readonly slot: SlotIndex;
  readonly money: number;
  readonly stats: Readonly<Record<StatName, number>>;
  readonly affection: Readonly<Record<string, number>>;
  readonly relationship: Readonly<Record<string, RelationshipState>>;
  readonly rival: Readonly<Record<string, RivalState>>;
  readonly promises: PromiseLedger;
  readonly rumors: RumorLedger;
  readonly memories: MemoryLedger;
  readonly meaningfulContact: Readonly<Record<string, MeaningfulContact>>;
  readonly flags: Readonly<Record<string, FlagValue>>;
  readonly inventory: Readonly<Record<string, number>>;
  readonly journal: readonly JournalEntry[];
  /** Weather per day; index 0 is unused, matching the legacy sparse array. */
  readonly forecast: readonly (Weather | null)[];
  readonly location: GridLocation;
  readonly seen: Readonly<Record<string, number>>;
  readonly eventLog: Readonly<Record<string, EventLogEntry>>;
  readonly talkCount: Readonly<Record<string, number>>;
  readonly talkedToday: Readonly<Record<string, number>>;
  readonly giftedToday: Readonly<Record<string, boolean>>;
  readonly outingLast: Readonly<Record<string, number>>;
  readonly friends: Readonly<Record<string, number>>;
  readonly npcChat: Readonly<Record<string, number>>;
  readonly collected: Readonly<Record<string, CollectionStamp>>;
  readonly photos: readonly PhotoRecord[];
  readonly knowledge: KnowledgeState;
  readonly ending: string | null;
  readonly playSlots: number;
  readonly rngState: number;
}

export interface GameSnapshot extends GameStateData {
  readonly sessionId: string;
  /** Monotonic counter of accepted commands for this session. */
  readonly revision: number;
  readonly phase: SessionPhase;
}

export type InteractionTarget =
  | { readonly kind: 'heroine'; readonly heroineId: string }
  | { readonly kind: 'villager'; readonly villagerId: string }
  | { readonly kind: 'hotspot'; readonly hotspotId: string };

/**
 * Actions a session accepts. `start`, `load` and `continueGame` boot a
 * playthrough; `save` persists one; `returnToTitle` leaves it without
 * settlement. The rest mirror legacy Flow/DM entry points.
 */
export type GameCommand =
  | { readonly type: 'start'; readonly playerName: string; readonly seed: number }
  | { readonly type: 'load'; readonly slot: SaveSlot }
  /** Load the newest existing save (`auto` | 1 | 2 | 3) by metadata. */
  | { readonly type: 'continueGame' }
  /**
   * Leave the playthrough for the title screen. Aborts dialogue/minigame
   * without settlement, freezes the world and keeps in-memory state and saves.
   */
  | { readonly type: 'returnToTitle' }
  | { readonly type: 'advanceDialogue' }
  | { readonly type: 'choose'; readonly optionIndex: number }
  | { readonly type: 'talk'; readonly heroineId: string }
  | { readonly type: 'gift'; readonly heroineId: string; readonly itemId: string }
  | { readonly type: 'outing'; readonly heroineId: string; readonly outingId: string }
  | { readonly type: 'event'; readonly heroineId: string; readonly eventId: string }
  | { readonly type: 'npcChat'; readonly villagerId: string }
  | { readonly type: 'npcGift'; readonly villagerId: string; readonly itemId: string }
  | {
      readonly type: 'npcFavor';
      readonly villagerId: string;
      readonly action: 'ask' | 'deliver';
    }
  | { readonly type: 'npcGossip'; readonly villagerId: string }
  | { readonly type: 'activity'; readonly activityId: string }
  | { readonly type: 'buy'; readonly shopId: string; readonly itemId: string }
  | { readonly type: 'rest' }
  | { readonly type: 'sleep' }
  | { readonly type: 'enter'; readonly mapId: string; readonly spawn: string }
  | {
      readonly type: 'move';
      /** Frame duration in seconds; the world clamps nothing beyond its own step. */
      readonly dt: number;
      readonly direction: GridDirection | null;
    }
  /**
   * One first-person frame: held movement keys plus the look delta the
   * presentation measured. The machine owns speed, collision and tile sync.
   */
  | {
      readonly type: 'moveFirstPerson';
      readonly dt: number;
      readonly forward: boolean;
      readonly backward: boolean;
      readonly strafeLeft: boolean;
      readonly strafeRight: boolean;
      readonly run: boolean;
      /** Yaw delta in radians; presentation owns pointer sensitivity. */
      readonly yawDelta: number;
    }
  /** Switch the movement/camera model without advancing the clock. */
  | { readonly type: 'setFirstPerson'; readonly active: boolean }
  | { readonly type: 'interact'; readonly target: InteractionTarget }
  /** Attend a due, accepted promise appointment. */
  | { readonly type: 'attendAppointment'; readonly promiseId: string }
  | {
      readonly type: 'minigameInput';
      /** Machine-specific press value (quiz index, piano lane, race timestamp ms). */
      readonly value?: number;
      /** Milliseconds since the race signal, where the machine uses it. */
      readonly at?: number;
    }
  | { readonly type: 'minigameTick'; readonly dt: number }
  | { readonly type: 'minigameSkip' }
  | { readonly type: 'collectible'; readonly collectibleId: string }
  | { readonly type: 'photo' }
  | { readonly type: 'removePhoto'; readonly photoId: string }
  | { readonly type: 'save'; readonly slot: SaveSlot }
  /**
   * Hide a native save slot with a tombstone. Legacy `threeSeasons.save.*`
   * bytes are never touched; a deleted slot never resurrects the legacy copy.
   */
  | { readonly type: 'deleteSave'; readonly slot: SaveSlot }
  /**
   * Load bounded portable save JSON into the live playthrough. Nothing is
   * written: the imported state is promoted only by an explicit save or the
   * documented day-rollover autosave.
   */
  | { readonly type: 'importSave'; readonly payload: string };

export type InteractionMenuKind = 'heroine' | 'villager' | 'hotspot';

/** Closed command vocabulary; also the guard for a malformed command object. */
export const COMMAND_TYPES = Object.freeze([
  'start',
  'load',
  'continueGame',
  'returnToTitle',
  'advanceDialogue',
  'choose',
  'talk',
  'gift',
  'outing',
  'event',
  'npcChat',
  'npcGift',
  'npcFavor',
  'npcGossip',
  'activity',
  'buy',
  'rest',
  'sleep',
  'enter',
  'move',
  'moveFirstPerson',
  'setFirstPerson',
  'interact',
  'attendAppointment',
  'minigameInput',
  'minigameTick',
  'minigameSkip',
  'collectible',
  'photo',
  'removePhoto',
  'save',
  'deleteSave',
  'importSave',
] as const);

export function isGameCommandType(value: unknown): value is GameCommand['type'] {
  return typeof value === 'string' && COMMAND_TYPES.some((type) => type === value);
}

/**
 * What selecting a menu option does. A real command is the only authority; a
 * picker means presentation must ask for a target (a save slot) before it can
 * dispatch, and `deferred` names a legacy option the native contract does not
 * own yet instead of pretending the selection worked.
 */
export type InteractionMenuAction =
  | { readonly kind: 'command'; readonly command: GameCommand }
  | { readonly kind: 'picker'; readonly picker: 'save' }
  | { readonly kind: 'deferred'; readonly reason: string };

export interface InteractionMenuOption {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly enabled: boolean;
  /** Localized reason a disabled option cannot be chosen; null when enabled. */
  readonly reason: string | null;
  readonly action: InteractionMenuAction;
}

/** Typed menu for the focused heroine, villager or authored hotspot. */
export interface InteractionMenu {
  readonly kind: InteractionMenuKind;
  readonly targetId: string;
  readonly title: string;
  readonly options: readonly InteractionMenuOption[];
}

const freezeList = <T extends string>(values: readonly T[]): readonly T[] =>
  Object.freeze(values.slice());

/**
 * Stable-phase acceptance shared by the session and any runtime: one authority,
 * so a caller holding the runtime directly cannot bypass session phase rules.
 * `start` is not listed because it is the only command that leaves `title`;
 * both the session and `EngineRuntime` handle it before this table.
 */
export const PHASE_COMMAND_ALLOWLIST: Readonly<
  Record<SessionPhase, readonly GameCommand['type'][]>
> = Object.freeze({
  title: freezeList<GameCommand['type']>([
    'load',
    'continueGame',
    'deleteSave',
    'importSave',
  ]),
  exploration: freezeList<GameCommand['type']>([
    'load',
    'save',
    'deleteSave',
    'importSave',
    'returnToTitle',
    'talk',
    'gift',
    'outing',
    'event',
    'npcChat',
    'npcGift',
    'npcFavor',
    'npcGossip',
    'activity',
    'buy',
    'rest',
    'sleep',
    'enter',
    'move',
    'moveFirstPerson',
    'setFirstPerson',
    'interact',
    'attendAppointment',
    'collectible',
    'photo',
    'removePhoto',
  ]),
  dialogue: freezeList(['advanceDialogue', 'choose', 'returnToTitle']),
  minigame: freezeList(['minigameInput', 'minigameTick', 'minigameSkip', 'returnToTitle']),
  settling: freezeList([]),
  ending: freezeList(['load', 'continueGame', 'returnToTitle', 'deleteSave']),
});

export function commandAllowedInPhase(
  phase: SessionPhase,
  type: GameCommand['type'],
): boolean {
  return PHASE_COMMAND_ALLOWLIST[phase].some((allowed) => allowed === type);
}

/** Facts a runtime publishes for a dispatch, in emission order. */
export type GameEvent =
  | { readonly type: 'sessionStarted'; readonly day: number; readonly slot: SlotIndex }
  | { readonly type: 'sessionLoaded'; readonly slot: SaveSlot }
  /** Left the playthrough for the title; no settlement ran. */
  | { readonly type: 'returnedToTitle' }
  | {
      readonly type: 'slotAdvanced';
      readonly day: number;
      readonly slot: SlotIndex;
      readonly weather: Weather;
      readonly newDay: boolean;
    }
  | { readonly type: 'eventStarted'; readonly eventId: string }
  | {
      readonly type: 'dialogueStarted';
      readonly dialogueId: string;
      readonly kind: string;
    }
  | { readonly type: 'dialogueEnded'; readonly dialogueId: string }
  | { readonly type: 'endingReached'; readonly endingId: string }
  | { readonly type: 'locationChanged'; readonly location: GridLocation }
  | {
      readonly type: 'affectionChanged';
      readonly heroineId: string;
      readonly value: number;
      readonly delta: number;
    }
  | { readonly type: 'moneyChanged'; readonly value: number; readonly delta: number }
  | {
      readonly type: 'statChanged';
      readonly stat: StatName;
      readonly value: number;
      readonly delta: number;
    }
  | {
      readonly type: 'itemChanged';
      readonly itemId: string;
      readonly count: number;
      readonly delta: number;
    }
  | {
      readonly type: 'journalEntryAdded';
      readonly key: string | null;
      readonly title: string;
    }
  | {
      readonly type: 'promiseChanged';
      readonly promiseId: string;
      readonly status: PromiseStatus;
    }
  | {
      readonly type: 'relationshipChanged';
      readonly heroineId: string;
      readonly field: 'trust' | 'security' | 'resentment';
      readonly value: number;
    }
  | {
      readonly type: 'rivalPhaseChanged';
      readonly heroineId: string;
      readonly phase: RivalPhase;
    }
  | { readonly type: 'memoryRecorded'; readonly memoryId: string }
  | { readonly type: 'collectibleCollected'; readonly collectibleId: string }
  | { readonly type: 'menuOpened'; readonly menu: InteractionMenu }
  | { readonly type: 'photoSaved'; readonly photoId: string }
  | { readonly type: 'photoRemoved'; readonly photoId: string };

/** Facts the session hands to presentation adapters; they do not mutate state. */
export type ApplicationEffect =
  | { readonly type: 'autosave'; readonly slot: 'auto' }
  | {
      readonly type: 'teleport';
      readonly mapId: string;
      readonly location: GridLocation;
    };

/** Closed rejection vocabulary shared by the session and the runtime bridge. */
export const COMMAND_REJECTION_CODES = Object.freeze([
  'not-started',
  'already-started',
  'wrong-phase',
  'ended',
  'disposed',
  'reentrant-dispatch',
  'invalid-payload',
  'invalid-option',
  'unknown-heroine',
  'unknown-villager',
  'unknown-item',
  'unknown-activity',
  'unknown-outing',
  'unknown-shop',
  'unknown-map',
  'unreachable-map',
  'unknown-hotspot',
  'unknown-dialogue',
  'unknown-event',
  'unknown-promise',
  'not-due',
  'unknown-collectible',
  'unknown-photo',
  'already-collected',
  'not-enough-money',
  'no-such-item',
  'already-gifted',
  'not-present',
  'runtime-error',
  'invalid-state',
  'save-failed',
  'load-failed',
] as const);
export type CommandRejectionCode = (typeof COMMAND_REJECTION_CODES)[number];

export interface CommandError {
  readonly message: string;
}

export interface CommandResult {
  readonly status: 'accepted' | 'rejected';
  readonly reason: CommandRejectionCode | null;
  /** Session revision after the command; unchanged when rejected. */
  readonly version: number;
  readonly events: readonly GameEvent[];
  readonly effects: readonly ApplicationEffect[];
  /** Detail for `runtime-error`; null when there is nothing to add. */
  readonly error: CommandError | null;
}

export function isSlotIndex(value: number): value is SlotIndex {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

export function isSessionPhase(value: string): value is SessionPhase {
  return SESSION_PHASES.some((phase) => phase === value);
}

export function isCommandRejectionCode(value: string): value is CommandRejectionCode {
  return COMMAND_REJECTION_CODES.some((code) => code === value);
}

export function slotNameOf(slot: SlotIndex): SlotName {
  return SLOT_NAMES[slot];
}

/** Legacy `GameState.weekdayIndex`: `(startWeekday + day - 1) % 7`. */
export function weekdayOf(day: number, startWeekdayIndex = 0): Weekday {
  const index = (((startWeekdayIndex + Math.max(1, Math.trunc(day)) - 1) % 7) + 7) % 7;
  return WEEKDAYS[index] ?? WEEKDAYS[0];
}
