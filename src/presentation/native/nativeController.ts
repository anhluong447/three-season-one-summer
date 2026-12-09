/**
 * Native intent controller (MVI).
 *
 * One controller per native game: it turns view/input intents into session
 * commands, owns the single frame loop, and publishes an immutable view model.
 * It reads the session only through `GameSnapshot`, `projection()`,
 * `saveList()` and `exportSave()`; there is no engine, storage or bridge handle
 * in this layer.
 */

import type { GameSession } from '../../application/session/createGame';
import type { EndingProjection, RuntimeProjection } from '../../application/ports/runtime';
import type { ContentCatalog } from '../../domain/content/types';
import { PHOTO_LIMIT } from '../../domain/world/collect';
import type {
  CommandResult,
  GameCommand,
  GameSnapshot,
  GridDirection,
  InteractionMenu,
  InteractionMenuOption,
  InteractionTarget,
  SaveSlot,
  SessionPhase,
} from '../../domain/session/contracts';
import { SLOT_NAMES } from '../../domain/session/contracts';
import type { Store } from '../ui/store';
import type { NativeCounters } from './diagnostics';
import { createMovementLoop, type FrameScheduler, type MovementLoop } from './movementLoop';
import {
  NATIVE_LABEL_SOURCES,
  saveMetaText,
  slotLabel,
  type NativeActor,
  type NativeCollectible,
  type NativeCollectionSet,
  type NativeEnding,
  type NativeFocus,
  type NativeGiftKnowledge,
  type NativeHeroine,
  type NativeItem,
  type NativeJournalEntry,
  type NativeLine,
  type NativeMenu,
  type NativeModal,
  type NativeModalKind,
  type NativeModel,
  type NativePhase,
  type NativePhoneTab,
  type NativePhoto,
  type NativePromise,
  type NativeSaveSlot,
  type NativeSchedule,
  type NativeChoice,
} from './nativeModel';
import type { NativeSettings, SettingsStore } from './nativeSettings';

export type NativeIntent =
  | { readonly type: 'start'; readonly name: string }
  | { readonly type: 'continue' }
  | { readonly type: 'restart' }
  | { readonly type: 'load'; readonly slot: SaveSlot }
  | { readonly type: 'save'; readonly slot: SaveSlot }
  | { readonly type: 'deleteSave'; readonly slot: SaveSlot }
  | { readonly type: 'exportSave'; readonly slot: SaveSlot }
  | { readonly type: 'importSave'; readonly payload: string }
  | { readonly type: 'returnToTitle' }
  | { readonly type: 'advance' }
  | { readonly type: 'choose'; readonly index: number }
  | { readonly type: 'interact' }
  | { readonly type: 'menuOption'; readonly optionId: string }
  | { readonly type: 'closeMenu' }
  | {
      readonly type: 'openModal';
      readonly kind: NativeModalKind;
      readonly tab?: NativePhoneTab;
      readonly mode?: 'load' | 'save';
    }
  | { readonly type: 'closeModal' }
  | { readonly type: 'setModalTab'; readonly tab: NativePhoneTab }
  | { readonly type: 'setLocale'; readonly locale: 'en' | 'vi' }
  | { readonly type: 'setSettings'; readonly patch: Partial<NativeSettings> }
  | { readonly type: 'toggleFirstPerson' }
  | { readonly type: 'setFirstPerson'; readonly active: boolean }
  | { readonly type: 'minigamePress'; readonly value?: number }
  | { readonly type: 'minigameSkip' }
  | { readonly type: 'photo' }
  | { readonly type: 'removePhoto'; readonly photoId: string };

export interface NativeController {
  /** Publish the initial title model; called once by the composition root. */
  start(): void;
  intent(intent: NativeIntent): void;
  /** Input holds a direction; ignored outside exploration. `null` releases. */
  holdDirection(direction: GridDirection | null): void;
  /** Stop all movement immediately (blur, hidden tab). */
  pause(): void;
  /** Resume the minigame clock after visibility returns. */
  resume(): void;
  phase(): NativePhase;
  /** Active minigame kind, used by keyboard input; null outside one. */
  minigame(): string | null;
  /** True while the world camera is continuous first person. */
  firstPerson(): boolean;
  /** Held first-person movement; presentation measures the keys. */
  setFirstPersonInput(input: FirstPersonInput): void;
  /** Accumulate one pointer-lock look delta in radians. */
  addLook(delta: number): void;
  dispose(): void;
}

export interface FirstPersonInput {
  readonly forward: boolean;
  readonly backward: boolean;
  readonly strafeLeft: boolean;
  readonly strafeRight: boolean;
  readonly run: boolean;
}

export interface NativeControllerOptions {
  readonly store: Store<NativeModel>;
  readonly session: GameSession;
  readonly catalog: ContentCatalog;
  readonly counters: NativeCounters;
  readonly scheduler: FrameScheduler;
  readonly settings: SettingsStore;
  /** Seed for a new playthrough; tests inject a fixed value. */
  readonly nextSeed: () => number;
  /** Presentation download sink; the controller never touches storage. */
  readonly onExport?: (slot: SaveSlot, payload: string) => void;
  readonly onError?: (error: unknown, context: string) => void;
}

const DEFAULT_PLAYER_NAME = 'Alex';
const DEFAULT_PHASE: NativePhase = 'title';
const GRID_DIRECTION_SET: ReadonlySet<string> = new Set(['up', 'down', 'left', 'right']);

const LABEL_UI_KEYS: Readonly<Record<string, string>> = Object.freeze({
  'title.new': 'ui.title.new',
  'title.continue': 'ui.title.continue',
  'title.saves': 'ui.title.load',
  'title.settings': 'ui.title.settings',
  'title.controls': 'ui.title.controls',
  'label.name': 'ui.name.title',
  'label.day': 'ui.hud.day',
  'label.money': 'ui.hud.coins',
  'label.affection': 'ui.tab.hearts',
  'label.save': 'ui.sys.save',
  'label.settings': 'ui.title.settings',
  'label.quit': 'ui.sys.title',
  'label.skip': 'ui.mg.skip',
  'label.close': 'ui.sys.close',
  'label.back': 'ui.back',
  'label.load': 'ui.sys.load',
  'label.noSaves': 'ui.save.nothing',
  'label.empty': 'ui.save.empty',
  'label.slot': 'ui.save.slot',
  'label.autosave': 'ui.save.auto',
  'label.saveTitle': 'ui.save.titleSave',
  'label.loadTitle': 'ui.save.titleLoad',
  'label.viewTp': 'ui.set.tp',
  'label.viewFp': 'ui.set.fp',
  'label.tab.status': 'ui.tab.status',
  'label.tab.hearts': 'ui.tab.hearts',
  'label.tab.items': 'ui.tab.items',
  'label.tab.journal': 'ui.tab.journal',
  'label.tab.places': 'ui.tab.places',
  'label.album': 'ui.album.title',
  'label.forecast': 'ui.status.forecast',
  'label.deletePhoto': 'ui.album.delete',
  'label.settingsLocale': 'ui.set.language',
  'label.settingsText': 'ui.set.text',
  'label.settingsGraphics': 'ui.set.graphics',
  'label.settingsView': 'ui.set.view',
  'label.settingsMaster': 'ui.set.master',
  'label.settingsMusic': 'ui.set.music',
  'label.settingsSfx': 'ui.set.sfx',
  'label.speedSlow': 'ui.set.slow',
  'label.speedNormal': 'ui.set.normal',
  'label.speedFast': 'ui.set.fast',
  'label.speedFastest': 'ui.set.fastest',
  'label.ending': 'ui.ending.title',
});

function phaseFrom(phase: SessionPhase): NativePhase {
  switch (phase) {
    case 'title':
      return 'title';
    case 'dialogue':
      return 'dialogue';
    case 'exploration':
      return 'exploration';
    case 'minigame':
      return 'minigame';
    case 'ending':
      return 'ending';
    default:
      // `settling` never survives a dispatch; treat a stray value as playable.
      return 'exploration';
  }
}

function buildLabels(catalog: ContentCatalog): Readonly<Record<string, string>> {
  const labels: Record<string, string> = {};
  for (const [key, fallback] of NATIVE_LABEL_SOURCES) {
    const uiKey = LABEL_UI_KEYS[key];
    labels[key] = uiKey === undefined ? fallback : catalog.localization.get(uiKey, fallback);
  }
  return Object.freeze(labels);
}

function lineOf(projection: RuntimeProjection | null): NativeLine | null {
  const view = projection?.dialogue?.view ?? null;
  if (view === null || view.type === 'minigame') return null;
  return {
    speaker: view.speaker,
    name: view.name,
    text: view.type === 'line' ? view.text : view.prompt ?? '',
    portrait: view.portrait === null ? null : view.portrait.id,
    bg: view.bg,
  };
}

function choicesOf(projection: RuntimeProjection | null): readonly NativeChoice[] | null {
  const view = projection?.dialogue?.view ?? null;
  if (view === null || view.type !== 'choice') return null;
  return Object.freeze(
    view.choices.map((choice) => ({
      index: choice.index,
      text: choice.text,
      enabled: choice.enabled,
      hint: choice.hint,
    })),
  );
}

function slotName(labels: Readonly<Record<string, string>>, slot: string): string {
  if (slot === 'auto') return labels['label.autosave'] ?? 'Autosave';
  return (labels['label.slot'] ?? 'Slot {n}').replace('{n}', slot);
}

function saveMetaOf(meta: unknown): string | null {
  if (meta === null || typeof meta !== 'object') return null;
  return saveMetaText(meta as { readonly name?: unknown; readonly day?: unknown; readonly place?: unknown });
}

function savesOf(session: GameSession, labels: Readonly<Record<string, string>>): readonly NativeSaveSlot[] {
  return Object.freeze(
    session.saveList().map((entry) => ({
      slot: String(entry.slot),
      label: slotName(labels, String(entry.slot)),
      exists: entry.exists,
      corrupt: entry.corrupt === true,
      legacy: entry.legacy === true,
      meta: entry.meta === undefined ? null : saveMetaOf(entry.meta),
    })),
  );
}

function focusOf(
  projection: RuntimeProjection | null,
  catalog: ContentCatalog,
  actors: readonly NativeActor[],
): NativeFocus | null {
  const focus = projection?.world.focus ?? null;
  if (focus === null) return null;
  if (focus.kind === 'hotspot') {
    const mapId = projection?.world.mapId ?? null;
    const hotspot = mapId === null ? undefined : (catalog.maps[mapId]?.hotspots ?? []).find((entry) => entry.id === focus.hotspotId);
    return {
      kind: 'hotspot',
      id: focus.hotspotId,
      label:
        hotspot === undefined
          ? focus.hotspotId
          : catalog.t(hotspot, 'label', hotspot.label ?? focus.hotspotId),
      x: hotspot?.x ?? null,
      y: hotspot?.y ?? null,
    };
  }
  const actor = actors.find((entry) => entry.id === focus.id);
  return {
    kind: focus.kind,
    id: focus.id,
    label: actor?.name ?? focus.id,
    x: actor?.x ?? null,
    y: actor?.y ?? null,
  };
}

function menuOf(menu: InteractionMenu | null): NativeMenu | null {
  if (menu === null) return null;
  return Object.freeze({
    kind: menu.kind,
    targetId: menu.targetId,
    title: menu.title,
    options: Object.freeze(
      menu.options.map((option) => ({
        id: option.id,
        label: option.label,
        description: option.description,
        enabled: option.enabled,
        reason: option.reason,
      })),
    ),
  });
}

function stageOf(catalog: ContentCatalog, value: number): number {
  const configured: readonly number[] = Array.isArray(catalog.config.stageThresholds)
    ? catalog.config.stageThresholds
    : [];
  const thresholds = configured;
  let stage = 1;
  for (const [index, threshold] of thresholds.entries()) {
    if (typeof threshold === 'number' && value >= threshold) stage = index + 1;
  }
  return stage;
}

function affectionOf(snapshot: GameSnapshot, catalog: ContentCatalog): readonly NativeHeroine[] {
  return Object.freeze(
    catalog.heroineIds.map((id) => {
      const character = catalog.characters[id];
      const value = snapshot.affection[id] ?? 0;
      const stage = stageOf(catalog, value);
      const stageName = catalog.localization.get(
        (character?._k ?? 'char.' + id) + '.stage.' + (stage - 1),
        character?.stageNames?.[stage - 1] ?? '',
      );
      return {
        id,
        name: catalog.t(character, 'name', id),
        affection: value,
        hearts: Math.floor((value / 20) * 2) / 2,
        status: snapshot.relationship[id]?.status ?? 'unmet',
        stage: stageName,
        met: value > 0 || (snapshot.talkCount[id] ?? 0) > 0,
      };
    }),
  );
}

function journalOf(snapshot: GameSnapshot): readonly NativeJournalEntry[] {
  return Object.freeze(
    snapshot.journal.map((entry) => ({
      key: entry.key,
      day: entry.day,
      title: entry.title,
      text: entry.text,
      type: entry.type,
    })),
  );
}

function itemsOf(snapshot: GameSnapshot, catalog: ContentCatalog): readonly NativeItem[] {
  return Object.freeze(
    Object.entries(snapshot.inventory)
      .filter(([, count]) => count > 0)
      .map(([id, count]) => {
        const item = catalog.items[id];
        return {
          id,
          name: catalog.itemName(id),
          count,
          description: catalog.t(item, 'desc', item?.desc ?? ''),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
}

function schedulesOf(snapshot: GameSnapshot, catalog: ContentCatalog): readonly NativeSchedule[] {
  const rows: NativeSchedule[] = [];
  for (const [heroineId, byMap] of Object.entries(snapshot.knowledge.schedule)) {
    const character = catalog.characters[heroineId];
    for (const sighting of Object.values(byMap ?? {})) {
      const map = catalog.maps[sighting.map];
      rows.push({
        heroineId,
        heroineName: catalog.t(character, 'name', heroineId),
        mapName: catalog.t(map, 'name', sighting.map),
        weather: catalog.localization.get('ui.weather.' + sighting.weather, sighting.weather),
        anchor: sighting.anchor,
      });
    }
  }
  return Object.freeze(rows);
}

function giftKnowledgeOf(
  snapshot: GameSnapshot,
  catalog: ContentCatalog,
): readonly NativeGiftKnowledge[] {
  const rows: NativeGiftKnowledge[] = [];
  for (const [heroineId, gifts] of Object.entries(snapshot.knowledge.gifts)) {
    const character = catalog.characters[heroineId];
    for (const [itemId, level] of Object.entries(gifts ?? {})) {
      rows.push({
        heroineId,
        heroineName: catalog.t(character, 'name', heroineId),
        itemName: catalog.itemName(itemId),
        level,
      });
    }
  }
  return Object.freeze(rows);
}

function photosOf(snapshot: GameSnapshot, catalog: ContentCatalog): readonly NativePhoto[] {
  return Object.freeze(
    snapshot.photos.map((photo) => {
      const who = photo.who;
      const character = who === null ? undefined : catalog.characters[who];
      return {
        id: photo.id,
        day: photo.day,
        place: photo.place,
        who: who === null ? null : catalog.t(character, 'name', who),
        img: photo.img,
      };
    }),
  );
}

function collectionOf(snapshot: GameSnapshot, catalog: ContentCatalog): readonly NativeCollectionSet[] {
  const sets = catalog.collectibles.sets ?? {};
  const allItems = catalog.collectibles.items ?? [];
  return Object.freeze(
    Object.entries(sets).map(([id, set]) => {
      const items = allItems.filter((item) => item.set === id);
      const found = items.filter((item) => snapshot.collected[item.id] !== undefined).length;
      return {
        id,
        name: set.name ?? id,
        icon: typeof set.icon === 'string' ? set.icon : '',
        found,
        total: items.length,
      };
    }),
  );
}

function promisesOf(snapshot: GameSnapshot): readonly NativePromise[] {
  return Object.freeze(
    Object.values(snapshot.promises.byId).map((promise) => ({
      id: promise.id,
      title: promise.title,
      heroineId: promise.owner,
      status: promise.status,
      dueDay: promise.dueDay,
    })),
  );
}

interface HeavyCache {
  readonly mapId: string | null;
  readonly mapRows: readonly string[];
  readonly firstPerson: boolean;
  readonly yaw: number | null;
  readonly focus: NativeFocus | null;
  readonly actors: readonly NativeActor[];
  readonly collectibles: readonly NativeCollectible[];
  readonly menu: NativeMenu | null;
  readonly menuSource: InteractionMenu | null;
  readonly ending: NativeEnding | null;
  readonly stats: readonly { readonly id: string; readonly value: number }[];
  readonly affection: readonly NativeHeroine[];
  readonly journal: readonly NativeJournalEntry[];
  readonly items: readonly NativeItem[];
  readonly schedules: readonly NativeSchedule[];
  readonly giftKnowledge: readonly NativeGiftKnowledge[];
  readonly photos: readonly NativePhoto[];
  readonly collection: readonly NativeCollectionSet[];
  readonly promises: readonly NativePromise[];
}

const EMPTY_HEAVY: HeavyCache = Object.freeze({
  mapId: null,
  mapRows: Object.freeze([]) as readonly string[],
  firstPerson: false,
  yaw: null,
  focus: null,
  actors: Object.freeze([]) as readonly NativeActor[],
  collectibles: Object.freeze([]) as readonly NativeCollectible[],
  menu: null,
  menuSource: null,
  ending: null,
  stats: Object.freeze([]) as readonly { readonly id: string; readonly value: number }[],
  affection: Object.freeze([]) as readonly NativeHeroine[],
  journal: Object.freeze([]) as readonly NativeJournalEntry[],
  items: Object.freeze([]) as readonly NativeItem[],
  schedules: Object.freeze([]) as readonly NativeSchedule[],
  giftKnowledge: Object.freeze([]) as readonly NativeGiftKnowledge[],
  photos: Object.freeze([]) as readonly NativePhoto[],
  collection: Object.freeze([]) as readonly NativeCollectionSet[],
  promises: Object.freeze([]) as readonly NativePromise[],
});

export function createNativeController(options: NativeControllerOptions): NativeController {
  const { store, session, catalog, counters, settings } = options;
  let disposed = false;
  let lastPhase: NativePhase = DEFAULT_PHASE;
  let heavy: HeavyCache = EMPTY_HEAVY;
  let labels = buildLabels(catalog);
  let labelsLocale: string = settings.current.locale;
  let cachedSaves: readonly NativeSaveSlot[] = Object.freeze([]);
  let cachedCanContinue = false;
  let modal: NativeModal | null = null;
  let viewApplied = false;
  /** Last accepted session revision, including title-only metadata commands. */
  let sessionRevision = 0;
  let firstPersonActive = false;
  let fpInput: FirstPersonInput = {
    forward: false,
    backward: false,
    strafeLeft: false,
    strafeRight: false,
    run: false,
  };
  let pendingYaw = 0;
  const fpActive = (): boolean =>
    fpInput.forward || fpInput.backward || fpInput.strafeLeft || fpInput.strafeRight;
  catalog.localization.setLang(settings.current.locale);

  const report = (error: unknown, context: string): void => {
    try {
      options.onError?.(error, context);
    } catch {
      // Diagnostics must never break gameplay.
    }
  };

  const refreshLabels = (): void => {
    if (labelsLocale === settings.current.locale) return;
    labelsLocale = settings.current.locale;
    labels = buildLabels(catalog);
  };

  const closeTransientUi = (phase: NativePhase): void => {
    if (phase === 'dialogue' || phase === 'minigame' || phase === 'ending') {
      modal = null;
    }
    if (phase !== 'exploration') {
      heavy = Object.freeze({ ...heavy, menu: null, menuSource: null });
    }
  };

  const refreshHeavy = (snapshot: GameSnapshot, projection: RuntimeProjection | null): void => {
    const mapId = snapshot.location.map;
    const map = catalog.maps[mapId];
    const ending: EndingProjection | null = projection?.ending ?? null;
    heavy = Object.freeze({
      mapId,
      mapRows: map === undefined ? Object.freeze([]) : map.rows,
      firstPerson: projection?.world.firstPerson ?? false,
      yaw: projection?.world.fp?.yaw ?? null,
      focus: focusOf(projection, catalog, projection?.world.actors ?? []),
      actors: Object.freeze(projection?.world.actors ?? []),
      collectibles: Object.freeze(projection?.world.collectibles ?? []),
      menu: menuOf(projection?.world.menu ?? null),
      menuSource: projection?.world.menu ?? null,
      ending:
        ending === null
          ? null
          : Object.freeze({
              id: ending.id,
              title: ending.title,
              paragraphs: Object.freeze([...ending.paragraphs]),
            }),
      stats: Object.freeze([
        { id: 'charm', value: snapshot.stats.charm },
        { id: 'intellect', value: snapshot.stats.intellect },
        { id: 'fitness', value: snapshot.stats.fitness },
      ]),
      affection: affectionOf(snapshot, catalog),
      journal: journalOf(snapshot),
      items: itemsOf(snapshot, catalog),
      schedules: schedulesOf(snapshot, catalog),
      giftKnowledge: giftKnowledgeOf(snapshot, catalog),
      photos: photosOf(snapshot, catalog),
      collection: collectionOf(snapshot, catalog),
      promises: promisesOf(snapshot),
    });
  };

  const buildModel = (
    phase: NativePhase,
    snapshot: GameSnapshot | null,
    projection: RuntimeProjection | null,
    notice: string | null,
    error: string | null,
  ): NativeModel => {
    const caption = snapshot === null ? null : SLOT_NAMES[snapshot.slot] ?? null;
    const mapId = projection?.world.mapId ?? snapshot?.location.map ?? null;
    const location = projection?.world.location ?? snapshot?.location ?? null;
    const world = projection?.world ?? null;
    return Object.freeze({
      phase,
      revision: snapshot?.revision ?? sessionRevision,
      playerName: snapshot?.playerName ?? '',
      day: snapshot?.day ?? null,
      timeLabel: slotLabel(caption),
      weather: snapshot === null ? null : snapshot.forecast[snapshot.day] ?? null,
      dayWeather: snapshot === null ? null : snapshot.forecast[snapshot.day] ?? null,
      mapId,
      mapName:
        mapId === null || catalog.maps[mapId] === undefined
          ? null
          : catalog.t(catalog.maps[mapId], 'name', mapId),
      mapRows: heavy.mapRows,
      x: location?.x ?? null,
      y: location?.y ?? null,
      dir: location?.dir ?? null,
      firstPerson: world?.firstPerson ?? heavy.firstPerson,
      yaw: world?.fp?.yaw ?? heavy.yaw,
      money: snapshot?.money ?? null,
      stats: heavy.stats,
      affection: heavy.affection,
      line: phase === 'dialogue' ? lineOf(projection) : null,
      choices: phase === 'dialogue' ? choicesOf(projection) : null,
      actors: heavy.actors,
      collectibles: heavy.collectibles,
      focus: projection !== null ? focusOf(projection, catalog, heavy.actors) : heavy.focus,
      menu: heavy.menu,
      minigame: projection?.minigame?.view ?? null,
      ending: heavy.ending,
      saves: cachedSaves,
      canContinue: cachedCanContinue,
      journal: heavy.journal,
      items: heavy.items,
      schedules: heavy.schedules,
      giftKnowledge: heavy.giftKnowledge,
      photos: heavy.photos,
      collection: heavy.collection,
      promises: heavy.promises,
      modal,
      settings: settings.current,
      labels,
      notice,
      error,
    });
  };

  const syncLoop = (phase: NativePhase): void => {
    if (phase === 'minigame') {
      loop.run();
      return;
    }
    if (phase === 'exploration') {
      if (firstPersonActive && (fpActive() || pendingYaw !== 0)) loop.run();
      return;
    }
    loop.pause();
  };

  const publish = (notice: string | null, error: string | null, reload = true): void => {
    const snapshot = session.getSnapshot();
    const phase = snapshot === null ? 'title' : phaseFrom(snapshot.phase);
    const mapChanged = snapshot !== null && heavy.mapId !== snapshot.location.map;
    const mustRefresh = reload || phase !== 'exploration' || mapChanged || firstPersonActive;
    let projection: RuntimeProjection | null = null;
    if (mustRefresh) {
      projection = session.projection();
      if (snapshot !== null) refreshHeavy(snapshot, projection);
      refreshLabels();
      cachedSaves = savesOf(session, labels);
      cachedCanContinue = session.latestSave() !== null;
    }
    if (snapshot === null) {
      heavy = EMPTY_HEAVY;
    }
    if (mustRefresh) closeTransientUi(phase);
    const model = buildModel(phase, snapshot, projection, notice, error);
    lastPhase = model.phase;
    firstPersonActive = model.firstPerson;
    store.set(() => model);
    syncLoop(model.phase);
  };

  const applyPreferredView = (): void => {
    if (viewApplied) return;
    viewApplied = true;
    if (settings.current.view === 'fp') {
      session.dispatch({ type: 'setFirstPerson', active: true });
    }
  };

  const runCommand = (command: GameCommand): CommandResult => session.dispatch(command);

  const describeRejection = (result: CommandResult): string => {
    switch (result.reason) {
      case 'not-enough-money':
        return catalog.localization.get('ui.reason.money', 'Not enough coins.');
      case 'not-present':
        return labels['label.nothing'] ?? 'Nothing in reach';
      case 'already-gifted':
        return catalog.localization.get('ui.reason.gifted', 'You already gave her something today.');
      case 'save-failed':
        return catalog.localization.get('ui.toast.saveFail', 'Could not save.');
      case 'load-failed':
        return catalog.localization.get('ui.toast.loadFail', 'Could not load that save.');
      case 'wrong-phase':
      case 'not-due':
        return catalog.localization.get('ui.reasonTime', 'Not available right now.');
      case null:
        return catalog.localization.get('ui.reasonLocked', 'Not available.');
      default:
        return result.error?.message ?? catalog.localization.get('ui.reasonLocked', 'Not available.');
    }
  };

  const afterAccepted = (): void => {
    const snapshot = session.getSnapshot();
    if (snapshot !== null && snapshot.phase === 'exploration') applyPreferredView();
  };

  const runPendingArrival = (): void => {
    if (lastPhase !== 'exploration') return;
    const pending = session.projection()?.world.pendingEvent ?? null;
    if (pending === null || pending.heroine === null) return;
    const arrival = runCommand({
      type: 'event',
      heroineId: pending.heroine,
      eventId: pending.id,
    });
    if (arrival.status === 'accepted') afterAccepted();
  };

  const dispatchIntentCommand = (command: GameCommand): void => {
    let result: CommandResult;
    try {
      result = runCommand(command);
    } catch (error) {
      report(error, `intent:${command.type}`);
      publish(null, error instanceof Error ? error.message : String(error));
      return;
    }
    if (result.status !== 'accepted') {
      publish(null, describeRejection(result));
      return;
    }
    sessionRevision = result.version;
    afterAccepted();
    runPendingArrival();
    let notice: string | null = null;
    if (command.type === 'save') {
      notice = `Saved to ${slotName(labels, String(command.slot))} · revision ${result.version}`;
    } else if (command.type === 'deleteSave') {
      notice = `${labels['label.delete'] ?? 'Delete'} ${slotName(labels, String(command.slot))}`;
    } else if (command.type === 'importSave') {
      modal = null;
      notice = `${labels['label.import'] ?? 'Import'} · revision ${result.version}`;
    } else if (command.type === 'photo') {
      const count = session.getSnapshot()?.photos.length ?? 0;
      notice = catalog.localization
        .get('ui.photo.saved', 'Photo saved to your album ({n}/{max})')
        .replace('{n}', String(count))
        .replace('{max}', String(PHOTO_LIMIT));
    }
    publish(notice, null);
  };

  const interact = (): void => {
    const projection = session.projection();
    const focus = projection?.world.focus ?? null;
    if (focus === null) {
      publish(null, labels['label.nothing'] ?? 'Nothing in reach');
      return;
    }
    const target: InteractionTarget =
      focus.kind === 'hotspot'
        ? { kind: 'hotspot', hotspotId: focus.hotspotId }
        : focus.kind === 'heroine'
          ? { kind: 'heroine', heroineId: focus.id }
          : { kind: 'villager', villagerId: focus.id };
    dispatchIntentCommand({ type: 'interact', target });
  };

  const openModal = (kind: NativeModalKind, tab: NativePhoneTab | null, mode: 'load' | 'save' | null): void => {
    const phase = lastPhase;
    const allowedOnTitle = kind === 'saves' || kind === 'settings' || kind === 'import';
    if (phase === 'title' && !allowedOnTitle) return;
    if (phase !== 'title' && phase !== 'exploration') return;
    if (kind === 'saves') {
      modal = { kind, tab: null, mode: phase === 'title' ? 'load' : mode ?? 'load' };
      publish(null, null);
      return;
    }
    if (kind === 'phone') {
      modal = { kind, tab: tab ?? 'status', mode: null };
      publish(null, null);
      return;
    }
    modal = { kind, tab: null, mode: null };
    publish(null, null);
  };

  const setLocale = (locale: 'en' | 'vi'): void => {
    settings.update({ locale });
    catalog.localization.setLang(locale);
    labelsLocale = '';
    refreshLabels();
    publish(null, null);
  };

  const setSettings = (patch: Partial<NativeSettings>): void => {
    if (patch.locale !== undefined) {
      setLocale(patch.locale);
      return;
    }
    settings.update(patch);
    if (patch.view !== undefined && lastPhase === 'exploration') {
      session.dispatch({ type: 'setFirstPerson', active: patch.view === 'fp' });
      viewApplied = true;
      publish(null, null);
      return;
    }
    publish(null, null);
  };

  const chooseMenuOption = (optionId: string): void => {
    const menu = heavy.menuSource;
    if (menu === null) return;
    const option: InteractionMenuOption | undefined = menu.options.find((entry) => entry.id === optionId);
    if (option === undefined || !option.enabled) return;
    const action = option.action;
    if (action.kind === 'deferred') {
      publish(null, option.reason ?? labels['label.nothing'] ?? 'Not available');
      return;
    }
    if (action.kind === 'picker') {
      modal = { kind: 'saves', tab: null, mode: 'save' };
      publish(null, null);
      return;
    }
    dispatchIntentCommand(action.command);
  };

  const moveFrame = (direction: GridDirection | null, dt: number): void => {
    if (disposed) return;
    if (lastPhase === 'minigame') {
      session.dispatch({ type: 'minigameTick', dt });
      publish(null, null, false);
      return;
    }
    if (lastPhase !== 'exploration') {
      loop.pause();
      return;
    }
    if (firstPersonActive) {
      if (!fpActive() && pendingYaw === 0) {
        loop.pause();
        return;
      }
      const yawDelta = pendingYaw;
      pendingYaw = 0;
      session.dispatch({ type: 'moveFirstPerson', dt, ...fpInput, yawDelta });
      runPendingArrival();
      publish(null, null, false);
      if (!fpActive() && pendingYaw === 0) loop.pause();
      return;
    }
    // A frame can race a phase change (a transition opening dialogue); the
    // rejection is expected and leaves state, RNG and storage untouched.
    session.dispatch({ type: 'move', dt, direction });
    runPendingArrival();
    publish(null, null, false);
  };

  const loop: MovementLoop = createMovementLoop({
    scheduler: options.scheduler,
    counters,
    onFrame: moveFrame,
    onIdle() {
      // The last step finished: refresh focus/interaction data once, since
      // frames build their model from cached projection data.
      if (disposed) return;
      runPendingArrival();
      publish(null, null);
    },
  });

  return {
    start() {
      if (disposed) return;
      counters.sessions = 1;
      publish(null, null);
    },

    intent(intent) {
      if (disposed) return;
      const wasHolding = loop.running;
      loop.pause();
      switch (intent.type) {
        case 'start': {
          viewApplied = false;
          modal = null;
          dispatchIntentCommand({
            type: 'start',
            playerName: intent.name.trim().length > 0 ? intent.name.trim() : DEFAULT_PLAYER_NAME,
            seed: options.nextSeed(),
          });
          return;
        }
        case 'restart': {
          viewApplied = false;
          modal = null;
          const name = session.getSnapshot()?.playerName ?? DEFAULT_PLAYER_NAME;
          dispatchIntentCommand({ type: 'start', playerName: name, seed: options.nextSeed() });
          return;
        }
        case 'continue':
          viewApplied = false;
          modal = null;
          dispatchIntentCommand({ type: 'continueGame' });
          return;
        case 'load':
          viewApplied = false;
          modal = null;
          dispatchIntentCommand({ type: 'load', slot: intent.slot });
          return;
        case 'save':
        case 'deleteSave':
        case 'importSave':
        case 'advance':
        case 'choose':
          dispatchIntentCommand(
            intent.type === 'choose'
              ? { type: 'choose', optionIndex: intent.index }
              : intent.type === 'advance'
                ? { type: 'advanceDialogue' }
                : intent.type === 'save'
                  ? { type: 'save', slot: intent.slot }
                  : intent.type === 'deleteSave'
                    ? { type: 'deleteSave', slot: intent.slot }
                    : { type: 'importSave', payload: intent.payload },
          );
          return;
        case 'exportSave': {
          const payload = session.exportSave(intent.slot);
          if (payload === null) {
            publish(null, labels['label.empty'] ?? 'Empty slot');
            return;
          }
          try {
            options.onExport?.(intent.slot, payload);
          } catch (error) {
            report(error, 'exportSave');
            publish(null, error instanceof Error ? error.message : String(error));
            return;
          }
          publish(`${labels['label.export'] ?? 'Export'} ${slotName(labels, String(intent.slot))}`, null);
          return;
        }
        case 'returnToTitle':
          modal = null;
          viewApplied = false;
          dispatchIntentCommand({ type: 'returnToTitle' });
          return;
        case 'interact':
          interact();
          return;
        case 'menuOption':
          chooseMenuOption(intent.optionId);
          return;
        case 'closeMenu':
          heavy = Object.freeze({ ...heavy, menu: null, menuSource: null });
          publish(null, null);
          return;
        case 'openModal':
          openModal(intent.kind, intent.tab ?? null, intent.mode ?? null);
          return;
        case 'closeModal':
          modal = null;
          publish(null, null);
          return;
        case 'setModalTab':
          if (modal !== null && modal.kind === 'phone') {
            modal = { kind: 'phone', tab: intent.tab, mode: null };
            publish(null, null);
          }
          return;
        case 'setLocale':
          setLocale(intent.locale);
          return;
        case 'setSettings':
          setSettings(intent.patch);
          return;
        case 'toggleFirstPerson': {
          const current = session.projection()?.world.firstPerson ?? false;
          viewApplied = true;
          dispatchIntentCommand({ type: 'setFirstPerson', active: !current });
          return;
        }
        case 'setFirstPerson':
          viewApplied = true;
          dispatchIntentCommand({ type: 'setFirstPerson', active: intent.active });
          return;
        case 'minigamePress':
          dispatchIntentCommand(
            intent.value === undefined
              ? { type: 'minigameInput' }
              : { type: 'minigameInput', value: intent.value },
          );
          return;
        case 'minigameSkip':
          dispatchIntentCommand({ type: 'minigameSkip' });
          return;
        case 'photo':
          dispatchIntentCommand({ type: 'photo' });
          return;
        case 'removePhoto':
          dispatchIntentCommand({ type: 'removePhoto', photoId: intent.photoId });
          return;
        default: {
          const never: never = intent;
          void never;
          if (wasHolding) loop.pause();
          return;
        }
      }
    },

    holdDirection(direction) {
      if (disposed) return;
      if (direction !== null) {
        if (lastPhase !== 'exploration' || !GRID_DIRECTION_SET.has(direction)) return;
        loop.hold(direction);
        return;
      }
      loop.hold(null);
      // The player just released; refresh focus/menu availability once even if
      // the tail is still draining the last tile.
      publish(null, null);
    },

    pause() {
      fpInput = {
        forward: false,
        backward: false,
        strafeLeft: false,
        strafeRight: false,
        run: false,
      };
      pendingYaw = 0;
      loop.pause();
    },

    resume() {
      if (disposed) return;
      if (lastPhase === 'minigame') loop.run();
    },

    phase() {
      return lastPhase;
    },

    minigame() {
      return store.get().minigame?.game ?? null;
    },

    firstPerson() {
      return firstPersonActive;
    },

    setFirstPersonInput(input) {
      if (disposed) return;
      fpInput = input;
      if (lastPhase === 'exploration' && firstPersonActive && fpActive()) loop.run();
    },

    addLook(delta) {
      if (disposed || !Number.isFinite(delta)) return;
      pendingYaw += delta;
      if (lastPhase === 'exploration' && firstPersonActive) loop.run();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      loop.dispose();
    },
  };
}
