/**
 * Native keyboard input.
 *
 * One keydown and one keyup listener on the window; every other input surface
 * is a DOM button owned by the view. Movement is held, not repeat-driven: the
 * controller's single frame loop samples the held direction, so the OS key
 * repeat rate cannot produce a second movement scheduler.
 */

import type { GridDirection } from '../../domain/session/contracts';
import type { NativeController } from './nativeController';
import type { NativeCounters } from './diagnostics';
import { createListenerRegistry } from './listeners';

export interface NativeInput {
  /** Drop every held key and stop movement (blur, hidden tab, teardown). */
  releaseAll(): void;
  dispose(): void;
}

export interface NativeInputOptions {
  readonly window: Window;
  readonly controller: NativeController;
  readonly counters: NativeCounters;
}

const MOVEMENT_KEYS: Readonly<Record<string, GridDirection>> = Object.freeze({
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
});

const CHOICE_KEYS: Readonly<Record<string, number>> = Object.freeze({
  '1': 0,
  '2': 1,
  '3': 2,
  '4': 3,
  '5': 4,
  '6': 5,
  '7': 6,
  '8': 7,
  '9': 8,
});

function tagNameOf(target: EventTarget | null): string {
  if (target === null || !('nodeType' in target)) return '';
  const node = target as Partial<HTMLElement>;
  return typeof node.tagName === 'string' ? node.tagName : '';
}

export function createNativeInput(options: NativeInputOptions): NativeInput {
  const registry = createListenerRegistry(options.counters, 'inputListeners');
  const controller = options.controller;
  /** Held keys in press order; the last one is the live direction. */
  const held: { key: string; direction: GridDirection }[] = [];

  const currentDirection = (): GridDirection | null => {
    const last = held[held.length - 1];
    return last === undefined ? null : last.direction;
  };

  const releaseKey = (key: string): void => {
    const index = held.findIndex((entry) => entry.key === key);
    if (index < 0) return;
    held.splice(index, 1);
    controller.holdDirection(currentDirection());
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    const tag = tagNameOf(event.target);
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    const onButton = tag === 'BUTTON';
    const confirmKey = event.key === 'Enter' || event.key === ' ';

    if (typing) return;
    // A visible focused button already owns Enter/Space activation; dispatching
    // here too would double-fire it. A button left focused on a screen that is
    // now hidden cannot activate, so keys go back to the game.
    if (onButton && confirmKey) {
      const button = event.target as HTMLElement;
      if (button.offsetParent !== null) return;
    }

    const direction = MOVEMENT_KEYS[event.key.toLowerCase()];
    if (direction !== undefined) {
      if (controller.phase() !== 'exploration') return;
      event.preventDefault();
      if (!held.some((entry) => entry.key === event.key)) held.push({ key: event.key, direction });
      controller.holdDirection(direction);
      return;
    }

    if (confirmKey) {
      if (controller.phase() !== 'dialogue') return;
      event.preventDefault();
      controller.intent({ type: 'advance' });
      return;
    }

    const choiceIndex = CHOICE_KEYS[event.key];
    if (choiceIndex !== undefined) {
      if (controller.phase() !== 'dialogue') return;
      controller.intent({ type: 'choose', index: choiceIndex });
    }
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    releaseKey(event.key);
  };

  registry.on<KeyboardEvent>(options.window, 'keydown', onKeyDown);
  registry.on<KeyboardEvent>(options.window, 'keyup', onKeyUp);

  return {
    releaseAll() {
      held.length = 0;
      controller.holdDirection(null);
    },

    dispose() {
      held.length = 0;
      registry.dispose();
    },
  };
}
