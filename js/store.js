// Деректер қабаты. Екі режим:
//  • demo     — firebase-config.js бос болса; бәрі осы браузердің localStorage-інде
//  • firebase — Firebase Auth + Firestore; деректер ортақ, мұғалім барлық құрылғыдан көреді
//
// Store интерфейсі:
//  mode, demoTeacherCode
//  onAuth(cb)                          → cb(profile | null), profile = {uid,name,login,role,className,classId,teacherUid}
//  register({login,password,name,role,classCode,teacherCode}) → profile
//    оқушы мұғалім берген сынып кодымен тіркеледі; мұғалім — мектептің құпия мұғалім кодымен
//  createClass(name) → {id(код), name}, myClasses(), deleteClass(id) — мұғалімнің сыныптары
//  joinClass(code)   — коды жоқ (ескі) оқушы сыныпқа қосылады; бұрынғы нәтижелері мұғалімге көрінеді
//  allUsers(), allResults() — мұғалімге тек өз сыныптарының оқушылары мен нәтижелері
//  login(login, password)              → profile
//  logout()
//  saveResult(r)                       → id
//  myResults(), allResults(), allUsers(), getResult(id)
//  listQuestions(), addQuestion(q), deleteQuestion(id), deleteResult(id)
//  gradeResult(id, {items, score, percent}) — мұғалім эссені рубрика бойынша бағалайды

export const LOGIN_RE = /^[a-z0-9._-]{3,30}$/;
const EMAIL_DOMAIN = 'tarih-ordasy.app';
const SDK = 'https://www.gstatic.com/firebasejs/13.5.1';

export class StoreError extends Error {}

// Сынып коды: 6 таңба, шатастыратын I, L, O, 0, 1 жоқ
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_RE = /^[A-HJKMNP-Z2-9]{6}$/;
export const normalizeCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export function newClassCode() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}
const CODE_ERR = 'Сынып коды 6 таңбадан тұрады (мысалы: K7P3QX). Кодты мұғаліміңізден алыңыз.';
const NO_CLASS = 'Мұндай сынып коды табылмады. Кодты мұғаліміңізден қайта сұраңыз.';
export function validateClassName(name) {
  const n = (name || '').trim();
  if (n.length < 1 || n.length > 20) throw new StoreError('Сынып атауын жазыңыз (мысалы: 9 Ә), 20 таңбадан аспасын.');
  return n;
}

export function validateRegistration({ login, password, name, role, classCode }) {
  if (!LOGIN_RE.test(login || '')) throw new StoreError('Логин 3–30 таңбадан тұруы керек: тек кіші латын әріптері, цифрлар, нүкте, сызықша (мысалы: asqar.n).');
  if (!password || password.length < 6) throw new StoreError('Құпиясөз кемінде 6 таңбадан тұруы керек.');
  if (!name || name.trim().length < 3) throw new StoreError('Аты-жөніңізді толық жазыңыз.');
  if (!['student', 'teacher'].includes(role)) throw new StoreError('Рөл белгісіз.');
  if (role === 'student' && !CODE_RE.test(normalizeCode(classCode))) throw new StoreError(CODE_ERR);
}

const byNewest = (a, b) => (b.createdAt || 0) - (a.createdAt || 0);

export async function createStore(config) {
  const hasConfig = config && config.apiKey && config.projectId;
  return hasConfig ? createFirebaseStore(config) : createDemoStore();
}

// ─────────────────────────── ДЕМО ───────────────────────────
function createDemoStore() {
  const K = { users: 'to_users', session: 'to_session', results: 'to_results', questions: 'to_questions', classes: 'to_classes' };
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const listeners = new Set();
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  const hash = async (s) => {
    if (!crypto.subtle) return 'plain:' + s;
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  };
  const publicProfile = (u) => (!u ? null : { uid: u.uid, name: u.name, login: u.login, role: u.role, className: u.className || '', classId: u.classId || '', teacherUid: u.teacherUid || '' });
  const findClass = (code) => read(K.classes, []).find((c) => c.id === normalizeCode(code));
  // Нәтиже кімнің кабинетіне түседі: оқушыныкі — мұғаліміне, мұғалімнің өз сынағы — өзіне
  const ownerOf = (p) => (p.role === 'student' ? p.teacherUid : p.uid);
  const current = () => publicProfile(read(K.users, []).find((u) => u.uid === read(K.session, null)));
  const emit = () => { const p = current(); listeners.forEach((cb) => cb(p)); };
  const requireUser = () => { const p = current(); if (!p) throw new StoreError('Алдымен жүйеге кіріңіз.'); return p; };
  const requireTeacher = () => { const p = requireUser(); if (p.role !== 'teacher') throw new StoreError('Бұл әрекет тек мұғалімге рұқсат.'); return p; };

  return {
    mode: 'demo',
    demoTeacherCode: 'DEMO',
    onAuth(cb) { listeners.add(cb); setTimeout(() => cb(current()), 0); return () => listeners.delete(cb); },
    async register(data) {
      validateRegistration(data);
      const users = read(K.users, []);
      if (users.some((u) => u.login === data.login)) throw new StoreError('Бұл логин бос емес. Басқа логин таңдаңыз.');
      if (data.role === 'teacher' && data.teacherCode !== 'DEMO') throw new StoreError('Мұғалім коды қате.');
      const cls = data.role === 'student' ? findClass(data.classCode) : null;
      if (data.role === 'student' && !cls) throw new StoreError(NO_CLASS);
      const u = { uid: uid(), login: data.login, name: data.name.trim(), role: data.role, pass: await hash(data.password), createdAt: Date.now() };
      if (cls) Object.assign(u, { className: cls.name, classId: cls.id, teacherUid: cls.teacherUid });
      users.push(u); write(K.users, users); write(K.session, u.uid); emit();
      return publicProfile(u);
    },
    async login(login, password) {
      const u = read(K.users, []).find((x) => x.login === (login || '').trim().toLowerCase());
      if (!u || u.pass !== await hash(password)) throw new StoreError('Логин немесе құпиясөз қате.');
      write(K.session, u.uid); emit();
      return publicProfile(u);
    },
    async logout() { localStorage.removeItem(K.session); emit(); },
    async saveResult(r) {
      const p = requireUser();
      const all = read(K.results, []);
      const rec = { ...r, id: uid(), uid: p.uid, name: p.name, className: p.className, classId: p.classId, teacherUid: ownerOf(p), createdAt: Date.now() };
      all.push(rec); write(K.results, all);
      return rec.id;
    },
    async myResults() { const p = requireUser(); return read(K.results, []).filter((r) => r.uid === p.uid).sort(byNewest); },
    async allResults() { const p = requireTeacher(); return read(K.results, []).filter((r) => r.teacherUid === p.uid).sort(byNewest); },
    async getResult(id) {
      const p = requireUser();
      const r = read(K.results, []).find((x) => x.id === id);
      if (!r || (r.uid !== p.uid && !(p.role === 'teacher' && r.teacherUid === p.uid))) throw new StoreError('Нәтиже табылмады.');
      return r;
    },
    async deleteResult(id) { const p = requireTeacher(); write(K.results, read(K.results, []).filter((r) => !(r.id === id && r.teacherUid === p.uid))); },
    async gradeResult(id, { items, score, percent }) {
      const p = requireTeacher();
      const all = read(K.results, []);
      const r = all.find((x) => x.id === id && x.teacherUid === p.uid);
      if (!r) throw new StoreError('Нәтиже табылмады.');
      if (!(score >= 0 && score <= r.max)) throw new StoreError('Ұпай шектен тыс.');
      Object.assign(r, { items, score, percent, status: 'graded', gradedBy: p.uid, gradedAt: Date.now() });
      write(K.results, all);
    },
    async allUsers() { const p = requireTeacher(); return read(K.users, []).filter((u) => u.teacherUid === p.uid).map(publicProfile); },
    async createClass(name) {
      const p = requireTeacher();
      const n = validateClassName(name);
      const all = read(K.classes, []);
      let id; do { id = newClassCode(); } while (all.some((c) => c.id === id));
      const rec = { id, name: n, teacherUid: p.uid, teacherName: p.name, createdAt: Date.now() };
      all.push(rec); write(K.classes, all); return rec;
    },
    async myClasses() { const p = requireTeacher(); return read(K.classes, []).filter((c) => c.teacherUid === p.uid).sort(byNewest); },
    async deleteClass(id) { const p = requireTeacher(); write(K.classes, read(K.classes, []).filter((c) => !(c.id === id && c.teacherUid === p.uid))); },
    async joinClass(code) {
      const p = requireUser();
      if (p.role !== 'student') throw new StoreError('Сыныпқа тек оқушы қосылады.');
      if (!CODE_RE.test(normalizeCode(code))) throw new StoreError(CODE_ERR);
      const cls = findClass(code);
      if (!cls) throw new StoreError(NO_CLASS);
      const users = read(K.users, []);
      Object.assign(users.find((u) => u.uid === p.uid), { className: cls.name, classId: cls.id, teacherUid: cls.teacherUid });
      write(K.users, users);
      const all = read(K.results, []);
      all.filter((r) => r.uid === p.uid).forEach((r) => Object.assign(r, { className: cls.name, classId: cls.id, teacherUid: cls.teacherUid }));
      write(K.results, all);
      emit();
      return current();
    },
    async listQuestions() { return read(K.questions, []); },
    async addQuestion(q) {
      const p = requireTeacher();
      const all = read(K.questions, []);
      const rec = { ...q, id: uid(), createdBy: p.uid, createdAt: Date.now() };
      all.push(rec); write(K.questions, all); return rec.id;
    },
    async deleteQuestion(id) { requireTeacher(); write(K.questions, read(K.questions, []).filter((q) => q.id !== id)); },
  };
}

// ─────────────────────────── FIREBASE ───────────────────────────
async function createFirebaseStore(config) {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-auth.js`),
    import(`${SDK}/firebase-firestore.js`),
  ]);
  const app = initializeApp(config);
  const auth = A.getAuth(app);
  const db = F.getFirestore(app);
  if (config.useEmulator) {
    A.connectAuthEmulator(auth, `http://${config.useEmulator}:9099`, { disableWarnings: true });
    F.connectFirestoreEmulator(db, config.useEmulator, 8080);
  }

  const email = (login) => `${(login || '').trim().toLowerCase()}@${EMAIL_DOMAIN}`;
  const listeners = new Set();
  let profile = null;
  let registering = false;
  let ready = false;

  const authMessage = (e) => {
    const c = e && e.code || '';
    if (c.includes('email-already-in-use')) return 'Бұл логин бос емес. Басқа логин таңдаңыз.';
    if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found') || c.includes('invalid-email')) return 'Логин немесе құпиясөз қате.';
    if (c.includes('weak-password')) return 'Құпиясөз тым әлсіз (кемінде 6 таңба).';
    if (c.includes('too-many-requests')) return 'Тым көп әрекет. Біраз уақыттан кейін қайталаңыз.';
    if (c.includes('network')) return 'Интернет байланысын тексеріңіз.';
    if (c.includes('permission-denied')) return 'Рұқсат жоқ.';
    return 'Қате: ' + (e && e.message || e);
  };
  const wrap = async (fn) => { try { return await fn(); } catch (e) { throw e instanceof StoreError ? e : new StoreError(authMessage(e)); } };
  const emit = () => listeners.forEach((cb) => cb(profile));
  const toMs = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : t || 0);
  const fromDoc = (d) => { const x = d.data(); return { ...x, id: d.id, createdAt: toMs(x.createdAt) }; };
  const loadProfile = async (user) => {
    const snap = await F.getDoc(F.doc(db, 'users', user.uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return { uid: user.uid, name: d.name, login: d.login, role: d.role, className: d.className || '', classId: d.classId || '', teacherUid: d.teacherUid || '' };
  };
  const ownerOf = (p) => (p.role === 'student' ? p.teacherUid || p.uid : p.uid);
  const getClass = async (code) => {
    const snap = await F.getDoc(F.doc(db, 'classes', normalizeCode(code)));
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
  };
  const requireUser = () => { if (!profile) throw new StoreError('Алдымен жүйеге кіріңіз.'); return profile; };
  const requireTeacher = () => { const p = requireUser(); if (p.role !== 'teacher') throw new StoreError('Бұл әрекет тек мұғалімге рұқсат.'); return p; };

  A.onAuthStateChanged(auth, async (user) => {
    if (registering) return;
    if (!user) { profile = null; ready = true; emit(); return; }
    try {
      profile = await loadProfile(user);
      if (!profile) await A.signOut(auth); // профилі жоқ «жартылай» аккаунт
    } catch { profile = null; }
    ready = true; emit();
  });

  return {
    mode: 'firebase',
    onAuth(cb) { listeners.add(cb); if (ready) setTimeout(() => cb(profile), 0); return () => listeners.delete(cb); },
    async register(data) {
      validateRegistration(data);
      registering = true;
      let cred;
      try {
        cred = await wrap(() => A.createUserWithEmailAndPassword(auth, email(data.login), data.password));
        const doc = { name: data.name.trim(), login: data.login, role: data.role, createdAt: F.serverTimestamp() };
        try {
          if (data.role === 'student') {
            // Сынып кодын тексеру үшін жүйеге кірген болу керек: аккаунт ашылды, код қате болса — өшіреміз
            const cls = await getClass(data.classCode);
            if (!cls) throw new StoreError(NO_CLASS);
            Object.assign(doc, { className: cls.name, classId: cls.id, teacherUid: cls.teacherUid });
          } else doc.teacherCode = (data.teacherCode || '').trim();
          await F.setDoc(F.doc(db, 'users', cred.user.uid), doc);
        } catch (e) {
          await cred.user.delete().catch(() => A.signOut(auth));
          throw e instanceof StoreError ? e : new StoreError(data.role === 'teacher' ? 'Мұғалім коды қате.' : authMessage(e));
        }
        profile = { uid: cred.user.uid, name: doc.name, login: doc.login, role: doc.role, className: doc.className || '', classId: doc.classId || '', teacherUid: doc.teacherUid || '' };
        return profile;
      } finally {
        registering = false; ready = true; emit();
      }
    },
    async login(login, password) {
      return wrap(async () => {
        const cred = await A.signInWithEmailAndPassword(auth, email(login), password);
        const p = await loadProfile(cred.user);
        if (!p) { await A.signOut(auth); throw new StoreError('Аккаунт профилі табылмады. Қайта тіркеліңіз.'); }
        profile = p; return p;
      });
    },
    async logout() { await A.signOut(auth); },
    async saveResult(r) {
      const p = requireUser();
      return wrap(async () => (await F.addDoc(F.collection(db, 'results'), { ...r, uid: p.uid, name: p.name, className: p.className, classId: p.classId, teacherUid: ownerOf(p), createdAt: F.serverTimestamp() })).id);
    },
    async myResults() {
      const p = requireUser();
      return wrap(async () => (await F.getDocs(F.query(F.collection(db, 'results'), F.where('uid', '==', p.uid)))).docs.map(fromDoc).sort(byNewest));
    },
    async allResults() {
      const p = requireTeacher();
      return wrap(async () => (await F.getDocs(F.query(F.collection(db, 'results'), F.where('teacherUid', '==', p.uid)))).docs.map(fromDoc).sort(byNewest));
    },
    async getResult(id) {
      requireUser();
      return wrap(async () => { const s = await F.getDoc(F.doc(db, 'results', id)); if (!s.exists()) throw new StoreError('Нәтиже табылмады.'); return fromDoc(s); });
    },
    async deleteResult(id) { requireTeacher(); return wrap(() => F.deleteDoc(F.doc(db, 'results', id))); },
    async gradeResult(id, { items, score, percent }) {
      const p = requireTeacher();
      return wrap(() => F.updateDoc(F.doc(db, 'results', id), { items, score, percent, status: 'graded', gradedBy: p.uid, gradedAt: F.serverTimestamp() }));
    },
    async allUsers() {
      const p = requireTeacher();
      return wrap(async () => (await F.getDocs(F.query(F.collection(db, 'users'), F.where('teacherUid', '==', p.uid)))).docs
        .map((d) => { const x = d.data(); return { uid: d.id, name: x.name, login: x.login, role: x.role, className: x.className || '', classId: x.classId || '', teacherUid: x.teacherUid || '' }; }));
    },
    async createClass(name) {
      const p = requireTeacher();
      const n = validateClassName(name);
      return wrap(async () => {
        // Код кездейсоқ; сирек сәйкестік болса, ереже бөтен сыныпты қайта жазуға жол бермейді — басқа кодпен қайталаймыз
        for (let i = 0; i < 5; i++) {
          const id = newClassCode();
          if (await getClass(id)) continue;
          await F.setDoc(F.doc(db, 'classes', id), { name: n, teacherUid: p.uid, teacherName: p.name, createdAt: F.serverTimestamp() });
          return { id, name: n, teacherUid: p.uid, createdAt: Date.now() };
        }
        throw new StoreError('Код жасау мүмкін болмады. Қайталап көріңіз.');
      });
    },
    async myClasses() {
      const p = requireTeacher();
      return wrap(async () => (await F.getDocs(F.query(F.collection(db, 'classes'), F.where('teacherUid', '==', p.uid)))).docs.map(fromDoc).sort(byNewest));
    },
    async deleteClass(id) { requireTeacher(); return wrap(() => F.deleteDoc(F.doc(db, 'classes', id))); },
    async joinClass(code) {
      const p = requireUser();
      if (p.role !== 'student') throw new StoreError('Сыныпқа тек оқушы қосылады.');
      if (!CODE_RE.test(normalizeCode(code))) throw new StoreError(CODE_ERR);
      return wrap(async () => {
        const cls = await getClass(code);
        if (!cls) throw new StoreError(NO_CLASS);
        const patch = { className: cls.name, classId: cls.id, teacherUid: cls.teacherUid };
        await F.updateDoc(F.doc(db, 'users', p.uid), patch);
        // Бұрынғы нәтижелерді жаңа мұғалімге көрсету (ереже тек осы үш өрісті өзгертуге рұқсат береді)
        const mine = await F.getDocs(F.query(F.collection(db, 'results'), F.where('uid', '==', p.uid)));
        await Promise.all(mine.docs.map((d) => F.updateDoc(d.ref, patch)));
        profile = { ...profile, ...patch };
        emit();
        return profile;
      });
    },
    async listQuestions() {
      if (!profile) return [];
      return wrap(async () => (await F.getDocs(F.collection(db, 'questions'))).docs.map(fromDoc));
    },
    async addQuestion(q) {
      const p = requireTeacher();
      return wrap(async () => (await F.addDoc(F.collection(db, 'questions'), { ...q, createdBy: p.uid, createdAt: F.serverTimestamp() })).id);
    },
    async deleteQuestion(id) { requireTeacher(); return wrap(() => F.deleteDoc(F.doc(db, 'questions', id))); },
  };
}
