/**
 * Native view model.
 *
 * Plain frozen data derived from the session snapshot plus the runtime
 * projection; it never holds engine objects. The view renders exactly this, so
 * the single writer boundary is visible in the type: nothing mutable crosses
 * from application to presentation.
 */

import type { MinigameView } from '../../domain/minigames/types';
import type { NativeSettings } from './nativeSettings';

export type NativePhase =
  | 'booting'
  | 'title'
  | 'dialogue'
  | 'exploration'
  | 'minigame'
  | 'ending'
  | 'error';

export type NativeModalKind =
  | 'phone'
  | 'journal'
  | 'hearts'
  | 'items'
  | 'places'
  | 'knowledge'
  | 'album'
  | 'settings'
  | 'saves'
  | 'import';

export type NativePhoneTab = 'status' | 'hearts' | 'items' | 'journal' | 'places' | 'system';

export interface NativeModal {
  readonly kind: NativeModalKind;
  /** Active phone tab; null outside the phone. */
  readonly tab: NativePhoneTab | null;
  /** Save-list intent: write a slot or pick one to load. */
  readonly mode: 'load' | 'save' | null;
}

export interface NativeLine {
  readonly speaker: string;
  readonly name: string;
  readonly text: string;
  readonly portrait: string | null;
  readonly bg: string | null;
}

export interface NativeChoice {
  readonly index: number;
  readonly text: string;
  readonly enabled: boolean;
  readonly hint: string | null;
}

export interface NativeSaveSlot {
  readonly slot: string;
  readonly label: string;
  readonly exists: boolean;
  readonly corrupt: boolean;
  readonly legacy: boolean;
  readonly meta: string | null;
}

export interface NativeActor {
  readonly kind: 'heroine' | 'villager';
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
}

export interface NativeCollectible {
  readonly id: string;
  readonly name: string;
  readonly set: string;
  readonly x: number;
  readonly y: number;
}

export interface NativeFocus {
  readonly kind: 'heroine' | 'villager' | 'hotspot';
  readonly id: string;
  readonly label: string;
  readonly x: number | null;
  readonly y: number | null;
}

export interface NativeMenuOption {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly enabled: boolean;
  readonly reason: string | null;
}

export interface NativeMenu {
  readonly kind: 'heroine' | 'villager' | 'hotspot';
  readonly targetId: string;
  readonly title: string;
  readonly options: readonly NativeMenuOption[];
}

export interface NativeHeroine {
  readonly id: string;
  readonly name: string;
  readonly affection: number;
  readonly hearts: number;
  readonly status: string;
  readonly stage: string;
  readonly met: boolean;
}

export interface NativeJournalEntry {
  readonly key: string | null;
  readonly day: number;
  readonly title: string;
  readonly text: string;
  readonly type: string | null;
}

export interface NativeItem {
  readonly id: string;
  readonly name: string;
  readonly count: number;
  readonly description: string;
}

export interface NativeSchedule {
  readonly heroineId: string;
  readonly heroineName: string;
  readonly mapName: string;
  readonly weather: string;
  readonly anchor: string;
}

export interface NativeGiftKnowledge {
  readonly heroineId: string;
  readonly heroineName: string;
  readonly itemName: string;
  readonly level: string;
}

export interface NativePhoto {
  readonly id: string;
  readonly day: number;
  readonly place: string;
  readonly who: string | null;
  readonly img: string | null;
}

export interface NativeCollectionSet {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly found: number;
  readonly total: number;
}

export interface NativePromise {
  readonly id: string;
  readonly title: string;
  readonly heroineId: string;
  readonly status: string;
  readonly dueDay: number;
}

export interface NativeEnding {
  readonly id: string;
  readonly title: string;
  readonly paragraphs: readonly string[];
}

export interface NativeModel {
  readonly phase: NativePhase;
  /** Session revision of the snapshot this model was built from. */
  readonly revision: number;
  readonly playerName: string;
  readonly day: number | null;
  readonly timeLabel: string | null;
  readonly weather: string | null;
  readonly dayWeather: string | null;
  readonly mapId: string | null;
  readonly mapName: string | null;
  readonly mapRows: readonly string[];
  readonly x: number | null;
  readonly y: number | null;
  readonly dir: string | null;
  readonly firstPerson: boolean;
  readonly yaw: number | null;
  readonly money: number | null;
  readonly stats: readonly { readonly id: string; readonly value: number }[];
  readonly affection: readonly NativeHeroine[];
  readonly line: NativeLine | null;
  readonly choices: readonly NativeChoice[] | null;
  readonly actors: readonly NativeActor[];
  readonly collectibles: readonly NativeCollectible[];
  readonly focus: NativeFocus | null;
  readonly menu: NativeMenu | null;
  readonly minigame: MinigameView | null;
  readonly ending: NativeEnding | null;
  readonly saves: readonly NativeSaveSlot[];
  readonly canContinue: boolean;
  readonly journal: readonly NativeJournalEntry[];
  readonly items: readonly NativeItem[];
  readonly schedules: readonly NativeSchedule[];
  readonly giftKnowledge: readonly NativeGiftKnowledge[];
  readonly photos: readonly NativePhoto[];
  readonly collection: readonly NativeCollectionSet[];
  readonly promises: readonly NativePromise[];
  readonly modal: NativeModal | null;
  readonly settings: NativeSettings;
  readonly labels: Readonly<Record<string, string>>;
  readonly notice: string | null;
  readonly error: string | null;
}

export const INITIAL_NATIVE_MODEL: NativeModel = Object.freeze({
  phase: 'booting',
  revision: 0,
  playerName: '',
  day: null,
  timeLabel: null,
  weather: null,
  dayWeather: null,
  mapId: null,
  mapName: null,
  mapRows: Object.freeze([]) as readonly string[],
  x: null,
  y: null,
  dir: null,
  firstPerson: false,
  yaw: null,
  money: null,
  stats: Object.freeze([]) as readonly NativeModel['stats'][number][],
  affection: Object.freeze([]) as readonly NativeHeroine[],
  line: null,
  choices: null,
  actors: Object.freeze([]) as readonly NativeActor[],
  collectibles: Object.freeze([]) as readonly NativeCollectible[],
  focus: null,
  menu: null,
  minigame: null,
  ending: null,
  saves: Object.freeze([]) as readonly NativeSaveSlot[],
  canContinue: false,
  journal: Object.freeze([]) as readonly NativeJournalEntry[],
  items: Object.freeze([]) as readonly NativeItem[],
  schedules: Object.freeze([]) as readonly NativeSchedule[],
  giftKnowledge: Object.freeze([]) as readonly NativeGiftKnowledge[],
  photos: Object.freeze([]) as readonly NativePhoto[],
  collection: Object.freeze([]) as readonly NativeCollectionSet[],
  promises: Object.freeze([]) as readonly NativePromise[],
  modal: null,
  settings: Object.freeze({
    locale: 'en',
    textSpeed: 2,
    graphics: 'hd2d',
    view: 'tp',
    master: 8,
    music: 7,
    sfx: 8,
  }),
  labels: Object.freeze({}),
  notice: null,
  error: null,
});

const SLOT_LABELS: Readonly<Record<string, string>> = Object.freeze({
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  night: 'Night',
});

export function slotLabel(slot: string | null): string | null {
  if (slot === null) return null;
  return SLOT_LABELS[slot] ?? slot;
}

export function saveSlotLabel(slot: string): string {
  return slot === 'auto' ? 'Autosave' : `Slot ${slot}`;
}

/** One-line summary of a save entry; empty string when the slot has no save. */
export function saveMetaText(meta: {
  readonly name?: unknown;
  readonly day?: unknown;
  readonly place?: unknown;
}): string {
  const name = typeof meta.name === 'string' && meta.name.length > 0 ? meta.name : 'Alex';
  const day = typeof meta.day === 'number' ? `Day ${meta.day}` : 'Day ?';
  const place = typeof meta.place === 'string' && meta.place.length > 0 ? meta.place : 'Unknown place';
  return `${name} · ${day} · ${place}`;
}

/** One label table shared by the controller; keys mirror V2's `ui.*` strings. */
export const NATIVE_LABEL_SOURCES: readonly (readonly [string, string])[] = Object.freeze([
  ['app.title', 'Three Seasons: One Summer'],
  ['title.new', 'Start new game'],
  ['title.continue', 'Continue'],
  ['title.saves', 'Load / manage saves'],
  ['title.settings', 'Settings'],
  ['title.controls', 'Arrows / WASD move · Enter advances · E interacts · P photo · Tab phone'],
  ['label.name', 'Player name'],
  ['label.day', 'Day'],
  ['label.weather', 'Weather'],
  ['label.place', 'Place'],
  ['label.money', 'Money'],
  ['label.stats', 'Stats'],
  ['label.affection', 'Hearts'],
  ['label.menu', 'Actions'],
  ['label.nothing', 'Nothing in reach'],
  ['label.interact', 'Interact'],
  ['label.photo', 'Take photo'],
  ['label.save', 'Save'],
  ['label.phone', 'Phone'],
  ['label.settings', 'Settings'],
  ['label.quit', 'Quit to title'],
  ['label.skip', 'Skip'],
  ['label.close', 'Close'],
  ['label.back', 'Back'],
  ['label.load', 'Load'],
  ['label.delete', 'Delete'],
  ['label.confirmDelete', 'Confirm delete'],
  ['label.overwrite', 'Overwrite'],
  ['label.export', 'Export'],
  ['label.import', 'Import JSON'],
  ['label.restart', 'Start over'],
  ['label.noSaves', 'No saves yet'],
  ['label.slot', 'Slot {n}'],
  ['label.autosave', 'Autosave'],
  ['label.saveTitle', 'Save game'],
  ['label.loadTitle', 'Load game'],
  ['label.corrupt', 'Unreadable save'],
  ['label.legacy', 'Legacy save'],
  ['label.empty', 'Empty slot'],
  ['label.viewTp', 'Third person'],
  ['label.viewFp', 'First person'],
  ['label.tab.status', 'Status'],
  ['label.tab.hearts', 'Hearts'],
  ['label.tab.items', 'Items'],
  ['label.tab.journal', 'Journal'],
  ['label.tab.places', 'Map'],
  ['label.tab.system', 'System'],
  ['label.knowledge', 'Knowledge'],
  ['label.album', 'Album'],
  ['label.forecast', 'Forecast'],
  ['label.promises', 'Promises'],
  ['label.none', 'None yet'],
  ['label.deletePhoto', 'Delete photo'],
  ['label.importHelp', 'Paste portable save JSON or choose a file. Importing loads the game; nothing is overwritten until you save.'],
  ['label.settingsLocale', 'Language'],
  ['label.settingsText', 'Text speed'],
  ['label.settingsGraphics', 'Graphics'],
  ['label.settingsView', 'View'],
  ['label.settingsMaster', 'Master volume'],
  ['label.settingsMusic', 'Music volume'],
  ['label.settingsSfx', 'Sound effects'],
  ['label.gfxHd', 'HD-2D'],
  ['label.gfx3d', '3D'],
  ['label.localeEn', 'English'],
  ['label.localeVi', 'Tiếng Việt'],
  ['label.volume', 'Volume'],
  ['label.speedSlow', 'Slow'],
  ['label.speedNormal', 'Normal'],
  ['label.speedFast', 'Fast'],
  ['label.speedFastest', 'Fastest'],
  ['label.textSize', 'Text size'],
  ['label.ending', 'Ending reached'],
  ['label.importFailed', 'Import rejected'],
  ['mg.raceTitle', 'Race'],
  ['mg.quizTitle', 'Book Quiz'],
  ['mg.pianoTitle', 'Piano'],
  ['mg.fishTitle', 'Fishing'],
  ['mg.cookTitle', 'Cooking'],
  ['mg.how', 'Use the shown keys or buttons. The authored machine scores the result.'],
  ['mg.round', 'Round'],
  ['mg.reaction', 'Reaction'],
  ['mg.score', 'Score'],
  ['mg.progress', 'Progress'],
  ['mg.combo', 'Combo'],
  ['mg.tier', 'Tier'],
  ['mg.finished', 'Finished'],
  ['mg.waiting', 'Wait…'],
  ['mg.go', 'GO!'],
]);
