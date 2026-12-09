/**
 * New-engine runtime for the application session (`GameSession`).
 *
 * One `HeadlessGame` is the only writer. Commands accepted by the session are
 * translated here; the returned outcome carries the ordered facts and the
 * presentation effects (autosave, teleport) for that one command. There is no
 * second state mirror and no direct mutation path for views.
 */

import type {
  ApplicationEffect,
  CommandRejectionCode,
  GameCommand,
  GameEvent,
  GameStateData,
  SessionPhase,
} from '../../domain/session/contracts';
import type { ContentCatalog } from '../../domain/content/types';
import type { RuntimeCommandOutcome, RuntimeEventListener, RuntimeSnapshot, Unsubscribe } from '../ports/runtime';
import { HeadlessGame } from './headlessGame';
import type { StoragePort } from '../save/saveStore';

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

function outcome(accepted: boolean, reason: CommandRejectionCode | null = null): Acceptance {
  return accepted ? { accepted } : { accepted, reason: reason ?? 'invalid-payload' };
}

export class EngineRuntime {
  readonly game: HeadlessGame;
  private started = false;
  private disposed = false;
  private readonly listeners = new Set<RuntimeEventListener>();

  constructor(options: EngineRuntimeOptions) {
    this.game = new HeadlessGame(options.catalog, {
      ...(options.now === undefined ? {} : { now: options.now }),
      ...(options.autosave === undefined ? {} : { autosave: options.autosave }),
      ...(options.capture === undefined ? {} : { capture: options.capture }),
      ...(options.random === undefined ? {} : { random: options.random }),
      ...(options.storage === undefined ? {} : { storage: options.storage }),
    });
  }

  private phase(): SessionPhase {
    if (!this.started) return 'title';
    if (this.game.engine.state.ending !== null) return 'ending';
    if (this.game.engine.minigame !== null) return 'minigame';
    const view = this.game.engine.dialogue.view;
    if (view?.type === 'minigame') return 'minigame';
    if (this.game.engine.dialogue.active) return 'dialogue';
    return 'exploration';
  }

  snapshot(): RuntimeSnapshot | null {
    if (!this.started) return null;
    const state = this.game.getState();
    return isContractState(state) ? { phase: this.phase(), state } : null;
  }

  dispatch(command: GameCommand): RuntimeCommandOutcome {
    if (this.disposed) {
      return { accepted: false, reason: 'disposed', events: [], effects: [] };
    }
    const traceStart = this.game.engine.traceEvents.length;
    let acceptance: Acceptance;
    try {
      acceptance = this.apply(command);
    } catch {
      return { accepted: false, reason: 'runtime-error', events: [], effects: [] };
    }
    if (!acceptance.accepted) {
      return { accepted: false, reason: acceptance.reason ?? 'invalid-payload', events: [], effects: [] };
    }
    this.game.engine.beginMinigame();
    const events = this.collectEvents(traceStart, command);
    const effects = this.collectEffects(traceStart);
    for (const event of events) {
      for (const listener of Array.from(this.listeners)) {
        try {
          listener(event);
        } catch {
          // Out-of-band listeners must not break the authoritative dispatch.
        }
      }
    }
    return { accepted: true, reason: null, events, effects };
  }

  private apply(command: GameCommand): Acceptance {
    const game = this.game;
    switch (command.type) {
      case 'start': {
        const result = game.dispatch({ type: 'mainNewGame', name: command.playerName, seed: command.seed });
        this.started = true;
        return outcome(result !== false);
      }
      case 'load': {
        const result = game.dispatch({ type: 'mainLoad', slot: command.slot });
        if (result !== true) return outcome(false, 'load-failed');
        this.started = true;
        return outcome(true);
      }
      case 'advanceDialogue':
        game.dispatch({ type: 'advance' });
        return outcome(true);
      case 'choose':
        game.dispatch({ type: 'choose', index: command.optionIndex });
        return outcome(true);
      case 'talk':
        if (!game.engine.catalog.characters[command.heroineId]) return outcome(false, 'unknown-heroine');
        return outcome(game.dispatch({ type: 'talk', heroine: command.heroineId }) !== false);
      case 'gift': {
        if (!game.engine.catalog.items[command.itemId]) return outcome(false, 'unknown-item');
        const result = game.dispatch({ type: 'gift', heroine: command.heroineId, item: command.itemId });
        return giftOutcome(result);
      }
      case 'outing':
        return outcome(game.dispatch({ type: 'outing', heroine: command.heroineId, id: command.outingId }) !== false, 'unknown-outing');
      case 'activity':
        return outcome(game.dispatch({ type: 'activity', id: command.activityId }) !== false, 'unknown-activity');
      case 'buy': {
        const result = game.dispatch({ type: 'buy', shop: command.shopId, item: command.itemId });
        return giftOutcome(result);
      }
      case 'rest':
        return outcome(game.dispatch({ type: 'rest' }) !== false, 'wrong-phase');
      case 'sleep':
        return outcome(game.dispatch({ type: 'sleep' }) !== false, 'wrong-phase');
      case 'enter':
        return outcome(game.dispatch({ type: 'enterMap', map: command.mapId, spawn: command.spawn }) !== false, 'unknown-map');
      case 'move':
        game.dispatch({ type: 'frame', dt: command.dt, dir: command.direction });
        return outcome(true);
      case 'interact':
        game.dispatch({ type: 'interact' });
        return outcome(true);
      case 'minigameResult':
        if (game.engine.minigame !== null) return outcome(false, 'minigame-pending');
        game.dispatch({ type: 'resolveMinigame', tier: command.tier });
        return outcome(true);
      case 'collectible': {
        const service = game.engine.collect;
        const item = service.item(command.collectibleId);
        if (!item) return outcome(false, 'unknown-collectible');
        const state = game.engine.state;
        if (service.has({ collected: state.collected, flags: state.flags }, item.id)) {
          return outcome(false, 'already-collected');
        }
        const pickup = service.pickup({ collected: state.collected, flags: state.flags }, item, state.day, state.slot);
        for (const reward of pickup.rewards) game.engine.runEffects(reward.effects);
        if (pickup.completedSetBonus) game.engine.addMoney(100);
        return outcome(pickup.accepted);
      }
      case 'photo': {
        const captured = game.dispatch({ type: 'photo' });
        return outcome(captured === true);
      }
      case 'save': {
        const saved = game.dispatch({ type: 'save', slot: command.slot });
        return outcome(saved === true, 'save-failed');
      }
      default:
        return outcome(false, 'invalid-payload');
    }
  }

  private collectEvents(start: number, command: GameCommand): GameEvent[] {
    const events: GameEvent[] = [];
    if (command.type === 'start') {
      events.push({ type: 'sessionStarted', day: this.game.engine.state.day, slot: this.game.engine.state.slot as 0 | 1 | 2 | 3 });
    } else if (command.type === 'load') {
      events.push({ type: 'sessionLoaded', slot: command.slot });
    }
    for (const entry of this.game.engine.traceEvents.slice(start)) {
      if (entry.type === 'settled') {
        events.push(...this.settlementEvents(entry.payload));
      } else if (entry.type === 'collectibleCollected' && typeof entry.payload === 'string') {
        events.push({ type: 'collectibleCollected', collectibleId: entry.payload });
      } else if (entry.type === 'photoSaved' && typeof entry.payload === 'string') {
        events.push({ type: 'photoSaved', photoId: entry.payload });
      } else if (entry.type === 'world.transition' || entry.type === 'world.arrived') {
        events.push({ type: 'locationChanged', location: this.location() });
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
          weather: record['weather'] === 'rain' || record['weather'] === 'cloudy' ? record['weather'] : 'sunny',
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
    for (const entry of this.game.engine.traceEvents.slice(start)) {
      if (entry.type !== 'settled' || !Array.isArray(entry.payload)) continue;
      for (const step of entry.payload) {
        if (step === null || typeof step !== 'object') continue;
        const record = step as Record<string, unknown>;
        if (record['type'] === 'autosave') effects.push({ type: 'autosave', slot: 'auto' });
        if (record['type'] === 'teleport') {
          effects.push({
            type: 'teleport',
            mapId: this.game.engine.state.location.map,
            location: this.location(),
          });
        }
      }
    }
    return effects;
  }

  private location(): GameStateData['location'] {
    const location = this.game.engine.state.location;
    const dir = location.dir === 'up' || location.dir === 'left' || location.dir === 'right' ? location.dir : 'down';
    return { map: location.map, x: location.x, y: location.y, dir };
  }

  subscribe(listener: RuntimeEventListener): Unsubscribe {
    if (this.disposed) return () => undefined;
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.listeners.clear();
    this.game.dispose();
  }
}

function giftOutcome(value: unknown): Acceptance {
  if (value !== null && typeof value === 'object') {
    const record = value as { ok?: unknown; reason?: unknown };
    if (record.ok === true) return { accepted: true };
    const reason = record.reason;
    if (reason === 'money') return { accepted: false, reason: 'not-enough-money' };
    if (reason === 'none') return { accepted: false, reason: 'no-such-item' };
    if (reason === 'already') return { accepted: false, reason: 'already-gifted' };
  }
  return { accepted: false, reason: 'invalid-payload' };
}
