'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createMinigameSession, scriptRandom } = require('./harness.cjs');

function title(s, run) { return s.byClassIn(run.parent.el, 'mg-title')[0].textContent; }
function label(s, run) { return s.byClassIn(run.parent.el, 'cook-label')[0].textContent; }
function result(s, run) { return s.byClassIn(run.parent.el, 'cook-res')[0].textContent; }
function icon(s, run) { return s.byClassIn(run.parent.el, 'cook-icon')[0].textContent; }
function progress(s, run) { return s.byClassIn(run.parent.el, 'piano-info')[0].textContent; }
function zone(s, run) { return s.byClassIn(run.parent.el, 'cook-zone')[0].style; }
function mark(s, run) { return s.byClassIn(run.parent.el, 'cook-mark')[0].style; }

async function cooking({ intellect = 0, seed = 4, recipe = 'bento' } = {}) {
  const s = await createMinigameSession({ seed });
  s.TS.GameState.stats.intellect = intellect;
  scriptRandom(s, [0.5]);
  const run = s.start('cooking', { recipe });
  run.recipe = recipe;
  return { s, run };
}

function near(actual, expected) {
  return Math.abs(parseFloat(actual) - expected) < 1e-9;
}

/** Press each step at a given |marker - zone centre| distance (zone centre is 0.50). */
function play(s, run, distances) {
  const steps = s.gameConfig('cooking').recipes[run.recipe].steps;
  run.inst.onPress('confirm'); // start step 1
  const outcomes = [];
  for (let i = 0; i < distances.length; i++) {
    const spd = steps[i].speed || 1.2;
    run.inst.update((0.5 + distances[i]) / (spd * 0.9));
    run.inst.onPress('confirm');
    outcomes.push(result(s, run));
    if (i < distances.length - 1) s.advance(750);
  }
  s.advance(750);   // last step -> end()
  return outcomes;
}

function finish(s) { s.advance(1500); s.advance(0); }

function goodDistance(s, index) {
  const step = s.gameConfig('cooking').recipes.bento.steps[index];
  return (step.zone || 0.25) * 0.3;
}

test('C029 cooking: recipe selection, step handoff and marker state machine', async (t) => {
  const { s, run } = await cooking();
  t.after(() => s.dispose());
  assert.equal(title(s, run), 'Bento Box');
  assert.deepEqual([label(s, run), progress(s, run), icon(s, run), result(s, run)], [
    'Press Space / E / click when the marker is in the green zone. Dead centre is perfect.', '', '🍱', 'Press to start cooking.',
  ]);
  run.inst.update(2);
  assert.equal(mark(s, run).left, undefined, 'the marker does not move before the first press');
  assert.equal(s.byClassIn(run.parent.el, 'cook-stage')[0].children.length, 4);

  run.inst.onPress('confirm');
  assert.deepEqual([label(s, run), progress(s, run), icon(s, run), result(s, run)], ['Chop the vegetables', 'Step 1/4', '🔪', '']);
  assert.ok(near(zone(s, run).left, 35), 'zone centre 0.50, step-1 width 0.30');
  assert.ok(near(zone(s, run).width, 30));

  const spd = s.gameConfig('cooking').recipes.bento.steps[0].speed;
  run.inst.update(0.5 / (spd * 0.9));
  run.inst.onPress('confirm');
  assert.equal(result(s, run), 'Perfect!');
  assert.deepEqual(s.sfx, ['perfect']);
  run.inst.onPress('confirm'); // during the 750ms handoff
  assert.deepEqual(s.sfx, ['perfect'], 'a second press during the inter-step wait is ignored');
  assert.equal(progress(s, run), 'Step 1/4');
  s.advance(750);
  assert.equal(progress(s, run), 'Step 2/4');
  assert.equal(label(s, run), 'Fry the egg');
});

test('C029 cooking: recipe param falls back to the first recipe and selects others by id', async (t) => {
  const s = await createMinigameSession({ seed: 4 });
  t.after(() => s.dispose());
  const cfg = s.gameConfig('cooking');
  const fallback = s.start('cooking', { recipe: 'not_a_recipe' });
  assert.equal(title(s, fallback), cfg.recipes.bento.title);
  fallback.inst.destroy();
  const missing = s.start('cooking', {});
  assert.equal(title(s, missing), cfg.recipes.bento.title);
  missing.inst.destroy();
  for (const rid of Object.keys(cfg.recipes)) {
    const run = s.start('cooking', { recipe: rid });
    assert.equal(title(s, run), cfg.recipes[rid].title);
    run.inst.onPress('confirm');
    assert.equal(progress(s, run), `Step 1/${cfg.recipes[rid].steps.length}`);
    run.inst.destroy();
  }
});

test('C029 cooking: perfect, good and miss scoring produce the tier thresholds', async (t) => {
  const scenarios = [
    { name: 'four perfect', distances: null, tier: 2, label: 'Restaurant quality!' },
    { name: 'four good', distances: (s) => [0, 1, 2, 3].map((i) => goodDistance(s, i)), tier: 1, label: 'Pretty tasty!' },
    { name: 'two perfect two good', distances: (s) => [0, 0, goodDistance(s, 2), goodDistance(s, 3)], tier: 2, label: 'Restaurant quality!' },
    { name: 'one perfect three good', distances: (s) => [0, goodDistance(s, 1), goodDistance(s, 2), goodDistance(s, 3)], tier: 1, label: 'Pretty tasty!' },
    { name: 'two good two miss', distances: () => [0.5, 0.5, 0.09, 0.09], tier: 0, label: 'Not your finest dish.' },
  ];
  for (const scenario of scenarios) {
    await t.test(scenario.name, async () => {
      const { s, run } = await cooking();
      try {
        const distances = scenario.distances ? scenario.distances(s) : [0, 0, 0, 0];
        const outcomes = play(s, run, distances);
        assert.equal(label(s, run), scenario.label);
        assert.equal(icon(s, run), ['😖', '🙂', '😋'][scenario.tier]);
        finish(s);
        assert.deepEqual(run.tiers, [scenario.tier]);
        assert.equal(run.parent.el.children.length, 0);
        assert.equal(run.inst.rewards, undefined);
        if (scenario.name === 'four perfect') assert.deepEqual(outcomes, ['Perfect!', 'Perfect!', 'Perfect!', 'Perfect!']);
        if (scenario.name === 'four good') assert.deepEqual(outcomes, ['Good', 'Good', 'Good', 'Good']);
        if (scenario.name === 'two good two miss') assert.deepEqual(outcomes, ['Oops!', 'Oops!', 'Good', 'Good']);
      } finally { s.dispose(); }
    });
  }
});

test('C029 cooking: intellect widens the zone and upgrades good presses to perfect', async (t) => {
  // Each distance sits between the intellect-0 perfect margin and the
  // intellect-10 perfect margin, but inside both good margins.
  const distances = [0.064, 0.056, 0.052, 0.048];
  const low = await cooking({ intellect: 0 });
  try {
    const outcomes = play(low.s, low.run, distances);
    finish(low.s);
    assert.deepEqual(outcomes, ['Good', 'Good', 'Good', 'Good']);
    assert.deepEqual(low.run.tiers, [1]);
    assert.equal(low.s.TS.GameState.stats.intellect, 0);
  } finally { low.s.dispose(); }

  const high = await cooking({ intellect: 10 });
  try {
    const outcomes = play(high.s, high.run, distances);
    finish(high.s);
    assert.deepEqual(outcomes, ['Perfect!', 'Perfect!', 'Perfect!', 'Perfect!']);
    assert.deepEqual(high.run.tiers, [2]);
  } finally { high.s.dispose(); }
});

test('C029 cooking: zone width is clamped to 0.6 at high intellect', async (t) => {
  const { s, run } = await cooking({ intellect: 100 });
  t.after(() => s.dispose());
  run.inst.onPress('confirm');
  const steps = s.gameConfig('cooking').recipes.bento.steps;
  for (let i = 0; i < 3; i++) {
    run.inst.update(0.5 / ((steps[i].speed || 1.2) * 0.9));
    run.inst.onPress('confirm');
    s.advance(750);
  }
  assert.equal(progress(s, run), 'Step 4/4');
  assert.ok(near(zone(s, run).left, 20), '0.22 + 0.40 clamps to 0.60');
  assert.ok(near(zone(s, run).width, 60));
  const spd = steps[3].speed;
  run.inst.update((0.5 + 0.123) / (spd * 0.9));
  run.inst.onPress('confirm');
  assert.equal(result(s, run), 'Good', 'perfect would need 0.124 of margin without the clamp');
  assert.deepEqual(s.sfx.slice(-1), ['hit']);
});

test('C029 cooking: skip is neutral, destroy stops the step timer', async (t) => {
  const { s, run } = await cooking();
  t.after(() => s.dispose());
  s.byClassIn(run.parent.el, 'mg-skip')[0].onclick();
  s.advance(0);
  assert.deepEqual(run.tiers, [1]);
  assert.equal(run.parent.el.children.length, 0);
  s.advance(5000);
  assert.deepEqual(run.tiers, [1]);

  const cancelling = await cooking();
  t.after(() => cancelling.s.dispose());
  cancelling.run.inst.onPress('confirm');
  const spd = cancelling.s.gameConfig('cooking').recipes.bento.steps[0].speed;
  cancelling.run.inst.update(0.5 / (spd * 0.9));
  cancelling.run.inst.onPress('confirm');
  cancelling.run.inst.destroy();
  assert.equal(cancelling.run.parent.el.children.length, 0);
  cancelling.s.advance(5000);
  assert.deepEqual(cancelling.run.tiers, [], 'the pending 750ms step must not advance a destroyed game');
  assert.equal(cancelling.s.byClass('cook-res')[0].textContent, 'Perfect!');
  assert.equal(cancelling.s.byClass('piano-info')[0].textContent, 'Step 1/4');
});
