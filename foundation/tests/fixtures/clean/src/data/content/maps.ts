import { value } from '@domain/index.ts';
import type { Clock } from '@application/index.ts';

export interface MapRow {
  readonly day: number;
  readonly observedAtMs: number;
}

export function catalogRow(clock: Clock): MapRow {
  return { day: value.n, observedAtMs: clock.nowMs() };
}
