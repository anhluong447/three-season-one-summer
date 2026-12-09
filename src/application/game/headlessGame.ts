/**
 * Application facade for the headless engine.
 *
 * Exposes feature use cases as commands with typed outcomes and keeps a
 * settlement trace (pre/post state hash, ordered events, settlement steps, RNG
 * state). It mirrors the oracle adapter's command vocabulary so differential
 * tests can drive both implementations identically.
 */

import type { ContentCatalog } from '@domain/content/types';
import type { EventRecord } from '@domain/content/types';
import type { CommandOutcome, DialogueOptions, DialogueView, GameCue, SettlementStep, TraceEntry } from '@domain/game/types';
import type { GameStateData } from '@domain/session/state';
import type { GridDirection } from '@domain/world/coordinates';
import { GameEngine } from '@domain/game/engine';
import { createSaveMeta, type SaveMeta, type SaveSlot } from '@domain/save/codec';
import { SaveStore, type SaveListEntry, type StoragePort } from '../save/saveStore';

export interface HeadlessGameOptions {
  readonly now?: () => number;
  readonly autosave?: () => boolean;
  readonly capture?: () => string | null;
  readonly random?: () => number;
  /** When provided, save/load commands use this store's namespace. */
  readonly storage?: StoragePort;
  readonly maxSaveBytes?: number;
}

export type HeadlessCommand = { type: string; [key: string]: unknown };

export interface HeadlessSnapshot {
  state: GameStateData | null;
  rngState: number;
  dialogue: { id: string; graphId: string; nodeId: string | null; opts: Record<string, unknown> } | null;
  view: DialogueView | null;
  pending: { slots: number; goto: { map: string; spawn: string } | null; ending: string | null };
  location: GameStateData['location'];
  npc: Record<string, { map: string; anchor: string; x: number; y: number }>;
  settlement: SettlementStep[];
  eventLog: GameStateData['eventLog'];
  events: { type: string; payload: unknown }[];
  focus: { kind: string; id?: string; hotspotId?: string } | null;
  minigame: { game: string; state: string; finished: boolean } | null;
}

function stringProp(command: HeadlessCommand, key: string): string | undefined {
  const value = command[key];
  return typeof value === 'string' ? value : undefined;
}

function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

function isEventRecord(value: unknown): value is EventRecord {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as { id?: unknown }).id === 'string' &&
    typeof (value as { trigger?: unknown }).trigger === 'string' &&
    typeof (value as { dialogue?: unknown }).dialogue === 'string'
  );
}

function dialogueOptions(value: unknown): DialogueOptions | undefined {
  if (value === null || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const out: DialogueOptions = {};
  if (typeof record['heroine'] === 'string' || record['heroine'] === null) out.heroine = record['heroine'];
  if (typeof record['kind'] === 'string') out.kind = record['kind'];
  if (typeof record['slotCost'] === 'number') out.slotCost = record['slotCost'];
  if (typeof record['eventId'] === 'string') out.eventId = record['eventId'];
  if (typeof record['repeat'] === 'boolean') out.repeat = record['repeat'];
  if (typeof record['bg'] === 'string') out.bg = record['bg'];
  return out;
}

function isSaveSlot(value: unknown): value is SaveSlot {
  return value === 'auto' || value === 1 || value === 2 || value === 3;
}

function gridDirectionOf(value: unknown): GridDirection | null {
  return value === 'up' || value === 'down' || value === 'left' || value === 'right' ? value : null;
}

export class HeadlessGame {
  readonly engine: GameEngine;
  readonly traces: TraceEntry[] = [];
  private started = false;
  private disposed = false;
  private eventCursor = 0;
  private readonly store: SaveStore | null;
  private readonly now: () => number;

  constructor(catalog: ContentCatalog, options: HeadlessGameOptions = {}) {
    this.engine = new GameEngine(catalog, options);
    this.now = options.now ?? (() => 0);
    this.store =
      options.storage === undefined
        ? null
        : new SaveStore({
            storage: options.storage,
            heroineIds: catalog.heroineIds,
            // The store has no catalog; hand it the engine's own probe so a
            // listed or written slot is exactly one `applyLoadedState` accepts.
            validateState: (state) => {
              const failure = this.engine.validateLoadedState(state);
              if (failure === null) return null;
              if (failure === 'unknown-map') return 'unknown-map';
              return failure === 'invalid-location' ? 'blocked-location' : 'invalid-shape';
            },
            ...(options.maxSaveBytes === undefined ? {} : { maxBytes: options.maxSaveBytes }),
          });
  }

  dispatch(command: HeadlessCommand): unknown {
    if (this.disposed) throw new Error('HeadlessGame.dispose() was called');
    const preHash = this.started ? this.engine.stateHash() : 0;
    const eventStart = this.engine.traceEvents.length;
    const settlementStart = this.engine.lastSettle;
    let result: unknown;
    let accepted = true;
    let reason: string | undefined;
    try {
      result = this.execute(command);
      if (result === false) accepted = false;
      else if (result !== null && typeof result === 'object' && (result as { ok?: boolean }).ok === false) {
        accepted = false;
        const candidate = (result as { reason?: unknown }).reason;
        reason = typeof candidate === 'string' ? candidate : undefined;
      }
    } catch (error) {
      accepted = false;
      reason = error instanceof Error ? error.message : String(error);
    }
    const events = this.engine.traceEvents.slice(eventStart).map((entry) => entry.type);
    const postHash = this.started ? this.engine.stateHash() : 0;
    const settlement = this.engine.lastSettle === settlementStart ? [] : this.engine.lastSettle.map((step) => step);
    const autosaved = settlement.some((step) => step.type === 'autosave');
    const autosaveResult = this.engine.lastAutosaveOk;
    this.traces.push({
      action: command.type,
      accepted,
      ...(reason !== undefined ? { reason } : {}),
      preHash,
      postHash,
      events,
      settlement,
      rngState: this.engine.state.rng.state,
      ...(autosaved ? { saveAttempt: { slot: 'auto', ok: autosaveResult === true } } : {}),
    });
    return result;
  }

  private execute(command: HeadlessCommand): unknown {
    switch (command.type) {
      case 'newGame': {
        const seed = numberOf(command['seed']);
        this.engine.newGame(stringProp(command, 'name'), seed);
        this.started = true;
        return undefined;
      }
      case 'mainNewGame': {
        const outcome = this.engine.startGame(stringProp(command, 'name'));
        this.started = true;
        return outcome.accepted;
      }
      case 'locale':
        this.engine.catalog.localization.setLang(stringProp(command, 'lang') ?? 'en');
        return undefined;
      case 'advance':
        this.engine.dialogue.advance();
        return undefined;
      case 'choose':
        this.engine.dialogue.choose(numberOf(command['index']) ?? 0);
        return undefined;
      case 'resolveMinigame':
        this.engine.dialogue.resolveMinigame(numberOf(command['tier']) ?? 0);
        return undefined;
      case 'abort':
        this.engine.dialogue.abort();
        return undefined;
      case 'dialogue': {
        const id = stringProp(command, 'id');
        if (!id) return false;
        const options = command['opts'];
        return !!this.engine.dialogue.start(id, dialogueOptions(options));
      }
      case 'talk':
        return this.engine.startTalk(stringProp(command, 'heroine') ?? '');
      case 'gift':
        return this.engine.giveGift(stringProp(command, 'heroine') ?? '', stringProp(command, 'item') ?? '');
      case 'outing': {
        const heroine = stringProp(command, 'heroine') ?? '';
        const id = stringProp(command, 'id') ?? '';
        const outing = (this.engine.catalog.characters[heroine]?.outings ?? []).find((entry) => entry.id === id);
        return outing ? this.engine.startOuting(heroine, outing) : false;
      }
      case 'activity':
        return this.engine.doActivity(stringProp(command, 'id') ?? '');
      case 'buy':
        return this.engine.buy(stringProp(command, 'shop') ?? '', stringProp(command, 'item') ?? '');
      case 'rest':
        return this.engine.rest();
      case 'sleep':
        return this.engine.sleep();
      case 'event': {
        const id = stringProp(command, 'id') ?? '';
        const event = this.engine.catalog.eventsById[id];
        return event ? this.engine.startEvent(event) : false;
      }
      case 'beginForced': {
        const step = command['step'];
        if (!step || typeof step !== 'object') return false;
        const record = step as { event?: unknown; teleport?: unknown };
        if (!isEventRecord(record.event)) return false;
        return this.engine.beginForced({ event: record.event, teleport: record.teleport });
      }
      case 'placeAt':
        this.engine.placeAt(stringProp(command, 'map') ?? '', stringProp(command, 'spawn') ?? 'default');
        return undefined;
      case 'enterMap':
        return this.engine.enterMap(stringProp(command, 'map') ?? '', stringProp(command, 'spawn') ?? 'default');
      case 'frame':
        return this.engine.frame(numberOf(command['dt']) ?? 0.05, gridDirectionOf(command['dir']));
      case 'frameFirstPerson':
        return this.engine.frameFirstPerson(numberOf(command['dt']) ?? 0.05, {
          forward: command['forward'] === true,
          backward: command['backward'] === true,
          strafeLeft: command['strafeLeft'] === true,
          strafeRight: command['strafeRight'] === true,
          run: command['run'] === true,
          yawDelta: numberOf(command['yawDelta']) ?? 0,
        });
      case 'setFirstPerson':
        this.engine.setFirstPerson(command['active'] === true);
        return undefined;
      case 'interact':
        return this.focusDescriptor();
      case 'photo':
        return this.engine.snapPhoto(command['allowed'] !== false);
      case 'removePhoto':
        return this.engine.removePhoto(stringProp(command, 'id') ?? '');
      case 'minigameBegin':
        return this.engine.beginMinigame();
      case 'minigamePress':
        this.engine.minigamePress(numberOf(command['value']), numberOf(command['at']));
        return this.minigameDescriptor();
      case 'minigameTick':
        this.engine.minigameUpdate(numberOf(command['dt']) ?? 0.05);
        return this.minigameDescriptor();
      case 'minigameSkip':
        this.engine.minigameSkip();
        return this.minigameDescriptor();
      case 'save':
        return this.saveToSlot(command['slot']);
      case 'load':
        return this.loadFromSlot(command['slot']);
      case 'mainLoad':
        return this.mainLoadSlot(command['slot']);
      case 'listSaves':
        return this.store === null ? [] : this.store.list();
      case 'removeSave': {
        const slot = command['slot'];
        if (this.store === null || !isSaveSlot(slot)) return false;
        return this.store.remove(slot).ok;
      }
      case 'exportSave': {
        const slot = command['slot'];
        if (this.store === null || !isSaveSlot(slot)) return null;
        return this.store.exportPayload(slot);
      }
      case 'importSave': {
        if (this.store === null) return false;
        const payload = command['payload'];
        if (typeof payload !== 'string') return false;
        // Portable import is stricter than the permissive legacy reader: a raw
        // state with no day/version/location is not a save, it is an empty
        // object that migration would turn into a default playthrough.
        let rawState: unknown;
        try {
          const parsed: unknown = JSON.parse(payload);
          rawState =
            parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
              ? (parsed as Record<string, unknown>)['state']
              : null;
        } catch {
          return false;
        }
        if (rawState === null || typeof rawState !== 'object' || Array.isArray(rawState)) {
          return false;
        }
        const state = rawState as Record<string, unknown>;
        if (state['day'] === undefined && state['version'] === undefined && state['location'] === undefined) {
          return false;
        }
        const imported = this.store.importPayload(payload);
        if (!imported.ok) return false;
        return this.engine.applyLoadedState(imported.state) === null;
      }
      case 'startGame':
        return this.engine.startGame(stringProp(command, 'name')).accepted;
      case 'promiseAttendance':
        return this.engine.startPromiseAttendance(stringProp(command, 'id') ?? '');
      case 'serialize':
        return this.engine.state.serialize();
      case 'deserialize':
        this.engine.state.deserialize(command['state']);
        this.engine.refreshNpcs();
        return undefined;
      default:
        throw new Error(`Unknown command: ${command.type}`);
    }
  }

  /** Read-only slot listing for the save/load and Continue surfaces. */
  listSaves(): readonly SaveListEntry[] {
    if (this.disposed || this.store === null) return Object.freeze([]);
    return Object.freeze(this.store.list());
  }

  /** Newest playable save by metadata; the legacy Continue rule. */
  latestSave(): SaveListEntry | null {
    if (this.disposed || this.store === null) return null;
    let latest: SaveListEntry | null = null;
    for (const entry of this.store.list()) {
      if (!entry.exists) continue;
      if (
        latest === null ||
        (entry.meta?.savedAt ?? 0) > (latest.meta?.savedAt ?? 0)
      ) {
        latest = entry;
      }
    }
    return latest;
  }

  /** Abort dialogue without settlement and leave the world frozen. */
  leaveToTitle(): void {
    if (this.disposed) return;
    this.engine.leaveToTitle();
  }

  private meta(): SaveMeta {
    const state = this.engine.state;
    const map = this.engine.catalog.maps[state.location.map];
    return createSaveMeta({
      savedAt: this.now(),
      name: state.playerName,
      day: state.day,
      slot: state.slot,
      place: map ? this.engine.catalog.t(map, 'name') : state.location.map,
      hearts: this.engine.catalog.heroineIds.map((heroine) => this.engine.affection.hearts(heroine)),
    });
  }

  private saveToSlot(value: unknown): boolean {
    if (this.store === null || !isSaveSlot(value)) return false;
    return this.store.save(value, this.engine.state.serialize(), this.meta()).ok;
  }

  private loadFromSlot(value: unknown): boolean {
    if (this.store === null || !isSaveSlot(value)) return false;
    const loaded = this.store.load(value);
    if (!loaded.ok) return false;
    return this.engine.applyLoadedState(loaded.state) === null;
  }

  private mainLoadSlot(value: unknown): boolean {
    if (this.store === null || !isSaveSlot(value)) return false;
    const loaded = this.store.load(value);
    if (!loaded.ok) return false;
    return this.engine.loadGame(loaded.state);
  }

  private focusDescriptor(): { kind: string; id?: string; hotspotId?: string } | null {
    const focus = this.engine.world.interact();
    if (focus === null) return null;
    if (focus.kind === 'hotspot') return { kind: 'hotspot', hotspotId: focus.hotspot.id };
    return { kind: focus.kind, id: focus.id };
  }

  private minigameDescriptor(): { game: string; state: string; finished: boolean } | null {
    const active = this.engine.minigame;
    if (active !== null) return { game: active.game, state: active.state, finished: active.finished };
    const last = this.engine.lastMinigameResult;
    return last === null ? null : { game: last.game, state: 'finished', finished: true };
  }

  snapshot(): HeadlessSnapshot {
    if (this.disposed) throw new Error('HeadlessGame.dispose() was called');
    return {
      state: this.started ? this.engine.state.serialize() : null,
      rngState: this.engine.state.rng.state,
      dialogue: this.engine.dialogue.snapshotSession(),
      view: this.engine.dialogue.view,
      pending: {
        slots: this.engine.pending.slots,
        goto: this.engine.pending.goto ? { ...this.engine.pending.goto } : null,
        ending: this.engine.pending.ending,
      },
      location: { ...this.engine.state.location },
      npc: JSON.parse(JSON.stringify(this.engine.locations)) as HeadlessSnapshot['npc'],
      settlement: this.engine.lastSettle.map((step) => step),
      eventLog: JSON.parse(JSON.stringify(this.engine.state.eventLog)) as GameStateData['eventLog'],
      events: this.engine.traceEvents,
      focus: this.focusDescriptor(),
      minigame: this.minigameDescriptor(),
    };
  }

  getView(): DialogueView | null {
    return this.engine.dialogue.view;
  }

  getWarnings(): string[] {
    return [...this.engine.warnings];
  }

  drainCues(): GameCue[] {
    return this.engine.drainCues();
  }

  drainEvents(): { type: string; payload: unknown }[] {
    const drained = this.engine.traceEvents.slice(this.eventCursor);
    this.eventCursor = this.engine.traceEvents.length;
    return drained;
  }

  getState(): GameStateData {
    return this.engine.state.serialize();
  }

  dispose(): void {
    if (this.disposed) return;
    this.engine.dialogue.abort();
    this.disposed = true;
  }
}

export type { CommandOutcome };
