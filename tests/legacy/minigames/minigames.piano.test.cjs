'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createMinigameSession } = require('./harness.cjs');

const LANES = ['left', 'down', 'up', 'right'];
const LANE_X = [45, 135, 225, 315];

function info(s, run) { return s.byClassIn(run.parent.el, 'piano-info')[0].textContent; }
function title(s, run) { return s.byClassIn(run.parent.el, 'mg-title')[0].textContent; }

/** Advance the rhythm clock from `from` to the absolute beat, exactly. */
function beatTo(song, beat) { return beat * 60 / song.bpm; }

function driveTo(s, run, song, beat, from) {
  run.inst.update(beatTo(song, beat) - from);
  return beatTo(song, beat);
}

function notesOf(song) { return song.notes.slice().sort((a, b) => a[0] - b[0]); }

function playFirst(s, run, song, count) {
  const lead = song.lead || 4;
  let t = -2.2;
  const notes = notesOf(song).slice(0, count);
  for (const [beat, lane] of notes) {
    t = driveTo(s, run, song, beat + lead, t);
    run.inst.onPress(LANES[lane]);
  }
  return t;
}

function endSong(s, run, song, t) {
  const last = notesOf(song)[notesOf(song).length - 1];
  run.inst.update(beatTo(song, last[0] + (song.lead || 4) + 3) - t);
}

function finishPiano(s) { s.advance(1500); s.advance(0); }

test('C027 piano: song param selects the record, default and unknown fall back to the first song', async (t) => {
  const s = await createMinigameSession({ seed: 2 });
  t.after(() => s.dispose());
  const cfg = s.gameConfig('piano');
  const first = s.start('piano', {});
  assert.equal(title(s, first), cfg.songs.lullaby.title);
  assert.equal(s.byClassIn(first.parent.el, 'piano-info')[0].textContent, 'Hit the notes as they reach the line. Lanes: ← ↓ ↑ → (or A S W D, d-pad, or click).');
  first.inst.destroy();

  const etude = s.start('piano', { song: 'etude' });
  assert.equal(title(s, etude), cfg.songs.etude.title);
  etude.inst.destroy();

  const unknown = s.start('piano', { song: 'no_such_song' });
  assert.equal(title(s, unknown), cfg.songs.lullaby.title);
  unknown.inst.destroy();
  assert.deepEqual(s.getWarnings(), []);
});

test('C027 piano: notes carry the lead-in, presses before the start are ignored', async (t) => {
  const s = await createMinigameSession({ seed: 2 });
  t.after(() => s.dispose());
  const song = s.gameConfig('piano').songs.lullaby;
  const run = s.start('piano', { song: 'lullaby' });
  const first = notesOf(song)[0];
  const lead = song.lead || 4;
  assert.equal(first[0] + lead, 4, 'the first lullaby note is beat 4 after the lead');

  run.inst.update(2.2); // t = 0, before the lead is over
  run.inst.onPress(LANES[first[1]]);
  assert.deepEqual(s.sfx, [], 'no note is in the window at beat 0');

  run.inst.update(beatTo(song, first[0] + lead));
  run.inst.onPress(LANES[first[1]]);
  assert.deepEqual(s.sfx, ['perfect']);
});

test('C027 piano: hitting every note scores 100% and the great tier', async (t) => {
  const s = await createMinigameSession({ seed: 2 });
  t.after(() => s.dispose());
  const song = s.gameConfig('piano').songs.lullaby;
  const run = s.start('piano', { song: 'lullaby' });
  const t0 = playFirst(s, run, song, notesOf(song).length);
  assert.equal(s.sfx.length, 30);
  assert.ok(s.sfx.every((k) => k === 'perfect'));
  endSong(s, run, song, t0);
  assert.equal(info(s, run), 'Accuracy 100%  ·  Best combo 30');
  finishPiano(s);
  assert.deepEqual(run.tiers, [2]);
  assert.deepEqual(s.faces[s.faces.length - 1], { who: 'rin', expr: 'happy' });
});

test('C027 piano: accuracy tier thresholds at 50% hits and below', async (t) => {
  await t.test('15 of 30 notes -> ok tier', async () => {
    const s = await createMinigameSession({ seed: 2 });
    try {
      const song = s.gameConfig('piano').songs.lullaby;
      const run = s.start('piano', { song: 'lullaby' });
      const t0 = playFirst(s, run, song, 15);
      endSong(s, run, song, t0);
      assert.equal(info(s, run), 'Accuracy 50%  ·  Best combo 15');
      finishPiano(s);
      assert.deepEqual(run.tiers, [1]);
      assert.deepEqual(s.faces[s.faces.length - 1], { who: 'rin', expr: 'happy' });
    } finally { s.dispose(); }
  });
  await t.test('14 of 30 notes -> lose tier', async () => {
    const s = await createMinigameSession({ seed: 2 });
    try {
      const song = s.gameConfig('piano').songs.lullaby;
      const run = s.start('piano', { song: 'lullaby' });
      const t0 = playFirst(s, run, song, 14);
      endSong(s, run, song, t0);
      assert.equal(info(s, run), 'Accuracy 47%  ·  Best combo 14');
      finishPiano(s);
      assert.deepEqual(run.tiers, [0]);
      assert.deepEqual(s.faces[s.faces.length - 1], { who: 'rin', expr: 'sad' });
    } finally { s.dispose(); }
  });
});

test('C027 piano: hit window and perfect window are measured in beats', async (t) => {
  const offsets = [
    [0, 'perfect'],
    [0.119, 'perfect'],
    [0.121, 'hit'],
    [0.3199, 'hit'],
  ];
  for (const [offset, expected] of offsets) {
    await t.test(`offset ${offset} beats -> ${expected}`, async () => {
      const s = await createMinigameSession({ seed: 2 });
      try {
        const song = s.gameConfig('piano').songs.lullaby;
        const run = s.start('piano', { song: 'lullaby' });
        const [beat, lane] = notesOf(song)[0];
        run.inst.update(beatTo(song, beat + (song.lead || 4) + offset) + 2.2);
        run.inst.onPress(LANES[lane]);
        assert.deepEqual(s.sfx, [expected]);
      } finally { s.dispose(); }
    });
  }
  await t.test('offset 0.3201 beats -> no hit', async () => {
    const s = await createMinigameSession({ seed: 2 });
    try {
      const song = s.gameConfig('piano').songs.lullaby;
      const run = s.start('piano', { song: 'lullaby' });
      const [beat, lane] = notesOf(song)[0];
      run.inst.update(beatTo(song, beat + (song.lead || 4) + 0.3201) + 2.2);
      run.inst.onPress(LANES[lane]);
      assert.deepEqual(s.sfx, []);
    } finally { s.dispose(); }
  });
});

test('C027 piano: wrong-lane presses and missed notes reset the combo', async (t) => {
  const s = await createMinigameSession({ seed: 2 });
  t.after(() => s.dispose());
  const song = s.gameConfig('piano').songs.lullaby;
  const run = s.start('piano', { song: 'lullaby' });
  const notes = notesOf(song);
  const lead = song.lead || 4;
  let time = -2.2;
  // Hit note 1, then press a lane with no note, then hit note 2.
  time = driveTo(s, run, song, notes[0][0] + lead, time);
  run.inst.onPress(LANES[notes[0][1]]);
  run.inst.onPress(LANES[(notes[0][1] + 2) % 4]);
  time = driveTo(s, run, song, notes[1][0] + lead, time);
  run.inst.onPress(LANES[notes[1][1]]);
  endSong(s, run, song, time);
  assert.equal(info(s, run), 'Accuracy 7%  ·  Best combo 1');
  finishPiano(s);
  assert.deepEqual(run.tiers, [0]);

  const missed = await createMinigameSession({ seed: 2 });
  t.after(() => missed.dispose());
  const run2 = missed.start('piano', { song: 'lullaby' });
  let t2 = -2.2;
  // Skip the first note entirely; its window expiry clears the combo.
  t2 = driveTo(missed, run2, song, notes[1][0] + lead, t2);
  run2.inst.onPress(LANES[notes[1][1]]);
  endSong(missed, run2, song, t2);
  assert.equal(info(missed, run2), 'Accuracy 3%  ·  Best combo 1');
  finishPiano(missed);
  assert.deepEqual(run2.tiers, [0]);
});

test('C027 piano: canvas clicks map to lanes, destroy cancels the finish callback', async (t) => {
  const s = await createMinigameSession({ seed: 2 });
  t.after(() => s.dispose());
  const song = s.gameConfig('piano').songs.lullaby;
  const run = s.start('piano', { song: 'lullaby' });
  const [beat, lane] = notesOf(song)[0];
  const canvas = s.byClassIn(run.parent.el, 'piano-cv')[0];
  run.inst.update(beatTo(song, beat + (song.lead || 4)) + 2.2);
  canvas.dispatch('mousedown', { clientX: LANE_X[lane] });
  assert.deepEqual(s.sfx, ['perfect']);

  const cancelling = s.start('piano', { song: 'lullaby' });
  const t0 = playFirst(s, cancelling, song, 3);
  cancelling.inst.destroy();
  assert.equal(cancelling.parent.el.children.length, 0);
  endSong(s, cancelling, song, t0);
  finishPiano(s);
  assert.deepEqual(cancelling.tiers, [], 'a destroyed piano game never delivers a tier');
});

test('C027 piano: skip is neutral and destroys the panel', async (t) => {
  const s = await createMinigameSession({ seed: 2 });
  t.after(() => s.dispose());
  const run = s.start('piano', { song: 'lullaby' });
  s.byClassIn(run.parent.el, 'mg-skip')[0].onclick();
  s.advance(0);
  assert.deepEqual(run.tiers, [1]);
  assert.equal(run.parent.el.children.length, 0);
  s.advance(5000);
  assert.deepEqual(run.tiers, [1]);
});
