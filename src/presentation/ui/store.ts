/*
 * store.ts — a minimal typed external store for the shell's view state.
 *
 * The shell is not a general event bus: updates take a reducer, listeners get
 * the new immutable state, and a disposed store rejects further updates. This
 * is intentionally smaller than React/Redux because the shell has one screen.
 */

export type StoreListener<T> = (state: T) => void;

export interface Store<T> {
  get(): T;
  set(reduce: (state: T) => T): T;
  subscribe(listener: StoreListener<T>): () => void;
  dispose(): void;
}

export interface StoreOptions {
  /** Called when one listener throws; other listeners still receive the update. */
  readonly onListenerError?: (error: unknown) => void;
}

export function createStore<T>(initial: T, options: StoreOptions = {}): Store<T> {
  let state = initial;
  let listeners: StoreListener<T>[] = [];
  let disposed = false;

  return {
    get() {
      return state;
    },

    set(reduce) {
      if (disposed) return state;
      const next = reduce(state);
      if (Object.is(next, state)) return state;
      state = next;
      // Snapshot so a listener that subscribes or unsubscribes cannot skip or
      // repeat a notification within this update.
      const current = listeners.slice();
      for (const listener of current) {
        try {
          listener(state);
        } catch (error) {
          options.onListenerError?.(error);
        }
      }
      return state;
    },

    subscribe(listener) {
      if (disposed) return () => {};
      listeners.push(listener);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        listeners = listeners.filter((entry) => entry !== listener);
      };
    },

    dispose() {
      disposed = true;
      listeners = [];
    },
  };
}
