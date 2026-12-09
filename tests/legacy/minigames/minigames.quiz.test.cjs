'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createMinigameSession, quizOptions } = require('./harness.cjs');

// Quiz: the module picks a shuffled pool and shuffles each answer set.
// Tests read the rendered question/options, look the correct answer up in the
// real data record, and drive the real click/keyboard handlers.
function question(s, run) { return s.byClassIn(run.parent.el, 'quiz-q')[0].textContent; }
function progress(s, run) { return s.byClassIn(run.parent.el, 'quiz-prog')[0].textContent; }
function timerFill(s, run) { return s.byClassIn(run.parent.el, 'quiz-timer')[0].children[0].style.width; }

function record(s, run) {
  const text = question(s, run);
  const cfg = s.gameConfig('quiz');
  const src = cfg.questions.find((q) => q.q === text);
  assert.ok(src, 'rendered question must exist in data/minigames/quiz.json');
  return src;
}

function choose(s, run, how) {
  const src = record(s, run);
  const options = quizOptions(s, run);
  const correctText = src.a[src.correct];
  const correctIndex = options.findIndex((o) => o.text === correctText);
  assert.ok(correctIndex >= 0, 'the correct answer must be rendered');
  const wrongIndex = options.findIndex((o) => o.text !== correctText);
  if (how === 'correct') options[correctIndex].el.onclick();
  else if (how === 'wrong') options[wrongIndex].el.onclick();
  else if (how === 'keyboard') {
    for (let i = 0; i < correctIndex; i++) run.inst.onPress('down');
    run.inst.onPress('confirm');
  } else if (how === 'numkey') run.inst.numKey(correctIndex);
  else throw new Error('unknown answer mode ' + how);
  return { src, correctIndex, wrongIndex, options };
}

function answer(s, run, how) {
  const info = choose(s, run, how);
  s.advance(1000);
  return info;
}

test('C026 quiz: first question renders the data set as a shuffled option permutation', async (t) => {
  const s = await createMinigameSession({ seed: 7 });
  t.after(() => s.dispose());
  const run = s.start('quiz', { rounds: 4 });
  const src = record(s, run);
  const options = quizOptions(s, run);
  assert.equal(options.length, 4);
  assert.deepEqual(options.map((o) => o.num), ['1', '2', '3', '4']);
  assert.deepEqual(Array.from(options, (o) => o.text).sort(), Array.from(src.a).sort(), 'options are exactly the record answers');
  assert.equal(progress(s, run), 'Question 1/4  ·  Correct: 0');
  assert.equal(s.byClassIn(run.parent.el, 'quiz-q')[0].textContent, src.q);
  assert.equal(s.byClassIn(run.parent.el, 'mg-title')[0].textContent, 'Book Quiz');
  assert.equal(timerFill(s, run), undefined, 'the timer bar fills only when update runs');
});

test('C026 quiz: click path marks right/wrong, locks the question and scores', async (t) => {
  const s = await createMinigameSession({ seed: 7 });
  t.after(() => s.dispose());
  const run = s.start('quiz', { rounds: 2 });
  const first = choose(s, run, 'correct');
  assert.deepEqual(s.sfx, ['perfect']);
  assert.ok(first.options[first.correctIndex].el.classList.contains('right'));
  assert.ok(!first.options[first.correctIndex].el.classList.contains('sel'));
  assert.deepEqual(s.faces[s.faces.length - 1], { who: 'yuki', expr: 'happy' });

  // A second click while the 1000ms reveal timer runs must be ignored.
  const other = first.options[first.wrongIndex].el;
  other.onclick();
  run.inst.onPress('confirm');
  run.inst.numKey(first.correctIndex);
  assert.equal(s.sfx.length, 1, 'locked inputs emit no second judgement');
  assert.ok(!other.classList.contains('wrong'), 'the ignored click is not marked');
  assert.ok(first.options[first.correctIndex].el.classList.contains('right'));
  s.advance(1000);
  assert.equal(progress(s, run), 'Question 2/2  ·  Correct: 1', 'only the first answer counted');

  const second = choose(s, run, 'wrong');
  assert.ok(second.options.some((o) => o.el.classList.contains('wrong')), 'the chosen wrong option is marked');
  assert.ok(second.options.some((o) => o.el.classList.contains('right')), 'the correct option is revealed');
  assert.deepEqual(s.faces[s.faces.length - 1], { who: 'yuki', expr: 'sad' });
  s.advance(1000); s.advance(1500); s.advance(0);
  assert.deepEqual(run.tiers, [2], 'one mistake in two questions is still the great tier');
});

test('C026 quiz: correct/total mapping produces the documented tiers', async (t) => {
  const scenarios = [
    { modes: ['correct', 'correct', 'correct', 'correct'], tier: 2, score: 'Score: 4/4' },
    { modes: ['correct', 'correct', 'correct', 'wrong'], tier: 2, score: 'Score: 3/4' },
    { modes: ['correct', 'correct', 'wrong', 'wrong'], tier: 1, score: 'Score: 2/4' },
    { modes: ['correct', 'wrong', 'wrong', 'wrong'], tier: 0, score: 'Score: 1/4' },
    { modes: ['wrong', 'wrong', 'wrong', 'wrong'], tier: 0, score: 'Score: 0/4' },
  ];
  for (const scenario of scenarios) {
    await t.test(scenario.score, async () => {
      const s = await createMinigameSession({ seed: 11 });
      try {
        const run = s.start('quiz', { rounds: 4 });
        for (const mode of scenario.modes) answer(s, run, mode);
        assert.equal(progress(s, run), scenario.score);
        assert.equal(question(s, run), ['Hmm... perhaps you should read more.', 'Not bad at all.', 'Impressive. You have actually read these.'][scenario.tier]);
        s.advance(1500); s.advance(0);
        assert.deepEqual(run.tiers, [scenario.tier]);
        assert.equal(run.inst.rewards, undefined);
      } finally { s.dispose(); }
    });
  }
});

test('C026 quiz: rounds cap, distinct questions and the 14s per-question timer', async (t) => {
  const s = await createMinigameSession({ seed: 5 });
  t.after(() => s.dispose());
  const cfg = s.gameConfig('quiz');
  const run = s.start('quiz', { rounds: 99 });
  assert.equal(progress(s, run), 'Question 1/' + cfg.questions.length + '  ·  Correct: 0', 'rounds clamp to the question count');

  run.inst.update(7);
  assert.equal(timerFill(s, run), '50%');
  run.inst.update(7.05);
  assert.equal(timerFill(s, run), '0%');
  assert.deepEqual(s.sfx, ['miss'], 'running out of time is a wrong answer, not a lock');
  assert.equal(progress(s, run), 'Question 1/' + cfg.questions.length + '  ·  Correct: 0');
  run.inst.update(5);
  assert.equal(timerFill(s, run), '0%', 'update is inert while the reveal timer runs');

  s.advance(1000);
  assert.equal(progress(s, run), 'Question 2/' + cfg.questions.length + '  ·  Correct: 0');
  run.inst.update(1);
  assert.equal(timerFill(s, run), (13 / 14 * 100) + '%', 'the next question gets a fresh clock');
});

test('C026 quiz: keyboard navigation, confirm and number keys select the real answers', async (t) => {
  await t.test('arrow navigation then confirm', async () => {
    const s = await createMinigameSession({ seed: 3 });
    try {
      const run = s.start('quiz', { rounds: 1 });
      const src = record(s, run);
      const options = quizOptions(s, run);
      const correctIndex = options.findIndex((o) => o.text === src.a[src.correct]);
      assert.ok(options[0].el.classList.contains('sel'), 'first option starts selected');
      for (let i = 0; i < correctIndex; i++) run.inst.onPress('down');
      assert.ok(options[correctIndex].el.classList.contains('sel'));
      run.inst.onPress('confirm');
      s.advance(1000);
      assert.equal(progress(s, run), 'Score: 1/1');
      s.advance(1500); s.advance(0);
      assert.deepEqual(run.tiers, [2]);
    } finally { s.dispose(); }
  });
  await t.test('number key chooses by rendered index', async () => {
    const s = await createMinigameSession({ seed: 4 });
    try {
      const run = s.start('quiz', { rounds: 1 });
      const src = record(s, run);
      const correctIndex = quizOptions(s, run).findIndex((o) => o.text === src.a[src.correct]);
      run.inst.numKey(9);
      assert.equal(progress(s, run), 'Question 1/1  ·  Correct: 0', 'out-of-range number keys do nothing');
      run.inst.numKey(correctIndex);
      assert.deepEqual(s.sfx, ['perfect']);
      s.advance(1000);
      assert.equal(progress(s, run), 'Score: 1/1');
      s.advance(1500); s.advance(0);
      assert.deepEqual(run.tiers, [2]);
    } finally { s.dispose(); }
  });
});

test('C026 quiz: skip is neutral and destroy cancels the reveal timer', async (t) => {
  const s = await createMinigameSession({ seed: 9 });
  t.after(() => s.dispose());
  const run = s.start('quiz', { rounds: 3 });
  s.byClassIn(run.parent.el, 'mg-skip')[0].onclick();
  s.advance(0);
  assert.deepEqual(run.tiers, [1]);
  assert.equal(run.parent.el.children.length, 0);
  s.advance(5000);
  assert.deepEqual(run.tiers, [1], 'destroyed quiz delivers once');

  const s2 = await createMinigameSession({ seed: 9 });
  t.after(() => s2.dispose());
  const second = s2.start('quiz', { rounds: 3 });
  answer(s2, second, 'correct');
  second.inst.destroy();
  assert.equal(second.parent.el.children.length, 0);
  s2.advance(5000);
  assert.deepEqual(second.tiers, [], 'cancelling during the reveal must not start question 2');
});
