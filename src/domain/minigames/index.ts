/** Pure minigame registry: one machine per authored game, no DOM or timers. */

import type { MinigameKind, MinigameMachine, RandomPort } from './types';
import { RaceGame } from './race';
import { QuizGame } from './quiz';
import { PianoGame } from './piano';
import { FishingGame } from './fishing';
import { CookingGame } from './cooking';

export type {
  MinigameKind,
  MinigameMachine,
  MinigameResult,
  MinigameTier,
  MinigameView,
  RandomPort,
} from './types';

export interface MinigameContext {
  /** Raw `catalog.minigames`; each machine reads its own record defensively. */
  readonly configs: Readonly<Record<string, unknown>>;
  readonly fitness: number;
  readonly charm: number;
  readonly intellect: number;
  readonly random: RandomPort;
}

export interface MinigameParams {
  readonly [key: string]: unknown;
}

function numberParam(params: MinigameParams, key: string, fallback: number): number {
  const value = params[key];
  return typeof value === 'number' && Number.isFinite(value) && value !== 0 ? value : fallback;
}

function stringParam(params: MinigameParams, key: string): string | null {
  const value = params[key];
  return typeof value === 'string' ? value : null;
}

export function createMinigame(
  game: string,
  params: MinigameParams,
  context: MinigameContext,
): MinigameMachine | null {
  switch (game) {
    case 'race':
      return new RaceGame({
        config: context.configs['race'],
        fitness: context.fitness,
        speed: numberParam(params, 'speed', 1),
        random: context.random,
      });
    case 'quiz':
      return new QuizGame({
        config: context.configs['quiz'],
        rounds: numberParam(params, 'rounds', 5),
        random: context.random,
      });
    case 'piano':
      return new PianoGame({ config: context.configs['piano'], song: stringParam(params, 'song') });
    case 'fishing':
      return new FishingGame({
        config: context.configs['fishing'],
        charm: context.charm,
        random: context.random,
      });
    case 'cooking':
      return new CookingGame({
        config: context.configs['cooking'],
        recipe: stringParam(params, 'recipe'),
        intellect: context.intellect,
        random: context.random,
      });
    default:
      return null;
  }
}

export function isMinigameKind(value: string): value is MinigameKind {
  return value === 'race' || value === 'quiz' || value === 'piano' || value === 'fishing' || value === 'cooking';
}
