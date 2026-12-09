/**
 * V1 → V2 save migration, ported verbatim from `SaveManager.migrateSave`.
 *
 * Legacy V1 saves keep flags as the only relationship truth. Promotion is
 * deterministic: contradictory flags are resolved in the source's order, and
 * `lost_*` wins over `romance_*` exactly as shipped. The function mutates the
 * object it is given, like the source, and never invents new heroines.
 *
 * Legacy writers stored numbers directly, and older pages tolerated numeric
 * strings. Coercion therefore reads primitives only: no `Number(object)`, so a
 * hostile `{"toString": 1, "valueOf": 1}` field can never execute a value hook
 * or throw out of a load. The codec rejects such typed fields before calling
 * this function.
 */

type Record_ = Record<string, unknown>;

function record(value: unknown): Record_ | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record_) : null;
}

function number(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Primitive numeric coercion shared with the codec's pre-migration check. */
export function legacyNumberValue(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

interface RivalPromotion {
  phase: string;
  interest: number;
  influence: number;
  warningCount: number;
  warningDay: number | null;
}

function rivalPhase(phase: string, day: number): RivalPromotion {
  const interest =
    phase === 'won' ? 100 : phase === 'threatening' ? 60 : phase === 'courting' ? 35 : 0;
  const influence =
    phase === 'won' ? 100 : phase === 'threatening' ? 65 : phase === 'courting' ? 35 : 0;
  return {
    phase,
    interest,
    influence,
    warningCount: phase === 'threatening' || phase === 'won' ? 1 : 0,
    warningDay: phase === 'threatening' ? day : null,
  };
}

export interface MigrateOptions {
  readonly heroineIds: readonly string[];
}

/** Returns the same object, promoted to V2; also reports whether V1 promotion ran. */
export function migrateSaveState(
  raw: unknown,
  options: MigrateOptions,
): { readonly state: Record_ | null; readonly promoted: boolean } {
  const state = record(raw);
  if (state === null) return { state: null, promoted: false };

  state.day = Math.max(1, legacyNumberValue(state.day) ?? 1);
  state.slot = Math.max(0, Math.min(3, legacyNumberValue(state.slot) ?? 0));
  state.money = Math.max(0, legacyNumberValue(state.money) ?? 0);
  state.flags = record(state.flags) ?? {};
  state.inventory = record(state.inventory) ?? {};
  state.journal = Array.isArray(state.journal) ? state.journal : [];
  const stats = record(state.stats) ?? { charm: 0, intellect: 0, fitness: 0 };
  state.stats = stats;
  for (const stat of ['charm', 'intellect', 'fitness']) {
    stats[stat] = Math.max(0, Math.min(10, legacyNumberValue(stats[stat]) ?? 0));
  }
  state.affection = record(state.affection) ?? {};

  const version = number(state.version, 1);
  if (version >= 2) return { state, promoted: false };

  state.version = 2;
  state.relationship = record(state.relationship) ?? {};
  state.rival = record(state.rival) ?? {};
  state.promises = record(state.promises) ?? { byId: {}, history: [] };
  state.rumors = record(state.rumors) ?? { active: [], knownByPlayer: [], history: [] };
  state.memories = record(state.memories) ?? { recorded: [], scars: { mira: {}, yuki: {}, rin: {} } };
  state.meaningfulContact = record(state.meaningfulContact) ?? {};

  const heroines = options.heroineIds.length > 0 ? options.heroineIds : ['mira', 'yuki', 'rin'];
  const flags = state.flags as Record_;
  const relationships = state.relationship as Record_;
  const rivals = state.rival as Record_;

  for (const heroine of heroines) {
    let status = 'unmet';
    let phase = 'dormant';
    let trust = 50;
    let security = 50;
    let resentment = 0;

    if (flags['lost_' + heroine]) {
      status = 'lost';
      phase = 'won';
      delete flags['romance_' + heroine];
      flags['near_' + heroine] = true;
      flags['rival_' + heroine] = true;
      trust = 20;
      security = 10;
      resentment = 40;
    } else if (flags['committed'] && flags['romance_' + heroine]) {
      status = 'dating';
      phase = 'withdrawn';
      flags['met_' + heroine] = true;
      flags['near_' + heroine] = false;
      flags['rival_' + heroine] = false;
      trust = 75;
      security = 80;
      resentment = 0;
    } else if (flags['romance_' + heroine]) {
      status = 'close';
      phase = 'courting';
      flags['met_' + heroine] = true;
      trust = 65;
      security = 65;
    } else if (flags['rival_' + heroine]) {
      status = 'strained';
      phase = 'threatening';
      flags['met_' + heroine] = true;
      flags['near_' + heroine] = true;
      flags['rival_' + heroine] = true;
      trust = 35;
      security = 30;
      resentment = 30;
    } else if (flags['near_' + heroine]) {
      status = 'close';
      phase = 'courting';
      flags['met_' + heroine] = true;
      flags['rival_' + heroine] = false;
      trust = 50;
      security = 45;
    } else if (flags['met_' + heroine]) {
      status = 'acquaintance';
      phase = 'dormant';
    } else {
      status = 'unmet';
      phase = 'dormant';
      flags['near_' + heroine] = false;
      flags['rival_' + heroine] = false;
      flags['lost_' + heroine] = false;
      flags['romance_' + heroine] = false;
    }

    if (relationships[heroine] === undefined) {
      relationships[heroine] = {
        trust,
        security,
        resentment,
        commitment: status === 'dating' ? 'exclusive' : 'none',
        status,
        scars: [],
        lastMeaningfulContactDay: null,
        neglectDays: 0,
        lastRepairedDay: null,
      };
    }
    if (rivals[heroine] === undefined) {
      const promotion = rivalPhase(phase, number(state.day, 1));
      rivals[heroine] = {
        phase: promotion.phase,
        interest: promotion.interest,
        influence: promotion.influence,
        intel: [],
        strategy: 'none',
        lastActionDay: null,
        warningCount: promotion.warningCount,
        warningDay: promotion.warningDay,
        confrontationOutcome: null,
        daysInPhase: 0,
      };
    }
  }
  return { state, promoted: true };
}
