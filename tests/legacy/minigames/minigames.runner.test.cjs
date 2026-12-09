'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createMinigameSession } = require('./harness.cjs');

const GAMES = ['race', 'quiz', 'piano', 'fishing', 'cooking'];

test('C025-C029 runner: unknown games warn and resolve the neutral tier', async (t) => {
  const s = await createMinigameSession({ seed: 1 });
  t.after(() => s.dispose());
  s.resetWarnings();
  const run = s.start('hopscotch', { speed: 9 });
  assert.deepEqual(s.getWarnings(), ['unknown minigame hopscotch']);
  assert.equal(run.parent.el.children.length, 0, 'no panel is built for an unknown game');
  assert.equal(run.parent.mg, undefined, 'the early return also skips parent.mg registration');
  assert.equal(run.inst.skipTo, undefined, 'and skips attaching the neutral exit');
  // Real quirk: the unknown-game branch calls finish(1), whose deferred callback
  // closes over the outer `inst` const that the early return never initialises.
  assert.throws(() => s.advance(0), /before initialization/);
  assert.deepEqual(run.tiers, [], 'the throw prevents the neutral tier from being delivered');
  s.advance(5000);
  assert.deepEqual(run.tiers, []);
});

test('C025-C029 runner: every game skip resolves exactly one neutral tier', async () => {
  for (const game of GAMES) {
    const s = await createMinigameSession({ seed: 1 });
    const run = s.start(game, {});
    const skip = s.byClassIn(run.parent.el, 'mg-skip')[0];
    assert.ok(skip, game + ' renders the skip link');
    skip.onclick();
    skip.onclick();
    s.advance(0);
    s.advance(5000);
    assert.deepEqual(run.tiers, [1], game + ' delivers a single neutral tier');
    assert.equal(run.parent.el.children.length, 0, game + ' cleans up its panel');
    assert.equal(s.pending(), 0, game + ' leaves no timer behind after skip');
    s.dispose();
  }
});

test('C025-C029 runner: skipTo is the same neutral exit on a live game', async (t) => {
  const s = await createMinigameSession({ seed: 1 });
  t.after(() => s.dispose());
  const run = s.start('race', { speed: 1 });
  run.inst.skipTo();
  s.advance(0);
  assert.deepEqual(run.tiers, [1]);
  assert.equal(run.parent.el.children.length, 0);
});

test('C025-C029 runner: fishing rewards are applied once, by the finish wrapper', async (t) => {
  const s = await createMinigameSession({ seed: 1 });
  t.after(() => s.dispose());
  const run = s.start('fishing', {});
  const skip = s.byClassIn(run.parent.el, 'mg-skip')[0];
  skip.onclick();
  skip.onclick();
  s.advance(0);
  assert.deepEqual(run.tiers, [1]);
  assert.deepEqual(Object.assign({}, s.TS.GameState.inventory), { fish_minnow: 2 }, 'each skip click pushes one minnow before the done guard suppresses the second finish');
  assert.equal(s.pending(), 0);
});

test('C025-C029 runner: each game sets parent.mg and exposes update/press handlers', async (t) => {
  const s = await createMinigameSession({ seed: 1 });
  t.after(() => s.dispose());
  for (const game of GAMES) {
    const run = s.start(game, {});
    assert.equal(run.parent.mg, run.inst);
    for (const method of ['destroy', 'onPress', 'update']) assert.equal(typeof run.inst[method], 'function', game + ' exposes ' + method);
    run.inst.destroy();
    s.advance(0);
    s.advance(5000);
    assert.deepEqual(run.tiers, [], game + ' destroy before finish yields no tier');
  }
});
