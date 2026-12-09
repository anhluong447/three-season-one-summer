/** Typed content schema for the authored JSON under `data/`. */

import type { Localization } from './localization';

/** Records carry enrichment keys (`_k`, `_file`) after the catalog is built. */
export interface Localizable {
  _k?: string;
  _file?: string;
  [key: string]: unknown;
}

export type StringList = readonly string[];

export interface GameConfig {
  title?: string;
  days?: number;
  startDay?: number;
  startWeekday?: number;
  startMoney?: number;
  startMap?: string;
  statCap?: number;
  stageThresholds?: readonly [number, number, number] | readonly number[];
  giftDeltas?: Readonly<Record<string, number>>;
  weatherWeights?: Readonly<Record<string, number>>;
  forcedWeather?: Readonly<Record<string, string>>;
  initialAffection?: number;
  attachmentThreshold?: number;
  rivalryMinEscalationDays?: number;
  rivalryWarningIntervalDays?: number;
  rivalryCounterplayWindowDays?: number;
  [key: string]: unknown;
}

export interface TileRecord extends Localizable {
  solid?: boolean;
}

export interface BioEntry extends Localizable {
  text?: string;
  cond?: unknown;
}

export interface OutingRecord extends Localizable {
  id: string;
  label?: string;
  desc?: string;
  slots?: StringList;
  cond?: unknown;
  cost?: number;
  cooldown?: number;
  dialogue: string;
}

export interface CharacterRecord extends Localizable {
  id: string;
  order?: number;
  name?: string;
  title?: string;
  bio?: readonly BioEntry[];
  stageNames?: StringList;
  nicknames?: StringList;
  tags?: StringList;
  likes?: StringList;
  dislikes?: StringList;
  likeTags?: StringList;
  dislikeTags?: StringList;
  giftReactions?: Readonly<Record<string, StringList>>;
  itemLines?: Readonly<Record<string, string>>;
  idleLines?: Readonly<Record<string, StringList>>;
  tagWeights?: Readonly<Record<string, number>>;
  talkPools?: Readonly<Record<string, StringList>>;
  outings?: readonly OutingRecord[];
}

export interface DialogueChoice extends Localizable {
  text?: string;
  cond?: unknown;
  lockedHint?: string;
  effects?: StringList;
  next?: string;
}

export interface DialogueBranch extends Localizable {
  cond?: unknown;
  next?: string;
}

export interface DialogueNode extends Localizable {
  speaker?: string;
  expr?: string;
  text?: string;
  next?: string | Readonly<Record<string, string>>;
  bg?: string;
  effects?: StringList;
  choices?: readonly DialogueChoice[];
  branch?: readonly DialogueBranch[];
  else?: string;
  call?: string;
  minigame?: string;
  params?: Readonly<Record<string, unknown>>;
  end?: boolean;
  raw?: boolean;
}

export interface DialogueGraph extends Localizable {
  id: string;
  start?: string;
  heroine?: string;
  bg?: string;
  cond?: unknown;
  nodes: Readonly<Record<string, DialogueNode>>;
}

export type EventPlace = string | { map: string; spawn: string };

export interface EventJournal {
  title?: string;
  text?: string;
}

export interface EventRecord extends Localizable {
  id: string;
  trigger: string;
  heroine?: string;
  dialogue: string;
  cond?: unknown;
  once?: boolean;
  repeatable?: boolean;
  cooldown?: number;
  priority?: number;
  slotCost?: number;
  menuLabel?: string;
  journal?: EventJournal | string;
  goto?: unknown;
  place?: EventPlace;
  random?: boolean;
  chance?: number;
  finale?: boolean;
}

export interface EndingRecord extends Localizable {
  id: string;
  title?: string;
  cond?: unknown;
  priority?: number;
  bg?: string;
  epilogue?: StringList;
}

export interface ScheduleRule {
  when?: unknown;
  place?: string | null;
}

export interface ScheduleRecord extends Localizable {
  heroine: string;
  default?: Readonly<Record<string, string | null>>;
  rules?: readonly ScheduleRule[];
}

export interface MapSpawn {
  readonly [key: string]: readonly [number, number];
}

export interface MapHotspotEntry {
  readonly kind: string;
  readonly id?: string | null;
}

export interface MapHotspot extends Localizable {
  id: string;
  label?: string;
  text?: string;
  cond?: unknown;
  slots?: StringList;
  alwaysShow?: boolean;
  kind?: string;
  entry?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  rect?: readonly number[];
  /** Authored menu actions; an empty list is signage. */
  entries?: readonly MapHotspotEntry[];
  effects?: StringList;
  icon?: string;
  model?: string;
}

export interface AmbientLine {
  text?: string;
  cond?: unknown;
  effects?: StringList;
}

export interface MapAmbient extends Localizable {
  id: string;
  name?: string;
  x?: number;
  y?: number;
  lines?: readonly (AmbientLine | string)[];
  barks?: StringList;
}

export interface MapTransition extends Localizable {
  rect?: readonly number[];
  to?: string;
  spawn?: string;
  blocked?: string;
  cond?: unknown;
  slots?: StringList;
}

export interface SolidDecor {
  id?: string;
  x: number;
  y: number;
  w?: number;
  h?: number;
  solid?: boolean;
}

export interface MapRecord extends Localizable {
  id: string;
  name?: string;
  rows: readonly string[];
  spawns?: MapSpawn;
  anchors?: Readonly<Record<string, readonly [number, number]>>;
  hotspots?: readonly MapHotspot[];
  ambient?: readonly MapAmbient[];
  transitions?: readonly MapTransition[];
  w?: number;
  h?: number;
  solid?: boolean[][];
}

export interface ItemRecord extends Localizable {
  id: string;
  name?: string;
  desc?: string;
  price?: number;
  tags?: StringList;
}

export interface ShopRecord extends Localizable {
  name?: string;
  greeting?: string;
  stock?: StringList;
}

export interface ActivityRecord extends Localizable {
  label?: string;
  desc?: string;
  slots?: StringList;
  cond?: unknown;
  price?: number;
  earn?: number;
  stat?: Readonly<Record<string, number>>;
  flag?: string;
  consume?: Readonly<Record<string, number>>;
  slots_cost?: number;
  minigame?: { game: string; params?: Readonly<Record<string, unknown>> };
  results?: Readonly<Record<string, { text?: string; effects?: StringList }>>;
  flavor?: StringList;
}

export interface JournalRecord extends Localizable {
  title?: string;
  text?: string;
}

export interface VillagerFavor {
  item: string;
  ask?: string;
  hint?: string;
  done?: string;
  effects?: StringList;
}

export interface VillagerLine {
  level?: number;
  text?: string;
  cond?: unknown;
  effects?: StringList;
}

export interface VillagerRecord extends Localizable {
  chat?: readonly VillagerLine[];
  favor?: VillagerFavor;
  gossip?: readonly VillagerLine[];
  bond?: { text?: string; effects?: StringList };
  likes?: StringList;
}

export interface VillagersContent {
  levels: readonly number[];
  levelNames: readonly string[];
  members: Readonly<Record<string, VillagerRecord>>;
}

export interface NpcScheduleSlot {
  map?: string;
  x?: number;
  y?: number;
  dir?: string;
  activity?: string;
  dialogue?: string;
}

export interface NpcScheduleRecord {
  default?: Readonly<Record<string, NpcScheduleSlot>>;
  rain?: Readonly<Record<string, NpcScheduleSlot>>;
}

export interface ScarDefinition {
  name?: string;
  severity?: number;
  repairSteps?: StringList;
}

export interface MemoryDefinition {
  id?: string;
  heroine?: string;
  name?: string;
  desc?: string;
}

export interface MemoriesContent {
  memories: Readonly<Record<string, MemoryDefinition>>;
  scars: Readonly<Record<string, ScarDefinition>>;
}

export interface PromiseTemplate extends Localizable {
  id: string;
  owner: string;
  title?: string;
  desc?: string;
  dueDay?: number;
  slots?: StringList;
  place?: string;
  targetEvent?: string;
  importance?: string;
  offerFromDay?: number;
  offerUntilDay?: number;
  effectsOnComplete?: StringList;
  effectsOnMiss?: StringList;
  effectsOnCancel?: StringList;
}

export interface RumorTemplate extends Localizable {
  id: string;
  origin?: string;
  subjects?: StringList;
  claim?: string;
  truth?: string;
  sourceNpc?: string;
  initialStrength?: number;
  lifetime?: number;
  text?: string;
  debunkableWith?: string;
  effectsOnBelief?: Readonly<Record<string, Readonly<Record<string, number>>>>;
  kaitoIntelUnlock?: { heroine: string; fact: string };
}

export interface RivalAction {
  allowedPhases?: StringList;
  requiresIntel?: Readonly<Record<string, string>>;
  cooldownDays?: number;
  minNeglectDays?: number;
  minPlayerResentment?: number;
  minPlayerTrust?: number;
  maxPlayerNeglect?: number;
  baseUtility?: number;
  cost?: number;
  interestGain?: number;
  influenceGain?: number;
  securityDamage?: number;
  trustDamage?: number;
  journalEntry?: Readonly<Record<string, string>>;
}

export interface NetworkEdge {
  from: string;
  to: string;
  weight?: number;
  location?: string;
}

export interface VillagerNetwork {
  edges: readonly NetworkEdge[];
}

export interface RelationshipProfile {
  descriptions?: Readonly<Record<string, string>>;
}

export interface CollectibleItem {
  id: string;
  set?: string;
  name?: string;
  desc?: string;
  icon?: string;
  map?: string;
  x?: number;
  y?: number;
  cond?: unknown;
}

export interface CollectibleReward {
  need?: number;
  effects?: StringList;
  text?: string;
}

export interface CollectibleSet {
  name?: string;
  icon?: string;
  hint?: string;
  rewards?: readonly CollectibleReward[];
}

export interface CollectiblesContent {
  items?: readonly CollectibleItem[];
  sets?: Readonly<Record<string, CollectibleSet>>;
}

/** `data/minigames/race.json` — reaction duel against Mira. */
export interface RaceConfig {
  rounds?: number;
  miraBase?: number;
  miraSpread?: number;
  falseStartPenalty?: number;
  fitnessBonusPerPoint?: number;
  greatMargin?: number;
  okMargin?: number;
  goDelayRange?: readonly [number, number];
}

export interface QuizQuestion {
  q: string;
  a: readonly string[];
  correct: number;
}

/** `data/minigames/quiz.json` — timed book trivia. */
export interface QuizConfig {
  timePerQuestion?: number;
  questions?: readonly QuizQuestion[];
}

export interface PianoNote extends ReadonlyArray<number> {
  0: number;
  1: number;
}

export interface PianoSong {
  title?: string;
  bpm?: number;
  lead?: number;
  notes?: readonly PianoNote[];
}

/** `data/minigames/piano.json` — four-lane rhythm game. */
export interface PianoConfig {
  hitWindow?: number;
  tierRules?: { great?: number; ok?: number };
  songs?: Readonly<Record<string, PianoSong>>;
}

export interface FishingFish {
  id: string;
  w?: number;
  speed?: number;
  zone?: number;
  value?: number;
}

/** `data/minigames/fishing.json` — cast, bite and reel. */
export interface FishingConfig {
  casts?: number;
  waitRange?: readonly [number, number];
  biteWindow?: number;
  zoneBonusPerCharm?: number;
  great?: number;
  ok?: number;
  fish?: readonly FishingFish[];
}

export interface CookingStep {
  label?: string;
  icon?: string;
  speed?: number;
  zone?: number;
}

export interface CookingRecipe {
  title?: string;
  icon?: string;
  steps?: readonly CookingStep[];
}

/** `data/minigames/cooking.json` — timed sweet-spot steps. */
export interface CookingConfig {
  great?: number;
  ok?: number;
  recipes?: Readonly<Record<string, CookingRecipe>>;
}

/**
 * Immutable runtime index over authored content. Raw records are preserved for
 * fields the engine does not interpret; only derived keys are added.
 */
export interface ContentCatalog {
  readonly config: GameConfig;
  readonly tiles: Readonly<Record<string, TileRecord>>;
  readonly art: Readonly<Record<string, unknown>>;
  readonly journal: Readonly<Record<string, JournalRecord>>;
  readonly activities: Readonly<Record<string, ActivityRecord>>;
  readonly shops: Readonly<Record<string, ShopRecord>>;
  readonly characters: Readonly<Record<string, CharacterRecord>>;
  readonly dialogues: Readonly<Record<string, DialogueGraph>>;
  readonly events: readonly EventRecord[];
  readonly eventsById: Readonly<Record<string, EventRecord>>;
  readonly items: Readonly<Record<string, ItemRecord>>;
  readonly schedules: Readonly<Record<string, ScheduleRecord>>;
  readonly maps: Readonly<Record<string, MapRecord>>;
  readonly endings: readonly EndingRecord[];
  readonly minigames: Readonly<Record<string, unknown>>;
  readonly heroineIds: readonly string[];
  readonly villagers: VillagersContent;
  readonly npcSchedules: Readonly<Record<string, NpcScheduleRecord>>;
  readonly memories: MemoriesContent;
  readonly promises: Readonly<Record<string, PromiseTemplate>>;
  readonly rumorTemplates: Readonly<Record<string, RumorTemplate>>;
  readonly rivalActions: Readonly<Record<string, RivalAction>>;
  readonly villagerNetwork: VillagerNetwork;
  readonly relationshipProfiles: Readonly<Record<string, RelationshipProfile>>;
  readonly collectibles: CollectiblesContent;
  readonly localization: Localization;
  t(obj: Localizable | null | undefined, field: string, fallback?: string): string;
  itemName(id: string): string;
  item(id: string): ItemRecord | undefined;
  heroine(id: string): CharacterRecord | undefined;
}

export interface ContentLoadResult {
  readonly catalog: ContentCatalog;
  readonly diagnostics: readonly string[];
}
