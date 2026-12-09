'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createLegacySession } = require('./oracle.cjs');

const plain = structuredClone;
const setup = (t, seed = 42, clock) => {
  const s = createLegacySession(undefined, seed, clock);
  t.after(() => s.dispose());
  return s;
};

const seedSamples = [
  [1, 4039202509], [42, 4039202550], [123456, 4039325964], [0, 4039202509],
  [0x7fffffff, 1891718859], [0x80000000, 1891718860], [0xffffffff, 4039202507],
  [0x100000000, 4039202509], [-1, 4039202507],
];

test('C001 current V2: seeded defaults, normalized names, start spawn and final forecast RNG state', (t) => {
  const s = setup(t);
  for (const [seed, rng] of seedSamples) {
    s.dispatch({ type: 'newGame', name: '   MathematicianAda    ', seed });
    const { state, rngState } = s.snapshot();
    assert.equal(state.version, 2);
    assert.equal(state.playerName, 'MathematicianA');
    assert.equal(state.money, 40);
    assert.deepEqual(state.stats, { charm: 0, intellect: 0, fitness: 0 });
    assert.deepEqual(state.affection, { mira: 0, yuki: 0, rin: 0 });
    assert.equal(state.relationship.mira.status, 'unmet');
    assert.equal(state.rival.mira.phase, 'dormant');
    assert.deepEqual(state.location, { map: 'home', x: 5, y: 6, dir: 'down' });
    assert.deepEqual([state.day, state.slot, state.playSlots, state.ending], [1, 0, 0, null]);
    assert.equal(rngState, rng, `seed ${seed}`);
  }
  s.dispatch({ type: 'newGame', name: '   ' });
  assert.equal(s.snapshot().state.playerName, 'Alex');
  assert.deepEqual(s.getWarnings(), []);
});

test('C002 current V2: main.newGame runs actual entry orchestration, unlike Flow.newGame', (t) => {
  const s = setup(t, 42, 1700000000123);
  s.drainEvents();
  s.dispatch({ type: 'newGame', name: 'Ada' });
  assert.deepEqual(s.snapshot().state.journal, []);
  assert.equal(s.getView(), null);
  assert.deepEqual(s.drainEvents().map(({ type }) => type), ['GameState.reset']);

  s.dispatch({ type: 'mainNewGame', name: 'Ada' });
  const { state, dialogue, rngState } = s.snapshot();
  assert.deepEqual(state.journal.map(({ key, day, slot }) => [key, day, slot]), [
    ['arrival', 1, 0], ['tip_gifts', 1, 0], ['tip_time', 1, 0],
  ]);
  assert.equal(rngState, 1084669767, 'main derives seed from clock, not the injected Flow seed');
  assert.deepEqual(dialogue.opts, { kind: 'intro', slotCost: 0, bg: 'home' });
  const signals = s.drainEvents().filter(({ type }) => /^(ui|world|audio)\./.test(type));
  assert.deepEqual(signals, [
    { type: 'ui.popAll', args: [] }, { type: 'ui.showHUD', args: [true] },
    { type: 'world.freeze', args: [false] }, { type: 'world.enter', args: ['home', 5, 6, 'down'] },
    { type: 'audio.bgm', args: ['bgm_home'] }, { type: 'world.freeze', args: [true] },
  ]);
  const lines = [];
  for (let i = 0; i < 4; i++) {
    assert.equal(s.getView().type, 'line');
    lines.push(s.getView().text);
    s.dispatch({ type: 'advance' });
  }
  assert.match(lines[0], /^The train hisses to a stop\./);
  assert.match(lines[3], /every morning, afternoon, evening and night/);
  assert.equal(s.getView(), null);
  assert.deepEqual(s.snapshot().settlement, []);
  assert.deepEqual([s.TS.GameState.day, s.TS.GameState.slot, s.TS.GameState.playSlots], [1, 0, 0]);
});

test('C003 current V2: exact days 1–31 forecast, forced sunny days and save/load continuation', (t) => {
  const s = setup(t, 42);
  s.dispatch({ type: 'newGame' });
  const first = s.snapshot().state;
  assert.equal(first.forecast[0], null);
  assert.equal(first.forecast.slice(1).map((w) => w[0]).join(''), 'csrcscscrsssrcsscccsssrscsssssr');
  assert.deepEqual([10, 20, 30].map((day) => first.forecast[day]), ['sunny', 'sunny', 'sunny']);
  const raw = s.exportSave();
  s.dispatch({ type: 'newGame', seed: 123456 });
  assert.notDeepEqual(s.snapshot().state.forecast, first.forecast);
  s.dispatch({ type: 'newGame' });
  assert.deepEqual(s.snapshot().state.forecast, first.forecast);
  const next = s.TS.GameState.rng.next();
  assert.equal(s.importSave(raw), true);
  assert.deepEqual(s.snapshot().state, first);
  assert.equal(s.TS.GameState.rng.next(), next);
});

test('C004 current V2: four slots, midnight counters and day-31 clock ending', (t) => {
  const s = setup(t);
  s.dispatch({ type: 'newGame' });
  const g = s.TS.GameState;
  g.talkedToday.mira = 2; g.giftedToday.mira = true;
  const seen = [];
  for (let i = 0; i < 4; i++) {
    seen.push([g.day, g.slotName(), g.weekday()]);
    s.dispatch({ type: 'rest' }); s.dispatch({ type: 'advance' });
    if (i < 3) assert.equal(g.giftedToday.mira, true);
  }
  assert.deepEqual(seen, ['morning', 'afternoon', 'evening', 'night'].map((slot) => [1, slot, 'mon']));
  assert.deepEqual([g.day, g.slot, g.weekday(), g.playSlots], [2, 0, 'tue', 4]);
  assert.deepEqual(plain(g.talkedToday), {});
  assert.deepEqual(plain(g.giftedToday), {});
  const auto = s.dispatch({ type: 'readSave', slot: 'auto' });
  assert.equal(JSON.parse(auto).state.day, 2);
  // Fixture: isolate midnight rollover from the normal day-30 fireworks finale.
  g.day = 30; g.slot = 3;
  s.dispatch({ type: 'rest' }); s.dispatch({ type: 'advance' });
  assert.deepEqual([g.day, g.slot, g.weekday(), g.playSlots, g.ending], [31, 0, 'wed', 5, 'ending_lonely']);
  assert.deepEqual(s.snapshot().settlement, [{ type: 'ending', id: 'ending_lonely' }]);
  assert.equal(s.dispatch({ type: 'readSave', slot: 'auto' }), auto, 'no day-31 autosave');
});

test('C005 current V2: rivalry attachment gate, talk/gift counterplay, lost skip and no V1 pull counter', (t) => {
  const s = setup(t);
  s.dispatch({ type: 'newGame' });
  const { GameState: g, RivalManager: r, Effects } = s.TS;
  g.day = 3; g.slot = 3;
  g.affection.mira = 10;
  g.affection.yuki = 9;
  Effects.run(['flag met_yuki', 'flag met_rin', 'flag lost_rin']);
  g.affection.rin = 3;
  assert.deepEqual(['mira', 'yuki', 'rin'].map((h) => r.isEligible(h)), [false, false, false]);
  Effects.run('flag met_mira');
  assert.equal(r.isEligible('mira'), true);
  g.stepSlot();
  assert.notEqual(r.get('mira').phase, 'dormant');
  assert.equal(r.get('yuki').phase, 'dormant');
  assert.equal(r.get('rin').phase, 'won');
  assert.equal(g.affection.rin, 3);
  assert.equal(g.knowledge.pull, undefined);

  Effects.run(['rival mira phase threatening', 'rival mira influence 50']);
  const threat = r.get('mira'); threat.influence = 50; threat.daysInPhase = 1;
  assert.equal(s.dispatch({ type: 'talk', heroine: 'mira' }), true);
  assert.equal(threat.influence, 42);
  s.dispatch({ type: 'abort' });
  Effects.run('give skewers');
  assert.deepEqual(s.dispatch({ type: 'gift', heroine: 'mira', item: 'skewers' }), { ok: true, level: 'love', delta: 8 });
  s.dispatch({ type: 'advance' });
  assert.equal(threat.influence, 34);
  assert.equal(threat.phase, 'courting');
  const contactKinds = g.meaningfulContact.mira.history.map((entry) => entry.kind);
  assert.deepEqual(plain(contactKinds), ['talk', 'gift']);
  Effects.run('rival mira confrontation_win');
  assert.equal(threat.phase, 'withdrawn');
  assert.equal(g.flag('near_mira'), false);
  assert.equal(g.flag('rival_mira'), false);
  assert.equal(g.flag('pullcut_mira'), 2);
});

test('C006 current V2: condition grammar, coercion, paths and permissive invalid input', (t) => {
  const s = setup(t);
  s.dispatch({ type: 'newGame' });
  const { GameState: g, Conditions: c } = s.TS;
  g.affection.mira = 30; g.affection.yuki = 14;
  g.setFlag('zero', 0); g.setFlag('string', '0');
  for (const [cond, expected] of [
    [{ all: [{ any: ['day > 1', 'aff.mira > aff.yuki'] }, { not: ['flag.missing', 'slot in morning,night'] }] }, true],
    [null, true], ['', true], [[], true], [{}, true], [false, false], [{ any: [] }, false],
    ['slot !in evening, night', true], ['slot in evening,night', false],
    ['flag.missing == false', true], ['flag.missing == 0', true], ['flag.zero == 0', true],
    ['flag.string == true', true], ['flag.string == 0', true], ['money >= 40', true], ['money == day', false],
    ['unknown', false], ['!unknown', true], ['unknown == 0', true], ['money ?? 40', false],
  ]) assert.equal(c.check(cond), expected, JSON.stringify(cond));
  assert.match(c.validate('money ?? 40'), /unknown variable/);
  assert.match(c.validate('slot in ,night'), /empty list/);
  assert.equal(c.validate('aff.mira > aff.yuki'), null);
  assert.deepEqual(s.getWarnings(), [], 'validation is separate from evaluation');
});

test('C007 current V2: core effect opcodes in order, warnings and cue requests', (t) => {
  const s = setup(t);
  s.dispatch({ type: 'newGame' });
  const { GameState: g, Effects: e } = s.TS;
  s.drainEvents();
  const ops = [
    'aff mira 4', 'tag mira challenge 2', 'flag tmp 4', 'inc tmp 3', 'unflag tmp',
    'give skewers 3', 'take skewers 2', 'stat charm 3', 'money -90', 'money 7',
    'time 2', 'journal arrival', 'know mira skewers', 'goto library default', 'ending ending_rin',
    'toast ui.restText', 'sfx probe_sfx', 'bgm bgm_home', 'fx fireworks',
  ];
  for (const op of ops) assert.equal(e.validate(op), null, op);
  e.run(ops);
  e.run(['unknown nope', 'aff mira not-a-number', 'inc after_error', 'give', 'flag bool false']);
  assert.equal(g.affection.mira, 7);
  assert.equal(Object.hasOwn(g.flags, 'tmp'), false);
  assert.deepEqual(plain(g.flags), { after_error: 1, bool: false });
  assert.deepEqual([g.countItem('skewers'), g.stats.charm, g.money], [1, 3, 7]);
  assert.equal(g.journal[0].key, 'arrival');
  assert.equal(g.knowledge.gifts.mira.skewers, 'love');
  assert.deepEqual(s.snapshot().pending, { slots: 2, goto: { map: 'library', spawn: 'default' }, ending: 'ending_rin' });
  assert.deepEqual(s.drainEvents().filter(({ type }) => /^(audio|fx)\./.test(type)), [
    { type: 'audio.sfx', args: ['probe_sfx'] }, { type: 'audio.bgm', args: ['bgm_home'] }, { type: 'fx.fireworks', args: [] },
  ]);
  assert.deepEqual(s.getWarnings().map((w) => w.split(' failed: ')[1]), [
    'unknown effect command "unknown" in "unknown nope"', 'expected a number in "aff mira not-a-number"', 'wrong argument count in "give"',
  ]);
  assert.match(e.validate('goto library missing'), /unknown spawn/);
});

test('C007 current V2: relationship, scars and repair, memories, promises, rival and rumor opcodes', (t) => {
  const s = setup(t);
  s.dispatch({ type: 'newGame' });
  const { Effects: e, GameState: g } = s.TS;
  e.run('rel mira trust 7');
  assert.equal(g.relationship.mira.trust, 57);
  e.run('relstate mira acquaintance');
  assert.equal(g.relationship.mira.status, 'acquaintance');
  e.run('scar mira broken_promise 2');
  assert.equal(g.relationship.mira.scars[0].severity, 2);
  e.run('repair mira broken_promise');
  assert.equal(g.memories.scars.mira.broken_promise.repairStepIndex, 1);
  assert.equal(g.relationship.mira.status, 'reconciling');
  e.run(['rival mira phase courting', 'rival mira intel mira_training', 'rival mira influence 30']);
  assert.deepEqual([g.rival.mira.phase, g.rival.mira.influence, g.rival.mira.intel[0]], ['courting', 30, 'mira_training']);
  e.run('memory record memory_mira_injury');
  assert.equal(g.memories.recorded[0].id, 'memory_mira_injury');
  e.run(['rumor spawn rumor_yuki_plagiarism', 'rumor learn rumor_yuki_plagiarism', 'rumor debunk rumor_yuki_plagiarism manuscript_draft']);
  assert.equal(g.rumors.active[0].debunked, true);
  assert.deepEqual(plain(g.rumors.knownByPlayer), ['rumor_yuki_plagiarism_d1', 'rumor_yuki_plagiarism']);
  g.day = 6;
  e.run(['promise promise_mira_clinic_01 offer', 'promise promise_mira_clinic_01 accept']);
  assert.equal(g.promises.byId.promise_mira_clinic_01.status, 'accepted');
  assert.deepEqual(s.getWarnings(), []);
});

test('C008 current V2: affection stage/hearts, applied changes, tag rounding and repeat talk', (t) => {
  const s = setup(t);
  s.dispatch({ type: 'newGame' });
  const { Affection: a, GameState: g } = s.TS;
  const boundaries = [[0, 1, 0], [29, 1, 1], [30, 2, 1.5], [64, 2, 3], [65, 3, 3], [99, 3, 4.5], [100, 3, 5]];
  for (const [value, stage, hearts] of boundaries) {
    g.affection.mira = value;
    assert.deepEqual([a.stage('mira'), a.hearts('mira')], [stage, hearts], `affection ${value}`);
  }
  assert.equal(a.add('mira', 2), 0);
  assert.equal(a.add('mira', -200), -100);
  assert.equal(a.add('mira', -2), 0);
  assert.equal(a.addTag('mira', 'challenge', 1), 2);
  assert.equal(a.addTag('mira', 'formal', 1), -1, 'negative half rounds to -0 then keeps its sign as a minimum change');
  assert.equal(a.addTag('mira', 'nerdy', 3), 0);
  const repeat = { kind: 'talk', repeat: true };
  assert.equal(a.add('mira', 3, repeat), 1);
  assert.equal(a.add('mira', -2, repeat), -2, 'repeat talk only halves positive change');
});

test('C009 current V2: gift levels, ID/tag precedence, inventory, limit and localized view model', (t) => {
  const s = setup(t);
  const { Flow, GameState: g, Affection, Data } = s.TS;
  for (const [item, level, delta, expr] of [
    ['skewers', 'love', 8, 'happy'], ['taiyaki', 'like', 4, 'happy'],
    ['paperback', 'neutral', 1, 'neutral'], ['get_well_card', 'dislike', -4, 'sad'],
  ]) {
    s.dispatch({ type: 'newGame' });
    g.affection.mira = 20;
    assert.deepEqual(s.dispatch({ type: 'gift', heroine: 'mira', item }), { ok: false, reason: 'none' });
    g.addItem(item, 2);
    assert.deepEqual(s.dispatch({ type: 'gift', heroine: 'mira', item }), { ok: true, level, delta });
    assert.equal(g.affection.mira, 20 + delta);
    assert.equal(g.countItem(item), 1);
    assert.equal(g.flag('gifts_mira'), 1);
    assert.equal(g.knowledge.gifts.mira[item], level);
    assert.equal(Flow.canGift('mira'), false);
    const view = s.getView();
    assert.equal(view.portrait.expr, expr);
    if (level === 'love' || level === 'dislike') assert.equal(view.text, Data.characters.mira.itemLines[item]);
    else assert.ok(Data.characters.mira.giftReactions[level].some((text) => text.replace('{nick}', 'Newbie') === view.text));
    s.dispatch({ type: 'advance' });
    assert.equal(g.slot, 0);
    assert.deepEqual(s.dispatch({ type: 'gift', heroine: 'mira', item }), { ok: false, reason: 'already' });
    assert.equal(g.countItem(item), 1);
  }
  Data.items.skewers.tags.push('pity');
  Data.items.get_well_card.tags.push('food');
  Data.items.taiyaki.tags.push('pity');
  assert.equal(Affection.giftLevel('mira', 'skewers'), 'love');
  assert.equal(Affection.giftLevel('mira', 'get_well_card'), 'dislike');
  assert.equal(Affection.giftLevel('mira', 'taiyaki'), 'dislike', 'dislike tag wins only after ID checks');
});

test('C010 current V2: money/stat limits, negative/zero inventory behavior and journal dedupe', (t) => {
  const s = setup(t);
  s.dispatch({ type: 'newGame' });
  const { GameState: g, Effects } = s.TS;
  g.addMoney(-999); assert.equal(g.money, 0);
  g.addMoney(1000000); assert.equal(g.money, 1000000);
  g.addStat('fitness', 99); assert.equal(g.stats.fitness, 10);
  g.addStat('fitness', -99); assert.equal(g.stats.fitness, 0);
  g.addStat('luck', 1);
  g.addItem('unknown', 1);
  g.addItem('skewers', 1);
  assert.equal(g.removeItem('skewers', 2), false);
  assert.equal(g.removeItem('skewers', -2), true);
  assert.equal(g.countItem('skewers'), 3, 'negative removal adds to an existing stack');
  assert.equal(g.removeItem('skewers', 0), true);
  g.addItem('skewers', -3);
  g.addItem('taiyaki', 0);
  assert.deepEqual(plain(g.inventory), {});
  Effects.run(['journal arrival', 'journal arrival', 'journal missing']);
  g.addJournal({ title: 'No key', text: 'Twice' });
  g.addJournal({ title: 'No key', text: 'Twice' });
  assert.deepEqual(plain(g.journal.map((entry) => entry.key)), ['arrival', null, null]);
  assert.deepEqual(s.getWarnings(), ['unknown stat luck', 'give: unknown item unknown']);
});

test('C030 current V2: every authored ending, overlap priority, fallback, and explicit ending', (t) => {
  const s = setup(t);
  const { GameState: g, Endings, Effects, Data } = s.TS;
  const cases = {
    ending_damaged_bond_mira: ['flag romance_mira', 'rel mira trust -20'],
    ending_mira: ['flag romance_mira', 'flag romance_rin'], // equal-priority Mira wins source order
    ending_rin: ['flag romance_rin', 'flag romance_yuki'],
    ending_yuki: ['flag romance_yuki'],
    ending_nobody: ['flag lost_mira', 'flag lost_yuki', 'flag lost_rin'],
    ending_self_inflicted_loss: ['flag lost_mira', 'rel mira resentment 40'],
    ending_empty_mira_yuki: ['flag lost_mira', 'flag lost_yuki'],
    ending_empty_yuki_rin: ['flag lost_yuki', 'flag lost_rin'],
    ending_empty_mira_rin: ['flag lost_mira', 'flag lost_rin'],
    ending_bittersweet_closure: ['relstate yuki acquaintance', 'relstate yuki closure'],
    ending_lost_mira: ['flag lost_mira'],
    ending_lost_yuki: ['flag lost_yuki'],
    ending_lost_rin: ['flag lost_rin'],
    ending_friendship: ['aff mira 30', 'aff yuki 30'],
    ending_lonely: [],
  };
  assert.deepEqual(Array.from(Data.endings, (e) => e.id).sort(), Object.keys(cases).sort());
  for (const [id, effects] of Object.entries(cases)) {
    s.dispatch({ type: 'newGame', name: 'Ada' });
    Effects.run(effects);
    assert.equal(Endings.evaluate(), id, id);
  }
  assert.equal(Endings.get('missing'), null);
  const original = Data.endings;
  Data.endings = [{ id: 'no_match', cond: false }];
  assert.equal(Endings.evaluate(), 'no_match');
  Data.endings = [];
  assert.equal(Endings.evaluate(), null);
  Data.endings = original;
  s.dispatch({ type: 'rest' });
  Effects.run(['time 3', 'ending ending_rin']);
  s.dispatch({ type: 'advance' });
  assert.equal(g.ending, 'ending_rin');
  assert.equal(g.playSlots, 0);
  assert.deepEqual(s.snapshot().settlement, [{ type: 'ending', id: 'ending_rin' }]);
  const rin = Endings.get('ending_rin');
  const originalLast = Endings.paragraphs(rin).at(-1);
  assert.match(originalLast, /You are late, Ada/);
  s.dispatch({ type: 'locale', lang: 'vi' });
  assert.equal(Endings.paragraphs(rin).at(-1), originalLast, 'the shipped VI table has no Rin epilogue override');
  s.TS.Strings.loadTable('vi', { 'ending.ending_rin.epilogue.4': 'Bạn đến muộn, {player}.' });
  const translated = Endings.paragraphs(rin).at(-1);
  assert.equal(translated, 'Bạn đến muộn, Ada.');
  assert.deepEqual(s.getWarnings(), []);
});

test('C036 current V2: separate state, VM content, RNG, storage, warning stream and listeners', (t) => {
  const a = setup(t), b = setup(t);
  for (const s of [a, b]) { s.dispatch({ type: 'newGame' }); s.drainEvents(); }
  const untouched = b.snapshot();
  let heard = 0;
  const off = b.TS.DM.events.on('view', () => { heard++; });
  t.after(off);
  a.dispatch({ type: 'activity', id: 'read_books' }); // consumes actual seeded gameplay RNG
  a.dispatch({ type: 'advance' });
  a.TS.Effects.run(['give unknown_item', 'money 5']);
  a.TS.Data.items.skewers.tags.push('only-in-a');
  a.exportSave(1);
  assert.notEqual(a.snapshot().rngState, untouched.rngState);
  assert.equal(a.snapshot().mathRngState, untouched.mathRngState, 'legacy gameplay RNG is separate from Math.random');
  assert.equal(a.getWarnings()[0], 'give: unknown item unknown_item');
  assert.equal(b.TS.Data.items.skewers.tags.includes('only-in-a'), false);
  assert.deepEqual(b.getWarnings(), []);
  assert.equal(b.dispatch({ type: 'load', slot: 1 }), false);
  assert.deepEqual(b.snapshot(), untouched);
  assert.equal(heard, 0);
  const detached = a.snapshot(); detached.state.stats.intellect = -3;
  assert.equal(a.snapshot().state.stats.intellect, 1);
  a.dispose();
  assert.throws(() => a.snapshot(), /disposed/);
  b.dispatch({ type: 'rest' });
  assert.equal(heard, 1);
  b.dispatch({ type: 'advance' });
  assert.equal(b.snapshot().state.playSlots, 1);
  assert.equal(b.drainEvents().filter((event) => event.type === 'Flow.settled').length, 1);
});
