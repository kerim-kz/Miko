import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreQuestion, scoreTest, maxPoints, questionMax } from '../../js/scoring.js';

const single = { type: 'single', q: 'x', options: ['a', 'b', 'c', 'd'], answer: 2 };
const multi = { type: 'multi', q: 'x', options: ['a', 'b', 'c', 'd', 'e', 'f'], answer: [0, 3] };
const order = { type: 'order', q: 'x', items: ['a', 'b', 'c', 'd'], answer: [2, 0, 3, 1] };
const match = { type: 'match', q: 'x', left: ['a', 'b', 'c'], right: ['1', '2', '3'], answer: [1, 2, 0] };

test('single: 1 ұпай', () => {
  assert.deepEqual(scoreQuestion(single, 2), { points: 1, max: 1, correct: true });
  assert.deepEqual(scoreQuestion(single, 1), { points: 0, max: 1, correct: false });
  assert.deepEqual(scoreQuestion(single, undefined), { points: 0, max: 1, correct: false });
});

test('multi: толық дұрыс 2, бір қате 1, әйтпесе 0', () => {
  assert.equal(scoreQuestion(multi, [3, 0]).points, 2);
  assert.equal(scoreQuestion(multi, [0]).points, 1);          // біреуі жетіспейді
  assert.equal(scoreQuestion(multi, [0, 3, 4]).points, 1);    // біреуі артық
  assert.equal(scoreQuestion(multi, [0, 4]).points, 0);       // екі қате
  assert.equal(scoreQuestion(multi, []).points, 0);
  assert.equal(scoreQuestion(multi, undefined).points, 0);
  assert.equal(scoreQuestion(multi, [0, 3]).correct, true);
  assert.equal(scoreQuestion(multi, [0]).max, 2);
});

test('order: тек толық дұрыс реті 1 ұпай', () => {
  assert.equal(scoreQuestion(order, [2, 0, 3, 1]).points, 1);
  assert.equal(scoreQuestion(order, [0, 2, 3, 1]).points, 0);
  assert.equal(scoreQuestion(order, undefined).points, 0);
});

test('match: бәрі дұрыс 2, бір қате 1', () => {
  assert.equal(scoreQuestion(match, [1, 2, 0]).points, 2);
  assert.equal(scoreQuestion(match, [1, 2, null]).points, 1);
  assert.equal(scoreQuestion(match, [1, 0, 2]).points, 0);
  assert.equal(scoreQuestion(match, undefined).points, 0);
});

test('scoreTest қосындысы', () => {
  const qs = [single, multi, order, match];
  assert.equal(maxPoints(qs), 6);
  const r = scoreTest(qs, [2, [0], undefined, [1, 2, 0]]);
  assert.equal(r.score, 1 + 1 + 0 + 2);
  assert.equal(r.max, 6);
  assert.equal(r.details.length, 4);
});

test('эссе: автоматты 0 ұпай, максимум 10, мұғалім бағалауын күтеді', async () => {
  const { needsGrading } = await import('../../js/scoring.js');
  const e = { type: 'essay', max: 10, q: 'Эссе', criteria: [] };
  assert.deepEqual(scoreQuestion(e, 'мәтін'), { points: 0, max: 10, correct: false, manual: true });
  assert.equal(questionMax(e), 10);
  assert.equal(needsGrading([e]), true);
  assert.equal(needsGrading([{ type: 'single', options: [], answer: 0 }]), false);
});
