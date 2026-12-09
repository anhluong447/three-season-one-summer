/** Fishing: casts, bite window, reel marker and rewards, ported from `MG.games.fishing`. */

import type {
  MinigameKind,
  MinigameMachine,
  MinigameResult,
  MinigameView,
  RandomPort,
} from './types';
import { freezeMinigameResult, freezeMinigameView } from './types';
import { readFishingConfig } from './config';

export interface FishingOptions {
  readonly config: unknown;
  readonly charm: number;
  readonly random: RandomPort;
}

type FishingState = 'ready' | 'wait' | 'bite' | 'reel' | 'result' | 'done';

export class FishingGame implements MinigameMachine {
  readonly game: MinigameKind = 'fishing';
  state: FishingState = 'ready';
  private readonly cfg: ReturnType<typeof readFishingConfig>;
  private readonly charm: number;
  private readonly random: RandomPort;
  private cast = 0;
  private timer = 0;
  private score = 0;
  private readonly caught: string[] = [];
  private fish: ReturnType<typeof readFishingConfig>['fish'][number] | null = null;
  private marker = 0;
  private direction = 1;
  private zoneCenter = 0.5;
  private zoneWidth = 0.3;
  private time = 0;
  private outcome: MinigameResult | null = null;
  private done = false;

  constructor(options: FishingOptions) {
    this.cfg = readFishingConfig(options.config);
    this.charm = options.charm;
    this.random = options.random;
    this.nextCast();
  }

  get finished(): boolean {
    return this.done;
  }

  result(): MinigameResult | null {
    return this.outcome;
  }

  view(): MinigameView {
    return freezeMinigameView({
      game: 'fishing',
      state: this.state,
      finished: this.done,
      result: this.outcome,
      cast: this.cast,
      casts: this.cfg.casts,
      timer: Math.max(0, this.timer),
      marker: this.marker,
      zoneCenter: this.zoneCenter,
      zoneWidth: this.zoneWidth,
      caught: this.caught.length,
      score: this.score,
    });
  }

  /** Fishing has one input: the confirm press. */
  validPress(): boolean {
    return !this.done;
  }

  /** Skip always awards the minnow, exactly like the legacy link. */
  skip(): void {
    if (this.done) return;
    this.caught.push('fish_minnow');
    this.finish(1);
  }

  press(): void {
    if (this.done) return;
    if (this.state === 'ready') {
      this.cast += 1;
      this.state = 'wait';
      const [low, high] = this.cfg.waitRange;
      this.timer = low + this.random() * (high - low);
    } else if (this.state === 'wait') {
      this.finishResult(1.1);
    } else if (this.state === 'bite') {
      this.fish = this.pickFish();
      this.state = 'reel';
      this.marker = 0;
      this.direction = 1;
      const bonus = this.charm * this.cfg.zoneBonusPerCharm;
      this.zoneWidth = Math.min(0.6, (this.fish?.zone ?? 0) + bonus);
      this.zoneCenter = 0.3 + this.random() * 0.4;
    } else if (this.state === 'reel') {
      const ok = Math.abs(this.marker - this.zoneCenter) <= this.zoneWidth / 2;
      if (ok && this.fish) {
        this.score += this.fish.value ?? 0;
        this.caught.push(this.fish.id);
      }
      this.fish = null;
      this.finishResult(ok ? 1.3 : 1.1);
    }
  }

  update(dt: number): void {
    if (this.done) return;
    this.time += dt;
    if (this.state === 'done') {
      this.timer -= dt;
      if (this.timer <= 0) this.done = true;
      return;
    }
    if (this.state === 'wait') {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.state = 'bite';
        this.timer = this.cfg.biteWindow;
      }
    } else if (this.state === 'bite') {
      this.timer -= dt;
      if (this.timer <= 0) this.finishResult(1.1);
    } else if (this.state === 'reel') {
      this.marker += this.direction * dt * (this.fish?.speed ?? 1) * 0.9;
      if (this.marker >= 1) {
        this.marker = 1;
        this.direction = -1;
      }
      if (this.marker <= 0) {
        this.marker = 0;
        this.direction = 1;
      }
    } else if (this.state === 'result') {
      this.timer -= dt;
      if (this.timer <= 0) this.nextCast();
    }
  }

  private nextCast(): void {
    if (this.cast >= this.cfg.casts) {
      this.end();
      return;
    }
    this.state = 'ready';
  }

  private finishResult(hold: number): void {
    this.state = 'result';
    this.timer = hold;
  }

  private pickFish(): ReturnType<typeof readFishingConfig>['fish'][number] | null {
    const total = this.cfg.fish.reduce((sum, fish) => sum + (fish.w ?? 0), 0);
    let roll = this.random() * total;
    for (const fish of this.cfg.fish) {
      roll -= fish.w ?? 0;
      if (roll <= 0) return fish;
    }
    return this.cfg.fish[0] ?? null;
  }

  private end(): void {
    const tier = this.score >= this.cfg.great ? 2 : this.score >= this.cfg.ok ? 1 : 0;
    this.outcome = freezeMinigameResult({
      game: 'fishing',
      tier,
      score: this.score,
      rewards: [...this.caught],
      detail: { caught: this.caught.length },
    });
    this.state = 'done';
    this.timer = 1.4;
  }

  private finish(tier: 0 | 1 | 2): void {
    this.outcome = freezeMinigameResult({
      game: 'fishing',
      tier,
      score: this.score,
      rewards: [...this.caught],
      detail: { caught: this.caught.length },
    });
    this.state = 'done';
    this.done = true;
  }
}
