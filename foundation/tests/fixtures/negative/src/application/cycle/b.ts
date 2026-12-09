import { stepA } from './a.ts';

export function stepB(): string {
  return `b${stepA()}`;
}
