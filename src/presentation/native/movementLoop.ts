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
    if (direction === null) {
      tail -= 1;
      if (tail <= 0) {
        stop();
        return;
      }
    }
    schedule();
  }

  return {
    hold(next) {
      if (disposed) return;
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

    pause() {
      direction = null;
      tail = 0;
      stop();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      direction = null;
      stop();
    },

    get running(): boolean {
      return handle !== null;
    },
  };
}
