import { describe, expect, it } from 'vitest';

import { HeadlessGame } from '@application/game/headlessGame';
import type { PromiseRecordData } from '@domain/session/state';
import { createCatalog } from './support/parity';

const catalog = createCatalog();
const CLOCK = 1767225600000;

function boot(): HeadlessGame {
  const game = new HeadlessGame(catalog, {
    now: () => CLOCK,
    capture: () => 'data:image/jpeg;base64,AAAA',
  });
  game.dispatch({ type: 'newGame', name: 'Ada', seed: 42 });
  return game;
}

describe('A1-1 engine regressions', () => {
  it('runs a villager favor reward exactly once, not on every delivery', () => {
    const game = boot();
    try {
      const engine = game.engine;
      engine.addItem('skewers', 2);
      game.dispatch({ type: 'placeAt', map: 'square', spawn: 'default' });
      const money = engine.state.money;
      const fitness = engine.state.stats.fitness;
      const friendship = engine.state.friends['gen'] ?? 0;

      expect(engine.startNpcFavor('gen', 'deliver')).toBe(true);
      expect(engine.state.flags['favor_gen_done']).toBe(true);
      expect(engine.state.money).toBe(money + 25);
      expect(engine.state.stats.fitness).toBe(fitness + 1);
      expect(engine.state.friends['gen'] ?? 0).toBe(friendship + 3);
      // The first delivery starts its line; release it before retrying.
      engine.dialogue.abort();

      const afterMoney = engine.state.money;
      const afterFriendship = engine.state.friends['gen'] ?? 0;
      const afterInventory = engine.state.inventory['skewers'] ?? 0;
      expect(engine.startNpcFavor('gen', 'deliver')).toBe(false);
      expect(engine.state.money).toBe(afterMoney);
      expect(engine.state.stats.fitness).toBe(fitness + 1);
      expect(engine.state.friends['gen'] ?? 0).toBe(afterFriendship);
      expect(engine.state.inventory['skewers'] ?? 0).toBe(afterInventory);
    } finally {
      game.dispose();
    }
  });

  it('settles an unbuildable minigame neutrally in the same command', () => {
    const game = boot();
    try {
      const engine = game.engine;
      expect(engine.dialogue.startNodes({ n0: { minigame: 'ghost' } }, 'n0')).not.toBeNull();
      expect(engine.dialogue.view?.type).toBe('minigame');

      expect(engine.beginMinigame()).toBe(false);
      expect(engine.minigame).toBeNull();
      // The node advanced neutrally instead of leaving a `minigame` view with
      // no machine (which would deadlock the minigame commands).
      expect(engine.dialogue.view).toBeNull();
      expect(engine.state.flags['last_minigame_tier']).toBe(1);
    } finally {
      game.dispose();
    }
  });

  it('reports appointment availability and starts the authored event once', () => {
    const game = boot();
    try {
      const engine = game.engine;
      expect(engine.appointmentState('none')).toBeNull();
      expect(engine.promise.offer('promise_mira_clinic_01')).not.toBeNull();
      expect(engine.promise.accept('promise_mira_clinic_01')).toBe(true);

      const notDue = engine.appointmentState('promise_mira_clinic_01');
      expect(notDue?.enabled).toBe(false);
      expect(notDue?.reason).toBe('ui.reasonTime');

      engine.state.day = 12;
      engine.state.slot = 2;
      engine.setLocation('beach', 16, 4, 'left');
      engine.world.setOccupants([{ id: 'mira', x: 15, y: 4 }], []);
      engine.world.refreshFocus();
      const menu = engine.interactionMenu();
      const option = menu?.options.find(
        (entry) => entry.id === 'appointment:promise_mira_clinic_01',
      );
      expect(option?.enabled).toBe(true);
      expect(option?.action).toEqual({
        kind: 'command',
        command: { type: 'attendAppointment', promiseId: 'promise_mira_clinic_01' },
      });

      const due = engine.appointmentState('promise_mira_clinic_01');
      expect(due?.enabled).toBe(true);
      expect(engine.startPromiseAttendance('promise_mira_clinic_01')).toBe(true);
      expect(engine.dialogue.active).toBe(true);
      expect(engine.state.location.map).toBe('beach');
    } finally {
      game.dispose();
    }
  });

  it('resolves promise deadlines without spreading an unbounded slot array', () => {
    const game = boot();
    try {
      const engine = game.engine;
      expect(engine.promise.offer('promise_mira_clinic_01')).not.toBeNull();
      expect(engine.promise.accept('promise_mira_clinic_01')).toBe(true);
      const record = engine.promise.get('promise_mira_clinic_01') as PromiseRecordData | null;
      if (record === null) throw new Error('missing promise');
      // A hostile record that bypassed save validation; settlement must still
      // be total instead of throwing out of `Math.max(...slots)`.
      record.slots = Array.from({ length: 200_000 }, () => 'evening');
      expect(() => engine.promise.resolveDeadlines(12, 0)).not.toThrow();
      expect(engine.promise.get('promise_mira_clinic_01')?.status).toBe('accepted');
      expect(() => engine.promise.resolveDeadlines(12, 3)).not.toThrow();
      expect(engine.promise.get('promise_mira_clinic_01')?.status).toBe('missed');
    } finally {
      game.dispose();
    }
  });
});
