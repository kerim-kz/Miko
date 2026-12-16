import { UBT_KZ } from './ubt-kz.js';
import { UBT_WORLD } from './ubt-world.js';
import { CRITICAL } from './critical.js';
import { SCHOOL } from './school.js';
import { OLYMPIAD, OLYMPIAD_AWAITING } from './olympiad.js';
import { CHRONO_SETS as CHRONO } from './chronology.js';
import { METHODS } from './methods.js';

export const SUBJECTS = { kz: 'Қазақстан тарихы', world: 'Дүниежүзі тарихы' };
export const KINDS = { bjb: 'БЖБ', tjb: 'ТЖБ' };
export const GRADES = { kz: [5, 6, 7, 8, 9, 10, 11], world: [6, 7, 8, 9, 10, 11] };

const withIds = (sets) => sets.map((s) => ({
  ...s,
  questions: s.questions.map((q, i) => ({ ...q, id: `${s.id}-${i + 1}` })),
}));

export const UBT_SETS = withIds([...UBT_KZ, ...UBT_WORLD]);
export const CRITICAL_SETS = withIds(CRITICAL);
export const SCHOOL_SETS = withIds(SCHOOL);
export const OLYMPIAD_SETS = withIds(OLYMPIAD);
export const OLYMPIAD_PENDING = OLYMPIAD_AWAITING; // жауап кілті әлі жоқ — тапсыруға ашылмайды
export const CHRONO_SETS = withIds(CHRONO);
export const METHOD_SETS = withIds(METHODS);
export const ALL_SETS = [...UBT_SETS, ...CRITICAL_SETS, ...SCHOOL_SETS, ...OLYMPIAD_SETS, ...CHRONO_SETS, ...METHOD_SETS];

export const getSet = (id) => ALL_SETS.find((s) => s.id === id);
export const schoolSetId = (subject, grade, term, kind) => `${subject}-${grade}-${term}-${kind}`;
