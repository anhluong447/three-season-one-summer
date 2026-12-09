import { stepB } from './b.ts';

export function stepA(): string {
  return `a${stepB()}`;
}
