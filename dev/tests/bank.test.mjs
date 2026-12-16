import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_SETS, UBT_SETS, CRITICAL_SETS, SCHOOL_SETS, getSet } from '../../js/data/index.js';
import { maxPoints } from '../../js/scoring.js';

const isPerm = (a, n) => Array.isArray(a) && a.length === n && new Set(a).size === n && a.every((v) => Number.isInteger(v) && v >= 0 && v < n);

test('әр сұрақтың құрылымы дұрыс', () => {
  for (const set of ALL_SETS) {
    assert.ok(set.questions.length > 0, set.id);
    for (const [i, q] of set.questions.entries()) {
      const where = `${set.id} #${i + 1}`;
      assert.ok(q.q && q.q.length > 5, where + ' мәтін');
      assert.ok(q.explain && q.explain.length > 5, where + ' түсіндірме');
      if (q.type === 'single') {
        assert.equal(q.options.length, 4, where);
        assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4, where);
      } else if (q.type === 'multi') {
        assert.equal(q.options.length, 6, where);
        assert.ok(q.answer.length >= 1 && q.answer.length <= 3, where);
        assert.equal(new Set(q.answer).size, q.answer.length, where);
        assert.ok(q.answer.every((v) => v >= 0 && v < 6), where);
      } else if (q.type === 'order') {
        assert.ok(isPerm(q.answer, q.items.length), where);
        assert.notDeepEqual(q.answer, q.items.map((_, k) => k), where + ' бастапқы рет жауаппен бірдей болмауы керек');
      } else if (q.type === 'match') {
        assert.equal(q.left.length, q.right.length, where);
        assert.ok(isPerm(q.answer, q.left.length), where);
      } else assert.fail(where + ' белгісіз түр ' + q.type);
      assert.equal(new Set(q.options || []).size, (q.options || []).length, where + ' қайталанған нұсқа');
    }
  }
});

test('ҰБТ Қазақстан тарихы: 2 нұсқа × 20 тапсырма, 20 ұпай', () => {
  const kz = UBT_SETS.filter((s) => s.subject === 'kz');
  assert.equal(kz.length, 2);
  for (const s of kz) {
    assert.equal(s.questions.length, 20);
    assert.equal(maxPoints(s.questions), 20);
    assert.equal(s.questions.filter((q) => q.source).length, 5);
  }
});

test('ҰБТ Дүниежүзі тарихы: 25 + 5 контекст + 10 көп жауапты = 50 ұпай', () => {
  const w = UBT_SETS.filter((s) => s.subject === 'world');
  assert.equal(w.length, 1);
  const qs = w[0].questions;
  assert.equal(qs.length, 40);
  assert.equal(qs.filter((q) => q.type === 'single' && !q.source).length, 25);
  assert.equal(qs.filter((q) => q.source).length, 5);
  assert.equal(qs.filter((q) => q.type === 'multi').length, 10);
  assert.equal(maxPoints(qs), 50);
});

test('сыни ойлау: 2 жиынтық × 10', () => {
  assert.equal(CRITICAL_SETS.length, 2);
  for (const s of CRITICAL_SETS) assert.equal(s.questions.length, 10);
});

test('БЖБ/ТЖБ: ҚТ 5–11, ДТ 6–11, әрқайсысы 10 сұрақ', () => {
  const key = (s) => `${s.subject}-${s.grade}`;
  const keys = new Set(SCHOOL_SETS.map(key));
  for (let g = 5; g <= 11; g++) assert.ok(keys.has('kz-' + g), 'kz-' + g);
  for (let g = 6; g <= 11; g++) assert.ok(keys.has('world-' + g), 'world-' + g);
  for (const s of SCHOOL_SETS) {
    assert.equal(s.questions.length, 10, s.id);
    assert.ok(['bjb', 'tjb'].includes(s.kind));
    assert.ok(s.term >= 1 && s.term <= 4);
  }
});

test('id бірегей және getSet табады', () => {
  const ids = ALL_SETS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(getSet(ids[0]).id, ids[0]);
  assert.equal(getSet('жоқ'), undefined);
});
