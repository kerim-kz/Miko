import { h, clear, toast, confirmDialog, fmtDuration } from './ui.js';
import { scoreQuestion, scoreTest, questionMax, needsGrading, isManual } from './scoring.js';
import { MAX_ROWS, STEPS, levelFor } from './data/methods.js';

const TYPE_HINT = {
  single: 'Бір дұрыс жауапты таңдаңыз',
  multi: 'Бір немесе бірнеше дұрыс жауапты таңдаңыз (2 ұпай: бір қате — 1 ұпай)',
  order: 'Оқиғаларды ретімен басыңыз: алдымен ең ертесін',
  match: 'Сол жақтағы әр элементке сәйкес жауапты таңдаңыз (2 ұпай: бір қате — 1 ұпай)',
  essay: 'Тарихи шығарма (эссе) түрінде жазыңыз: ресми тарихнама тұжырымдарымен қатар өз ұстанымыңызды дәлелдеңіз. Жұмысты мұғалім төмендегі критерийлер бойынша бағалайды.',
  table: 'Жауап кестесін толтырып, соңындағы қорытынды сұраққа жауап беріңіз. Жұмысты мұғалім төмендегі критерийлер бойынша бағалайды.',
};
// Тапсырма деңгейлері: ҰБТ жинағында A/B/C, олимпиадаға дайындықта I/II/III
export const LEVEL_LABEL = { A: 'A · базалық', B: 'B · орташа', C: 'C · жоғары', I: 'I деңгей', II: 'II деңгей', III: 'III деңгей' };
const CELL_LIMIT = 1500;
const FIELD_LIMIT = 4000;

// Кесте тапсырмасының бос жауабы: {pre:[], cells:[[]], post:[], reflect:''}
const rowCount = (q) => (q.rowLabels ? q.rowLabels.length : q.rows || 3);
const dataCols = (q) => (q.rowLabels ? q.columns.slice(1) : q.columns);
export function emptyTable(q) {
  return { pre: q.pre.map(() => ''), cells: Array.from({ length: rowCount(q) }, () => dataCols(q).map(() => '')), post: q.post.map(() => ''), reflect: '' };
}
const filled = (t) => typeof t === 'string' && t.trim().length > 0;
// Жауапты мұғалімге сақтайтын құрылым (Firestore ішкі массивті қабылдамайды, сондықтан жолдар — объект)
export function tableRecord(q, a) {
  const t = a && Array.isArray(a.cells) ? a : emptyTable(q);
  const cols = dataCols(q);
  return {
    method: q.method || '',
    columns: q.columns,
    pre: q.pre.map((label, i) => ({ label, text: (t.pre[i] || '').trim() })),
    rows: t.cells.map((r, i) => ({ label: q.rowLabels ? q.rowLabels[i] : String(i + 1), cells: cols.map((_, k) => (r[k] || '').trim()) })),
    post: q.post.map((label, i) => ({ label, text: (t.post[i] || '').trim() })),
    reflect: { label: q.reflect, text: (t.reflect || '').trim() },
    ...(q.sample ? { sample: q.sample } : {}),
  };
}
const ESSAY_LIMIT = 12000;
const wordCount = (t) => (t || '').trim().split(/\s+/).filter(Boolean).length;

// Жауапты оқуға ыңғайлы мәтінге айналдыру (нәтиже мұғалімге осы түрде сақталады)
export function answerText(q, given) {
  const none = '— (жауап берілмеген)';
  if (q.type === 'single') return Number.isInteger(given) ? q.options[given] : none;
  if (q.type === 'multi') return Array.isArray(given) && given.length ? [...given].sort((a, b) => a - b).map((i) => q.options[i]).join('; ') : none;
  if (q.type === 'order') return Array.isArray(given) && given.length ? given.map((i) => q.items[i]).join(' → ') : none;
  if (q.type === 'match') return Array.isArray(given) && given.some((v) => v != null) ? q.left.map((l, i) => `${l} — ${given[i] != null ? q.right[given[i]] : '?'}`).join('; ') : none;
  if (q.type === 'essay') return typeof given === 'string' && given.trim() ? given.trim() : none;
  if (q.type === 'table') {
    if (!isAnswered(q, given)) return none;
    const r = tableRecord(q, given);
    const cols = dataCols(q);
    const lines = [];
    r.pre.forEach((f) => f.text && lines.push(`${f.label}: ${f.text}`));
    r.rows.forEach((row) => { if (row.cells.some(Boolean)) lines.push(`${row.label}) ` + cols.map((c, k) => `${c}: ${row.cells[k] || '—'}`).join('; ')); });
    r.post.forEach((f) => f.text && lines.push(`${f.label}: ${f.text}`));
    if (r.reflect.text) lines.push(`Қорытынды: ${r.reflect.text}`);
    return lines.join('\n');
  }
  return none;
}

function isAnswered(q, a) {
  if (a == null) return false;
  if (q.type === 'single') return Number.isInteger(a);
  if (q.type === 'essay') return typeof a === 'string' && a.trim().length > 0;
  if (q.type === 'table') return Array.isArray(a.cells) && (a.cells.some((r) => r.some(filled)) || a.pre.some(filled) || a.post.some(filled) || filled(a.reflect));
  if (q.type === 'match') return Array.isArray(a) && a.every((v) => v != null);
  return Array.isArray(a) && a.length > 0;
}

/**
 * Тест жүргізу.
 * @param root      контейнер
 * @param opts      {set, mode:'exam'|'practice', user, onSubmit(resultDraft) → Promise}
 * @returns dispose()
 */
export function runTest(root, { set, mode, user, onSubmit }) {
  const exam = mode === 'exam';
  const key = `to_run_${user.uid}_${set.id}_${mode}`;
  const qs = set.questions;
  const saved = (() => { try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; } })();
  const st = saved && saved.n === qs.length ? saved : { n: qs.length, answers: Array(qs.length).fill(null), checked: Array(qs.length).fill(false), index: 0, startedAt: Date.now() };
  const deadline = exam ? st.startedAt + set.minutes * 60000 : null;
  let timer = null;
  let submitting = false;
  let disposed = false;

  const persist = () => sessionStorage.setItem(key, JSON.stringify(st));
  persist();

  const timerEl = h('span', { class: 'timer', 'aria-live': 'off' });
  const progressEl = h('div', { class: 'progress-bar' }, h('span'));
  const gridEl = h('div', { class: 'q-grid', 'aria-label': 'Сұрақтар' });
  const cardEl = h('div', { class: 'q-card' });

  clear(root).appendChild(h('div', { class: 'runner' },
    h('div', { class: 'runner-head' },
      h('div', null,
        h('div', { class: 'eyebrow' }, exam ? 'Сынақ тест' : 'Жаттығу режимі'),
        h('h1', { class: 'runner-title' }, set.title)),
      h('div', { class: 'runner-meta' },
        exam ? h('div', { class: 'timer-box' }, '⏱ ', timerEl) : null,
        h('button', { class: 'btn btn-primary', onclick: () => finish(false) }, 'Аяқтау'))),
    progressEl,
    h('div', { class: 'runner-body' }, cardEl, h('aside', { class: 'q-side' }, h('div', { class: 'side-title' }, 'Сұрақтар'), gridEl,
      h('div', { class: 'legend' }, h('span', { class: 'dot dot-done' }), ' жауап берілді ', h('span', { class: 'dot' }), ' бос')))));

  function tick() {
    if (!exam || disposed) return;
    const left = Math.round((deadline - Date.now()) / 1000);
    timerEl.textContent = fmtDuration(left);
    timerEl.parentElement.classList.toggle('warn', left <= 300);
    if (left <= 0) { clearInterval(timer); toast('Уақыт бітті. Тест автоматты түрде тапсырылды.', 'warn'); finish(true); }
  }

  function setAnswer(a) {
    if (st.checked[st.index]) return;
    st.answers[st.index] = a; persist(); renderGrid(); renderCard();
  }

  function renderGrid() {
    clear(gridEl);
    qs.forEach((q, i) => {
      const cls = ['q-cell'];
      if (i === st.index) cls.push('current');
      if (isAnswered(q, st.answers[i])) cls.push('done');
      if (!exam && st.checked[i]) cls.push(scoreQuestion(q, st.answers[i]).correct ? 'right' : 'wrong');
      gridEl.appendChild(h('button', { class: cls.join(' '), onclick: () => go(i), 'aria-label': `${i + 1}-сұрақ` }, i + 1));
    });
    const done = qs.filter((q, i) => isAnswered(q, st.answers[i])).length;
    progressEl.firstChild.style.width = `${(done / qs.length) * 100}%`;
  }

  function go(i) { st.index = Math.max(0, Math.min(qs.length - 1, i)); persist(); renderGrid(); renderCard(); cardEl.scrollIntoView({ block: 'nearest' }); }

  function renderCard() {
    const i = st.index, q = qs[i], a = st.answers[i], locked = st.checked[i];
    const res = locked ? scoreQuestion(q, a) : null;
    clear(cardEl);
    cardEl.appendChild(h('div', { class: 'q-top' },
      h('span', { class: 'q-num' }, `${i + 1} / ${qs.length}`),
      h('span', { class: 'q-points' },
        q.world ? h('span', { class: 'pill pill-world' }, 'Дүниежүзі тарихы') : null,
        q.level ? h('span', { class: 'pill' }, LEVEL_LABEL[q.level] || q.level) : null,
        `${questionMax(q)} ұпай`)));
    if (q.topic) cardEl.appendChild(h('blockquote', { class: 'source' }, h('div', { class: 'source-label' }, '🖋 Тақырып'), q.topic));
    if (q.source) cardEl.appendChild(h('blockquote', { class: 'source' }, h('div', { class: 'source-label' }, '📜 Тарихи дерек / мәтін'), q.source));
    cardEl.appendChild(h('p', { class: 'q-text' }, q.q));
    cardEl.appendChild(h('p', { class: 'q-hint' }, TYPE_HINT[q.type]));
    cardEl.appendChild(renderInput(q, a, locked));
    if (res) {
      cardEl.appendChild(h('div', { class: `feedback ${res.correct ? 'ok' : res.points ? 'part' : 'bad'}` },
        h('strong', null, res.correct ? '✓ Дұрыс!' : res.points ? `Жартылай дұрыс: ${res.points}/${res.max}` : '✗ Қате'),
        h('div', null, 'Дұрыс жауап: ', h('b', null, answerText(q, q.answer))),
        q.explain ? h('div', { class: 'explain' }, '💡 ', q.explain) : null));
    }
    cardEl.appendChild(h('div', { class: 'q-nav' },
      h('button', { class: 'btn btn-ghost', disabled: i === 0, onclick: () => go(i - 1) }, '← Алдыңғы'),
      !exam && !locked && !isManual(q) ? h('button', { class: 'btn btn-gold', disabled: !isAnswered(q, a), onclick: () => { st.checked[i] = true; persist(); renderGrid(); renderCard(); } }, 'Тексеру') : null,
      i < qs.length - 1
        ? h('button', { class: 'btn btn-primary', onclick: () => go(i + 1) }, 'Келесі →')
        : h('button', { class: 'btn btn-primary', onclick: () => finish(false) }, 'Аяқтау')));
  }

  function renderInput(q, a, locked) {
    if (q.type === 'single' || q.type === 'multi') {
      const multi = q.type === 'multi';
      const chosen = multi ? new Set(a || []) : new Set(Number.isInteger(a) ? [a] : []);
      const right = new Set(multi ? q.answer : [q.answer]);
      return h('div', { class: 'options', role: multi ? 'group' : 'radiogroup' },
        q.options.map((opt, k) => {
          const cls = ['option'];
          if (chosen.has(k)) cls.push('chosen');
          if (locked && right.has(k)) cls.push('is-right');
          if (locked && chosen.has(k) && !right.has(k)) cls.push('is-wrong');
          return h('button', {
            class: cls.join(' '), disabled: locked, role: multi ? 'checkbox' : 'radio', 'aria-checked': String(chosen.has(k)),
            onclick: () => {
              if (!multi) return setAnswer(k);
              const s = new Set(a || []); s.has(k) ? s.delete(k) : s.add(k);
              setAnswer([...s].sort((x, y) => x - y));
            },
          }, h('span', { class: 'opt-letter' }, 'ABCDEF'[k]), h('span', null, opt));
        }));
    }
    if (q.type === 'order') {
      const seq = Array.isArray(a) ? a : [];
      return h('div', { class: 'order' },
        h('div', { class: 'options' }, q.items.map((it, k) => {
          const pos = seq.indexOf(k);
          return h('button', {
            class: 'option' + (pos >= 0 ? ' chosen' : ''), disabled: locked,
            onclick: () => setAnswer(pos >= 0 ? seq.filter((x) => x !== k) : [...seq, k]),
          }, h('span', { class: 'opt-letter' }, pos >= 0 ? pos + 1 : '·'), h('span', null, it));
        })),
        !locked && seq.length ? h('button', { class: 'btn btn-ghost btn-sm', onclick: () => setAnswer(null) }, 'Ретті тазалау') : null);
    }
    if (q.type === 'match') {
      const cur = Array.isArray(a) ? a : Array(q.left.length).fill(null);
      return h('div', { class: 'match' }, q.left.map((l, i) => h('label', { class: 'match-row' },
        h('span', { class: 'match-left' }, `${i + 1}. ${l}`),
        h('select', {
          disabled: locked,
          onchange: (e) => { const next = [...cur]; next[i] = e.target.value === '' ? null : Number(e.target.value); setAnswer(next); },
        }, h('option', { value: '' }, '— таңдаңыз —'), q.right.map((r, k) => h('option', { value: String(k), selected: cur[i] === k }, r))))));
    }
    if (q.type === 'essay') {
      const counter = h('span', { class: 'muted small' });
      const showCount = (t) => { counter.textContent = `${wordCount(t)} сөз · ${(t || '').length}/${ESSAY_LIMIT} таңба`; };
      const area = h('textarea', {
        class: 'essay-input', rows: 14, maxlength: ESSAY_LIMIT, disabled: locked, placeholder: 'Жауабыңызды осында жазыңыз…', 'aria-label': 'Эссе мәтіні',
        // Карточканы қайта салмаймыз — әйтпесе курсор жоғалады
        oninput: (e) => { st.answers[st.index] = e.target.value; persist(); renderGrid(); showCount(e.target.value); },
      });
      area.value = typeof a === 'string' ? a : '';
      showCount(area.value);
      return h('div', { class: 'essay' }, area, h('div', { class: 'essay-meta' }, counter),
        h('div', { class: 'criteria' }, h('b', null, 'Бағалау критерийлері'),
          h('ol', null, (q.criteria || []).map((c) => h('li', null, c.t, h('span', { class: 'badge' }, `${c.max} ұпай`))))));
    }
    if (q.type === 'table') return renderTable(q, a);
    return h('p', null, 'Белгісіз сұрақ түрі');
  }

  // Сыни ойлау әдісі: өрістер + жауап кестесі + қорытынды. Әр енгізу карточканы қайта салмайды (курсор сақталады).
  function renderTable(q, a) {
    const t = a && Array.isArray(a.cells) ? a : emptyTable(q);
    const save = () => { st.answers[st.index] = t; persist(); renderGrid(); };
    const area = (value, label, rows, limit, on) => {
      const el = h('textarea', { rows, maxlength: limit, 'aria-label': label, oninput: (e) => { on(e.target.value); save(); } });
      el.value = value || '';
      return el;
    };
    const field = (label, value, on, big) => h('label', { class: 'field' }, h('span', null, label), area(value, label, big ? 6 : 2, FIELD_LIMIT, on));
    const cols = dataCols(q);
    const level = levelFor(user.className);
    const head = q.rowLabels ? q.columns : ['№', ...q.columns];
    return h('div', { class: 'method' },
      q.analysis
        ? [h('div', { class: 'alert alert-info small' }, 'Әр қадамға жауабыңды жаз. Тапсырған соң мұғалім жинағындағы толтырылған үлгі ашылады: өз жауабыңмен салыстырып, қатеңді тап.'),
          q.note ? h('p', { class: 'muted small' }, '🗺 ', q.note) : null]
        : [level ? h('div', { class: 'alert alert-info small' }, h('b', null, `Сенің деңгейің (${level.title}): `), level.text) : null,
          h('p', { class: 'muted small' }, 'Орындау реті: ', STEPS)],
      q.note ? h('p', { class: 'muted small' }, '⚠️ ', q.note) : null,
      q.pre.map((label, i) => field(label, t.pre[i], (v) => { t.pre[i] = v; })),
      h('div', { class: 'table-wrap' }, h('table', { class: 'table method-table' },
        h('thead', null, h('tr', null, head.map((c) => h('th', null, c)), q.rowLabels ? null : h('th', null, ''))),
        h('tbody', null, t.cells.map((r, i) => h('tr', null,
          h('th', { scope: 'row', class: 'row-label' }, q.rowLabels ? q.rowLabels[i] : String(i + 1)),
          cols.map((c, k) => h('td', null, area(r[k], `${q.rowLabels ? q.rowLabels[i] : i + 1}-жол, ${c}`, 3, CELL_LIMIT, (v) => { r[k] = v; }))),
          q.rowLabels ? null : h('td', { class: 'row-del' }, t.cells.length > 1 ? h('button', { type: 'button', class: 'icon-btn', title: 'Жолды өшіру', 'aria-label': `${i + 1}-жолды өшіру`, onclick: () => { t.cells.splice(i, 1); save(); renderCard(); } }, '✕') : null)))))),
      !q.rowLabels && t.cells.length < MAX_ROWS
        ? h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => { t.cells.push(cols.map(() => '')); save(); renderCard(); } }, '+ Жол қосу')
        : null,
      q.post.map((label, i) => field(label, t.post[i], (v) => { t.post[i] = v; }, /мәтін|сценарий/i.test(label))),
      field(q.reflect, t.reflect, (v) => { t.reflect = v; }),
      h('div', { class: 'criteria' }, h('b', null, 'Бағалау критерийлері'),
        h('ol', null, (q.criteria || []).map((c) => h('li', null, c.t, h('span', { class: 'badge' }, `${c.max} ұпай`))))));
  }

  async function finish(auto) {
    if (submitting) return;
    const empty = qs.filter((q, i) => !isAnswered(q, st.answers[i])).length;
    if (!auto) {
      const msg = empty ? `${empty} сұраққа жауап берілмеген. Тестті аяқтайсыз ба?` : 'Тестті аяқтап, нәтижені жібересіз бе?';
      if (!(await confirmDialog(msg, 'Аяқтау'))) return;
    }
    submitting = true; clearInterval(timer);
    const { score, max, details } = scoreTest(qs, st.answers);
    const manual = needsGrading(qs);
    const draft = {
      ...(manual ? { status: 'pending' } : {}),
      setId: set.id, title: set.title, subject: set.subject, section: set.section, kind: set.kind || '', grade: set.grade || '',
      mode, score, max, percent: max ? Math.round((score / max) * 100) : 0,
      durationSec: Math.round((Math.min(Date.now(), deadline || Infinity) - st.startedAt) / 1000),
      items: qs.map((q, i) => ({
        n: i + 1, type: q.type, q: q.q, source: q.source || '', given: answerText(q, st.answers[i]), correct: answerText(q, q.answer),
        points: details[i].points, max: details[i].max, explain: q.explain || '',
        ...(q.level ? { level: q.level } : {}), ...(q.an ? { an: q.an } : {}),
        ...(isManual(q) ? { topic: q.topic || '', criteria: (q.criteria || []).map((c) => ({ t: c.t, max: c.max })) } : {}),
        ...(q.type === 'table' ? { table: tableRecord(q, st.answers[i]) } : {}),
      })),
    };
    try {
      await onSubmit(draft);
      sessionStorage.removeItem(key);
    } catch (e) {
      submitting = false;
      toast('Нәтиже сақталмады: ' + e.message + ' Қайта «Аяқтау» басыңыз.', 'error');
    }
  }

  renderGrid(); renderCard();
  if (exam) { tick(); timer = setInterval(tick, 1000); }
  return () => { disposed = true; clearInterval(timer); };
}
