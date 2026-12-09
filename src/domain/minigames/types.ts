/** Shared contracts for the five pure minigame rule machines. */

import type {
  CookingConfig,
  FishingConfig,
  PianoConfig,
  QuizConfig,
  RaceConfig,
} from '../content/types';

export type MinigameKind = 'race' | 'quiz' | 'piano' | 'fishing' | 'cooking';

export type MinigameTier = 0 | 1 | 2;

/** Injected deterministic random source; draws emulate legacy `Math.random()`. */
export type RandomPort = () => number;

export interface MinigameResult {
  readonly game: MinigameKind;
  readonly tier: MinigameTier;
  readonly score: number;
  /** Item ids the legacy game added to the inventory at the end. */
  readonly rewards: readonly string[];
  readonly detail: Readonly<Record<string, number | string | boolean | null>>;
}

/** Fields every per-game view exposes; the gameplay fields are per machine. */
export interface MinigameViewBase {
  readonly game: MinigameKind;
  readonly state: string;
  readonly finished: boolean;
  readonly result: MinigameResult | null;
}

export interface PianoNoteView {
  readonly beat: number;
  readonly lane: number;
  readonly hit: boolean;
  readonly miss: boolean;
}

export interface RaceMinigameView extends MinigameViewBase {
  readonly game: 'race';
  readonly round: number;
  readonly rounds: number;
  /** Seconds left in the current wait/go/between phase; 0 outside a phase. */
  readonly timer: number;
  /** Seconds between the GO signal and the player's press, in the last round. */
  readonly reaction: number | null;
  readonly diffs: readonly number[];
}

export interface QuizMinigameView extends MinigameViewBase {
  readonly game: 'quiz';
  readonly question: string | null;
  readonly options: readonly string[];
  readonly index: number;
  readonly total: number;
  readonly remaining: number;
  readonly correct: number;
  readonly locked: boolean;
}

export interface PianoMinigameView extends MinigameViewBase {
  readonly game: 'piano';
  readonly time: number;
  readonly beat: number;
  readonly notes: readonly PianoNoteView[];
  readonly hits: number;
  readonly total: number;
  readonly combo: number;
  readonly bestCombo: number;
}

export interface FishingMinigameView extends MinigameViewBase {
  readonly game: 'fishing';
  readonly cast: number;
  readonly casts: number;
  readonly timer: number;
  readonly marker: number;
  readonly zoneCenter: number;
  readonly zoneWidth: number;
  readonly caught: number;
  readonly score: number;
}

export interface CookingMinigameView extends MinigameViewBase {
  readonly game: 'cooking';
  readonly step: number;
  readonly steps: number;
  readonly timer: number;
  readonly marker: number;
  readonly zoneCenter: number;
  readonly zoneWidth: number;
  readonly points: number;
}

export type MinigameView =
  | RaceMinigameView
  | QuizMinigameView
  | PianoMinigameView
  | FishingMinigameView
  | CookingMinigameView;

export interface MinigameMachine {
  readonly game: MinigameKind;
  readonly state: string;
  /** True once the machine delivered its result to the dialogue. */
  readonly finished: boolean;
  result(): MinigameResult | null;
  /** Fresh, deeply frozen read model; never aliases machine fields. */
  view(): MinigameView;
  /**
   * True when `press(value)` is a meaningful input for this machine. A false
   * answer guarantees `press` ignores the value without touching state.
   */
  validPress(value?: number): boolean;
  update(dt: number): void;
  press(value?: number, at?: number): void;
  skip(): void;
}

export interface MinigameConfigs {
  readonly race?: RaceConfig;
  readonly quiz?: QuizConfig;
  readonly piano?: PianoConfig;
  readonly fishing?: FishingConfig;
  readonly cooking?: CookingConfig;
}

export function tierOf(value: number): MinigameTier {
  return value >= 2 ? 2 : value >= 1 ? 1 : 0;
}

/** Freeze one result without copying its numeric detail values. */
export function freezeMinigameResult(result: MinigameResult): MinigameResult {
  Object.freeze(result.rewards);
  Object.freeze(result.detail);
  return Object.freeze(result);
}

/** Copy then freeze a view so a caller cannot reach the machine through it. */
export function freezeMinigameView<T extends MinigameView>(view: T): T {
  for (const value of Object.values(view)) {
    if (Array.isArray(value)) {
      for (const entry of value) {
        if (entry !== null && typeof entry === 'object') Object.freeze(entry);
      }
      Object.freeze(value);
    } else if (value !== null && typeof value === 'object') {
      Object.freeze(value);
    }
  }
  return Object.freeze(view);
}
