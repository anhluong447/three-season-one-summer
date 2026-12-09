import { value } from '@domain/index.ts';

export interface Clock {
  nowMs(): number;
}

export const observedValue: number = value.n;
