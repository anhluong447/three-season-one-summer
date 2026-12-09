/**
 * Save envelope codec and validation.
 *
 * The envelope shape is the V1/V2 one from `SaveManager`:
 * `{ meta, state, flowLocation }`. V1 payloads are migrated on read and are
 * never rewritten in place. Parsing rejects non-finite sizes, prototype keys,
 * future formats and malformed shapes before anything reaches live state.
 */

import { migrateSaveState } from './migrate';

export const SAVE_FORMAT_VERSION = 2;
export const LEGACY_SAVE_PREFIX = 'threeSeasons.save.';
export const RENAISSANCE_SAVE_PREFIX = 'threeSeasons.renaissance.save.';
export const SAVE_SLOTS = ['auto', 1, 2, 3] as const;
export const DEFAULT_MAX_BYTES = 2_000_000;
export const DEFAULT_MAX_DEPTH = 32;

export type SaveSlot = (typeof SAVE_SLOTS)[number];

export type SaveFailure =
  | 'empty'
  | 'too-large'
  | 'too-deep'
  | 'prototype-key'
  | 'invalid-json'
  | 'not-object'
  | 'missing-state'
  | 'invalid-meta'
  | 'future-version'
  | 'invalid-shape';

export interface SaveMeta {
  version: number;
  savedAt: number;
  name: string;
  day: number;
  slot: number;
  place: string;
  hearts: readonly number[];
  [key: string]: unknown;
}

export interface SaveEnvelope {
  readonly meta: SaveMeta;
  readonly state: unknown;
  readonly flowLocation: unknown;
}

export type DecodeResult =
  | {
      readonly ok: true;
      readonly envelope: SaveEnvelope;
      readonly state: Record<string, unknown>;
      readonly promoted: boolean;
    }
  | { readonly ok: false; readonly reason: SaveFailure };

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function number(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Walks depth and rejects keys that could pollute a prototype. */
function inspect(value: unknown, depth: number, maxDepth: number): SaveFailure | null {
  if (depth > maxDepth) return 'too-deep';
  if (value === null || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const entry of value) {
      const failure = inspect(entry, depth + 1, maxDepth);
      if (failure !== null) return failure;
    }
    return null;
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) return 'prototype-key';
    const failure = inspect((value as Record<string, unknown>)[key], depth + 1, maxDepth);
    if (failure !== null) return failure;
  }
  return null;
}

export function slotKey(prefix: string, slot: SaveSlot): string {
  return prefix + slot;
}

export function saveKey(slot: SaveSlot): string {
  return slotKey(RENAISSANCE_SAVE_PREFIX, slot);
}

export function legacySaveKey(slot: SaveSlot): string {
  return slotKey(LEGACY_SAVE_PREFIX, slot);
}

/** Metadata the legacy save screen reads; hearts use the live affection rules. */
export function createSaveMeta(input: {
  readonly savedAt: number;
  readonly name: string;
  readonly day: number;
  readonly slot: number;
  readonly place: string;
  readonly hearts: readonly number[];
}): SaveMeta {
  return {
    version: SAVE_FORMAT_VERSION,
    savedAt: input.savedAt,
    name: input.name,
    day: input.day,
    slot: input.slot,
    place: input.place,
    hearts: [...input.hearts],
  };
}

export function encodeEnvelope(envelope: SaveEnvelope): string {
  return JSON.stringify(envelope);
}

/**
 * Parse and validate a raw envelope. V1 states are promoted in memory; the
 * caller decides where (if anywhere) to persist the promoted form.
 */
export function decodeEnvelope(
  text: string | null,
  options: { readonly heroineIds: readonly string[]; readonly maxBytes?: number; readonly maxDepth?: number },
): DecodeResult {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  if (text === null || text.length === 0) return { ok: false, reason: 'empty' };
  // Count UTF-16 code units; a stricter byte bound than UTF-8 for ASCII data.
  if (text.length > maxBytes) return { ok: false, reason: 'too-large' };

  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return { ok: false, reason: 'invalid-json' };
  }
  if (!isRecord(parsed)) return { ok: false, reason: 'not-object' };
  const nesting = inspect(parsed, 0, maxDepth);
  if (nesting !== null) return { ok: false, reason: nesting };

  const rawState = parsed['state'];
  if (!isRecord(rawState)) return { ok: false, reason: 'missing-state' };
  const rawMeta = parsed['meta'];
  if (rawMeta !== undefined && !isRecord(rawMeta)) return { ok: false, reason: 'invalid-meta' };

  const version = number(rawState['version'], 1);
  if (version > SAVE_FORMAT_VERSION) return { ok: false, reason: 'future-version' };

  const migration = migrateSaveState(rawState, { heroineIds: options.heroineIds });
  if (migration.state === null) return { ok: false, reason: 'invalid-shape' };

  const metaSource = rawMeta ?? {};
  const meta = createSaveMeta({
    savedAt: number(metaSource['savedAt'], 0),
    name: typeof metaSource['name'] === 'string' ? metaSource['name'] : 'Alex',
    day: number(metaSource['day'], number(migration.state['day'], 1)),
    slot: number(metaSource['slot'], number(migration.state['slot'], 0)),
    place: typeof metaSource['place'] === 'string' ? metaSource['place'] : '',
    hearts: Array.isArray(metaSource['hearts'])
      ? metaSource['hearts'].filter((entry): entry is number => typeof entry === 'number')
      : [],
  });
  const envelope: SaveEnvelope = {
    meta,
    state: migration.state,
    flowLocation: parsed['flowLocation'] ?? null,
  };
  return { ok: true, envelope, state: migration.state, promoted: migration.promoted };
}

/** Structural checks the session expects before it commits loaded state. */
export function isLoadableState(state: Record<string, unknown>): boolean {
  // Missing fields are defaulted by the state codec, exactly like legacy
  // `GameState.deserialize`; only present-but-invalid values are rejected.
  const location = state['location'];
  if (location !== undefined) {
    if (!isRecord(location)) return false;
    const map = location['map'];
    const x = location['x'];
    const y = location['y'];
    if (map !== undefined && typeof map !== 'string') return false;
    if (x !== undefined && (typeof x !== 'number' || !Number.isFinite(x))) return false;
    if (y !== undefined && (typeof y !== 'number' || !Number.isFinite(y))) return false;
  }
  const day = state['day'];
  if (day !== undefined && (typeof day !== 'number' || !Number.isFinite(day) || day < 1)) return false;
  const slot = state['slot'];
  if (slot !== undefined && (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0 || slot > 3)) return false;
  return true;
}
