/**
 * Copy and freeze helpers for the persistent session model.
 *
 * Runtimes hand the session their live state object; the session must never
 * freeze or expose that object. Every snapshot is therefore an independent
 * deep copy, frozen so listeners and views cannot mutate session state.
 */

import type {
  CollectionStamp,
  EventLogEntry,
  GameStateData,
  JournalEntry,
  KnowledgeState,
  MeaningfulContact,
  MeaningfulContactEntry,
  MemoryRecord,
  MemoryScar,
  PhotoRecord,
  PromiseHistoryEntry,
  PromiseRecord,
  RelationshipState,
  RivalState,
  RumorHistoryEntry,
  RumorRecord,
  ScheduleSighting,
} from './contracts';
import { deepClone } from '../shared/util';

function cloneRecord<T>(source: Readonly<Record<string, T>>, clone: (value: T) => T): Record<string, T> {
  const out: Record<string, T> = {};
  for (const key of Object.keys(source)) {
    const value = source[key];
    if (value !== undefined) out[key] = clone(value);
  }
  return out;
}

function cloneScar(scar: MemoryScar): MemoryScar {
  return {
    id: scar.id,
    name: scar.name,
    severity: scar.severity,
    originDay: scar.originDay,
    acknowledged: scar.acknowledged,
    repairStepIndex: scar.repairStepIndex,
    steps: scar.steps.slice(),
    repaired: scar.repaired,
    residualImpact: scar.residualImpact,
  };
}

function cloneRelationship(relationship: RelationshipState): RelationshipState {
  return {
    trust: relationship.trust,
    security: relationship.security,
    resentment: relationship.resentment,
    commitment: relationship.commitment,
    status: relationship.status,
    scars: relationship.scars.map(cloneScar),
    lastMeaningfulContactDay: relationship.lastMeaningfulContactDay,
    neglectDays: relationship.neglectDays,
    lastRepairedDay: relationship.lastRepairedDay,
  };
}

function cloneRival(rival: RivalState): RivalState {
  return {
    phase: rival.phase,
    interest: rival.interest,
    influence: rival.influence,
    intel: rival.intel.slice(),
    strategy: rival.strategy,
    lastActionDay: rival.lastActionDay,
    warningCount: rival.warningCount,
    warningDay: rival.warningDay,
    confrontationOutcome: rival.confrontationOutcome,
    daysInPhase: rival.daysInPhase,
  };
}

function clonePromise(promise: PromiseRecord): PromiseRecord {
  return {
    id: promise.id,
    owner: promise.owner,
    title: promise.title,
    desc: promise.desc,
    dueDay: promise.dueDay,
    slots: promise.slots.slice(),
    place: promise.place,
    targetEvent: promise.targetEvent,
    importance: promise.importance,
    offerFromDay: promise.offerFromDay,
    offerUntilDay: promise.offerUntilDay,
    effectsOnComplete: promise.effectsOnComplete.slice(),
    effectsOnMiss: promise.effectsOnMiss.slice(),
    effectsOnCancel: promise.effectsOnCancel.slice(),
    status: promise.status,
    createdDay: promise.createdDay,
    acceptedDay: promise.acceptedDay,
    resolvedDay: promise.resolvedDay,
    hasConflict: promise.hasConflict,
    cancelReason: promise.cancelReason,
  };
}

function clonePromiseHistory(entry: PromiseHistoryEntry): PromiseHistoryEntry {
  return { id: entry.id, status: entry.status, day: entry.day };
}

function cloneRumor(rumor: RumorRecord): RumorRecord {
  return {
    id: rumor.id,
    templateId: rumor.templateId,
    origin: rumor.origin,
    subjects: rumor.subjects.slice(),
    claim: rumor.claim,
    truth: rumor.truth,
    sourceNpc: rumor.sourceNpc,
    strength: rumor.strength,
    createdDay: rumor.createdDay,
    expiresDay: rumor.expiresDay,
    heardBy: rumor.heardBy.slice(),
    believedBy: rumor.believedBy.slice(),
    resolved: rumor.resolved,
    debunked: rumor.debunked,
  };
}

function cloneRumorHistory(entry: RumorHistoryEntry): RumorHistoryEntry {
  return { day: entry.day, type: entry.type, id: entry.id };
}

function cloneMemory(record: MemoryRecord): MemoryRecord {
  return {
    id: record.id,
    name: record.name,
    desc: record.desc,
    heroine: record.heroine,
    day: record.day,
    slot: record.slot,
    witnessed: record.witnessed,
    participants: record.participants.slice(),
  };
}

function cloneContactEntry(entry: MeaningfulContactEntry): MeaningfulContactEntry {
  return { day: entry.day, slot: entry.slot, kind: entry.kind, actionId: entry.actionId };
}

function cloneContact(contact: MeaningfulContact): MeaningfulContact {
  return {
    count: contact.count,
    lastDay: contact.lastDay,
    history: contact.history.map(cloneContactEntry),
    processedActions: { ...contact.processedActions },
  };
}

function cloneJournalEntry(entry: JournalEntry): JournalEntry {
  return {
    key: entry.key,
    day: entry.day,
    slot: entry.slot,
    type: entry.type,
    title: entry.title,
    text: entry.text,
  };
}

function cloneEventLogEntry(entry: EventLogEntry): EventLogEntry {
  return { count: entry.count, lastDay: entry.lastDay, lastSlot: entry.lastSlot };
}

function cloneCollectionStamp(stamp: CollectionStamp): CollectionStamp {
  return { day: stamp.day, slot: stamp.slot };
}

function clonePhoto(photo: PhotoRecord): PhotoRecord {
  return {
    id: photo.id,
    day: photo.day,
    slot: photo.slot,
    map: photo.map,
    place: photo.place,
    who: photo.who,
    img: photo.img,
  };
}

function cloneSighting(sighting: ScheduleSighting): ScheduleSighting {
  return { map: sighting.map, anchor: sighting.anchor, weather: sighting.weather };
}

/**
 * V1 saves can hold a bare numeric gift level (`{mira: 2}`); it must survive
 * into the snapshot verbatim instead of being spread into `{}` and lost.
 */
function cloneGiftKnowledge(gifts: KnowledgeState['gifts']): KnowledgeState['gifts'] {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(gifts)) {
    const value: unknown = gifts[key];
    if (value === undefined) continue;
    out[key] = value !== null && typeof value === 'object' ? deepClone(value) : value;
  }
  return out as KnowledgeState['gifts'];
}

function cloneKnowledge(knowledge: KnowledgeState): KnowledgeState {
  return {
    schedule: cloneRecord(knowledge.schedule, (entries) => cloneRecord(entries, cloneSighting)),
    bio: { ...knowledge.bio },
    gifts: cloneGiftKnowledge(knowledge.gifts),
  };
}

/** Deep copy of persistent V2 state; shares no mutable structure with `state`. */
export function cloneGameState(state: GameStateData): GameStateData {
  return {
    version: state.version,
    playerName: state.playerName,
    day: state.day,
    slot: state.slot,
    money: state.money,
    stats: {
      charm: state.stats.charm,
      intellect: state.stats.intellect,
      fitness: state.stats.fitness,
    },
    affection: { ...state.affection },
    relationship: cloneRecord(state.relationship, cloneRelationship),
    rival: cloneRecord(state.rival, cloneRival),
    promises: {
      byId: cloneRecord(state.promises.byId, clonePromise),
      history: state.promises.history.map(clonePromiseHistory),
    },
    rumors: {
      active: state.rumors.active.map(cloneRumor),
      knownByPlayer: state.rumors.knownByPlayer.slice(),
      history: state.rumors.history.map(cloneRumorHistory),
    },
    memories: {
      recorded: state.memories.recorded.map(cloneMemory),
      scars: cloneRecord(state.memories.scars, (scars) => cloneRecord(scars, cloneScar)),
    },
    meaningfulContact: cloneRecord(state.meaningfulContact, cloneContact),
    flags: { ...state.flags },
    inventory: { ...state.inventory },
    journal: state.journal.map(cloneJournalEntry),
    forecast: state.forecast.slice(),
    location: { ...state.location },
    seen: { ...state.seen },
    eventLog: cloneRecord(state.eventLog, cloneEventLogEntry),
    talkCount: { ...state.talkCount },
    talkedToday: { ...state.talkedToday },
    giftedToday: { ...state.giftedToday },
    outingLast: { ...state.outingLast },
    friends: { ...state.friends },
    npcChat: { ...state.npcChat },
    collected: cloneRecord(state.collected, cloneCollectionStamp),
    photos: state.photos.map(clonePhoto),
    knowledge: cloneKnowledge(state.knowledge),
    ending: state.ending,
    playSlots: state.playSlots,
    rngState: state.rngState,
  };
}

function freezeValue(value: unknown): void {
  if (value === null || typeof value !== 'object') return;
  if (Object.isFrozen(value)) return;
  Object.freeze(value);
  if (Array.isArray(value)) {
    for (const item of value) freezeValue(item);
    return;
  }
  for (const key of Object.keys(value)) freezeValue(Reflect.get(value, key));
}

/** Freeze `state` and every nested object/array in place, then return it. */
export function deepFreezeGameState(state: GameStateData): GameStateData {
  freezeValue(state);
  return state;
}
