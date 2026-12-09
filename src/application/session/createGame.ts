/**
 * Owned game session: the single writer in front of a runtime.
 *
 * Responsibilities kept here, not in the runtime and not in views:
 * - synchronous command ordering and re-entrancy protection;
 * - explicit session phases and out-of-phase rejection;
 * - immutable, versioned snapshots;
 * - lifecycle: subscriptions, runtime disposal, post-dispose rejection;
 * - failure handling for port errors, without losing the last good snapshot.
 *
 * Persistent gameplay rules live in the runtime (legacy bridge in R01); the
 * session never mutates game state itself.
 */

import type {
  ApplicationEffect,
  CommandError,
  CommandRejectionCode,
  CommandResult,
  GameCommand,
  GameEvent,
  GameSnapshot,
  SaveSlot,
  SessionPhase,
} from '../../domain/session/contracts';
import {
  GRID_DIRECTIONS,
  commandAllowedInPhase,
  isCommandRejectionCode,
  isGameCommandType,
  isSessionPhase,
  isSlotIndex,
} from '../../domain/session/contracts';
import { cloneGameState, deepFreezeGameState } from '../../domain/session/immutability';
import type { SaveListEntry } from '../save/saveStore';
import type {
  LegacyRuntime,
  RuntimeCommandOutcome,
  RuntimeProjection,
  RuntimeSnapshot,
} from '../ports/runtime';

export interface SessionUpdate {
  /** Frozen snapshot after the command; null before a playthrough exists. */
  readonly snapshot: GameSnapshot | null;
  /** Command result; null for out-of-band runtime facts. */
  readonly result: CommandResult | null;
  /** Facts that caused this update, in order. */
  readonly events: readonly GameEvent[];
}

/**
 * Observes committed state. Listeners run after the snapshot is installed and
 * must not dispatch synchronously; such a call is rejected as
 * `reentrant-dispatch`, so views cannot reorder commands from inside a notice.
 */
export type SessionListener = (update: SessionUpdate) => void;

export type SessionDiagnosticKind = 'runtime-error' | 'listener-error';

export interface SessionDiagnostic {
  readonly kind: SessionDiagnosticKind;
  readonly message: string;
}

export interface CreateGameOptions {
  readonly runtime: LegacyRuntime;
  /** Stable id for this session; defaults to a process-local sequence. */
  readonly sessionId?: string;
  /** Observes listener failures the session recorded internally. */
  readonly onListenerError?: (diagnostic: SessionDiagnostic) => void;
}

export interface GameSession {
  readonly sessionId: string;
  dispatch(command: GameCommand): CommandResult;
  getSnapshot(): GameSnapshot | null;
  /**
   * Read-only transient view (dialogue, world, minigame) supplied by a runtime
   * that implements `projection`; null before start, after dispose, or when the
   * runtime has no projection surface.
   */
  projection(): RuntimeProjection | null;
  /** Read-only save-slot listing; empty when the runtime exposes no store. */
  saveList(): readonly SaveListEntry[];
  /** Newest playable save by metadata; the Continue target. */
  latestSave(): SaveListEntry | null;
  /**
   * Portable save JSON for one slot, or null when the slot is empty or hidden
   * by a native tombstone. Read-only; legacy bytes are exported untouched.
   */
  exportSave(slot: SaveSlot): string | null;
  subscribe(listener: SessionListener): () => void;
  /** Recorded listener/runtime failures; newest last. */
  diagnostics(): readonly SessionDiagnostic[];
  dispose(): void;
}

const EMPTY_EVENTS: readonly GameEvent[] = Object.freeze([]);
const EMPTY_EFFECTS: readonly ApplicationEffect[] = Object.freeze([]);
const EMPTY_SAVES: readonly SaveListEntry[] = Object.freeze([]);

/**
 * Deep copy then deep freeze one published fact. Runtimes may reuse or expose
 * their own event objects, so the session never hands the original to
 * listeners: the first observer cannot mutate what the second one sees.
 */
function cloneFact<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((entry) => cloneFact(entry)) as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      out[key] = cloneFact((value as Record<string, unknown>)[key]);
    }
    return out as T;
  }
  return value;
}

function deepFreezeFact<T>(value: T): T {
  if (Array.isArray(value)) {
    for (const entry of value) deepFreezeFact(entry);
    Object.freeze(value);
    return value;
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) deepFreezeFact(record[key]);
    Object.freeze(value);
  }
  return value;
}

function freezeFacts<T>(values: readonly T[]): readonly T[] {
  return Object.freeze(values.map((value) => deepFreezeFact(cloneFact(value))));
}

let sessionSequence = 0;

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'unknown error';
}

function isRecord(value: unknown): value is object {
  return value !== null && typeof value === 'object';
}

/** A malformed command object is rejected; it must never be dereferenced. */
function isCommandRecord(value: unknown): value is GameCommand {
  if (!isRecord(value) || Array.isArray(value)) return false;
  return isGameCommandType(Reflect.get(value, 'type'));
}

function isValidRuntimeSnapshot(value: unknown): value is RuntimeSnapshot {
  if (!isRecord(value)) return false;
  const phase = Reflect.get(value, 'phase');
  const state = Reflect.get(value, 'state');
  if (typeof phase !== 'string' || !isSessionPhase(phase)) return false;
  if (!isRecord(state)) return false;
  if (typeof Reflect.get(state, 'day') !== 'number') return false;
  const slot = Reflect.get(state, 'slot');
  if (typeof slot !== 'number' || !isSlotIndex(slot)) return false;
  if (typeof Reflect.get(state, 'money') !== 'number') return false;
  const location = Reflect.get(state, 'location');
  if (!isRecord(location)) return false;
  if (typeof Reflect.get(location, 'map') !== 'string') return false;
  if (typeof Reflect.get(location, 'x') !== 'number') return false;
  if (typeof Reflect.get(location, 'y') !== 'number') return false;
  const dir = Reflect.get(location, 'dir');
  if (typeof dir !== 'string' || !GRID_DIRECTIONS.some((direction) => direction === dir)) {
    return false;
  }
  return true;
}

function isValidOutcome(value: unknown): value is RuntimeCommandOutcome {
  if (!isRecord(value)) return false;
  if (typeof Reflect.get(value, 'accepted') !== 'boolean') return false;
  if (!Array.isArray(Reflect.get(value, 'events'))) return false;
  if (!Array.isArray(Reflect.get(value, 'effects'))) return false;
  const reason = Reflect.get(value, 'reason');
  if (reason === null) return true;
  return typeof reason === 'string' && isCommandRejectionCode(reason);
}

function buildSnapshot(
  runtimeSnapshot: RuntimeSnapshot,
  sessionId: string,
  revision: number,
): GameSnapshot {
  const state = deepFreezeGameState(cloneGameState(runtimeSnapshot.state));
  return Object.freeze({
    ...state,
    sessionId,
    revision,
    phase: runtimeSnapshot.phase,
  });
}

export function createGame(options: CreateGameOptions): GameSession {
  const runtime = options.runtime;
  const sessionId =
    options.sessionId === undefined ? `session-${(sessionSequence += 1)}` : options.sessionId;
  const onListenerError = options.onListenerError;
  const listeners = new Set<SessionListener>();
  const diagnosticLog: SessionDiagnostic[] = [];

  let phase: SessionPhase | null = null;
  let revision = 0;
  let snapshot: GameSnapshot | null = null;
  let disposed = false;
  let dispatching = false;

  function record(kind: SessionDiagnosticKind, message: string): SessionDiagnostic {
    const diagnostic: SessionDiagnostic = { kind, message };
    diagnosticLog.push(diagnostic);
    return diagnostic;
  }

  function publish(update: SessionUpdate): void {
    for (const listener of Array.from(listeners)) {
      try {
        listener(update);
      } catch (error) {
        const diagnostic = record('listener-error', describeError(error));
        if (onListenerError !== undefined) {
          try {
            onListenerError(diagnostic);
          } catch {
            // A diagnostic observer must not break command dispatch.
          }
        }
      }
    }
  }

  function rejected(code: CommandRejectionCode, detail: string | null): CommandResult {
    const error: CommandError | null = detail === null ? null : { message: detail };
    return Object.freeze({
      status: 'rejected' as const,
      reason: code,
      version: revision,
      events: EMPTY_EVENTS,
      effects: EMPTY_EFFECTS,
      error,
    });
  }

  function rejectionFor(command: GameCommand): CommandRejectionCode | null {
    if (command.type === 'start') {
      if (phase === null || phase === 'title') return null;
      return phase === 'ending' ? null : 'already-started';
    }
    if (phase === null) {
      return command.type === 'load' ||
        command.type === 'continueGame' ||
        command.type === 'deleteSave' ||
        command.type === 'importSave'
        ? null
        : 'not-started';
    }
    if (phase === 'ending') {
      return command.type === 'load' ||
        command.type === 'continueGame' ||
        command.type === 'deleteSave'
        ? null
        : 'ended';
    }
    return commandAllowedInPhase(phase, command.type) ? null : 'wrong-phase';
  }

  function dispatch(command: GameCommand): CommandResult {
    if (disposed) return rejected('disposed', null);
    if (dispatching) return rejected('reentrant-dispatch', null);
    if (!isCommandRecord(command)) return rejected('invalid-payload', null);

    const phaseRejection = rejectionFor(command);
    if (phaseRejection !== null) return rejected(phaseRejection, null);

    dispatching = true;
    try {
      let outcome: unknown;
      try {
        outcome = runtime.dispatch(command);
      } catch (error) {
        const message = `${command.type}: ${describeError(error)}`;
        record('runtime-error', message);
        return Object.freeze({
          status: 'rejected' as const,
          reason: 'runtime-error',
          version: revision,
          events: EMPTY_EVENTS,
          effects: EMPTY_EFFECTS,
          error: { message },
        });
      }

      if (!isValidOutcome(outcome)) {
        const message = `${command.type}: runtime returned an invalid outcome`;
        record('runtime-error', message);
        return rejected('invalid-state', message);
      }
      if (!outcome.accepted) {
        return rejected(outcome.reason ?? 'invalid-payload', null);
      }

      if (command.type === 'returnToTitle') {
        // The playthrough is kept in the runtime; the session publishes the
        // title state with no snapshot, exactly like a fresh page.
        revision += 1;
        phase = 'title';
        snapshot = null;
        const titleResult: CommandResult = Object.freeze({
          status: 'accepted' as const,
          reason: null,
          version: revision,
          events: freezeFacts(outcome.events),
          effects: freezeFacts(outcome.effects),
          error: null,
        });
        publish(Object.freeze({ snapshot: null, result: titleResult, events: titleResult.events }));
        return titleResult;
      }

      // A title-screen save deletion changes storage metadata only; there is no
      // playthrough snapshot to install, and the runtime stays on title.
      if (
        command.type === 'deleteSave' &&
        (phase === null || phase === 'title')
      ) {
        revision += 1;
        const deleteResult: CommandResult = Object.freeze({
          status: 'accepted' as const,
          reason: null,
          version: revision,
          events: freezeFacts(outcome.events),
          effects: freezeFacts(outcome.effects),
          error: null,
        });
        publish(Object.freeze({ snapshot: null, result: deleteResult, events: deleteResult.events }));
        return deleteResult;
      }

      let runtimeSnapshot: unknown;
      try {
        runtimeSnapshot = runtime.snapshot();
      } catch (error) {
        const message = `${command.type}: ${describeError(error)}`;
        record('runtime-error', message);
        return rejected('runtime-error', message);
      }
      if (!isValidRuntimeSnapshot(runtimeSnapshot)) {
        const message = `${command.type}: runtime returned no valid snapshot after accepting`;
        record('runtime-error', message);
        return rejected('invalid-state', message);
      }

      let nextSnapshot: GameSnapshot;
      try {
        nextSnapshot = buildSnapshot(runtimeSnapshot, sessionId, revision + 1);
      } catch (error) {
        const message = `${command.type}: ${describeError(error)}`;
        record('runtime-error', message);
        return rejected('invalid-state', message);
      }

      revision += 1;
      phase = runtimeSnapshot.phase;
      snapshot = nextSnapshot;

      const result: CommandResult = Object.freeze({
        status: 'accepted' as const,
        reason: null,
        version: revision,
        events: freezeFacts(outcome.events),
        effects: freezeFacts(outcome.effects),
        error: null,
      });
      publish(Object.freeze({ snapshot, result, events: result.events }));
      return result;
    } finally {
      dispatching = false;
    }
  }

  function getSnapshot(): GameSnapshot | null {
    return snapshot;
  }

  function projection(): RuntimeProjection | null {
    if (disposed) return null;
    const read = runtime.projection;
    if (read === undefined) return null;
    try {
      return read.call(runtime) ?? null;
    } catch (error) {
      record('runtime-error', `projection: ${describeError(error)}`);
      return null;
    }
  }

  function saveList(): readonly SaveListEntry[] {
    if (disposed) return EMPTY_SAVES;
    const read = runtime.listSaves;
    if (read === undefined) return EMPTY_SAVES;
    try {
      const list = read.call(runtime);
      if (!Array.isArray(list)) return EMPTY_SAVES;
      return Object.freeze(list.map((entry) => deepFreezeFact(cloneFact(entry))));
    } catch (error) {
      record('runtime-error', `listSaves: ${describeError(error)}`);
      return EMPTY_SAVES;
    }
  }

  function latestSave(): SaveListEntry | null {
    if (disposed) return null;
    const read = runtime.latestSave;
    if (read !== undefined) {
      try {
        const entry = read.call(runtime);
        return entry === null || entry === undefined
          ? null
          : deepFreezeFact(cloneFact(entry));
      } catch (error) {
        record('runtime-error', `latestSave: ${describeError(error)}`);
        return null;
      }
    }
    let latest: SaveListEntry | null = null;
    for (const entry of saveList()) {
      if (!entry.exists) continue;
      if (latest === null || (entry.meta?.savedAt ?? 0) > (latest.meta?.savedAt ?? 0)) {
        latest = entry;
      }
    }
    return latest;
  }

  function exportSave(slot: SaveSlot): string | null {
    if (disposed) return null;
    const read = runtime.exportSave;
    if (read === undefined) return null;
    try {
      const payload = read.call(runtime, slot);
      return typeof payload === 'string' ? payload : null;
    } catch (error) {
      record('runtime-error', `exportSave: ${describeError(error)}`);
      return null;
    }
  }

  function subscribe(listener: SessionListener): () => void {
    if (disposed) return () => undefined;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function diagnostics(): readonly SessionDiagnostic[] {
    return Object.freeze(diagnosticLog.slice());
  }

  try {
    const initial = runtime.snapshot();
    if (isValidRuntimeSnapshot(initial)) {
      revision = 1;
      phase = initial.phase;
      snapshot = buildSnapshot(initial, sessionId, revision);
    } else if (initial !== null) {
      record('runtime-error', 'runtime returned an invalid initial snapshot');
    }
  } catch (error) {
    record('runtime-error', `initial snapshot: ${describeError(error)}`);
  }

  const unsubscribeRuntime = (() => {
    try {
      return runtime.subscribe((event) => {
        if (disposed) return;
        publish(Object.freeze({ snapshot, result: null, events: freezeFacts([event]) }));
      });
    } catch (error) {
      record('runtime-error', `subscribe: ${describeError(error)}`);
      return () => undefined;
    }
  })();

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    try {
      unsubscribeRuntime();
    } catch (error) {
      record('runtime-error', `unsubscribe: ${describeError(error)}`);
    }
    listeners.clear();
    snapshot = null;
    phase = null;
    try {
      runtime.dispose();
    } catch (error) {
      record('runtime-error', `dispose: ${describeError(error)}`);
    }
  }

  return {
    sessionId,
    dispatch,
    getSnapshot,
    projection,
    saveList,
    latestSave,
    exportSave,
    subscribe,
    diagnostics,
    dispose,
  };
}
