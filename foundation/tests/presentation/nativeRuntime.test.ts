import { describe, expect, it } from 'vitest';

import { createNativeCounters } from '@presentation/native/diagnostics';
import { createListenerRegistry, type ListenerTarget } from '@presentation/native/listeners';
import {
  createMovementLoop,
  type FrameScheduler,
} from '@presentation/native/movementLoop';

interface FakeClock extends FrameScheduler {
  readonly requests: number;
  readonly pending: boolean;
  step(ms: number): void;
}

function fakeScheduler(): FakeClock {
  let handle = 0;
  let pending: { readonly id: number; readonly callback: (timestamp: number) => void } | null = null;
  let clock = 0;
  let requests = 0;
  return {
    get requests() {
      return requests;
    },
    get pending() {
      return pending !== null;
    },
    request(callback) {
      if (pending !== null) throw new Error('a second animation frame was scheduled');
      handle += 1;
      requests += 1;
      pending = { id: handle, callback };
      return handle;
    },
    cancel(cancelled) {
      if (pending !== null && pending.id === cancelled) pending = null;
    },
    now() {
      return clock;
    },
    step(ms) {
      clock += ms;
      const current = pending;
      pending = null;
      current?.callback(clock);
    },
  };
}

describe('native movement loop (A1-2 single scheduler)', () => {
  it('schedules exactly one animation frame while a direction is held', () => {
    const scheduler = fakeScheduler();
    const counters = createNativeCounters();
    const frames: { direction: string | null; dt: number }[] = [];
    const loop = createMovementLoop({
      scheduler,
      counters,
      onFrame: (direction, dt) => frames.push({ direction, dt }),
    });

    loop.hold('down');
    loop.hold('down');
    expect(scheduler.requests).toBe(1);
    expect(counters.animationFrames).toBe(1);

    scheduler.step(16);
    scheduler.step(16);
    expect(frames).toEqual([
      { direction: 'down', dt: 0.016 },
      { direction: 'down', dt: 0.016 },
    ]);
    expect(scheduler.pending).toBe(true);

    loop.dispose();
    expect(scheduler.pending).toBe(false);
    expect(counters.animationFrames).toBe(0);
  });

  it('drains the in-flight step after release, then stops', () => {
    const scheduler = fakeScheduler();
    const counters = createNativeCounters();
    const frames: (string | null)[] = [];
    const loop = createMovementLoop({
      scheduler,
      counters,
      onFrame: (direction) => frames.push(direction),
      tailFrames: 2,
    });

    loop.hold('left');
    scheduler.step(16);
    loop.hold(null);
    scheduler.step(16);
    scheduler.step(16);
    expect(frames).toEqual(['left', null, null]);
    expect(scheduler.pending).toBe(false);
    expect(counters.animationFrames).toBe(0);
    loop.dispose();
  });

  it('clamps a stalled frame so a hidden tab cannot teleport the player', () => {
    const scheduler = fakeScheduler();
    const counters = createNativeCounters();
    const deltas: number[] = [];
    const loop = createMovementLoop({
      scheduler,
      counters,
      onFrame: (_direction, dt) => deltas.push(dt),
      maxDt: 0.05,
    });

    loop.hold('up');
    scheduler.step(30_000);
    expect(deltas).toEqual([0.05]);

    loop.pause();
    expect(counters.animationFrames).toBe(0);
    expect(scheduler.pending).toBe(false);
    loop.dispose();
  });

  it('removes every registered listener on dispose and counts them', () => {
    const counters = createNativeCounters();
    const registry = createListenerRegistry(counters, 'inputListeners');
    const added: string[] = [];
    const removed: string[] = [];
    const target: ListenerTarget = {
      addEventListener(type) {
        added.push(type);
      },
      removeEventListener(type) {
        removed.push(type);
      },
    };

    registry.on(target, 'keydown', () => undefined);
    registry.on(target, 'keyup', () => undefined);
    expect(registry.size).toBe(2);
    expect(counters.inputListeners).toBe(2);

    registry.dispose();
    expect(registry.size).toBe(0);
    expect(counters.inputListeners).toBe(0);
    expect(removed).toEqual(['keyup', 'keydown']);
    expect(added).toEqual(['keydown', 'keyup']);
  });
});
