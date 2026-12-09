/**
 * The single world-movement / render frame scheduler.
 *
 * The native slice has one loop, owned by the controller: while a direction is
 * held it dispatches one `move` frame per animation frame, and after release it
 * runs a short tail so an in-flight step finishes instead of stranding the
 * player between tiles. No `setInterval`, no second RAF consumer.
 *
 * The scheduler is injected so tests drive deterministic timestamps.
 */

import type { GridDirection } from '../../domain/session/contracts';
import type { NativeCounters } from './diagnostics';

export interface FrameScheduler {
  request(callback: (timestamp: number) => void): number;
  cancel(handle: number): void;
  now(): number;
}

export interface MovementLoop {
  /** Hold a direction, or `null` to drain the in-flight step and stop. */
  hold(direction: GridDirection | null): void;
  /** Keep one frame per animation frame with no direction (minigame ticks). */
  run(): void;
  /** Stop immediately (blur, hidden tab, teardown); no phantom frames. */
  pause(): void;
  dispose(): void;
  readonly running: boolean;
}

export interface MovementLoopOptions {
  readonly scheduler: FrameScheduler;
  readonly counters: NativeCounters;
  /** One movement frame; `direction` is null while draining. */
  readonly onFrame: (direction: GridDirection | null, dt: number) => void;
  /** Called once when a held movement naturally drains and the loop stops. */
  readonly onIdle?: () => void;
  /** Frames to keep running after the last release (default covers one tile). */
  readonly tailFrames?: number;
  /** Upper bound on frame delta, so a stalled tab cannot teleport the player. */
  readonly maxDt?: number;
}

const DEFAULT_TAIL_FRAMES = 24;
const MAX_FRAME_SECONDS = 0.05;

export function createMovementLoop(options: MovementLoopOptions): MovementLoop {
  const counters = options.counters;
  const scheduler = options.scheduler;
  const tailFrames = options.tailFrames ?? DEFAULT_TAIL_FRAMES;
  const maxDt = options.maxDt ?? MAX_FRAME_SECONDS;

  let handle: number | null = null;
  let last = 0;
  let direction: GridDirection | null = null;
  let tail = 0;
  /** Continuous frames while a minigame is running; no direction is held. */
  let continuous = false;
  let disposed = false;

  const schedule = (): void => {
    if (handle !== null || disposed) return;
    handle = scheduler.request(tick);
    counters.animationFrames = 1;
  };

  const stop = (): void => {
    if (handle !== null) {
      scheduler.cancel(handle);
      handle = null;
    }
    counters.animationFrames = 0;
  };

  function tick(timestamp: number): void {
    handle = null;
    if (disposed) return;
    const elapsed = (timestamp - last) / 1000;
    const dt = Math.min(Math.max(Number.isFinite(elapsed) ? elapsed : 0, 0), maxDt);
    last = timestamp;
    options.onFrame(direction, dt);
    if (direction === null && !continuous) {
      tail -= 1;
      if (tail <= 0) {
        stop();
        try {
          options.onIdle?.();
        } catch {
          // A presentation refresh must never break the frame loop.
        }
        return;
      }
    }
    schedule();
  }

  return {
    hold(next) {
      if (disposed) return;
      continuous = false;
      if (next === null) {
        direction = null;
        if (handle === null) return;
        tail = tailFrames;
        return;
      }
      direction = next;
      tail = tailFrames;
      if (handle === null) {
        last = scheduler.now();
        schedule();
      }
    },

    run() {
      if (disposed || continuous) return;
      continuous = true;
      direction = null;
      tail = 0;
      if (handle === null) {
        last = scheduler.now();
        schedule();
      }
    },

    pause() {
      continuous = false;
      direction = null;
      tail = 0;
      stop();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      continuous = false;
      direction = null;
      stop();
    },

    get running(): boolean {
      return handle !== null;
    },
  };
}
