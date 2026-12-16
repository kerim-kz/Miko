import { h, add, clear, toast, confirmDialog, fmtDate, fmtDuration, pct, levelClass, downloadCsv } from './ui.js';
import { SUBJECTS, KINDS, GRADES, SCHOOL_SETS, schoolSetId } from './data/index.js';

export const SECTION_LABEL = { ubt: 'ҰБТ', critical: 'Сыни ойлау', school: 'БЖБ/ТЖБ', olympiad: 'Олимпиада', chrono: 'Хронология', methods: 'Ойлау әдістері' };
// Эссесі бар жұмыс мұғалім бағалағанша «күтуде» тұрады — орташа көрсеткішке кірмейді
export const isPending = (r) => r.status === 'pending';
export const avgPct = (rs) => { const done = rs.filter((r) => !isPending(r)); return done.length ? Math.round(done.reduce((s, r) => s + pct(r.score, r.max), 0) / done.length) : null; };
export const MODE_LABEL = { exam: 'Сынақ', practice: 'Жаттығу' };

export const testKindLabel = (r) => (r.section === 'school' ? (KINDS[r.kind] || 'БЖБ/ТЖБ') : SECTION_LABEL[r.section] || '—');

// Мұғалім кабинеті: Нәтижелер | Сыныптар | Оқушылар | Сұрақтар
// Мұғалім тек өзі ашқан сыныптардың (сынып коды арқылы қосылған) оқушылары мен нәтижелерін көреді.
export async function renderTeacher(root, { store, user, tab = 'results', params, onQuestionsChanged }) {
  clear(root).appendChild(h('div', { class: 'loading' }, 'Жүктелуде…'));
  let users = [], results = [], questions = [], classList = [];
  try {
    [users, results, questions, classList] = await Promise.all([store.allUsers(), store.allResults(), store.listQuestions(), store.myClasses()]);
  } catch (e) {
    clear(root).appendChild(h('div', { class: 'alert alert-error' }, 'Деректерді жүктеу мүмкін болмады: ', e.message));
    return;
  }
  const userById = Object.fromEntries(users.map((u) => [u.uid, u]));
  const students = users.filter((u) => u.role === 'student');
  // Аты-жөні мен сыныпты профильден аламыз (нәтижедегі көшірмеден емес)
  results = results.map((r) => ({ ...r, name: userById[r.uid]?.name || r.name, className: userById[r.uid]?.className ?? r.className, classId: userById[r.uid]?.classId ?? r.classId }));
  const byName = (a, b) => a.name.localeCompare(b.name, 'kk', { numeric: true });
  const classes = [...classList].sort(byName);

  const tabs = [['results', 'Нәтижелер'], ['classes', 'Сыныптар'], ['students', 'Оқушылар'], ['questions', 'Сұрақтар']];
  const body = h('div');
  add(clear(root), 
    h('div', { class: 'page-head' },
      h('div', null, h('div', { class: 'eyebrow' }, 'Мұғалім кабинеті'), h('h1', null, user.name)),
      h('div', { class: 'stat-row' },
        stat(students.length, 'оқушы'), stat(results.length, 'тапсырылған тест'),
        stat(avgPct(results) == null ? '—' : avgPct(results) + '%', 'орташа нәтиже'),
        results.some(isPending) ? h('a', { class: 'stat stat-warn', href: '#/cabinet/results?status=pending' }, h('b', null, results.filter(isPending).length), h('span', null, 'бағалау керек')) : null)),
    h('nav', { class: 'tabs' }, tabs.map(([id, label]) => h('a', { href: `#/cabinet/${id}`, class: 'tab' + (tab === id ? ' active' : '') }, label))),
    !classes.length && tab !== 'classes'
      ? h('div', { class: 'alert alert-info' }, 'Сізде әлі сынып жоқ. ', h('a', { href: '#/cabinet/classes' }, 'Сынып ашып'), ', кодын оқушыларға беріңіз: оқушылар сол кодпен тіркеліп, нәтижелері осында түседі.')
      : '',
    body);

  if (tab === 'classes') renderClasses(body, { store, classes, students });
  else if (tab === 'students') renderStudents(body, students, results);
  else if (tab === 'questions') renderQuestions(body, { store, questions, params, onChange: onQuestionsChanged });
  else renderResults(body, { store, results, classes, params });
}

const stat = (value, label) => h('div', { class: 'stat' }, h('b', null, value), h('span', null, label));

function renderResults(root, { store, results, classes, params }) {
  const f = { cls: params.get('class') || '', subject: '', section: '', mode: '', status: params.get('status') || '', q: params.get('student') || '' };
  const sel = (key, label, options) => h('label', { class: 'field-inline' }, label,
    h('select', { onchange: (e) => { f[key] = e.target.value; draw(); } },
      h('option', { value: '' }, 'Барлығы'), options.map(([v, t]) => h('option', { value: v, selected: f[key] === v }, t))));
  const tableWrap = h('div', { class: 'table-wrap' });
  const countEl = h('span', { class: 'muted' });

  const filtered = () => results.filter((r) =>
    (!f.cls || r.classId === f.cls) && (!f.subject || r.subject === f.subject) &&
    (!f.section || (r.section === 'school' ? r.kind : r.section) === f.section) && (!f.mode || r.mode === f.mode) &&
    (!f.status || (f.status === 'pending') === isPending(r)) &&
    (!f.q || (r.name || '').toLowerCase().includes(f.q.toLowerCase())));

  add(root, 
    h('div', { class: 'filters' },
      sel('cls', 'Сынып', classes.map((c) => [c.id, c.name])),
      sel('subject', 'Пән', Object.entries(SUBJECTS)),
      sel('section', 'Бөлім', [['ubt', 'ҰБТ'], ['critical', 'Сыни ойлау'], ['bjb', 'БЖБ'], ['tjb', 'ТЖБ'], ['olympiad', 'Олимпиада'], ['chrono', 'Хронология'], ['methods', 'Ойлау әдістері']]),
      sel('mode', 'Режим', Object.entries(MODE_LABEL)),
      sel('status', 'Күйі', [['pending', '⏳ Бағалау керек'], ['done', 'Бағаланған']]),
      h('label', { class: 'field-inline grow' }, 'Оқушы', h('input', { type: 'search', placeholder: 'Аты-жөні бойынша іздеу', value: f.q, oninput: (e) => { f.q = e.target.value; draw(); } })),
      h('button', { class: 'btn btn-ghost', onclick: exportCsv }, '⬇ Excel (CSV)')),
    h('div', { class: 'table-caption' }, countEl),
    tableWrap);

  function exportCsv() {
    const rows = [['Аты-жөні', 'Сынып', 'Пән', 'Бөлім', 'Тест', 'Режим', 'Ұпай', 'Максимум', '%', 'Уақыт', 'Күні']];
    for (const r of filtered()) {
      const wait = isPending(r);
      rows.push([r.name, r.className, SUBJECTS[r.subject] || '', testKindLabel(r), r.title, MODE_LABEL[r.mode] || '', wait ? 'бағаланбаған' : r.score, r.max, wait ? '' : pct(r.score, r.max), fmtDuration(r.durationSec), fmtDate(r.createdAt)]);
    }
    downloadCsv(`tarih-ordasy-natizheler-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  }

  function draw() {
    const list = filtered();
    countEl.textContent = `Көрсетілді: ${list.length} нәтиже`;
    clear(tableWrap);
    if (!list.length) { tableWrap.appendChild(h('p', { class: 'empty' }, 'Сүзгіге сәйкес нәтиже жоқ.')); return; }
    tableWrap.appendChild(h('table', { class: 'table' },
      h('thead', null, h('tr', null, ['Оқушы', 'Сынып', 'Тест', 'Бөлім', 'Ұпай', '%', 'Уақыт', 'Күні', ''].map((t) => h('th', null, t)))),
      h('tbody', null, list.map((r) => {
        const p = pct(r.score, r.max);
        const wait = isPending(r);
        return h('tr', null,
          h('td', null, h('a', { href: `#/result/${r.id}` }, r.name || '—')),
          h('td', null, r.className || '—'),
          h('td', { class: 'td-title' }, r.title, h('div', { class: 'muted small' }, MODE_LABEL[r.mode] || '')),
          h('td', null, testKindLabel(r)),
          h('td', null, wait ? `—/${r.max}` : `${r.score}/${r.max}`),
          h('td', null, wait ? h('a', { class: 'badge pending', href: `#/result/${r.id}` }, '⏳ бағалау') : h('span', { class: `badge ${levelClass(p)}` }, p + '%')),
          h('td', null, fmtDuration(r.durationSec)),
          h('td', { class: 'nowrap' }, fmtDate(r.createdAt)),
          h('td', null, h('button', {
            class: 'icon-btn', title: 'Өшіру', 'aria-label': 'Нәтижені өшіру',
            onclick: async () => {
              if (!(await confirmDialog(`${r.name}: «${r.title}» нәтижесін өшіресіз бе?`, 'Өшіру'))) return;
              try { await store.deleteResult(r.id); results.splice(results.indexOf(r), 1); draw(); toast('Нәтиже өшірілді'); } catch (e) { toast(e.message, 'error'); }
            },
          }, '🗑')));
      }))));
  }
  draw();
}

// ───────── Сыныптар: ашу, код, оқушылар саны ─────────
function renderClasses(root, { store, classes, students }) {
  const listEl = h('div', { class: 'class-grid' });
  const input = h('input', { name: 'className', placeholder: 'Мысалы: 9 Ә', maxlength: 20, required: true, 'aria-label': 'Сынып атауы' });
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, '+ Сынып ашу');
  const link = (c) => `${location.origin}${location.pathname}#/register?code=${c.id}`;
  const copy = async (text, what) => {
    try { await navigator.clipboard.writeText(text); toast(`${what} көшірілді ✓`, 'success'); } catch { toast(text); }
  };
  async function create(e) {
    e.preventDefault();
    btn.disabled = true;
    try {
      const c = await store.createClass(input.value);
      classes.unshift(c); input.value = ''; draw();
      toast(`«${c.name}» сыныбы ашылды. Коды: ${c.id}`, 'success');
    } catch (err) { toast(err.message, 'error'); }
    btn.disabled = false;
  }
  function draw() {
    clear(listEl);
    if (!classes.length) { listEl.appendChild(h('p', { class: 'empty' }, 'Әзірге сынып ашылмаған.')); return; }
    for (const c of classes) {
      const n = students.filter((u) => u.classId === c.id).length;
      listEl.appendChild(h('div', { class: 'card class-card' },
        h('div', { class: 'class-top' }, h('h3', null, c.name), h('span', { class: 'badge' }, `${n} оқушы`)),
        h('div', { class: 'class-code', 'aria-label': 'Сынып коды' }, c.id),
        h('p', { class: 'muted small' }, 'Оқушы тіркелгенде осы кодты жазады немесе төмендегі сілтеме арқылы тіркеледі.'),
        h('div', { class: 'set-actions' },
          h('button', { class: 'btn btn-ghost btn-sm', onclick: () => copy(c.id, 'Код') }, '📋 Кодты көшіру'),
          h('button', { class: 'btn btn-ghost btn-sm', onclick: () => copy(link(c), 'Тіркелу сілтемесі') }, '🔗 Сілтемені көшіру'),
          n ? h('a', { class: 'btn btn-ghost btn-sm', href: `#/cabinet/results?class=${c.id}` }, '📊 Нәтижелер') : null,
          h('button', {
            class: 'icon-btn', title: 'Сыныпты өшіру', 'aria-label': `${c.name} сыныбын өшіру`,
            onclick: async () => {
              if (!(await confirmDialog(`«${c.name}» сыныбын өшіресіз бе? Бұл кодпен жаңа оқушы тіркеле алмайды. Бұрын қосылған оқушылар мен олардың нәтижелері сізде сақталады.`, 'Өшіру'))) return;
              try { await store.deleteClass(c.id); classes.splice(classes.indexOf(c), 1); draw(); toast('Сынып өшірілді'); } catch (err) { toast(err.message, 'error'); }
            },
          }, '🗑'))));
    }
  }
  add(root, 
    h('form', { class: 'card class-form', onsubmit: create },
      h('h2', null, 'Жаңа сынып ашу'),
      h('p', { class: 'muted small' }, 'Сынып ашылғанда 6 таңбалы код беріледі. Оқушылар тек осы кодпен тіркеледі, сондықтан олардың нәтижелері тек сізге көрінеді.'),
      h('div', { class: 'inline-form' }, input, btn)),
    listEl);
  draw();
}

function renderStudents(root, students, results) {
  const byUid = {};
  for (const r of results) (byUid[r.uid] ||= []).push(r);
  const rows = students.map((u) => {
    const rs = byUid[u.uid] || [];
    return { u, count: rs.length, avg: avgPct(rs), last: rs[0]?.createdAt };
  }).sort((a, b) => a.u.className.localeCompare(b.u.className, 'kk', { numeric: true }) || a.u.name.localeCompare(b.u.name, 'kk'));
  if (!rows.length) { root.appendChild(h('p', { class: 'empty' }, 'Әзірге тіркелген оқушы жоқ.')); return; }
  root.appendChild(h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
    h('thead', null, h('tr', null, ['Аты-жөні', 'Логин', 'Сынып', 'Тест саны', 'Орташа %', 'Соңғы белсенділік'].map((t) => h('th', null, t)))),
    h('tbody', null, rows.map(({ u, count, avg, last }) => h('tr', null,
      h('td', null, count ? h('a', { href: `#/cabinet/results?student=${encodeURIComponent(u.name)}` }, u.name) : u.name),
      h('td', { class: 'muted' }, u.login),
      h('td', null, u.className),
      h('td', null, count),
      h('td', null, avg == null ? '—' : h('span', { class: `badge ${levelClass(avg)}` }, avg + '%')),
      h('td', { class: 'nowrap' }, fmtDate(last))))))));
}

// ───────── Сұрақ редакторы ─────────
export function describeSetId(setId) {
  const m = /^ubt-extra-(kz|world)$/.exec(setId);
  if (m) return `ҰБТ қосымша жаттығу · ${SUBJECTS[m[1]]}`;
  const s = /^(kz|world)-(\d+)-(\d)-(bjb|tjb)$/.exec(setId);
  if (s) return `${SUBJECTS[s[1]]} · ${s[2]}-сынып · ${s[3]}-тоқсан · ${KINDS[s[4]]}`;
  return setId;
}

function renderQuestions(root, { store, questions, params, onChange }) {
  const form = {
    target: params.get('target') === 'ubt' ? 'ubt' : 'school',
    subject: params.get('subject') || 'kz', grade: Number(params.get('grade')) || 9, term: Number(params.get('term')) || 1, kind: params.get('kind') || 'bjb',
    type: 'single', q: '', source: '', options: ['', '', '', '', '', ''], correct: new Set(), explain: '',
  };
  const formEl = h('form', { class: 'card q-form', onsubmit: submit });
  const listEl = h('div');
  add(root, h('div', { class: 'two-col' }, formEl, h('div', null, h('h2', null, 'Мұғалімдер қосқан сұрақтар'), listEl)));

  const setIdOf = () => (form.target === 'ubt' ? `ubt-extra-${form.subject}` : schoolSetId(form.subject, form.grade, form.term, form.kind));

  function drawForm() {
    clear(formEl);
    const nOpt = form.type === 'multi' ? 6 : 4;
    if (!GRADES[form.subject].includes(form.grade)) form.grade = GRADES[form.subject][0];
    const field = (label, control) => h('label', { class: 'field' }, h('span', null, label), control);
    const select = (value, options, on) => h('select', { onchange: (e) => { on(e.target.value); drawForm(); } }, options.map(([v, t]) => h('option', { value: String(v), selected: String(value) === String(v) }, t)));
    add(formEl, 
      h('h2', null, 'Жаңа сұрақ қосу'),
      h('div', { class: 'grid-2' },
        field('Бөлім', select(form.target, [['school', 'БЖБ / ТЖБ'], ['ubt', 'ҰБТ қосымша жаттығу']], (v) => (form.target = v))),
        field('Пән', select(form.subject, Object.entries(SUBJECTS), (v) => (form.subject = v)))),
      form.target === 'school' ? h('div', { class: 'grid-3' },
        field('Сынып', select(form.grade, GRADES[form.subject].map((g) => [g, g + '-сынып']), (v) => (form.grade = Number(v)))),
        field('Тоқсан', select(form.term, [1, 2, 3, 4].map((t) => [t, t + '-тоқсан']), (v) => (form.term = Number(v)))),
        field('Түрі', select(form.kind, Object.entries(KINDS), (v) => (form.kind = v)))) : null,
      h('p', { class: 'muted small' }, 'Сұрақ қосылатын жер: ', h('b', null, describeSetId(setIdOf())),
        SCHOOL_SETS.some((s) => s.id === setIdOf()) ? ' (бастапқы жиынтықтың соңына қосылады)' : ''),
      field('Сұрақ түрі', select(form.type, [['single', 'Бір жауапты (4 нұсқа)'], ['multi', 'Бірнеше жауапты (6 нұсқа)']], (v) => { form.type = v; form.correct.clear(); })),
      field('Тарихи дерек / мәтін (міндетті емес)', h('textarea', { rows: 3, placeholder: 'Контекстік тапсырма үшін дерек үзіндісі', oninput: (e) => (form.source = e.target.value) }, form.source)),
      field('Сұрақ мәтіні *', h('textarea', { rows: 2, required: true, oninput: (e) => (form.q = e.target.value) }, form.q)),
      h('div', { class: 'field' }, h('span', null, form.type === 'multi' ? 'Жауап нұсқалары (дұрыстарын белгілеңіз, 1–3) *' : 'Жауап нұсқалары (дұрысын белгілеңіз) *'),
        Array.from({ length: nOpt }, (_, k) => h('div', { class: 'opt-edit' },
          h('input', {
            type: form.type === 'multi' ? 'checkbox' : 'radio', name: 'correct', checked: form.correct.has(k), 'aria-label': `${'ABCDEF'[k]} дұрыс`,
            onchange: (e) => { if (form.type === 'single') form.correct.clear(); e.target.checked ? form.correct.add(k) : form.correct.delete(k); },
          }),
          h('span', { class: 'opt-letter' }, 'ABCDEF'[k]),
          h('input', { type: 'text', required: true, value: form.options[k], placeholder: `${k + 1}-нұсқа`, oninput: (e) => (form.options[k] = e.target.value) })))),
      field('Түсіндірме (неге бұл жауап дұрыс?)', h('textarea', { rows: 2, oninput: (e) => (form.explain = e.target.value) }, form.explain)),
      h('button', { class: 'btn btn-primary', type: 'submit' }, 'Сұрақты сақтау'));
  }

  async function submit(e) {
    e.preventDefault();
    const nOpt = form.type === 'multi' ? 6 : 4;
    const options = form.options.slice(0, nOpt).map((s) => s.trim());
    const correct = [...form.correct].filter((k) => k < nOpt).sort((a, b) => a - b);
    if (form.q.trim().length < 5) return toast('Сұрақ мәтінін жазыңыз.', 'error');
    if (options.some((o) => !o)) return toast('Барлық жауап нұсқаларын толтырыңыз.', 'error');
    if (new Set(options).size !== options.length) return toast('Жауап нұсқалары қайталанбауы керек.', 'error');
    if (form.type === 'single' && correct.length !== 1) return toast('Бір дұрыс жауапты белгілеңіз.', 'error');
    if (form.type === 'multi' && (correct.length < 1 || correct.length > 3)) return toast('1–3 дұрыс жауапты белгілеңіз.', 'error');
    const q = { setId: setIdOf(), type: form.type, q: form.q.trim(), options, answer: form.type === 'single' ? correct[0] : correct, explain: form.explain.trim() };
    if (form.source.trim()) q.source = form.source.trim();
    try {
      const id = await store.addQuestion(q);
      questions.push({ ...q, id, createdAt: Date.now() });
      Object.assign(form, { q: '', source: '', explain: '', options: ['', '', '', '', '', ''] }); form.correct.clear();
      drawForm(); drawList(); onChange?.();
      toast('Сұрақ сақталды ✓', 'success');
    } catch (err) { toast(err.message, 'error'); }
  }

  function drawList() {
    clear(listEl);
    if (!questions.length) { listEl.appendChild(h('p', { class: 'empty' }, 'Әзірге сұрақ қосылмаған.')); return; }
    const groups = {};
    for (const q of questions) (groups[q.setId] ||= []).push(q);
    for (const [setId, qs] of Object.entries(groups).sort()) {
      listEl.appendChild(h('details', { class: 'q-group', open: true },
        h('summary', null, describeSetId(setId), h('span', { class: 'badge' }, qs.length)),
        qs.map((q) => h('div', { class: 'q-item' },
          h('div', null, h('b', null, q.q), h('div', { class: 'muted small' }, 'Дұрыс: ', (Array.isArray(q.answer) ? q.answer : [q.answer]).map((k) => q.options[k]).join('; '))),
          h('button', {
            class: 'icon-btn', title: 'Өшіру', 'aria-label': 'Сұрақты өшіру',
            onclick: async () => {
              if (!(await confirmDialog('Бұл сұрақты өшіресіз бе?', 'Өшіру'))) return;
              try { await store.deleteQuestion(q.id); questions.splice(questions.indexOf(q), 1); drawList(); onChange?.(); toast('Сұрақ өшірілді'); } catch (err) { toast(err.message, 'error'); }
            },
          }, '🗑')))));
    }
  }
  drawForm(); drawList();
}
