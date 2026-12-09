import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { createCatalog } from './support/parity';
import { createMinigame, type MinigameMachine, type RandomPort } from '@domain/minigames';
import { RaceGame } from '@domain/minigames/race';
import { QuizGame } from '@domain/minigames/quiz';
import { PianoGame } from '@domain/minigames/piano';
import { FishingGame } from '@domain/minigames/fishing';
import { CookingGame } from '@domain/minigames/cooking';

const require = createRequire(import.meta.url);
const harness = require('../../../tests/legacy/minigames/harness.cjs') as {
  createMinigameSession(): Promise<{
    start(game: string, params?: Record<string, unknown>): {
      parent: { el: unknown };
      inst: { onPress(action: string): void; update(dt: number): void; skipTo(): void };
      tiers: number[];
    };
    advance(ms: number): void;
    gameConfig(name: string): Record<string, unknown>;
    scriptRandom(values: number[]): void;
  }>;
  scriptRandom(session: unknown, values: number[]): void;
};

function scripted(values: number[]): RandomPort {
  let index = 0;
  return () => {
    if (index < values.length) return values[index++] ?? 0.5;
    return values[values.length - 1] ?? 0.5;
  };
}

function draws(count: number, seed = 7): number[] {
  let state = seed >>> 0 || 1;
  const out: number[] = [];
  for (let index = 0; index < count; index += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out.push(state / 4294967296);
  }
  return out;
}

const catalog = createCatalog();
const configs = catalog.minigames;

async function raceTier(values: number[]): Promise<{ legacy: number; next: number }> {
  const session = await harness.createMinigameSession();
  harness.scriptRandom(session, values);
  const run = session.start('race', { speed: 1 });
  run.inst.onPress('confirm');
  session.advance(1650);
  run.inst.onPress('confirm');
  session.advance(1100);
  session.advance(1650);
  run.inst.onPress('confirm');
  session.advance(1100);
  session.advance(1650);
  run.inst.onPress('confirm');
  session.advance(2500);

  const machine = new RaceGame({ config: configs['race'], fitness: 0, speed: 1, random: scripted(values) });
  machine.press();
  machine.update(1.65);
  machine.press(0);
  machine.update(1.1);
  machine.update(1.65);
  machine.press(0);
  machine.update(1.1);
  machine.update(1.65);
  machine.press(0);
  machine.update(1.1);
  machine.update(1.3);
  expect(machine.finished).toBe(true);
  return { legacy: run.tiers[run.tiers.length - 1] ?? -1, next: machine.result()?.tier ?? -1 };
}

async function quizTier(values: number[], strategy: 'first' | 'correct'): Promise<{ legacy: number; next: number }> {
  const session = await harness.createMinigameSession();
  harness.scriptRandom(session, values);
  const run = session.start('quiz', { rounds: 5 });
  const machine = new QuizGame({ config: configs['quiz'], rounds: 5, random: scripted(values) });
  for (let question = 0; question < 5; question += 1) {
    const options = machine.options();
    if (!options) throw new Error('quiz ended early');
    const index = strategy === 'correct' ? options.findIndex((option) => option.ok) : 0;
    const buttons = quizButtons(session, run);
    const target = buttons[index];
    if (!target) throw new Error('missing option');
    target.click();
    machine.press(index);
    session.advance(1000);
    machine.update(1);
  }
  session.advance(2000);
  machine.update(2);
  expect(machine.finished).toBe(true);
  return { legacy: run.tiers[run.tiers.length - 1] ?? -1, next: machine.result()?.tier ?? -1 };
}

function quizButtons(
  session: unknown,
  run: { parent: { el: unknown } },
): { click(): void }[] {
  const api = session as {
    byClassIn(root: unknown, token: string): { children: { textContent: string }[]; onclick: (() => void) | null }[];
  };
  return api
    .byClassIn(run.parent.el, 'quiz-opt')
    .map((element) => ({ click: () => element.onclick?.() }));
}

async function pianoTier(): Promise<{ legacy: number; next: number }> {
  const session = await harness.createMinigameSession();
  const run = session.start('piano', { song: 'lullaby' });
  const cfg = session.gameConfig('piano') as {
    songs: Record<string, { bpm: number; lead: number; notes: number[][] }>;
  };
  const song = cfg.songs['lullaby'];
  if (!song) throw new Error('missing lullaby');
  const machine = new PianoGame({ config: configs['piano'], song: 'lullaby' });
  const targets = song.notes.map((note) => ({ time: ((note[0] ?? 0) + song.lead) * 60 / song.bpm, lane: note[1] ?? 0 }));
  const dt = 0.02;
  let time = -2.2;
  for (const target of targets) {
    while (time < target.time - 0.01) {
      run.inst.update(dt);
      machine.update(dt);
      time += dt;
    }
    run.inst.onPress(['left', 'down', 'up', 'right'][target.lane] ?? 'left');
    machine.press(target.lane);
  }
  for (let index = 0; index < 120; index += 1) {
    run.inst.update(0.02);
    machine.update(0.02);
  }
  session.advance(2000);
  machine.update(2);
  expect(machine.finished).toBe(true);
  return { legacy: run.tiers[run.tiers.length - 1] ?? -1, next: machine.result()?.tier ?? -1 };
}

async function fishingTier(values: number[]): Promise<{ legacy: number; next: number }> {
  const session = await harness.createMinigameSession();
  harness.scriptRandom(session, values);
  const run = session.start('fishing', {});
  const machine = new FishingGame({ config: configs['fishing'], charm: 0, random: scripted(values) });

  // Cast 1: wait, hook the minnow, then reel exactly at the generated centre.
  run.inst.onPress('confirm');
  machine.press();
  run.inst.update(2.15);
  machine.update(2.15);
  run.inst.onPress('confirm');
  machine.press();
  // The authored first fish moves at 1.1 tiles/s * 0.9.
  run.inst.update(0.303);
  machine.update(0.303);
  run.inst.onPress('confirm');
  machine.press();
  run.inst.update(1.4);
  machine.update(1.4);

  // Remaining casts: press ready then press again immediately (early).
  for (let cast = 1; cast < 4; cast += 1) {
    run.inst.onPress('confirm');
    machine.press();
    run.inst.onPress('confirm');
    machine.press();
    run.inst.update(1.2);
    machine.update(1.2);
  }
  run.inst.update(1.6);
  session.advance(1600);
  machine.update(1.6);
  expect(machine.finished).toBe(true);
  return { legacy: run.tiers[run.tiers.length - 1] ?? -1, next: machine.result()?.tier ?? -1 };
}

async function cookingTier(values: number[]): Promise<{ legacy: number; next: number }> {
  const session = await harness.createMinigameSession();
  harness.scriptRandom(session, values);
  const run = session.start('cooking', { recipe: 'bento' });
  const machine = new CookingGame({ config: configs['cooking'], recipe: 'bento', intellect: 0, random: scripted(values) });
  const recipe = (configs['cooking'] as { recipes: Record<string, { steps: { speed: number }[] }> }).recipes['bento'];
  if (!recipe) throw new Error('missing bento');
  const centres = values.slice();
  let drawIndex = 0;
  run.inst.onPress('confirm');
  machine.press();
  for (const step of recipe.steps) {
    // zoneCentre = 0.25 + u * 0.5, marker = speed * 0.9 * dt.
    const centre = 0.25 + (centres[drawIndex++] ?? 0.5) * 0.5;
    const dt = centre / (step.speed * 0.9);
    session.advance(dt * 1000);
    run.inst.update(dt);
    machine.update(dt);
    run.inst.onPress('confirm');
    machine.press();
    session.advance(750);
    machine.update(0.75);
  }
  session.advance(1600);
  machine.update(1.6);
  expect(machine.finished).toBe(true);
  return { legacy: run.tiers[run.tiers.length - 1] ?? -1, next: machine.result()?.tier ?? -1 };
}

describe('R02.09 minigame differential parity (C025-C029)', () => {
  it('C025 race reaction, false start and scoring bands', async () => {
    for (const values of [draws(10), draws(10, 99)]) {
      const result = await raceTier(values);
      expect(result.next).toBe(result.legacy);
    }
  });

  it('C026 quiz question order, scoring bands and answer positions', async () => {
    for (const strategy of ['first', 'correct'] as const) {
      const result = await quizTier(draws(400, 21), strategy);
      expect(result.next).toBe(result.legacy);
    }
  });

  it('C027 piano note hits, misses and accuracy tiers', async () => {
    const result = await pianoTier();
    expect(result.next).toBe(result.legacy);
  });

  it('C028 fishing cast, bite window, reel zone and inventory rewards', async () => {
    const result = await fishingTier(draws(20, 5));
    expect(result.next).toBe(result.legacy);
  });

  it('C029 cooking step zones, intellect bonus and average tier', async () => {
    const result = await cookingTier(draws(20, 13));
    expect(result.next).toBe(result.legacy);
  });

  it('unknown game, skip and double finish behave without a second result', async () => {
    const machine = createMinigame('unknown', {}, {
      configs,
      fitness: 0,
      charm: 0,
      intellect: 0,
      random: scripted([0.5]),
    });
    expect(machine).toBeNull();

    const skip = new FishingGame({ config: configs['fishing'], charm: 0, random: scripted([0.5]) });
    skip.skip();
    skip.skip();
    expect(skip.finished).toBe(true);
    expect(skip.result()?.tier).toBe(1);
    expect(skip.result()?.rewards).toEqual(['fish_minnow']);

    const quiz = new QuizGame({ config: configs['quiz'], rounds: 5, random: scripted([0.5]) });
    const tier = (): number => quiz.result()?.tier ?? -1;
    quiz.skip();
    const first = tier();
    quiz.skip();
    expect(tier()).toBe(first);
    const asMachine: MinigameMachine = quiz;
    expect(asMachine.finished).toBe(true);
  });
});
