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

export interface MinigameMachine {
  readonly game: MinigameKind;
  readonly state: string;
  /** True once the machine delivered its result to the dialogue. */
  readonly finished: boolean;
  result(): MinigameResult | null;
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
