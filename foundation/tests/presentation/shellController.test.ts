import { describe, expect, it } from 'vitest';
import { createStore } from '@presentation/ui/store.ts';
import { createShellController } from '@presentation/game/shellController.ts';
import { INITIAL_SHELL_MODEL, type RuntimeStatus, type ShellModel } from '@presentation/game/shellViewState.ts';
import type { ShellRuntimeControl } from '@presentation/game/shellController.ts';

/*
 * Unit tests for the shell controller's lifecycle: boot, failure, reload
 * generation and dispose. The runtime is a port fake, so no DOM or browser is
 * involved; the controller is the only object that may drive the embedded
 * runtime's lifecycle.
 */

interface Deferred {
  resolve(): void;
  reject(error: unknown): void;
}

interface RuntimeHarness {
  readonly runtime: ShellRuntimeControl;
  readonly calls: { start: number; reload: number; dispose: number };
  readonly starts: Deferred[];
  readonly reloads: Deferred[];
  readonly statusListenerCount: () => number;
  emitStatus(next: RuntimeStatus): void;
}

const TITLE_STATUS: RuntimeStatus = Object.freeze({
  gamePhase: 'title',
  day: 1,
  slot: 'Buổi sáng',
  place: 'Phòng Của Bạn',
});

function createRuntime(): RuntimeHarness {
  const calls = { start: 0, reload: 0, dispose: 0 };
  const starts: Deferred[] = [];
  const reloads: Deferred[] = [];
  const statusListeners = new Set<(status: RuntimeStatus) => void>();
  let status: RuntimeStatus = TITLE_STATUS;

  const runtime: ShellRuntimeControl = {
    start() {
      calls.start += 1;
      return new Promise<void>((resolve, reject) => {
        starts.push({ resolve, reject });
      });
    },
    readStatus() {
      return status;
    },
    subscribeStatus(listener) {
      statusListeners.add(listener);
      return () => {
        statusListeners.delete(listener);
      };
    },
    reload() {
      calls.reload += 1;
      return new Promise<void>((resolve, reject) => {
        reloads.push({ resolve, reject });
      });
    },
    dispose() {
      calls.dispose += 1;
    },
  };

  return {
    runtime,
    calls,
    starts,
    reloads,
    statusListenerCount: () => statusListeners.size,
    emitStatus(next) {
      status = next;
      for (const listener of Array.from(statusListeners)) listener(next);
    },
  };
}

function createHarness() {
  const runtime = createRuntime();
  const store = createStore<ShellModel>(INITIAL_SHELL_MODEL);
  const errors: string[] = [];
  const controller = createShellController({
    store,
    runtime: runtime.runtime,
    onError: (_error, context) => errors.push(context),
  });
  return { runtime, store, controller, errors };
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('shell controller boot', () => {
  it('publishes booting, then ready with the runtime status', async () => {
    const { runtime, store, controller, errors } = createHarness();
    controller.start();
    expect(store.get().phase).toBe('booting');
    expect(runtime.calls.start).toBe(1);
    runtime.starts[0]?.resolve();
    await flush();
    expect(store.get()).toMatchObject({ phase: 'ready', status: TITLE_STATUS, error: null });
    expect(runtime.statusListenerCount()).toBe(1);
    expect(errors).toEqual([]);
  });

  it('turns a rejected boot into an error phase and reports it', async () => {
    const { runtime, store, controller, errors } = createHarness();
    controller.start();
    runtime.starts[0]?.reject(new Error('legacy artifact failed to boot'));
    await flush();
    expect(store.get().phase).toBe('error');
    expect(store.get().error).toBe('legacy artifact failed to boot');
    expect(runtime.statusListenerCount()).toBe(0);
    expect(errors).toEqual(['runtime-boot']);
  });

  it('turns a synchronous start throw into an error phase without a subscription', () => {
    const { runtime, store, controller } = createHarness();
    (runtime.runtime as { start: () => Promise<void> }).start = () => {
      throw new Error('runtime unavailable');
    };
    controller.start();
    expect(store.get()).toMatchObject({ phase: 'error', error: 'runtime unavailable' });
    expect(runtime.statusListenerCount()).toBe(0);
  });

  it('ignores a stale boot that resolves after a reload', async () => {
    const { runtime, store, controller } = createHarness();
    controller.start();
    controller.dispatch({ type: 'reload-runtime' });
    expect(store.get().phase).toBe('booting');
    runtime.starts[0]?.resolve();
    await flush();
    expect(store.get().phase).toBe('booting');
    expect(runtime.statusListenerCount()).toBe(0);
    runtime.reloads[0]?.resolve();
    await flush();
    expect(store.get().phase).toBe('ready');
    expect(runtime.statusListenerCount()).toBe(1);
  });
});

describe('shell controller dispose', () => {
  it('disposes the runtime once, stops status and ignores later events', async () => {
    const { runtime, store, controller } = createHarness();
    controller.start();
    runtime.starts[0]?.resolve();
    await flush();
    expect(store.get().phase).toBe('ready');
    runtime.emitStatus({ ...TITLE_STATUS, gamePhase: 'exploration' });
    expect(store.get().status?.gamePhase).toBe('exploration');

    controller.dispatch({ type: 'dispose' });
    controller.dispose();
    expect(runtime.calls.dispose).toBe(1);
    expect(store.get().phase).toBe('disposed');
    expect(runtime.statusListenerCount()).toBe(0);

    runtime.emitStatus({ ...TITLE_STATUS, gamePhase: 'ending' });
    expect(store.get().phase).toBe('disposed');
    expect(store.get().status).toBeNull();
  });

  it('does not flip to ready when the in-flight boot completes after dispose', async () => {
    const { runtime, store, controller } = createHarness();
    controller.start();
    controller.dispatch({ type: 'dispose' });
    runtime.starts[0]?.resolve();
    await flush();
    expect(store.get().phase).toBe('disposed');
    expect(runtime.statusListenerCount()).toBe(0);
  });
});
