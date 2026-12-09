/**
 * Native page lifecycle.
 *
 * Pausing on blur/hidden/pointer-lock exit releases held movement, so a tab
 * switch cannot keep dispatching frames or bank phantom steps. `pagehide`
 * disposes the game exactly once; a BFCache restore is handled by the entry
 * point, which reloads rather than reviving a disposed runtime.
 */

import type { NativeCounters } from './diagnostics';
import { createListenerRegistry } from './listeners';

export interface NativeLifecycle {
  dispose(): void;
}

export interface NativeLifecycleOptions {
  readonly window: Window;
  readonly document: Document;
  readonly counters: NativeCounters;
  readonly onPause: () => void;
  readonly onDispose: () => void;
}

export function createNativeLifecycle(options: NativeLifecycleOptions): NativeLifecycle {
  const registry = createListenerRegistry(options.counters, 'lifecycleListeners');
  const { window: win, document: doc, onPause, onDispose } = options;
  let disposed = false;

  const pause = (): void => {
    if (disposed) return;
    onPause();
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    registry.dispose();
    onDispose();
  };

  registry.on<PageTransitionEvent>(win, 'pagehide', dispose);
  registry.on<Event>(win, 'blur', pause);
  registry.on<Event>(doc, 'visibilitychange', () => {
    if (doc.visibilityState === 'hidden') pause();
  });
  registry.on<Event>(doc, 'pointerlockchange', () => {
    if (doc.pointerLockElement === null) pause();
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      registry.dispose();
    },
  };
}
