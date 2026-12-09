/**
 * Browser platform adapters for the native composition root.
 *
 * Application and presentation receive these through injection; nothing below
 * the bootstrap layer touches `window`, `localStorage`, the clock or the RNG
 * directly. The native save path uses the same `StoragePort` contract as the
 * headless tests, so one implementation owns the `threeSeasons.renaissance.*`
 * namespace.
 */

import type { StoragePort } from '../../application/save/saveStore';

export interface NativePlatform {
  readonly clock: { readonly now: () => number };
  readonly random: { readonly next: () => number };
  readonly storage: StoragePort;
}

export function createBrowserPlatform(win: Window): NativePlatform {
  // Accessing `localStorage` itself can throw (blocked storage). Let that failure
  // reach the composition root so boot fails visibly instead of half-starting.
  const storage = win.localStorage;
  return {
    clock: { now: () => Date.now() },
    random: { next: () => Math.random() },
    storage: {
      getItem: (key) => storage.getItem(key),
      setItem: (key, value) => {
        storage.setItem(key, value);
      },
      removeItem: (key) => {
        storage.removeItem(key);
      },
    },
  };
}
