import type { Clock } from '@application/index.ts';

export function createBrowserClock(): Clock {
  return { nowMs: () => performance.now() };
}
