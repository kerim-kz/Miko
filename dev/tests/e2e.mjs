// Толық сценарий: node tests/e2e.mjs <baseUrl> [firebase]
// firebase режимінде gstatic SDK жергілікті node_modules-тен беріледі, Auth/Firestore — emulator.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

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

async function register(page, { role = 'student', name, cls, login, password = 'secret123', code }) {
  await go(page, '#/register' + (role === 'teacher' ? '?role=teacher' : ''));
  await page.fill('input[name=name]', name);
  if (cls) await page.fill('input[name=className]', cls);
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
await p1.click('#sidebar a[href="#/ubt/kz"]');
await p1.waitForSelector('.subject-card');
assert.equal(await p1.locator('.subject-card').count(), 1, 'тек Қазақстан тарихы');

// ── 2. Логин валидациясы
await register(p1, { name: 'Нұрланов Асқар', cls: '9 Ә', login: 'Асқар' });
await p1.waitForSelector('.alert-error:not([hidden])');
assert.match(await p1.textContent('.alert-error'), /латын/);

// ── 3. Оқушы тіркелуі
await register(p1, { name: 'Нұрланов Асқар', cls: '9 Ә', login: 'asqar' });
await p1.waitForSelector('text=Оқушы · 9 Ә');
assert.ok(await p1.isVisible('.user-chip'));

// ── 4. Жаттығу режимі: дұрыс жауап → түсіндірме
await go(p1, '#/test/ubt-kz-1/practice');
await p1.waitForSelector('.q-card');
await p1.locator('.option').nth(2).click();              // 1-сұрақ: «Қола дәуірі» — дұрыс
await p1.click('text=Тексеру');
await p1.waitForSelector('.feedback.ok');
await p1.locator('.option').nth(0).click({ force: true }).catch(() => {});
assert.ok(await p1.isVisible('.feedback.ok'), 'тексерілген жауап өзгермеуі керек');
await shot(p1, '02-practice');
await p1.click('text=Келесі →');
await p1.locator('.option').nth(0).click();              // 2-сұрақ: қате (дұрысы Есік)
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

// ── 6. Оқушы кабинеті
await go(p1, '#/cabinet');
await p1.waitForSelector('.table');
assert.equal(await p1.locator('.table tbody tr').count(), 2);
await shot(p1, '05-student-cabinet');
await p1.click('text=Шығу');
await p1.waitForSelector('.hero');

// ── 7. Мұғалім: қате код → тіркелмейді
const p2 = fb ? await newPage() : p1;
await register(p2, { role: 'teacher', name: 'Серікқызы Гүлнар', login: 'gulnar', code: 'qate' });
await p2.waitForSelector('.alert-error:not([hidden])');
assert.match(await p2.textContent('.alert-error'), /код/i);
// Қате кодтан кейін сол логин бос қалуы керек (Firebase-те auth аккаунты өшіріледі)
await register(p2, { role: 'teacher', name: 'Серікқызы Гүлнар', login: 'gulnar', code: fb ? 'MEKTEP-2026' : 'DEMO' });
await p2.waitForSelector('text=Мұғалім кабинеті');
await p2.waitForSelector('.table');
assert.equal(await p2.locator('.table tbody tr').count(), 2, 'мұғалім оқушының 2 нәтижесін көреді');
assert.match(await p2.textContent('.table'), /Нұрланов Асқар/);
await shot(p2, '06-teacher-results');
// нәтиже талдауы
await p2.locator('.table tbody tr a').first().click();
await p2.waitForSelector('.result-hero');
assert.match(await p2.textContent('.result-hero .eyebrow'), /Нұрланов Асқар/);
// оқушылар
await go(p2, '#/cabinet/students');
await p2.waitForSelector('.table');
assert.match(await p2.textContent('.table'), /asqar/);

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

// ── 9. Оқушы мұғалім қосқан сұрақты тапсырады
const p3 = fb ? await newPage() : p2;
if (!fb) { await p3.click('text=Шығу'); await p3.waitForSelector('.hero'); }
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
// Оқушы мұғалім кабинетіне кіре алмайды
await go(p3, '#/cabinet/results');
assert.ok(await p3.isVisible('text=Нәтижелер тарихы'), 'оқушыға өз кабинеті көрсетілуі керек');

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
