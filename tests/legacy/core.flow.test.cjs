'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { stableHash } = require('../../tools/lib/project.js');
const { createLegacySession, loadHistoricalContent } = require('./oracle.cjs');

const plain = structuredClone;
const send = (s, type, props) => s.dispatch({ type, ...props });
const setup = (t, seed = 42, content) => {
  const s = createLegacySession(content, seed);
  t.after(() => s.dispose());
  send(s, 'newGame', { name: 'Ada' });
  return s;
};
const place = (s, map, spawn = 'default') => send(s, 'placeAt', { map, spawn });

// Drive actual published views; never emulate nodes or execute their effects in the runner.
function driveTo(s, stop, max = 100) {
  for (let i = 0; i < max; i++) {
    const view = s.getView();
    if (stop(view)) return view;
    assert.ok(view, 'dialogue ended before checkpoint');
    if (view.type === 'line') send(s, 'advance');
    else if (view.type === 'choice') send(s, 'choose', { index: view.choices.find((c) => c.enabled).index });
    else if (view.type === 'minigame') send(s, 'resolveMinigame', { tier: 0 });
    else assert.fail(`Unexpected dialogue view: ${view.type}`);
  }
  assert.fail(`Dialogue did not settle after ${max} commands`);
}
const finish = (s) => driveTo(s, (view) => view === null);

test('C011 current V2: all 30 days × four slots × three weathers, plus anchor conflicts and sightings', (t) => {
  const s = setup(t);
  const { Flow, Data, GameState: g, NPCScheduleManager: npc } = s.TS;
  assert.deepEqual(s.snapshot().npc.mira, { map: 'beach', anchor: 'track', x: 15, y: 4 });
  assert.deepEqual(plain(Flow.knownSchedule('mira')), {});
  place(s, 'beach');
  assert.deepEqual(plain(Flow.knownSchedule('mira')), { 'mon.morning': { map: 'beach', anchor: 'track', weather: 'cloudy' } });
  for (const h of Data.heroineIds) { g.setFlag('met_' + h); g.affection[h] = 20; }
  const cases = [];
  for (let day = 1; day <= 30; day++) for (let slot = 0; slot < 4; slot++) for (const weather of ['sunny', 'cloudy', 'rain']) {
    g.day = day; g.slot = slot; g.forecast[day] = weather;
    Flow.refreshNPCs();
    cases.push([day, slot, weather, Flow.loc, Object.keys(Data.npc_schedules).map((id) => npc.getSchedule(id, day, slot, weather))]);
  }
  assert.equal(stableHash(cases), '1a60026aa063c726c9b77f8bc659f7a51e06c4a5e30ab33091c2c5447d58110c');
  g.day = 6; g.slot = 0; // Saturday: rain rule is before weekend shore rule.
  g.forecast[6] = 'rain'; Flow.refreshNPCs();
  assert.deepEqual(plain(Flow.loc.mira), { map: 'beach', anchor: 'pavilion', x: 11, y: 3 });
  assert.equal(npc.getSchedule('gen', 6, 'morning', 'rain').map, 'hotel');
  g.forecast[6] = 'sunny'; Flow.refreshNPCs();
  assert.equal(Flow.loc.mira.anchor, 'shore');
  assert.equal(npc.getSchedule('gen', 6, 'morning', 'sunny').map, 'beach');
  assert.equal(npc.getSchedule('unknown', 6, 0, 'rain'), null);

  // Fixture: overlap two schedule anchors, then block the first alternate tile.
  Data.schedules.mira.rules.unshift({ when: true, place: 'beach/track' });
  Data.schedules.yuki.rules.unshift({ when: true, place: 'beach/track' });
  Data.maps.beach.solid[4][16] = true;
  Flow.refreshNPCs();
  assert.deepEqual(plain(Flow.loc.mira), { map: 'beach', anchor: 'track', x: 15, y: 4 });
  assert.deepEqual(plain(Flow.loc.yuki), { map: 'beach', anchor: 'track', x: 14, y: 4 });
  assert.deepEqual(plain(Flow.knownSchedule('yuki')['sat.morning']), { map: 'beach', anchor: 'track', weather: 'sunny' });
  Data.schedules.yuki.rules[0].place = 'beach/does_not_exist'; Flow.refreshNPCs();
  assert.equal(Flow.loc.yuki, undefined);
  assert.deepEqual(s.getWarnings(), ['schedule: bad place beach/does_not_exist for yuki']);
});

test('C012 current V2: eligible special, story override, unseen talk pool, repeat and idle', (t) => {
  const s = setup(t);
  const { Flow, Data, GameState: g, Events } = s.TS;
  place(s, 'beach');
  assert.deepEqual(plain(Flow.specials('mira')), []);
  // Fixture: a first meeting already in history and an eligible arcade encounter.
  Events.markRun(Data.eventsById.mira_first_meeting); g.setFlag('met_mira'); g.affection.mira = 10;
  assert.deepEqual(Array.from(Flow.specials('mira'), (e) => e.id), ['mira_challenge']);
  g.slot = 1; g.forecast[1] = 'rain'; Flow.refreshNPCs(); place(s, 'arcade');
  assert.ok(Flow.hasMarker('mira'));
  assert.equal(send(s, 'talk', { heroine: 'mira' }), true);
  assert.equal(s.snapshot().dialogue.opts.eventId, 'mira_e1');
  assert.equal(g.talkCount.mira, undefined, 'event overrides talk bookkeeping');
  send(s, 'abort');
  assert.equal(Flow.hasMarker('mira'), false, 'event was marked even if aborted');
  g.seen.mira_talk_1b = 1; g.seen.mira_talk_1c = 1;
  assert.equal(send(s, 'talk', { heroine: 'mira' }), true);
  assert.equal(s.snapshot().dialogue.id, 'mira_talk_1a');
  assert.deepEqual(s.snapshot().dialogue.opts, { heroine: 'mira', kind: 'talk', slotCost: 1, repeat: false });
  send(s, 'abort');
  assert.equal(send(s, 'talk', { heroine: 'mira' }), true);
  assert.equal(s.snapshot().dialogue.id, '_inline');
  assert.equal(s.snapshot().dialogue.opts.repeat, true);
  assert.ok(Data.characters.mira.idleLines[1].includes(s.getView().text));
  assert.equal(g.affection.mira, 10, 'repeat idle gives no affection');
  assert.deepEqual([g.talkCount.mira, g.talkedToday.mira], [2, 2]);
  assert.deepEqual(s.getWarnings(), []);
});

test('C013 current V2: authored rain branch, ignored locked choices, node/choice effects, abort and end', (t) => {
  const s = setup(t);
  const { GameState: g, DM } = s.TS;
  g.forecast[1] = 'rain';
  assert.equal(send(s, 'dialogue', { id: 'mira_first_meeting', opts: { slotCost: 1 } }), true);
  send(s, 'advance'); send(s, 'advance');
  assert.equal(s.snapshot().dialogue.nodeId, 'r1');
  assert.match(s.getView().text, /^Rain drums/);
  driveTo(s, (view) => view?.speaker === 'player');
  assert.equal(s.getView().text, "Sorry! I'm new. Summer transfer student. I'm Ada.");
  assert.equal(s.getView().portrait.dim, true);
  const first = driveTo(s, (view) => view?.type === 'choice');
  assert.deepEqual(first.choices.map((c) => c.index), [0, 1, 2]);
  send(s, 'choose', { index: 0 });
  assert.equal(g.affection.mira, 3);
  driveTo(s, (view) => view?.type === 'choice');
  send(s, 'choose', { index: 3 });
  assert.equal(s.snapshot().dialogue.nodeId, 'c2', 'unavailable choice without hint is hidden and cannot advance');
  send(s, 'abort');
  assert.equal(g.playSlots, 0);
  assert.equal(g.seen.mira_first_meeting, 1);
  assert.equal(g.affection.mira, 3, 'abort does not roll back already applied effects');

  assert.equal(send(s, 'dialogue', { id: 'mira_e3', opts: { slotCost: 1 } }), true);
  const locked = driveTo(s, (view) => view?.type === 'choice');
  assert.deepEqual(locked.choices.filter((c) => !c.enabled).map(({ index, hint }) => [index, hint]), [
    [3, 'Needs Charm 4'], [4, 'Needs Fitness 4'],
  ]);
  send(s, 'choose', { index: 3 });
  assert.equal(s.snapshot().dialogue.nodeId, 'c1');
  const before = g.affection.mira;
  send(s, 'choose', { index: 1 });
  assert.equal(g.affection.mira, before + 5, 'choice +3 applies before destination node +2');
  finish(s);
  assert.equal(g.flag('knows_knee'), true);
  assert.equal(DM.active, false);
  assert.equal(g.playSlots, 1);
});

test('C014 current V2: race request, loss/tie/win result nodes, late duplicate and abort', (t) => {
  const s = setup(t);
  const { GameState: g } = s.TS;
  for (const [tier, node, aff, fitness] of [[0, 'l1', 1, 0], [1, 'o1', 3, 0], [2, 'w1', 5, 1]]) {
    send(s, 'newGame');
    send(s, 'event', { id: 'mira_challenge' }); // fixture: menu selected via core entrypoint
    const request = driveTo(s, (view) => view?.type === 'minigame');
    assert.deepEqual([request.game, request.params], ['race', { speed: 1 }]);
    send(s, 'resolveMinigame', { tier });
    assert.equal(s.snapshot().dialogue.nodeId, node);
    assert.deepEqual([g.affection.mira, g.stats.fitness, g.flag('last_minigame_tier'), g.flag('best_race')], [aff, fitness, tier, tier]);
    send(s, 'resolveMinigame', { tier: 2 });
    assert.deepEqual([g.affection.mira, g.stats.fitness], [aff, fitness]);
    finish(s);
    assert.equal(g.playSlots, 1);
  }
  send(s, 'newGame');
  send(s, 'event', { id: 'mira_challenge' });
  driveTo(s, (view) => view?.type === 'minigame');
  send(s, 'abort'); send(s, 'resolveMinigame', { tier: 2 });
  assert.equal(s.getView(), null);
  assert.deepEqual([g.affection.mira, g.playSlots, g.flag('last_minigame_tier')], [0, 0, false]);
  assert.equal(g.eventLog.mira_challenge.count, 1, 'event is marked at start even on abort');
});

test('C015 current V2: trigger/presence/condition/priority, event start versus completion and cooldown', (t) => {
  const s = setup(t);
  const { Events, Data, Flow, GameState: g } = s.TS;
  const first = Data.eventsById.mira_first_meeting;
  assert.equal(Flow.autoEvent(), null);
  place(s, 'beach');
  assert.equal(Events.canRun(first, []), false);
  assert.equal(Flow.autoEvent().id, 'mira_first_meeting');
  assert.equal(send(s, 'event', { id: first.id }), true);
  assert.deepEqual(plain(Events.record(first.id)), { count: 1, lastDay: 1, lastSlot: 0 });
  assert.equal(g.flag('ev_mira_first_meeting'), true);
  assert.equal(g.journal.length, 0);
  assert.equal(Flow.autoEvent(), null);
  finish(s);
  assert.ok(g.journal.some((j) => j.key === 'mira_first_meeting' && j.title === 'Met: the track captain'));

  const challenge = Data.eventsById.mira_challenge;
  assert.equal(Events.first('menu', ['mira'], 'mira').id, challenge.id);
  assert.equal(Events.canRun(challenge, ['yuki']), false);
  Events.markRun(challenge);
  assert.equal(Events.ready(challenge), false);
  g.day++;
  assert.equal(Events.ready(challenge), true);
  assert.equal(Events.ready({ ...challenge, cooldown: 2 }), false);
  assert.equal(Events.ready(first), false);

  g.day = 14; g.slot = 2;
  g.setFlag('met_yuki'); g.affection.mira = 30; g.affection.yuki = 30;
  const forced = Array.from(Events.available('forced', []), (event) => event.id);
  assert.deepEqual(forced.slice(0, 2), ['group_festival', 'group_dilemma_mira_yuki']);
});

test('C016 current V2: deterministic event dice, strict chance threshold, reload and daily cap', (t) => {
  const s = setup(t, 123456);
  const { GameState: g, Events, Data } = s.TS;
  place(s, 'square', 'from_home');
  g.slot = 3;
  const cat = Data.eventsById.rnd_lost_cat, coins = Data.eventsById.rnd_found_coins;
  const rng = s.snapshot().rngState;
  assert.equal(Events.roll(cat), 0.2019);
  assert.equal(Events.canRun({ ...cat, chance: 0.2019 }, []), false);
  assert.equal(Events.canRun({ ...cat, chance: 0.2020 }, []), true);
  assert.equal(Events.canRun(coins, []), true);
  assert.equal(s.snapshot().rngState, rng, 'event roll does not consume gameplay RNG');
  const saved = s.exportSave(2);
  g.slot = 0;
  assert.equal(Events.roll(cat), 0.9638);
  assert.equal(s.importSave(saved), true);
  assert.equal(Events.roll(cat), 0.2019);
  assert.equal(Events.canRun(cat, []), true);
  send(s, 'event', { id: cat.id });
  assert.equal(g.flag('rnd_day'), 1);
  assert.equal(Events.canRun(coins, []), false);
  send(s, 'abort');
  g.day = 2; g.slot = 3;
  assert.equal(Events.canRun(coins, []), true, 'the cap is per day');
});

test('C017 current V2: dialogue settlement journals before teleport, slot steps, and midnight autosave', (t) => {
  const s = setup(t);
  const { Effects, GameState: g } = s.TS;
  g.day = 10; g.slot = 3;
  place(s, 'square', 'festival');
  assert.equal(send(s, 'event', { id: 'group_festival' }), true);
  Effects.run(['goto home start', 'time 1']);
  assert.equal(g.location.map, 'square');
  assert.equal(g.journal.length, 0);
  finish(s);
  const { pending, settlement, state } = s.snapshot();
  assert.deepEqual(pending, { slots: 0, goto: null, ending: null });
  assert.deepEqual(settlement.map((step) => step.type), ['teleport', 'slot', 'autosave', 'slot']);
  assert.deepEqual(settlement[0], { type: 'teleport', map: 'home', x: 5, y: 6 });
  assert.deepEqual([state.day, state.slot, state.playSlots], [11, 1, 2]);
  assert.equal(state.journal.find((j) => j.key === 'group_festival').slot, 3);
  const auto = JSON.parse(send(s, 'readSave', { slot: 'auto' }));
  assert.deepEqual([auto.state.day, auto.state.slot, auto.state.playSlots], [11, 0, 1]);
  assert.deepEqual(auto.state.location, { map: 'home', x: 5, y: 6, dir: 'down' });
  assert.equal(auto.state.journal.find((j) => j.key === 'group_festival').title, 'Summer Festival');
  assert.equal(auto.flowLocation, null);
});

test('C018 current V2: forced event interrupts pending time, remains due on load, starts at exact authored spawn', (t) => {
  const s = setup(t);
  const { Flow, Effects, GameState: g } = s.TS;
  g.day = 10; g.slot = 1;
  send(s, 'rest'); Effects.run('time 2'); send(s, 'advance');
  const steps = s.snapshot().settlement;
  assert.deepEqual(steps.map((step) => step.type), ['slot', 'forced']);
  assert.deepEqual([g.day, g.slot, g.playSlots], [10, 2, 1]);
  assert.deepEqual(steps[1].teleport, { map: 'square', spawn: 'festival' });
  assert.equal(Flow.dueForced().id, 'group_festival');
  s.exportSave(2);
  assert.equal(send(s, 'load', { slot: 2 }), true);
  assert.equal(s.getView(), null, 'Save.load clears dialogue but does not start the event');
  assert.equal(Flow.dueForced().id, 'group_festival');
  assert.equal(send(s, 'mainLoad', { slot: 2 }), true);
  assert.equal(s.snapshot().dialogue.opts.eventId, 'group_festival');
  assert.deepEqual(s.snapshot().location, { map: 'square', x: 12, y: 12, dir: 'down' });
  assert.equal(Flow.dueForced().id, 'rnd_found_coins', 'the teleport opens a different event; the festival is no longer due');
  assert.deepEqual(plain(g.eventLog.group_festival), { count: 1, lastDay: 10, lastSlot: 2 });
});

test('C019 current V2: activity, shop, outing, rest and sleep gates, costs and elapsed slots', (t) => {
  const s = setup(t);
  const { Flow, GameState: g } = s.TS;
  assert.equal(Flow.canSleep(), false);
  assert.equal(Flow.activityState('swim').reason, 'ui.reasonWeather');
  assert.equal(send(s, 'activity', { id: 'swim' }), false);
  assert.equal(g.playSlots, 0);
  assert.equal(Flow.outings('mira')[0].reason, 'ui.reasonTime');
  assert.equal(send(s, 'activity', { id: 'beach_stall_job' }), true);
  assert.equal(g.money, 60);
  assert.equal(g.slot, 0, 'money applies before time');
  finish(s);
  assert.equal(g.slot, 1);
  assert.equal(Flow.outings('mira')[0].reason, 'ui.reasonLocked');
  g.setFlag('met_mira');
  assert.equal(Flow.outings('mira')[0].enabled, true);
  assert.deepEqual(send(s, 'buy', { shop: 'street_food', item: 'skewers' }), { ok: true });
  assert.equal(g.countItem('skewers'), 1);
  assert.equal(g.money, 46);
  assert.deepEqual(send(s, 'buy', { shop: 'street_food', item: 'bookmark' }), { ok: false, reason: 'unknown' });
  send(s, 'outing', { heroine: 'mira', id: 'mira_crawl' });
  assert.equal(g.money, 34);
  assert.equal(g.outingLast.mira_crawl, 1);
  assert.equal(Flow.outings('mira')[0].reason, 'ui.reasonCooldown');
  finish(s);
  assert.equal(g.slot, 2);
  assert.equal(Flow.canSleep(), true);
  assert.equal(Flow.activityState('beach_stall_job').reason, 'ui.reasonTime');
  g.addMoney(-100);
  assert.equal(Flow.activityState('study_tea').reason, 'ui.reasonMoney');
  assert.equal(send(s, 'activity', { id: 'study_tea' }), false);
  assert.deepEqual(send(s, 'buy', { shop: 'street_food', item: 'skewers' }), { ok: false, reason: 'money' });
  send(s, 'sleep'); finish(s);
  assert.deepEqual([g.day, g.slot, g.playSlots], [2, 0, 4]);
  send(s, 'rest'); finish(s);
  assert.deepEqual([g.day, g.slot, g.playSlots], [2, 1, 5]);
  assert.equal(send(s, 'activity', { id: 'read_books' }), true);
  assert.equal(g.stats.intellect, 1);
  finish(s);
  assert.equal(g.slot, 2);
});

test('C014/C019 current V2: cooking recipe handoff and tier rewards apply once before settlement', (t) => {
  const s = setup(t);
  const { GameState: g } = s.TS;
  assert.equal(send(s, 'activity', { id: 'cook_bento' }), true);
  assert.deepEqual([s.getView().game, s.getView().params], ['cooking', { recipe: 'bento' }]);
  assert.deepEqual([g.money, g.playSlots, g.countItem('homemade_bento')], [34, 0, 0]);
  send(s, 'resolveMinigame', { tier: 2 });
  assert.match(s.getView().text, /You made two!/);
  send(s, 'resolveMinigame', { tier: 2 });
  assert.deepEqual([g.countItem('homemade_bento'), g.stats.charm, g.playSlots], [2, 1, 0]);
  finish(s);
  assert.deepEqual([g.countItem('homemade_bento'), g.day, g.slot, g.playSlots], [2, 1, 1, 1]);
});

test('C020 current V2: Gen friendship, same-slot chats, gift guard, favors, gossip, and bond rewards', (t) => {
  const s = setup(t);
  const { Data, Flow, GameState: g } = s.TS;
  const gen = Object.values(Data.maps).flatMap((map) => map.ambient).find((n) => n.id === 'gen');
  assert.equal(Flow.npcGossip('gen'), null);
  const start = Flow.npcChat(gen);
  assert.ok(start.text);
  assert.equal(Flow.friendPts('gen'), 1);
  Flow.npcChat(gen);
  assert.equal(Flow.friendPts('gen'), 1);
  g.slot++;
  assert.equal(Flow.npcChat(gen).notes.length, 1);
  assert.equal(Flow.friendLevel('gen'), 1);
  assert.match(Flow.npcGossipTake('gen'), /skewer/);
  assert.equal(g.knowledge.gifts.mira.skewers, 'love');
  assert.equal(Flow.npcGossipTake('gen'), null);
  assert.equal(g.flag('goss_gen_0'), true);
  assert.equal(Flow.npcFavor('gen').asked, false);
  assert.equal(Flow.npcFavor('gen').has, false);
  assert.match(Flow.npcFavorAsk('gen'), /Bring me one/);
  assert.equal(Flow.npcFavor('gen').asked, true);
  assert.equal(Flow.npcFavorDone('gen'), null);
  g.addItem('skewers', 2);
  assert.equal(Flow.npcCanGift('gen'), true);
  assert.equal(Flow.npcGift(gen, 'skewers').liked, true);
  assert.equal(Flow.npcCanGift('gen'), false, 'caller/UI owns the gate');
  assert.equal(g.money, 43);
  assert.equal(Flow.friendLevel('gen'), 2);
  assert.match(Flow.npcGossipTake('gen'), /hates sympathy/);
  assert.equal(g.knowledge.gifts.mira.get_well_card, 'dislike');
  assert.equal(Flow.npcFavor('gen').has, true);
  assert.match(Flow.npcFavorDone('gen').text, /lucky coin/);
  assert.equal(Flow.npcFavor('gen'), null);
  assert.equal(g.flag('favor_gen_done'), true);
  assert.deepEqual([g.countItem('skewers'), g.money, g.stats.fitness, Flow.friendPts('gen')], [0, 68, 1, 8]);
  g.slot++;
  assert.match(Flow.npcChat(gen).bond, /lucky charms/);
  assert.equal(Flow.friendLevel('gen'), 3);
  assert.deepEqual([g.countItem('sports_drink'), g.stats.charm], [1, 1]);
  assert.equal(g.flag('bond_gen'), true);
  assert.equal(Flow.npcChat(gen).bond, null);
  g.slot = 3; g.stepSlot();
  assert.equal(Flow.npcCanGift('gen'), true);
  g.addItem('paperback');
  assert.equal(Flow.npcGift(gen, 'paperback').liked, false);
  assert.equal(g.money, 68);
});

test('C033 current V2: actual EN/VI dialogue, text substitution, journal fallback and save metadata', (t) => {
  const s = setup(t);
  const { Strings, Effects, GameState: g } = s.TS;
  assert.deepEqual(plain(Strings.languages()), ['en', 'vi']);
  assert.deepEqual(JSON.parse(s.exportSave(1)).meta, {
    version: 2, savedAt: 1700000000000, name: 'Ada', day: 1, slot: 0, place: 'Your Room', hearts: [0, 0, 0],
  });
  const texts = [];
  for (const lang of ['en', 'vi']) {
    send(s, 'locale', { lang });
    send(s, 'dialogue', { id: 'mira_first_meeting' });
    const player = driveTo(s, (view) => view?.speaker === 'player');
    const choices = driveTo(s, (view) => view?.type === 'choice');
    texts.push([player.text, choices.choices[0].text]);
    send(s, 'abort');
  }
  assert.deepEqual(texts, [
    ["Sorry! I'm new. Summer transfer student. I'm Ada.", 'Professional sightseer.'],
    ['Xin lỗi nhé! Tớ mới chuyển tới. Học sinh chuyển trường mùa hè. Tớ là Ada.', 'Du khách chuyên nghiệp.'],
  ]);
  assert.equal(JSON.parse(s.exportSave(2)).meta.place, 'Phòng Của Bạn');
  Effects.run('journal arrival');
  assert.equal(g.journal[0].title, 'Arrival', 'missing VI journal key falls back to authored English');
  assert.equal(Strings.get('missing.key', 'fallback'), 'fallback');
  assert.equal(Strings.get('missing.key'), '[missing.key]');
  assert.equal(s.importSave(send(s, 'readSave', { slot: 1 })), true);
  assert.equal(Strings.lang, 'vi', 'loading metadata does not switch current locale');
});

function longRoute(s, expectedEnding) {
  const { GameState: g } = s.TS;
  const forced = [], days = [], outcomes = [];
  for (let turn = 0; turn < 150 && !g.ending; turn++) {
    const { day, slot } = g;
    let started;
    if (slot === 0 && day % 2 === 1) {
      place(s, 'library'); started = send(s, 'activity', { id: 'read_books' });
    } else if (slot === 0) {
      place(s, 'beach'); started = send(s, 'activity', { id: 'beach_stall_job' });
    } else {
      place(s, 'home', 'start'); started = send(s, slot >= 2 && day !== 10 && day !== 30 ? 'sleep' : 'rest');
    }
    assert.equal(started, true, `action unavailable at ${day}:${slot}`);
    finish(s);
    assert.ok(g.day > day || g.slot > slot || g.ending, `no progress at ${day}:${slot}`);
    for (let nested = 0; ; nested++) {
      const step = s.TS.Flow.lastSettle.find(({ type }) => type === 'forced');
      if (!step) break;
      assert.ok(nested < 10, `too many chained events at ${g.day}:${g.slot}`);
      forced.push([g.day, g.slot, step.event.id]);
      assert.equal(send(s, 'beginForced', { step }), true);
      finish(s);
    }
    if (g.day !== days.at(-1)) days.push(g.day);
    outcomes.push([g.day, g.slot, g.money, g.rng.s >>> 0, g.ending]);
  }
  assert.deepEqual(days, Array.from({ length: 30 }, (_, i) => i + 1));
  assert.equal(g.playSlots, 118);
  assert.equal(g.ending, expectedEnding);
  assert.equal(g.stats.intellect, 10);
  const authored = forced.filter(([, , id]) => id.startsWith('group_'));
  assert.deepEqual(authored, [[10, 2, 'group_festival'], [20, 1, 'group_beach'], [30, 2, 'group_fireworks']]);
  for (const [, , id] of authored) assert.equal(g.eventLog[id].count, 1);
  assert.ok(g.journal.some(({ key }) => key === 'group_fireworks'));
  assert.equal(s.getView(), null);
  assert.deepEqual(s.getWarnings(), []);
  return { outcomes, forced, state: s.snapshot().state, events: s.drainEvents() };
}

test('C037 current V2: bounded headless 30-day route with activities, rest, sleep and forced events', (t) => {
  assert.deepEqual(longRoute(setup(t), 'ending_lonely'), longRoute(setup(t), 'ending_lonely'));
});

const HISTORICAL = 'Three Seasons_ One Summer.html.pre_overhaul_bak';
let historical;
async function historicalOrSkip(t) {
  try { return await (historical ??= loadHistoricalContent()); }
  catch (error) {
    if (error.code !== 'ENOENT' || !error.path?.endsWith(HISTORICAL)) throw error;
    t.skip(`Historical V1 artifact unavailable: ${HISTORICAL}`);
    return null;
  }
}

test('C001–C004 historical V1: original record count, startup, forecast, midnight and original save writer', async (t) => {
  const content = await historicalOrSkip(t);
  if (!content) return;
  const s = setup(t, 42, content);
  assert.equal(s.revision.recordCount, 48);
  assert.equal(s.revision.htmlSha256, 'a5e89196edf3e80129981b5439f716ee477126c39453c05647adcc463a602392');
  const first = s.snapshot().state;
  assert.deepEqual(first.affection, { mira: 70, yuki: 70, rin: 70 });
  assert.deepEqual(first.location, { map: 'home', x: 5, y: 6, dir: 'down' });
  assert.deepEqual([first.version, first.day, first.slot, first.money, first.rngState], [1, 1, 0, 40, 4039202550]);
  assert.equal(first.forecast.slice(1).map((weather) => weather[0]).join(''), 'csrcscscrsssrcsscccsssrscsssssr');
  assert.deepEqual(first.journal, []);
  const saved = s.exportSave(3);
  assert.deepEqual(JSON.parse(saved).meta.hearts, [3.5, 3.5, 3.5]);
  assert.equal(JSON.parse(saved).meta.version, 1);
  assert.equal(JSON.parse(saved).flowLocation, null);
  send(s, 'mainNewGame', { name: 'Fresh Player' });
  assert.deepEqual(s.snapshot().state.journal.map(({ key }) => key), ['arrival', 'tip_gifts', 'tip_time']);
  assert.equal(s.snapshot().dialogue.opts.kind, 'intro');
  finish(s);
  for (let i = 0; i < 4; i++) { send(s, 'rest'); finish(s); }
  assert.deepEqual([s.TS.GameState.day, s.TS.GameState.slot], [2, 0]);
  assert.equal(JSON.parse(send(s, 'readSave', { slot: 'auto' })).state.knowledge.pull.mira, 2);
  assert.equal(s.importSave(saved), true);
  assert.deepEqual(s.snapshot().state, first);
  assert.deepEqual(s.getWarnings(), []);
});

test('C005 historical V1: browser-global pull math at 3/6, -3 decay from day four, contact and lost skip', async (t) => {
  const content = await historicalOrSkip(t);
  if (!content) return;
  const s = setup(t, 42, content);
  const { GameState: g, Effects } = s.TS;
  // Arrange the exact threshold crossings at the end of day two.
  g.day = 2; g.slot = 3; g.knowledge.pull = { mira: 1, yuki: 3, rin: 4 };
  assert.deepEqual(plain(g.stepSlot()), { newDay: true, over: false });
  assert.deepEqual(plain(g.knowledge.pull), { mira: 3, yuki: 5, rin: 6 });
  assert.equal(g.flag('near_mira'), true);
  assert.equal(g.flag('rival_mira'), false);
  assert.equal(g.flag('rival_yuki'), false);
  assert.equal(g.flag('rival_rin'), true);
  assert.equal(g.affection.rin, 70, 'rival flag alone does not decay on day three');
  assert.equal(send(s, 'talk', { heroine: 'mira' }), true);
  send(s, 'abort');
  Effects.run(['give skewers 1', 'flag pullcut_yuki 1']);
  assert.equal(send(s, 'gift', { heroine: 'mira', item: 'skewers' }).ok, true);
  finish(s);
  g.slot = 3; g.stepSlot();
  assert.deepEqual(plain(g.knowledge.pull), { mira: 0, yuki: 3, rin: 8 });
  assert.equal(g.flag('pullcut_yuki'), 0);
  assert.equal(g.affection.rin, 67);
  assert.equal(g.flag('near_mira'), true, 'near flag is not cleared when pull falls');
  g.affection.rin = 2;
  g.setFlag('lost_yuki');
  g.slot = 3; g.stepSlot();
  assert.deepEqual(plain(g.knowledge.pull), { mira: 3, yuki: 3, rin: 11 });
  assert.equal(g.affection.rin, 0, 'decay clamps at zero');
  assert.equal(g.affection.yuki, 70, 'lost heroine is skipped');
});

test('C037 historical V1: same bounded route reaches day-30 fireworks after V1 rival/loss events', async (t) => {
  const content = await historicalOrSkip(t);
  if (!content) return;
  const first = longRoute(setup(t, 42, content), 'ending_nobody');
  const second = longRoute(setup(t, 42, content), 'ending_nobody');
  assert.deepEqual(first, second);
  assert.deepEqual(first.state.affection, { mira: 0, yuki: 0, rin: 0 });
  assert.deepEqual(first.forced.filter(([, , id]) => id.startsWith('ntr_')), [
    [4, 2, 'ntr_mira'], [5, 2, 'ntr_yuki'], [6, 2, 'ntr_rin'],
  ]);
});
