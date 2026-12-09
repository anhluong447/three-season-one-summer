/*
 * shellController.ts — intent dispatch for the compatibility shell.
 *
 * The controller owns shell lifecycle only: boot, runtime status mirroring,
 * reload and dispose. It never mutates gameplay; the embedded legacy runtime is
 * the single writer. Every async continuation checks its generation so a
 * reload or dispose cannot be overwritten by a stale boot.
 */

import type { Store } from '../ui/store';
import type { RuntimeStatus, ShellModel } from './shellViewState';

/** What the shell needs from the embedded runtime, expressed as its own port. */
export interface ShellRuntimeControl {
  /** Boot the runtime; resolves only when the embedded game is interactive. */
  start(): Promise<void>;
  /** Current read-only mirror. */
  readStatus(): RuntimeStatus;
  /** Subscribe to status changes; returns an unsubscribe function. */
  subscribeStatus(listener: (status: RuntimeStatus) => void): () => void;
  /** Tear down and boot a fresh runtime, keeping the same shell. */
  reload(): Promise<void>;
  dispose(): void;
}

export type ShellIntent =
  | { readonly type: 'reload-runtime' }
  | { readonly type: 'dispose' };

export interface ShellControllerOptions {
  readonly store: Store<ShellModel>;
  readonly runtime: ShellRuntimeControl;
  readonly onError?: (error: unknown, context: string) => void;
}

export interface ShellController {
  start(): void;
  dispatch(intent: ShellIntent): void;
  dispose(): void;
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  if (typeof error === 'string' && error.length > 0) return error;
  return 'The embedded legacy runtime failed to start.';
}

export function createShellController(options: ShellControllerOptions): ShellController {
  const { store, runtime, onError } = options;
  let generation = 0;
  let started = false;
  let unsubscribeStatus: (() => void) | null = null;

  const report = (error: unknown, context: string): void => {
    try {
      onError?.(error, context);
    } catch {
      // Diagnostics must never break the shell.
    }
  };

  const stopStatusSubscription = (): void => {
    const unsubscribe = unsubscribeStatus;
    unsubscribeStatus = null;
    if (!unsubscribe) return;
    try {
      unsubscribe();
    } catch (error) {
      report(error, 'unsubscribe-status');
    }
  };

  const applyStatus = (status: RuntimeStatus): void => {
    store.set((state) => (state.phase === 'ready' ? { ...state, status } : state));
  };

  const subscribeStatus = (): void => {
    stopStatusSubscription();
    unsubscribeStatus = runtime.subscribeStatus((status) => {
      try {
        applyStatus(status);
      } catch (error) {
        report(error, 'apply-status');
      }
    });
    applyStatus(runtime.readStatus());
  };

  const fail = (error: unknown, gen: number): void => {
    if (gen !== generation) return;
    stopStatusSubscription();
    store.set((state) => ({
      ...state,
      phase: 'error',
      status: null,
      error: describeError(error),
    }));
    report(error, 'runtime-boot');
  };

  const boot = (gen: number): void => {
    let pending: Promise<void>;
    try {
      pending = runtime.start();
    } catch (error) {
      fail(error, gen);
      return;
    }
    pending.then(
      () => {
        if (gen !== generation) return;
        // Publish `ready` before the initial status: applyStatus only accepts
        // updates in that phase, and the bridge emits only on change, so a
        // status read before this point would otherwise be dropped until the
        // legacy UI next changes mode.
        store.set((state) => ({ ...state, phase: 'ready', error: null }));
        try {
          subscribeStatus();
        } catch (error) {
          fail(error, gen);
        }
      },
      (error: unknown) => fail(error, gen),
    );
  };

  const reload = (): void => {
    const gen = ++generation;
    stopStatusSubscription();
    store.set((state) => ({ ...state, phase: 'booting', status: null, error: null }));
    let pending: Promise<void>;
    try {
      pending = runtime.reload();
    } catch (error) {
      fail(error, gen);
      return;
    }
    pending.then(
      () => {
        if (gen !== generation) return;
        store.set((state) => ({ ...state, phase: 'ready', error: null }));
        try {
          subscribeStatus();
        } catch (error) {
          fail(error, gen);
        }
      },
      (error: unknown) => fail(error, gen),
    );
  };

  const dispose = (): void => {
    if (!started) return;
    started = false;
    generation += 1;
    stopStatusSubscription();
    try {
      runtime.dispose();
    } catch (error) {
      report(error, 'runtime-dispose');
    }
    store.set((state) => ({ ...state, phase: 'disposed', status: null }));
  };

  return {
    start() {
      if (started) return;
      started = true;
      const gen = ++generation;
      store.set((state) => ({ ...state, phase: 'booting', error: null }));
      boot(gen);
    },

    dispatch(intent) {
      switch (intent.type) {
        case 'reload-runtime':
          reload();
          return;
        case 'dispose':
          dispose();
          return;
        default: {
          const never: never = intent;
          return never;
        }
      }
    },

    dispose,
  };
}
