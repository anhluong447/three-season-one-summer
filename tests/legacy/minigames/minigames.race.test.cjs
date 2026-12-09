'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createMinigameSession, scriptRandom } = require('./harness.cjs');

// Race: 3 rounds, miraBase 0.3, spread 0.08, go delay 900..2400ms, no fitness.
// Math.random is fixed at 0.5, so the GO light always fires at 1650ms and
// Mira always runs 0.300s. Reaction times below are exact milliseconds.
const GO_DELAY = 1650;
const MIRA = '0.300';

async function session(seed = 42) {
  const s = await createMinigameSession({ seed });
  scriptRandom(s, [0.5]);
  return s;
}

function begin(s, run) { run.inst.onPress('confirm'); }
function atGo(s, run, ms) { s.advance(GO_DELAY); s.advance(ms); run.inst.onPress('confirm'); }
function nextRound(s) { s.advance(1100); }
function finishRace(s) { s.advance(1100); s.advance(1300); s.advance(0); }
function rows(s) { return s.byClass('race-row').map((el) => el.textContent); }
function stageText(s) { return s.byClass('race-big')[0].textContent; }

test('C025 race: intro waits for a press, GO boundary and round cadence', async (t) => {
  const s = await session();
  t.after(() => s.dispose());
  const run = s.start('race', { speed: 1 });
  assert.equal(stageText(s), 'Ready?');
  assert.equal(s.byClass('race-small')[0].textContent, 'Press Space / E / click the moment the light turns green. Too early costs time. Three rounds against Mira.');
  assert.equal(s.pending(), 0, 'no timer runs before the player starts');

  begin(s, run);
  assert.equal(s.byClass('race-small')[0].textContent, 'Round 1/3');
  assert.equal(stageText(s), 'Wait for it...');
  s.advance(GO_DELAY - 1);
  assert.equal(stageText(s), 'Wait for it...', 'the light must not turn green early');
  s.advance(1);
  assert.equal(stageText(s), 'GO!');
  assert.deepEqual(s.sfx, ['go']);

  s.advance(259);
  run.inst.onPress('confirm');
  assert.deepEqual(rows(s), ['Round 1: you 0.259s — Mira ' + MIRA + 's — you win!']);
  assert.deepEqual(s.sfx, ['go', 'perfect']);
  assert.equal(stageText(s), 'you win!');
  assert.equal(s.pending(), 1, 'the between-round timer holds the next round');
  nextRound(s);
  assert.equal(s.byClass('race-small')[0].textContent, 'Round 2/3');
});

test('C025 race: reaction margin decides the tier at the exact thresholds', async (t) => {
  const cases = [
    // [reaction ms, expected tier, expected last-row text, win?]
    [0, 2, 'Round 3: you 0.120s — Mira 0.300s — you win!', true],
    [259, 2, 'Round 3: you 0.259s — Mira 0.300s — you win!', true],
    [261, 1, 'Round 3: you 0.261s — Mira 0.300s — you win!', true],
    [419, 1, 'Round 3: you 0.419s — Mira 0.300s — Mira wins!', false],
    [421, 0, 'Round 3: you 0.421s — Mira 0.300s — Mira wins!', false],
    [1600, 0, 'Round 3: you 1.600s — Mira 0.300s — Mira wins!', false],
  ];
  for (const [ms, tier, row, win] of cases) {
    await t.test(`reaction ${ms}ms -> tier ${tier}`, async () => {
      const s = await session();
      try {
        const run = s.start('race', { speed: 1 });
        begin(s, run);
        atGo(s, run, ms); nextRound(s);
        atGo(s, run, ms); nextRound(s);
        atGo(s, run, ms); nextRound(s);
        finishRace(s);
        assert.equal(rows(s)[2], row);
        assert.deepEqual(run.tiers, [tier]);
        assert.equal(s.byClass('race-big')[0].textContent, ['Mira is way faster!', 'Close race!', 'You beat Mira!'][tier]);
        const lastFace = s.faces[s.faces.length - 1];
        assert.deepEqual(lastFace, { who: 'mira', expr: win ? 'sad' : 'happy' });
      } finally {
        s.dispose();
      }
    });
  }
});

test('C025 race: a tie is not a win but still lands in the ok tier', async (t) => {
  const s = await session();
  t.after(() => s.dispose());
  const run = s.start('race', { speed: 1 });
  begin(s, run);
  for (let i = 0; i < 3; i++) { atGo(s, run, 300); if (i < 2) nextRound(s); }
  nextRound(s); finishRace(s);
  assert.deepEqual(rows(s), [
    'Round 1: you 0.300s — Mira 0.300s — Mira wins!',
    'Round 2: you 0.300s — Mira 0.300s — Mira wins!',
    'Round 3: you 0.300s — Mira 0.300s — Mira wins!',
  ]);
  assert.deepEqual(run.tiers, [1], 'a zero margin is >= -0.12 and < 0.04');
  assert.equal(s.byClass('race-big')[0].textContent, 'Close race!');
});

test('C025 race: false start charges 0.850s and is logged, not silently retried', async (t) => {
  const s = await session();
  t.after(() => s.dispose());
  const run = s.start('race', { speed: 1 });
  begin(s, run);
  run.inst.onPress('confirm'); // pressed during Wait for it...
  assert.deepEqual(rows(s), ['Round 1: you 0.850s — Mira 0.300s — false start!']);
  assert.deepEqual(s.sfx, ['miss']);
  assert.equal(stageText(s), 'Mira wins!');
  nextRound(s);
  atGo(s, run, 0); nextRound(s);
  atGo(s, run, 4000); nextRound(s); finishRace(s);
  assert.deepEqual(run.tiers, [0], 'average of -0.55, +0.18, clamped 1.60 is negative');
  assert.equal(rows(s)[1], 'Round 2: you 0.120s — Mira 0.300s — you win!');
});

test('C025 race: the 1600ms no-press timeout reacts and loses the round', async (t) => {
  const s = await session();
  t.after(() => s.dispose());
  const run = s.start('race', { speed: 1 });
  begin(s, run);
  for (let i = 0; i < 3; i++) {
    s.advance(GO_DELAY);
    s.advance(1600);
    assert.equal(rows(s)[i], `Round ${i + 1}: you 1.600s — Mira ${MIRA}s — Mira wins!`);
    if (i < 2) nextRound(s);
  }
  nextRound(s); finishRace(s);
  assert.deepEqual(run.tiers, [0]);
});

test('C025 race: opponent spread and speed param control Mira deterministically', async (t) => {
  await t.test('speed 1.25 divides Mira base time', async () => {
    const s = await session();
    try {
      const run = s.start('race', { speed: 1.25 });
      begin(s, run);
      atGo(s, run, 100);
      assert.equal(rows(s)[0], 'Round 1: you 0.120s — Mira 0.240s — you win!');
    } finally { s.dispose(); }
  });
  await t.test('high speed clamps Mira at 0.150s when the roll is 0', async () => {
    const s = await session();
    try {
      scriptRandom(s, [0.5, 0]);
      const run = s.start('race', { speed: 2 });
      begin(s, run);
      atGo(s, run, 0);
      assert.equal(rows(s)[0], 'Round 1: you 0.120s — Mira 0.150s — you win!');
    } finally { s.dispose(); }
  });
  await t.test('roll 1 widens Mira to 0.380s', async () => {
    const s = await session();
    try {
      scriptRandom(s, [0.5, 1]);
      const run = s.start('race', { speed: 1 });
      begin(s, run);
      atGo(s, run, 259);
      assert.equal(rows(s)[0], 'Round 1: you 0.259s — Mira 0.380s — you win!');
    } finally { s.dispose(); }
  });
});

test('C025 race: fitness bonus moves a tie into a great tier', async (t) => {
  const s = await session();
  t.after(() => s.dispose());
  s.TS.GameState.stats.fitness = 5;
  const run = s.start('race', { speed: 1 });
  begin(s, run);
  for (let i = 0; i < 3; i++) { atGo(s, run, 300); if (i < 2) nextRound(s); }
  nextRound(s); finishRace(s);
  assert.equal(rows(s)[0], 'Round 1: you 0.210s — Mira 0.300s — you win!', '5 fitness removes 0.09s');
  assert.deepEqual(run.tiers, [2], 'a 0.09s margin clears the 0.04 great threshold');

  const capped = await session();
  t.after(() => capped.dispose());
  capped.TS.GameState.stats.fitness = 10;
  const replay = capped.start('race', { speed: 1 });
  begin(capped, replay);
  atGo(capped, replay, 0);
  assert.equal(rows(capped)[0], 'Round 1: you 0.120s — Mira 0.300s — you win!', 'reaction never drops below 0.120s');
});

test('C025 race: skip is neutral, cancels the round timer and destroys the panel', async (t) => {
  const s = await session();
  t.after(() => s.dispose());
  const run = s.start('race', { speed: 1 });
  begin(s, run);
  const skip = s.byClassIn(run.parent.el, 'mg-skip')[0];
  assert.equal(skip.textContent, 'Skip (neutral result)');
  skip.onclick();
  s.advance(0);
  assert.deepEqual(run.tiers, [1]);
  assert.equal(run.parent.el.children.length, 0, 'destroy removes the minigame element');
  s.advance(5000);
  assert.deepEqual(run.tiers, [1], 'the abandoned GO timer must not deliver a second tier');
  assert.equal(s.pending(), 0);
  assert.equal(run.inst.rewards, undefined);
  assert.equal(run.parent.mg, run.inst);
});

test('C025 race: stage click and confirm input are equivalent; other actions are ignored', async () => {
  const s = await session();
  const run = s.start('race', { speed: 1 });
  const stage = s.byClassIn(run.parent.el, 'race-stage')[0];
  stage.onclick(); // start round 1
  assert.equal(s.byClass('race-small')[0].textContent, 'Round 1/3');
  run.inst.onPress('left');
  assert.equal(s.byClass('race-big')[0].textContent, 'Wait for it...', 'non-confirm actions do not react');
  s.advance(GO_DELAY);
  assert.equal(s.byClass('race-big')[0].textContent, 'GO!');
  stage.onclick(); // react immediately
  assert.equal(rows(s)[0], 'Round 1: you 0.120s — Mira 0.300s — you win!');
  s.dispose();
});
