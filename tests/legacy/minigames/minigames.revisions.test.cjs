'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const P = require('../../../tools/lib/project.js');
const {
  createMinigameSession, scriptRandom, quizOptions, moduleSource,
  GAME_RECORDS, V1_ARTIFACT, V2_ARTIFACT,
} = require('./harness.cjs');

const normalize = (text) => text.replace(/\r\n/g, '\n');

async function publishedBlocks() {
  const { parseLegacy } = await import('../../../tools/migration/extract-legacy.mjs');
  const v2 = parseLegacy(fs.readFileSync(V2_ARTIFACT), V2_ARTIFACT);
  const v1 = parseLegacy(fs.readFileSync(V1_ARTIFACT), V1_ARTIFACT);
  return { v2, v1 };
}

test('C025-C029 provenance: the tested module is the published MiniGames block in both artifacts', async () => {
  const { v2, v1 } = await publishedBlocks();
  const disk = fs.readFileSync(path.join(P.ROOT, 'js/game/MiniGames.js'), 'utf8');
  const v2Block = normalize(v2.scripts.find((s) => s.path === 'js/game/MiniGames.js').code);
  const v1Block = normalize(v1.scripts.find((s) => s.path === 'js/game/MiniGames.js').code);
  assert.equal(disk, v2Block, 'js/game/MiniGames.js is the script block embedded in index.html at b449855');
  assert.equal(await moduleSource('historicalV1'), v1Block);
  assert.equal(v1Block.trimEnd(), v2Block.trimEnd(), 'the pre-overhaul artifact ships the same MiniGames module, modulo the trailing blank line');
  assert.equal(P.sha256File(V2_ARTIFACT), '131f95d0cf6833a14ba7011053d18dd4a6eaffefcf03f5c55e4d4223e730f1a1');
  assert.equal(P.sha256File(V1_ARTIFACT), 'a5e89196edf3e80129981b5439f716ee477126c39453c05647adcc463a602392');
});

test('C025-C029 provenance: the five minigame records are identical in V1, V2 and the checkout', async () => {
  const { v2, v1 } = await publishedBlocks();
  const checkout = P.readContentFiles();
  for (const record of GAME_RECORDS) {
    assert.ok(v2.data[record], 'V2 artifact has ' + record);
    assert.ok(v1.data[record], 'V1 artifact has ' + record);
    assert.equal(P.stableHash(v1.data[record]), P.stableHash(v2.data[record]), record + ' matches across revisions');
    assert.equal(P.stableHash(checkout[record]), P.stableHash(v2.data[record]), record + ' matches the checkout');
  }
});

/** A revision-independent scenario suite whose outcomes depend only on the shipped module and data. */
async function scenarios(revision) {
  const out = {};

  {
    const s = await createMinigameSession({ revision, seed: 1 });
    scriptRandom(s, [0.5]);
    const run = s.start('race', { speed: 1 });
    run.inst.onPress('confirm');
    for (let i = 0; i < 3; i++) {
      s.advance(1650);
      s.advance(259);
      run.inst.onPress('confirm');
      if (i < 2) s.advance(1100);
    }
    s.advance(1100); s.advance(1300); s.advance(0);
    out.race = { tiers: run.tiers, rows: s.byClass('race-row').map((e) => e.textContent), sfx: s.sfx };
    s.dispose();
  }

  {
    const s = await createMinigameSession({ revision, seed: 7 });
    const cfg = s.gameConfig('quiz');
    const run = s.start('quiz', { rounds: 2 });
    for (let i = 0; i < 2; i++) {
      const text = s.byClassIn(run.parent.el, 'quiz-q')[0].textContent;
      const src = cfg.questions.find((q) => q.q === text);
      const options = quizOptions(s, run);
      const index = options.findIndex((o) => o.text === src.a[src.correct]);
      options[index].el.onclick();
      s.advance(1000);
    }
    const score = s.byClassIn(run.parent.el, 'quiz-prog')[0].textContent;
    s.advance(1500); s.advance(0);
    out.quiz = { tiers: run.tiers, score };
    s.dispose();
  }

  {
    const s = await createMinigameSession({ revision, seed: 3 });
    const song = s.gameConfig('piano').songs.lullaby;
    const run = s.start('piano', { song: 'lullaby' });
    const lanes = ['left', 'down', 'up', 'right'];
    let t = -2.2;
    for (const [beat, lane] of song.notes) {
      const target = (beat + (song.lead || 4)) * 60 / song.bpm;
      run.inst.update(target - t);
      t = target;
      run.inst.onPress(lanes[lane]);
    }
    const last = song.notes.reduce((a, n) => Math.max(a, n[0]), 0);
    run.inst.update((last + (song.lead || 4) + 3) * 60 / song.bpm - t);
    const info = s.byClassIn(run.parent.el, 'piano-info')[0].textContent;
    s.advance(1500); s.advance(0);
    out.piano = { tiers: run.tiers, info, sfx: s.sfx.length };
    s.dispose();
  }

  {
    const s = await createMinigameSession({ revision, seed: 5 });
    const fish = s.gameConfig('fishing').fish;
    const run = s.start('fishing', {});
    const casts = [
      { fishR: 0, speed: fish[0].speed, marker: 0.5 },
      { fishR: 0.7, speed: fish[1].speed, marker: 0.5 },
      { fishR: 0.95, speed: fish[2].speed, marker: 0.5 },
      { fishR: 0, speed: fish[0].speed, marker: 0.33 },
    ];
    for (const cast of casts) {
      scriptRandom(s, [0.5, cast.fishR, 0.5]);
      run.inst.onPress('confirm');
      run.inst.update(2.16);
      run.inst.onPress('confirm');
      run.inst.update(cast.marker / (cast.speed * 0.9));
      run.inst.onPress('confirm');
      run.inst.update(1.4);
    }
    s.advance(1400); s.advance(0);
    out.fishing = { tiers: run.tiers, rewards: Array.from(run.inst.rewards), inventory: Object.assign({}, s.TS.GameState.inventory) };
    s.dispose();
  }

  {
    const s = await createMinigameSession({ revision, seed: 4 });
    scriptRandom(s, [0.5]);
    const run = s.start('cooking', { recipe: 'bento' });
    const steps = s.gameConfig('cooking').recipes.bento.steps;
    run.inst.onPress('confirm');
    for (let i = 0; i < steps.length; i++) {
      run.inst.update(0.5 / ((steps[i].speed || 1.2) * 0.9));
      run.inst.onPress('confirm');
      if (i < steps.length - 1) s.advance(750);
    }
    s.advance(750);
    const label = s.byClass('cook-label')[0].textContent;
    s.advance(1500); s.advance(0);
    out.cooking = { tiers: run.tiers, label };
    s.dispose();
  }

  return out;
}

test('C025-C029 differential: V1 and V2 produce the same minigame outcomes', async () => {
  const v2 = await scenarios('currentV2');
  const v1 = await scenarios('historicalV1');
  assert.deepEqual(v2.race.tiers, [2]);
  assert.deepEqual(v2.quiz, { tiers: [2], score: 'Score: 2/2' });
  assert.deepEqual(v2.piano, { tiers: [2], info: 'Accuracy 100%  ·  Best combo 30', sfx: 30 });
  assert.deepEqual(v2.fishing, { tiers: [2], rewards: ['fish_minnow', 'fish_mackerel', 'fish_golden_carp'], inventory: { fish_minnow: 1, fish_mackerel: 1, fish_golden_carp: 1 } });
  assert.deepEqual(v2.cooking, { tiers: [2], label: 'Restaurant quality!' });
  assert.deepEqual(v1, v2, 'identical module and records must reproduce the V2 outcomes on the V1 stack');
});
