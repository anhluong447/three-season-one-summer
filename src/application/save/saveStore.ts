/**
 * Save store on an injected synchronous storage port.
 *
 * Writes go to one new-namespace key per slot, so a failed `setItem` leaves the
 * previous save intact and a rejected load never touches live state. Legacy
 * `threeSeasons.save.*` payloads stay untouched and are only read as a
 * fallback; promoted V2 data is written on the next explicit save of that slot.
 */

import type { SaveEnvelope, SaveFailure, SaveMeta, SaveSlot } from '../../domain/save/codec';
import {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_DEPTH,
  decodeEnvelope,
  encodeEnvelope,
  legacySaveKey,
  saveKey,
  SAVE_SLOTS,
} from '../../domain/save/codec';

export interface StoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Caller-supplied check for the parts of a save only the content catalog can
 * answer: the destination map exists and its tile is enterable. The store is
 * deliberately catalog-free; `HeadlessGame` wires the engine probe here so
 * `list`, `load`, `importPayload` and `save` agree with `applyLoadedState`.
 */
export type SaveStateValidator = (state: Record<string, unknown>) => SaveFailure | null;

export interface SaveStoreOptions {
  readonly storage: StoragePort;
  readonly heroineIds: readonly string[];
  readonly maxBytes?: number;
  readonly maxDepth?: number;
  readonly validateState?: SaveStateValidator;
}

export interface SaveLoadSuccess {
  readonly ok: true;
  readonly state: Record<string, unknown>;
  readonly meta: SaveMeta;
  readonly promoted: boolean;
  readonly legacy: boolean;
}

export type SaveLoadResult = SaveLoadSuccess | { readonly ok: false; readonly reason: SaveFailure };

export interface SaveListEntry {
  readonly slot: SaveSlot;
  readonly exists: boolean;
  readonly meta?: SaveMeta;
  readonly corrupt?: boolean;
  readonly legacy?: boolean;
}

export type SaveWriteResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: SaveFailure | 'storage-denied' | 'quota' };

const TOMBSTONE = '{"threeSeasonsDeleted":true}';

export type SaveRemoveResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'storage-denied' | 'quota' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function writeFailure(error: unknown): 'storage-denied' | 'quota' {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /quota/i.test(message) ? 'quota' : 'storage-denied';
}

export class SaveStore {
  private readonly storage: StoragePort;
  private readonly heroineIds: readonly string[];
  private readonly maxBytes: number;
  private readonly maxDepth: number;
  private readonly validateState: SaveStateValidator | null;

  constructor(options: SaveStoreOptions) {
    this.storage = options.storage;
    this.heroineIds = options.heroineIds;
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    this.maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
    this.validateState = options.validateState ?? null;
  }

  slots(): readonly SaveSlot[] {
    return SAVE_SLOTS;
  }

  /** The caller-supplied catalog check, when this store has one. */
  private checkState(state: Record<string, unknown>): SaveFailure | null {
    if (this.validateState === null) return null;
    try {
      return this.validateState(state);
    } catch {
      return 'invalid-shape';
    }
  }

  /**
   * Write one slot. The encoded text is decoded again before the single
   * `setItem`, so a state `load` would reject can never replace a valid save.
   */
  save(slot: SaveSlot, state: unknown, meta: SaveMeta): SaveWriteResult {
    const envelope: SaveEnvelope = { meta, state, flowLocation: null };
    let payload: string;
    try {
      payload = encodeEnvelope(envelope);
    } catch {
      return { ok: false, reason: 'invalid-shape' };
    }
    if (payload.length > this.maxBytes) return { ok: false, reason: 'too-large' };
    const checked = decodeEnvelope(payload, { heroineIds: this.heroineIds, maxBytes: this.maxBytes, maxDepth: this.maxDepth });
    if (!checked.ok) return { ok: false, reason: checked.reason };
    const rejected = this.checkState(checked.state);
    if (rejected !== null) return { ok: false, reason: rejected };
    try {
      this.storage.setItem(saveKey(slot), payload);
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: writeFailure(error) };
    }
  }

  /** Read the new namespace first, then the untouched legacy namespace. */
  load(slot: SaveSlot): SaveLoadResult {
    let raw: string | null = null;
    let legacy = false;
    try {
      raw = this.storage.getItem(saveKey(slot));
      if (raw === null) {
        raw = this.storage.getItem(legacySaveKey(slot));
        legacy = raw !== null;
      }
    } catch {
      return { ok: false, reason: 'empty' };
    }
    if (raw === TOMBSTONE && !legacy) return { ok: false, reason: 'empty' };
    const decoded = decodeEnvelope(raw, {
      heroineIds: this.heroineIds,
      maxBytes: this.maxBytes,
      maxDepth: this.maxDepth,
    });
    if (!decoded.ok) return decoded;
    const rejected = this.checkState(decoded.state);
    if (rejected !== null) return { ok: false, reason: rejected };
    return {
      ok: true,
      state: decoded.state,
      meta: decoded.envelope.meta,
      promoted: decoded.promoted,
      legacy,
    };
  }

  list(): SaveListEntry[] {
    return SAVE_SLOTS.map((slot) => {
      const entry: SaveListEntry = { slot, exists: false };
      try {
        const raw = this.storage.getItem(saveKey(slot));
        if (raw === TOMBSTONE) return entry;
        const legacyRaw = raw === null ? this.storage.getItem(legacySaveKey(slot)) : null;
        const text = raw ?? legacyRaw;
        if (text === null) return entry;
        const decoded = decodeEnvelope(text, {
          heroineIds: this.heroineIds,
          maxBytes: this.maxBytes,
          maxDepth: this.maxDepth,
        });
        if (!decoded.ok) {
          return { slot, exists: false, corrupt: true };
        }
        // A slot `load` would reject must never be advertised as playable.
        if (this.checkState(decoded.state) !== null) {
          return { slot, exists: false, corrupt: true };
        }
        return { slot, exists: true, meta: decoded.envelope.meta, legacy: raw === null };
      } catch {
        return { slot, exists: false, corrupt: true };
      }
    });
  }

  /** Hide the slot with one atomic native-key write; never modify legacy bytes. */
  remove(slot: SaveSlot): SaveRemoveResult {
    try {
      this.storage.setItem(saveKey(slot), TOMBSTONE);
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: writeFailure(error) };
    }
  }

  exportPayload(slot: SaveSlot): string | null {
    try {
      const raw = this.storage.getItem(saveKey(slot));
      if (raw === TOMBSTONE) return null;
      return raw ?? this.storage.getItem(legacySaveKey(slot));
    } catch {
      return null;
    }
  }

  /** Explicit access to the untouched legacy copy, including hidden slots. */
  exportLegacyPayload(slot: SaveSlot): string | null {
    try {
      return this.storage.getItem(legacySaveKey(slot));
    } catch {
      return null;
    }
  }

  /** Import bounded JSON. No eval, no ambient access, no cross-origin promise. */
  importPayload(payload: string): SaveLoadResult {
    const decoded = decodeEnvelope(payload, {
      heroineIds: this.heroineIds,
      maxBytes: this.maxBytes,
      maxDepth: this.maxDepth,
    });
    if (!decoded.ok) return decoded;
    const rejected = this.checkState(decoded.state);
    if (rejected !== null) return { ok: false, reason: rejected };
    return {
      ok: true,
      state: decoded.state,
      meta: decoded.envelope.meta,
      promoted: decoded.promoted,
      legacy: false,
    };
  }

  hasAny(): boolean {
    return this.list().some((entry) => entry.exists);
  }
}

/** In-memory storage used by tests and headless tools; never persisted. */
export function createMemoryStorage(initial?: Readonly<Record<string, string>>): StoragePort {
  const data = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

export function isSaveRecord(value: unknown): value is Record<string, unknown> {
  return isRecord(value);
}
