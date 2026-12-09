/** Four-lane rhythm game, ported from `MG.games.piano`. */

import type { MinigameKind, MinigameMachine, MinigameResult } from './types';
import { readPianoConfig } from './config';

export interface PianoOptions {
  readonly config: unknown;
  readonly song: string | null;
}

interface Note {
  beat: number;
  lane: number;
  hit: boolean;
  miss: boolean;
}

export class PianoGame implements MinigameMachine {
  readonly game: MinigameKind = 'piano';
  state = 'playing';
  private readonly hitWindow: number;
  private readonly tierRules: { great: number; ok: number };
  private readonly notes: Note[];
  private readonly bpm: number;
  private readonly lead: number;
  private readonly endBeat: number;
  private readonly total: number;
  private time = -2.2;
  private hits = 0;
  private combo = 0;
  private bestCombo = 0;
  private over = false;
  private timer = 0;
  private outcome: MinigameResult | null = null;
  private done = false;

  constructor(options: PianoOptions) {
    const config = readPianoConfig(options.config);
    const songs = config.songs;
    const song = (options.song !== null ? songs[options.song] : undefined) ?? songs[Object.keys(songs)[0] ?? ''];
    this.hitWindow = config.hitWindow;
    this.tierRules = config.tierRules;
    this.bpm = song?.bpm ?? 90;
    this.lead = song?.lead ?? 4;
    this.notes = (song?.notes ?? []).map((note) => ({ beat: note[0] + this.lead, lane: note[1], hit: false, miss: false }));
    this.total = this.notes.length;
    this.endBeat = (this.notes[this.notes.length - 1]?.beat ?? 0) + 2;
    if (!song) {
      this.outcome = { game: 'piano', tier: 1, score: 0, rewards: [], detail: { skipped: true } };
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

  private beatNow(): number {
    return (Math.max(0, this.time) * this.bpm) / 60;
  }

  /** Lane 0-3. */
  press(lane?: number): void {
    if (this.done || this.over || this.time < 0 || lane === undefined) return;
    const beat = this.beatNow();
    let best: Note | null = null;
    for (const note of this.notes) {
      if (note.lane !== lane || note.hit || note.miss) continue;
      if (Math.abs(note.beat - beat) > this.hitWindow) continue;
      if (!best || Math.abs(note.beat - beat) < Math.abs(best.beat - beat)) best = note;
    }
    if (best) {
      best.hit = true;
      this.hits += 1;
      this.combo += 1;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
    } else {
      this.combo = 0;
    }
  }

  skip(): void {
    this.outcome = { game: 'piano', tier: 1, score: 0, rewards: [], detail: { skipped: true } };
    this.state = 'done';
    this.done = true;
  }

  update(dt: number): void {
    if (this.done || this.state === 'done') {
      if (this.state === 'done' && !this.done) {
        this.timer -= dt;
        if (this.timer <= 0) this.done = true;
      }
      return;
    }
    this.time += dt;
    if (this.over) return;
    const beat = this.beatNow();
    for (const note of this.notes) {
      if (!note.hit && !note.miss && beat > note.beat + this.hitWindow) {
        note.miss = true;
        this.combo = 0;
      }
    }
    if (beat > this.endBeat) {
      this.over = true;
      const accuracy = this.total === 0 ? 0 : this.hits / this.total;
      const tier = accuracy >= this.tierRules.great ? 2 : accuracy >= this.tierRules.ok ? 1 : 0;
      this.outcome = {
        game: 'piano',
        tier,
        score: accuracy,
        rewards: [],
        detail: { hits: this.hits, total: this.total, bestCombo: this.bestCombo },
      };
      this.state = 'done';
      this.timer = 1.5;
    }
  }
}
