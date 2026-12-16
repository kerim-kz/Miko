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
