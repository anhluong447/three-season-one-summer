/**
 * New-engine runtime for the application session (`GameSession`).
 *
 * One `HeadlessGame` is the only writer and is held in an ECMAScript private
 * field: no reflection path returns the mutable engine, so views must use the
 * session snapshot or the frozen `projection()`. There is no second state
 * mirror and no direct mutation path for presentation.
 */

import type {
  ApplicationEffect,
  CommandRejectionCode,
  GameCommand,
  GameEvent,
  GameStateData,
  GridLocation,
  InteractionMenu,
  InteractionTarget,
  SaveSlot,
  SessionPhase,
} from '../../domain/session/contracts';
import {
  GRID_DIRECTIONS,
  commandAllowedInPhase,
  isGameCommandType,
} from '../../domain/session/contracts';
import { inPickupRange } from '../../domain/world/collect';
import type { ContentCatalog, MapAmbient } from '../../domain/content/types';
import type {
  DialogueProjection,
  EndingProjection,
  MenusProjection,
  MinigameProjection,
  RuntimeCommandOutcome,
  RuntimeProjection,
  RuntimeSnapshot,
  ShopProjection,
  WorldActorProjection,
  WorldCollectibleProjection,
  WorldFocusProjection,
  WorldProjection,
} from '../ports/runtime';
import { HeadlessGame } from './headlessGame';
import type { SaveListEntry, StoragePort } from '../save/saveStore';

export interface EngineRuntimeOptions {
  readonly catalog: ContentCatalog;
  readonly now?: () => number;
  readonly autosave?: () => boolean;
  readonly capture?: () => string | null;
  readonly random?: () => number;
  readonly storage?: StoragePort;
}

interface Acceptance {
  readonly accepted: boolean;
  readonly reason?: CommandRejectionCode;
}

interface AuxProjection {
  readonly mapId: string;
  readonly actors: readonly WorldActorProjection[];
  readonly collectibles: readonly WorldCollectibleProjection[];
  readonly menus: MenusProjection;
  readonly ending: EndingProjection | null;
}

const EMPTY_EVENTS: readonly GameEvent[] = Object.freeze([]);
const EMPTY_EFFECTS: readonly ApplicationEffect[] = Object.freeze([]);

function isContractState(value: unknown): value is GameStateData {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const location = record['location'];
  if (location === null || typeof location !== 'object') return false;
  const place = location as Record<string, unknown>;
  return (
    typeof record['version'] === 'number' &&
    typeof record['playerName'] === 'string' &&
    typeof record['day'] === 'number' &&
    typeof record['slot'] === 'number' &&
    record['slot'] >= 0 &&
    record['slot'] <= 3 &&
    typeof record['money'] === 'number' &&
    typeof record['stats'] === 'object' &&
    typeof record['affection'] === 'object' &&
    typeof record['journal'] === 'object' &&
    typeof record['flags'] === 'object' &&
    typeof place['map'] === 'string' &&
    typeof place['x'] === 'number' &&
    typeof place['y'] === 'number'
  );
}

function accepted(): Acceptance {
  return { accepted: true };
}

function refused(reason: CommandRejectionCode): Acceptance {
  return { accepted: false, reason };
}

/**
 * Trade/gift/save-style outcome from the engine: `{ ok, reason }`. The reason
 * vocabulary is the legacy one (`money`, `none`, `already`, `unknown`).
 */
function tradeOutcome(value: unknown): Acceptance {
  if (value !== null && typeof value === 'object') {
    const record = value as { ok?: unknown; reason?: unknown };
    if (record.ok === true) return accepted();
    if (record.reason === 'money') return refused('not-enough-money');
    if (record.reason === 'none') return refused('no-such-item');
    if (record.reason === 'already') return refused('already-gifted');
  }
  return refused('invalid-payload');
}

function isSaveSlotValue(value: unknown): value is SaveSlot {
  return value === 'auto' || value === 1 || value === 2 || value === 3;
}

function isGridDirection(value: unknown): value is GridLocation['dir'] {
  return GRID_DIRECTIONS.some((direction) => direction === value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** A malformed command object must be rejected, never thrown on. */
function isCommandRecord(value: unknown): value is GameCommand {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  return isGameCommandType((value as Record<string, unknown>)['type']);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** First-person frame payload; every field is required and typed. */
function isFirstPersonInput(command: GameCommand): boolean {
  if (command.type !== 'moveFirstPerson') return false;
  return (
    isFiniteNumber(command.dt) &&
    command.dt >= 0 &&
    typeof command.forward === 'boolean' &&
    typeof command.backward === 'boolean' &&
    typeof command.strafeLeft === 'boolean' &&
    typeof command.strafeRight === 'boolean' &&
    typeof command.run === 'boolean' &&
    isFiniteNumber(command.yawDelta)
  );
}

function photoIdOf(value: unknown): string | null {
  if (value === null || typeof value !== 'object') return null;
  const id = (value as { id?: unknown }).id;
  return typeof id === 'string' ? id : null;
}

/** Plain-data copy; projections never alias engine objects. */
function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) out.push(cloneValue(item));
    return out as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      out[key] = cloneValue((value as Record<string, unknown>)[key]);
    }
    return out as T;
  }
  return value;
}

function deepFreeze<T>(value: T): T {
  if (Array.isArray(value)) {
    for (const item of value) deepFreeze(item);
    Object.freeze(value);
    return value;
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) deepFreeze(record[key]);
    Object.freeze(value);
  }
  return value;
}

export class EngineRuntime {
  /** ECMAScript private: no public or reflective access to the mutable game. */
  readonly #game: HeadlessGame;
  /** Transient authored menu opened by the last accepted interaction. */
  #menu: InteractionMenu | null = null;
  /**
   * State-derived projection data that changes only on an accepted command.
   * First-person frames reuse it instead of re-evaluating every activity,
   * shop and collectible condition at 60fps.
   */
  #aux: AuxProjection | null = null;
  /** A playthrough exists (title only hides it; state is kept, as legacy does). */
  #started = false;
  /** The player is on the title screen while `#started` still holds state. */
  #title = false;
  /** Slot `continueGame` loaded, so the event can name it. */
  #continuedSlot: SaveSlot | null = null;
  #disposed = false;

  constructor(options: EngineRuntimeOptions) {
    this.#game = new HeadlessGame(options.catalog, {
      ...(options.now === undefined ? {} : { now: options.now }),
      ...(options.autosave === undefined ? {} : { autosave: options.autosave }),
      ...(options.capture === undefined ? {} : { capture: options.capture }),
      ...(options.random === undefined ? {} : { random: options.random }),
      ...(options.storage === undefined ? {} : { storage: options.storage }),
    });
  }

  private phase(): SessionPhase {
    if (!this.#started || this.#title) return 'title';
    const engine = this.#game.engine;
    if (engine.state.ending !== null) return 'ending';
    if (engine.minigame !== null) return 'minigame';
    const view = engine.dialogue.view;
    if (view?.type === 'minigame') return 'minigame';
    if (engine.dialogue.active) return 'dialogue';
    return 'exploration';
  }

  snapshot(): RuntimeSnapshot | null {
    if (!this.#started || this.#title) return null;
    const state = this.#game.getState();
    return isContractState(state) ? { phase: this.phase(), state } : null;
  }

  projection(): RuntimeProjection | null {
    if (this.#disposed || !this.#started || this.#title) return null;
    const aux = this.auxProjection();
    return deepFreeze({
      dialogue: this.dialogueProjection(),
      world: this.worldProjection(aux),
      minigame: this.minigameProjection(),
      menus: aux.menus,
      ending: aux.ending,
    });
  }

  /** Read-only save-slot listing; the title/load/save surface reads this. */
  listSaves(): readonly SaveListEntry[] {
    if (this.#disposed) return Object.freeze([]);
    return this.#game.listSaves();
  }

  /** Newest playable save by `meta.savedAt`, or null when no slot exists. */
  latestSave(): SaveListEntry | null {
    if (this.#disposed) return null;
    return this.#game.latestSave();
  }

  /**
   * Portable save JSON for one slot. Read-only: the native record is preferred,
   * the untouched legacy copy is the fallback, and a tombstoned or empty slot
   * exports null.
   */
  exportSave(slot: SaveSlot): string | null {
    if (this.#disposed) return null;
    return this.#game.dispatch({ type: 'exportSave', slot }) as string | null;
  }

  /**
   * Day-rollover autosave. The engine invokes this from its settlement loop, so
   * it writes through the same `save` command the player uses: one writer and
   * one save path, with no second serialization in presentation.
   */
  autosaveSlot(): boolean {
    if (this.#disposed || !this.#started) return false;
    return this.#game.dispatch({ type: 'save', slot: 'auto' }) === true;
  }

  dispatch(command: GameCommand): RuntimeCommandOutcome {
    if (this.#disposed) return this.refusedOutcome('disposed');
    if (!isCommandRecord(command)) return this.refusedOutcome('invalid-payload');
    const previousMenu = this.#menu;
    this.#menu = null;
    const phaseRejection = this.phaseRejection(command);
    if (phaseRejection !== null) {
      // A rejected command must not close an authored menu: the player still
      // owns the picker it came from.
      this.#menu = previousMenu;
      return this.refusedOutcome(phaseRejection);
    }

    const traceStart = this.#game.engine.traceEvents.length;
    let acceptance: Acceptance;
    try {
      acceptance = this.apply(command);
      if (acceptance.accepted) {
        // Every accepted command may change map, flags, money or menus.
        this.#aux = null;
        this.beginAuthoredMinigame();
      }
    } catch {
      this.#menu = previousMenu;
      return this.refusedOutcome('runtime-error');
    }
    if (!acceptance.accepted) {
      this.#menu = previousMenu;
      return this.refusedOutcome(acceptance.reason ?? 'invalid-payload');
    }

    const events = this.collectEvents(traceStart, command);
    const effects = this.collectEffects(traceStart);
    for (const event of events) deepFreeze(event);
    for (const effect of effects) deepFreeze(effect);
    return Object.freeze({
      accepted: true as const,
      reason: null,
      events: Object.freeze(events),
      effects: Object.freeze(effects),
    });
  }

  /**
   * The session is the only authority, but a caller may retain this runtime
   * port. Mirroring the shared phase table here means that direct dispatch
   * cannot turn an out-of-phase command (for example an activity during the
   * intro) into a state, RNG or storage write.
   */
  private phaseRejection(command: GameCommand): CommandRejectionCode | null {
    if (command.type === 'start') {
      if (!this.#started || this.#title) return null;
      return this.phase() === 'ending' ? null : 'already-started';
    }
    if (command.type === 'returnToTitle') {
      return !this.#started || this.#title ? 'wrong-phase' : null;
    }
    if (command.type === 'continueGame') {
      if (!this.#started || this.#title) return null;
      return this.phase() === 'ending' ? null : 'wrong-phase';
    }
    if (!this.#started || this.#title) {
      return command.type === 'load' ||
        command.type === 'deleteSave' ||
        command.type === 'importSave'
        ? null
        : 'not-started';
    }
    const phase = this.phase();
    if (phase === 'ending') {
      return command.type === 'load' || command.type === 'deleteSave' ? null : 'ended';
    }
    return commandAllowedInPhase(phase, command.type) ? null : 'wrong-phase';
  }

  /**
   * Instantiating the authored machine is part of accepting the dialogue node
   * that requests it. `GameEngine.beginMinigame` commits either a machine or a
   * neutral settlement, so this step cannot leave the accepted command half
   * applied. Without it, tier and rewards would come from presentation instead
   * of the existing five rule machines.
   */
  private beginAuthoredMinigame(): void {
    const engine = this.#game.engine;
    if (engine.minigame !== null) return;
    if (engine.dialogue.view?.type !== 'minigame') return;
    this.#game.dispatch({ type: 'minigameBegin' });
  }

  private refusedOutcome(reason: CommandRejectionCode): RuntimeCommandOutcome {
    return Object.freeze({
      accepted: false as const,
      reason,
      events: EMPTY_EVENTS,
      effects: EMPTY_EFFECTS,
    });
  }

  /**
   * Validate, then write. Every rejection returns before the engine is touched,
   * so rejected commands consume no randomness, change no state and write no
   * save slot.
   */
  private apply(command: GameCommand): Acceptance {
    const game = this.#game;
    const engine = game.engine;
    switch (command.type) {
      case 'start': {
        if (this.#started && !this.#title && this.phase() !== 'ending') {
          return refused('already-started');
        }
        if (engine.dialogue.active) return refused('already-started');
        if (typeof command.playerName !== 'string') return refused('invalid-payload');
        if (typeof command.seed !== 'number' || !Number.isFinite(command.seed)) {
          return refused('invalid-payload');
        }
        const result = game.dispatch({
          type: 'mainNewGame',
          name: command.playerName,
          seed: command.seed,
        });
        if (result !== true) return refused('invalid-state');
        this.#started = true;
        this.#title = false;
        return accepted();
      }
      case 'load': {
        if (!isSaveSlotValue(command.slot)) return refused('invalid-payload');
        if (this.#started && this.phase() === 'dialogue') return refused('wrong-phase');
        if (this.#started && this.phase() === 'minigame') return refused('wrong-phase');
        const loaded = game.dispatch({ type: 'mainLoad', slot: command.slot });
        if (loaded !== true) return refused('load-failed');
        this.#started = true;
        this.#title = false;
        return accepted();
      }
      case 'continueGame': {
        const latest = game.latestSave();
        if (latest === null) return refused('load-failed');
        const loaded = game.dispatch({ type: 'mainLoad', slot: latest.slot });
        if (loaded !== true) return refused('load-failed');
        this.#started = true;
        this.#title = false;
        this.#continuedSlot = latest.slot;
        return accepted();
      }
      case 'returnToTitle': {
        // Abort without settlement, keep state and saves, freeze the world.
        game.leaveToTitle();
        this.#title = true;
        return accepted();
      }
      case 'advanceDialogue': {
        const view = engine.dialogue.view;
        if (view === null || view.type !== 'line') return refused('wrong-phase');
        game.dispatch({ type: 'advance' });
        return accepted();
      }
      case 'choose': {
        const view = engine.dialogue.view;
        if (view === null || view.type !== 'choice') return refused('wrong-phase');
        if (!Number.isInteger(command.optionIndex) || command.optionIndex < 0) {
          return refused('invalid-option');
        }
        const choice = view.choices.find((entry) => entry.index === command.optionIndex);
        if (choice === undefined || !choice.enabled) return refused('invalid-option');
        game.dispatch({ type: 'choose', index: command.optionIndex });
        return accepted();
      }
      case 'talk': {
        if (!isNonEmptyString(command.heroineId)) return refused('invalid-payload');
        if (engine.catalog.characters[command.heroineId] === undefined) {
          return refused('unknown-heroine');
        }
        if (!engine.isPresent(command.heroineId)) return refused('not-present');
        const result = game.dispatch({ type: 'talk', heroine: command.heroineId });
        return result === false ? refused('invalid-state') : accepted();
      }
      case 'gift': {
        if (!isNonEmptyString(command.heroineId)) return refused('invalid-payload');
        if (!isNonEmptyString(command.itemId)) return refused('invalid-payload');
        if (engine.catalog.characters[command.heroineId] === undefined) {
          return refused('unknown-heroine');
        }
        if (engine.catalog.items[command.itemId] === undefined) return refused('unknown-item');
        if (!engine.isPresent(command.heroineId)) return refused('not-present');
        return tradeOutcome(
          game.dispatch({
            type: 'gift',
            heroine: command.heroineId,
            item: command.itemId,
          }),
        );
      }
      case 'outing': {
        if (!isNonEmptyString(command.heroineId)) return refused('invalid-payload');
        if (!isNonEmptyString(command.outingId)) return refused('invalid-payload');
        const character = engine.catalog.characters[command.heroineId];
        if (character === undefined) return refused('unknown-heroine');
        const outing = (character.outings ?? []).find((entry) => entry.id === command.outingId);
        if (outing === undefined) return refused('unknown-outing');
        // The authored menu gate (slot, condition, money, cooldown) is the only
        // authority; `startOuting` itself does not re-check it.
        const status = engine
          .outings(command.heroineId)
          .find((entry) => entry.outing.id === command.outingId);
        if (status === undefined) return refused('unknown-outing');
        if (!status.enabled) {
          if (status.reason === 'ui.reasonTime') return refused('wrong-phase');
          if (status.reason === 'ui.reasonMoney') return refused('not-enough-money');
          return refused('invalid-state');
        }
        const result = game.dispatch({
          type: 'outing',
          heroine: command.heroineId,
          id: command.outingId,
        });
        return result === false ? refused('invalid-state') : accepted();
      }
      case 'event': {
        if (!isNonEmptyString(command.heroineId)) return refused('invalid-payload');
        if (!isNonEmptyString(command.eventId)) return refused('invalid-payload');
        if (engine.catalog.characters[command.heroineId] === undefined) {
          return refused('unknown-heroine');
        }
        const event = engine.catalog.eventsById[command.eventId];
        if (event === undefined) return refused('unknown-event');
        if (
          (event.trigger !== 'menu' && event.trigger !== 'enter') ||
          event.heroine !== command.heroineId
        ) {
          return refused('unknown-event');
        }
        if (!engine.isPresent(command.heroineId)) return refused('not-present');
        if (event.trigger === 'enter') {
          const present = engine.presentHeroines(engine.state.location.map);
          if (!engine.events.canRun(event, present)) return refused('invalid-state');
          return engine.startEvent(event) ? accepted() : refused('invalid-state');
        }
        return engine.startSpecialEvent(command.heroineId, command.eventId)
          ? accepted()
          : refused('invalid-state');
      }
      case 'npcChat':
      case 'npcGossip': {
        if (!isNonEmptyString(command.villagerId)) return refused('invalid-payload');
        if (engine.catalog.villagers.members[command.villagerId] === undefined) {
          return refused('unknown-villager');
        }
        if (this.ambientOnCurrentMap(command.villagerId) === null) return refused('not-present');
        const started =
          command.type === 'npcChat'
            ? engine.startNpcChat(command.villagerId)
            : engine.startNpcGossip(command.villagerId);
        return started ? accepted() : refused('invalid-state');
      }
      case 'npcGift': {
        if (!isNonEmptyString(command.villagerId)) return refused('invalid-payload');
        if (!isNonEmptyString(command.itemId)) return refused('invalid-payload');
        if (engine.catalog.villagers.members[command.villagerId] === undefined) {
          return refused('unknown-villager');
        }
        if (engine.catalog.items[command.itemId] === undefined) return refused('unknown-item');
        if (this.ambientOnCurrentMap(command.villagerId) === null) return refused('not-present');
        if (!engine.npcCanGift(command.villagerId)) return refused('already-gifted');
        if ((engine.state.inventory[command.itemId] ?? 0) < 1) return refused('no-such-item');
        return engine.startNpcGift(command.villagerId, command.itemId)
          ? accepted()
          : refused('invalid-state');
      }
      case 'npcFavor': {
        if (!isNonEmptyString(command.villagerId)) return refused('invalid-payload');
        if (command.action !== 'ask' && command.action !== 'deliver') {
          return refused('invalid-payload');
        }
        if (engine.catalog.villagers.members[command.villagerId] === undefined) {
          return refused('unknown-villager');
        }
        if (this.ambientOnCurrentMap(command.villagerId) === null) return refused('not-present');
        return engine.startNpcFavor(command.villagerId, command.action)
          ? accepted()
          : refused('invalid-state');
      }
      case 'activity': {
        if (!isNonEmptyString(command.activityId)) return refused('invalid-payload');
        if (engine.catalog.activities[command.activityId] === undefined) {
          return refused('unknown-activity');
        }
        const status = engine.activityState(command.activityId);
        if (!status.enabled) {
          if (status.reason === 'ui.reasonTime') return refused('wrong-phase');
          if (status.reason === 'ui.reasonMoney') return refused('not-enough-money');
          return refused('invalid-state');
        }
        const result = game.dispatch({ type: 'activity', id: command.activityId });
        return result === false ? refused('invalid-state') : accepted();
      }
      case 'buy': {
        if (!isNonEmptyString(command.shopId)) return refused('invalid-payload');
        if (!isNonEmptyString(command.itemId)) return refused('invalid-payload');
        const shop = engine.catalog.shops[command.shopId];
        if (shop === undefined) return refused('unknown-shop');
        if (engine.catalog.items[command.itemId] === undefined) return refused('unknown-item');
        if ((shop.stock ?? []).indexOf(command.itemId) < 0) return refused('unknown-item');
        return tradeOutcome(
          game.dispatch({ type: 'buy', shop: command.shopId, item: command.itemId }),
        );
      }
      case 'rest': {
        const result = game.dispatch({ type: 'rest' });
        return result === false ? refused('wrong-phase') : accepted();
      }
      case 'sleep': {
        if (!engine.canSleep()) return refused('wrong-phase');
        const result = game.dispatch({ type: 'sleep' });
        return result === false ? refused('wrong-phase') : accepted();
      }
      case 'enter': {
        if (!isNonEmptyString(command.mapId)) return refused('invalid-payload');
        if (!isNonEmptyString(command.spawn)) return refused('invalid-payload');
        const target = engine.catalog.maps[command.mapId];
        if (target === undefined) return refused('unknown-map');
        if (target.spawns?.[command.spawn] === undefined) return refused('unknown-map');
        const from = engine.world.mapId ?? engine.state.location.map;
        const transitions = engine.catalog.maps[from]?.transitions ?? [];
        const open = transitions.some(
          (transition) =>
            transition.to === command.mapId &&
            transition.spawn === command.spawn &&
            (transition.cond === undefined || engine.checkCondition(transition.cond)),
        );
        if (!open) return refused('unreachable-map');
        const result = game.dispatch({
          type: 'enterMap',
          map: command.mapId,
          spawn: command.spawn,
        });
        return result === false ? refused('unreachable-map') : accepted();
      }
      case 'move':
        if (typeof command.dt !== 'number' || !Number.isFinite(command.dt) || command.dt < 0) {
          return refused('invalid-payload');
        }
        if (command.direction !== null && !isGridDirection(command.direction)) {
          return refused('invalid-payload');
        }
        game.dispatch({ type: 'frame', dt: command.dt, dir: command.direction });
        return accepted();
      case 'moveFirstPerson': {
        if (!isFirstPersonInput(command)) return refused('invalid-payload');
        game.dispatch({
          type: 'frameFirstPerson',
          dt: command.dt,
          forward: command.forward,
          backward: command.backward,
          strafeLeft: command.strafeLeft,
          strafeRight: command.strafeRight,
          run: command.run,
          yawDelta: command.yawDelta,
        });
        return accepted();
      }
      case 'setFirstPerson': {
        if (typeof command.active !== 'boolean') return refused('invalid-payload');
        game.dispatch({ type: 'setFirstPerson', active: command.active });
        return accepted();
      }
      case 'interact':
        return this.interact(command.target);
      case 'attendAppointment': {
        if (!isNonEmptyString(command.promiseId)) return refused('invalid-payload');
        const availability = engine.appointmentState(command.promiseId);
        if (availability === null) return refused('unknown-promise');
        if (!availability.enabled) {
          if (availability.reason === 'ui.reasonTime') return refused('not-due');
          return refused('invalid-state');
        }
        // Read-only preflight above; the same gate runs once more inside the
        // engine before it moves the player or starts the authored event.
        return engine.startPromiseAttendance(command.promiseId)
          ? accepted()
          : refused('invalid-state');
      }
      case 'minigameInput': {
        if (command.value !== undefined) {
          if (typeof command.value !== 'number' || !Number.isFinite(command.value)) {
            return refused('invalid-payload');
          }
        }
        if (command.at !== undefined) {
          if (
            typeof command.at !== 'number' ||
            !Number.isFinite(command.at) ||
            command.at < 0
          ) {
            return refused('invalid-payload');
          }
        }
        const machine = engine.minigame;
        if (machine === null) return refused('wrong-phase');
        // A quiz index or piano lane the authored machine cannot consume is a
        // payload error, not a silent no-op or a state mutation.
        if (!machine.validPress(command.value)) return refused('invalid-payload');
        game.dispatch({ type: 'minigamePress', value: command.value, at: command.at });
        return accepted();
      }
      case 'minigameTick': {
        if (typeof command.dt !== 'number' || !Number.isFinite(command.dt) || command.dt < 0) {
          return refused('invalid-payload');
        }
        if (engine.minigame === null) return refused('wrong-phase');
        game.dispatch({ type: 'minigameTick', dt: command.dt });
        return accepted();
      }
      case 'minigameSkip': {
        if (engine.minigame === null) return refused('wrong-phase');
        game.dispatch({ type: 'minigameSkip' });
        return accepted();
      }
      case 'collectible': {
        if (!isNonEmptyString(command.collectibleId)) return refused('invalid-payload');
        const service = engine.collect;
        if (service.item(command.collectibleId) === undefined) {
          return refused('unknown-collectible');
        }
        const state = engine.state;
        if (service.has({ collected: state.collected, flags: state.flags }, command.collectibleId)) {
          return refused('already-collected');
        }
        const mapId = engine.world.mapId ?? state.location.map;
        const visible = service.visible(
          { collected: state.collected, flags: state.flags },
          mapId,
          (condition) => engine.checkCondition(condition),
        );
        const item = visible.find((entry) => entry.id === command.collectibleId);
        if (item === undefined) return refused('not-present');
        // The authored map position is authoritative: a visible item on the
        // other side of the map is not in pickup range.
        const center = engine.firstPerson
          ? { x: engine.world.fp.x, y: engine.world.fp.z }
          : engine.world.center();
        if (!inPickupRange(item, center, engine.firstPerson)) return refused('not-present');
        const pickup = service.pickup(
          { collected: state.collected, flags: state.flags },
          item,
          state.day,
          state.slot,
        );
        if (!pickup.accepted) return refused('invalid-state');
        for (const reward of pickup.rewards) engine.runEffects(reward.effects);
        if (pickup.completedSetBonus) engine.addMoney(100);
        return accepted();
      }
      case 'photo': {
        const captured = game.dispatch({ type: 'photo' });
        return captured === true ? accepted() : refused('invalid-state');
      }
      case 'removePhoto': {
        if (!isNonEmptyString(command.photoId)) return refused('invalid-payload');
        const exists = engine.state.photos.some(
          (photo) => photoIdOf(photo) === command.photoId,
        );
        if (!exists) return refused('unknown-photo');
        const removed = game.dispatch({ type: 'removePhoto', id: command.photoId });
        return removed === true ? accepted() : refused('unknown-photo');
      }
      case 'save': {
        if (!isSaveSlotValue(command.slot)) return refused('invalid-payload');
        const saved = game.dispatch({ type: 'save', slot: command.slot });
        return saved === true ? accepted() : refused('save-failed');
      }
      case 'deleteSave': {
        if (!isSaveSlotValue(command.slot)) return refused('invalid-payload');
        // The store hides the slot with a native tombstone; legacy bytes stay.
        const removed = game.dispatch({ type: 'removeSave', slot: command.slot });
        return removed === true ? accepted() : refused('save-failed');
      }
      case 'importSave': {
        if (!isNonEmptyString(command.payload)) return refused('invalid-payload');
        // Bound the text before the codec sees it; the store still enforces
        // its byte/depth/shape limits and the engine probes the destination.
        if (command.payload.length > 4_000_000) return refused('invalid-payload');
        const imported = game.dispatch({ type: 'importSave', payload: command.payload });
        if (imported !== true) return refused('load-failed');
        this.#started = true;
        this.#title = false;
        return accepted();
      }
      default:
        return refused('invalid-payload');
    }
  }

  private ambientOnCurrentMap(id: string): MapAmbient | null {
    const engine = this.#game.engine;
    const mapId = engine.world.mapId ?? engine.state.location.map;
    return (engine.catalog.maps[mapId]?.ambient ?? []).find((npc) => npc.id === id) ?? null;
  }

  private interact(target: InteractionTarget): Acceptance {
    const engine = this.#game.engine;
    if (target === null || typeof target !== 'object') return refused('invalid-payload');
    const mapId = engine.world.mapId ?? engine.state.location.map;
    switch (target.kind) {
      case 'heroine': {
        if (!isNonEmptyString(target.heroineId)) return refused('invalid-payload');
        if (engine.catalog.characters[target.heroineId] === undefined) {
          return refused('unknown-heroine');
        }
        if (!engine.isPresent(target.heroineId)) return refused('not-present');
        break;
      }
      case 'villager': {
        if (!isNonEmptyString(target.villagerId)) return refused('invalid-payload');
        if (engine.catalog.villagers.members[target.villagerId] === undefined) {
          return refused('unknown-villager');
        }
        if (this.ambientOnCurrentMap(target.villagerId) === null) return refused('not-present');
        break;
      }
      case 'hotspot': {
        if (!isNonEmptyString(target.hotspotId)) return refused('invalid-payload');
        const hotspots = engine.catalog.maps[mapId]?.hotspots ?? [];
        if (!hotspots.some((hotspot) => hotspot.id === target.hotspotId)) {
          return refused('unknown-hotspot');
        }
        break;
      }
      default:
        return refused('invalid-payload');
    }

    const focus = engine.world.interact();
    if (focus === null) return refused('not-present');
    const matches =
      target.kind === 'hotspot'
        ? focus.kind === 'hotspot' && focus.hotspot.id === target.hotspotId
        : target.kind === 'heroine'
          ? focus.kind === 'heroine' && focus.id === target.heroineId
          : focus.kind === 'villager' && focus.id === target.villagerId;
    if (!matches) return refused('not-present');

    if (target.kind !== 'hotspot' || focus.kind !== 'hotspot') {
      // A heroine or villager focus opens that actor's authored menu. The menu
      // is the effect: it names real commands, so acceptance is observable.
      const menu = engine.interactionMenu();
      if (menu === null) return refused('invalid-state');
      this.#menu = menu;
      return accepted();
    }

    const hotspot = focus.hotspot;
    const entries = hotspot.entries ?? [];
    if (entries.length > 0) {
      // A multi-entry hotspot is an authored menu; opening it is the effect.
      const menu = engine.interactionMenu();
      if (menu === null) return refused('invalid-state');
      this.#menu = menu;
      return accepted();
    }
    const key = typeof hotspot._k === 'string' ? hotspot._k : '';
    const text = engine.catalog.localization.get(key + '.text', hotspot.text ?? '');
    const effects = hotspot.effects ?? [];
    if (text.length === 0) {
      if (effects.length === 0) {
        // Signage with no authored text, effects or entries has nothing to
        // execute; accepting it would be a no-op.
        return refused('invalid-state');
      }
      engine.runEffects(effects);
      return accepted();
    }
    if (engine.dialogue.active) return refused('invalid-state');
    engine.runEffects(effects);
    const started = engine.dialogue.startInline(
      [{ speaker: 'narrator', text }],
      { kind: 'look', slotCost: 0 },
    );
    return started === null ? refused('invalid-state') : accepted();
  }

  private collectEvents(start: number, command: GameCommand): GameEvent[] {
    const engine = this.#game.engine;
    const events: GameEvent[] = [];
    if (command.type === 'start') {
      events.push({
        type: 'sessionStarted',
        day: engine.state.day,
        slot: engine.state.slot as 0 | 1 | 2 | 3,
      });
    } else if (command.type === 'load') {
      events.push({ type: 'sessionLoaded', slot: command.slot });
    } else if (command.type === 'continueGame' && this.#continuedSlot !== null) {
      events.push({ type: 'sessionLoaded', slot: this.#continuedSlot });
    } else if (command.type === 'returnToTitle') {
      events.push({ type: 'returnedToTitle' });
    } else if (command.type === 'removePhoto') {
      events.push({ type: 'photoRemoved', photoId: command.photoId });
    } else if (command.type === 'collectible') {
      events.push({ type: 'collectibleCollected', collectibleId: command.collectibleId });
    } else if (command.type === 'enter') {
      events.push({ type: 'locationChanged', location: this.location() });
    } else if (command.type === 'interact' && this.#menu !== null) {
      events.push({ type: 'menuOpened', menu: this.#menu });
    }
    let locationEmitted = command.type === 'enter';
    for (const entry of engine.traceEvents.slice(start)) {
      if (entry.type === 'settled') {
        events.push(...this.settlementEvents(entry.payload));
      } else if (entry.type === 'collectibleCollected' && typeof entry.payload === 'string') {
        events.push({ type: 'collectibleCollected', collectibleId: entry.payload });
      } else if (entry.type === 'photoSaved' && typeof entry.payload === 'string') {
        events.push({ type: 'photoSaved', photoId: entry.payload });
      } else if (entry.type === 'world.transition' || entry.type === 'world.arrived') {
        // A single frame can arrive and cross a transition; publish the final
        // location once instead of repeating the same fact.
        if (!locationEmitted) {
          locationEmitted = true;
          events.push({ type: 'locationChanged', location: this.location() });
        }
      }
    }
    return events;
  }

  private settlementEvents(payload: unknown): GameEvent[] {
    if (!Array.isArray(payload)) return [];
    const events: GameEvent[] = [];
    for (const step of payload) {
      if (step === null || typeof step !== 'object') continue;
      const record = step as Record<string, unknown>;
      if (record['type'] === 'slot') {
        events.push({
          type: 'slotAdvanced',
          day: Number(record['day']),
          slot: Number(record['slot']) as 0 | 1 | 2 | 3,
          weather:
            record['weather'] === 'rain' || record['weather'] === 'cloudy'
              ? record['weather']
              : 'sunny',
          newDay: record['newDay'] === true,
        });
      } else if (record['type'] === 'ending' && typeof record['id'] === 'string') {
        events.push({ type: 'endingReached', endingId: record['id'] });
      }
    }
    return events;
  }

  private collectEffects(start: number): ApplicationEffect[] {
    const effects: ApplicationEffect[] = [];
    for (const entry of this.#game.engine.traceEvents.slice(start)) {
      if (entry.type !== 'settled' || !Array.isArray(entry.payload)) continue;
      for (const step of entry.payload) {
        if (step === null || typeof step !== 'object') continue;
        const record = step as Record<string, unknown>;
        if (record['type'] === 'autosave') effects.push({ type: 'autosave', slot: 'auto' });
        if (record['type'] === 'teleport') {
          effects.push({
            type: 'teleport',
            mapId: this.#game.engine.state.location.map,
            location: this.location(),
          });
        }
      }
    }
    return effects;
  }

  private dialogueProjection(): DialogueProjection | null {
    const dialogue = this.#game.engine.dialogue;
    const session = dialogue.snapshotSession();
    if (session === null) return null;
    const kind = session.opts['kind'];
    const view = dialogue.view;
    return {
      dialogueId: session.id,
      kind: typeof kind === 'string' ? kind : null,
      heroine: dialogue.current?.heroine ?? null,
      nodeId: session.nodeId,
      view: view === null ? null : cloneValue(view),
    };
  }

  private auxProjection(): AuxProjection {
    const mapId = this.currentMapId();
    const cached = this.#aux;
    if (cached !== null && cached.mapId === mapId) return cached;
    const fresh = {
      mapId,
      actors: this.actorProjections(),
      collectibles: this.collectibleProjections(),
      menus: this.menusProjection(),
      ending: this.endingProjection(),
    };
    this.#aux = fresh;
    return fresh;
  }

  private worldProjection(aux: AuxProjection): WorldProjection {
    const engine = this.#game.engine;
    const fp = engine.world.fp;
    const pending = this.phase() === 'exploration' ? engine.autoEvent() : null;
    return {
      mapId: engine.world.mapId,
      location: this.location(),
      firstPerson: engine.firstPerson,
      fp: engine.firstPerson ? { x: fp.x, z: fp.z, yaw: fp.yaw, pitch: fp.pitch } : null,
      frozen: engine.world.frozen,
      focus: this.focusProjection(),
      menu: this.#menu,
      actors: aux.actors,
      collectibles: aux.collectibles,
      pendingEvent: pending === null ? null : { id: pending.id, heroine: pending.heroine ?? null },
    };
  }

  private currentMapId(): string {
    const engine = this.#game.engine;
    return engine.world.mapId ?? engine.state.location.map;
  }

  private actorProjections(): WorldActorProjection[] {
    const engine = this.#game.engine;
    const catalog = engine.catalog;
    const mapId = this.currentMapId();
    const actors: WorldActorProjection[] = [];
    for (const heroineId of catalog.heroineIds) {
      const location = engine.locations[heroineId];
      if (location === undefined || location.map !== mapId) continue;
      const character = catalog.characters[heroineId];
      actors.push({
        kind: 'heroine',
        id: heroineId,
        name:
          character === undefined
            ? heroineId
            : catalog.t(character, 'name', character.name ?? heroineId),
        x: location.x,
        y: location.y,
      });
    }
    for (const npc of catalog.maps[mapId]?.ambient ?? []) {
      if (npc.x === undefined || npc.y === undefined) continue;
      actors.push({
        kind: 'villager',
        id: npc.id,
        name: catalog.t(npc, 'name', npc.name ?? npc.id),
        x: npc.x,
        y: npc.y,
      });
    }
    return actors;
  }

  private collectibleProjections(): WorldCollectibleProjection[] {
    const engine = this.#game.engine;
    const state = engine.state;
    const mapId = this.currentMapId();
    const visible = engine.collect.visible(
      { collected: { ...state.collected }, flags: { ...state.flags } },
      mapId,
      (condition) => engine.checkCondition(condition),
    );
    return visible.map((item) => ({
      id: item.id,
      name: item.name ?? item.id,
      set: item.set ?? '',
      x: item.x ?? 0,
      y: item.y ?? 0,
    }));
  }

  private menusProjection(): MenusProjection {
    const engine = this.#game.engine;
    const catalog = engine.catalog;
    const localization = catalog.localization;
    const activities = Object.entries(catalog.activities).map(([id, activity]) => {
      const status = engine.activityState(id);
      const reason = status.reason === undefined ? null : status.reason;
      return {
        id,
        label: catalog.t(activity, 'label', activity.label ?? id),
        description: catalog.t(activity, 'desc', activity.desc ?? ''),
        enabled: status.enabled,
        reason: reason === null ? null : localization.get(reason, reason),
      };
    });
    const shops: ShopProjection[] = Object.entries(catalog.shops).map(([id, shop]) => ({
      id,
      name: catalog.t(shop, 'name', shop.name ?? id),
      items: (shop.stock ?? []).flatMap((itemId) => {
        const item = catalog.items[itemId];
        if (item === undefined) return [];
        const price = item.price ?? 0;
        const affordable = engine.state.money >= price;
        return [
          {
            id: itemId,
            name: catalog.t(item, 'name', item.name ?? itemId),
            description: catalog.t(item, 'desc', item.desc ?? ''),
            price,
            enabled: affordable,
            reason: affordable ? null : localization.get('ui.reason.money', 'Not enough coins.'),
          },
        ];
      }),
    }));
    const appointments = engine.promise.list('accepted').flatMap((promise) => {
      const availability = engine.appointmentState(promise.id);
      if (availability === null) return [];
      const character = catalog.characters[promise.owner];
      return [
        {
          promiseId: promise.id,
          heroineId: promise.owner,
          title: catalog.t(promise, 'title', promise.title ?? promise.id),
          description:
            (character === undefined
              ? promise.owner
              : catalog.t(character, 'name', character.name ?? promise.owner)) +
            ' · ' +
            catalog.t(promise, 'desc', promise.desc ?? ''),
          enabled: availability.enabled,
          reason:
            availability.reason === null
              ? null
              : localization.get(availability.reason, availability.reason),
        },
      ];
    });
    return { activities, shops, appointments };
  }

  private endingProjection(): EndingProjection | null {
    const engine = this.#game.engine;
    const id = engine.state.ending;
    if (id === null) return null;
    const ending = engine.getEnding(id);
    if (ending === null) return { id, title: id, paragraphs: [] };
    return {
      id,
      title: engine.catalog.t(ending, 'title', ending.title ?? id),
      paragraphs: engine.endingParagraphs(ending),
    };
  }

  private focusProjection(): WorldFocusProjection | null {
    const focus = this.#game.engine.world.interact();
    if (focus === null) return null;
    if (focus.kind === 'hotspot') return { kind: 'hotspot', hotspotId: focus.hotspot.id };
    return { kind: focus.kind, id: focus.id };
  }

  private minigameProjection(): MinigameProjection | null {
    const engine = this.#game.engine;
    const active = engine.minigame;
    if (active !== null) {
      return {
        game: active.game,
        state: active.state,
        finished: active.finished,
        view: active.view(),
      };
    }
    const view = engine.dialogue.view;
    if (view !== null && view.type === 'minigame') {
      // Only a machine created after the accepted command can settle a tier;
      // this fallback is the instant before that machine exists.
      return { game: view.game, state: 'pending', finished: false, view: null };
    }
    return null;
  }

  private location(): GridLocation {
    const location = this.#game.engine.state.location;
    const dir =
      location.dir === 'up' || location.dir === 'left' || location.dir === 'right'
        ? location.dir
        : 'down';
    return { map: location.map, x: location.x, y: location.y, dir };
  }

  /**
   * The native runtime has no out-of-band facts: every fact travels in the
   * command outcome. Command events are deliberately not repeated here, so an
   * observer never receives a second copy before the session installs its
   * snapshot.
   */
  subscribe(_listener: (event: GameEvent) => void): () => void {
    return () => undefined;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#game.dispose();
  }
}
