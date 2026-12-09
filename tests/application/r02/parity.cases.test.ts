import { describe, expect, it } from 'vitest';
import { HeadlessGame } from '@application/game/headlessGame';
import type { AnyView, LegacySession } from './support/parity';
import {
  assertParity,
  createCatalog,
  createHeadless,
  createLegacy,
  createLegacyGame,
  normalizeView,
  stableJson,
} from './support/parity';

type Send = (type: string, props?: Record<string, unknown>) => unknown;

function both(legacy: LegacySession, headless: HeadlessGame): Send {
  return (type, props = {}) => {
    const legacyResult = legacy.dispatch({ type, ...props });
    const headlessResult = headless.dispatch({ type, ...props });
    return [legacyResult, headlessResult];
  };
}

function bothState(legacy: LegacySession, headless: HeadlessGame): Send {
  return (type, props = {}) => {
    legacy.dispatch({ type, ...props });
    return headless.dispatch({ type, ...props });
  };
}

function finish(send: Send, legacy: LegacySession): void {
  for (let index = 0; index < 200; index++) {
    const view = legacy.getView() as AnyView;
    if (!view) return;
    if (view.type === 'line') send('advance');
    else if (view.type === 'choice') {
      const choice = view.choices?.find((entry) => entry.enabled);
      if (!choice) throw new Error('no enabled choice');
      send('choose', { index: choice.index });
    } else if (view.type === 'minigame') send('resolveMinigame', { tier: 0 });
    else throw new Error('unexpected view');
  }
  throw new Error('dialogue did not finish');
}

function assertBoth(legacy: LegacySession, headless: HeadlessGame): void {
  assertParity(expect, legacy, headless);
}

describe('R02 differential parity C001-C020', () => {
  it('C001 new game seeds and name normalisation', () => {
    for (const seed of [0, 1, 42, 123456, 0x7fffffff, 0x80000000, 0xffffffff, -1]) {
      const legacy = createLegacy(seed);
      const headless = new HeadlessGame(createCatalog(), { now: () => 1700000000000 });
      both(legacy, headless)('newGame', { name: '   MathematicianAda    ', seed });
      assertBoth(legacy, headless);
      expect(headless.getState().playerName).toBe('MathematicianA');
      expect(headless.getState().money).toBe(40);
      expect(headless.getState().affection).toEqual({ mira: 0, yuki: 0, rin: 0 });
      legacy.dispose();
      headless.dispose();
    }
  });

  it('C002 main.newGame entry orchestration and cues', () => {
    const legacy = createLegacy(42, 1700000000123);
    const headless = new HeadlessGame(createCatalog(), { now: () => 1700000000123 });
    const send = both(legacy, headless);
    send('mainNewGame', { name: 'Ada' });
    assertBoth(legacy, headless);
    expect(headless.getState().journal.map((entry) => entry.key)).toEqual([
      'arrival',
      'tip_gifts',
      'tip_time',
    ]);
    const legacySignals = legacy
      .drainEvents()
      .filter((event) => /^(ui|world|audio)\./.test((event as { type: string }).type))
      .map((event) => {
        const record = event as { type: string; args: unknown[] };
        return [record.type, ...record.args.map((arg) => stableJson(arg))];
      });
    const cues = headless.drainCues().map((cue) => {
      if (cue.type === 'ui.popAll') return ['ui.popAll'];
      if (cue.type === 'ui.showHUD') return ['ui.showHUD', stableJson(cue['visible'])];
      if (cue.type === 'world.freeze') return ['world.freeze', stableJson(cue['frozen'])];
      if (cue.type === 'world.enter') {
        return ['world.enter', stableJson(cue['map']), stableJson(cue['x']), stableJson(cue['y']), stableJson(cue['dir'])];
      }
      return [cue.type, stableJson(cue['key'])];
    });
    expect(cues).toEqual(legacySignals);
    legacy.dispose();
    headless.dispose();
  });

  it('C003 forecast and codec RNG restore', () => {
    for (const seed of [1, 42, 123456]) {
      const legacy = createLegacyGame(seed);
      const headless = createHeadless(seed);
      assertBoth(legacy, headless);
      const payload = JSON.stringify(headless.getState());
      headless.dispatch({ type: 'serialize' });
      headless.engine.state.deserialize(JSON.parse(payload));
      legacy.TS.GameState.deserialize(JSON.parse(payload));
      for (let draw = 0; draw < 20; draw++) {
        expect(headless.engine.state.rng.next()).toBe(legacy.TS.GameState.rng.next());
      }
      expect(headless.engine.state.forecast[10]).toBe('sunny');
      legacy.dispose();
      headless.dispose();
    }
  });

  it('C004 four slots, midnight, day 30 and reset counters', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    const send = both(legacy, headless);
    legacy.TS.GameState.slot = 2;
    headless.engine.state.slot = 2;
    legacy.TS.GameState.talkedToday = { mira: 2 };
    headless.engine.state.talkedToday = { mira: 2 };
    send('sleep');
    assertBoth(legacy, headless);
    finish(send, legacy);
    assertBoth(legacy, headless);
    expect(headless.getState().day).toBe(2);
    expect(headless.getState().talkedToday).toEqual({});

    legacy.TS.GameState.day = 30;
    legacy.TS.GameState.slot = 3;
    headless.engine.state.day = 30;
    headless.engine.state.slot = 3;
    legacy.TS.Flow.refreshNPCs();
    headless.engine.refreshNpcs();
    send('rest');
    finish(send, legacy);
    assertBoth(legacy, headless);
    expect(headless.getState().day).toBe(31);
    expect(headless.getState().ending).toBe(legacy.TS.GameState.ending);
    legacy.dispose();
    headless.dispose();
  });

  it('C005 rival phases, counterplay, confrontation and lost skip', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    for (const state of [legacy.TS.GameState, headless.engine.state]) {
      state.flags['met_mira'] = true;
      state.affection['mira'] = 20;
    }
    for (let day = 2; day <= 9; day += 1) {
      legacy.TS.GameState.day = day;
      headless.engine.state.day = day;
      legacy.TS.RelationshipManager.dailyTick(day);
      legacy.TS.RivalManager.dailyTick(day);
      headless.engine.relationship.dailyTick(day);
      headless.engine.rival.dailyTick(day);
      assertBoth(legacy, headless);
    }
    expect(headless.engine.rival.get('mira')['phase']).toBe(
      legacy.TS.RivalManager.get('mira')['phase'],
    );
    legacy.TS.Flow.recordMeaningfulContact('mira', 'outing');
    headless.engine.recordMeaningfulContact('mira', 'outing');
    assertBoth(legacy, headless);
    legacy.TS.RivalManager.resolveConfrontation('mira', 'win');
    headless.engine.rival.resolveConfrontation('mira', 'win');
    assertBoth(legacy, headless);
    for (const state of [legacy.TS.GameState, headless.engine.state]) {
      state.flags['lost_rin'] = true;
    }
    legacy.TS.RivalManager.dailyTick(10);
    headless.engine.rival.dailyTick(10);
    assertBoth(legacy, headless);
    expect(headless.engine.rival.get('rin')['phase']).toBe('won');
    legacy.dispose();
    headless.dispose();
  });

  it('C008 affection boundaries, repeat talk and tag weights', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    const values = [0, 29, 30, 64, 65, 99, 100];
    for (const value of values) {
      legacy.TS.GameState.affection.mira = value;
      headless.engine.state.affection.mira = value;
      expect(headless.engine.affection.stage('mira')).toBe(legacy.TS.Affection.stage('mira'));
      expect(headless.engine.affection.hearts('mira')).toBe(legacy.TS.Affection.hearts('mira'));
    }
    for (const [delta, repeat] of [
      [8, false],
      [8, true],
      [-4, false],
      [1, true],
    ] as const) {
      legacy.TS.GameState.affection.mira = 50;
      headless.engine.state.affection.mira = 50;
      const legacyDelta = legacy.TS.Affection.add('mira', delta, { kind: 'talk', repeat });
      const headlessDelta = headless.engine.affection.add('mira', delta, { kind: 'talk', repeat });
      expect(headlessDelta).toBe(legacyDelta);
    }
    for (const tag of ['challenge', 'honest', 'tease', 'unknownTag']) {
      legacy.TS.GameState.affection.mira = 50;
      headless.engine.state.affection.mira = 50;
      expect(headless.engine.affection.addTag('mira', tag, 1)).toBe(
        legacy.TS.Affection.addTag('mira', tag, 1),
      );
    }
    legacy.dispose();
    headless.dispose();
  });

  it('C009 gift precedence, inventory and knowledge', () => {
    const cases: [string, string][] = [
      ['mira', 'skewers'],
      ['mira', 'get_well_card'],
      ['mira', 'taiyaki'],
      ['rin', 'premium_tea'],
      ['rin', 'flashy_pen'],
    ];
    for (const [heroine, item] of cases) {
      const legacy = createLegacyGame();
      const headless = createHeadless();
      const send = both(legacy, headless);
      legacy.TS.GameState.inventory[item] = 2;
      headless.engine.state.inventory[item] = 2;
      assertBoth(legacy, headless);
      const [legacyResult, headlessResult] = send('gift', { heroine, item }) as unknown[];
      expect(stableJson(headlessResult)).toBe(stableJson(legacyResult));
      assertBoth(legacy, headless);
      finish(send, legacy);
      assertBoth(legacy, headless);
      legacy.dispose();
      headless.dispose();
    }
  });
});

describe('R02 differential parity schedules, dialogue, events, flow', () => {
  it('C011 schedules across all days, slots and weathers', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    for (const heroine of ['mira', 'yuki', 'rin']) {
      legacy.TS.GameState.flags['met_' + heroine] = true;
      headless.engine.state.flags['met_' + heroine] = true;
      legacy.TS.GameState.affection[heroine] = 20;
      headless.engine.state.affection[heroine] = 20;
    }
    for (let day = 1; day <= 30; day += 1) {
      for (let slot = 0; slot < 4; slot += 1) {
        for (const weather of ['sunny', 'cloudy', 'rain']) {
          legacy.TS.GameState.day = day;
          legacy.TS.GameState.slot = slot;
          legacy.TS.GameState.forecast[day] = weather;
          headless.engine.state.day = day;
          headless.engine.state.slot = slot;
          headless.engine.state.forecast[day] = weather;
          legacy.TS.Flow.refreshNPCs();
          headless.engine.refreshNpcs();
          expect(stableJson(headless.snapshot().npc)).toBe(stableJson(legacy.snapshot().npc));
          for (const id of ['gen', 'lan', 'yuki', 'unknown']) {
            expect(stableJson(headless.engine.npcSchedule(id, slot, weather))).toBe(
              stableJson(legacy.TS.NPCScheduleManager.getSchedule(id, day, slot, weather)),
            );
          }
        }
      }
    }
    expect(stableJson(headless.engine.knownSchedule('mira'))).toBe(
      stableJson(legacy.TS.Flow.knownSchedule('mira')),
    );
    legacy.dispose();
    headless.dispose();
  });

  it('C012 talk selection, story override and idle line', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    const send = both(legacy, headless);
    send('placeAt', { map: 'beach', spawn: 'default' });
    for (const state of [legacy.TS.GameState, headless.engine.state]) {
      state.flags['met_mira'] = true;
      state.affection['mira'] = 10;
      state.flags['ev_mira_first_meeting'] = true;
    }
    expect(stableJson(headless.engine.specials('mira'))).toBe(stableJson(legacy.TS.Flow.specials('mira')));
    send('talk', { heroine: 'mira' });
    assertBoth(legacy, headless);
    finish(send, legacy);
    assertBoth(legacy, headless);
    legacy.TS.GameState.flags['met_mira'] = true;
    headless.engine.state.flags['met_mira'] = true;
    send('talk', { heroine: 'mira' });
    assertBoth(legacy, headless);
    finish(send, legacy);
    assertBoth(legacy, headless);
    legacy.dispose();
    headless.dispose();
  });

  it('C013 dialogue start/advance/choose/abort with effects and tokens', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    const send = both(legacy, headless);
    send('dialogue', { id: 'mira_talk_1a' });
    assertBoth(legacy, headless);
    for (let step = 0; step < 8; step++) {
      const view = legacy.getView() as AnyView;
      if (!view) break;
      assertBoth(legacy, headless);
      if (view.type === 'line') send('advance');
      else if (view.type === 'choice') send('choose', { index: 0 });
      else break;
    }
    send('abort');
    assertBoth(legacy, headless);
    expect(normalizeView(headless.getView() as AnyView)).toBeNull();
    legacy.dispose();
    headless.dispose();
  });

  it('C014 minigame handoff and tier mapping', () => {
    for (const tier of [0, 1, 2, 9, -1]) {
      const legacy = createLegacyGame();
      const headless = createHeadless();
      const send = both(legacy, headless);
      send('dialogue', { id: 'mira_challenge' });
      for (let step = 0; step < 20; step++) {
        const view = legacy.getView() as AnyView;
        if (!view) break;
        if (view.type === 'minigame') break;
        if (view.type === 'line') send('advance');
        else if (view.type === 'choice') send('choose', { index: 0 });
      }
      send('resolveMinigame', { tier });
      assertBoth(legacy, headless);
      send('resolveMinigame', { tier: 2 });
      assertBoth(legacy, headless);
      finish(send, legacy);
      assertBoth(legacy, headless);
      legacy.dispose();
      headless.dispose();
    }
  });

  it('C015/C016 event eligibility, roll, once/cooldown and priority', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    for (let day = 1; day <= 12; day += 1) {
      for (let slot = 0; slot < 4; slot += 1) {
        legacy.TS.GameState.day = day;
        legacy.TS.GameState.slot = slot;
        headless.engine.state.day = day;
        headless.engine.state.slot = slot;
        for (const trigger of ['meet', 'menu', 'enter', 'forced']) {
          expect(stableJson(headless.engine.events.available(trigger, ['mira', 'yuki', 'rin']))).toBe(
            stableJson(legacy.TS.Events.available(trigger, ['mira', 'yuki', 'rin'])),
          );
        }
      }
    }
    const event = headless.engine.catalog.eventsById['mira_first_meeting'];
    if (!event) throw new Error('fixture missing');
    expect(headless.engine.events.roll(event)).toBe(legacy.TS.Events.roll(event));
    legacy.dispose();
    headless.dispose();
  });

  it('C017 settlement: event journal, slot advance, autosave and forced stop', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    const send = both(legacy, headless);
    const event = headless.engine.catalog.eventsById['mira_first_meeting'];
    if (!event) throw new Error('fixture missing');
    send('placeAt', { map: 'beach', spawn: 'default' });
    send('event', { id: 'mira_first_meeting' });
    assertBoth(legacy, headless);
    finish(send, legacy);
    assertBoth(legacy, headless);
    expect(headless.snapshot().settlement.length).toBeGreaterThan(0);
    legacy.dispose();
    headless.dispose();
  });

  it('C018 forced teleport and beginForced target', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    const send = both(legacy, headless);
    legacy.TS.GameState.day = 10;
    legacy.TS.GameState.slot = 2;
    headless.engine.state.day = 10;
    headless.engine.state.slot = 2;
    legacy.TS.Flow.refreshNPCs();
    headless.engine.refreshNpcs();
    send('rest');
    finish(send, legacy);
    assertBoth(legacy, headless);
    const forced = legacy.TS.Flow.lastSettle.find((step) => step['type'] === 'forced');
    if (forced) {
      send('beginForced', { step: forced });
      assertBoth(legacy, headless);
      finish(send, legacy);
      assertBoth(legacy, headless);
    }
    legacy.dispose();
    headless.dispose();
  });

  it('C019 outing, activity, shop, rest and sleep', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    const send = both(legacy, headless);
    legacy.TS.GameState.money = 100;
    headless.engine.state.money = 100;
    legacy.TS.GameState.flags['met_mira'] = true;
    headless.engine.state.flags['met_mira'] = true;
    const outing = headless.engine.catalog.characters['mira']?.outings?.[0];
    if (!outing) throw new Error('fixture missing');
    send('outing', { heroine: 'mira', id: outing.id });
    assertBoth(legacy, headless);
    finish(send, legacy);
    assertBoth(legacy, headless);

    send('activity', { id: 'fishing' });
    assertBoth(legacy, headless);
    finish(send, legacy);
    assertBoth(legacy, headless);

    const [legacyBuy, headlessBuy] = send('buy', { shop: 'street_food', item: 'skewers' }) as unknown[];
    expect(stableJson(headlessBuy)).toBe(stableJson(legacyBuy));
    assertBoth(legacy, headless);
    send('rest');
    finish(send, legacy);
    assertBoth(legacy, headless);
    legacy.dispose();
    headless.dispose();
  });

  it('C020 villager chat, gift, favor and gossip', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    const send = both(legacy, headless);
    send('placeAt', { map: 'square', spawn: 'default' });
    legacy.TS.GameState.day = 1;
    legacy.TS.GameState.slot = 0;
    headless.engine.state.day = 1;
    headless.engine.state.slot = 0;
    legacy.TS.Flow.refreshNPCs();
    headless.engine.refreshNpcs();
    const legacyNpc = (legacy.TS.Data.maps['square']?.ambient ?? []).find(
      (area) => (area as { id?: string }).id === 'gen',
    ) as Record<string, unknown>;
    const newNpc = (headless.engine.catalog.maps['square']?.ambient ?? []).find((area) => area.id === 'gen');
    expect(legacyNpc).toBeTruthy();
    expect(newNpc).toBeTruthy();
    expect(stableJson(headless.engine.npcChat(newNpc ?? { id: 'gen' }))).toBe(
      stableJson(legacy.TS.Flow.npcChat(legacyNpc)),
    );
    for (const state of [legacy.TS.GameState, headless.engine.state]) {
      state.inventory['skewers'] = 2;
    }
    expect(stableJson(headless.engine.npcGift({ id: 'gen' }, 'skewers'))).toBe(
      stableJson(legacy.TS.Flow.npcGift(legacyNpc, 'skewers')),
    );
    expect(stableJson(headless.engine.npcFavor('gen'))).toBe(stableJson(legacy.TS.Flow.npcFavor('gen')));
    expect(stableJson(headless.engine.npcGossip('gen'))).toBe(stableJson(legacy.TS.Flow.npcGossip('gen')));
    legacy.dispose();
    headless.dispose();
  });
});

describe('R02 differential parity endings, locale and isolation', () => {
  it('C030 ending priority, fallback, explicit ending and epilogue tokens', () => {
    const fixtures: string[] = ['default', 'romance', 'friends', 'damaged'];
    for (const fixture of fixtures) {
      const legacy = createLegacyGame();
      const headless = createHeadless();
      applyEndingFixture(legacy, headless, fixture);
      expect(headless.engine.evaluateEnding()).toBe(legacy.TS.Endings.evaluate());
      const ending = headless.engine.getEnding(legacy.TS.Endings.evaluate() ?? '');
      if (ending) {
        expect(headless.engine.endingParagraphs(ending)).toEqual(
          legacy.TS.Endings.paragraphs(ending as unknown as Record<string, unknown>),
        );
      }
      legacy.dispose();
      headless.dispose();
    }
  });

  it('C033 locale EN/VI, fallback and tokens', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    const send = both(legacy, headless);
    send('locale', { lang: 'vi' });
    send('dialogue', { id: 'mira_talk_1a' });
    assertBoth(legacy, headless);
    const view = legacy.getView() as AnyView;
    expect(view?.text?.length).toBeGreaterThan(0);
    send('advance');
    assertBoth(legacy, headless);
    send('abort');
    expect(headless.engine.catalog.localization.get('missing.key', 'fallback')).toBe(
      legacy.TS.Strings.get('missing.key', 'fallback'),
    );
    legacy.dispose();
    headless.dispose();
  });

  it('C036 independent sessions keep state, RNG and warnings isolated', () => {
    const first = createHeadless(42);
    const second = createHeadless(42);
    const before = stableJson(second.getState());
    first.engine.runEffects(['aff mira 9', 'bogus']);
    expect(stableJson(second.getState())).toBe(before);
    expect(first.getWarnings().length).toBe(1);
    expect(second.getWarnings()).toEqual([]);
    const secondRng = second.engine.state.rng.state;
    first.engine.state.rng.next();
    expect(second.engine.state.rng.state).toBe(secondRng);
    first.dispose();
    second.dispose();
  });

  it('C037 30-day run terminates without infinite settlement', () => {
    const legacy = createLegacyGame();
    const headless = createHeadless();
    const send = both(legacy, headless);
    for (let command = 0; command < 400; command++) {
      const state = headless.engine.state;
      if (state.ending) break;
      send(state.slot >= 2 ? 'sleep' : 'rest');
      finish(send, legacy);
      const forced = legacy.TS.Flow.lastSettle.find((step) => step['type'] === 'forced');
      if (forced) {
        send('beginForced', { step: forced });
        finish(send, legacy);
        const nested = legacy.TS.Flow.lastSettle.find((step) => step['type'] === 'forced');
        if (nested) {
          send('beginForced', { step: nested });
          finish(send, legacy);
        }
      }
      assertBoth(legacy, headless);
    }
    expect(headless.engine.state.ending).toBe(legacy.TS.GameState.ending);
    expect(headless.engine.state.day).toBeLessThanOrEqual(31);
    legacy.dispose();
    headless.dispose();
  });
});

function applyEndingFixture(legacy: LegacySession, headless: HeadlessGame, fixture: string): void {
  if (fixture === 'romance') {
    for (const state of [legacy.TS.GameState, headless.engine.state]) {
      state.flags['romance_mira'] = true;
      state.affection['mira'] = 90;
    }
  } else if (fixture === 'friends') {
    for (const state of [legacy.TS.GameState, headless.engine.state]) {
      state.flags['met_mira'] = true;
      state.flags['met_yuki'] = true;
      state.flags['met_rin'] = true;
      state.affection['mira'] = 60;
      state.affection['yuki'] = 60;
      state.affection['rin'] = 60;
    }
  } else if (fixture === 'damaged') {
    for (const state of [legacy.TS.GameState, headless.engine.state]) {
      state.flags['romance_mira'] = true;
      state.affection['mira'] = 80;
      state.relationship['mira'] = {
        trust: 20,
        security: 20,
        resentment: 40,
        commitment: 'none',
        status: 'strained',
        scars: [],
        lastMeaningfulContactDay: null,
        neglectDays: 0,
        lastRepairedDay: null,
      };
    }
  }
}
