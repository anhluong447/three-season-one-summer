/** Book quiz: question order, scoring and timer, ported from `MG.games.quiz`. */

import type { MinigameKind, MinigameMachine, MinigameResult, RandomPort } from './types';
import { readQuizConfig } from './config';

export interface QuizOptions {
  readonly config: unknown;
  readonly rounds: number;
  readonly random: RandomPort;
}

interface QuizOption {
  text: string;
  ok: boolean;
}

export class QuizGame implements MinigameMachine {
  readonly game: MinigameKind = 'quiz';
  state = 'question';
  private readonly timePerQuestion: number;
  private readonly pool: { q: string; a: readonly string[]; correct: number }[];
  private readonly random: RandomPort;
  private index = -1;
  private correct = 0;
  private left = 0;
  private locked = false;
  private current: QuizOption[] | null = null;
  private timer = 0;
  private outcome: MinigameResult | null = null;
  private done = false;

  constructor(options: QuizOptions) {
    const config = readQuizConfig(options.config);
    this.timePerQuestion = config.timePerQuestion;
    this.random = options.random;
    const rounds = Math.min(options.rounds, config.questions.length || 1);
    this.pool = config.questions
      .slice()
      .sort(() => this.random() - 0.5)
      .slice(0, rounds);
    this.next();
  }

  get finished(): boolean {
    return this.done;
  }

  /** Authoritative option order for the current question. */
  options(): { text: string; ok: boolean }[] | null {
    return this.current === null ? null : this.current.map((option) => ({ ...option }));
  }

  result(): MinigameResult | null {
    return this.outcome;
  }

  /** `index` -1 is the timed-out path. */
  press(index?: number): void {
    this.choose(index === undefined ? -1 : index);
  }

  skip(): void {
    this.outcome = { game: 'quiz', tier: 1, score: this.correct, rewards: [], detail: { skipped: true } };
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
    if (this.locked) {
      this.timer -= dt;
      if (this.timer <= 0) this.next();
      return;
    }
    if (!this.current) return;
    this.left -= dt;
    if (this.left <= 0) this.choose(-1);
  }

  private next(): void {
    this.index += 1;
    if (this.index >= this.pool.length) {
      this.end();
      return;
    }
    const source = this.pool[this.index];
    if (!source) {
      this.end();
      return;
    }
    this.current = source.a
      .map((text, position) => ({ text, ok: position === source.correct }))
      .sort(() => this.random() - 0.5);
    this.locked = false;
    this.left = this.timePerQuestion;
    this.state = 'question';
  }

  private choose(index: number): void {
    if (this.locked || !this.current || this.state !== 'question') return;
    this.locked = true;
    const option = index >= 0 ? this.current[index] : undefined;
    if (option?.ok === true) this.correct += 1;
    this.timer = 1;
  }

  private end(): void {
    const total = this.pool.length;
    const mistakes = total - this.correct;
    const tier = mistakes <= 1 ? 2 : this.correct >= Math.ceil(total / 2) ? 1 : 0;

    this.state = 'done';
    this.timer = 1.5;
    this.outcome = {
      game: 'quiz',
      tier,
      score: this.correct,
      rewards: [],
      detail: { total, correct: this.correct },
    };
  }
}
