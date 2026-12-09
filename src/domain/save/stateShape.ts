/**
 * Structural contract for a saved playthrough.
 *
 * Two callers share these rules:
 *  - `SaveStore` validates a migrated V1/V2 payload before it advertises a
 *    slot (`list`), returns it (`load`) or imports it (`importPayload`);
 *  - `GameEngine.applyLoadedState` validates the fully normalized shape its
 *    probe produces before anything is committed to live state.
 *
 * Absent fields stay legacy-compatible: `GameState.deserialize` fills them
 * from defaults exactly as the shipped `GameState` does. Present-but-invalid
 * values are rejected because the session snapshot deep-copies them after the
 * load (`photos: 1`, `relationship.mira: {}`), so accepting them would mutate
 * live state and then throw, losing the previous save. A supplied psychology
 * record must carry every member its service and the snapshot clone read
 * (`rival.influence`, a rumor's `expiresDay`/`heardBy`, a memory's `day`):
 * only whole records are default-filled, never the members of one. Gift
 * knowledge keeps the legacy bare-level entry verbatim; later gameplay writes
 * through an entry guard instead of assuming every value is a record.
 */

import type { SaveFailure } from './codec';

type Rec = Record<string, unknown>;
type Check = (value: unknown) => boolean;

/** Every key `GameState.serialize` writes; normalized probes must have all. */
const STATE_KEYS = [
  'version',
  'playerName',
  'day',
  'slot',
  'money',
  'stats',
  'affection',
  'relationship',
  'rival',
  'promises',
  'rumors',
  'memories',
  'meaningfulContact',
  'flags',
  'inventory',
  'journal',
  'forecast',
  'location',
  'seen',
  'eventLog',
  'talkCount',
  'talkedToday',
  'giftedToday',
  'outingLast',
  'friends',
  'npcChat',
  'collected',
  'photos',
  'knowledge',
  'ending',
  'playSlots',
  'rngState',
] as const;

/**
 * Present top-level containers keep their type: `migrateSaveState` replaces a
 * malformed container with a default, so a save could pass validation in its
 * repaired form while the caller's original bytes are what get stored.
 */
const RECORD_CONTAINERS = [
  'stats',
  'flags',
  'inventory',
  'affection',
  'relationship',
  'rival',
  'promises',
  'rumors',
  'memories',
  'meaningfulContact',
  'seen',
  'eventLog',
  'talkCount',
  'talkedToday',
  'giftedToday',
  'outingLast',
  'friends',
  'npcChat',
  'collected',
  'knowledge',
] as const;
const ARRAY_CONTAINERS = ['journal', 'photos'] as const;

/** `addStat` clamps every level to `config.statCap` (10 in the shipped data). */
const STAT_NAMES = ['charm', 'intellect', 'fitness'] as const;
const STAT_CAP = 10;

/** Gameplay bounds the rule services enforce on every write. */
const AFFECTION_MIN = 0;
const AFFECTION_MAX = 100;
const RELATIONSHIP_MIN = 0;
const RELATIONSHIP_MAX = 100;
/** `data/config.json` days = 30; the clock can advance one extra day to end. */
const MAX_DAY = 31;
const MAX_MONEY = 1_000_000_000;
const MAX_ITEM_COUNT = 999;
const MAX_PLAY_SLOTS = 4 * MAX_DAY;
const MAX_RNG_STATE = 0xffffffff;
const SLOT_VOCABULARY = ['morning', 'afternoon', 'evening', 'night'] as const;

function isRec(value: unknown): value is Rec {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isInt(min: number, max: number): Check {
  return (value) =>
    typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isSlotName(value: unknown): boolean {
  return SLOT_VOCABULARY.some((slot) => slot === value);
}

function isStr(value: unknown): boolean {
  return typeof value === 'string';
}

function isBool(value: unknown): boolean {
  return typeof value === 'boolean';
}

function nullable(check: Check): Check {
  return (value) => value === null || check(value);
}

function arrayOf(value: unknown, check: Check): boolean {
  return Array.isArray(value) && value.every((entry) => check(entry));
}

function recordOf(value: unknown, check: Check): boolean {
  return isRec(value) && Object.keys(value).every((key) => check(value[key]));
}

/** Absent keys keep their legacy default; a present key must be well formed. */
function present(record: Rec, key: string, check: Check): boolean {
  const value = record[key];
  return value === undefined || check(value);
}

/**
 * `migrateSaveState` clamps the three stats, so a V2 value outside `0..10` can
 * only describe a state that a load would silently rewrite. Bounded in the
 * shape walk because the engine clamps them too, on every write path.
 */
function statsOk(value: unknown): boolean {
  if (!isRec(value) || !recordOf(value, isNum)) return false;
  return STAT_NAMES.every((name) => {
    const level = value[name];
    return level === undefined || isInt(0, STAT_CAP)(level);
  });
}

/**
 * `cloneScar` copies `steps` with `.slice()` and the repair flow reads every
 * scalar, so every member is required; only the whole record is default-filled.
 */
function scarOk(value: unknown): boolean {
  return (
    isRec(value) &&
    arrayOf(value['steps'], isStr) &&
    isStr(value['id']) &&
    isStr(value['name']) &&
    isNum(value['severity']) &&
    isNum(value['originDay']) &&
    isBool(value['acknowledged']) &&
    isNum(value['repairStepIndex']) &&
    isBool(value['repaired']) &&
    isNum(value['residualImpact'])
  );
}

/**
 * A supplied heroine record is copied wholesale by `deserialize` and then read
 * member by member (`cloneRelationship`), so every member is required.
 */
function relationshipOk(value: unknown): boolean {
  return recordOf(value, (entry) => {
    if (!isRec(entry)) return false;
    return (
      isInt(RELATIONSHIP_MIN, RELATIONSHIP_MAX)(entry['trust']) &&
      isInt(RELATIONSHIP_MIN, RELATIONSHIP_MAX)(entry['security']) &&
      isInt(RELATIONSHIP_MIN, RELATIONSHIP_MAX)(entry['resentment']) &&
      isStr(entry['commitment']) &&
      isStr(entry['status']) &&
      arrayOf(entry['scars'], scarOk) &&
      nullable(isNum)(entry['lastMeaningfulContactDay']) &&
      isNum(entry['neglectDays']) &&
      nullable(isNum)(entry['lastRepairedDay'])
    );
  });
}

/**
 * `cloneRival` copies `intel` with `.slice()` and `RivalManager` runs arithmetic
 * and phase comparisons on every scalar, so those members are required. The
 * optional bookkeeping fields are typed only when present.
 */
function rivalOk(value: unknown): boolean {
  return recordOf(value, (entry) => {
    if (!isRec(entry)) return false;
    return (
      arrayOf(entry['intel'], isStr) &&
      isStr(entry['phase']) &&
      isNum(entry['interest']) &&
      isNum(entry['influence']) &&
      isStr(entry['strategy']) &&
      nullable(isNum)(entry['lastActionDay']) &&
      isNum(entry['warningCount']) &&
      nullable(isStr)(entry['confrontationOutcome']) &&
      isNum(entry['daysInPhase']) &&
      present(entry, 'warningDay', nullable(isNum)) &&
      present(entry, 'cooldownUntilDay', isNum) &&
      present(entry, 'lastDeescalatedDay', nullable(isNum)) &&
      present(entry, 'lastAction', nullable(isStr)) &&
      present(entry, 'lastActionDays', (days) => recordOf(days, isNum))
    );
  });
}

/**
 * `clonePromise` copies four authored arrays with `.slice()`, and
 * `PromiseManager` reads the status scalars, so those are required; authored
 * description fields stay optional as the type declares them. `slots` is
 * bounded to the closed slot vocabulary: settlement takes its maximum and an
 * unbounded or unknown slot list could throw or miss on the wrong slot.
 */
function slotsOk(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > SLOT_VOCABULARY.length) return false;
  if (!value.every((slot) => isSlotName(slot))) return false;
  return new Set(value).size === value.length;
}

function promiseOk(value: unknown): boolean {
  if (!isRec(value)) return false;
  return (
    slotsOk(value['slots']) &&
    arrayOf(value['effectsOnComplete'], isStr) &&
    arrayOf(value['effectsOnMiss'], isStr) &&
    arrayOf(value['effectsOnCancel'], isStr) &&
    isStr(value['id']) &&
    isStr(value['owner']) &&
    isStr(value['status']) &&
    isNum(value['createdDay']) &&
    nullable(isNum)(value['acceptedDay']) &&
    isBool(value['hasConflict']) &&
    present(value, 'title', isStr) &&
    present(value, 'desc', isStr) &&
    present(value, 'dueDay', isNum) &&
    present(value, 'place', isStr) &&
    present(value, 'targetEvent', isStr) &&
    present(value, 'importance', isStr) &&
    present(value, 'resolvedDay', isNum) &&
    present(value, 'cancelReason', isStr) &&
    present(value, 'history', (history) => arrayOf(history, isRec))
  );
}

/** `PromiseManager` appends `{id, status, day}` completion rows. */
function promiseHistoryOk(value: unknown): boolean {
  return isRec(value) && isStr(value['id']) && isStr(value['status']) && isNum(value['day']);
}

function promisesOk(value: unknown): boolean {
  if (!isRec(value)) return false;
  return (
    present(value, 'byId', (byId) => recordOf(byId, promiseOk)) &&
    present(value, 'history', (history) => arrayOf(history, promiseHistoryOk))
  );
}

/**
 * `cloneRumor` copies `subjects`, `heardBy` and `believedBy` with `.slice()`;
 * `RumorManager` spreads with `heardBy.push(...)`, compares `expiresDay` and
 * scales by `strength`. A record missing one of those yields NaN arithmetic or
 * a thrown `push`, and never expires. Authored text fields stay optional.
 */
function rumorOk(value: unknown): boolean {
  if (!isRec(value)) return false;
  return (
    arrayOf(value['subjects'], isStr) &&
    arrayOf(value['heardBy'], isStr) &&
    arrayOf(value['believedBy'], isStr) &&
    isStr(value['id']) &&
    isStr(value['templateId']) &&
    isStr(value['truth']) &&
    isNum(value['strength']) &&
    isNum(value['createdDay']) &&
    isNum(value['expiresDay']) &&
    isBool(value['resolved']) &&
    isBool(value['debunked']) &&
    present(value, 'origin', isStr) &&
    present(value, 'claim', isStr) &&
    present(value, 'sourceNpc', isStr) &&
    present(value, 'text', isStr)
  );
}

/** `RumorManager` appends `{day, type, id}` lifecycle rows. */
function rumorHistoryOk(value: unknown): boolean {
  return isRec(value) && isNum(value['day']) && isStr(value['type']) && isStr(value['id']);
}

function rumorsOk(value: unknown): boolean {
  if (!isRec(value)) return false;
  return (
    present(value, 'active', (active) => arrayOf(active, rumorOk)) &&
    present(value, 'knownByPlayer', (known) => arrayOf(known, isStr)) &&
    present(value, 'history', (history) => arrayOf(history, rumorHistoryOk))
  );
}

/**
 * `cloneMemory` copies `participants` with `.slice()`; the journal and mood
 * readers consume `day`/`slot`/`heroine`, so every member is required.
 */
function memoryOk(value: unknown): boolean {
  return (
    isRec(value) &&
    arrayOf(value['participants'], isStr) &&
    isStr(value['id']) &&
    isStr(value['name']) &&
    isStr(value['desc']) &&
    nullable(isStr)(value['heroine']) &&
    isNum(value['day']) &&
    isNum(value['slot']) &&
    isBool(value['witnessed'])
  );
}

function memoriesOk(value: unknown): boolean {
  if (!isRec(value)) return false;
  return (
    present(value, 'recorded', (recorded) => arrayOf(recorded, memoryOk)) &&
    present(value, 'scars', (scars) =>
      recordOf(scars, (perHeroine) => recordOf(perHeroine, scarOk)),
    )
  );
}

/** `cloneContact` maps `history`; `RivalManager` increments `count` and reads the rest. */
function contactEntryOk(value: unknown): boolean {
  return (
    isRec(value) &&
    isNum(value['day']) &&
    isNum(value['slot']) &&
    isStr(value['kind']) &&
    isStr(value['actionId'])
  );
}

function contactOk(value: unknown): boolean {
  return (
    isRec(value) &&
    arrayOf(value['history'], contactEntryOk) &&
    isNum(value['count']) &&
    nullable(isNum)(value['lastDay']) &&
    recordOf(value['processedActions'], isBool)
  );
}

function journalOk(value: unknown): boolean {
  return (
    isRec(value) &&
    present(value, 'key', nullable(isStr)) &&
    present(value, 'day', isNum) &&
    present(value, 'slot', isNum) &&
    present(value, 'type', nullable(isStr)) &&
    present(value, 'title', isStr) &&
    present(value, 'text', isStr)
  );
}

function photoOk(value: unknown): boolean {
  return (
    isRec(value) &&
    present(value, 'id', isStr) &&
    present(value, 'day', isNum) &&
    present(value, 'slot', isNum) &&
    present(value, 'map', isStr) &&
    present(value, 'place', isStr) &&
    present(value, 'who', nullable(isStr)) &&
    present(value, 'img', nullable(isStr))
  );
}

function eventLogEntryOk(value: unknown): boolean {
  return (
    isRec(value) &&
    present(value, 'count', isNum) &&
    present(value, 'lastDay', isNum) &&
    present(value, 'lastSlot', isNum)
  );
}

function collectionStampOk(value: unknown): boolean {
  return isRec(value) && present(value, 'day', isNum) && present(value, 'slot', isNum);
}

function sightingOk(value: unknown): boolean {
  return (
    isRec(value) &&
    present(value, 'map', isStr) &&
    present(value, 'anchor', isStr) &&
    present(value, 'weather', isStr)
  );
}

/**
 * `knowledge.gifts[heroine]` is a map of item → level that gameplay mutates.
 * V1 saves may hold a bare numeric level (`{mira: 2}`), which is preserved
 * verbatim; every other entry must be a map with scalar levels, so a later
 * write never lands on a primitive or array.
 */
function giftKnowledgeOk(value: unknown): boolean {
  if (!isRec(value)) return false;
  return Object.keys(value).every((heroine) => {
    const entry = value[heroine];
    if (isNum(entry)) return true;
    return isRec(entry) && Object.keys(entry).every((item) => isStr(entry[item]) || isNum(entry[item]));
  });
}

function knowledgeOk(value: unknown): boolean {
  if (!isRec(value)) return false;
  return (
    present(value, 'schedule', (schedule) =>
      recordOf(schedule, (sightings) => recordOf(sightings, sightingOk)),
    ) &&
    present(value, 'bio', isRec) &&
    present(value, 'gifts', giftKnowledgeOk)
  );
}

function locationOk(value: unknown): boolean {
  return (
    isRec(value) &&
    present(value, 'map', isStr) &&
    present(value, 'x', isNum) &&
    present(value, 'y', isNum) &&
    present(value, 'dir', isStr)
  );
}

function walk(value: unknown, complete: boolean): SaveFailure | null {
  if (!isRec(value)) return 'invalid-shape';
  if (complete) {
    for (const key of STATE_KEYS) {
      if (!Object.hasOwn(value, key)) return 'invalid-shape';
    }
  }
  const ok =
    present(value, 'version', isNum) &&
    present(value, 'playerName', isStr) &&
    present(value, 'day', isInt(1, MAX_DAY)) &&
    present(value, 'slot', (slot) =>
      typeof slot === 'number' && Number.isInteger(slot) && slot >= 0 && slot <= 3,
    ) &&
    present(value, 'money', isInt(0, MAX_MONEY)) &&
    present(value, 'stats', statsOk) &&
    present(value, 'affection', (affection) =>
      recordOf(affection, isInt(AFFECTION_MIN, AFFECTION_MAX)),
    ) &&
    present(value, 'relationship', relationshipOk) &&
    present(value, 'rival', rivalOk) &&
    present(value, 'promises', promisesOk) &&
    present(value, 'rumors', rumorsOk) &&
    present(value, 'memories', memoriesOk) &&
    present(value, 'meaningfulContact', (contact) => recordOf(contact, contactOk)) &&
    present(value, 'flags', (flags) =>
      recordOf(flags, (flag) => isBool(flag) || isNum(flag) || isStr(flag)),
    ) &&
    present(value, 'inventory', (inventory) =>
      recordOf(inventory, isInt(0, MAX_ITEM_COUNT)),
    ) &&
    present(value, 'journal', (journal) => arrayOf(journal, journalOk)) &&
    present(value, 'forecast', (forecast) => arrayOf(forecast, nullable(isStr))) &&
    present(value, 'location', locationOk) &&
    present(value, 'seen', (seen) => recordOf(seen, isNum)) &&
    present(value, 'eventLog', (log) => recordOf(log, eventLogEntryOk)) &&
    present(value, 'talkCount', (counts) => recordOf(counts, isNum)) &&
    present(value, 'talkedToday', (counts) => recordOf(counts, isNum)) &&
    present(value, 'giftedToday', (gifts) => recordOf(gifts, isBool)) &&
    present(value, 'outingLast', (outings) => recordOf(outings, isNum)) &&
    present(value, 'friends', (friends) => recordOf(friends, isNum)) &&
    present(value, 'npcChat', (chat) => recordOf(chat, isNum)) &&
    present(value, 'collected', (collected) => recordOf(collected, collectionStampOk)) &&
    present(value, 'photos', (photos) => arrayOf(photos, photoOk)) &&
    present(value, 'knowledge', knowledgeOk) &&
    present(value, 'ending', nullable(isStr)) &&
    present(value, 'playSlots', isInt(0, MAX_PLAY_SLOTS)) &&
    present(value, 'rngState', isInt(0, MAX_RNG_STATE));
  return ok ? null : 'invalid-shape';
}

/**
 * Top-level container types, valid for either format version. Migration keeps a
 * V1 container it can read and replaces the rest with an empty default, so a
 * malformed V1 container is rejected before that rewrite instead of being
 * silently dropped. Only **absent** containers take a default.
 */
export function saveContainerFailure(state: unknown): SaveFailure | null {
  if (!isRec(state)) return 'invalid-shape';
  for (const key of RECORD_CONTAINERS) {
    if (state[key] !== undefined && !isRec(state[key])) return 'invalid-shape';
  }
  for (const key of ARRAY_CONTAINERS) {
    if (state[key] !== undefined && !Array.isArray(state[key])) return 'invalid-shape';
  }
  return null;
}

/** Migrated save shapes: absent fields fall back to legacy defaults. */
export function stateShapeFailure(state: unknown): SaveFailure | null {
  return walk(state, false);
}

/** Normalized `GameState.serialize()` output: every contract key must exist. */
export function normalizedStateFailure(state: unknown): SaveFailure | null {
  return walk(state, true);
}
