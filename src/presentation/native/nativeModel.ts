/**
 * Native view model.
 *
 * Plain frozen data derived from the session snapshot plus the runtime
 * projection; it never holds engine objects. The view renders exactly this, so
 * the single writer boundary is visible in the type: nothing mutable crosses
 * from application to presentation.
 */

export type NativePhase = 'booting' | 'title' | 'dialogue' | 'exploration' | 'minigame' | 'ending' | 'error';

export interface NativeLine {
  readonly speaker: string;
  readonly name: string;
  readonly text: string;
}

export interface NativeChoice {
  readonly index: number;
  readonly text: string;
  readonly enabled: boolean;
  readonly hint: string | null;
}

export interface NativeSaveSlot {
  readonly slot: string;
  readonly label: string;
  readonly exists: boolean;
  readonly meta: string | null;
}

export interface NativeModel {
  readonly phase: NativePhase;
  /** Session revision of the snapshot this model was built from. */
  readonly revision: number;
  readonly playerName: string;
  readonly day: number | null;
  readonly timeLabel: string | null;
  readonly weather: string | null;
  readonly mapId: string | null;
  readonly mapName: string | null;
  readonly mapRows: readonly string[];
  readonly x: number | null;
  readonly y: number | null;
  readonly dir: string | null;
  readonly money: number | null;
  readonly line: NativeLine | null;
  readonly choices: readonly NativeChoice[] | null;
  readonly saves: readonly NativeSaveSlot[];
  readonly canContinue: boolean;
  readonly notice: string | null;
  readonly error: string | null;
}

export const INITIAL_NATIVE_MODEL: NativeModel = Object.freeze({
  phase: 'booting',
  revision: 0,
  playerName: '',
  day: null,
  timeLabel: null,
  weather: null,
  mapId: null,
  mapName: null,
  mapRows: Object.freeze([]) as readonly string[],
  x: null,
  y: null,
  dir: null,
  money: null,
  line: null,
  choices: null,
  saves: Object.freeze([]) as readonly NativeSaveSlot[],
  canContinue: false,
  notice: null,
  error: null,
});

const SLOT_LABELS: Readonly<Record<string, string>> = Object.freeze({
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  night: 'Night',
});

export function slotLabel(slot: string | null): string | null {
  if (slot === null) return null;
  return SLOT_LABELS[slot] ?? slot;
}

export function saveSlotLabel(slot: string): string {
  return slot === 'auto' ? 'Autosave' : `Slot ${slot}`;
}

/** One-line summary of a save entry; empty string when the slot has no save. */
export function saveMetaText(meta: { readonly name?: unknown; readonly day?: unknown; readonly place?: unknown }): string {
  const name = typeof meta.name === 'string' && meta.name.length > 0 ? meta.name : 'Alex';
  const day = typeof meta.day === 'number' ? `Day ${meta.day}` : 'Day ?';
  const place = typeof meta.place === 'string' && meta.place.length > 0 ? meta.place : 'Unknown place';
  return `${name} · ${day} · ${place}`;
}
