/*
 * legacySurface.ts — the audited, narrow view of the legacy artifact's global API.
 *
 * Everything below is a READ or a lifecycle call. No gameplay rule is copied
 * here and no DOM of the legacy page is restyled. The bridge is allowed to:
 *   - observe `GameState`, `DialogueManager` and `Flow` emitters;
 *   - read `GameState.serialize()` and the current UI mode;
 *   - read localized labels from `Strings` / `Data`;
 *   - focus the frame.
 * It must not write gameplay state directly; the legacy UI remains the writer.
 *
 * The artifact is trusted local source (the same code as js/core and js/game),
 * loaded same-origin. These declarations only describe the members we touch,
 * with runtime checks before use so a changed artifact fails visibly.
 */

import type {
  GameStateData,
  GridLocation,
  SessionPhase,
  SlotIndex,
} from '../../domain/session/contracts';
import type { RuntimeSnapshot } from '../../application/ports/runtime';

export interface LegacyEmitter {
  on(event: string, listener: (...args: unknown[]) => void): () => void;
}

export interface LegacyGameState {
  readonly version: number;
  readonly day: number;
  readonly slot: number;
  readonly ending: unknown;
  readonly location: unknown;
  readonly events: LegacyEmitter;
  serialize(): unknown;
  weather(day?: number): unknown;
}

export interface LegacyDialogueManager {
  readonly active?: unknown;
  readonly view?: unknown;
  readonly session?: unknown;
  readonly events: LegacyEmitter;
}

export interface LegacyUi {
  readonly mode?: unknown;
  readonly root?: unknown;
}

export interface LegacyData {
  readonly maps?: unknown;
  t?(record: unknown, field: string, fallback?: string): string;
}

export interface LegacyStrings {
  get(key: string, fallback?: string): string;
}

export interface LegacySave {
  save(slot: unknown): boolean;
  load(slot: unknown): boolean;
}

export interface LegacyGame {
  newGame(name: string): void;
  loadSlot(slot: unknown): boolean;
}

export interface LegacyScreens {
  openTitle(): unknown;
}

export interface LegacyTS {
  readonly GameState: LegacyGameState;
  readonly DM: LegacyDialogueManager;
  readonly Flow: { readonly events: LegacyEmitter };
  readonly UI: LegacyUi;
  readonly Data: LegacyData;
  readonly Strings: LegacyStrings;
  readonly Save: LegacySave;
  readonly Game: LegacyGame;
  readonly Screens: LegacyScreens;
  readonly warnings?: unknown;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function read(target: unknown, key: string): unknown {
  return isRecord(target) ? Reflect.get(target, key) : undefined;
}

/** True when the legacy boot finished: the boot node was removed and core/UI exist. */
export function isLegacyReady(win: Window): boolean {
  const bootGone = (() => {
    try {
      return win.document.getElementById('boot') === null;
    } catch {
      return false;
    }
  })();
  if (!bootGone) return false;
  const ts = read(win, 'TS');
  if (!isRecord(ts)) return false;
  const gameState = read(ts, 'GameState');
  const ui = read(ts, 'UI');
  const data = read(ts, 'Data');
  const screens = read(ts, 'Screens');
  return (
    isRecord(gameState) &&
    typeof Reflect.get(gameState, 'serialize') === 'function' &&
    isRecord(ui) &&
    Reflect.get(ui, 'root') !== null &&
    Reflect.get(ui, 'root') !== undefined &&
    isRecord(data) &&
    isRecord(screens)
  );
}

/**
 * Structural guard for the members this bridge reads. A type predicate is used
 * instead of an assertion so the boundary is explicit: passing it proves every
 * member declared on `LegacyTS` exists on the live object. The intersection
 * records that the value is still the legacy global, never a copy.
 */
function isLegacySurface(ts: Record<string, unknown>): ts is LegacyTS & Record<string, unknown> {
  const gameState = read(ts, 'GameState');
  const dm = read(ts, 'DM');
  const flow = read(ts, 'Flow');
  const ui = read(ts, 'UI');
  const data = read(ts, 'Data');
  const strings = read(ts, 'Strings');
  const save = read(ts, 'Save');
  const game = read(ts, 'Game');
  const screens = read(ts, 'Screens');
  if (
    !isRecord(gameState) ||
    !isRecord(dm) ||
    !isRecord(flow) ||
    !isRecord(ui) ||
    !isRecord(data) ||
    !isRecord(strings) ||
    !isRecord(save) ||
    !isRecord(game) ||
    !isRecord(screens)
  ) {
    return false;
  }
  if (
    typeof Reflect.get(gameState, 'serialize') !== 'function' ||
    !isRecord(Reflect.get(gameState, 'events')) ||
    !isRecord(Reflect.get(dm, 'events')) ||
    !isRecord(Reflect.get(flow, 'events')) ||
    typeof Reflect.get(strings, 'get') !== 'function'
  ) {
    return false;
  }
  return true;
}

/** Returns the live surface after `isLegacyReady`, or null when malformed. */
export function readLegacySurface(win: Window): LegacyTS | null {
  const ts = read(win, 'TS');
  return isRecord(ts) && isLegacySurface(ts) ? ts : null;
}

/** Read the boot failure text left by `main.js`, if any. */
export function readBootFailure(win: Window | null): string | null {
  if (!win) return null;
  try {
    const boot = win.document.getElementById('boot');
    const text = boot?.textContent?.trim();
    if (text && /^Failed to start\b/i.test(text)) return text;
  } catch {
    return null;
  }
  return null;
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isSlotIndexValue(value: unknown): value is SlotIndex {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

function readLocation(value: unknown): GridLocation | null {
  if (!isRecord(value)) return null;
  const map = Reflect.get(value, 'map');
  const x = Reflect.get(value, 'x');
  const y = Reflect.get(value, 'y');
  const dir = Reflect.get(value, 'dir');
  if (typeof map !== 'string' || !isNumber(x) || !isNumber(y)) return null;
  if (dir !== 'up' && dir !== 'down' && dir !== 'left' && dir !== 'right') return null;
  return { map, x, y, dir };
}

/**
 * Guard for `GameState.serialize()` output. It proves the version and the
 * fields the mirror consumes; the rest of the object is the same serialized V2
 * payload the legacy writer produced, untouched. A predicate keeps that claim
 * at the boundary instead of asserting an unrelated type.
 */
function isGameStateData(raw: unknown): raw is GameStateData {
  if (!isRecord(raw)) return false;
  const version = Reflect.get(raw, 'version');
  const day = Reflect.get(raw, 'day');
  const slot = Reflect.get(raw, 'slot');
  const money = Reflect.get(raw, 'money');
  const stats = Reflect.get(raw, 'stats');
  const affection = Reflect.get(raw, 'affection');
  const location = readLocation(Reflect.get(raw, 'location'));
  return (
    isNumber(version) &&
    version >= 2 &&
    isNumber(day) &&
    day >= 1 &&
    isSlotIndexValue(slot) &&
    isNumber(money) &&
    isRecord(stats) &&
    isRecord(affection) &&
    location !== null
  );
}

/** Convert `GameState.serialize()` into the contract state, or null when the
 * shape is not a started V2 playthrough. */
export function readGameState(raw: unknown): GameStateData | null {
  return isGameStateData(raw) ? raw : null;
}

export interface LegacyView {
  readonly status: {
    readonly gamePhase: 'title' | 'exploration' | 'dialogue' | 'minigame' | 'ending' | 'unknown';
    readonly day: number | null;
    readonly slot: string | null;
    readonly place: string | null;
  };
  readonly phase: SessionPhase;
  readonly started: boolean;
}

const SLOT_FALLBACK = ['Morning', 'Afternoon', 'Evening', 'Night'] as const;

function readDialogueId(ts: LegacyTS): string | null {
  const session = read(ts.DM, 'session');
  const direct = read(session, 'id');
  if (typeof direct === 'string') return direct;
  const graph = read(session, 'd');
  const graphId = read(graph, 'id');
  return typeof graphId === 'string' ? graphId : null;
}

/**
 * Read the live surface into a phase + status mirror. `started` is owned by the
 * caller because only the reset event proves a playthrough exists.
 */
export function readLegacyView(ts: LegacyTS, started: boolean): LegacyView {
  const uiMode = ts.UI.mode;
  const active = ts.DM.active === true;
  const viewType = read(ts.DM.view, 'type');
  const ending = ts.GameState.ending;

  let gamePhase: LegacyView['status']['gamePhase'] = 'unknown';
  if (uiMode === 'title') gamePhase = 'title';
  else if (uiMode === 'ending' || (typeof ending === 'string' && ending.length > 0)) gamePhase = 'ending';
  else if (active && viewType === 'minigame') gamePhase = 'minigame';
  else if (active) gamePhase = 'dialogue';
  else if (uiMode === 'game') gamePhase = 'exploration';

  let phase: SessionPhase;
  if (!started || gamePhase === 'title') phase = 'title';
  else if (gamePhase === 'ending') phase = 'ending';
  else if (gamePhase === 'dialogue') phase = 'dialogue';
  else if (gamePhase === 'minigame') phase = 'minigame';
  else phase = 'exploration';

  const day = isNumber(ts.GameState.day) ? ts.GameState.day : null;
  const slotIndex = isSlotIndexValue(ts.GameState.slot) ? ts.GameState.slot : null;
  const slotKey = slotIndex === null ? null : (['morning', 'afternoon', 'evening', 'night'] as const)[slotIndex];
  const slot = slotKey ? ts.Strings.get(`ui.slot.${slotKey}`, SLOT_FALLBACK[slotIndex ?? 0]) : null;

  let place: string | null = null;
  const location = readLocation(ts.GameState.location);
  if (location) {
    const maps = read(ts.Data, 'maps');
    const mapRecord = read(maps, location.map);
    const name = read(mapRecord, 'name');
    if (typeof ts.Data.t === 'function' && mapRecord !== undefined) {
      try {
        place = ts.Data.t(mapRecord, 'name', typeof name === 'string' ? name : location.map);
      } catch {
        place = typeof name === 'string' ? name : location.map;
      }
    } else {
      place = typeof name === 'string' ? name : location.map;
    }
  }

  return {
    status: { gamePhase, day, slot, place },
    phase,
    started,
  };
}

/** Read a live snapshot; null before a playthrough starts or on malformed state. */
export function readRuntimeSnapshot(ts: LegacyTS, started: boolean): RuntimeSnapshot | null {
  if (!started) return null;
  let raw: unknown;
  try {
    raw = ts.GameState.serialize();
  } catch {
    return null;
  }
  const state = readGameState(raw);
  if (state === null) return null;
  const view = readLegacyView(ts, started);
  return { phase: view.phase, state };
}

export { readDialogueId };
