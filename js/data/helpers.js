// Сұрақ құрастыру көмекшілері
// S — бір жауапты, M — бірнеше жауапты (6 нұсқа, 1–3 дұрыс),
// O — хронологиялық реттеу, X — сәйкестендіру, C — контекстік блок (бір мәтін, бірнеше сұрақ)
export const S = (q, options, answer, explain) => ({ type: 'single', q, options, answer, explain });
export const M = (q, options, answer, explain) => ({ type: 'multi', q, options, answer, explain });
export const O = (q, items, answer, explain) => ({ type: 'order', q, items, answer, explain });
export const X = (q, left, right, answer, explain) => ({ type: 'match', q, left, right, answer, explain });
export const C = (source, questions) => questions.map((x) => ({ ...x, source }));
