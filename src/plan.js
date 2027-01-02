// The Plan as agreed: the fixed week, plus the starting exercises and bands.
export const WORKOUTS = ['A', 'B', 'C'];

// Monday first. Strength days have no fixed workout: the queue decides.
export const WEEK = [
  { kind: 'strength' },
  { kind: 'ride', minutes: '40' },
  { kind: 'strength' },
  { kind: 'rest' },
  { kind: 'strength' },
  { kind: 'ride', minutes: '40–50' },
  { kind: 'rest' }
];

export const DURATION = { A: 50, B: 50, C: 55 };
export const CARDIO_TARGET = { min: 140, max: 180 };
export const WALK_TARGET = '20–30';
export const INTERVALS_AFTER_DAYS = 28;

export const DEFAULT_SETTINGS = { id: 'main', startDate: '2027-01-04', weightStep: 2.5, lastExportAt: null };

const ex = (workout, order, id, name, sets, min, max, mode, rest, extra = {}) =>
  ({ id, workout, order, name, sets, min, max, mode, rest, unit: 'reps', perSide: null, archived: false, ...extra });

export const DEFAULT_EXERCISES = [
  ex('A', 1, 'pullups', 'Підтягування на кільцях з гумкою', 3, 5, 8, 'band', 120),
  ex('A', 2, 'dips', 'Бруси на кільцях з гумкою', 3, 6, 10, 'band', 120),
  ex('A', 3, 'bulgarian-squats', 'Болгарські присідання', 3, 8, 12, 'weight', 120, { perSide: 'leg' }),
  ex('A', 4, 'lateral-raises', 'Підйом гантелей через сторони', 3, 12, 15, 'weight', 60),
  ex('A', 5, 'plank', 'Планка на кільцях', 3, 30, 45, 'body', 60, { unit: 'sec' }),
  ex('B', 1, 'romanian-deadlift', 'Румунська тяга з гантелями', 3, 8, 12, 'weight', 120),
  ex('B', 2, 'ring-handstand-pushups', 'Віджимання в стійці на кільцях з гумкою', 3, 8, 12, 'band', 120),
  ex('B', 3, 'ring-rows', 'Тяга на кільцях до грудей з гумкою', 3, 8, 12, 'band', 90),
  ex('B', 4, 'pushups', 'Віджимання на кільцях', 3, 8, 15, 'body', 90),
  ex('B', 5, 'knee-raises', 'Підйом колін у висі', 3, 8, 12, 'body', 60),
  ex('C', 1, 'goblet-squats', 'Присідання з гантеллю біля грудей', 3, 10, 15, 'weight', 120),
  ex('C', 2, 'chinups', 'Підтягування зворотним хватом із гумкою', 3, 5, 8, 'band', 120),
  ex('C', 3, 'bench-press', 'Жим гантелей лежачи', 3, 8, 12, 'weight', 120),
  ex('C', 4, 'dumbbell-rows', 'Тяга гантелі в нахилі', 3, 10, 12, 'weight', 90, { perSide: 'arm' }),
  ex('C', 5, 'curls', 'Згинання рук із гантелями', 2, 10, 15, 'weight', 60),
  ex('C', 6, 'triceps-extensions', 'Розгинання рук із-за голови', 2, 10, 15, 'weight', 60)
];

// A higher level means more assistance, so an easier set.
export const DEFAULT_BANDS = [
  { id: 'none', name: 'Без гумки', level: 0 },
  { id: 'yellow', name: 'Жовта', level: 1 },
  { id: 'red', name: 'Червона', level: 2 },
  { id: 'black', name: 'Чорна', level: 3 },
  { id: 'purple', name: 'Фіолетова', level: 4 },
  { id: 'green', name: 'Зелена', level: 5 }
];
