/**
 * Native input.
 *
 * One keydown and one keyup listener on the window, plus one pointermove that
 * only runs while pointer lock is held. Movement is held, not repeat-driven:
 * the controller's single frame loop samples the held direction (or the held
 * first-person keys), so the OS key repeat rate cannot produce a second
 * movement scheduler. Modal/menu keys consume exactly one action each.
 */

import type { GridDirection } from '../../domain/session/contracts';
import type { NativeController, FirstPersonInput } from './nativeController';
import type { NativeCounters } from './diagnostics';
import type { NativeModel } from './nativeModel';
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
  readonly readModel: () => NativeModel;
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

const PIANO_KEYS: Readonly<Record<string, number>> = Object.freeze({
  a: 0,
  s: 1,
  d: 2,
  f: 3,
  arrowleft: 0,
  arrowup: 1,
  arrowdown: 2,
  arrowright: 3,
  '1': 0,
  '2': 1,
  '3': 2,
  '4': 3,
});

const MODAL_KEYS: Readonly<Record<string, 'phone' | 'journal' | 'hearts' | 'items' | 'places' | 'knowledge' | 'album'>> =
  Object.freeze({
    tab: 'phone',
    j: 'journal',
    h: 'hearts',
    i: 'items',
    m: 'places',
    k: 'knowledge',
    c: 'album',
  });

function tagNameOf(target: EventTarget | null): string {
  if (target === null || !('nodeType' in target)) return '';
  const node = target as Partial<HTMLElement>;
  return typeof node.tagName === 'string' ? node.tagName : '';
}

function isTyping(target: EventTarget | null): boolean {
  const tag = tagNameOf(target);
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function createNativeInput(options: NativeInputOptions): NativeInput {
  const registry = createListenerRegistry(options.counters, 'inputListeners');
  const controller = options.controller;
  const doc = options.window.document;
  /** Held keys in press order; the last one is the live grid direction. */
  let held: { key: string; direction: GridDirection }[] = [];
  let running = false;

  const currentDirection = (): GridDirection | null => {
    const last = held[held.length - 1];
    return last === undefined ? null : last.direction;
  };

  const fpInput = (): FirstPersonInput => ({
    forward: held.some((entry) => entry.direction === 'up'),
    backward: held.some((entry) => entry.direction === 'down'),
    strafeLeft: held.some((entry) => entry.direction === 'left'),
    strafeRight: held.some((entry) => entry.direction === 'right'),
    run: running,
  });

  const syncMovement = (): void => {
    if (controller.firstPerson()) controller.setFirstPersonInput(fpInput());
    else controller.holdDirection(currentDirection());
  };

  const releaseKey = (key: string): void => {
    const wasHeld = held.some((entry) => entry.key === key);
    if (!wasHeld) return;
    held = held.filter((entry) => entry.key !== key);
    syncMovement();
  };

  const activateMenu = (index: number): boolean => {
    const menu = options.readModel().menu;
    if (menu === null) return false;
    const option = menu.options[index];
    if (option === undefined || !option.enabled) return false;
    controller.intent({ type: 'menuOption', optionId: option.id });
    return true;
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    const model = options.readModel();
    const lower = event.key.toLowerCase();
    const confirmKey = event.key === 'Enter' || event.key === ' ';
    if (isTyping(event.target)) {
      if (event.key === 'Escape' && model.modal !== null) controller.intent({ type: 'closeModal' });
      return;
    }

    if (model.modal !== null) {
      if (event.key === 'Escape') {
        event.preventDefault();
        controller.intent({ type: 'closeModal' });
      }
      return;
    }

    if (model.menu !== null) {
      if (event.key === 'Escape') {
        event.preventDefault();
        controller.intent({ type: 'closeMenu' });
        return;
      }
      const digit = CHOICE_KEYS[event.key];
      if (digit !== undefined && activateMenu(digit)) {
        event.preventDefault();
      }
      return;
    }

    if (model.phase === 'dialogue') {
      if (confirmKey) {
        event.preventDefault();
        controller.intent({ type: 'advance' });
        return;
      }
      const choiceIndex = CHOICE_KEYS[event.key];
      if (choiceIndex !== undefined) {
        controller.intent({ type: 'choose', index: choiceIndex });
      }
      return;
    }

    if (model.phase === 'minigame') {
      const game = model.minigame?.game ?? controller.minigame();
      if (game === 'quiz') {
        const answer = CHOICE_KEYS[event.key];
        if (answer !== undefined) {
          event.preventDefault();
          controller.intent({ type: 'minigamePress', value: answer });
        }
        return;
      }
      if (game === 'piano') {
        const lane = PIANO_KEYS[lower];
        if (lane !== undefined) {
          event.preventDefault();
          controller.intent({ type: 'minigamePress', value: lane });
        }
        return;
      }
      if (confirmKey) {
        event.preventDefault();
        controller.intent({ type: 'minigamePress' });
      }
      return;
    }

    if (model.phase !== 'exploration') return;

    if (event.key === 'Escape') {
      event.preventDefault();
      controller.intent({ type: 'openModal', kind: 'phone' });
      return;
    }
    const modalKey = MODAL_KEYS[lower];
    if (modalKey !== undefined && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      controller.intent({ type: 'openModal', kind: modalKey });
      return;
    }
    if (lower === 'p') {
      event.preventDefault();
      controller.intent({ type: 'photo' });
      return;
    }
    if (lower === 'v') {
      event.preventDefault();
      controller.intent({ type: 'toggleFirstPerson' });
      return;
    }
    if (event.shiftKey) running = true;

    const direction = MOVEMENT_KEYS[lower];
    if (direction !== undefined) {
      event.preventDefault();
      if (!held.some((entry) => entry.key === event.key)) {
        held = [...held, { key: event.key, direction }];
      }
      syncMovement();
      return;
    }

    if (confirmKey || lower === 'e') {
      event.preventDefault();
      controller.intent({ type: 'interact' });
    }
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.key === 'Shift') {
      running = false;
      if (held.length > 0) syncMovement();
      return;
    }
    releaseKey(event.key);
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (doc.pointerLockElement === null) return;
    if (!controller.firstPerson() || controller.phase() !== 'exploration') return;
    controller.addLook(-event.movementX * 0.0025);
  };

  registry.on<KeyboardEvent>(options.window, 'keydown', onKeyDown);
  registry.on<KeyboardEvent>(options.window, 'keyup', onKeyUp);
  registry.on<PointerEvent>(options.window, 'pointermove', onPointerMove);

  return {
    releaseAll() {
      held = [];
      running = false;
      controller.setFirstPersonInput({
        forward: false,
        backward: false,
        strafeLeft: false,
        strafeRight: false,
        run: false,
      });
      controller.holdDirection(null);
    },

    dispose() {
      held = [];
      running = false;
      registry.dispose();
    },
  };
}
