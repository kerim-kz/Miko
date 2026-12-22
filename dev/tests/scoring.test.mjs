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

test('single + points: олимпиадаға дайындықтағы 2 және 3 балдық сұрақтар', () => {
  const w3 = { ...single, points: 3 };
  assert.deepEqual(scoreQuestion(w3, 2), { points: 3, max: 3, correct: true });
  assert.deepEqual(scoreQuestion(w3, 0), { points: 0, max: 3, correct: false });
  assert.equal(maxPoints([single, { ...single, points: 2 }, w3]), 6);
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

test('әдіс кестесі: мұғалім бағалайды, жауап мәтінге және құрылымға айналады', async () => {
  const { needsGrading } = await import('../../js/scoring.js');
  const { answerText, tableRecord, emptyTable } = await import('../../js/runner.js');
  const t = { type: 'table', max: 10, q: 'SWOT', method: 'SWOT', columns: ['Күшті', 'Әлсіз'], rows: 2, rowLabels: null, pre: ['Тақырып'], post: [], reflect: 'Қорытынды?', criteria: [] };
  assert.deepEqual(scoreQuestion(t, null), { points: 0, max: 10, correct: false, manual: true });
  assert.equal(needsGrading([t]), true);
  const a = emptyTable(t);
  assert.deepEqual(a, { pre: [''], cells: [['', ''], ['', '']], post: [], reflect: '' });
  assert.match(answerText(t, a), /жауап берілмеген/);
  a.cells[1][0] = ' бірлік '; a.reflect = 'Дерек жеткілікті';
  const txt = answerText(t, a);
  assert.match(txt, /2\) Күшті: бірлік; Әлсіз: —/);
  assert.match(txt, /Қорытынды: Дерек жеткілікті/);
  const rec = tableRecord(t, a);
  assert.deepEqual(rec.rows[1], { label: '2', cells: ['бірлік', ''] });
  assert.equal(rec.reflect.text, 'Дерек жеткілікті');
  // Firestore ішкі массивті сақтамайды: жолдар объект болуы керек
  assert.ok(rec.rows.every((r) => !Array.isArray(r)));
  const labeled = { ...t, columns: ['Өлшем', 'Хан', 'Би'], rowLabels: ['Билігі', 'Міндеті'], rows: 0 };
  assert.deepEqual(emptyTable(labeled).cells, [['', ''], ['', '']]);
  assert.equal(tableRecord(labeled, emptyTable(labeled)).rows[0].label, 'Билігі');
});
