/** Cooking: timed sweet-spot steps, ported from `MG.games.cooking`. */

import type {
  MinigameKind,
  MinigameMachine,
  MinigameResult,
  MinigameView,
  RandomPort,
} from './types';
import { freezeMinigameResult, freezeMinigameView } from './types';
import { readCookingConfig } from './config';

export interface CookingOptions {
  readonly config: unknown;
  readonly recipe: string | null;
  readonly intellect: number;
  readonly random: RandomPort;
}

export class CookingGame implements MinigameMachine {
  readonly game: MinigameKind = 'cooking';
  state = 'intro';
  private readonly cfg: ReturnType<typeof readCookingConfig>;
  private readonly recipeId: string | null;
  private readonly steps: { label: string; speed: number; zone: number }[];
  private readonly intellect: number;
  private readonly random: RandomPort;
  private index = -1;
  private marker = 0;
  private direction = 1;
  private zoneCenter = 0.5;
  private zoneWidth = 0.3;
  private points = 0;
  private timer = 0;
  private outcome: MinigameResult | null = null;
  private done = false;

  constructor(options: CookingOptions) {
    this.cfg = readCookingConfig(options.config);
    const id =
      options.recipe !== null && this.cfg.recipes[options.recipe] !== undefined
        ? options.recipe
        : Object.keys(this.cfg.recipes)[0] ?? null;
    this.recipeId = id;
    this.steps = id === null ? [] : (this.cfg.recipes[id]?.steps ?? []).map((step) => ({
      label: step.label ?? '',
      speed: step.speed ?? 1.2,
      zone: step.zone ?? 0.25,
    }));
    this.intellect = options.intellect;
    this.random = options.random;
    if (id === null) {
      this.outcome = freezeMinigameResult({
        game: 'cooking',
        tier: 1,
        score: 0,
        rewards: [],
        detail: { skipped: true },
      });
      this.state = 'done';
      this.done = true;
    }
  }

  get finished(): boolean {
    return this.done;
  }

  result(): MinigameResult | null {
    return this.outcome;
  }

  view(): MinigameView {
    return freezeMinigameView({
      game: 'cooking',
      state: this.state,
      finished: this.done,
      result: this.outcome,
      step: this.index + 1,
      steps: this.steps.length,
      timer: Math.max(0, this.timer),
      marker: this.marker,
      zoneCenter: this.zoneCenter,
      zoneWidth: this.zoneWidth,
      points: this.points,
    });
  }

  /** Cooking has one input: the confirm press. */
  validPress(): boolean {
    return !this.done;
  }

  /** Starting and step timing are one button in the legacy UI. */
  press(): void {
    if (this.done) return;
    if (this.state === 'intro') {
      this.step();
      return;
    }
    if (this.state !== 'run') return;
    const distance = Math.abs(this.marker - this.zoneCenter);
    const quality = distance <= this.zoneWidth * 0.2 ? 2 : distance <= this.zoneWidth / 2 ? 1 : 0;
    this.points += quality;
    this.state = 'wait';
    this.timer = 0.75;
  }

  skip(): void {
    if (this.done) return;
    this.outcome = freezeMinigameResult({
      game: 'cooking',
      tier: 1,
      score: 0,
      rewards: [],
      detail: { skipped: true },
    });
    this.state = 'done';
    this.done = true;
  }

  update(dt: number): void {
    if (this.done) return;
    if (this.state === 'done') {
      this.timer -= dt;
      if (this.timer <= 0) this.done = true;
      return;
    }
    if (this.state === 'wait') {
      this.timer -= dt;
      if (this.timer <= 0) this.step();
      return;
    }
    if (this.state !== 'run') return;
    const speed = this.steps[this.index]?.speed ?? 1.2;
    this.marker += this.direction * dt * speed * 0.9;
    if (this.marker >= 1) {
      this.marker = 1;
      this.direction = -1;
    }
    if (this.marker <= 0) {
      this.marker = 0;
      this.direction = 1;
    }
  }

  private step(): void {
    this.index += 1;
    if (this.index >= this.steps.length) {
      this.end();
      return;
    }
    const step = this.steps[this.index];
    this.state = 'run';
    this.marker = 0;
    this.direction = 1;
    this.zoneWidth = Math.min(0.6, (step?.zone ?? 0.25) + this.intellect * 0.004);
    this.zoneCenter = 0.25 + this.random() * 0.5;
  }

  private end(): void {
    const average = this.steps.length === 0 ? 0 : this.points / this.steps.length;
    const tier = average >= this.cfg.great ? 2 : average >= this.cfg.ok ? 1 : 0;
    this.outcome = freezeMinigameResult({
      game: 'cooking',
      tier,
      score: average,
      rewards: [],
      detail: { recipe: this.recipeId, steps: this.steps.length },
    });
    this.state = 'done';
    this.timer = 1.5;
  }
}
