/** Race minigame: reaction duel, ported from `MG.games.race`. */

import type {
  MinigameKind,
  MinigameMachine,
  MinigameResult,
  MinigameView,
  RandomPort,
} from './types';
import { freezeMinigameResult, freezeMinigameView } from './types';
import { readRaceConfig } from './config';

export interface RaceOptions {
  readonly config: unknown;
  readonly fitness: number;
  readonly speed: number;
  readonly random: RandomPort;
}

/** Legacy `setTimeout(() => react(null), 1600)`: the false-start ceiling. */
const GO_WINDOW_SECONDS = 1.6;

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
  private reaction: number | null = null;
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

  /**
   * A race press carries no payload: the machine itself measures the reaction
   * from the accumulated frame time since GO. `at` is deliberately ignored so a
   * caller cannot submit a faster split than the simulation produced. Once the
   * final result exists the press is a no-op.
   */
  validPress(): boolean {
    return !this.done && this.outcome === null;
  }

  view(): MinigameView {
    return freezeMinigameView({
      game: 'race',
      state: this.state,
      finished: this.done,
      result: this.outcome,
      round: this.round,
      rounds: this.cfg.rounds,
      timer: Math.max(0, this.timer),
      reaction: this.reaction,
      diffs: this.diffs.slice(),
    });
  }

  press(_value?: number, _at?: number): void {
    if (this.done || this.outcome !== null) return;
    if (this.state === 'intro') this.begin();
    else if (this.state === 'wait') this.react(null);
    else if (this.state === 'go') {
      const elapsed = Math.min(GO_WINDOW_SECONDS, Math.max(0, GO_WINDOW_SECONDS - this.timer));
      this.react(elapsed);
    }
  }

  skip(): void {
    // Never replace a result the machine already produced; only a live race
    // can be settled neutrally.
    if (this.done || this.outcome !== null) return;
    // Legacy's skip link calls `finish(1)`: the neutral tier, no rewards.
    this.outcome = freezeMinigameResult({
      game: 'race',
      tier: 1,
      score: 0,
      rewards: [],
      detail: { rounds: this.round, skipped: true },
    });
    this.state = 'done';
    this.timer = 0;
    this.done = true;
  }

  update(dt: number): void {
    if (this.done) return;
    this.timer -= dt;
    if (this.timer > 0) return;
    if (this.state === 'wait') {
      // Preserve the part of the frame that elapsed after the GO signal; the
      // legacy UI's GO timestamp behaves the same way. If the frame also
      // crossed the reaction deadline, settle it now instead of waiting for a
      // tick that may never arrive.
      const leftover = Math.max(0, -this.timer);
      if (leftover >= GO_WINDOW_SECONDS) {
        this.state = 'go';
        this.timer = 0;
        this.react(GO_WINDOW_SECONDS);
        return;
      }
      this.state = 'go';
      this.timer = Math.max(0, GO_WINDOW_SECONDS - leftover);
    } else if (this.state === 'go') {
      // The GO timeout is a 1.6 s reaction, exactly like the legacy timer.
      this.react(GO_WINDOW_SECONDS);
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
    this.reaction = null;
    this.state = 'wait';
    const [low, high] = this.cfg.goDelayRange;
    this.timer = low + this.random() * (high - low);
  }

  /** `elapsed` is the machine's own clock; null means a false start. */
  private react(elapsed: number | null): void {
    if (this.state !== 'go' && this.state !== 'wait') return;
    const fit = this.fitness * this.cfg.fitnessBonusPerPoint;
    const seconds =
      this.state === 'wait' ? 0.6 + this.cfg.falseStartPenalty : elapsed ?? GO_WINDOW_SECONDS;
    const you = Math.max(0.12, seconds - fit);
    this.early = this.state === 'wait';
    this.reaction = you;
    const mira = Math.max(
      0.15,
      this.cfg.miraBase / this.speed + (this.random() - 0.5) * 2 * this.cfg.miraSpread,
    );
    this.diffs.push(mira - you);
    this.state = 'between';
    this.timer = 1.1;
  }

  private end(): void {
    const average =
      this.diffs.length === 0
        ? 0
        : this.diffs.reduce((sum, value) => sum + value, 0) / this.diffs.length;
    const tier = average >= this.cfg.greatMargin ? 2 : average >= -this.cfg.okMargin ? 1 : 0;
    this.outcome = freezeMinigameResult({
      game: 'race',
      tier,
      score: average,
      rewards: [],
      detail: { rounds: this.round, earlyStart: this.early },
    });
    this.state = 'done';
    this.timer = 1.3;
  }
}
