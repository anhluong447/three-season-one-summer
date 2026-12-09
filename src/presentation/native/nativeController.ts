/**
 * Native intent controller (MVI).
 *
 * One controller per native game: it turns view/input intents into session
 * commands, owns the single movement frame loop, and publishes an immutable
 * view model. It reads the session only through `GameSnapshot`,
 * `projection()` and `saveList()`; there is no engine, storage or bridge handle
 * in this layer.
 */

import type { GameSession } from '../../application/session/createGame';
import type { RuntimeProjection } from '../../application/ports/runtime';
import type { ContentCatalog } from '../../domain/content/types';
import type { CommandResult, GridDirection, SaveSlot, SessionPhase } from '../../domain/session/contracts';
import { SLOT_NAMES } from '../../domain/session/contracts';
import type { Store } from '../ui/store';
import type { NativeCounters } from './diagnostics';
import { createMovementLoop, type FrameScheduler, type MovementLoop } from './movementLoop';
import {
  saveMetaText,
  saveSlotLabel,
  slotLabel,
  type NativeChoice,
  type NativeLine,
  type NativeModel,
  type NativePhase,
  type NativeSaveSlot,
} from './nativeModel';

export type NativeIntent =
  | { readonly type: 'start'; readonly name: string }
  | { readonly type: 'continue' }
  | { readonly type: 'advance' }
  | { readonly type: 'choose'; readonly index: number }
  | { readonly type: 'save'; readonly slot: SaveSlot }
  | { readonly type: 'returnToTitle' };

export interface NativeController {
  /** Publish the initial title model; called once by the composition root. */
  start(): void;
  intent(intent: NativeIntent): void;
  /** Input holds a direction; ignored outside exploration. `null` releases. */
  holdDirection(direction: GridDirection | null): void;
  /** Stop all movement immediately (blur, hidden tab). */
  pause(): void;
  phase(): NativePhase;
  dispose(): void;
}

export interface NativeControllerOptions {
  readonly store: Store<NativeModel>;
  readonly session: GameSession;
  readonly catalog: ContentCatalog;
  readonly counters: NativeCounters;
  readonly scheduler: FrameScheduler;
  /** Seed for a new playthrough; tests inject a fixed value. */
  readonly nextSeed: () => number;
  readonly onError?: (error: unknown, context: string) => void;
}

const DEFAULT_PLAYER_NAME = 'Alex';
const DEFAULT_PHASE: NativePhase = 'title';
const GRID_DIRECTION_SET: ReadonlySet<string> = new Set(['up', 'down', 'left', 'right']);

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

function lineOf(projection: RuntimeProjection | null): NativeLine | null {
  const view = projection?.dialogue?.view ?? null;
  if (view === null || view.type === 'minigame') return null;
  return { speaker: view.speaker, name: view.name, text: view.type === 'line' ? view.text : view.prompt ?? '' };
}

function choicesOf(projection: RuntimeProjection | null): readonly NativeChoice[] | null {
  const view = projection?.dialogue?.view ?? null;
  if (view === null || view.type !== 'choice') return null;
  return view.choices.map((choice) => ({
    index: choice.index,
    text: choice.text,
    enabled: choice.enabled,
    hint: choice.hint,
  }));
}

function savesOf(session: GameSession): readonly NativeSaveSlot[] {
  return session.saveList().map((entry) => ({
    slot: String(entry.slot),
    label: saveSlotLabel(String(entry.slot)),
    exists: entry.exists,
    meta: entry.meta === undefined ? null : saveMetaText(entry.meta),
  }));
}

function describeRejection(result: CommandResult): string {
  return result.reason === null ? 'rejected' : result.reason;
}

export function createNativeController(options: NativeControllerOptions): NativeController {
  const { store, session, catalog, counters } = options;
  let disposed = false;
  let lastRows: readonly string[] = Object.freeze([]);
  let lastMapId: string | null = null;
  let lastPhase: NativePhase = DEFAULT_PHASE;
  /** Save listing is a decode of up to four slots; refresh it on intents only. */
  let cachedSaves: readonly NativeSaveSlot[] = Object.freeze([]);
  let cachedCanContinue = false;

  const report = (error: unknown, context: string): void => {
    try {
      options.onError?.(error, context);
    } catch {
      // Diagnostics must never break gameplay.
    }
  };

  const buildModel = (
    notice: string | null,
    error: string | null,
    projection: RuntimeProjection | null,
  ): NativeModel => {
    const snapshot = session.getSnapshot();
    const phase = snapshot === null ? 'title' : phaseFrom(snapshot.phase);
    const location = projection?.world.location ?? snapshot?.location ?? null;
    const mapId = projection?.world.mapId ?? snapshot?.location.map ?? null;

    if (mapId !== lastMapId) {
      lastMapId = mapId;
      const map = mapId === null ? undefined : catalog.maps[mapId];
      lastRows = map === undefined ? Object.freeze([]) : map.rows;
    }

    const line = phase === 'dialogue' ? lineOf(projection) : null;
    const choices = phase === 'dialogue' ? choicesOf(projection) : null;
    const map = mapId === null ? undefined : catalog.maps[mapId];

    return Object.freeze({
      phase,
      revision: snapshot?.revision ?? 0,
      playerName: snapshot?.playerName ?? '',
      day: snapshot?.day ?? null,
      timeLabel: slotLabel(snapshot === null ? null : SLOT_NAMES[snapshot.slot] ?? null),
      weather: snapshot === null ? null : snapshot.forecast[snapshot.day] ?? null,
      mapId,
      mapName: map === undefined ? null : catalog.t(map, 'name', mapId ?? ''),
      mapRows: lastRows,
      x: location === null ? null : location.x,
      y: location === null ? null : location.y,
      dir: location === null ? null : location.dir,
      money: snapshot?.money ?? null,
      line,
      choices,
      saves: cachedSaves,
      canContinue: cachedCanContinue,
      notice,
      error,
    });
  };

  /**
   * Movement frames read only the snapshot: projection cloning and save-slot
   * decoding are per-intent work, not per-frame work. A frame that lands in a
   * non-exploration phase refreshes the projection so the dialogue renders.
   */
  const publish = (notice: string | null, error: string | null, reload = true): void => {
    const snapshot = session.getSnapshot();
    const phase = snapshot === null ? 'title' : phaseFrom(snapshot.phase);
    const refresh = reload || phase !== 'exploration';
    if (refresh) {
      cachedSaves = savesOf(session);
      cachedCanContinue = session.latestSave() !== null;
    }
    const model = buildModel(notice, error, refresh ? session.projection() : null);
    lastPhase = model.phase;
    store.set(() => model);
  };

  const moveFrame = (direction: GridDirection | null, dt: number): void => {
    if (disposed) return;
    // A frame can race a phase change (a transition opening dialogue); the
    // rejection is expected and leaves state, RNG and storage untouched.
    session.dispatch({ type: 'move', dt, direction });
    publish(null, null, false);
  };

  const loop: MovementLoop = createMovementLoop({
    scheduler: options.scheduler,
    counters,
    onFrame: moveFrame,
  });

  const dispatch = (intent: NativeIntent): CommandResult | null => {
    switch (intent.type) {
      case 'start': {
        const name = intent.name.trim().length > 0 ? intent.name.trim() : DEFAULT_PLAYER_NAME;
        return session.dispatch({ type: 'start', playerName: name, seed: options.nextSeed() });
      }
      case 'continue':
        return session.dispatch({ type: 'continueGame' });
      case 'advance':
        return session.dispatch({ type: 'advanceDialogue' });
      case 'choose':
        return session.dispatch({ type: 'choose', optionIndex: intent.index });
      case 'save':
        return session.dispatch({ type: 'save', slot: intent.slot });
      case 'returnToTitle':
        return session.dispatch({ type: 'returnToTitle' });
      default: {
        const never: never = intent;
        return never;
      }
    }
  };

  return {
    start() {
      if (disposed) return;
      counters.sessions = 1;
      publish(null, null);
    },

    intent(intent) {
      if (disposed) return;
      loop.pause();
      let result: CommandResult | null;
      try {
        result = dispatch(intent);
      } catch (error) {
        report(error, `intent:${intent.type}`);
        publish(null, error instanceof Error ? error.message : String(error));
        return;
      }
      if (result === null || result.status === 'accepted') {
        const notice =
          intent.type === 'save' ? `Saved to ${saveSlotLabel(String(intent.slot))} · revision ${result?.version ?? 0}` : null;
        publish(notice, null);
        return;
      }
      publish(`Command rejected: ${describeRejection(result)}`, null);
    },

    holdDirection(direction) {
      if (disposed) return;
      if (direction !== null) {
        if (lastPhase !== 'exploration' || !GRID_DIRECTION_SET.has(direction)) return;
        loop.hold(direction);
        return;
      }
      loop.hold(null);
    },

    pause() {
      loop.pause();
    },

    phase() {
      return lastPhase;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      loop.dispose();
    },
  };
}
