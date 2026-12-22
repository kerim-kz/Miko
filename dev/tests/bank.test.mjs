import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_SETS, UBT_SETS, CRITICAL_SETS, SCHOOL_SETS, OLYMPIAD_SETS, OLYMPIAD_PENDING, CHRONO_SETS, METHOD_SETS, UBT_BANK_SETS, PREP_SETS, PREP_ESSAY_SETS, ANALYSIS_SETS, getSet } from '../../js/data/index.js';
import { GROUPS, levelFor } from '../../js/data/methods.js';
import { CHRONOLOGY } from '../../js/data/chronology.js';
import { maxPoints } from '../../js/scoring.js';

const isPerm = (a, n) => Array.isArray(a) && a.length === n && new Set(a).size === n && a.every((v) => Number.isInteger(v) && v >= 0 && v < n);

test('әр сұрақтың құрылымы дұрыс', () => {
  for (const set of ALL_SETS) {
    assert.ok(set.questions.length > 0, set.id);
    for (const [i, q] of set.questions.entries()) {
      const where = `${set.id} #${i + 1}`;
      assert.ok(q.q && q.q.length > 5, where + ' мәтін');
      if (q.type !== 'essay' && q.type !== 'table') assert.ok(q.explain && q.explain.length > 5, where + ' түсіндірме');
      if (q.type === 'single') {
        const n = set.section === 'olympiad' && !set.prep ? 5 : 4;
        assert.equal(q.options.length, n, where);
        assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < n, where);
      } else if (q.type === 'essay') {
        const emax = set.prep ? 20 : 10;
        assert.equal(q.max, emax, where);
        assert.equal(q.criteria.reduce((a, c) => a + c.max, 0), emax, where + ' критерийлер');
        assert.ok(q.topic, where);
      } else if (q.type === 'table') {
        const tmax = q.analysis ? 4 : 10;
        assert.equal(q.max, tmax, where);
        assert.equal(q.criteria.reduce((a, c) => a + c.max, 0), tmax, where + ' рубрика');
        if (q.sample) assert.equal(q.sample.length, q.rowLabels.length, where + ' үлгі жолдары');
        assert.ok(q.columns.length >= 2, where);
        if (q.rowLabels) assert.ok(q.rowLabels.length >= 2, where + ' жол атаулары');
        else assert.ok(q.rows >= 2 && q.rows <= 10, where + ' жол саны');
        assert.ok(q.reflect && q.method, where);
        assert.ok([...q.pre, ...q.post].every((x) => typeof x === 'string' && x.length > 3), where);
      } else if (q.type === 'multi') {
        assert.equal(q.options.length, 6, where);
        assert.ok(q.answer.length >= 1 && q.answer.length <= 3, where);
        assert.equal(new Set(q.answer).size, q.answer.length, where);
        assert.ok(q.answer.every((v) => v >= 0 && v < 6), where);
      } else if (q.type === 'order') {
        assert.ok(isPerm(q.answer, q.items.length), where);
        assert.notDeepEqual(q.answer, q.items.map((_, k) => k), where + ' бастапқы рет жауаппен бірдей болмауы керек');
      } else if (q.type === 'match') {
        assert.ok(q.right.length >= q.left.length, where);
        assert.equal(q.answer.length, q.left.length, where);
        assert.equal(new Set(q.answer).size, q.answer.length, where);
        assert.ok(q.answer.every((v) => Number.isInteger(v) && v >= 0 && v < q.right.length), where);
      } else assert.fail(where + ' белгісіз түр ' + q.type);
      assert.equal(new Set(q.options || []).size, (q.options || []).length, where + ' қайталанған нұсқа');
    }
  }
});

test('ҰБТ Қазақстан тарихы (ҰТО 2026): 5 нұсқа × (10 бір жауапты + 2 контекст × 5) = 20 ұпай', () => {
  const kz = UBT_SETS.filter((s) => s.subject === 'kz');
  assert.equal(kz.length, 5);
  for (const s of kz) {
    assert.equal(s.questions.length, 20);
    assert.equal(maxPoints(s.questions), 20);
    assert.ok(s.questions.every((q) => q.type === 'single'));
    assert.equal(s.questions.filter((q) => !q.source).length, 10);
    const sources = s.questions.filter((q) => q.source).map((q) => q.source);
    assert.equal(sources.length, 10);
    assert.equal(new Set(sources).size, 2, 'екі түрлі контекст');
    assert.equal(s.minutes, 40);
  }
});

test('ҰБТ Дүниежүзі тарихы (ҰТО 2026): 3 нұсқа × (25 + 5 контекст + 5 көп жауапты + 5 сәйкестендіру) = 50 ұпай', () => {
  const w = UBT_SETS.filter((s) => s.subject === 'world');
  assert.equal(w.length, 3);
  for (const s of w) {
    const qs = s.questions;
    assert.equal(qs.length, 40, s.id);
    assert.equal(qs.filter((q) => q.type === 'single' && !q.source).length, 25);
    assert.equal(qs.filter((q) => q.source).length, 5);
    assert.equal(new Set(qs.filter((q) => q.source).map((q) => q.source)).size, 1, 'бір контекст');
    assert.equal(qs.filter((q) => q.type === 'multi').length, 5);
    assert.equal(qs.filter((q) => q.type === 'match').length, 5);
    assert.equal(maxPoints(qs), 50);
    assert.equal(s.minutes, 80);
  }
});

test('ҰБТ: нұсқалар арасында сұрақ қайталанбайды, дұрыс жауап бір әріпте шоғырланбайды', () => {
  const all = UBT_SETS.flatMap((s) => s.questions.map((q) => q.q + '|' + (q.source || '').slice(0, 40)));
  assert.equal(new Set(all).size, all.length, 'қайталанған сұрақ бар');
  for (const s of UBT_SETS) {
    const singles = s.questions.filter((q) => q.type === 'single');
    const counts = [0, 0, 0, 0];
    singles.forEach((q) => counts[q.answer]++);
    assert.ok(Math.max(...counts) <= singles.length * 0.5, `${s.id}: ${counts}`);
    assert.ok(counts.filter(Boolean).length >= 3, `${s.id}: ${counts}`);
  }
});

test('ойлау әдістері: 30 тапсырма, 20 сыни + 10 шығармашылық', () => {
  assert.equal(METHOD_SETS.length, 30);
  assert.deepEqual(METHOD_SETS.map((s) => s.n), Array.from({ length: 30 }, (_, i) => i + 1));
  assert.equal(METHOD_SETS.filter((s) => s.kind === 'critical').length, 20);
  assert.equal(METHOD_SETS.filter((s) => s.kind === 'creative').length, 10);
  for (const g of GROUPS) assert.equal(METHOD_SETS.filter((s) => s.group === g.id).length, 5, g.id);
  for (const s of METHOD_SETS) { assert.equal(s.questions.length, 1); assert.equal(maxPoints(s.questions), 10); assert.equal(s.section, 'methods'); }
  assert.equal(levelFor('9 Ә').title, '7–9-сыныптар');
  assert.equal(levelFor('11А').title, '10–11-сыныптар');
  assert.equal(levelFor('5 Б').title, '5–6-сыныптар');
  assert.equal(levelFor(''), null);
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

test('олимпиада: 10-сынып кілті PDF-тегі ресми кілтпен сәйкес', () => {
  const key = 'ACDDCECBEECBDCEEDCECEBCCADCCDBCABDCBBBAB';
  const s = getSet('olymp-kz-10-r2');
  assert.equal(s.questions.length, 40);
  assert.equal(s.questions.map((q) => 'ABCDE'[q.answer]).join(''), key);
  assert.equal(maxPoints(s.questions), 40);
});

test('олимпиада: 9-сынып эссесі 5 × 10 = 50 ұпай; 9-сынып 2-тур ресми кілтпен ашық; 11-сынып кілт келгенше жабық', () => {
  const e = getSet('olymp-kz-9-r1');
  assert.equal(e.questions.length, 5);
  assert.equal(maxPoints(e.questions), 50);
  assert.ok(e.essay);
  assert.equal(getSet('olymp-kz-11-r2'), undefined, '11-сынып кілтсіз тапсыруға ашылмауы керек');
  const k9 = getSet('olymp-kz-9-r2');
  assert.equal(k9.questions.length, 30);
  assert.equal(k9.questions.map((q) => 'ABCDE'[q.answer]).join(''), 'DBABCDBDDAADCBDACCAACADCACAAAA', 'ресми кілт');
  for (const q of k9.questions) { assert.equal(q.options.length, 5); assert.equal(new Set(q.options).size, 5); }
  assert.deepEqual(OLYMPIAD_PENDING.map((s) => s.id), ['olymp-kz-11-r2']);
  assert.deepEqual(OLYMPIAD_PENDING.map((s) => s.questions.length), [40]);
  for (const s of OLYMPIAD_PENDING) for (const q of s.questions) { assert.equal(q.options.length, 5); assert.equal(new Set(q.options).size, 5); }
  assert.equal(OLYMPIAD_SETS.length, 3);
});

test('хронология: 100 дата, кезеңдер толық, жаттығулар бір мағыналы', () => {
  assert.equal(CHRONOLOGY.length, 100);
  assert.equal(new Set(CHRONOLOGY.map((x) => x.event)).size, 100, 'оқиға мәтіндері қайталанбауы керек');
  for (const x of CHRONOLOGY) assert.ok(x.from <= x.to && x.era >= 1 && x.era <= 9, String(x.n));
  const byEvent = new Map(CHRONOLOGY.map((x) => [x.event, x]));
  const byDate = (d) => CHRONOLOGY.filter((x) => x.date === d);
  const overlap = (a, b) => !(a.to < b.from || b.to < a.from);
  assert.equal(CHRONO_SETS.length, 4);
  for (const s of CHRONO_SETS) {
    assert.ok(s.questions.length >= 12, s.id);
    for (const q of s.questions) {
      if (q.type === 'single') {
        const ev = byEvent.get(q.q.slice(1, q.q.indexOf('» —')));
        assert.ok(ev, q.q);
        assert.equal(q.options[q.answer], ev.date);
        // бірде-бір қате нұсқа дұрыс жауаппен уақыт бойынша қиылыспауы керек
        for (const [k, d] of q.options.entries()) if (k !== q.answer) for (const o of byDate(d)) assert.ok(!overlap(o, ev), `${s.id}: ${d} vs ${ev.date}`);
      } else if (q.type === 'order') {
        const evs = q.answer.map((k) => byEvent.get(q.items[k]));
        for (let i = 1; i < evs.length; i++) assert.ok(evs[i - 1].to < evs[i].from, s.id + ' рет');
      } else if (q.type === 'match') {
        q.left.forEach((l, i) => assert.equal(q.right[q.answer[i]], byEvent.get(l).date));
      }
    }
  }
});

test('ҰБТ жаттығу жинағы: 30 нұсқа × 20 сұрақ, A/B/C = 10/6/4, 2 контекст × 5', () => {
  assert.equal(UBT_BANK_SETS.length, 30);
  const seen = new Set();
  for (const s of UBT_BANK_SETS) {
    const qs = s.questions;
    assert.equal(qs.length, 20, s.id);
    assert.equal(maxPoints(qs), 20, s.id);
    assert.equal(s.minutes, 40);
    assert.deepEqual(['A', 'B', 'C'].map((l) => qs.filter((q) => q.level === l).length), [10, 6, 4], s.id);
    assert.equal(qs.filter((q) => !q.source).length, 10, s.id);
    assert.equal(new Set(qs.filter((q) => q.source).map((q) => q.source)).size, 2, s.id);
    for (const q of qs) { assert.ok(!seen.has(q.id)); seen.add(q.id); }
  }
  // кілт қағаз жинақпен бірдей: 1-нұсқа 1–3-сұрақтар A, C, D
  assert.deepEqual(UBT_BANK_SETS[0].questions.slice(0, 3).map((q) => 'ABCD'[q.answer]), ['A', 'C', 'D']);
});

test('олимпиадаға дайындық: 5–11 × 6 нұсқа × 30 сұрақ = 50 балл; 9–11 эсселері 20 балл', () => {
  assert.equal(PREP_SETS.length, 42);
  for (let g = 5; g <= 11; g++) {
    const vs = PREP_SETS.filter((s) => s.grade === g);
    assert.equal(vs.length, 6, 'grade ' + g);
    for (const s of vs) {
      assert.equal(s.questions.length, 30, s.id);
      assert.equal(maxPoints(s.questions), 50, s.id);
      assert.deepEqual(s.questions.map((q) => q.points), [...Array(15).fill(1), ...Array(10).fill(2), ...Array(5).fill(3)], s.id);
      assert.equal(s.minutes, g <= 6 ? 60 : 70);
      for (const q of s.questions) {
        assert.ok(getSet(q.an), `${s.id}: ${q.an} талдау тапсырмасы бар`);
        assert.equal(getSet(q.an).grade, g);
      }
    }
    assert.equal(PREP_ESSAY_SETS.filter((s) => s.grade === g).length, g >= 9 ? 5 : 0, 'essays ' + g);
  }
  for (const s of PREP_ESSAY_SETS) { assert.equal(maxPoints(s.questions), 20); assert.ok(s.guide.evidence && s.guide.mistakes); }
});

test('қателерді талдау: 5–11 × 50 тапсырма, 4 балл, үлгі және тірек сұрақтар', () => {
  assert.equal(ANALYSIS_SETS.length, 350);
  for (let g = 5; g <= 11; g++) assert.deepEqual(ANALYSIS_SETS.filter((s) => s.grade === g).map((s) => s.n), Array.from({ length: 50 }, (_, i) => i + 1));
  for (const s of ANALYSIS_SETS) {
    assert.equal(s.section, 'critical');
    assert.equal(maxPoints(s.questions), 4);
    assert.ok(s.refs.length >= 2 && s.refs.every(([v, n]) => v >= 1 && v <= 6 && n >= 1 && n <= 30), s.id);
    assert.ok(s.questions[0].source.length > 10, s.id);
  }
});

test('id бірегей', () => {
  const ids = ALL_SETS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
});
