# «Тарих Ордасы» — іске асыру жоспары

**Spec:** docs/design.md · **Stack:** статикалық HTML/CSS/ES modules, Firebase JS SDK 13.5.1 (gstatic CDN), Firestore + Auth (email/password).

## Файлдар
- `index.html`, `css/style.css`
- `js/firebase-config.js` — бос болса демо режим
- `js/store.js` — `createStore(config) -> Store` (демо: localStorage; firebase)
  - `register({login,password,name,role,className,teacherCode}) -> Profile`
  - `login(login,password) -> Profile`, `logout()`, `onAuth(cb(Profile|null))`
  - `saveResult(result)`, `myResults()`, `allResults()`, `allUsers()`
  - `listQuestions()`, `addQuestion(q)`, `deleteQuestion(id)`
- `js/scoring.js` — `scoreQuestion(q, given) -> {points,max,correct}`, `scoreTest(qs, answers)`
- `js/data/ubt-kz.js`, `ubt-world.js`, `critical.js`, `school.js` (БЖБ/ТЖБ), `index.js`
- `js/app.js` — hash router, барлық беттер
- `firestore.rules`, `firebase.json`, `SETUP.md`
- `dev/tests/*.mjs` — scoring (node:test), rules (emulator), e2e (Playwright, демо + emulator)

## Тапсырмалар
1. scoring.js + тесттері (single 1; multi 2/1/0; order 1; match 2/1/0).
2. Сұрақтар базасы + құрылым валидаторы тесті (жауап индекстері шекте, ҰБТ ҚТ 2×20, ДТ 25+5+20... ).
3. store.js демо + firebase адаптері.
4. firestore.rules + emulator тесттері (оқушы өзін мұғалім ете алмайды, бөтен нәтижені оқи алмайды, мұғалім бәрін оқиды, secrets оқылмайды).
5. app.js UI: тіркелу/кіру, ҰБТ, сыни ойлау, БЖБ/ТЖБ, сынақ тест (таймер), кабинеттер, сұрақ редакторы, CSV.
6. E2E: демо режимде толық сценарий; emulator арқылы Firebase сценарийі.
7. SETUP.md (қазақша баптау нұсқаулығы).

## Review Focus
- Тіркелу кезінде мұғалім коды қате → auth аккаунты өшіріледі, профильсіз «ілініп» қалмайды.
- Логин кирилл/бос орын → түсінікті қате.
- Тест ортасында бет жаңартылса / таймер біткенде → автоматты тапсыру.
- Жауап берілмеген сұрақ → 0 ұпай, қате болмайды.
- Мұғалім қосқан сұрақ мәтініндегі HTML → мәтін ретінде көрсетіледі (XSS жоқ).
