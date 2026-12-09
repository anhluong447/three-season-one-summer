import { createApp } from '@bootstrap/create.ts';
import { renderHud } from '@presentation/index.ts';

export function start(root: HTMLElement): void {
  renderHud(root, createApp().clock);
}
