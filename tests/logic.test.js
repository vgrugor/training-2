import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_BANDS, DEFAULT_EXERCISES, DEFAULT_SETTINGS } from '../src/plan.js';
import { addDays, backupDue, buildSession, defaultRideType, fixBandOrder, isDue, moveToRings, lastItem, loadText, nextStep, readBackup, rideSpeed, suggest, syncSession, updateExercises, weekCardio, nextWorkout, weekDays, weekday } from '../src/logic.js';

const exercise = (id) => DEFAULT_EXERCISES.find((e) => e.id === id);
const context = { exercises: DEFAULT_EXERCISES, bands: DEFAULT_BANDS, weightStep: 2.5, sessions: [] };
const make = (workout, date, sessions = []) => ({ ...buildSession({ ...context, sessions, id: `${workout}-${date}`, workout, date }), createdAt: `${date}T10:00:00.000Z` });
function perform(session, id, reps, load) {
  const item = session.items.find((i) => i.exerciseId === id);
  item.sets.forEach((set, i) => { set.reps = reps[i] ?? 0; if (load) set.load = { ...load }; });
  return session;
}
const after = (id, reps, load) => {
  const workout = exercise(id).workout;
  const done = perform(make(workout, '2027-01-04'), id, reps, load);
  return suggest(exercise(id), lastItem([done], id, '2027-01-11'), DEFAULT_BANDS, 2.5);
};

test('the plan starts on a Monday', () => assert.equal(weekday(DEFAULT_SETTINGS.startDate), 0));

const a = (date) => perform(make('A', date), 'plank', [30]);
const b = (date) => perform(make('B', date), 'pushups', [10]);
const c = (date) => perform(make('C', date), 'curls', [10]);

test('the queue continues after the latest workout, across weeks', () => {
  assert.equal(nextWorkout([], '2027-01-04'), 'A');
  assert.equal(nextWorkout([a('2027-01-01')], '2027-01-04'), 'B');
  assert.equal(nextWorkout([a('2027-01-01'), b('2027-01-04')], '2027-01-06'), 'C');
  assert.equal(nextWorkout([c('2027-01-06'), b('2027-01-04'), a('2027-01-01')], '2027-01-08'), 'A');
  assert.equal(nextWorkout([a('2027-01-04')], '2027-02-15'), 'B');
});

test('a session without completed sets does not count', () => assert.equal(nextWorkout([make('A', '2027-01-04')], '2027-01-04'), 'A'));

test('the week shows what was done and continues the queue on the strength days left', () => {
  const show = (sessions, date) => weekDays(sessions, date).map((d) => (d.done.length ? `${d.done.join()}!` : d.planned || '-')).join(' ');
  assert.equal(show([], '2027-01-04'), 'A - B - C - -');
  assert.equal(show([a('2027-01-01')], '2027-01-02'), '- - - - A! - -');
  assert.equal(show([a('2027-01-01')], '2027-01-04'), 'B - C - A - -');
  assert.equal(show([a('2027-01-05')], '2027-01-05'), '- A! B - C - -');
  assert.equal(show([a('2027-01-06')], '2027-01-06'), '- - A! - B - -');
  assert.equal(show([a('2027-01-04'), b('2027-01-05')], '2027-01-05'), 'A! B! - - C - -');
});

test('strength is due until the week has as many workouts as strength days, never before the plan starts', () => {
  assert.equal(isDue([], '2027-01-01', '2027-01-04'), false);
  assert.equal(isDue([a('2027-01-01')], '2027-01-04', '2027-01-04'), true);
  assert.equal(isDue([], '2027-01-05', '2027-01-04'), true);
  assert.equal(isDue([a('2027-01-04')], '2027-01-05', '2027-01-04'), false);
  assert.equal(isDue([a('2027-01-04')], '2027-01-06', '2027-01-04'), true);
});

test('dumbbells go up by the step once every set is at the top', () => {
  assert.deepEqual(after('romanian-deadlift', [12, 12, 12], { kg: 10 }), { kind: 'raise', load: { kg: 12.5 } });
  assert.deepEqual(after('romanian-deadlift', [12, 12, 11], { kg: 10 }), { kind: 'repeat', load: { kg: 10 } });
  assert.equal(after('romanian-deadlift', [12, 12], { kg: 10 }).kind, 'repeat');
});

test('sets with different loads do not count as the top', () => {
  const session = perform(make('B', '2027-01-06'), 'romanian-deadlift', [12, 12, 12], { kg: 10 });
  session.items[0].sets[2].load = { kg: 7.5 };
  assert.deepEqual(suggest(exercise('romanian-deadlift'), lastItem([session], 'romanian-deadlift', '2027-01-13'), DEFAULT_BANDS, 2.5), { kind: 'repeat', load: { kg: 7.5 } });
});

test('bands get weaker, and without a band a variant is suggested', () => {
  assert.equal(after('pullups', [8, 8, 8], { bandId: 'green', bandName: 'Зелена', variant: '' }).load.bandId, 'purple');
  assert.equal(after('pullups', [8, 8, 8], { bandId: 'yellow', bandName: 'Жовта', variant: '' }).load.bandId, 'none');
  assert.equal(after('pullups', [8, 8, 8], { bandId: 'none', bandName: 'Без гумки', variant: '' }).kind, 'harder');
  assert.equal(after('plank', [45, 45, 45], { variant: '' }).kind, 'harder');
});

const ids = (bands) => [...bands].sort((x, y) => x.level - y.level).map((x) => x.id);
const WRONG = ['none', 'green', 'purple', 'black', 'red', 'yellow'].map((id, level) => ({ id, name: id, level }));
const RIGHT = ['none', 'yellow', 'red', 'black', 'purple', 'green'];

test('green helps most, yellow least, and the old order is reversed once', () => {
  assert.deepEqual(ids(DEFAULT_BANDS), RIGHT);
  assert.deepEqual(ids(fixBandOrder(WRONG)), RIGHT);
  assert.deepEqual(ids(fixBandOrder(fixBandOrder(WRONG))), RIGHT);
  const added = WRONG.map((x) => (x.level > 2 ? { ...x, level: x.level + 1 } : x)).concat({ id: 'mine', name: 'mine', level: 3 });
  assert.deepEqual(ids(fixBandOrder(added)), ['none', 'yellow', 'red', 'mine', 'black', 'purple', 'green']);
  const changed = WRONG.map((x) => ({ ...x, level: { none: 0, purple: 1, green: 2, black: 3, red: 4, yellow: 5 }[x.id] }));
  assert.deepEqual(fixBandOrder(changed), changed);
});

const OLD_NAMES = { pullups: 'Підтягування з гумкою', dips: 'Бруси з гумкою', plank: 'Планка', pushups: 'Віджимання' };
const NO_BAND = { 'ring-handstand-pushups': 'Віджимання в стійці на кільцях', 'ring-rows': 'Тяга на кільцях до грудей' };
const RING_PLAN = DEFAULT_EXERCISES.map((e) => (NO_BAND[e.id] ? { ...e, name: NO_BAND[e.id], mode: 'body' } : e));
const OLD_PLAN = RING_PLAN.map((e) => (e.id === 'ring-handstand-pushups'
  ? { ...e, id: 'overhead-press', name: 'Жим гантелей стоячи', mode: 'weight' } : { ...e, name: OLD_NAMES[e.id] || e.name }));

test('an earlier plan moves to the ring exercises, and changed names are kept', () => {
  const moved = updateExercises(OLD_PLAN, 2);
  const active = (list) => list.filter((e) => !e.archived).sort((x, y) => x.id.localeCompare(y.id));
  assert.deepEqual(active(moved), active(DEFAULT_EXERCISES));
  assert.equal(moved.find((e) => e.id === 'overhead-press').archived, true);
  assert.deepEqual(updateExercises(moved, 2), moved);
  const own = OLD_PLAN.map((e) => (['plank', 'overhead-press'].includes(e.id) ? { ...e, name: 'Моя вправа' } : e));
  assert.deepEqual(moveToRings(own).filter((e) => e.name === 'Моя вправа').map((e) => [e.id, e.archived]), [['plank', false], ['overhead-press', false]]);
});

test('two ring exercises get a band, and their earlier sets do not set the load', () => {
  assert.deepEqual(updateExercises(RING_PLAN, 3), DEFAULT_EXERCISES);
  for (const id of Object.keys(NO_BAND)) {
    const renamed = RING_PLAN.map((e) => (e.id === id ? { ...e, name: 'Моя вправа' } : e));
    assert.deepEqual(updateExercises(renamed, 3).find((e) => e.id === id), renamed.find((e) => e.id === id));
    const before = buildSession({ ...context, exercises: RING_PLAN, id: 'b', workout: 'B', date: '2027-01-04' });
    perform(before, id, [12, 12, 12]);
    assert.equal(suggest(exercise(id), lastItem([before], id, '2027-01-11'), DEFAULT_BANDS, 2.5).kind, 'first');
    assert.equal(after(id, [12, 12, 12], { bandId: 'green', bandName: 'Зелена', variant: '' }).load.bandId, 'purple');
  }
});

test('the first time has no suggested load', () => {
  assert.deepEqual(suggest(exercise('curls'), null, DEFAULT_BANDS, 2.5), { kind: 'first', load: { kg: null } });
  assert.equal(loadText('weight', { kg: 12.5 }), '12,5 кг');
});

test('plan changes reach unfinished items of a session but not completed ones', () => {
  const session = perform(make('A', '2027-01-04'), 'pullups', [5]);
  const exercises = DEFAULT_EXERCISES.map((e) => (e.workout === 'A' ? { ...e, sets: 4 } : e)).map((e) => (e.id === 'dips' ? { ...e, archived: true } : e));
  const synced = syncSession(session, { ...context, exercises });
  assert.equal(synced.items[0].sets.length, 3);
  assert.equal(synced.items[1].exerciseId, 'bulgarian-squats');
  assert.equal(synced.items[1].sets.length, 4);
});

test('the next step is a set, then an exercise, then the end', () => {
  const session = perform(make('C', '2027-01-08'), 'goblet-squats', [10]);
  assert.deepEqual(nextStep(session, 0), { type: 'set', number: 2 });
  perform(session, 'goblet-squats', [10, 10, 10]);
  assert.equal(nextStep(session, 0).name, exercise('chinups').name);
  session.items.forEach((i) => i.sets.forEach((s) => { s.reps = 9; }));
  assert.equal(nextStep(session, 0).type, 'end');
});

test('weekly cardio adds rides and walks of that week only', () => {
  const walks = [{ date: '2027-01-04', minutes: 10 }, { date: '2027-01-04', minutes: 15 }, { date: '2027-01-11', minutes: 99 }];
  assert.deepEqual(weekCardio([{ date: '2027-01-10', minutes: 40 }], walks, '2027-01-04'), { ride: 40, walk: 25, total: 65 });
});

test('average speed comes from time and distance', () => {
  assert.equal(rideSpeed({ minutes: 40, km: 15.5 }), 23.3);
  assert.equal(rideSpeed({ minutes: 45, km: 18 }), 24);
  assert.equal(rideSpeed({ minutes: 40, km: 0 }), null);
  assert.equal(rideSpeed({ minutes: 0, km: 5 }), null);
  assert.equal(rideSpeed({ minutes: 40, km: NaN }), null);
});

test('intervals are offered on Saturdays after four weeks', () => {
  assert.equal(defaultRideType('2027-01-30', '2027-01-04'), 'steady');
  assert.equal(defaultRideType('2027-02-02', '2027-01-04'), 'steady');
  assert.equal(defaultRideType('2027-02-06', '2027-01-04'), 'intervals');
});

const data = () => ({ settings: { ...DEFAULT_SETTINGS }, exercises: DEFAULT_EXERCISES, bands: DEFAULT_BANDS, sessions: [perform(make('A', '2027-01-04'), 'plank', [30])], rides: [], walks: [] });

test('the backup reminder appears 14 days after the first record or the last copy', () => {
  const d = data();
  assert.equal(backupDue({ ...d, sessions: [] }, '2027-03-01'), false);
  assert.equal(backupDue(d, '2027-01-17'), false);
  assert.equal(backupDue(d, '2027-01-18'), true);
  d.settings.lastExportAt = '2027-01-18T10:00:00.000Z';
  assert.equal(backupDue(d, addDays('2027-01-18', 13)), false);
});

test('a backup round-trips and damaged files are refused', () => {
  const file = (d, extra = {}) => JSON.stringify({ app: 'training-2', version: 1, data: d, ...extra });
  assert.deepEqual(readBackup(file(data())), data());
  assert.deepEqual(ids(readBackup(file({ ...data(), bands: WRONG })).bands), RIGHT);
  assert.deepEqual(ids(readBackup(file(data(), { version: 2 })).bands), RIGHT);
  assert.deepEqual(readBackup(file({ ...data(), exercises: OLD_PLAN }, { version: 2 })).exercises, updateExercises(OLD_PLAN, 2));
  assert.deepEqual(readBackup(file({ ...data(), exercises: RING_PLAN }, { version: 3 })).exercises, DEFAULT_EXERCISES);
  assert.throws(() => readBackup('hello'), /не JSON/);
  assert.throws(() => readBackup(file(data(), { app: 'other' })), /невідомий формат/);
  assert.throws(() => readBackup(file({ ...data(), walks: [{ id: 'w', date: '2027-02-31', minutes: 5, createdAt: '2027-01-01' }] })), /Ходьба|ходьба/);
  assert.throws(() => readBackup(file({ ...data(), exercises: [] })), /бракує вправ/);
});
