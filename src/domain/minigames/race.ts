/** Race minigame: reaction duel, ported from `MG.games.race`. */

import type { MinigameKind, MinigameMachine, MinigameResult, RandomPort } from './types';
import { readRaceConfig } from './config';

export interface RaceOptions {
  readonly config: unknown;
  readonly fitness: number;
  readonly speed: number;
  readonly random: RandomPort;
}

export class RaceGame implements MinigameMachine {
  readonly game: MinigameKind = 'race';
  state = 'intro';
  private readonly cfg: ReturnType<typeof readRaceConfig>;
  private readonly fitness: number;
  private readonly speed: number;
  private readonly random: RandomPort;
  private round = 0;
  private timer = 0;
  private early = false;
  private readonly diffs: number[] = [];
  private outcome: MinigameResult | null = null;
  private done = false;

  constructor(options: RaceOptions) {
    this.cfg = readRaceConfig(options.config);
    this.fitness = options.fitness;
    this.speed = options.speed;
    this.random = options.random;
  }

  get finished(): boolean {
    return this.done;
  }

  result(): MinigameResult | null {
    return this.outcome;
  }

  press(_value?: number, at?: number): void {
    if (this.state === 'intro') this.begin();
    else if (this.state === 'wait') this.react(null);
    else if (this.state === 'go') this.react(at ?? null);
  }

  skip(): void {
    // Legacy offers no skip; a neutral tier is never invented.
    this.outcome = { game: 'race', tier: 0, score: 0, rewards: [], detail: { rounds: this.round, skipped: true } };
    this.state = 'done';
    this.done = true;
  }

  update(dt: number): void {
    if (this.done) return;
    this.timer -= dt;
    if (this.timer > 0) return;
    if (this.state === 'wait') {
      this.state = 'go';
      this.timer = 1.6;
    } else if (this.state === 'go') {
      this.react(null);
    } else if (this.state === 'between') {
      if (this.round >= this.cfg.rounds) this.end();
      else this.begin();
    } else if (this.state === 'done') {
      this.done = true;
    }
  }

  private begin(): void {
    this.round += 1;
    this.early = false;
    this.state = 'wait';
    const [low, high] = this.cfg.goDelayRange;
    this.timer = low + this.random() * (high - low);
  }

  private react(atMs: number | null): void {
    if (this.state !== 'go' && this.state !== 'wait') return;
    const fit = this.fitness * this.cfg.fitnessBonusPerPoint;
    const you =
      this.state === 'wait'
        ? Math.max(0.12, 0.6 + this.cfg.falseStartPenalty - fit)
        : Math.max(0.12, (atMs === null ? 1.6 : atMs / 1000) - fit);
    this.early = this.state === 'wait';
    const mira = Math.max(
      0.15,
      this.cfg.miraBase / this.speed + (this.random() - 0.5) * 2 * this.cfg.miraSpread,
    );
    this.diffs.push(mira - you);
    this.state = 'between';
    this.timer = 1.1;
  }

  private end(): void {
    const average = this.diffs.length === 0 ? 0 : this.diffs.reduce((sum, value) => sum + value, 0) / this.diffs.length;
    const tier = average >= this.cfg.greatMargin ? 2 : average >= -this.cfg.okMargin ? 1 : 0;
    this.outcome = {
      game: 'race',
      tier,
      score: average,
      rewards: [],
      detail: { rounds: this.round, earlyStart: this.early },
    };
    this.state = 'done';
    this.timer = 1.3;
  }
}
