/**
 * Tracked DOM listeners.
 *
 * Every listener the native presentation adds goes through a registry, so the
 * composition root can remove exactly what it added and the diagnostics can
 * prove zero active listeners after teardown.
 */

import type { NativeCounters } from './diagnostics';

export type CounterBucket = 'inputListeners' | 'lifecycleListeners' | 'viewListeners';

export interface ListenerTarget {
  addEventListener(type: string, handler: EventListener, options?: AddEventListenerOptions): void;
  removeEventListener(type: string, handler: EventListener, options?: AddEventListenerOptions): void;
}

export interface ListenerRegistry {
  /** Register one listener; the same target/type/handler is removed on dispose. */
  on<T extends Event>(
    target: ListenerTarget,
    type: string,
    handler: (event: T) => void,
    options?: AddEventListenerOptions,
  ): void;
  dispose(): void;
  readonly size: number;
}

interface Registration {
  readonly target: ListenerTarget;
  readonly type: string;
  readonly wrapped: EventListener;
  readonly options: AddEventListenerOptions | undefined;
}

export function createListenerRegistry(counters: NativeCounters, bucket: CounterBucket): ListenerRegistry {
  const registrations: Registration[] = [];
  let disposed = false;

  return {
    on<T extends Event>(
      target: ListenerTarget,
      type: string,
      handler: (event: T) => void,
      options?: AddEventListenerOptions,
    ): void {
      if (disposed) return;
      const wrapped: EventListener = (event) => handler(event as T);
      target.addEventListener(type, wrapped, options);
      registrations.push({ target, type, wrapped, options });
      counters[bucket] += 1;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      while (registrations.length > 0) {
        const entry = registrations.pop();
        if (entry === undefined) break;
        entry.target.removeEventListener(entry.type, entry.wrapped, entry.options);
        counters[bucket] -= 1;
      }
    },

    get size(): number {
      return registrations.length;
    },
  };
}
