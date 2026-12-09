import { value } from '@domain/index.ts';
import type { Clock } from '@application/index.ts';

export function renderHud(root: HTMLElement, clock: Clock): void {
  const at = clock.nowMs();
  root.textContent = `${value.n} @ ${at}`;
}
