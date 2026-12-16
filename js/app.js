import { firebaseConfig } from './firebase-config.js';
import { createStore, LOGIN_RE, normalizeCode } from './store.js';
import { h, add, clear, toast, fmtDate, fmtDuration, pct, levelClass } from './ui.js';
import { runTest } from './runner.js';
import { renderTeacher, describeSetId, testKindLabel, MODE_LABEL, isPending, avgPct } from './teacher.js';
import { SUBJECTS, KINDS, GRADES, UBT_SETS, CRITICAL_SETS, OLYMPIAD_SETS, OLYMPIAD_PENDING, CHRONO_SETS, METHOD_SETS, ALL_SETS, getSet, schoolSetId } from './data/index.js';
import { GROUPS, LEVELS, STEPS, CRITICAL_RUBRIC, CREATIVE_RUBRIC } from './data/methods.js';
import { CHRONOLOGY, ERAS } from './data/chronology.js';
import { ESSAY_CRITERIA } from './data/olympiad.js';
import { maxPoints } from './scoring.js';

const view = document.getElementById('view');
const nav = document.getElementById('nav');
const state = { store: null, user: undefined, extra: [], dispose: null, schoolSubject: 'kz', schoolGrade: 9 };

// ───────── Сұрақтарды біріктіру (бастапқы база + мұғалім қосқан) ─────────
function normalizeExtra(q) {
  const x = { id: 'x-' + q.id, type: q.type, q: q.q, options: q.options, answer: q.answer, explain: q.explain || 'Мұғалім қосқан сұрақ.' };
  if (q.source) x.source = q.source;
  return x;
}
function fullSet(setId) {
  const extra = state.extra.filter((q) => q.setId === setId).map(normalizeExtra);
  const base = getSet(setId);
  if (base) return extra.length ? { ...base, questions: [...base.questions, ...extra] } : base;
  if (!extra.length) return null;
  const u = /^ubt-extra-(kz|world)$/.exec(setId);
  if (u) return { id: setId, subject: u[1], section: 'ubt', title: describeSetId(setId), minutes: Math.max(10, extra.length * 2), questions: extra };
  const s = /^(kz|world)-(\d+)-(\d)-(bjb|tjb)$/.exec(setId);
  if (s) return { id: setId, subject: s[1], grade: +s[2], term: +s[3], kind: s[4], section: 'school', topic: 'Мұғалім қосқан тапсырмалар', title: `${s[2]}-сынып · ${s[3]}-тоқсан · ${KINDS[s[4]]}`, minutes: Math.max(10, extra.length * 2), questions: extra };
  return null;
}
async function loadExtra() {
  try { state.extra = state.user ? await state.store.listQuestions() : []; } catch { state.extra = []; }
}

// ───────── Навигация: сол жақ бүйір мәзір + жоғарғы жолақтағы пайдаланушы ─────────
const sidebar = document.getElementById('sidebar');
const userbox = document.getElementById('userbox');
const setMenu = (open) => document.body.classList.toggle('menu-open', open);
document.getElementById('burger').addEventListener('click', () => setMenu(!document.body.classList.contains('menu-open')));
document.getElementById('backdrop').addEventListener('click', () => setMenu(false));

function renderNav() {
  const u = state.user;
  const full = location.hash || '#/';
  const cur = full.split('?')[0];
  const isActive = (href) => (href.includes('?') ? full === href
    : (cur === href && !(href === '#/cabinet/results' && full.includes('status=pending'))) || (href === '#/' && cur === '#') || (href === '#/cabinet/results' && cur === '#/cabinet'));
  const item = (href, icon, text, sub = false) => h('a', { href, class: 'side-link' + (sub ? ' sub' : '') + (isActive(href) ? ' active' : '') },
    h('span', { class: 'side-ico', 'aria-hidden': 'true' }, icon), h('span', null, text));
  const group = (title, mark, links) => h('div', { class: 'side-group' },
    h('div', { class: 'side-head' }, h('span', { class: `side-mark mark-${mark}` }, mark === 'kz' ? 'ҚТ' : 'ДТ'), title), links);
  const subject = (k) => group(SUBJECTS[k], k, [
    item(`#/ubt/${k}`, '🎓', 'ҰБТ', true),
    item(`#/school/${k}/bjb`, '📘', 'БЖБ', true),
    item(`#/school/${k}/tjb`, '📙', 'ТЖБ', true),
    item(`#/critical/${k}`, '🧭', 'Сыни ойлау', true),
    k === 'kz' ? item('#/chronology', '📅', '100 дата', true) : null,
  ]);
  add(clear(sidebar), ...[
    item('#/', '🏠', 'Басты бет'),
    subject('kz'),
    subject('world'),
    h('div', { class: 'side-group' },
      item('#/methods', '🧠', 'Ойлау әдістері'),
      item('#/olympiad', '🏆', 'Олимпиада'),
      item('#/trial', '⏱', 'Сынақ тест'),
      u && u.role === 'teacher'
        ? [h('div', { class: 'side-head plain' }, 'Мұғалім кабинеті'),
          item('#/cabinet/results', '📊', 'Нәтижелер', true),
          item('#/cabinet/results?status=pending', '📝', 'Бағалау керек', true),
          item('#/cabinet/classes', '🏫', 'Сыныптар', true),
          item('#/cabinet/students', '👥', 'Оқушылар', true),
          item('#/cabinet/questions', '✏️', 'Сұрақтар', true)]
        : u ? item('#/cabinet', '👤', 'Менің кабинетім') : item('#/login', '🔑', 'Кіру / Тіркелу')),
  ].filter(Boolean));
  add(clear(userbox), u
    ? h('div', { class: 'user-chip' },
      h('span', { class: 'avatar' }, (u.name || '?').trim()[0]),
      h('span', { class: 'user-name' }, u.name, h('small', null, u.role === 'teacher' ? 'мұғалім' : u.className)),
      h('button', { class: 'btn btn-ghost btn-sm', onclick: logout }, 'Шығу'))
    : h('a', { href: '#/login', class: 'btn btn-gold btn-sm' }, 'Кіру'));
}

async function logout() {
  sessionStorage.removeItem('to_return');
  history.replaceState(null, '', '#/'); // шыққаннан кейін басты бетке (onAuth → route)
  await state.store.logout();
}

function requireLogin() {
  if (state.user) return true;
  sessionStorage.setItem('to_return', location.hash);
  location.hash = '#/login';
  toast('Тест тапсыру және нәтижені сақтау үшін жүйеге кіріңіз.');
  return false;
}

async function route() {
  if (state.dispose) { state.dispose(); state.dispose = null; }
  if (state.user === undefined) return; // auth әлі анықталмады
  renderNav();
  setMenu(false);
  const [path, qs] = location.hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(qs || '');
  const parts = (path || '/').split('/').filter(Boolean);
  window.scrollTo(0, 0);
  // Сынып коды міндетті: сыныпқа қосылмаған (ертеректе тіркелген) оқушы алдымен код енгізеді
  if (state.user?.role === 'student' && !state.user.classId && parts[0] !== 'join') return joinPage(true);
  try {
    switch (parts[0]) {
      case undefined: return home();
      case 'login': return authPage('login');
      case 'register': return authPage('register', params.get('role'), params.get('code'));
      case 'join': return joinPage(false);
      case 'methods': return methodsPage();
      case 'ubt': return ubtPage(SUBJECTS[parts[1]] ? parts[1] : null);
      case 'critical': return criticalPage(SUBJECTS[parts[1]] ? parts[1] : null);
      case 'school': return schoolPage(SUBJECTS[parts[1]] ? parts[1] : null, KINDS[parts[2]] ? parts[2] : null);
      case 'trial': return trialPage();
      case 'olympiad': return olympiadPage();
      case 'chronology': return chronologyPage();
      case 'test': return testPage(decodeURIComponent(parts[1] || ''), parts[2] === 'exam' ? 'exam' : 'practice');
      case 'result': return resultPage(parts[1]);
      case 'cabinet': return cabinetPage(parts[1], params);
      default: return notFound();
    }
  } catch (e) {
    console.error(e);
    clear(view).appendChild(h('div', { class: 'alert alert-error' }, 'Қате орын алды: ', e.message));
  }
}

const page = (...children) => add(clear(view), ...children.flat().filter(Boolean));
const notFound = () => page(h('section', { class: 'container narrow center' }, h('h1', null, 'Бет табылмады'), h('a', { href: '#/', class: 'btn btn-primary' }, 'Басты бетке')));

// ───────── Басты бет ─────────
function home() {
  const total = ALL_SETS.reduce((s, x) => s + x.questions.length, 0);
  const card = (href, icon, title, text) => h('a', { href, class: 'feature' }, h('span', { class: 'feature-icon' }, icon), h('h3', null, title), h('p', null, text));
  page(
    h('section', { class: 'hero' },
      h('div', { class: 'container hero-inner' },
        h('div', null,
          h('div', { class: 'eyebrow light' }, 'Қазақстан тарихы · Дүниежүзі тарихы'),
          h('h1', null, 'Тарихты жаттама — ', h('em', null, 'түсін.')),
          h('p', { class: 'lead' }, 'ҰБТ-ға дайындық, БЖБ/ТЖБ үлгілері және дерекпен жұмыс істеуге үйрететін сыни ойлау тапсырмалары. Әр жауаптың түсіндірмесі бар, нәтижең мұғаліміңе көрінеді.'),
          h('div', { class: 'hero-actions' },
            state.user
              ? h('a', { href: '#/trial', class: 'btn btn-gold btn-lg' }, 'Сынақ тест тапсыру')
              : [h('a', { href: '#/register', class: 'btn btn-gold btn-lg' }, 'Оқушы ретінде тіркелу'), h('a', { href: '#/register?role=teacher', class: 'btn btn-outline-light btn-lg' }, 'Мұғалім ретінде тіркелу')])),
        h('div', { class: 'hero-stats' },
          h('div', null, h('b', null, total), h('span', null, 'тапсырма')),
          h('div', null, h('b', null, '5–11'), h('span', null, 'сынып')),
          h('div', null, h('b', null, '2'), h('span', null, 'пән'))))),
    h('section', { class: 'container' },
      h('div', { class: 'features' },
        card('#/ubt', '🎓', 'ҰБТ', 'Қазақстан тарихы (20 тапсырма) және Дүниежүзі тарихы (бейіндік, 40 тапсырма) ресми форматында.'),
        card('#/critical', '🧭', 'Сыни ойлау', 'Хронология, сәйкестендіру, тарихи дерекпен жұмыс, факт пен пікірді ажырату.'),
        card('#/school', '📘', 'БЖБ / ТЖБ', '5–11 сыныптарға арналған бөлім және тоқсан бойынша жиынтық бағалау үлгілері.'),
        card('#/trial', '⏱', 'Сынақ тест', 'Таймермен, кеңессіз, нақты емтихан жағдайында. Нәтиже мұғалімге автоматты түрде жіберіледі.'),
        card('#/olympiad', '🏆', 'Олимпиада', 'Республикалық олимпиада тапсырмалары: 9-сынып эссесі (мұғалім бағалайды) және 10–11-сынып тесттері.'),
        card('#/chronology', '📅', '100 дата', 'Қазақстан тарихының маңызды даталары кезең бойынша және оларды жаттауға арналған жаттығулар.'),
        card('#/methods', '🧠', 'Ойлау әдістері', 'SWOT, ПОПС, Фишбоун, INSERT, SCAMPER және тағы басқа 30 әдіс: кестені толтырып, мұғалімге бағалауға жібер.')),
      h('div', { class: 'how card' },
        h('h2', null, 'Қалай жұмыс істейді?'),
        h('ol', { class: 'steps' },
          h('li', null, h('b', null, 'Тіркел. '), 'Мұғалім сынып ашып, оқушыларға сынып кодын береді. Оқушы аты-жөнін және сол кодты жазып тіркеледі.'),
          h('li', null, h('b', null, 'Жаттық. '), 'Жаттығу режимінде әр жауаптан кейін түсіндірме шығады: неге дұрыс, неге қате.'),
          h('li', null, h('b', null, 'Тексер. '), 'Сынақ тест — таймермен. Соңында қателерді талдайсың.'),
          h('li', null, h('b', null, 'Мұғалім көреді. '), 'Әр нәтиже мұғалім кабинетіне түседі: сынып, пән, бөлім бойынша сүзгі және Excel-ге жүктеу.')))));
}

// ───────── Тіркелу / кіру ─────────
function authPage(kind, roleParam, codeParam) {
  if (state.user) {
    const back = sessionStorage.getItem('to_return');
    sessionStorage.removeItem('to_return');
    location.hash = back || '#/cabinet';
    return;
  }
  const isReg = kind === 'register';
  let role = roleParam === 'teacher' ? 'teacher' : 'student';
  const errEl = h('div', { class: 'alert alert-error', hidden: true });
  const form = h('form', { class: 'card auth-card', onsubmit: submit, novalidate: true });

  function draw() {
    add(clear(form), 
      h('h1', null, isReg ? 'Тіркелу' : 'Жүйеге кіру'),
      isReg ? h('div', { class: 'segmented', role: 'tablist' },
        [['student', '🎒 Оқушы'], ['teacher', '👩‍🏫 Мұғалім']].map(([r, t]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(role === r), class: role === r ? 'active' : '', onclick: () => { role = r; draw(); } }, t))) : null,
      errEl,
      isReg ? h('label', { class: 'field' }, h('span', null, 'Аты-жөні'), h('input', { name: 'name', autocomplete: 'name', placeholder: 'Мысалы: Нұрланов Асқар', required: true })) : null,
      isReg && role === 'student' ? h('label', { class: 'field' }, h('span', null, 'Сынып коды'),
        h('input', { name: 'classCode', class: 'code-input', placeholder: 'Мысалы: K7P3QX', required: true, maxlength: 8, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', value: normalizeCode(codeParam) }),
        h('small', { class: 'muted' }, 'Кодты мұғаліміңізден алыңыз. Код бойынша сіз мұғаліміңіздің сыныбына қосыласыз.')) : null,
      h('label', { class: 'field' }, h('span', null, 'Логин'), h('input', { name: 'login', autocomplete: 'username', placeholder: 'мысалы: asqar.n', required: true, autocapitalize: 'none', spellcheck: 'false' }),
        isReg ? h('small', { class: 'muted' }, 'Тек кіші латын әріптері, цифрлар, нүкте немесе сызықша. Электронды пошта қажет емес.') : null),
      h('label', { class: 'field' }, h('span', null, 'Құпиясөз'), h('input', { name: 'password', type: 'password', autocomplete: isReg ? 'new-password' : 'current-password', required: true, minlength: 6 })),
      isReg && role === 'teacher' ? h('label', { class: 'field' }, h('span', null, 'Мұғалім коды'), h('input', { name: 'teacherCode', required: true, autocomplete: 'off' }),
        h('small', { class: 'muted' }, state.store.mode === 'demo' ? 'Демо режимде код: DEMO' : 'Кодты мектеп әкімшісінен (сайт иесінен) алыңыз.')) : null,
      h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, isReg ? 'Тіркелу' : 'Кіру'),
      h('p', { class: 'center muted' }, isReg ? ['Аккаунтыңыз бар ма? ', h('a', { href: '#/login' }, 'Кіру')] : ['Аккаунтыңыз жоқ па? ', h('a', { href: '#/register' }, 'Тіркелу')]));
  }

  async function submit(e) {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(form));
    const btn = form.querySelector('button[type=submit]');
    errEl.hidden = true;
    fd.login = (fd.login || '').trim().toLowerCase();
    if (isReg && !LOGIN_RE.test(fd.login)) return showErr('Логин 3–30 таңбадан тұруы керек: тек кіші латын әріптері, цифрлар, нүкте, сызықша (мысалы: asqar.n). Қазақша әріптер мен бос орын қолданылмайды.');
    btn.disabled = true; btn.textContent = 'Күте тұрыңыз…';
    try {
      const p = isReg ? await state.store.register({ ...fd, role }) : await state.store.login(fd.login, fd.password);
      toast(`Қош келдіңіз, ${p.name}!`, 'success'); // бағыттауды onAuth → route() жасайды
    } catch (err) {
      showErr(err.message);
      btn.disabled = false; btn.textContent = isReg ? 'Тіркелу' : 'Кіру';
    }
  }
  function showErr(m) { errEl.textContent = m; errEl.hidden = false; }
  draw();
  page(h('section', { class: 'container auth' }, form));
}

// ───────── Сыныпқа қосылу (сынып коды) ─────────
function joinPage(required) {
  if (!requireLogin()) return;
  if (state.user.role !== 'student') { location.hash = '#/cabinet/classes'; return; }
  const errEl = h('div', { class: 'alert alert-error', hidden: true });
  const input = h('input', { name: 'classCode', class: 'code-input', placeholder: 'Мысалы: K7P3QX', maxlength: 8, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', required: true });
  const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Сыныпқа қосылу');
  async function submit(e) {
    e.preventDefault();
    errEl.hidden = true; btn.disabled = true;
    try {
      const p = await state.store.joinClass(input.value);
      toast(`Сіз «${p.className}» сыныбына қосылдыңыз ✓`, 'success');
      location.hash = '#/cabinet';
      if (location.hash === '#/cabinet') route();
    } catch (err) { errEl.textContent = err.message; errEl.hidden = false; btn.disabled = false; }
  }
  page(h('section', { class: 'container auth' }, h('form', { class: 'card auth-card', onsubmit: submit, novalidate: true },
    h('h1', null, required ? 'Сынып кодын енгізіңіз' : 'Сыныпты ауыстыру'),
    h('p', { class: 'muted' }, required
      ? 'Енді әр оқушы мұғалімі ашқан сыныпқа код арқылы қосылады. Кодты мұғаліміңізден алыңыз. Қосылғаннан кейін бұрынғы нәтижелеріңіз де мұғаліміңізге көрінеді.'
      : `Қазіргі сыныбыңыз: ${state.user.className || '—'}. Жаңа мұғалім берген кодты енгізсеңіз, нәтижелеріңіз сол мұғалімге көрінеді.`),
    errEl,
    h('label', { class: 'field' }, h('span', null, 'Сынып коды'), input),
    btn,
    required ? null : h('p', { class: 'center' }, h('a', { href: '#/cabinet' }, '← Кабинетке оралу')))));
  input.focus();
}

// ───────── Сыни және шығармашылық ойлау әдістері ─────────
function methodsPage() {
  const card = (s) => {
    const q = s.questions[0];
    return h('div', { class: 'card method-card' },
      h('div', { class: 'method-head' }, h('span', { class: 'method-num' }, s.n), h('h3', null, s.name)),
      h('p', null, q.q),
      h('p', { class: 'muted small' }, 'Жауап кестесі: ', (q.rowLabels ? q.columns.slice(1) : q.columns).join(' · ')),
      h('div', { class: 'olymp-foot' },
        h('span', { class: 'muted small' }, `${SUBJECTS[s.subject]} · 10 ұпай · мұғалім бағалайды`),
        h('a', { class: 'btn btn-primary btn-sm', href: `#/test/${encodeURIComponent(s.id)}/practice` }, state.user?.role === 'teacher' ? 'Тапсырманы көру' : 'Орындау')));
  };
  const rubric = (title, rows) => h('details', { class: 'rubric' }, h('summary', null, title),
    h('table', { class: 'table' }, h('tbody', null, rows.map((c, i) => h('tr', null, h('td', null, `${i + 1}.`), h('td', null, c.t), h('td', { class: 'nowrap' }, h('b', null, `${c.max} ұпай`)))))));
  page(h('section', { class: 'container' },
    h('div', { class: 'page-head' }, h('div', null, h('div', { class: 'eyebrow' }, '5–11-сыныптар · 30 тапсырма'), h('h1', null, 'Сыни және шығармашылық ойлау әдістері'))),
    h('div', { class: 'card' },
      h('p', null, 'Жинақ деректі тексеру, дәлел келтіру, салыстыру, қорытынды жасау және жаңа идея ұсыну дағдыларын дамытады. 1–20 — сыни ойлау, 21–30 — шығармашылық ойлау тапсырмалары. Оқушы жауап кестесін сайтта толтырады, мұғалім рубрика бойынша бағалап, пікір жазады.'),
      h('p', { class: 'small' }, h('b', null, 'Орындау реті: '), STEPS),
      h('div', { class: 'level-grid' }, LEVELS.map((l) => h('div', { class: 'level' }, h('b', null, l.title), h('p', { class: 'small muted' }, l.text)))),
      rubric('Сыни ойлау тапсырмаларының бағалау критерийлері (10 ұпай)', CRITICAL_RUBRIC),
      rubric('Шығармашылық тапсырмалардың бағалау критерийлері (10 ұпай)', CREATIVE_RUBRIC)),
    GROUPS.map((g, i) => [
      h('h2', { class: 'section-title' }, `${i + 1}. ${g.title}`, h('span', { class: `pill ${g.kind === 'creative' ? 'pill-tjb' : 'pill-bjb'}` }, g.kind === 'creative' ? 'шығармашылық' : 'сыни ойлау')),
      h('div', { class: 'grid-2' }, METHOD_SETS.filter((s) => s.group === g.id).map(card)),
    ])));
}

// ───────── Тест тізімдері ─────────
function setRow(set, { practice = true, exam = true } = {}) {
  return h('div', { class: 'set-row' },
    h('div', { class: 'set-info' },
      h('b', null, set.title),
      h('span', { class: 'muted small' }, `${set.questions.length} тапсырма · ${maxPoints(set.questions)} ұпай · ${set.minutes} мин`)),
    h('div', { class: 'set-actions' },
      practice ? h('a', { class: 'btn btn-ghost btn-sm', href: `#/test/${encodeURIComponent(set.id)}/practice` }, 'Жаттығу') : null,
      exam ? h('a', { class: 'btn btn-primary btn-sm', href: `#/test/${encodeURIComponent(set.id)}/exam` }, 'Сынақ тест') : null));
}

// ҰТО ресми спецификациялары (2026 жылдан қолдану үшін)
const SPEC = {
  kz: { url: 'https://testcenter.kz/wp-content/uploads/2025/10/22_%D2%9A%D0%B0%D0%B7%D0%B0%D2%9B%D1%81%D1%82%D0%B0%D0%BD-%D1%82%D0%B0%D1%80%D0%B8%D1%85%D1%8B.pdf',
    rows: [['Бір дұрыс жауапты', 10, '1'], ['Контекст бойынша (2 мәтін × 5)', 10, '1']], total: '20 тапсырма · 20 ұпай · 40 мин',
    sections: ['Ежелгі кезең', 'Орта ғасыр кезеңі', 'Жаңа заман', 'ХХ ғасырдың бірінші жартысы', 'XX ғ. екінші жартысы — XXI ғ. басы', 'Мәдениеттің дамуы', 'Контекстік тапсырмалар: құжаттағы тарих, тарихи тұлғалар, карталар мен схемалар'] },
  world: { url: 'https://testcenter.kz/wp-content/uploads/2025/10/21_%D0%92%D1%81%D0%B5%D0%BC%D0%B8%D1%80%D0%BD%D0%B0%D1%8F-%D0%B8%D1%81%D1%82%D0%BE%D1%80%D0%B8%D1%8F.pdf',
    rows: [['Бір дұрыс жауапты', 25, '1'], ['Бір контекст бойынша', 5, '1'], ['Бір немесе бірнеше дұрыс жауапты', 5, '2'], ['Сәйкестендіру', 5, '2']], total: '40 тапсырма · 50 ұпай · 80 мин',
    sections: ['Ежелгі дүние', 'Орта ғасырлар', 'Жаңа заман', 'Қазіргі заман (ХХ–ХХІ ғғ.)', 'Мәдениеттің дамуы', 'Контекстік тапсырмалар: құжаттағы тарих, тарихи тұлғалар, карталар мен схемалар'] },
};
function specCard(only) {
  const one = (k) => h('div', null,
    h('h3', null, SUBJECTS[k]),
    h('table', { class: 'table spec-table' },
      h('thead', null, h('tr', null, h('th', null, 'Тапсырма түрі'), h('th', null, 'Саны'), h('th', null, 'Ұпайы'))),
      h('tbody', null, SPEC[k].rows.map(([t, n, b]) => h('tr', null, h('td', null, t), h('td', null, n), h('td', null, b))))),
    h('p', { class: 'small' }, h('b', null, SPEC[k].total)),
    h('details', { class: 'rubric' }, h('summary', null, 'Мазмұн бөлімдері'), h('ul', null, SPEC[k].sections.map((x) => h('li', null, x)))),
    h('p', { class: 'small' }, h('a', { href: SPEC[k].url, target: '_blank', rel: 'noopener' }, '📄 Ресми спецификация (testcenter.kz, PDF)')));
  return h('div', { class: 'card' },
    h('h2', null, 'ҰБТ-2026 тест спецификациясы'),
    h('p', { class: 'muted' }, 'Дереккөз: Ұлттық тестілеу орталығы. Қиындық деңгейі: базалық (A) — 50%, орташа (B) — 30%, жоғары (C) — 20%. Бір тапсырмаға орта есеппен 2 минут.'),
    h('div', { class: only ? '' : 'grid-2' }, (only ? [only] : ['kz', 'world']).map(one)));
}

function ubtPage(only) {
  const block = (subject, desc) => {
    const sets = UBT_SETS.filter((s) => s.subject === subject).map((s) => fullSet(s.id));
    const extra = fullSet(`ubt-extra-${subject}`);
    return h('div', { class: 'card subject-card' },
      h('div', { class: 'subject-head' }, h('h2', null, SUBJECTS[subject]), h('span', { class: 'pill' }, subject === 'kz' ? 'міндетті пән' : 'бейіндік пән')),
      h('p', { class: 'muted' }, desc),
      sets.map((s) => setRow(s)),
      extra ? setRow(extra, { exam: false }) : null);
  };
  page(h('section', { class: 'container' },
    h('div', { class: 'page-head' }, h('div', null, h('div', { class: 'eyebrow' }, only ? `ҰБТ · ${SUBJECTS[only]}` : 'Ұлттық бірыңғай тестілеу'), h('h1', null, 'ҰБТ-ға дайындық'))),
    h('div', { class: 'alert alert-info' }, '«Жаттығу» режимінде әр сұрақтан кейін дұрыс жауап пен түсіндірмені көресіз. «Сынақ тест» — таймермен, кеңессіз. Екеуінің де нәтижесі мұғалімге жіберіледі.'),
    h('div', { class: only ? '' : 'grid-2' },
      only === 'world' ? null : block('kz', 'ҰТО спецификациясы (2026): 20 тапсырма — 10 бір жауапты және 2 контекст (әрқайсысында 5 тапсырма: құжаттағы тарих, тарихи тұлға). Әр тапсырма — 1 ұпай, 40 минут.'),
      only === 'kz' ? null : block('world', 'ҰТО спецификациясы (2026): 40 тапсырма — 25 бір жауапты, 1 контекст бойынша 5 тапсырма (1 ұпайдан), 5 бірнеше жауапты және 5 сәйкестендіру (2 ұпайдан). Барлығы 50 ұпай, 80 минут.')),
    specCard(only),
    h('a', { href: only ? `#/critical/${only}` : '#/critical', class: 'card banner-link' }, h('span', { class: 'feature-icon' }, '🧭'),
      h('div', null, h('h3', null, 'Сыни ойлау тапсырмалары'), h('p', { class: 'muted' }, 'ҰБТ-дағы контекстік тапсырмаларға дайындық: дерекпен жұмыс, хронология, себеп-салдар, факт пен пікір.')))));
}

function criticalPage(only) {
  const types = [['📜', 'Дерекпен жұмыс', 'Тарихи мәтінді оқып, қай кезең, қай мемлекет туралы екенін анықтау.'], ['⏳', 'Хронология', 'Оқиғаларды ретімен орналастыру.'], ['🔗', 'Сәйкестендіру', 'Тұлға мен еңбекті, мемлекет пен астананы байланыстыру.'], ['⚖️', 'Факт пен пікір', 'Дәлелденетін мәлімет пен бағалауды ажырату.'], ['🔍', 'Себеп-салдар', 'Оқиғаның себебін оның салдарынан ажырату.']];
  page(h('section', { class: 'container' },
    h('div', { class: 'page-head' }, h('div', null, h('div', { class: 'eyebrow' }, only ? `Сыни ойлау · ${SUBJECTS[only]}` : 'ҰБТ · Контекстік тапсырмалар'), h('h1', null, 'Сыни ойлау тапсырмалары'))),
    h('div', { class: 'type-grid' }, types.map(([i, t, d]) => h('div', { class: 'type-card' }, h('span', null, i), h('b', null, t), h('p', { class: 'muted small' }, d)))),
    h('div', { class: only ? '' : 'grid-2' }, CRITICAL_SETS.filter((s) => !only || s.subject === only).map((s) => h('div', { class: 'card' }, h('h2', null, SUBJECTS[s.subject]), setRow(fullSet(s.id)))))));
}

function schoolPage(subjectParam, kindParam) {
  if (subjectParam) state.schoolSubject = subjectParam;
  const subj = state.schoolSubject;
  const kinds = kindParam ? [kindParam] : ['bjb', 'tjb'];
  const base = (k) => `#/school/${k}${kindParam ? '/' + kindParam : ''}`;
  if (!GRADES[subj].includes(state.schoolGrade)) state.schoolGrade = GRADES[subj][GRADES[subj].length - 1];
  const grade = state.schoolGrade;
  const isTeacher = state.user?.role === 'teacher';
  const rerender = () => schoolPage(subj, kindParam);
  const termCard = (term) => h('div', { class: 'card term-card' },
    h('h3', null, `${term}-тоқсан`),
    kinds.map((kind) => {
      const id = schoolSetId(subj, grade, term, kind);
      const set = fullSet(id);
      return h('div', { class: 'term-row' },
        h('span', { class: `pill pill-${kind}` }, KINDS[kind]),
        set
          ? h('div', { class: 'term-body' },
            h('span', { class: 'small' }, set.topic || `${set.questions.length} сұрақ`, h('span', { class: 'muted' }, ` · ${set.questions.length} сұрақ`)),
            h('span', { class: 'set-actions' },
              h('a', { class: 'btn btn-ghost btn-sm', href: `#/test/${encodeURIComponent(id)}/practice` }, 'Жаттығу'),
              h('a', { class: 'btn btn-primary btn-sm', href: `#/test/${encodeURIComponent(id)}/exam` }, 'Тапсыру')))
          : h('div', { class: 'term-body' }, h('span', { class: 'muted small' }, 'Әзірге тапсырма жоқ'),
            isTeacher ? h('a', { class: 'btn btn-ghost btn-sm', href: `#/cabinet/questions?subject=${subj}&grade=${grade}&term=${term}&kind=${kind}` }, '+ Сұрақ қосу') : null));
    }));
  page(h('section', { class: 'container' },
    h('div', { class: 'page-head' }, h('div', null, h('div', { class: 'eyebrow' }, `Жиынтық бағалау · ${SUBJECTS[subj]}`), h('h1', null, kindParam ? (kindParam === 'bjb' ? 'БЖБ — бөлім бойынша жиынтық бағалау' : 'ТЖБ — тоқсан бойынша жиынтық бағалау') : 'БЖБ / ТЖБ'))),
    h('div', { class: 'toolbar' },
      h('div', { class: 'segmented' }, Object.entries(SUBJECTS).map(([k, t]) => h('a', { href: base(k), class: subj === k ? 'active' : '' }, t))),
      h('div', { class: 'chips' }, GRADES[subj].map((g) => h('button', { class: 'chip' + (g === grade ? ' active' : ''), onclick: () => { state.schoolGrade = g; rerender(); } }, `${g}-сынып`)))),
    h('div', { class: 'term-grid' }, [1, 2, 3, 4].map(termCard)),
    h('p', { class: 'muted small' }, 'БЖБ — бөлім бойынша жиынтық бағалау, ТЖБ — тоқсан бойынша жиынтық бағалау. Бос бөлімдерді мұғалімдер «Мұғалім кабинеті → Сұрақтар» арқылы толықтырады.')));
}

function trialPage() {
  const all = [...UBT_SETS, ...CRITICAL_SETS].map((s) => fullSet(s.id));
  page(h('section', { class: 'container' },
    h('div', { class: 'page-head' }, h('div', null, h('div', { class: 'eyebrow' }, 'Емтихан жағдайында'), h('h1', null, 'Сынақ тест'))),
    h('div', { class: 'card rules' },
      h('h2', null, 'Ережелер'),
      h('ul', null,
        h('li', null, 'Тест уақыты шектеулі: таймер жоғарғы бұрышта тұрады, уақыт біткенде тест автоматты түрде тапсырылады.'),
        h('li', null, 'Тест барысында дұрыс жауап көрсетілмейді. Талдау соңында шығады.'),
        h('li', null, 'Бетті жаңартсаңыз, жауаптарыңыз сақталады, ал таймер тоқтамайды.'),
        h('li', null, 'Нәтижеңіз мұғалім кабинетіне автоматты түрде жіберіледі.'))),
    h('div', { class: 'card' }, h('h2', null, 'Тестті таңдаңыз'), all.map((s) => setRow(s, { practice: false })))));
}

// ───────── Тест ─────────
function testPage(setId, mode) {
  if (!requireLogin()) return;
  const set = fullSet(setId);
  if (!set) return notFound();
  if (set.essay) mode = 'exam'; // эссені тек бір режимде жазады
  if (set.methods) mode = 'practice'; // әдіс кестесі таймерсіз толтырылады
  state.dispose = runTest(view, {
    set, mode, user: state.user,
    onSubmit: async (draft) => {
      const id = await state.store.saveResult(JSON.parse(JSON.stringify(draft)));
      toast('Нәтиже сақталды ✓', 'success');
      location.hash = `#/result/${id}`;
    },
  });
}

// ───────── Олимпиада ─────────
const ESSAY_TIPS = [
  ['Тезис', 'Әр сұраққа жауапты негізгі ойдан бастаңыз: «Бұл кезеңнің басты ерекшелігі — …».'],
  ['Дәлел', 'Ойыңызды нақты фактілермен бекітіңіз: даталар, тұлғалар, сандар, құжаттар, ұғымдар (1-критерий, 3 ұпай).'],
  ['Себеп пен салдар', '«Неге болды?» және «Неге әкелді?» сұрақтарына жауап беріп, оқиғаларды хронологиялық ретпен байланыстырыңыз (2-критерий, 3 ұпай).'],
  ['Көзқарастар', 'Кеңестік ресми бағаны тәуелсіздік кезеңіндегі тарихшылардың пікірімен салыстырыңыз: қай тұсы келіседі, қай тұсы қайшы? (3-критерий, 4 ұпай)'],
  ['Өз ұстанымыңыз', '«Менің ойымша…» деп, дәлелге сүйеніп қорытынды жасаңыз. Дәлелсіз пікір ұпай бермейді.'],
];

function olympiadPage() {
  const isTeacher = state.user?.role === 'teacher';
  const head = (grade, eyebrow, title) => h('div', { class: 'olymp-head' }, h('span', { class: 'grade-badge' }, grade, h('small', null, 'сынып')),
    h('div', null, h('div', { class: 'eyebrow' }, eyebrow), h('h2', null, title)));
  const essayCard = (s) => h('div', { class: 'card olymp-card' },
    head(s.grade, s.stage, s.roundLabel),
    h('p', { class: 'olymp-topic' }, h('span', { class: 'muted small' }, 'Тақырып'), h('b', null, s.topic)),
    h('ol', { class: 'olymp-qs' }, s.questions.map((q) => h('li', null, q.q))),
    h('p', { class: 'muted small' }, s.intro),
    h('details', { class: 'rubric' }, h('summary', null, 'Бағалау критерийлері (әр сұраққа 10 ұпай)'),
      h('table', { class: 'table' }, h('tbody', null, ESSAY_CRITERIA.map((c, i) => h('tr', null, h('td', null, `${i + 1}.`), h('td', null, c.t), h('td', { class: 'nowrap' }, h('b', null, `${c.max} ұпай`))))))),
    h('details', { class: 'rubric' }, h('summary', null, '💡 Эссені қалай құрастыру керек?'),
      h('ol', { class: 'tips' }, ESSAY_TIPS.map(([t, d]) => h('li', null, h('b', null, t + '. '), d)))),
    h('div', { class: 'olymp-foot' },
      h('span', { class: 'muted small' }, `${s.questions.length} сұрақ · ${maxPoints(s.questions)} ұпай · ${s.minutes / 60} сағат · мұғалім бағалайды`),
      h('a', { class: 'btn btn-primary', href: `#/test/${encodeURIComponent(s.id)}/exam` }, isTeacher ? 'Тапсырманы көру' : 'Жазуды бастау')));
  const testCard = (s, ready) => h('div', { class: 'card olymp-card' + (ready ? '' : ' is-locked') },
    head(s.grade, s.stage, s.roundLabel),
    h('p', { class: 'muted' }, 'Бес нұсқадан бір дұрыс жауапты таңдау. Жаттығу режимінде әр жауаптан кейін түсіндірме шығады.'),
    ready
      ? h('div', { class: 'olymp-foot' },
        h('span', { class: 'muted small' }, `${s.questions.length} тапсырма · ${maxPoints(s.questions)} ұпай · ${s.minutes} мин`),
        h('span', { class: 'set-actions' },
          h('a', { class: 'btn btn-ghost btn-sm', href: `#/test/${encodeURIComponent(s.id)}/practice` }, 'Жаттығу'),
          h('a', { class: 'btn btn-primary btn-sm', href: `#/test/${encodeURIComponent(s.id)}/exam` }, 'Сынақ тест')))
      : h('div', { class: 'alert alert-info' }, '🔒 Жауап кілті күтілуде. Кілт қосылған соң тест ашылады.'));
  const essays = OLYMPIAD_SETS.filter((s) => s.essay);
  const tests = [...OLYMPIAD_SETS.filter((s) => !s.essay).map((s) => [s, true]), ...OLYMPIAD_PENDING.map((s) => [s, false])].sort((a, b) => a[0].grade - b[0].grade);
  page(h('section', { class: 'container' },
    h('div', { class: 'page-head' }, h('div', null, h('div', { class: 'eyebrow' }, 'Қазақстан тарихы · Республикалық олимпиада'), h('h1', null, 'Олимпиадаға дайындық'))),
    h('div', { class: 'alert alert-info' }, 'Олимпиада екі турдан тұрады: 1-тур — жазбаша жұмыс (тарихи эссе), 2-тур — тест. Эссені мұғалім критерийлер бойынша бағалайды, тест автоматты тексеріледі. Барлық нәтиже мұғалім кабинетіне түседі.'),
    h('h2', { class: 'section-title' }, '1-тур · Жазбаша жұмыс'),
    essays.map(essayCard),
    h('h2', { class: 'section-title' }, '2-тур · Тест'),
    h('div', { class: 'grid-2' }, tests.map(([s, ready]) => testCard(s, ready)))));
}

// ───────── Хронология: 100 дата ─────────
function chronologyPage() {
  let query = '';
  const list = h('div', { class: 'chrono' });
  const countEl = h('span', { class: 'muted small' });
  const draw = () => {
    const q = query.trim().toLowerCase();
    const rows = CHRONOLOGY.filter((x) => !q || x.event.toLowerCase().includes(q) || x.date.toLowerCase().includes(q));
    countEl.textContent = q ? `Табылды: ${rows.length}` : `Барлығы: ${rows.length} дата`;
    clear(list);
    for (const era of ERAS) {
      const part = rows.filter((x) => x.era === era.id);
      if (!part.length) continue;
      list.appendChild(h('div', { class: 'card era' }, h('h3', null, era.title),
        h('ol', { class: 'timeline' }, part.map((x) => h('li', null, h('span', { class: 't-num' }, x.n), h('b', { class: 't-date' }, x.date), h('span', { class: 't-event' }, x.event))))));
    }
    if (!list.firstChild) list.appendChild(h('p', { class: 'empty' }, 'Ештеңе табылмады.'));
  };
  page(h('section', { class: 'container' },
    h('div', { class: 'page-head' }, h('div', null, h('div', { class: 'eyebrow' }, 'Қазақстан тарихы · ҰБТ мен олимпиадаға дайындық'), h('h1', null, '100 маңызды дата'))),
    h('div', { class: 'card' }, h('h2', null, 'Даталарды жаттау'),
      h('p', { class: 'muted' }, 'Әр жиынтықта: «Қай уақыт?» (10 сұрақ), хронологиялық реттеу (2) және сәйкестендіру (2).'),
      CHRONO_SETS.map((s) => setRow(fullSet(s.id)))),
    h('div', { class: 'toolbar' },
      h('input', { type: 'search', class: 'search', placeholder: 'Оқиға немесе жыл бойынша іздеу (мысалы: 1916, Абылай)', 'aria-label': 'Іздеу', oninput: (e) => { query = e.target.value; draw(); } }),
      countEl),
    list));
  draw();
}

// ───────── Нәтиже ─────────
async function resultPage(id) {
  if (!requireLogin()) return;
  page(h('div', { class: 'loading' }, 'Жүктелуде…'));
  let r;
  try { r = await state.store.getResult(id); } catch (e) { return page(h('section', { class: 'container' }, h('div', { class: 'alert alert-error' }, e.message))); }
  const isTeacher = state.user.role === 'teacher';
  const wait = isPending(r);
  const items = r.items || [];
  const manual = (it) => it.type === 'essay' || it.type === 'table';
  const hasEssay = items.some(manual);
  const p = pct(r.score, r.max);
  // Мұғалімнің бағалау жобасы: әр эссе үшін критерий ұпайлары мен пікір
  // Жауап берілмеген эссеге бірден 0 қойылады — мұғалім тек жазылғанын бағалайды
  const blank = (it) => !it.given || it.given.startsWith('— (жауап');
  const marks = items.map((it) => (manual(it) ? { m: (it.marks || (it.criteria || []).map(() => (blank(it) ? 0 : null))).slice(), comment: it.comment || '' } : null));
  const totalEl = h('b');
  const autoPoints = items.reduce((s, it) => s + (manual(it) ? 0 : it.points || 0), 0);
  const draftScore = () => autoPoints + marks.reduce((s, g) => s + (g ? g.m.reduce((a, v) => a + (v || 0), 0) : 0), 0);
  const showTotal = () => { totalEl.textContent = `${draftScore()} / ${r.max}`; };

  let onlyWrong = false;
  const list = h('div', { class: 'review' });
  const essayItem = (it, i) => {
    const g = marks[i];
    const graded = Array.isArray(it.marks);
    return h('div', { class: `review-item essay-item ${graded ? (it.points >= it.max * 0.6 ? 'ok' : it.points ? 'part' : 'bad') : 'wait'}` },
      h('div', { class: 'review-top' }, h('span', { class: 'q-num' }, it.type === 'table' ? `Әдіс: ${it.table?.method || ''}` : `${it.n}-сұрақ · эссе`), h('span', { class: `badge ${graded ? '' : 'pending'}` }, graded ? `${it.points}/${it.max}` : '⏳ бағалануда')),
      h('p', { class: 'q-text' }, it.q),
      it.type === 'table' && it.table ? tableView(it.table) : h('div', { class: 'essay-text' }, it.given),
      isTeacher
        ? h('div', { class: 'grade-box' },
          (it.criteria || []).map((c, k) => h('label', { class: 'grade-row' }, h('span', null, `${k + 1}. ${c.t}`),
            h('select', { 'aria-label': `${it.n}-сұрақ, ${k + 1}-критерий`, onchange: (e) => { g.m[k] = e.target.value === '' ? null : Number(e.target.value); showTotal(); } },
              h('option', { value: '' }, '—'), Array.from({ length: c.max + 1 }, (_, v) => h('option', { value: String(v), selected: g.m[k] === v }, `${v} / ${c.max}`))))),
          h('label', { class: 'field' }, h('span', null, 'Пікір (оқушыға көрінеді)'),
            h('textarea', { rows: 2, maxlength: 1000, oninput: (e) => { g.comment = e.target.value; } }, g.comment)))
        : graded ? h('ul', { class: 'marks' }, (it.criteria || []).map((c, k) => h('li', null, h('span', null, c.t), h('b', null, `${it.marks[k]} / ${c.max}`)))) : null,
      !isTeacher && it.comment ? h('p', { class: 'explain' }, '👩‍🏫 Мұғалім пікірі: ', it.comment) : null);
  };
  const drawList = () => {
    clear(list);
    items.forEach((it, i) => {
      if (manual(it)) { list.appendChild(essayItem(it, i)); return; }
      if (onlyWrong && it.points === it.max) return;
      const st = it.points === it.max ? 'ok' : it.points ? 'part' : 'bad';
      list.appendChild(h('div', { class: `review-item ${st}` },
        h('div', { class: 'review-top' }, h('span', { class: 'q-num' }, `${it.n}-сұрақ`), h('span', { class: `badge ${st}` }, `${it.points}/${it.max}`)),
        it.source ? h('details', { class: 'source-mini' }, h('summary', null, '📜 Дерек мәтіні'), h('p', null, it.source)) : null,
        h('p', { class: 'q-text' }, it.q),
        h('div', { class: 'answers' },
          h('div', null, h('span', { class: 'muted small' }, 'Берілген жауап'), h('div', null, it.given)),
          h('div', null, h('span', { class: 'muted small' }, 'Дұрыс жауап'), h('div', null, it.correct))),
        it.explain ? h('p', { class: 'explain' }, '💡 ', it.explain) : null));
    });
    if (!list.firstChild) list.appendChild(h('p', { class: 'empty' }, 'Қате жауап жоқ. Тамаша нәтиже! 🎉'));
  };

  async function saveGrades(btn) {
    if (marks.some((g) => g && g.m.some((v) => v == null))) return toast('Барлық жұмыстың барлық критерийіне ұпай қойыңыз.', 'error');
    const next = items.map((it, i) => (manual(it)
      ? { ...it, marks: marks[i].m, points: marks[i].m.reduce((a, v) => a + v, 0), comment: marks[i].comment.trim() }
      : it));
    const score = draftScore();
    btn.disabled = true;
    try {
      await state.store.gradeResult(r.id, { items: JSON.parse(JSON.stringify(next)), score, percent: pct(score, r.max) });
      toast('Бағалау сақталды ✓', 'success');
      resultPage(id);
    } catch (e) { btn.disabled = false; toast(e.message, 'error'); }
  }

  const verdict = wait
    ? (isTeacher ? 'Бұл жұмыс бағалауды күтуде. Төменде жұмысты критерийлер бойынша бағалап, «Бағалауды сақтау» батырмасын басыңыз.' : 'Жұмысыңыз мұғалімге жіберілді. Мұғалім критерийлер бойынша бағалағаннан кейін ұпайыңыз осы бетте көрінеді.')
    : hasEssay ? 'Жұмыс бағаланды. Критерий ұпайлары мен мұғалімнің пікірі төменде берілген.'
    : p >= 85 ? 'Өте жақсы! Білімің берік.' : p >= 60 ? 'Жақсы нәтиже. Қателерді талдап, қайталап көр.' : 'Тақырыпты қайталау керек. Төмендегі түсіндірмелерді мұқият оқы.';
  page(h('section', { class: 'container narrow' },
    h('a', { href: isTeacher ? '#/cabinet/results' : '#/cabinet', class: 'back' }, '← Кабинетке оралу'),
    h('div', { class: 'card result-hero' },
      wait ? h('div', { class: 'ring ring-wait' }, h('b', null, '⏳')) : h('div', { class: `ring ${levelClass(p)}`, style: `--p:${p}` }, h('b', null, p + '%')),
      h('div', null,
        isTeacher ? h('div', { class: 'eyebrow' }, `${r.name} · ${r.className || ''}`) : null,
        h('h1', null, r.title),
        h('p', { class: 'muted' }, `${testKindLabel(r)} · ${MODE_LABEL[r.mode] || ''} · ${fmtDate(r.createdAt)} · уақыты ${fmtDuration(r.durationSec)}`),
        h('div', { class: 'score' }, h('b', null, wait ? '—' : r.score), ` / ${r.max} ұпай`),
        h('p', null, verdict),
        !isTeacher && r.setId ? h('a', { class: 'btn btn-ghost btn-sm', href: `#/test/${encodeURIComponent(r.setId)}/${r.mode}` }, '↻ Қайта тапсыру') : null)),
    h('div', { class: 'review-head' }, h('h2', null, hasEssay ? 'Жұмысты талдау' : 'Жауаптарды талдау'),
      hasEssay ? null : h('label', { class: 'switch' }, h('input', { type: 'checkbox', onchange: (e) => { onlyWrong = e.target.checked; drawList(); } }), ' Тек қателерді көрсету')),
    list,
    isTeacher && hasEssay
      ? h('div', { class: 'grade-bar' }, h('span', null, 'Жалпы ұпай: ', totalEl),
        h('button', { class: 'btn btn-gold', onclick: (e) => saveGrades(e.currentTarget) }, wait ? 'Бағалауды сақтау' : 'Бағалауды жаңарту'))
      : null));
  drawList(); showTotal();
}

// Оқушы толтырған әдіс кестесі (нәтиже бетінде)
function tableView(t) {
  const fields = (list) => list.filter((f) => f.text).map((f) => h('div', { class: 'tv-field' }, h('span', { class: 'muted small' }, f.label), h('div', null, f.text)));
  const hasLabels = t.rows.some((r) => !/^\d+$/.test(r.label));
  const head = hasLabels ? t.columns : ['№', ...t.columns];
  return h('div', { class: 'table-view' },
    fields(t.pre),
    h('div', { class: 'table-wrap' }, h('table', { class: 'table method-table' },
      h('thead', null, h('tr', null, head.map((c) => h('th', null, c)))),
      h('tbody', null, t.rows.map((r) => h('tr', null, h('th', { scope: 'row', class: 'row-label' }, r.label), r.cells.map((c) => h('td', null, c || h('span', { class: 'muted' }, '—')))))))),
    fields(t.post),
    t.reflect ? h('div', { class: 'tv-field tv-reflect' }, h('span', { class: 'muted small' }, t.reflect.label), h('div', null, t.reflect.text || '— (жауап берілмеген)')) : null);
}

// ───────── Кабинет ─────────
async function cabinetPage(tab, params) {
  if (!requireLogin()) return;
  if (state.user.role === 'teacher') {
    const box = h('section', { class: 'container' });
    page(box);
    return renderTeacher(box, { store: state.store, user: state.user, tab: tab || 'results', params, onQuestionsChanged: loadExtra });
  }
  page(h('div', { class: 'loading' }, 'Жүктелуде…'));
  let results = [];
  try { results = await state.store.myResults(); } catch (e) { return page(h('section', { class: 'container' }, h('div', { class: 'alert alert-error' }, e.message))); }
  const avg = avgPct;
  const done = results.filter((r) => !isPending(r));
  const bySubject = Object.keys(SUBJECTS).map((k) => [k, results.filter((r) => r.subject === k)]);
  page(h('section', { class: 'container' },
    h('div', { class: 'page-head' },
      h('div', null, h('div', { class: 'eyebrow' }, `Оқушы · ${state.user.className}`), h('h1', null, state.user.name),
        h('a', { class: 'small', href: '#/join' }, 'Сыныпты ауыстыру (жаңа код)')),
      h('div', { class: 'stat-row' },
        h('div', { class: 'stat' }, h('b', null, results.length), h('span', null, 'тапсырылған тест')),
        h('div', { class: 'stat' }, h('b', null, avg(results) == null ? '—' : avg(results) + '%'), h('span', null, 'орташа нәтиже')),
        h('div', { class: 'stat' }, h('b', null, done.length ? Math.max(...done.map((r) => pct(r.score, r.max))) + '%' : '—'), h('span', null, 'ең жақсы')))),
    h('div', { class: 'grid-2' }, bySubject.map(([k, rs]) => h('div', { class: 'card' },
      h('h3', null, SUBJECTS[k]),
      rs.length ? h('div', { class: 'spark', title: 'Соңғы нәтижелер (%)' }, rs.filter((r) => !isPending(r)).slice(0, 12).reverse().map((r) => { const p = pct(r.score, r.max); return h('span', { class: levelClass(p), style: `height:${Math.max(6, p)}%`, title: `${r.title}: ${p}%` }); })) : null,
      h('p', { class: 'muted' }, rs.length ? `${rs.length} тест · орташа ${avg(rs) ?? '—'}%` : 'Әзірге тест тапсырылмаған.')))),
    h('h2', null, 'Нәтижелер тарихы'),
    results.length
      ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null, ['Тест', 'Бөлім', 'Ұпай', '%', 'Уақыт', 'Күні'].map((t) => h('th', null, t)))),
        h('tbody', null, results.map((r) => { const p = pct(r.score, r.max); const wait = isPending(r); return h('tr', null,
          h('td', { class: 'td-title' }, h('a', { href: `#/result/${r.id}` }, r.title), h('div', { class: 'muted small' }, MODE_LABEL[r.mode] || '')),
          h('td', null, testKindLabel(r)), h('td', null, wait ? `—/${r.max}` : `${r.score}/${r.max}`),
          h('td', null, wait ? h('span', { class: 'badge pending' }, '⏳ бағалануда') : h('span', { class: `badge ${levelClass(p)}` }, p + '%')),
          h('td', null, fmtDuration(r.durationSec)), h('td', { class: 'nowrap' }, fmtDate(r.createdAt))); }))))
      : h('div', { class: 'card center' }, h('p', null, 'Сіз әлі тест тапсырған жоқсыз.'), h('a', { href: '#/ubt', class: 'btn btn-primary' }, 'ҰБТ-ға дайындықты бастау'))));
}

// ───────── Іске қосу ─────────
async function start() {
  const cfg = window.__FIREBASE_CONFIG__ || firebaseConfig;
  try {
    state.store = await createStore(cfg);
  } catch (e) {
    clear(view).appendChild(h('div', { class: 'container' }, h('div', { class: 'alert alert-error' }, 'Firebase-ке қосылу мүмкін болмады. Интернетті және js/firebase-config.js баптауын тексеріңіз. ', e.message)));
    return;
  }
  if (state.store.mode === 'demo') document.getElementById('demo-banner').hidden = false;
  state.store.onAuth(async (u) => {
    const changed = state.user === undefined || (state.user?.uid !== u?.uid);
    state.user = u;
    if (changed) { await loadExtra(); route(); } else renderNav();
  });
  window.addEventListener('hashchange', route);
}
start();
