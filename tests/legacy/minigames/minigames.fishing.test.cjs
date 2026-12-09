'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createMinigameSession, scriptRandom } = require('./harness.cjs');

// Fishing: 4 casts; wait 1.1..3.2s, bite window 0.95s, then reel the marker
// into the green zone. With waitRandom 0.5 every bit lands at 2.15s.
const WAIT = 2.15;

function info(s, run) { return s.byClassIn(run.parent.el, 'piano-info')[0].textContent; }
function canvas(s, run) { return s.byClassIn(run.parent.el, 'piano-cv')[0]; }

function hook(s, run, waitR, fishR, zoneR) {
  scriptRandom(s, [waitR, fishR, zoneR]);
  run.inst.onPress('confirm');           // cast
  run.inst.update(WAIT + 0.01);          // wait -> bite
  run.inst.onPress('confirm');           // hook
}

/** Reel so that the marker sits at `marker` (0..1) when pressed. */
function reel(s, run, speed, marker, hold = true) {
  run.inst.update(marker / (speed * 0.9));
  run.inst.onPress('confirm');
  if (hold) run.inst.update(1.4);        // result hold -> next cast
}

async function fishing(seed = 5) {
  const s = await createMinigameSession({ seed });
  return { s, run: s.start('fishing', {}) };
}

test('C028 fishing: ready state, cast through the canvas and the 2.15s bite', async (t) => {
  const { s, run } = await fishing();
  t.after(() => s.dispose());
  assert.equal(s.byClassIn(run.parent.el, 'mg-title')[0].textContent, 'Fishing');
  assert.equal(info(s, run), 'Cast 1/4: press Space / E / click to cast.');
  assert.deepEqual(Array.from(run.inst.rewards), []);

  scriptRandom(s, [0.5, 0, 0.5]);
  canvas(s, run).dispatch('mousedown', {});
  assert.equal(info(s, run), 'Wait for the bobber to dip...');
  assert.deepEqual(s.sfx, ['confirm']);
  run.inst.update(2.1);
  assert.equal(info(s, run), 'Wait for the bobber to dip...', 'the bobber has not dipped yet');
  run.inst.update(0.06);
  assert.equal(info(s, run), 'A bite! Press now!');
  assert.deepEqual(s.sfx, ['confirm', 'go']);
});

test('C028 fishing: early press scares the fish and skips the cast', async (t) => {
  const { s, run } = await fishing();
  t.after(() => s.dispose());
  scriptRandom(s, [0.5, 0, 0.5]);
  run.inst.onPress('confirm');
  run.inst.onPress('confirm'); // during Wait
  assert.equal(info(s, run), 'Too early! You scared the fish.');
  assert.deepEqual(s.sfx, ['confirm', 'miss']);
  run.inst.update(0.5);
  assert.equal(info(s, run), 'Too early! You scared the fish.', 'the abandoned wait timer does not bite');
  run.inst.update(0.7);
  assert.equal(info(s, run), 'Cast 2/4: press Space / E / click to cast.');
  assert.deepEqual(Array.from(run.inst.rewards), []);
});

test('C028 fishing: a missed bite window loses the fish', async (t) => {
  const { s, run } = await fishing();
  t.after(() => s.dispose());
  scriptRandom(s, [0.5, 0, 0.5]);
  run.inst.onPress('confirm');
  run.inst.update(WAIT + 0.01);
  assert.equal(info(s, run), 'A bite! Press now!');
  run.inst.update(0.96);
  assert.equal(info(s, run), 'Too slow. It got away.');
  run.inst.update(1.2);
  assert.equal(info(s, run), 'Cast 2/4: press Space / E / click to cast.');
  assert.deepEqual(Array.from(run.inst.rewards), []);
  assert.deepEqual(s.sfx, ['confirm', 'go']);
});

test('C028 fishing: weight roll selects the fish and the reward is granted after finish', async (t) => {
  const { s, run } = await fishing();
  t.after(() => s.dispose());
  const cfg = s.gameConfig('fishing');
  const minnow = cfg.fish[0], mackerel = cfg.fish[1], carp = cfg.fish[2];

  hook(s, run, 0.5, 0, 0.5);            // roll 0 -> first entry
  reel(s, run, minnow.speed, 0.5, false);
  assert.equal(info(s, run), 'Caught a ' + s.TS.Data.itemName('fish_minnow') + '!');
  run.inst.update(1.4);

  hook(s, run, 0.5, 0.7, 0.5);          // roll 0.7 of total 9 -> mackerel
  reel(s, run, mackerel.speed, 0.5, false);
  assert.equal(info(s, run), 'Caught a ' + s.TS.Data.itemName('fish_mackerel') + '!');
  run.inst.update(1.4);

  hook(s, run, 0.5, 0.95, 0.5);         // roll 0.95 -> golden carp
  reel(s, run, carp.speed, 0.5, false);
  assert.equal(info(s, run), 'Caught a ' + s.TS.Data.itemName('fish_golden_carp') + '!');
  run.inst.update(1.4);

  assert.deepEqual(Array.from(run.inst.rewards), ['fish_minnow', 'fish_mackerel', 'fish_golden_carp']);
  assert.equal(s.TS.GameState.inventory.fish_minnow, undefined, 'rewards are granted only by MG.run at finish');

  hook(s, run, 0.5, 0, 0.5);
  reel(s, run, minnow.speed, 0.33);     // |0.33-0.5| = 0.17 > 0.15
  assert.equal(info(s, run), 'You caught 3 fish.');
  assert.deepEqual(s.sfx.slice(-1), ['miss']);

  s.advance(1400); s.advance(0);
  assert.deepEqual(run.tiers, [2], 'values 1+2+4=7 clear the great threshold 5');
  assert.deepEqual(Object.assign({}, s.TS.GameState.inventory), { fish_minnow: 1, fish_mackerel: 1, fish_golden_carp: 1 });
  assert.equal(run.parent.el.children.length, 0);
});

test('C028 fishing: score thresholds ok=2 and great=5', async (t) => {
  for (const scenario of [
    { catches: 1, tier: 0 },
    { catches: 2, tier: 1 },
  ]) {
    await t.test(`${scenario.catches} caught -> tier ${scenario.tier}`, async () => {
      const { s, run } = await fishing(8);
      try {
        for (let cast = 0; cast < 4; cast++) {
          hook(s, run, 0.5, 0, 0.5);
          if (cast < scenario.catches) reel(s, run, 1.1, 0.5);
          else reel(s, run, 1.1, 0.33);
        }
        assert.equal(info(s, run), 'You caught ' + scenario.catches + ' fish.');
        assert.equal(run.inst.rewards.length, scenario.catches);
        s.advance(1400); s.advance(0);
        assert.deepEqual(run.tiers, [scenario.tier]);
        assert.equal(s.TS.GameState.inventory.fish_minnow, scenario.catches);
      } finally { s.dispose(); }
    });
  }
});

test('C028 fishing: charm widens the green zone', async (t) => {
  async function tryCatch(charm, marker) {
    const s = await createMinigameSession({ seed: 6 });
    s.TS.GameState.stats.charm = charm;
    const run = s.start('fishing', {});
    hook(s, run, 0.5, 0, 0.5); // minnow, zone 0.30 centred at 0.50
    reel(s, run, 1.1, marker);
    const caught = run.inst.rewards.length;
    s.dispose();
    return caught;
  }
  assert.equal(await tryCatch(0, 0.7), 0, '0.20 from centre is outside the base 0.15 half-zone');
  assert.equal(await tryCatch(10, 0.7), 1, 'charm 10 adds 0.15 width, so a 0.225 half-zone reaches 0.20');
  assert.equal(await tryCatch(0, 0.62), 1, 'inside the base half-zone still catches');
});

test('C028 fishing: skip grants the neutral minnow and cleans up', async (t) => {
  const { s, run } = await fishing();
  t.after(() => s.dispose());
  s.byClassIn(run.parent.el, 'mg-skip')[0].onclick();
  s.advance(0);
  assert.deepEqual(run.tiers, [1]);
  assert.deepEqual(Object.assign({}, s.TS.GameState.inventory), { fish_minnow: 1 }, 'skip is implemented by counting one minnow');
  assert.equal(run.parent.el.children.length, 0);
  s.advance(5000);
  assert.deepEqual(run.tiers, [1]);
  assert.equal(s.TS.GameState.inventory.fish_minnow, 1);
});

test('C028 fishing: destroy cancels the finishing callback without clearing casts', async (t) => {
  const { s, run } = await fishing();
  t.after(() => s.dispose());
  for (let cast = 0; cast < 4; cast++) {
    hook(s, run, 0.5, 0, 0.5);
    reel(s, run, 1.1, cast === 0 ? 0.5 : 0.33);
  }
  run.inst.destroy();
  assert.equal(run.parent.el.children.length, 0);
  s.advance(5000);
  assert.deepEqual(run.tiers, [], 'destroyed fishing game does not deliver its pending tier');
  assert.deepEqual(Object.assign({}, s.TS.GameState.inventory), {}, 'rewards are only applied by the finish path');
});
