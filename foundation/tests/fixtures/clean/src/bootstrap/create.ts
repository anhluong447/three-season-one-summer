import { createBrowserClock } from '@infrastructure/browser/clock.ts';
import { value } from '@domain/index.ts';
import type { Clock } from '@application/index.ts';

export interface App {
  readonly clock: Clock;
  readonly seed: number;
}

export function createApp(): App {
  return { clock: createBrowserClock(), seed: value.n };
}
