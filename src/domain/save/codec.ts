/**
 * Save envelope codec and validation.
 *
 * The envelope shape is the V1/V2 one from `SaveManager`:
 * `{ meta, state, flowLocation }`. V1 payloads are migrated on read and are
 * never rewritten in place. Parsing rejects non-finite sizes, prototype keys,
 * future formats and malformed shapes before anything reaches live state.
 */

import { legacyNumberValue, migrateSaveState } from './migrate';
import { saveContainerFailure, stateShapeFailure } from './stateShape';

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
  | 'invalid-shape'
  | 'unknown-map'
  | 'blocked-location';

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

const LEGACY_NUMERIC_KEYS = ['day', 'slot', 'money'] as const;
const LEGACY_STAT_KEYS = ['charm', 'intellect', 'fitness'] as const;

/**
 * V1 migration reads these shallow scalars with `legacyNumberValue`, so a typed
 * value (an object such as `{"toString":1,"valueOf":1}`, an array, a boolean)
 * could only be silently defaulted. Reject it before coercion instead of
 * invoking a conversion hook or discarding supplied data. Container types are
 * checked separately by `saveContainerFailure`.
 */
function legacyFieldFailure(state: Record<string, unknown>): SaveFailure | null {
  if (state['version'] !== undefined && legacyNumberValue(state['version']) === null) return 'invalid-shape';
  for (const key of LEGACY_NUMERIC_KEYS) {
    if (state[key] !== undefined && legacyNumberValue(state[key]) === null) return 'invalid-shape';
  }
  const stats = state['stats'];
  if (isRecord(stats)) {
    for (const key of LEGACY_STAT_KEYS) {
      if (stats[key] !== undefined && legacyNumberValue(stats[key]) === null) return 'invalid-shape';
    }
  }
  // V1 promotion deletes or overwrites selected flags (`romance_*` on `lost_*`,
  // `near_*`/`rival_*` in several branches) before the post-migration walk. A
  // malformed supplied flag value has to be rejected while it is still visible;
  // otherwise migration silently discards authored data.
  const flags = state['flags'];
  if (isRecord(flags)) {
    for (const key of Object.keys(flags)) {
      const value = flags[key];
      const primitive =
        typeof value === 'boolean' ||
        typeof value === 'string' ||
        (typeof value === 'number' && Number.isFinite(value));
      if (!primitive) return 'invalid-shape';
    }
  }
  return null;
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

  const version = legacyNumberValue(rawState['version']) ?? 1;
  if (version > SAVE_FORMAT_VERSION) return { ok: false, reason: 'future-version' };

  // V2 fields are validated on the encoded form, before migration can clamp,
  // default or coerce them. V1 keeps the shipped coercion for legacy scalars
  // but never accepts a present container migration would replace.
  if (version >= SAVE_FORMAT_VERSION) {
    if (stateShapeFailure(rawState) !== null) return { ok: false, reason: 'invalid-shape' };
  } else {
    if (saveContainerFailure(rawState) !== null) return { ok: false, reason: 'invalid-shape' };
    if (legacyFieldFailure(rawState) !== null) return { ok: false, reason: 'invalid-shape' };
  }

  let migration: ReturnType<typeof migrateSaveState>;
  try {
    migration = migrateSaveState(rawState, { heroineIds: options.heroineIds });
  } catch {
    return { ok: false, reason: 'invalid-shape' };
  }
  if (migration.state === null) return { ok: false, reason: 'invalid-shape' };
  if (stateShapeFailure(migration.state) !== null) return { ok: false, reason: 'invalid-shape' };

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
