import type { Value } from '@domain/index.ts';

export interface Clock {
  nowMs(): number;
}

export function describeValue(value: Value): string {
  return `value:${value.n}`;
}
