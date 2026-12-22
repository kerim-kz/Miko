// Толық сценарий: node tests/e2e.mjs <baseUrl> [firebase]
// firebase режимінде gstatic SDK жергілікті node_modules-тен беріледі, Auth/Firestore — emulator.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getSet } from '../../js/data/index.js';

const base = process.argv[2] || 'http://127.0.0.1:8765/';
const fb = process.argv[3] === 'firebase';
const shots = new URL('../shots/', import.meta.url);
mkdirSync(shots, { recursive: true });
const sdkDir = fileURLToPath(new URL('../node_modules/firebase/', import.meta.url));

const browser = await chromium.launch();
const errors = [];
async function newPage(width = 1280, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  if (!fb) await ctx.addInitScript(() => { window.__FIREBASE_CONFIG__ = {}; }); // демо режим
  if (fb) {
    await ctx.addInitScript(() => { window.__FIREBASE_CONFIG__ = { apiKey: 'demo-key', authDomain: 'demo-tarih.firebaseapp.com', projectId: 'demo-tarih', appId: 'demo', useEmulator: '127.0.0.1' }; });
    await ctx.route('https://www.gstatic.com/firebasejs/**', (route) => {
      const file = route.request().url().split('/').pop();
      route.fulfill({ status: 200, contentType: 'text/javascript', body: readFileSync(sdkDir + file) });
    });
  }
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', (d) => d.dismiss());
  return page;
}
const shot = (page, name) => page.screenshot({ path: fileURLToPath(new URL(name + (fb ? '-fb' : '') + '.png', shots)), fullPage: false });
const go = async (page, hash) => { await page.goto(base + hash); if (fb) await page.waitForTimeout(400); else await page.waitForLoadState('networkidle'); };
const confirmModal = async (page) => { await page.locator('.modal .btn-primary').click(); };

// Бетте кездейсоқ «null»/«undefined» мәтіні шықпауы керек
async function noJunk(page, where) {
  const t = await page.evaluate(() => document.querySelector('main, #view, body').innerText);
  const m = t.match(/.{0,30}\b(null|undefined|NaN|\[object Object\])\b.{0,30}/);
  assert.ok(!m, `${where}: артық мәтін — ${m && m[0]}`);
}

async function register(page, { role = 'student', name, classCode, login, password = 'secret123', code }) {
  await go(page, '#/register' + (role === 'teacher' ? '?role=teacher' : ''));
  await page.fill('input[name=name]', name);
  if (classCode != null) await page.fill('input[name=classCode]', classCode);
  await page.fill('input[name=login]', login);
  await page.fill('input[name=password]', password);
  if (code != null) await page.fill('input[name=teacherCode]', code);
  await page.click('button[type=submit]');
}

// ── 1. Басты бет
const p1 = await newPage();
await go(p1, '');
await p1.waitForSelector('.hero');
assert.equal(await p1.locator('#demo-banner').isVisible(), !fb, 'демо баннер');
await shot(p1, '01-home');

// ── 1б. Бүйір мәзір
assert.match(await p1.textContent('#sidebar'), /Қазақстан тарихы[\s\S]*ҰБТ[\s\S]*БЖБ[\s\S]*ТЖБ[\s\S]*Сыни ойлау[\s\S]*Дүниежүзі тарихы/);
await p1.click('#sidebar a[href="#/school/world/tjb"]');
await p1.waitForSelector('text=ТЖБ — тоқсан бойынша жиынтық бағалау');
assert.equal(await p1.locator('.pill-bjb').count(), 0, 'тек ТЖБ көрсетілуі керек');
assert.ok(await p1.locator('#sidebar a.active[href="#/school/world/tjb"]').count());
await shot(p1, '01b-sidebar');
assert.ok(await p1.locator('#sidebar a[href="#/olympiad"]').count() && await p1.locator('#sidebar a[href="#/chronology"]').count(), 'мәзірде олимпиада мен 100 дата');
// Хронология: 100 дата, іздеу
await p1.click('#sidebar a[href="#/chronology"]');
await p1.waitForSelector('.timeline');
assert.equal(await p1.locator('.timeline li').count(), 100);
await p1.fill('input.search', 'Абылай');
assert.equal(await p1.locator('.timeline li').count(), 1);
assert.match(await p1.textContent('.timeline'), /1771–1781/);
await p1.fill('input.search', '');
await shot(p1, '10-chronology');
await p1.click('#sidebar a[href="#/ubt/kz"]');
await p1.waitForSelector('.subject-card');
assert.equal(await p1.locator('.subject-card').count(), 1, 'тек Қазақстан тарихы');
assert.match(await p1.textContent('.spec-table'), /Бір дұрыс жауапты\s*10/);

// ── 1в. Ойлау әдістері беті
await go(p1, '#/methods');
await p1.waitForSelector('.method-card');
assert.equal(await p1.locator('.method-card').count(), 30);
assert.match(await p1.textContent('.level-grid'), /7–9-сыныптар/);
await shot(p1, '15-methods');
await noJunk(p1, 'әдістер беті');

const logout = async (page) => { await page.click('text=Шығу'); await page.waitForSelector('.hero'); };

// ── 2. Мұғалім: қате код → тіркелмейді; дұрыс кодпен тіркеліп, сынып ашады
const pT = fb ? await newPage() : p1;
await register(pT, { role: 'teacher', name: 'Серікқызы Гүлнар', login: 'gulnar', code: 'qate' });
await pT.waitForSelector('.alert-error:not([hidden])');
assert.match(await pT.textContent('.alert-error'), /код/i);
// Қате кодтан кейін сол логин бос қалуы керек (Firebase-те auth аккаунты өшіріледі)
await register(pT, { role: 'teacher', name: 'Серікқызы Гүлнар', login: 'gulnar', code: fb ? 'MEKTEP-2026' : 'DEMO' });
await pT.waitForSelector('text=Мұғалім кабинеті');
await pT.waitForSelector('text=Сізде әлі сынып жоқ');
await pT.click('#sidebar a[href="#/cabinet/classes"]');
await pT.waitForSelector('.class-form');
await pT.fill('.class-form input', '9 Ә');
await pT.click('.class-form button[type=submit]');
await pT.waitForSelector('.class-code');
const classCode = (await pT.textContent('.class-code')).trim();
assert.match(classCode, /^[A-HJKMNP-Z2-9]{6}$/, 'сынып коды пішімі: ' + classCode);
assert.match(await pT.textContent('.class-card'), /0 оқушы/);
await shot(pT, '16-teacher-classes');
await noJunk(pT, 'сыныптар');
if (!fb) await logout(pT);

// ── 3. Оқушы: логин валидациясы, қате сынып коды, дұрыс кодпен тіркелу
await register(p1, { name: 'Нұрланов Асқар', classCode, login: 'Асқар' });
await noJunk(p1, 'тіркелу');
await p1.waitForSelector('.alert-error:not([hidden])');
assert.match(await p1.textContent('.alert-error'), /латын/);
await register(p1, { name: 'Нұрланов Асқар', classCode: 'abc', login: 'asqar' });
await p1.waitForSelector('.alert-error:not([hidden])');
assert.match(await p1.textContent('.alert-error'), /6 таңба/);
await register(p1, { name: 'Нұрланов Асқар', classCode: 'ZZZZZZ', login: 'asqar' });
await p1.waitForSelector('.alert-error:not([hidden])');
assert.match(await p1.textContent('.alert-error'), /табылмады/);
// Қате кодтан кейін логин бос қалады; код кіші әріппен жазылса да қабылданады
await register(p1, { name: 'Нұрланов Асқар', classCode: classCode.toLowerCase(), login: 'asqar' });
await p1.waitForSelector('text=Оқушы · 9 Ә');
assert.ok(await p1.isVisible('.user-chip'));

// ── 4. Жаттығу режимі: дұрыс жауап → түсіндірме (жауап нұсқалары араластырылған, индексті деректен аламыз)
const kz1 = getSet('ubt-kz-1');
await go(p1, '#/test/ubt-kz-1/practice');
await p1.waitForSelector('.q-card');
await p1.locator('.option').nth(kz1.questions[0].answer).click();   // 1-сұрақ: «Қола дәуірі» — дұрыс
await p1.click('text=Тексеру');
await p1.waitForSelector('.feedback.ok');
await p1.locator('.option').nth((kz1.questions[0].answer + 1) % 4).click({ force: true }).catch(() => {});
assert.ok(await p1.isVisible('.feedback.ok'), 'тексерілген жауап өзгермеуі керек');
await shot(p1, '02-practice');
await p1.click('text=Келесі →');
await p1.locator('.option').nth((kz1.questions[1].answer + 1) % 4).click(); // 2-сұрақ: әдейі қате
await p1.click('text=Тексеру');
await p1.waitForSelector('.feedback.bad');
await p1.click('.runner-meta .btn-primary');
await p1.waitForSelector('.modal');
assert.match(await p1.textContent('.modal p'), /18 сұраққа жауап берілмеген/);
await confirmModal(p1);
await p1.waitForSelector('.result-hero');
assert.match(await p1.textContent('.score'), /1\s*\/\s*20/);
await shot(p1, '03-result');

// ── 5. Сынақ тест: таймер, бетті жаңартқанда жауап сақталады, multi/order/match
await go(p1, '#/test/crit-kz/exam');
await p1.waitForSelector('.timer');
assert.match(await p1.textContent('.timer'), /^(29|30):\d\d$/);
// 1-тапсырма (order): дұрыс рет [2,3,0,1]
for (const k of [2, 3, 0, 1]) await p1.locator('.option').nth(k).click();
await p1.click('text=Келесі →');
await p1.reload(); await p1.waitForSelector('.q-card');
assert.match(await p1.textContent('.q-num'), /^2 \//, 'ағымдағы сұрақ сақталды');
await p1.locator('.q-cell').nth(0).click();
assert.equal(await p1.locator('.option.chosen').count(), 4, 'жауап сақталды');
// 3-тапсырма (match): [1,2,0]
await p1.locator('.q-cell').nth(2).click();
const selects = p1.locator('.match select');
await selects.nth(0).selectOption('1'); await selects.nth(1).selectOption('2'); await selects.nth(2).selectOption('0');
// 9-тапсырма (multi): [0,2,3] — бір қате енгіземіз: 0,2 → 1 ұпай
await p1.locator('.q-cell').nth(8).click();
await p1.locator('.option').nth(0).click(); await p1.locator('.option').nth(2).click();
await shot(p1, '04-exam');
await p1.click('.runner-meta .btn-primary');
await confirmModal(p1);
await p1.waitForSelector('.result-hero');
assert.match(await p1.textContent('.score'), /4\s*\/\s*13/); // order 1 + match 2 + multi 1
await p1.check('.switch input');
assert.ok((await p1.locator('.review-item').count()) < 10);

// ── 5б. Олимпиада: 10-сынып тесті (жаттығу), 9-сынып 2-тур және 11-сынып жабық
await go(p1, '#/olympiad');
await p1.waitForSelector('.olymp-card');
assert.equal(await p1.locator('.olymp-card').count(), 6, 'дайындық жинағы (тест + эссе) + 4 ресми');
assert.equal(await p1.locator('.olymp-card.is-locked').count(), 1, '11-сынып кілт келгенше жабық');
await shot(p1, '11-olympiad');
await go(p1, '#/test/olymp-kz-10-r2/practice');
await p1.waitForSelector('.q-card');
assert.equal(await p1.locator('.option').count(), 5, 'бес нұсқа');
await p1.locator('.option').nth(0).click(); await p1.click('text=Тексеру');   // Геродот — A
await p1.waitForSelector('.feedback.ok');
await go(p1, '#/test/olymp-kz-11-r2/practice');
await p1.waitForSelector('text=Бет табылмады');
await go(p1, '#/test/olymp-kz-9-r2/practice');                         // 9-сынып 2-тур: ресми кілт
await p1.waitForSelector('.q-card');
await p1.locator('.option').nth(3).click(); await p1.click('text=Тексеру');   // 1-сұрақ — D
await p1.waitForSelector('.feedback.ok');

// ── 5в. Олимпиада эссесі: жазу → бетті жаңарту → тапсыру → «күтуде»
await go(p1, '#/test/olymp-kz-9-r1/practice'); // эссе әрқашан бір режимде (таймермен)
await p1.waitForSelector('.essay-input');
assert.ok(await p1.isVisible('.timer'));
assert.match(await p1.textContent('.q-card'), /1964–1985/);
await p1.fill('.essay-input', 'Экстенсивті модель: тың игеру жалғасты, өнеркәсіп шикізатқа бағытталды.\nМенің ойымша, бұл дағдарысқа әкелді.');
await p1.reload(); await p1.waitForSelector('.essay-input');
assert.match(await p1.inputValue('.essay-input'), /Менің ойымша/, 'эссе мәтіні сақталды');
assert.match(await p1.textContent('.essay-meta'), /^13 сөз/);
await p1.click('text=Келесі →');
await p1.fill('.essay-input', 'Әлеуметтік-саяси өмір: Қонаев басшылығы, номенклатура.');
await shot(p1, '12-essay');
await p1.click('.runner-meta .btn-primary');
assert.match(await p1.textContent('.modal p'), /3 сұраққа жауап берілмеген/);
await confirmModal(p1);
await p1.waitForSelector('.result-hero');
assert.match(await p1.textContent('.score'), /—\s*\/\s*50/);
assert.equal(await p1.locator('.ring-wait').count(), 1);
assert.match(await p1.textContent('.review'), /бағалануда/);

// ── 5г. Ойлау әдісі (SWOT): кестені толтыру → бетті жаңарту → тапсыру → «күтуде»
await go(p1, '#/test/method-1/exam'); // әдіс әрқашан таймерсіз
await p1.waitForSelector('.method-table');
assert.equal(await p1.locator('.timer').count(), 0);
assert.match(await p1.textContent('.method'), /Сенің деңгейің \(7–9-сыныптар\)/);
assert.equal(await p1.locator('.method-table tbody tr').count(), 2);
await p1.click('text=+ Жол қосу');
assert.equal(await p1.locator('.method-table tbody tr').count(), 3);
const cells = p1.locator('.method-table tbody textarea');
await cells.nth(0).fill('Үш жүздің бірігуі');
await cells.nth(1).fill('Ішкі алауыздық');
await cells.nth(3).fill('Моғолстанмен қақтығыс');
await p1.locator('.method > .field textarea').last().fill('Хандықтың құрылуына ішкі жағдай қолайлы болды, бірақ сыртқы қауіп туралы дерек жеткіліксіз.');
await p1.reload(); await p1.waitForSelector('.method-table');
assert.equal(await p1.locator('.method-table tbody tr').count(), 3, 'қосылған жол сақталды');
assert.equal(await p1.locator('.method-table tbody textarea').nth(1).inputValue(), 'Ішкі алауыздық', 'кесте мәтіні сақталды');
await p1.locator('.method-table .icon-btn').nth(2).click(); // бос үшінші жолды өшіру
assert.equal(await p1.locator('.method-table tbody tr').count(), 2);
await shot(p1, '17-method-fill');
await noJunk(p1, 'әдіс');
await p1.click('.runner-meta .btn-primary');
await confirmModal(p1);
await p1.waitForSelector('.result-hero');
assert.match(await p1.textContent('.score'), /—\s*\/\s*10/);
assert.match(await p1.textContent('.review'), /Ішкі алауыздық/);

// ── 6. Оқушы кабинеті
await go(p1, '#/cabinet');
await p1.waitForSelector('.table');
assert.equal(await p1.locator('.table tbody tr').count(), 4);
assert.match(await p1.textContent('.table'), /бағалануда/);
await shot(p1, '05-student-cabinet');
await noJunk(p1, 'оқушы кабинеті');
await logout(p1);

// ── 7. Мұғалім өз сыныбының нәтижелерін көреді және бағалайды
const p2 = fb ? pT : p1;
if (!fb) {
  await go(p2, '#/login');
  await p2.fill('input[name=login]', 'gulnar'); await p2.fill('input[name=password]', 'secret123');
  await p2.click('button[type=submit]');
}
await go(p2, '#/cabinet/results');
await p2.waitForSelector('.table');
assert.equal(await p2.locator('.table tbody tr').count(), 4, 'мұғалім оқушының 4 нәтижесін көреді');
assert.ok(await p2.isVisible('.stat-warn'), 'бағалауды күтетін жұмыс белгісі');
assert.match(await p2.textContent('.table'), /Нұрланов Асқар/);
await shot(p2, '06-teacher-results');
await noJunk(p2, 'мұғалім нәтижелері');
// сынып бойынша сүзгі
await p2.locator('.filters select').first().selectOption({ label: '9 Ә' });
assert.equal(await p2.locator('.table tbody tr').count(), 4);
// нәтиже талдауы
await p2.locator('.table tbody tr a').first().click();
await p2.waitForSelector('.result-hero');
assert.match(await p2.textContent('.result-hero .eyebrow'), /Нұрланов Асқар/);
// эссені бағалау
await go(p2, '#/cabinet/results');
await p2.click('.stat-warn');
await p2.waitForFunction(() => document.querySelectorAll('.table tbody tr').length === 2, null, { timeout: 5000 }); // тек бағалауды күтетіндер
await p2.locator('.table tbody tr', { hasText: 'Олимпиада, 1-тур' }).locator('a.badge.pending').click();
await p2.waitForSelector('.grade-box');
assert.equal(await p2.locator('.grade-box').count(), 5);
await p2.click('.grade-bar .btn');                      // бәрі толмаған → қате
await p2.waitForSelector('.toast-error');
const marksPlan = [[3, 2, 3], [2, 2, 1], [0, 0, 0], [0, 0, 0], [0, 0, 0]]; // = 8 + 5 = 13
for (const [i, ms] of marksPlan.entries()) for (const [k, v] of ms.entries()) await p2.locator('.grade-box').nth(i).locator('select').nth(k).selectOption(String(v));
await p2.locator('.grade-box textarea').first().fill('Дәлелдер жақсы, тарихшылардың пікірін көбірек келтіріңіз.');
assert.match(await p2.textContent('.grade-bar'), /13 \/ 50/);
await shot(p2, '13-teacher-grading');
await p2.click('.grade-bar .btn');
await p2.waitForSelector('.ring:not(.ring-wait)');
assert.match(await p2.textContent('.score'), /13\s*\/\s*50/);
// әдіс кестесін бағалау
await go(p2, '#/cabinet/results?status=pending');
await p2.waitForFunction(() => document.querySelectorAll('.table tbody tr').length === 1, null, { timeout: 5000 });
await p2.click('a.badge.pending');
await p2.waitForSelector('.table-view');
assert.match(await p2.textContent('.table-view'), /Үш жүздің бірігуі/);
assert.match(await p2.textContent('.table-view'), /дерек жеткіліксіз/);
assert.equal(await p2.locator('.grade-box select').count(), 4);
for (const [k, v] of [3, 2, 2, 1].entries()) await p2.locator('.grade-box select').nth(k).selectOption(String(v));
await p2.locator('.grade-box textarea').fill('Сыртқы қауіптерді дерекпен толықтыр.');
assert.match(await p2.textContent('.grade-bar'), /8 \/ 10/);
await shot(p2, '18-teacher-method-grading');
await noJunk(p2, 'әдісті бағалау');
await p2.click('.grade-bar .btn');
await p2.waitForSelector('.ring:not(.ring-wait)');
assert.match(await p2.textContent('.score'), /8\s*\/\s*10/);
// оқушылар және сыныптар
await go(p2, '#/cabinet/students');
await p2.waitForSelector('.table');
assert.match(await p2.textContent('.table'), /asqar/);
await go(p2, '#/cabinet/classes');
await p2.waitForSelector('.class-card');
assert.match(await p2.textContent('.class-card'), /1 оқушы/);

// ── 8. Сұрақ қосу + XSS тексеру
await go(p2, '#/cabinet/questions?subject=kz&grade=9&term=2&kind=bjb');
await p2.waitForSelector('.q-form');
assert.match(await p2.textContent('.q-form'), /9-сынып · 2-тоқсан · БЖБ/);
const xss = '<img src=x onerror="window.__xss=1"> Алаш партиясы қай жылы құрылды?';
await p2.fill('.q-form textarea >> nth=1', xss);
const opts = p2.locator('.opt-edit input[type=text]');
for (const [i, t] of ['1905', '1917', '1920', '1925'].entries()) await opts.nth(i).fill(t);
await p2.locator('.opt-edit input[type=radio]').nth(1).check();
await p2.click('text=Сұрақты сақтау');
await p2.waitForSelector('.q-item');
assert.equal(await p2.evaluate(() => window.__xss), undefined, 'XSS орындалмауы керек');
await shot(p2, '07-teacher-questions');
await go(p2, '#/school');
await p2.locator('.chip', { hasText: '9-сынып' }).click();
const bjb2 = p2.locator('.term-card').nth(1).locator('.term-row').first();
assert.match(await bjb2.textContent(), /1 сұрақ/);
await shot(p2, '08-school');
await logout(p2);

// ── 8б. Екінші мұғалім бөтен сыныптың оқушысы мен нәтижесін көрмейді
await register(p2, { role: 'teacher', name: 'Бекова Айгүл', login: 'aigul', code: fb ? 'MEKTEP-2026' : 'DEMO' });
await p2.waitForSelector('text=Сізде әлі сынып жоқ');
assert.equal(await p2.locator('.stat b').first().textContent(), '0', '0 оқушы');
assert.doesNotMatch(await p2.textContent('main'), /Нұрланов Асқар/);
await go(p2, '#/cabinet/students');
await p2.waitForSelector('text=Әзірге тіркелген оқушы жоқ.');
await logout(p2);

// ── 9. Оқушы мұғалім қосқан сұрақты тапсырады, бағаланған жұмыстарын көреді
const p3 = fb ? await newPage() : p2;
await go(p3, '#/login');
await p3.fill('input[name=login]', 'asqar'); await p3.fill('input[name=password]', 'wrongpass');
await p3.click('button[type=submit]');
await p3.waitForSelector('.alert-error:not([hidden])');
await p3.fill('input[name=password]', 'secret123');
await p3.click('button[type=submit]');
await p3.waitForSelector('text=Оқушы · 9 Ә');
await go(p3, '#/test/kz-9-2-bjb/practice');
await p3.waitForSelector('.q-card');
assert.match(await p3.textContent('.q-text'), /<img src=x/);
assert.equal(await p3.evaluate(() => window.__xss), undefined);
await p3.locator('.option').nth(1).click(); await p3.click('text=Тексеру');
await p3.waitForSelector('.feedback.ok');
// Оқушы бағаланған эссе мен кестені көреді
await go(p3, '#/cabinet');
await p3.waitForSelector('.table');
assert.doesNotMatch(await p3.textContent('.table'), /бағалануда/);
await p3.locator('.table a', { hasText: 'Олимпиада, 1-тур' }).click();
await p3.waitForSelector('.marks');
assert.match(await p3.textContent('.score'), /13\s*\/\s*50/);
assert.match(await p3.textContent('.review'), /Мұғалім пікірі: Дәлелдер жақсы/);
assert.equal(await p3.locator('.grade-box').count(), 0, 'оқушы бағалай алмайды');
await shot(p3, '14-student-graded');
await go(p3, '#/cabinet');
await p3.locator('.table a', { hasText: 'SWOT' }).click();
await p3.waitForSelector('.marks');
assert.match(await p3.textContent('.score'), /8\s*\/\s*10/);
assert.match(await p3.textContent('.review'), /Сыртқы қауіптерді/);
// Оқушы мұғалім кабинетіне кіре алмайды
await go(p3, '#/cabinet/results');
assert.ok(await p3.isVisible('text=Нәтижелер тарихы'), 'оқушыға өз кабинеті көрсетілуі керек');

// ── 9б. Демо: сынып коды енгізілгенге дейін тіркелген оқушы алдымен сыныпқа қосылады
if (!fb) {
  await logout(p3);
  await p3.evaluate(() => {
    const users = JSON.parse(localStorage.getItem('to_users'));
    users.push({ uid: 'legacy1', login: 'old', name: 'Ескі Оқушы', role: 'student', className: '9 Ә', pass: 'x', createdAt: Date.now() });
    localStorage.setItem('to_users', JSON.stringify(users));
    const res = JSON.parse(localStorage.getItem('to_results'));
    res.push({ id: 'legacy-r1', uid: 'legacy1', name: 'Ескі Оқушы', title: 'Ескі тест', subject: 'kz', section: 'ubt', mode: 'exam', score: 5, max: 20, percent: 25, items: [], createdAt: Date.now() });
    localStorage.setItem('to_results', JSON.stringify(res));
    localStorage.setItem('to_session', JSON.stringify('legacy1'));
  });
  await p3.reload();
  await p3.waitForSelector('text=Сынып кодын енгізіңіз');
  await go(p3, '#/ubt');
  await p3.waitForSelector('text=Сынып кодын енгізіңіз'); // кодсыз басқа бетке өтпейді
  await p3.fill('input[name=classCode]', 'ZZZZZZ'); await p3.click('button[type=submit]');
  await p3.waitForSelector('.alert-error:not([hidden])');
  await p3.fill('input[name=classCode]', classCode); await p3.click('button[type=submit]');
  await p3.waitForSelector('text=Оқушы · 9 Ә');
  await p3.waitForSelector('text=Ескі тест');
  await logout(p3);
  await go(p3, '#/login');
  await p3.fill('input[name=login]', 'gulnar'); await p3.fill('input[name=password]', 'secret123');
  await p3.click('button[type=submit]');
  await go(p3, '#/cabinet/results');
  await p3.waitForSelector('text=Ескі Оқушы');
  assert.equal(await p3.locator('.table tbody tr').count(), 5, 'ескі оқушының нәтижесі де мұғалімге көрінді');
}

// ── 11. Жаңа жинақтар: жеке оқушы (басқа сценарийлердің нәтиже санына әсер етпеу үшін)
const p4 = fb ? await newPage() : p3; // демода бір браузер контексі (localStorage ортақ)
if (!fb) await logout(p4);
await register(p4, { name: 'Серікова Аружан', classCode, login: 'aruzhan' });
await p4.waitForSelector('text=Оқушы · 9 Ә');
// ── 11. Олимпиадаға дайындық жинағы: сынып таңдау, салмақты балл, деңгейлер, «Қатені талдау» сілтемесі
await go(p4, '#/olympiad');
await p4.waitForSelector('#prep .variant');
assert.equal(await p4.locator('#prep .variant').count(), 6);
await p4.click('#prep .chip:has-text("5-сынып")');
assert.match(await p4.textContent('#prep'), /5-сынып|Ежелгі Қазақстан/);
assert.match(await p4.textContent('#prep'), /Эссе нұсқалары 9–11/);
await shot(p4, '13-prep');
const prep = getSet('olp-5-1');
await go(p4, '#/test/olp-5-1/exam');
await p4.waitForSelector('.q-card');
assert.match(await p4.textContent('.q-points'), /I деңгей.*1 ұпай/);
assert.equal(await p4.locator('.option').count(), 4, 'A–D');
await p4.locator('.option').nth(prep.questions[0].answer).click();                // 1-сұрақ: дұрыс (1 балл)
await p4.locator('.q-cell').nth(25).click();
assert.match(await p4.textContent('.q-points'), /III деңгей.*3 ұпай/);
await p4.locator('.option').nth(prep.questions[25].answer).click();              // 26-сұрақ: дұрыс (3 балл)
await p4.locator('.q-cell').nth(26).click();
await p4.locator('.option').nth((prep.questions[26].answer + 1) % 4).click();    // 27-сұрақ: қате
await p4.click('.runner-meta .btn-primary');
await confirmModal(p4);
await p4.waitForSelector('.result-hero');
assert.match(await p4.textContent('.score'), /4\s*\/\s*50/);
assert.equal(await p4.locator('.level-cell').count(), 3, 'I/II/III деңгей');
assert.match(await p4.textContent('.level-summary'), /3 \/ 15/);
await p4.check('.switch input');
const link = p4.locator('.an-link').first();
assert.match(await link.textContent(), /Қатені талдау/);
await shot(p4, '14-prep-result');
const anHref = await link.getAttribute('href');
assert.match(anHref, /an-5-\d+/);

// ── 11б. Қателерді талдау: кестені толтыру → «күтуде» → үлгі бағаны
await p4.goto(base + anHref); await p4.waitForSelector('.method-table');
const an = getSet(decodeURIComponent(anHref.split('/')[2]));
assert.equal(await p4.locator('.method-table tbody tr').count(), an.questions[0].rowLabels.length);
await p4.locator('.method-table textarea').first().fill('Менің талдауым: дерек бойынша қорытынды.');
await p4.click('.runner-meta .btn-primary');
await confirmModal(p4);
await p4.waitForSelector('.result-hero');
assert.match(await p4.textContent('.score'), /—\s*\/\s*4/);
assert.match(await p4.textContent('.method-table thead'), /Толтырылған үлгі/);
assert.match(await p4.textContent('.sample-cell'), new RegExp(an.questions[0].sample[0].slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
await go(p4, '#/critical/kz');
await p4.waitForSelector('#analysis .an-row');
assert.equal(await p4.locator('#analysis .an-row').count(), 50);
await p4.click('#analysis .chip:has-text("5-сынып")');
await p4.waitForSelector(`#analysis .an-row[data-set="${an.id}"].is-done`); // тапсырылған талдау белгіленді
await p4.fill('#analysis .search', 'SWOT');
assert.ok(await p4.locator('#analysis .an-row').count() >= 1 && await p4.locator('#analysis .an-row').count() < 50);
await shot(p4, '15-analysis');

// ── 11в. ҰБТ жаттығу жинағы: 30 нұсқа, автоматты тексеру, A/B/C
await go(p4, '#/ubt/kz');
await p4.waitForSelector('#ubt-bank .variant');
assert.equal(await p4.locator('#ubt-bank .variant').count(), 30);
assert.ok(await p4.isVisible('#auto-check'));
const b1 = getSet('ubt-kz-bank-1');
await go(p4, '#/test/ubt-kz-bank-1/practice');
await p4.waitForSelector('.q-card');
assert.match(await p4.textContent('.q-points'), /A · базалық/);
await p4.locator('.option').nth(b1.questions[0].answer).click(); await p4.click('text=Тексеру');
await p4.waitForSelector('.feedback.ok');
await p4.click('.runner-meta .btn-primary');
await confirmModal(p4);
await p4.waitForSelector('.result-hero');
assert.match(await p4.textContent('.score'), /1\s*\/\s*20/);
assert.equal(await p4.locator('.level-cell').count(), 3, 'A/B/C');
await go(p4, '#/ubt/kz');
await p4.waitForSelector('#ubt-bank .variant.is-done');
assert.match(await p4.textContent('#ubt-bank .variant.is-done'), /5%/);
await shot(p4, '16-ubt-bank');
await noJunk(p4, 'ubt-bank');


// ── 10. Мобильді көрініс
const m = await newPage(390, 844);
await go(m, '');
await m.waitForSelector('.hero');
await m.click('#burger');
await m.waitForSelector('#sidebar a[href="#/ubt/world"]', { state: 'visible' });
await m.waitForTimeout(350);
await shot(m, '09-mobile-menu');
await m.click('#sidebar a[href="#/ubt/world"]');
await m.waitForSelector('.subject-card');
assert.equal(await m.locator('body.menu-open').count(), 0, 'бөлім таңдалғанда мәзір жабылуы керек');
await go(m, '#/test/ubt-world-1/practice');
await m.waitForSelector('.login, .auth-card');

await browser.close();
const real = errors.filter((e) => !/favicon|ERR_|permission|PERMISSION|400|Failed to load resource/i.test(e));
if (real.length) { console.error('Консоль қателері:\n' + real.join('\n')); process.exit(1); }
console.log(`E2E (${fb ? 'firebase emulator' : 'демо'}): барлық тексеру өтті ✓`);
