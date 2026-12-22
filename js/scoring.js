// Ұпай есептеу ережелері (ҰБТ форматы бойынша)
//  single  — 1 ұпай (немесе q.points: олимпиадаға дайындық жинағында 1/2/3 балл)
//  multi   — 2 ұпай: толық дұрыс 2, бір қате (артық не жетіспейтін) 1, әйтпесе 0
//  order   — 1 ұпай: тек толық дұрыс реттілік
//  match   — 2 ұпай: барлық жұп дұрыс 2, бір қате 1, әйтпесе 0
//  essay   — q.max ұпай (олимпиада эссесі: 10); автоматты 0, ұпайды мұғалім рубрика бойынша қояды
//  table   — q.max ұпай (сыни ойлау әдісінің кестесі: 10); эссе сияқты мұғалім бағалайды

export const isManual = (q) => q.type === 'essay' || q.type === 'table';

export function questionMax(q) {
  if (isManual(q)) return q.max || 10;
  if (q.type === 'single') return q.points || 1;
  return q.type === 'multi' || q.type === 'match' ? 2 : 1;
}

export const needsGrading = (questions) => questions.some(isManual);

export function scoreQuestion(q, given) {
  const max = questionMax(q);
  let points = 0;
  if (q.type === 'single') {
    points = given === q.answer ? max : 0;
  } else if (q.type === 'multi') {
    const chosen = new Set(Array.isArray(given) ? given : []);
    if (chosen.size > 0) {
      const right = new Set(q.answer);
      let errors = 0;
      for (const i of right) if (!chosen.has(i)) errors++;
      for (const i of chosen) if (!right.has(i)) errors++;
      points = errors === 0 ? 2 : errors === 1 ? 1 : 0;
    }
  } else if (q.type === 'order') {
    points = Array.isArray(given) && given.length === q.answer.length &&
      given.every((v, i) => v === q.answer[i]) ? 1 : 0;
  } else if (q.type === 'match') {
    if (Array.isArray(given)) {
      const errors = q.answer.reduce((n, v, i) => n + (given[i] === v ? 0 : 1), 0);
      points = errors === 0 ? 2 : errors === 1 ? 1 : 0;
    }
  }
  return isManual(q) ? { points, max, correct: false, manual: true } : { points, max, correct: points === max };
}

export function maxPoints(questions) {
  return questions.reduce((s, q) => s + questionMax(q), 0);
}

export function scoreTest(questions, answers) {
  const details = questions.map((q, i) => scoreQuestion(q, answers[i]));
  return {
    score: details.reduce((s, d) => s + d.points, 0),
    max: details.reduce((s, d) => s + d.max, 0),
    details,
  };
}
