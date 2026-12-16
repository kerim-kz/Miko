// Firestore emulator керек: npx firebase emulators:exec --only firestore "node --test tests/rules.test.mjs"
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, updateDoc, addDoc, collection, getDocs, query, where, deleteDoc, serverTimestamp } from 'firebase/firestore';

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-tarih',
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'secrets/teacher'), { code: 'MEKTEP-2026' });
  });
});

const db = (uid) => env.authenticatedContext(uid).firestore();
const C1 = 'K7P3QX'; // t1 мұғалімнің сыныбы
const C2 = 'M4N8RT'; // t2 мұғалімнің сыныбы
const student = (extra = {}) => ({ name: 'Асқар Нұрланов', login: 'asqar', role: 'student', className: '9 Ә', classId: C1, teacherUid: 't1', createdAt: serverTimestamp(), ...extra });
const teacher = (code, extra = {}) => ({ name: 'Гүлнар Серікқызы', login: 'gulnar', role: 'teacher', createdAt: serverTimestamp(), teacherCode: code, ...extra });
const klass = (uid, extra = {}) => ({ name: '9 Ә', teacherUid: uid, teacherName: 'Гүлнар Серікқызы', createdAt: serverTimestamp(), ...extra });

// Екі мұғалім, әрқайсысында бір сынып
async function school() {
  await setDoc(doc(db('t1'), 'users/t1'), teacher('MEKTEP-2026'));
  await setDoc(doc(db('t2'), 'users/t2'), teacher('MEKTEP-2026', { login: 'aigul', name: 'Айгүл Бекова' }));
  await setDoc(doc(db('t1'), 'classes', C1), klass('t1'));
  await setDoc(doc(db('t2'), 'classes', C2), klass('t2', { name: '10 А' }));
}

test('оқушы тек бар сынып кодымен тіркеледі', async () => {
  await school();
  await assertSucceeds(setDoc(doc(db('s1'), 'users/s1'), student()));
  await assertFails(setDoc(doc(db('s2'), 'users/s2'), student({ classId: 'ZZZZZZ' })), 'жоқ сынып');
  await assertFails(setDoc(doc(db('s3'), 'users/s3'), student({ teacherUid: 't2' })), 'сынып басқа мұғалімдікі');
  const { classId, teacherUid, ...noClass } = student();
  await assertFails(setDoc(doc(db('s4'), 'users/s4'), noClass), 'кодсыз');
});

test('бөтен uid-пен профиль жасауға болмайды', async () => {
  await school();
  await assertFails(setDoc(doc(db('s1'), 'users/s2'), student()));
});

test('қате кодпен мұғалім болып тіркелу мүмкін емес', async () => {
  await assertFails(setDoc(doc(db('t1'), 'users/t1'), teacher('qate')));
  await assertFails(setDoc(doc(db('t1'), 'users/t1'), { ...teacher(undefined), teacherCode: null }));
});

test('дұрыс кодпен мұғалім тіркеледі, бірақ өзін біреудің сыныбына жаза алмайды', async () => {
  await assertSucceeds(setDoc(doc(db('t1'), 'users/t1'), teacher('MEKTEP-2026')));
  await assertFails(setDoc(doc(db('t3'), 'users/t3'), teacher('MEKTEP-2026', { teacherUid: 't1' })));
});

test('оқушы рөлін өзгерте алмайды, сыныпты тек бар кодпен ауыстырады', async () => {
  await school();
  await setDoc(doc(db('s1'), 'users/s1'), student());
  await assertFails(updateDoc(doc(db('s1'), 'users/s1'), { role: 'teacher' }));
  await assertFails(updateDoc(doc(db('s1'), 'users/s1'), { className: '11 Б', classId: 'ZZZZZZ' }));
  await assertFails(updateDoc(doc(db('s1'), 'users/s1'), { classId: C2 }), 'мұғалімі сәйкес емес');
  await assertSucceeds(updateDoc(doc(db('s1'), 'users/s1'), { className: '10 А', classId: C2, teacherUid: 't2' }));
});

test('мұғалім коды құжатын ешкім оқи алмайды', async () => {
  await school();
  await assertFails(getDoc(doc(db('s1'), 'secrets/teacher')));
  await assertFails(getDoc(doc(db('t1'), 'secrets/teacher')));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'secrets/teacher')));
});

test('сыныптар: тек мұғалім ашады; кодты білетін оқиды; тізімді тек иесі алады', async () => {
  await school();
  await setDoc(doc(db('s1'), 'users/s1'), student());
  await assertFails(setDoc(doc(db('s1'), 'classes', 'P2Q3R4'), klass('s1')), 'оқушы сынып аша алмайды');
  await assertFails(setDoc(doc(db('t1'), 'classes', 'P2Q3R4'), klass('t2')), 'бөтен мұғалім атынан');
  await assertFails(setDoc(doc(db('t1'), 'classes', 'abc'), klass('t1')), 'код пішімі');
  await assertFails(setDoc(doc(db('t1'), 'classes', 'P2Q3R4'), klass('t1', { name: '' })));
  await assertFails(setDoc(doc(db('t1'), 'classes', C2), klass('t1')), 'бөтен сыныпты қайта жазу');
  await assertSucceeds(getDoc(doc(db('s1'), 'classes', C2)));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'classes', C1)));
  await assertFails(getDocs(collection(db('s1'), 'classes')));
  await assertFails(getDocs(collection(db('t1'), 'classes')));
  const mine = await assertSucceeds(getDocs(query(collection(db('t1'), 'classes'), where('teacherUid', '==', 't1'))));
  if (mine.size !== 1) throw new Error('t1 бір сыныпты көруі керек');
  await assertFails(getDocs(query(collection(db('t1'), 'classes'), where('teacherUid', '==', 't2'))));
  await assertFails(deleteDoc(doc(db('t1'), 'classes', C2)));
  await assertSucceeds(updateDoc(doc(db('t1'), 'classes', C1), { name: '9 Б' }));
  await assertFails(updateDoc(doc(db('t1'), 'classes', C1), { teacherUid: 't2' }));
  await assertSucceeds(deleteDoc(doc(db('t1'), 'classes', C1)));
});

const result = (uid, teacherUid, score = 15) => ({ uid, teacherUid, classId: C1, title: 'ҰБТ', score, max: 20, createdAt: serverTimestamp() });

test('нәтижелер: оқушы тек өзінікін, мұғалім тек өз сыныбынікін көреді', async () => {
  await school();
  await setDoc(doc(db('s1'), 'users/s1'), student());
  await setDoc(doc(db('s2'), 'users/s2'), student({ login: 'bota', className: '10 А', classId: C2, teacherUid: 't2' }));
  await assertSucceeds(addDoc(collection(db('s1'), 'results'), result('s1', 't1')));
  await assertFails(addDoc(collection(db('s1'), 'results'), result('s1', 't2')), 'нәтижені бөтен мұғалімге жіберу');
  const r2 = await assertSucceeds(addDoc(collection(db('s2'), 'results'), result('s2', 't2')));

  await assertSucceeds(getDocs(query(collection(db('s1'), 'results'), where('uid', '==', 's1'))));
  await assertFails(getDocs(query(collection(db('s1'), 'results'), where('uid', '==', 's2'))));
  await assertFails(getDocs(collection(db('s1'), 'results')));
  const mine = await assertSucceeds(getDocs(query(collection(db('t1'), 'results'), where('teacherUid', '==', 't1'))));
  if (mine.size !== 1) throw new Error('t1 тек 1 нәтиже көруі керек, көргені: ' + mine.size);
  await assertFails(getDocs(collection(db('t1'), 'results')), 'барлық нәтижені тізу');
  await assertFails(getDoc(doc(db('t1'), 'results', r2.id)), 'бөтен сыныптың нәтижесі');
  await assertFails(deleteDoc(doc(db('t1'), 'results', r2.id)));
  const users = await assertSucceeds(getDocs(query(collection(db('t1'), 'users'), where('teacherUid', '==', 't1'))));
  if (users.size !== 1) throw new Error('t1 тек өз оқушысын көруі керек');
  await assertFails(getDocs(collection(db('t1'), 'users')));
  await assertFails(getDoc(doc(db('t1'), 'users/s2')));
  await assertFails(getDocs(collection(db('s1'), 'users')));
});

test('мұғалімнің өз сынақ нәтижесі өзіне түседі', async () => {
  await school();
  await assertSucceeds(addDoc(collection(db('t1'), 'results'), result('t1', 't1')));
  await assertFails(addDoc(collection(db('t1'), 'results'), result('t1', 't2')));
});

test('нәтижені бөтен атынан жазуға, өзгертуге, ұпайды асыруға болмайды', async () => {
  await school();
  await setDoc(doc(db('s1'), 'users/s1'), student());
  await assertFails(addDoc(collection(db('s1'), 'results'), result('s2', 't1')));
  await assertFails(addDoc(collection(db('s1'), 'results'), result('s1', 't1', 25)));
  const ref = await addDoc(collection(db('s1'), 'results'), result('s1', 't1'));
  await assertFails(updateDoc(doc(db('s1'), 'results', ref.id), { score: 20 }));
  await assertFails(deleteDoc(doc(db('s1'), 'results', ref.id)));
});

test('ескі оқушы сыныпқа қосылып, бұрынғы нәтижелерін мұғаліміне көрсетеді', async () => {
  await school();
  // сынып коды енгізілгенге дейін тіркелген оқушы
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'users/old'), { name: 'Ескі Оқушы', login: 'old', role: 'student', className: '9 Ә', createdAt: new Date() });
  });
  const ref = await assertSucceeds(addDoc(collection(db('old'), 'results'), { ...result('old', 'old'), classId: '' }));
  await assertFails(getDoc(doc(db('t1'), 'results', ref.id)));
  await assertFails(updateDoc(doc(db('old'), 'results', ref.id), { teacherUid: 't1', classId: C1, className: '9 Ә' }), 'алдымен сыныпқа қосылу керек');
  await assertSucceeds(updateDoc(doc(db('old'), 'users/old'), { className: '9 Ә', classId: C1, teacherUid: 't1' }));
  await assertFails(updateDoc(doc(db('old'), 'results', ref.id), { teacherUid: 't2', classId: C2 }), 'бөтен мұғалімге');
  await assertFails(updateDoc(doc(db('old'), 'results', ref.id), { teacherUid: 't1', classId: C1, score: 20 }));
  await assertSucceeds(updateDoc(doc(db('old'), 'results', ref.id), { teacherUid: 't1', classId: C1, className: '9 Ә' }));
  await assertSucceeds(getDoc(doc(db('t1'), 'results', ref.id)));
});

test('сұрақтарды тек мұғалім қосады', async () => {
  await school();
  await setDoc(doc(db('s1'), 'users/s1'), student());
  const q = (uid) => ({ setId: 'kz-9-2-bjb', type: 'single', q: 'Сұрақ?', options: ['a', 'b', 'c', 'd'], answer: 0, createdBy: uid });
  await assertFails(addDoc(collection(db('s1'), 'questions'), q('s1')));
  await assertSucceeds(addDoc(collection(db('t1'), 'questions'), q('t1')));
  await assertSucceeds(getDocs(collection(db('s1'), 'questions')));
});

test('эссе: оқушы «күтуде» күйінде жібереді, бағалауды өзі қоя алмайды', async () => {
  await school();
  await setDoc(doc(db('s1'), 'users/s1'), student());
  const essay = (extra = {}) => ({ uid: 's1', teacherUid: 't1', title: 'Олимпиада эссе', section: 'olympiad', status: 'pending', score: 0, max: 50, items: [{ n: 1, type: 'essay', given: 'мәтін', points: 0, max: 10, criteria: [{ t: 'a', max: 3 }] }], createdAt: serverTimestamp(), ...extra });
  await assertSucceeds(addDoc(collection(db('s1'), 'results'), essay()));
  await assertFails(addDoc(collection(db('s1'), 'results'), essay({ status: 'graded', score: 50 })));
  await assertFails(addDoc(collection(db('s1'), 'results'), essay({ gradedBy: 's1' })));
  const ref = await addDoc(collection(db('s1'), 'results'), essay());
  await assertFails(updateDoc(doc(db('s1'), 'results', ref.id), { score: 50, status: 'graded', gradedBy: 's1', gradedAt: serverTimestamp() }));
});

test('бағалау: өз сыныбының мұғалімі ғана бағалайды; max/uid өзгермейді, ұпай шектен аспайды', async () => {
  await school();
  await setDoc(doc(db('s1'), 'users/s1'), student());
  const table = { rows: [{ label: '1', cells: ['күшті', 'әлсіз'] }], columns: ['A', 'B'], pre: [], post: [], reflect: { label: '?', text: 'иә' } };
  const ref = await addDoc(collection(db('s1'), 'results'), { uid: 's1', teacherUid: 't1', title: 'SWOT', status: 'pending', score: 0, max: 10, items: [{ n: 1, type: 'table', given: 'мәтін', points: 0, max: 10, table }], createdAt: serverTimestamp() });
  const r = doc(db('t1'), 'results', ref.id);
  const grade = (uid = 't1', extra = {}) => ({ items: [{ n: 1, type: 'table', given: 'мәтін', points: 8, max: 10, table, marks: [3, 2, 2, 1], comment: 'Жақсы' }], score: 8, percent: 80, status: 'graded', gradedBy: uid, gradedAt: serverTimestamp(), ...extra });
  await assertFails(updateDoc(doc(db('t2'), 'results', ref.id), grade('t2')), 'бөтен мұғалім');
  await assertFails(updateDoc(r, grade('t1', { score: 11 })));
  await assertFails(updateDoc(r, grade('t1', { max: 60 })));
  await assertFails(updateDoc(r, grade('t1', { uid: 't1' })));
  await assertFails(updateDoc(r, grade('s1')));
  await assertSucceeds(updateDoc(r, grade()));
  const snap = await getDoc(doc(db('s1'), 'results', ref.id));
  if (snap.data().score !== 8 || snap.data().items[0].marks[1] !== 2) throw new Error('бағалау оқушыға көрінуі керек');
  await assertSucceeds(updateDoc(r, grade('t1', { score: 9, percent: 90 }))); // қайта бағалау
});
