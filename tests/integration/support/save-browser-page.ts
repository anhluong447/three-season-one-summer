/*
 * save-browser-page.ts — browser entry for the isolated localStorage save test.
 *
 * The page bundles the real SaveStore (and therefore the real codec and
 * tombstone) from src/; nothing here reimplements storage or deletion. The only
 * substitution is an optional failure wrapper that delegates reads to the
 * page's real localStorage and throws on the requested write, so quota and
 * denied paths exercise the production error handling without a fake store.
 */

import { SaveStore, type StoragePort } from '../../../src/application/save/saveStore';
import { legacySaveKey, saveKey, type SaveSlot } from '../../../src/domain/save/codec';

interface BrowserLocalStorage extends StoragePort {
  readonly length: number;
  key(index: number): string | null;
  clear(): void;
}

declare const localStorage: BrowserLocalStorage;

const HEROINE_IDS: readonly string[] = ['mira', 'yuki', 'rin'];
const TOMBSTONE = '{"threeSeasonsDeleted":true}';

type FailureMode = 'quota' | 'denied';

function slot(value: number | 'auto'): SaveSlot {
  return value === 'auto' ? 'auto' : (value as 1 | 2 | 3);
}

function realStorage(): StoragePort {
  return {
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
    removeItem: (key) => localStorage.removeItem(key),
  };
}

/** Delegates to the real store, then throws a real-looking write failure. */
function failingStorage(mode: FailureMode): StoragePort {
  const real = realStorage();
  return {
    getItem: (key) => real.getItem(key),
    setItem: () => {
      const error = new Error(
        mode === 'quota'
          ? 'QuotaExceededError: the browser storage quota was exceeded'
          : 'SecurityError: storage access is denied in this document',
      );
      error.name = mode === 'quota' ? 'QuotaExceededError' : 'SecurityError';
      throw error;
    },
    removeItem: (key) => real.removeItem(key),
  };
}

function store(mode?: FailureMode): SaveStore {
  return new SaveStore({
    storage: mode === undefined ? realStorage() : failingStorage(mode),
    heroineIds: HEROINE_IDS,
  });
}

const harness = {
  tombstone: TOMBSTONE,
  key(slotValue: number | 'auto'): string {
    return saveKey(slot(slotValue));
  },
  legacyKey(slotValue: number | 'auto'): string {
    return legacySaveKey(slot(slotValue));
  },
  clear(): void {
    localStorage.clear();
  },
  raw(key: string): string | null {
    return localStorage.getItem(key);
  },
  setRaw(key: string, value: string): void {
    localStorage.setItem(key, value);
  },
  removeRaw(key: string): void {
    localStorage.removeItem(key);
  },
  keys(): string[] {
    const out: string[] = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key !== null) out.push(key);
    }
    return out.sort();
  },
  load(slotValue: number | 'auto', mode?: FailureMode) {
    return store(mode).load(slot(slotValue));
  },
  list(mode?: FailureMode) {
    return store(mode).list();
  },
  remove(slotValue: number | 'auto', mode?: FailureMode) {
    return store(mode).remove(slot(slotValue));
  },
  hasAny(mode?: FailureMode) {
    return store(mode).hasAny();
  },
  exportPayload(slotValue: number | 'auto', mode?: FailureMode) {
    return store(mode).exportPayload(slot(slotValue));
  },
  exportLegacyPayload(slotValue: number | 'auto', mode?: FailureMode) {
    return store(mode).exportLegacyPayload(slot(slotValue));
  },
  save(slotValue: number | 'auto', stateJson: string, metaJson: string, mode?: FailureMode) {
    return store(mode).save(slot(slotValue), JSON.parse(stateJson), JSON.parse(metaJson));
  },
};

const globalScope = globalThis as { __saveBrowserHarness?: typeof harness };
globalScope.__saveBrowserHarness = harness;
