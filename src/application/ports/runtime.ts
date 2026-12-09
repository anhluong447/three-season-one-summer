/**
 * Runtime boundary between the application session and a concrete game engine.
 *
 * R01 ships one implementation: the legacy compatibility bridge that drives
 * `js/core/*`. The port is deliberately synchronous because legacy flow
 * settlement is synchronous; the session keeps command ordering without
 * turning every legacy method into a promise.
 */

import type {
  ApplicationEffect,
  CommandRejectionCode,
  GameCommand,
  GameEvent,
  GameStateData,
  SessionPhase,
} from '../../domain/session/contracts';

export interface RuntimeSnapshot {
  readonly phase: SessionPhase;
  readonly state: GameStateData;
}

export interface RuntimeCommandOutcome {
  readonly accepted: boolean;
  /** Set when `accepted` is false; null when accepted. */
  readonly reason: CommandRejectionCode | null;
  /** Facts caused by this command, in emission order. */
  readonly events: readonly GameEvent[];
  /** Follow-up actions presentation must perform; they do not change state. */
  readonly effects: readonly ApplicationEffect[];
}

export type RuntimeEventListener = (event: GameEvent) => void;
export type Unsubscribe = () => void;

/**
 * Contract for the injected runtime:
 *
 * - `dispatch` is synchronous and returns the outcome of exactly one command.
 *   A rejected command must not mutate state or emit events. Events and effects
 *   produced by a command travel in the returned outcome, never through
 *   `subscribe`, so the session observes one ordered record.
 * - `snapshot` returns the live authoritative state, or null before a game
 *   starts. The session copies it; the runtime keeps ownership.
 * - `subscribe` observes out-of-band, non-mutating facts (for example a legacy
 *   subsystem notice). Persistent state changes must go through commands.
 * - `dispose` releases listeners and timers; it is called once by the session
 *   and must tolerate later reads.
 *
 * One runtime belongs to one session. Do not share a runtime between sessions.
 */
export interface LegacyRuntime {
  snapshot(): RuntimeSnapshot | null;
  dispatch(command: GameCommand): RuntimeCommandOutcome;
  subscribe(listener: RuntimeEventListener): Unsubscribe;
  dispose(): void;
}
