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
const student = (extra = {}) => ({ name: 'Асқар Нұрланов', login: 'asqar', role: 'student', className: '9 Ә', createdAt: serverTimestamp(), ...extra });
const teacher = (code) => ({ name: 'Гүлнар Серікқызы', login: 'gulnar', role: 'teacher', createdAt: serverTimestamp(), teacherCode: code });

test('оқушы өзін тіркей алады', async () => {
  await assertSucceeds(setDoc(doc(db('s1'), 'users/s1'), student()));
});

test('бөтен uid-пен профиль жасауға болмайды', async () => {
  await assertFails(setDoc(doc(db('s1'), 'users/s2'), student()));
});

test('қате кодпен мұғалім болып тіркелу мүмкін емес', async () => {
  await assertFails(setDoc(doc(db('t1'), 'users/t1'), teacher('qate')));
  await assertFails(setDoc(doc(db('t1'), 'users/t1'), { ...teacher(undefined), teacherCode: null }));
});

test('дұрыс кодпен мұғалім тіркеледі', async () => {
  await assertSucceeds(setDoc(doc(db('t1'), 'users/t1'), teacher('MEKTEP-2026')));
});

test('оқушы кейін рөлін мұғалімге өзгерте алмайды', async () => {
  await setDoc(doc(db('s1'), 'users/s1'), student());
  await assertFails(updateDoc(doc(db('s1'), 'users/s1'), { role: 'teacher' }));
  await assertSucceeds(updateDoc(doc(db('s1'), 'users/s1'), { className: '10 А' }));
});

test('мұғалім коды құжатын ешкім оқи алмайды', async () => {
  await setDoc(doc(db('t1'), 'users/t1'), teacher('MEKTEP-2026'));
  await assertFails(getDoc(doc(db('s1'), 'secrets/teacher')));
  await assertFails(getDoc(doc(db('t1'), 'secrets/teacher')));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'secrets/teacher')));
});

const result = (uid, score = 15) => ({ uid, title: 'ҰБТ', score, max: 20, createdAt: serverTimestamp() });

test('нәтижелер: оқушы тек өзінікін көреді, мұғалім бәрін көреді', async () => {
  await setDoc(doc(db('s1'), 'users/s1'), student());
  await setDoc(doc(db('s2'), 'users/s2'), student({ login: 'bota' }));
  await setDoc(doc(db('t1'), 'users/t1'), teacher('MEKTEP-2026'));
  await assertSucceeds(addDoc(collection(db('s1'), 'results'), result('s1')));
  await assertSucceeds(addDoc(collection(db('s2'), 'results'), result('s2')));

  await assertSucceeds(getDocs(query(collection(db('s1'), 'results'), where('uid', '==', 's1'))));
  await assertFails(getDocs(query(collection(db('s1'), 'results'), where('uid', '==', 's2'))));
  await assertFails(getDocs(collection(db('s1'), 'results')));
  const all = await assertSucceeds(getDocs(collection(db('t1'), 'results')));
  if (all.size !== 2) throw new Error('мұғалім 2 нәтиже көруі керек, көргені: ' + all.size);
  await assertSucceeds(getDocs(collection(db('t1'), 'users')));
  await assertFails(getDocs(collection(db('s1'), 'users')));
});

test('нәтижені бөтен атынан жазуға, өзгертуге, ұпайды асыруға болмайды', async () => {
  await setDoc(doc(db('s1'), 'users/s1'), student());
  await assertFails(addDoc(collection(db('s1'), 'results'), result('s2')));
  await assertFails(addDoc(collection(db('s1'), 'results'), result('s1', 25)));
  const ref = await addDoc(collection(db('s1'), 'results'), result('s1'));
  await assertFails(updateDoc(doc(db('s1'), 'results', ref.id), { score: 20 }));
  await assertFails(deleteDoc(doc(db('s1'), 'results', ref.id)));
});

test('сұрақтарды тек мұғалім қосады', async () => {
  await setDoc(doc(db('s1'), 'users/s1'), student());
  await setDoc(doc(db('t1'), 'users/t1'), teacher('MEKTEP-2026'));
  const q = (uid) => ({ setId: 'kz-9-2-bjb', type: 'single', q: 'Сұрақ?', options: ['a', 'b', 'c', 'd'], answer: 0, createdBy: uid });
  await assertFails(addDoc(collection(db('s1'), 'questions'), q('s1')));
  await assertSucceeds(addDoc(collection(db('t1'), 'questions'), q('t1')));
  await assertSucceeds(getDocs(collection(db('s1'), 'questions')));
});

test('эссе: оқушы «күтуде» күйінде жібереді, бағалауды өзі қоя алмайды', async () => {
  await setDoc(doc(db('s1'), 'users/s1'), student());
  const essay = (extra = {}) => ({ uid: 's1', title: 'Олимпиада эссе', section: 'olympiad', status: 'pending', score: 0, max: 50, items: [{ n: 1, type: 'essay', given: 'мәтін', points: 0, max: 10, criteria: [{ t: 'a', max: 3 }] }], createdAt: serverTimestamp(), ...extra });
  await assertSucceeds(addDoc(collection(db('s1'), 'results'), essay()));
  await assertFails(addDoc(collection(db('s1'), 'results'), essay({ status: 'graded', score: 50 })));
  await assertFails(addDoc(collection(db('s1'), 'results'), essay({ gradedBy: 's1' })));
  const ref = await addDoc(collection(db('s1'), 'results'), essay());
  await assertFails(updateDoc(doc(db('s1'), 'results', ref.id), { score: 50, status: 'graded', gradedBy: 's1', gradedAt: serverTimestamp() }));
});

test('эссе: мұғалім бағалайды, бірақ max/uid өзгерте алмайды, ұпай шектен аспайды', async () => {
  await setDoc(doc(db('s1'), 'users/s1'), student());
  await setDoc(doc(db('t1'), 'users/t1'), teacher('MEKTEP-2026'));
  const ref = await addDoc(collection(db('s1'), 'results'), { uid: 's1', title: 'Эссе', status: 'pending', score: 0, max: 50, items: [{ n: 1, type: 'essay', given: 'мәтін', points: 0, max: 10 }], createdAt: serverTimestamp() });
  const r = doc(db('t1'), 'results', ref.id);
  const grade = (extra = {}) => ({ items: [{ n: 1, type: 'essay', given: 'мәтін', points: 8, max: 10, marks: [3, 2, 3], comment: 'Жақсы' }], score: 8, percent: 16, status: 'graded', gradedBy: 't1', gradedAt: serverTimestamp(), ...extra });
  await assertFails(updateDoc(r, grade({ score: 51 })));
  await assertFails(updateDoc(r, grade({ max: 60 })));
  await assertFails(updateDoc(r, grade({ uid: 't1' })));
  await assertFails(updateDoc(r, grade({ gradedBy: 's1' })));
  await assertSucceeds(updateDoc(r, grade()));
  const snap = await getDoc(doc(db('s1'), 'results', ref.id));
  if (snap.data().score !== 8 || snap.data().items[0].marks[1] !== 2) throw new Error('бағалау оқушыға көрінуі керек');
  await assertSucceeds(updateDoc(r, grade({ score: 9, percent: 18 }))); // қайта бағалау
});
