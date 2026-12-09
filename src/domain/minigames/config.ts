/** Defensive readers for the authored `data/minigames/*.json` records. */

import type {
  CookingRecipe,
  CookingStep,
  FishingConfig,
  FishingFish,
  PianoConfig,
  PianoSong,
  QuizConfig,
  QuizQuestion,
  RaceConfig,
} from '../content/types';

type Raw = Record<string, unknown>;

function record(value: unknown): Raw {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {};
}

function number(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
}

export function readRaceConfig(raw: unknown): Required<RaceConfig> {
  const value = record(raw);
  const range = Array.isArray(value['goDelayRange']) ? value['goDelayRange'] : [];
  const low = number(range[0], 0.9);
  const high = number(range[1], 2.4);
  return {
    rounds: number(value['rounds'], 3),
    miraBase: number(value['miraBase'], 0.34),
    miraSpread: number(value['miraSpread'], 0.08),
    falseStartPenalty: number(value['falseStartPenalty'], 0.25),
    fitnessBonusPerPoint: number(value['fitnessBonusPerPoint'], 0.008),
    greatMargin: number(value['greatMargin'], 0.04),
    okMargin: number(value['okMargin'], 0.12),
    goDelayRange: [low, high],
  };
}

export function readQuizConfig(raw: unknown): {
  timePerQuestion: number;
  questions: QuizQuestion[];
} {
  const value = record(raw);
  const questions: QuizQuestion[] = [];
  const list = Array.isArray(value['questions']) ? value['questions'] : [];
  for (const entry of list) {
    const question = record(entry);
    const answers = strings(question['a']);
    const correct = optionalNumber(question['correct']);
    if (typeof question['q'] !== 'string' || answers.length === 0 || correct === undefined) continue;
    questions.push({ q: question['q'], a: answers, correct });
  }
  return { timePerQuestion: number(value['timePerQuestion'], 14), questions };
}

export function readPianoConfig(raw: unknown): {
  hitWindow: number;
  tierRules: { great: number; ok: number };
  songs: Record<string, PianoSong>;
} {
  const value = record(raw);
  const tierRules = record(value['tierRules']);
  const songs: Record<string, PianoSong> = {};
  for (const [id, entry] of Object.entries(record(value['songs']))) {
    const song = record(entry);
    const notes: [number, number][] = [];
    const rawNotes = Array.isArray(song['notes']) ? song['notes'] : [];
    for (const note of rawNotes) {
      if (!Array.isArray(note) || note.length < 2) continue;
      const beat = optionalNumber(note[0]);
      const lane = optionalNumber(note[1]);
      if (beat === undefined || lane === undefined) continue;
      notes.push([beat, lane]);
    }
    const title = typeof song['title'] === 'string' ? song['title'] : undefined;
    const bpm = optionalNumber(song['bpm']);
    const lead = optionalNumber(song['lead']);
    songs[id] = {
      ...(title === undefined ? {} : { title }),
      ...(bpm === undefined ? {} : { bpm }),
      ...(lead === undefined ? {} : { lead }),
      notes,
    };
  }
  return {
    hitWindow: number(value['hitWindow'], 0.32),
    tierRules: {
      great: number(tierRules['great'], 0.85),
      ok: number(tierRules['ok'], 0.5),
    },
    songs,
  };
}

export function readFishingConfig(raw: unknown): Required<FishingConfig> {
  const value = record(raw);
  const range = Array.isArray(value['waitRange']) ? value['waitRange'] : [];
  const fish: FishingFish[] = [];
  const rawFish = Array.isArray(value['fish']) ? value['fish'] : [];
  for (const entry of rawFish) {
    const record_ = record(entry);
    if (typeof record_['id'] !== 'string') continue;
    fish.push({
      id: record_['id'],
      w: number(record_['w'], 0),
      speed: number(record_['speed'], 1),
      zone: number(record_['zone'], 0),
      value: number(record_['value'], 0),
    });
  }
  return {
    casts: number(value['casts'], 4),
    waitRange: [number(range[0], 1.1), number(range[1], 3.2)],
    biteWindow: number(value['biteWindow'], 0.95),
    zoneBonusPerCharm: number(value['zoneBonusPerCharm'], 0.006),
    great: number(value['great'], 5),
    ok: number(value['ok'], 2),
    fish,
  };
}

export function readCookingConfig(raw: unknown): {
  great: number;
  ok: number;
  recipes: Record<string, Required<CookingRecipe>>;
} {
  const value = record(raw);
  const recipes: Record<string, Required<CookingRecipe>> = {};
  for (const [id, entry] of Object.entries(record(value['recipes']))) {
    const recipe = record(entry);
    const steps: CookingStep[] = [];
    const rawSteps = Array.isArray(recipe['steps']) ? recipe['steps'] : [];
    for (const entryStep of rawSteps) {
      const step = record(entryStep);
      const label = typeof step['label'] === 'string' ? step['label'] : undefined;
      const icon = typeof step['icon'] === 'string' ? step['icon'] : undefined;
      steps.push({
        ...(label === undefined ? {} : { label }),
        ...(icon === undefined ? {} : { icon }),
        speed: number(step['speed'], 1.2),
        zone: number(step['zone'], 0.25),
      });
    }
    recipes[id] = {
      title: typeof recipe['title'] === 'string' ? recipe['title'] : '',
      icon: typeof recipe['icon'] === 'string' ? recipe['icon'] : '',
      steps,
    };
  }
  return {
    great: number(value['great'], 1.35),
    ok: number(value['ok'], 0.7),
    recipes,
  };
}
