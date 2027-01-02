// Pure rules of the training log: no DOM and no storage.
import { WORKOUTS, WEEK, INTERVALS_AFTER_DAYS } from './plan.js';

const DAY = 86400000;
const toUtc = (iso) => Date.parse(`${iso}T00:00:00Z`);

export function isoDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
export const addDays = (iso, days) => new Date(toUtc(iso) + days * DAY).toISOString().slice(0, 10);
export const diffDays = (from, to) => Math.round((toUtc(to) - toUtc(from)) / DAY);
export const weekday = (iso) => (new Date(toUtc(iso)).getUTCDay() + 6) % 7;
export const weekStart = (iso) => addDays(iso, -weekday(iso));
export const inWeek = (iso, monday) => iso >= monday && iso < addDays(monday, 7);

export const formatRest = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
export const formatNumber = (value) => String(value).replace('.', ',');

export const itemDone = (item) => item.sets.some((set) => set.reps > 0);
export const sessionDone = (session) => session.items.some(itemDone);

// The queue A → B → C → A never restarts: it continues after the latest completed workout.
export function nextWorkout(sessions, date) {
  const last = sessions.filter((s) => s.date <= date && sessionDone(s))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))[0];
  return last ? following(last.workout) : WORKOUTS[0];
}
const following = (workout) => WORKOUTS[(WORKOUTS.indexOf(workout) + 1) % WORKOUTS.length];

// The workouts completed in the week of the date, in order.
export function weekStrength(sessions, date) {
  const monday = weekStart(date);
  return sessions.filter((s) => inWeek(s.date, monday) && sessionDone(s))
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)).map((s) => s.workout);
}

// What each day of the week shows: the workouts done, or else what is still ahead.
// Every completed workout uses up one strength day; the days that are left continue the queue.
export function weekDays(sessions, date) {
  const monday = weekStart(date);
  let covered = weekStrength(sessions, date).length;
  let next = nextWorkout(sessions, date);
  return WEEK.map((plan, i) => {
    const day = addDays(monday, i);
    const done = sessions.filter((s) => s.date === day && sessionDone(s)).map((s) => s.workout);
    let planned = null;
    if (plan.kind === 'strength' && covered-- <= 0 && day >= date && !done.length) {
      planned = next;
      next = following(next);
    }
    return { date: day, kind: plan.kind, done, planned };
  });
}

// Strength is due when fewer workouts were done this week than strength days have come.
export function isDue(sessions, date, startDate) {
  const come = WEEK.filter((plan, i) => plan.kind === 'strength' && i <= weekday(date)).length;
  return date >= startDate && weekStrength(sessions, date).length < come;
}
export const trainedOn = (sessions, date) => sessions.some((s) => s.date === date && sessionDone(s));

export function weekCardio(rides, walks, monday) {
  const sum = (list) => list.filter((x) => inWeek(x.date, monday)).reduce((total, x) => total + x.minutes, 0);
  const ride = sum(rides);
  const walk = sum(walks);
  return { ride, walk, total: ride + walk };
}

// Average speed in km/h to one decimal. It is always worked out from time and distance, never stored.
export const rideSpeed = ({ minutes, km }) => (minutes > 0 && km > 0 ? Math.round(km / minutes * 600) / 10 : null);

export const defaultRideType = (date, startDate) =>
  weekday(date) === 5 && date >= addDays(startDate, INTERVALS_AFTER_DAYS) ? 'intervals' : 'steady';

// ---- Load and progression

export function emptyLoad(mode) {
  if (mode === 'weight') return { kg: null };
  if (mode === 'band') return { bandId: null, bandName: '', variant: '' };
  return { variant: '' };
}

export function loadText(mode, load) {
  if (mode === 'weight') return load.kg == null ? 'вага?' : `${formatNumber(load.kg)} кг`;
  if (mode === 'band') {
    if (!load.bandId) return 'гумка?';
    return load.bandId === 'none' && load.variant ? load.variant : load.bandName;
  }
  return load.variant || 'власна вага';
}

export function lastItem(sessions, exerciseId, beforeDate) {
  const previous = sessions
    .filter((s) => s.date < beforeDate && s.items.some((i) => i.exerciseId === exerciseId && itemDone(i)))
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  return previous ? { date: previous.date, item: previous.items.find((i) => i.exerciseId === exerciseId) } : null;
}

const sameLoad = (mode, sets) => sets.every((set) => loadText(mode, set.load) === loadText(mode, sets[0].load));

// Suggests the load for the next session of an exercise.
// kind: first | repeat | raise | harder
export function suggest(exercise, last, bands, weightStep) {
  const item = last?.item;
  if (!item || item.mode !== exercise.mode || item.unit !== exercise.unit) {
    return { kind: 'first', load: emptyLoad(exercise.mode) };
  }
  const done = item.sets.filter((set) => set.reps > 0);
  const load = { ...done[done.length - 1].load };
  if (exercise.mode === 'band' && load.bandId) {
    const current = bands.find((band) => band.id === load.bandId);
    if (!current) return { kind: 'first', load: emptyLoad('band') };
    load.bandName = current.name;
  }
  const top = done.length >= exercise.sets && done.every((set) => set.reps >= exercise.max) && sameLoad(item.mode, done);
  if (!top) return { kind: 'repeat', load };

  if (exercise.mode === 'weight') {
    return load.kg == null ? { kind: 'repeat', load } : { kind: 'raise', load: { kg: Math.round((load.kg + weightStep) * 100) / 100 } };
  }
  if (exercise.mode === 'band') {
    const current = bands.find((band) => band.id === load.bandId);
    if (!current) return { kind: 'repeat', load };
    const harder = bands.filter((band) => band.level < current.level).sort((a, b) => b.level - a.level)[0];
    if (harder) return { kind: 'raise', load: { bandId: harder.id, bandName: harder.name, variant: '' } };
  }
  return { kind: 'harder', load };
}

// ---- Sessions

// An item keeps its own copy of the plan, so later plan changes do not rewrite history.
function newItem(exercise, load) {
  return {
    exerciseId: exercise.id, name: exercise.name, min: exercise.min, max: exercise.max, unit: exercise.unit,
    mode: exercise.mode, perSide: exercise.perSide, rest: exercise.rest,
    sets: Array.from({ length: exercise.sets }, () => ({ reps: 0, load: { ...load } }))
  };
}

export function workoutExercises(exercises, workout) {
  return exercises.filter((e) => e.workout === workout && !e.archived).sort((a, b) => a.order - b.order);
}

export function buildSession({ id, workout, date, exercises, sessions, bands, weightStep }) {
  return {
    id, workout, date, note: '',
    items: workoutExercises(exercises, workout).map((e) => newItem(e, suggest(e, lastItem(sessions, e.id, date), bands, weightStep).load))
  };
}

// Brings today's unfinished items in line with the current plan. Items with completed sets stay as performed.
export function syncSession(session, context) {
  const fresh = buildSession({ ...context, id: session.id, workout: session.workout, date: session.date });
  const items = fresh.items.map((item) => {
    const existing = session.items.find((i) => i.exerciseId === item.exerciseId);
    if (!existing) return item;
    if (itemDone(existing)) return existing;
    const reusable = existing.mode === item.mode && existing.sets.length === item.sets.length;
    return reusable ? { ...item, sets: existing.sets } : item;
  });
  const removed = session.items.filter((i) => itemDone(i) && !items.some((x) => x.exerciseId === i.exerciseId));
  return { ...session, items: [...items, ...removed] };
}

// What comes after the given set: another set, another exercise, or nothing.
export function nextStep(session, itemIndex) {
  const item = session.items[itemIndex];
  const set = item.sets.findIndex((s) => !s.reps);
  if (set >= 0) return { type: 'set', number: set + 1 };
  const order = session.items.map((_, i) => (itemIndex + 1 + i) % session.items.length).slice(0, -1);
  const index = order.find((i) => session.items[i].sets.some((s) => !s.reps));
  return index === undefined ? { type: 'end' } : { type: 'exercise', name: session.items[index].name, index };
}

// The first release listed the starting bands backwards, as if green helped least and yellow most.
// Returns the bands with that order reversed. Added bands keep their place, and an order the user has changed is left alone.
export function fixBandOrder(bands) {
  const wrong = ['green', 'purple', 'black', 'red', 'yellow'];
  const starting = bands.filter((b) => wrong.includes(b.id)).sort((a, b) => a.level - b.level);
  const untouched = starting.every((b, i) => i === 0 || wrong.indexOf(starting[i - 1].id) < wrong.indexOf(b.id));
  if (!untouched) return bands;
  const levels = new Map(starting.map((b, i) => [b.id, starting[starting.length - 1 - i].level]));
  return bands.map((b) => (levels.has(b.id) ? { ...b, level: levels.get(b.id) } : b));
}

const RENAMED = {
  pullups: ['Підтягування з гумкою', 'Підтягування на кільцях з гумкою'],
  dips: ['Бруси з гумкою', 'Бруси на кільцях з гумкою'],
  plank: ['Планка', 'Планка на кільцях'],
  pushups: ['Віджимання', 'Віджимання на кільцях']
};

// Moves a plan from an earlier release to the ring exercises. Names the user has changed are left alone.
// The handstand push-up has a different load than the dumbbell press, so it replaces that exercise instead of renaming it.
export function moveToRings(exercises) {
  const press = exercises.find((e) => e.id === 'overhead-press' && !e.archived && e.name === 'Жим гантелей стоячи');
  const id = 'ring-handstand-pushups';
  const replace = press && !exercises.some((e) => e.id === id);
  const moved = exercises.map((e) => {
    if (RENAMED[e.id]?.[0] === e.name) return { ...e, name: RENAMED[e.id][1] };
    return replace && e === press ? { ...e, archived: true } : e;
  });
  return replace ? [...moved, { ...press, id, name: 'Віджимання в стійці на кільцях', mode: 'body' }] : moved;
}

const NOW_WITH_BAND = { 'ring-handstand-pushups': 'Віджимання в стійці на кільцях', 'ring-rows': 'Тяга на кільцях до грудей' };

// These ring exercises were first planned with body weight alone; now a band assists them.
// Sets already done without a band stay as they were. A name the user has changed is left alone.
export const addBands = (exercises) => exercises.map((e) =>
  (e.mode === 'body' && NOW_WITH_BAND[e.id] === e.name ? { ...e, name: `${e.name} з гумкою`, mode: 'band' } : e));

// Brings the exercises saved by an earlier version (of the database or a backup) up to date.
export const updateExercises = (exercises, version) => addBands(version < 3 ? moveToRings(exercises) : exercises);

// ---- Backup

// Version 1 copies have the starting bands in the wrong order; versions 1 to 3 have earlier exercises.
export const BACKUP_VERSION = 4;

export function backupDue(data, today) {
  const dates = [...data.sessions.filter(sessionDone), ...data.rides, ...data.walks].map((x) => x.createdAt.slice(0, 10)).sort();
  if (!dates.length) return false;
  const since = data.settings.lastExportAt ? data.settings.lastExportAt.slice(0, 10) : dates[0];
  return diffDays(since, today) >= 14;
}

const fail = (what) => { throw new Error(`Файл не схожий на копію цього додатка: ${what}.`); };
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(toUtc(v)) && addDays(v, 0) === v;
const isId = (v) => typeof v === 'string' && /^[\w-]{1,80}$/.test(v);
const isText = (v) => typeof v === 'string';
const isNum = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const isMode = (v) => ['weight', 'band', 'body'].includes(v);
const isUnit = (v) => ['reps', 'sec'].includes(v);
const isSide = (v) => [null, 'leg', 'arm'].includes(v);
const isStamp = (v) => isText(v) && !Number.isNaN(Date.parse(v));

function isLoad(mode, load) {
  if (!load || typeof load !== 'object') return false;
  if (mode === 'weight') return load.kg === null || isNum(load.kg, 0, 1000);
  if (mode === 'band') return (load.bandId === null || isId(load.bandId)) && isText(load.bandName) && isText(load.variant);
  return isText(load.variant);
}

const isItem = (i) => i && isId(i.exerciseId) && isText(i.name) && isInt(i.min, 1, 3600) && isInt(i.max, i.min, 3600) &&
  isUnit(i.unit) && isMode(i.mode) && isSide(i.perSide) && isInt(i.rest, 0, 3600) && Array.isArray(i.sets) &&
  i.sets.length > 0 && i.sets.every((s) => s && isInt(s.reps, 0, 3600) && isLoad(i.mode, s.load));

const RULES = {
  exercises: (e) => isText(e.name) && e.name && WORKOUTS.includes(e.workout) && isNum(e.order, 0, 1000) && isInt(e.sets, 1, 10) &&
    isInt(e.min, 1, 3600) && isInt(e.max, e.min, 3600) && isUnit(e.unit) && isMode(e.mode) && isSide(e.perSide) &&
    isInt(e.rest, 0, 3600) && typeof e.archived === 'boolean',
  bands: (b) => isText(b.name) && b.name && isNum(b.level, 0, 1000),
  sessions: (s) => isDate(s.date) && WORKOUTS.includes(s.workout) && isText(s.note) && isStamp(s.createdAt) && Array.isArray(s.items) && s.items.every(isItem),
  rides: (r) => isDate(r.date) && isInt(r.minutes, 1, 1440) && isNum(r.km, 0, 1000) && isInt(r.resistance, 1, 16) && ['steady', 'intervals'].includes(r.type) && isStamp(r.createdAt),
  walks: (w) => isDate(w.date) && isInt(w.minutes, 1, 1440) && isStamp(w.createdAt)
};
const LABELS = { exercises: 'вправи', bands: 'гумки', sessions: 'силові', rides: 'велотренажер', walks: 'ходьба' };

// Returns the backup's data, or throws a message that can be shown to the user.
export function readBackup(text) {
  let file;
  try { file = JSON.parse(text); } catch { fail('це не JSON'); }
  if (!file || file.app !== 'training-2' || ![1, 2, 3, BACKUP_VERSION].includes(file.version) || !file.data) fail('невідомий формат');
  const { data } = file;
  const settings = data.settings;
  if (!settings || settings.id !== 'main' || !isDate(settings.startDate) || !isNum(settings.weightStep, 0.1, 100)) fail('пошкоджені налаштування');
  for (const [store, valid] of Object.entries(RULES)) {
    const list = data[store];
    if (!Array.isArray(list) || !list.every((x) => x && isId(x.id) && valid(x))) fail(`пошкоджений розділ «${LABELS[store]}»`);
    if (new Set(list.map((x) => x.id)).size !== list.length) fail(`повтори в розділі «${LABELS[store]}»`);
  }
  if (!data.bands.some((b) => b.id === 'none')) fail('немає варіанта «Без гумки»');
  if (!WORKOUTS.every((w) => data.exercises.some((e) => e.workout === w && !e.archived))) fail('у плані бракує вправ');
  const result = { settings, ...Object.fromEntries(Object.keys(RULES).map((store) => [store, data[store]])) };
  if (file.version < 2) result.bands = fixBandOrder(result.bands);
  if (file.version < 4) result.exercises = updateExercises(result.exercises, file.version);
  return result;
}
