// Сұрақ құрастыру көмекшілері
// S — бір жауапты, M — бірнеше жауапты (6 нұсқа, 1–3 дұрыс),
// O — хронологиялық реттеу, X — сәйкестендіру, C — контекстік блок (бір мәтін, бірнеше сұрақ)
export const S = (q, options, answer, explain) => ({ type: 'single', q, options, answer, explain });
export const M = (q, options, answer, explain) => ({ type: 'multi', q, options, answer, explain });
export const O = (q, items, answer, explain) => ({ type: 'order', q, items, answer, explain });
export const X = (q, left, right, answer, explain) => ({ type: 'match', q, left, right, answer, explain });
export const C = (source, questions) => questions.map((x) => ({ ...x, source }));

// Жауап нұсқаларын тұрақты (seed бойынша) араластыру: дұрыс жауап үнемі «A» болып қалмауы үшін.
// Бір seed әрқашан бірдей рет береді, сондықтан нұсқа барлық құрылғыда бірдей көрінеді.
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function perm(n, rnd) {
  const p = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  return p; // p[жаңа орын] = ескі индекс
}
export function mixSet(set, seed) {
  const rnd = rng(seed);
  const questions = set.questions.map((q) => {
    if (q.type === 'single' || q.type === 'multi') {
      const p = perm(q.options.length, rnd);
      const pos = (old) => p.indexOf(old);
      return { ...q, options: p.map((i) => q.options[i]), answer: q.type === 'single' ? pos(q.answer) : q.answer.map(pos).sort((a, b) => a - b) };
    }
    if (q.type === 'match') {
      const p = perm(q.right.length, rnd);
      return { ...q, right: p.map((i) => q.right[i]), answer: q.answer.map((old) => p.indexOf(old)) };
    }
    return q;
  });
  return { ...set, questions };
}
