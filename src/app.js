import * as db from './db.js';
import { WORKOUTS, WEEK, DURATION, CARDIO_TARGET, WALK_TARGET } from './plan.js';
import {
  isoDate, addDays, diffDays, weekday, weekStart, inWeek, formatRest, formatNumber, itemDone, sessionDone, nextWorkout, weekStrength, weekDays, isDue, rideSpeed,
  trainedOn, weekCardio, defaultRideType, loadText, lastItem, suggest, workoutExercises, buildSession, syncSession, nextStep,
  backupDue, readBackup, BACKUP_VERSION
} from './logic.js';
import { esc, lineChart, plateChart, bandChart, cardioChart } from './charts.js';
import { bandColor, dial, dumbbell, exerciseKind, sign } from './objects.js';

const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const ON_DAY = { 0: 'у понеділок', 2: 'у середу', 4: "у п'ятницю" };
const SIDE = {
  leg: 'Підхід = обидві ноги, потім відпочинок. Між ногами до 30 с, за бажанням.',
  arm: 'Підхід = обидві руки, потім відпочинок. Між руками до 30 с, за бажанням.'
};
const MODE = { weight: 'Вага гантелі', band: 'Гумка', body: 'Власна вага' };
const RIDE_TYPE = { steady: 'Спокійний темп', intervals: 'Інтервали' };
const speedText = (ride) => { const speed = rideSpeed(ride); return speed == null ? '' : `${formatNumber(speed)} км/год`; };
const RESUME_MS = 3 * 60 * 60 * 1000;

const $ = (selector, root = document) => root.querySelector(selector);
const view = $('#view');
const sheet = $('#sheet');
const today = () => isoDate(new Date());
const newId = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const dateText = (iso, options = { day: 'numeric', month: 'long' }) =>
  new Intl.DateTimeFormat('uk-UA', { timeZone: 'UTC', ...options }).format(new Date(`${iso}T00:00:00Z`));
const shortDate = (iso) => `${iso.slice(8)}.${iso.slice(5, 7)}`;
const unit = (item) => (item.unit === 'sec' ? ' с' : '');
const range = (item) => `${item.min === item.max ? item.min : `${item.min}–${item.max}`}${unit(item)}`;
const sideText = (item) => ({ leg: ' на ногу', arm: ' на руку' })[item.perSide] || '';
const repsText = (item) => item.sets.map((set) => set.reps || '–').join(' / ') + unit(item);

let data;
let session = null;        // the session on the workout screen; unsaved until the first change
let active = 0;            // the exercise shown on the workout screen
let resting = '';          // what comes next, shown on the dial after a completed set
let sheetState = null;
let historyFilter = 'all';
let progressExercise = null;
let installPrompt = null;
let shownDate = today();

// ---- Saving

const toastBox = $('#toast');
let toastTimer;
function toast(text, isError = false) {
  const box = toastBox;
  // A modal dialog covers the rest of the page, so the message moves into it while it is open.
  (sheet.open ? sheet : document.body).append(box);
  box.textContent = text;
  box.className = isError ? 'show error' : 'show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.className = ''; }, isError ? 8000 : 2500);
}

async function guard(work) {
  try {
    await work();
    return true;
  } catch (error) {
    console.error(error);
    toast('Не вдалося зберегти. Перевірте вільне місце на телефоні.', true);
    return false;
  }
}

function upsert(list, record) {
  const index = list.findIndex((x) => x.id === record.id);
  if (index < 0) list.push(record);
  else list[index] = record;
}

async function save(store, record) {
  const ok = await guard(() => db.put(store, record));
  if (ok) upsert(data[store], record);
  return ok;
}

// The screen updates at once; the record goes to storage right after.
function saveSession() {
  session.createdAt ??= new Date().toISOString();
  upsert(data.sessions, session);
  return guard(() => db.put('sessions', session));
}

// ---- Routing

const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

const SCREENS = { today: renderToday, history: renderHistory, progress: renderProgress, plan: renderPlan };

function render() {
  const [screen, workout, date] = location.hash.replace(/^#\/?/, '').split('/');
  const isWorkout = screen === 'workout' && WORKOUTS.includes(workout) && /^\d{4}-\d{2}-\d{2}$/.test(date || '');
  const current = isWorkout ? 'workout' : SCREENS[screen] ? screen : 'today';
  document.body.dataset.screen = current;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === `#/${current}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  hideTip();
  shownDate = today();
  if (isWorkout) {
    openSession(workout, date);
    renderWorkout();
  } else {
    session = null;
    resting = '';
    SCREENS[current]();
  }
}

window.addEventListener('hashchange', () => {
  if (sheet.open) sheet.close();
  try { localStorage.setItem('training-2:screen', JSON.stringify({ hash: location.hash, at: Date.now() })); } catch { /* optional */ }
  resting = '';
  render();
  window.scrollTo(0, 0);
});

// ---- Today

function weekStrip(date) {
  return `<ol class="week">${weekDays(data.sessions, date).map((day, i) => {
    const cardio = [data.rides.some((r) => r.date === day.date) && 'вело', data.walks.some((w) => w.date === day.date) && 'хода'].filter(Boolean);
    // A workout that is still ahead today stays visible, even if there was already a ride or a walk.
    const did = [...day.done, ...cardio];
    const past = day.date < date;
    const planned = day.planned || (day.kind === 'ride' && !past && !cardio.includes('вело') ? 'вело' : null);
    const showDone = day.done.length > 0 || (!planned && did.length > 0);
    const main = showDone ? did[0] : planned || (past ? '–' : '·');
    const note = showDone ? ['✓', ...did.slice(1)].join(' ') : did.length ? `✓ ${did.join(' ')}` : '';
    const label = [did.length && `зроблено ${did.join(', ')}`, !showDone && planned && `за планом ${planned}`].filter(Boolean).join(', ') || (past ? 'без записів' : 'відпочинок');
    return `<li class="${day.date === date ? 'now' : ''} ${showDone ? 'did' : ''}" aria-label="${DAYS[i]}: ${label}"><span>${DAYS[i]}</span><b>${main}</b><small>${note}</small></li>`;
  }).join('')}</ol>`;
}

const exerciseLines = (workout) => `<ul class="lines">${workoutExercises(data.exercises, workout).map((e) =>
  `<li><span>${sign(e)}${esc(e.name)}</span><b>${e.sets}×${range(e)}</b></li>`).join('')}</ul>`;

function strengthCard(date) {
  const doneToday = data.sessions.filter((s) => s.date === date && sessionDone(s));
  const next = nextWorkout(data.sessions, date);
  // With no strength days left this week, the queue goes on next Monday.
  const upcoming = weekDays(data.sessions, date).find((day) => day.planned && day.date > date);
  const nextDay = ON_DAY[upcoming ? weekday(upcoming.date) : 0];
  const start = data.settings.startDate;
  const cards = doneToday.map((s) => `<section class="card"><h2>Тренування ${s.workout} зроблено ✓</h2>
    <p>${s.items.filter(itemDone).length} з ${s.items.length} вправ. Ще ходьба ${WALK_TARGET} хв, якщо не було.</p>
    <a class="button secondary" href="#/workout/${s.workout}/${date}">Відкрити запис</a></section>`);
  const others = (main) => `<p class="others">${main ? 'Інше' : 'Почати'} тренування: ${WORKOUTS.filter((w) => w !== main).map((w) =>
    `<a class="chip" href="#/workout/${w}/${date}" aria-label="Тренування ${w}">${w}</a>`).join(' ')}</p>`;

  if (doneToday.length) return cards.join('') + `<p class="muted">Наступне силове: ${next}, ${nextDay}.</p>`;

  const due = isDue(data.sessions, date, start);
  const late = due && WEEK[weekday(date)].kind !== 'strength';
  const weekDone = weekStrength(data.sessions, date).length >= 3;
  const when = due
    ? late ? 'Силове цього тижня пропущено. Можна зробити сьогодні.' : `${DURATION[next]} хв разом із розминкою, потім ходьба ${WALK_TARGET} хв`
    : date < start ? `План починається ${dateText(start)}. Почати можна й раніше.` : `${weekDone ? 'Усі три силові цього тижня є. ' : ''}Наступне силове ${nextDay}.`;
  return `<section class="card ${due ? 'main' : ''}" data-card="strength">
    <h2>Тренування ${next}</h2><p>${when}</p>
    ${trainedOn(data.sessions, addDays(date, -1)) ? '<p class="note">Учора вже було силове. Краще дати собі день між тренуваннями.</p>' : ''}
    ${exerciseLines(next)}
    <a class="button ${due ? '' : 'secondary'}" href="#/workout/${next}/${date}">${data.sessions.some((s) => s.workout === next && s.date === date) ? 'Продовжити' : due ? 'Почати тренування' : 'Почати зараз'}</a>
    ${others(next)}</section>`;
}

function renderToday() {
  const date = today();
  const plan = WEEK[weekday(date)];
  const cardio = weekCardio(data.rides, data.walks, weekStart(date));
  const rideToday = data.rides.some((r) => r.date === date);
  const started = date >= data.settings.startDate;
  const strength = strengthCard(date);
  const week = weekStrength(data.sessions, date).length;
  const ride = plan.kind === 'ride' && started && !rideToday ? `<section class="card main"><h2>Велотренажер, ${plan.minutes} хв</h2>
    <p>${RIDE_TYPE[defaultRideType(date, data.settings.startDate)]}</p>
    <button class="button" data-act="ride">Записати велотренажер</button></section>` : '';
  const off = plan.kind === 'rest' && started ? '<p class="muted">За планом відпочинок. За бажанням легка прогулянка.</p>' : '';
  const left = CARDIO_TARGET.min - cardio.total;
  view.innerHTML = `<header><h1>${esc(dateText(date, { weekday: 'long', day: 'numeric', month: 'long' }))}</h1><span class="muted">силові ${week} з 3</span></header>
    ${dumbbell(Math.min(week, 3), isDue(data.sessions, date, data.settings.startDate))}
    ${weekStrip(date)}
    ${backupDue(data, date) ? '<section class="note row"><span>Копії даних не було вже 14 днів.</span><button class="link" data-act="share">Зберегти копію</button></section>' : ''}
    ${off}${ride}${strength}
    <section class="card"><h2>Кардіо за тиждень</h2>
      <p class="figure"><b>${cardio.total}</b> із ${CARDIO_TARGET.min}–${CARDIO_TARGET.max} хв</p>
      <div class="meter" role="img" aria-label="${cardio.total} хв із ${CARDIO_TARGET.min}"><i style="width:${Math.min(100, cardio.total / CARDIO_TARGET.max * 100)}%"></i><u style="left:${CARDIO_TARGET.min / CARDIO_TARGET.max * 100}%"></u></div>
      <p class="muted">${left > 0 ? `Ще ${left} хв до мінімуму.` : 'Тижневу ціль виконано.'} Вело ${cardio.ride} хв, ходьба ${cardio.walk} хв.</p>
      <div class="pair"><button class="button secondary" data-act="ride">+ Вело</button><button class="button secondary" data-act="walk">+ Ходьба</button></div>
    </section>
    ${installPrompt ? '<button class="button secondary" data-act="install">Встановити на телефон</button>' : ''}`;
}

// ---- Workout

const context = () => ({ exercises: data.exercises, sessions: data.sessions, bands: data.bands, weightStep: data.settings.weightStep });

function openSession(workout, date) {
  if (session?.workout === workout && session.date === date) return;
  const existing = data.sessions.find((s) => s.workout === workout && s.date === date);
  if (!existing) session = buildSession({ ...context(), id: newId('session'), workout, date });
  else session = date === today() ? syncSession(existing, context()) : structuredClone(existing);
  active = Math.max(0, session.items.findIndex((i) => i.sets.some((s) => !s.reps)));
}

function hintText(exercise, last, hint) {
  if (hint.kind === 'first') return { weight: 'Перший раз: вкажіть вагу однієї гантелі.', band: 'Перший раз: виберіть гумку.', body: '' }[exercise.mode];
  const load = loadText(exercise.mode, hint.load);
  if (hint.kind === 'raise') return `Верхня межа взята. Спробуйте: ${load}, від ${exercise.min} повторів.`;
  if (hint.kind === 'harder') return 'Верхня межа взята. Час ускладнити: впишіть варіант у навантаженні.';
  return 'Навантаження те саме, додавайте повтори.';
}

// The load of the sets that are still ahead. Weight changes right here; a band or a variant opens the set.
function loadPanel(item, i) {
  const j = item.sets.findIndex((s) => !s.reps);
  if (j < 0) return '';
  const { load } = item.sets[j];
  const text = esc(loadText(item.mode, load));
  if (item.mode === 'weight') return `<div class="panel load"><button data-act="weight" data-step="-1" data-item="${i}" data-set="${j}" aria-label="Менша вага">−</button>
    <button class="value" data-act="set" data-item="${i}" data-set="${j}" aria-label="Вага: ${text}. Змінити"><b>${load.kg == null ? 'Вкажіть вагу' : text}</b><small>одна гантель</small></button>
    <button data-act="weight" data-step="1" data-item="${i}" data-set="${j}" aria-label="Більша вага">+</button></div>`;
  const swatch = item.mode === 'band' && load.bandId ? `<i class="swatch" style="--band:${bandColor(load.bandId)}"></i>` : '';
  const shown = item.mode === 'band' && !load.bandId ? 'Виберіть гумку' : text;
  return `<button class="panel pick-load" data-act="set" data-item="${i}" data-set="${j}">${swatch}<span><small>${item.mode === 'band' ? 'Гумка' : 'Варіант'}</small><b>${shown}</b></span><em>Змінити</em></button>`;
}

function renderWorkout() {
  const scroll = window.scrollY;
  active = Math.min(active, session.items.length - 1);
  const i = active;
  const item = session.items[i];
  const last = lastItem(data.sessions, item.exerciseId, session.date);
  const hint = suggest({ ...item, sets: item.sets.length }, last, data.bands, data.settings.weightStep);
  const text = hintText(item, last, hint);
  const next = nextStep(session, i);
  const load = (item.sets.find((s) => !s.reps) || item.sets[item.sets.length - 1]).load;
  const started = session.items.some(itemDone);
  view.innerHTML = `<header class="top"><a class="back" href="#/today" aria-label="Назад до сьогодні">‹</a><h1>Тренування ${session.workout}</h1>
    <label class="date"><span class="sr">Дата тренування</span><input type="date" id="sessionDate" value="${session.date}" max="${today()}"></label></header>
    <div class="strip" role="group" aria-label="Вправи">${session.items.map((x, n) => {
      const done = x.sets.filter((s) => s.reps).length;
      return `<button data-act="show" data-index="${n}" data-id="${esc(x.exerciseId)}" aria-pressed="${n === i}" aria-label="${esc(`${n + 1}. ${x.name}, зроблено ${done} з ${x.sets.length}`)}">${sign(x)}<span>${x.sets.map((s) => `<i class="${s.reps ? 'on' : ''}"></i>`).join('')}</span></button>`;
    }).join('')}</div>
    ${started ? '' : '<details class="warmup"><summary>Розминка 5–7 хв</summary><p>Легкий рух, оберти плечима й 1–2 легкі підходи перших вправ.</p></details>'}
    <section class="exercise" data-exercise="${esc(item.exerciseId)}">
      <h2>${esc(item.name)}</h2>
      <p class="goal">Ціль${sideText(item)} <b>${item.sets.length}×${range(item)}</b></p>
      <div class="dial ${resting ? 'lit' : ''}">${dial({ kind: exerciseKind(item), band: load.bandId, sets: item.sets.map((s) => s.reps > 0) })}
        <p role="status"><b>${formatRest(item.rest)}</b>відпочинок<small>${esc(resting)}</small></p></div>
      ${last ? `<p class="last">Минулого разу, ${shortDate(last.date)}: <b>${repsText(last.item)}</b>, ${esc([...new Set(last.item.sets.filter((s) => s.reps).map((s) => loadText(last.item.mode, s.load)))].join(', '))}</p>` : ''}
      ${text ? `<p class="${['raise', 'harder'].includes(hint.kind) ? 'hint' : 'muted'}">${esc(text)}</p>` : ''}
      ${loadPanel(item, i)}
      <div class="sets">${item.sets.map((set, j) => `<button class="set ${set.reps ? 'done' : ''}" data-act="set" data-item="${i}" data-set="${j}" aria-label="${esc(`${item.name}, підхід ${j + 1}: ${set.reps}${unit(item)}, ${loadText(item.mode, set.load)}`)}">
        <span>Підхід ${j + 1}</span><b>${set.reps}</b><small>${esc(loadText(item.mode, set.load))}</small></button>`).join('')}</div>
      ${item.perSide ? `<p class="muted">${SIDE[item.perSide]}</p>` : ''}
      ${next.type === 'exercise' ? `<button class="button ${resting && item.sets.every((s) => s.reps) ? '' : 'secondary'}" data-act="show" data-index="${next.index}">Далі: ${esc(next.name)}</button>` : ''}
      ${next.type === 'end' ? `<p class="hint">Усі підходи записано. Лишилася ходьба ${WALK_TARGET} хв.</p>` : ''}
    </section>
    <section class="card"><label>Нотатка<textarea id="note" rows="2" maxlength="1000" placeholder="За бажанням">${esc(session.note)}</textarea></label>
      <p class="muted">Усе зберігається саме. Після силового: ходьба ${WALK_TARGET} хв.</p>
      <div class="pair"><button class="button secondary" data-act="walk">+ Ходьба</button>
      ${data.sessions.some((s) => s.id === session.id) ? '<button class="button danger" data-act="delete-session">Видалити</button>' : ''}</div></section>`;
  window.scrollTo(0, scroll);
}

function loadEditor(mode, load) {
  if (mode === 'weight') return `<div class="stepper"><button type="button" data-act="kg" data-step="-1" aria-label="Менше">−</button>
    <label><span class="sr">Вага однієї гантелі, кг</span><input id="kg" type="text" inputmode="decimal" autocomplete="off" value="${load.kg == null ? '' : formatNumber(load.kg)}" placeholder="вага"> кг</label>
    <button type="button" data-act="kg" data-step="1" aria-label="Більше">+</button></div>`;
  const variant = `<label>Варіант<input id="variant" type="text" maxlength="60" autocomplete="off" value="${esc(load.variant)}" placeholder="напр. «ноги вище» або «+5 кг»"></label>`;
  if (mode === 'body') return variant;
  return `<div class="chips" role="group" aria-label="Гумка">${[...data.bands].sort((a, b) => a.level - b.level).map((band) =>
    `<button type="button" class="chip band" data-act="band" data-id="${esc(band.id)}" aria-pressed="${band.id === load.bandId}">${band.id === 'none' ? '' : `<i class="swatch" style="--band:${bandColor(band.id)}"></i>`}${esc(band.name)}</button>`).join('')}</div>${load.bandId === 'none' ? variant : ''}`;
}

function showSheet(html, state = null) {
  sheetState = state;
  sheet.innerHTML = html;
  if (!sheet.open) sheet.showModal();
}

const sheetHead = (title) => `<div class="sheet-head"><h2>${esc(title)}</h2><button type="button" class="link" data-act="close">Закрити</button></div>`;

function renderSetSheet() {
  const { item: i, set: j } = sheetState;
  const item = session.items[i];
  const set = item.sets[j];
  const step = item.unit === 'sec' ? 5 : 1;
  const top = item.unit === 'sec' ? Math.max(90, item.max + 30) : Math.max(19, item.max + 4);
  const numbers = [];
  for (let n = 0; n <= top; n += step) numbers.push(n);
  showSheet(`${sheetHead(`${item.name}, підхід ${j + 1}`)}
    ${loadEditor(item.mode, set.load)}
    <p class="muted">${item.unit === 'sec' ? 'Секунди' : 'Повтори'}, ціль ${range(item)}${item.perSide ? '. Одне число, за слабшою стороною' : ''}. 0 означає «ще не зроблено».</p>
    <div class="numbers">${numbers.map((n) => `<button type="button" data-act="reps" data-value="${n}" class="${n >= item.min && n <= item.max ? 'target' : ''}" aria-pressed="${n === set.reps}">${n}</button>`).join('')}</div>
    <form class="inline" data-form="reps"><label>Інше число<input name="reps" type="number" inputmode="numeric" min="0" max="3600" step="1" required></label><button class="button secondary">Записати</button></form>`, sheetState);
}

// A new load applies to this set and to the sets that are not done yet.
function changeLoad(patch) {
  const { item: i, set: j } = sheetState;
  const sets = session.items[i].sets;
  const load = { ...sets[j].load, ...patch };
  sets.forEach((set, index) => { if (index === j || (index > j && !set.reps)) set.load = { ...load }; });
  return saveSession();
}

async function setReps(value) {
  const { item: i, set: j } = sheetState;
  const item = session.items[i];
  const before = item.sets[j].reps;
  item.sets[j].reps = value;
  // The card shows the number only once it is stored: the phone may be locked right after the tap.
  if (!await saveSession()) { item.sets[j].reps = before; return; }
  const next = nextStep(session, i);
  resting = !value || next.type === 'end' ? '' : next.type === 'set' ? `далі підхід ${next.number}` : 'далі нова вправа';
  sheet.close();
  renderWorkout();
  $('.dial').scrollIntoView({ block: 'nearest' });
}

const parseKm = (text) => (text.trim() ? Number(text.trim().replace(',', '.')) : NaN);

function parseKg(text) {
  const value = Number(text.trim().replace(',', '.'));
  return text.trim() && Number.isFinite(value) && value >= 0 && value <= 1000 ? Math.round(value * 100) / 100 : null;
}

async function moveSession(input) {
  const date = input.value;
  if (!date || date === session.date) { input.value = session.date; return; }
  if (date > today()) { input.value = session.date; toast('Дата не може бути в майбутньому.', true); return; }
  const saved = data.sessions.some((s) => s.id === session.id);
  if (saved && data.sessions.some((s) => s.id !== session.id && s.workout === session.workout && s.date === date)) {
    input.value = session.date;
    toast(`За цю дату вже є тренування ${session.workout}.`, true);
    return;
  }
  if (saved) {
    session.date = date;
    await saveSession();
  }
  location.replace(`#/workout/${session.workout}/${date}`);
}

// ---- Rides and walks

const dateField = (value) => `<label>Дата<input name="date" type="date" value="${value}" max="${today()}" required></label>`;
const deleteButton = (act, id) => (id ? `<button type="button" class="button danger" data-act="${act}" data-id="${esc(id)}">Видалити</button>` : '');

function rideSheet(ride) {
  const last = [...data.rides].sort((a, b) => b.date.localeCompare(a.date))[0];
  const date = ride?.date || today();
  const type = ride?.type || defaultRideType(date, data.settings.startDate);
  const resistance = ride?.resistance || last?.resistance;
  showSheet(`${sheetHead('Велотренажер')}<form data-form="ride">${dateField(date)}
    <div class="pair"><label>Час, хв<input name="minutes" type="number" inputmode="numeric" min="1" max="1440" step="1" required value="${ride?.minutes ?? ''}"></label>
    <label>Відстань, км<input name="km" type="text" inputmode="decimal" autocomplete="off" required value="${ride ? formatNumber(ride.km) : ''}"></label></div>
    <p class="muted">Середня швидкість: <output id="speed">${ride && speedText(ride) || '–'}</output></p>
    <fieldset><legend>Опір (основний)</legend><div class="numbers">${Array.from({ length: 16 }, (_, i) => i + 1).map((n) =>
      `<label class="pick"><input type="radio" name="resistance" value="${n}" required ${n === resistance ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div></fieldset>
    <fieldset><legend>Тип</legend><div class="pair">${Object.entries(RIDE_TYPE).map(([value, label]) =>
      `<label class="pick"><input type="radio" name="type" value="${value}" ${value === type ? 'checked' : ''}><span>${label}</span></label>`).join('')}</div>
      <p class="muted">Спокійний: можете говорити реченнями, не задихаючись.</p></fieldset>
    <button class="button">Зберегти</button>${deleteButton('delete-ride', ride?.id)}</form>`, { record: ride });
}

function walkSheet(walk) {
  showSheet(`${sheetHead('Ходьба')}<form data-form="walk">${dateField(walk?.date || session?.date || today())}
    <label>Час, хв<input name="minutes" type="number" inputmode="numeric" min="1" max="1440" step="1" required value="${walk?.minutes ?? ''}"></label>
    <div class="chips">${[10, 15, 20, 25, 30].map((n) => `<button type="button" class="chip" data-act="walk-minutes" data-value="${n}">${n}</button>`).join('')}</div>
    <button class="button">Зберегти</button>${deleteButton('delete-walk', walk?.id)}</form>`, { record: walk });
}

// ---- History

function renderHistory() {
  const entries = [
    ...data.sessions.filter(sessionDone).map((s) => ({ kind: 'strength', date: s.date, at: s.createdAt, title: `Тренування ${s.workout}`,
      text: s.items.map((i) => `${i.name}: ${itemDone(i) ? repsText(i) : 'пропущено'}`), note: s.note, link: `href="#/workout/${s.workout}/${s.date}"` })),
    ...data.rides.map((r) => ({ kind: 'ride', date: r.date, at: r.createdAt, title: 'Велотренажер',
      text: [[`${r.minutes} хв`, `${formatNumber(r.km)} км`, speedText(r), `опір ${r.resistance}`].filter(Boolean).join(', '), RIDE_TYPE[r.type]], act: 'ride', id: r.id })),
    ...data.walks.map((w) => ({ kind: 'walk', date: w.date, at: w.createdAt, title: 'Ходьба', text: [`${w.minutes} хв`], act: 'walk', id: w.id }))
  ].filter((e) => historyFilter === 'all' || e.kind === historyFilter)
    .sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at));
  const filters = { all: 'Усе', strength: 'Силові', ride: 'Вело', walk: 'Ходьба' };
  let day = '';
  view.innerHTML = `<header><h1>Історія</h1><button class="link" data-act="add">+ Додати</button></header>
    <div class="chips" role="group" aria-label="Фільтр">${Object.entries(filters).map(([key, label]) =>
      `<button class="chip" data-act="filter" data-value="${key}" aria-pressed="${key === historyFilter}">${label}</button>`).join('')}</div>
    ${entries.length ? entries.map((e) => {
      const head = e.date === day ? '' : `<h3>${esc(dateText(e.date, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }))}</h3>`;
      day = e.date;
      const body = `<b>${e.title}</b>${e.text.map((t) => `<span>${esc(t)}</span>`).join('')}${e.note ? `<em>${esc(e.note)}</em>` : ''}`;
      return head + (e.link ? `<a class="entry" ${e.link}>${body}</a>` : `<button class="entry" data-act="${e.act}" data-id="${esc(e.id)}">${body}</button>`);
    }).join('') : '<p class="empty">Тут з\'являться ваші записи. Забуте тренування можна додати кнопкою «Додати».</p>'}`;
}

const addSheet = () => showSheet(`${sheetHead('Додати запис')}<form data-form="add">${dateField(today())}
  <p>Силове</p><div class="chips">${WORKOUTS.map((w) => `<button class="chip" name="workout" value="${w}">Тренування ${w}</button>`).join('')}</div></form>
  <p>Кардіо</p><div class="chips"><button class="chip" data-act="ride">Велотренажер</button><button class="chip" data-act="walk">Ходьба</button></div>`);

// ---- Progress

function exerciseProgress(exercise) {
  const rows = data.sessions.map((s) => ({ date: s.date, item: s.items.find((i) => i.exerciseId === exercise.id) }))
    .filter((r) => r.item && itemDone(r.item)).sort((a, b) => a.date.localeCompare(b.date));
  if (!rows.length) return '<p class="empty">Ще немає жодного підходу цієї вправи.</p>';
  const done = (item) => item.sets.filter((s) => s.reps > 0);
  const loads = (item) => [...new Set(done(item).map((s) => loadText(item.mode, s.load)))].join(', ');
  const x = (date) => diffDays(rows[0].date, date);
  const total = (item) => done(item).reduce((sum, s) => sum + s.reps, 0);
  const charts = [];

  if (exercise.mode === 'weight') {
    const points = rows.filter((r) => r.item.mode === 'weight').map((r) => ({ r, kg: Math.max(...done(r.item).map((s) => s.load.kg ?? -1)) })).filter((p) => p.kg >= 0)
      .map(({ r, kg }) => ({ x: x(r.date), value: kg, label: shortDate(r.date), tip: `${shortDate(r.date)}: ${formatNumber(kg)} кг`, end: formatNumber(kg) }));
    const gain = points.length ? Math.round((points[points.length - 1].value - points[0].value) * 100) / 100 : 0;
    if (points.length) charts.push(`<h3>${gain > 0 ? `+${formatNumber(gain)} кг від першого запису` : 'Вага однієї гантелі, кг'}</h3>${plateChart({ label: 'Вага гантелі за датами', points, step: data.settings.weightStep })}`);
  }
  if (exercise.mode === 'band') {
    const level = (s) => data.bands.find((b) => b.id === s.load.bandId);
    const points = rows.filter((r) => r.item.mode === 'band').map((r) => ({ r, band: done(r.item).map(level).filter(Boolean).sort((a, b) => a.level - b.level)[0] })).filter((p) => p.band)
      .map(({ r, band }) => ({ id: band.id, label: shortDate(r.date), tip: `${shortDate(r.date)}: ${band.name}` }));
    const levels = [...data.bands].sort((a, b) => a.level - b.level);
    if (points.length) charts.push(`<h3>Гумка: що вище, то менше допомоги</h3>${bandChart({ label: 'Гумка за датами', points, levels })}`);
  }
  const suffix = exercise.unit === 'sec' ? ' с' : '';
  charts.push(`<h3>${exercise.unit === 'sec' ? 'Секунди' : 'Повтори'} за тренування, разом</h3>${lineChart({ label: 'Сума за датами', points: rows.map((r) => ({
    x: x(r.date), value: total(r.item), label: shortDate(r.date), tip: `${shortDate(r.date)}: ${repsText(r.item)}, разом ${total(r.item)}${suffix}`, end: `${total(r.item)}${suffix}` })) })}`);
  return `${charts.join('')}<details><summary>Таблиця</summary><table><thead><tr><th>Дата</th><th>Підходи</th><th>Навантаження</th></tr></thead><tbody>${[...rows].reverse().map((r) =>
    `<tr><td>${shortDate(r.date)}</td><td>${repsText(r.item)}</td><td>${esc(loads(r.item))}</td></tr>`).join('')}</tbody></table></details>`;
}

function speedProgress() {
  const rides = data.rides.filter((r) => rideSpeed(r) != null).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  if (!rides.length) return '<p class="empty">З\'явиться після першого запису велотренажера.</p>';
  const points = rides.map((r) => ({ x: diffDays(rides[0].date, r.date), value: rideSpeed(r), label: shortDate(r.date), open: r.type === 'intervals',
    tip: `${shortDate(r.date)}: ${speedText(r)}, опір ${r.resistance}, ${RIDE_TYPE[r.type].toLowerCase()}`, end: formatNumber(rideSpeed(r)) }));
  const legend = rides.some((r) => r.type === 'intervals') ? '<p class="legend"><i class="steady"></i>Спокійний темп <i class="open"></i>Інтервали</p>' : '';
  return `${legend}${lineChart({ label: 'Середня швидкість велотренажера за датами', points })}
    <details><summary>Таблиця поїздок</summary><table><thead><tr><th>Дата</th><th>км/год</th><th>Опір</th><th>Час і відстань</th></tr></thead><tbody>${[...rides].reverse().map((r) =>
      `<tr><td>${shortDate(r.date)}</td><td>${formatNumber(rideSpeed(r))}</td><td>${r.resistance}</td><td>${r.minutes} хв, ${formatNumber(r.km)} км</td></tr>`).join('')}</tbody></table></details>`;
}

function renderProgress() {
  const used = new Set(data.sessions.flatMap((s) => s.items.filter(itemDone).map((i) => i.exerciseId)));
  const options = (list) => list.map((e) => `<option value="${esc(e.id)}" ${e.id === progressExercise ? 'selected' : ''}>${esc(e.name)}</option>`).join('');
  const archived = data.exercises.filter((e) => e.archived && used.has(e.id));
  if (!data.exercises.some((e) => e.id === progressExercise && (!e.archived || used.has(e.id)))) {
    progressExercise = (WORKOUTS.flatMap((w) => workoutExercises(data.exercises, w)).find((e) => used.has(e.id)) || workoutExercises(data.exercises, 'A')[0]).id;
  }
  const monday = weekStart(today());
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(monday, (i - 7) * 7)).map((start) => {
    const cardio = weekCardio(data.rides, data.walks, start);
    const done = weekStrength(data.sessions, start);
    const label = shortDate(start);
    return { start, done, label, ...cardio, tip: `Тиждень з ${label}: вело ${cardio.ride} хв, ходьба ${cardio.walk} хв, разом ${cardio.total} хв` };
  });
  const now = weeks[7];
  const shown = weeks.filter((w) => w === now || w.total || w.done.length || w.start >= weekStart(data.settings.startDate));
  view.innerHTML = `<header><h1>Прогрес</h1></header>
    <section class="card"><h2>Силові цього тижня</h2><p class="figure"><b>${now.done.length}</b> з 3</p>
      <p class="muted">${now.done.length ? `Зроблено: ${now.done.join(', ')}.` : 'Ще не було.'}</p></section>
    <section class="card"><h2>Вправа</h2><label><span class="sr">Вправа</span><select id="progressExercise">${WORKOUTS.map((w) =>
      `<optgroup label="Тренування ${w}">${options(workoutExercises(data.exercises, w))}</optgroup>`).join('')}${archived.length ? `<optgroup label="Замінені">${options(archived)}</optgroup>` : ''}</select></label>
      ${exerciseProgress(data.exercises.find((e) => e.id === progressExercise))}</section>
    <section class="card"><h2>Кардіо за тижнями, хв</h2>
      <p class="legend"><i class="ride"></i>Велотренажер <i class="walk"></i>Ходьба</p>
      ${cardioChart({ label: 'Хвилини кардіо за останні 8 тижнів', weeks, target: CARDIO_TARGET })}
      <details><summary>Таблиця тижнів</summary><table><thead><tr><th>Тиждень з</th><th>Силові</th><th>Вело</th><th>Ходьба</th><th>Разом</th></tr></thead><tbody>${[...shown].reverse().map((w) =>
        `<tr><td>${w.label}</td><td>${w.done.length} з 3${w.done.length ? `<small>${w.done.join(', ')}</small>` : ''}</td><td>${w.ride}</td><td>${w.walk}</td><td>${w.total}</td></tr>`).join('')}</tbody></table></details></section>
    <section class="card" data-card="speed"><h2>Швидкість на велотренажері, км/год</h2>${speedProgress()}</section>`;
  for (const box of view.querySelectorAll('.scroller')) box.scrollLeft = box.scrollWidth;
}

// ---- Plan

function renderPlan() {
  const { settings } = data;
  view.innerHTML = `<header><h1>План</h1></header>
    <p class="muted">Силові в понеділок, середу та п'ятницю по черзі: A → B → C → A. Черга продовжується після останнього зробленого.</p>
    ${WORKOUTS.map((w) => `<section class="card"><h2>Тренування ${w}<small>${DURATION[w]} хв</small></h2>${workoutExercises(data.exercises, w).map((e) =>
      `<button class="row-button" data-act="exercise" data-id="${esc(e.id)}">${sign(e)}<span>${esc(e.name)}<small>відпочинок ${formatRest(e.rest)}</small></span><b>${e.sets}×${range(e)}</b></button>`).join('')}</section>`).join('')}
    <section class="card"><h2>Кардіо</h2><ul class="lines"><li><span>Велотренажер, вівторок</span><b>40 хв</b></li><li><span>Велотренажер, субота</span><b>40–50 хв</b></li><li><span>Ходьба після силових</span><b>${WALK_TARGET} хв</b></li></ul></section>
    <section class="card"><h2>Гумки</h2><p class="muted">Від найменшої допомоги до найбільшої.</p>${[...data.bands].sort((a, b) => a.level - b.level).map((b) =>
      b.id === 'none' ? `<p class="row-button">${esc(b.name)}</p>` : `<button class="row-button" data-act="edit-band" data-id="${esc(b.id)}"><span><i class="swatch" style="--band:${bandColor(b.id)}"></i>${esc(b.name)}</span></button>`).join('')}
      <button class="button secondary" data-act="edit-band">+ Додати гумку</button></section>
    <section class="card"><h2>Налаштування</h2><form data-form="settings"><label>Початок плану<input name="startDate" type="date" required value="${settings.startDate}"></label>
      <p class="muted">Через 4 тижні, з ${esc(dateText(addDays(settings.startDate, 28)))}, по суботах пропонуються інтервали.</p>
      <label>Крок ваги, кг<input name="weightStep" type="text" inputmode="decimal" autocomplete="off" required value="${formatNumber(settings.weightStep)}"></label>
      <button class="button secondary">Зберегти</button></form></section>
    <section class="card"><h2>Копія даних</h2><p>Записи є лише на цьому телефоні. Зберігайте копію, наприклад, у Google Drive.</p>
      <p class="muted">${settings.lastExportAt ? `Остання копія: ${esc(dateText(isoDate(new Date(settings.lastExportAt))))}.` : 'Копій ще не було.'}</p>
      <button class="button" data-act="share">Поділитися копією</button>
      <div class="pair"><button class="button secondary" data-act="download">Завантажити файл</button>
      <label class="button secondary file">Відновити з копії<input id="import" type="file" accept=".json,.txt,application/json,text/plain"></label></div></section>
    ${installPrompt ? '<button class="button secondary" data-act="install">Встановити на телефон</button>' : ''}`;
}

function exerciseSheet(exercise, replacing = false) {
  const value = replacing ? { ...exercise, name: '' } : exercise;
  const select = (name, label, options, current) => `<label>${label}<select name="${name}">${options.map(([v, text]) =>
    `<option value="${v}" ${String(v) === String(current ?? '') ? 'selected' : ''}>${text}</option>`).join('')}</select></label>`;
  const number = (name, label, max, current) => `<label>${label}<input name="${name}" type="number" inputmode="numeric" min="1" max="${max}" step="1" required value="${current}"></label>`;
  const rests = [...new Set([...Array.from({ length: 20 }, (_, i) => (i + 1) * 15), value.rest])].sort((a, b) => a - b);
  showSheet(`${sheetHead(replacing ? 'Нова вправа' : 'Вправа')}<form data-form="exercise">
    ${replacing ? `<p class="muted">Замінить «${esc(exercise.name)}». Її історія збережеться.</p>` : ''}
    <label>Назва<input name="name" type="text" maxlength="80" autocomplete="off" required value="${esc(value.name)}"></label>
    <div class="three">${number('sets', 'Підходи', 10, value.sets)}${number('min', 'Від', 3600, value.min)}${number('max', 'До', 3600, value.max)}</div>
    ${select('rest', 'Відпочинок', rests.map((s) => [s, formatRest(s)]), value.rest)}
    ${replacing ? `${select('mode', 'Навантаження', Object.entries(MODE), value.mode)}
      <div class="pair">${select('unit', 'Рахуємо', [['reps', 'повтори'], ['sec', 'секунди']], value.unit)}
      ${select('perSide', 'Сторони', [['', 'обидві разом'], ['leg', 'на ногу'], ['arm', 'на руку']], value.perSide)}</div>` : ''}
    <button class="button">Зберегти</button>
    ${replacing ? '' : `<button type="button" class="button secondary" data-act="replace" data-id="${esc(exercise.id)}">Замінити іншою вправою</button>`}</form>`, { record: exercise, replacing });
}

function bandSheet(band) {
  const others = data.bands.filter((b) => b.id !== band?.id).sort((a, b) => a.level - b.level);
  const after = band ? [...others].reverse().find((b) => b.level < band.level) : others[others.length - 1];
  showSheet(`${sheetHead(band ? 'Гумка' : 'Нова гумка')}<form data-form="band">
    <label>Назва<input name="name" type="text" maxlength="40" autocomplete="off" required value="${esc(band?.name)}"></label>
    <label>Допомагає трохи більше, ніж<select name="after">${others.map((b) => `<option value="${esc(b.id)}" ${b === after ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>
    <button class="button">Зберегти</button>${deleteButton('delete-band', band?.id)}</form>`, { record: band });
}

// ---- Backup

function backupFile(type, extension) {
  const text = JSON.stringify({ app: 'training-2', version: BACKUP_VERSION, exportedAt: new Date().toISOString(), data }, null, 1);
  return new File([text], `trenuvannia-${today()}.${extension}`, { type });
}

async function markExported() {
  const settings = { ...data.settings, lastExportAt: new Date().toISOString() };
  if (await guard(() => db.put('settings', settings))) data.settings = settings;
  render();
}

async function download() {
  const url = URL.createObjectURL(backupFile('application/json', 'json'));
  const link = Object.assign(document.createElement('a'), { href: url, download: `trenuvannia-${today()}.json` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  await markExported();
}

async function share() {
  // Chrome on Android does not share .json files, so the same content goes out as .txt.
  const file = backupFile('text/plain', 'txt');
  if (!navigator.canShare?.({ files: [file] })) return download();
  try {
    await navigator.share({ files: [file], title: 'Копія тренувань' });
  } catch (error) {
    if (error.name === 'AbortError') return undefined;
    return download();
  }
  return markExported();
}

async function importFile(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  let backup;
  try {
    backup = readBackup(await file.text());
  } catch (error) {
    toast(error.message, true);
    return;
  }
  const count = (d) => `силових ${d.sessions.filter(sessionDone).length}, вело ${d.rides.length}, ходьби ${d.walks.length}`;
  if (!confirm(`Замінити всі дані на телефоні?\n\nЗараз: ${count(data)}.\nУ копії: ${count(backup)}.`)) return;
  backup.settings = { ...backup.settings, lastExportAt: new Date().toISOString() };
  if (await guard(() => db.replaceAll(backup))) {
    data = backup;
    render();
    toast('Дані відновлено.');
  }
}

// ---- Events

async function removeRecord(store, id, question) {
  if (!confirm(question)) return false;
  if (!await guard(() => db.remove(store, id))) return false;
  data[store] = data[store].filter((x) => x.id !== id);
  return true;
}

const ACTIONS = {
  close: () => sheet.close(),
  set: (el) => { sheetState = { item: Number(el.dataset.item), set: Number(el.dataset.set) }; renderSetSheet(); },
  reps: (el) => setReps(Number(el.dataset.value)),
  band: async (el) => {
    const band = data.bands.find((b) => b.id === el.dataset.id);
    const saving = changeLoad({ bandId: band.id, bandName: band.name, variant: '' });
    renderSetSheet();
    await saving;
  },
  kg: async (el) => {
    const { item, set } = sheetState;
    const kg = Math.max(0, (session.items[item].sets[set].load.kg ?? 0) + Number(el.dataset.step) * data.settings.weightStep);
    const saving = changeLoad({ kg: Math.round(kg * 100) / 100 });
    $('#kg').value = formatNumber(session.items[item].sets[set].load.kg);
    await saving;
  },
  show: (el) => { active = Number(el.dataset.index); resting = ''; renderWorkout(); window.scrollTo(0, 0); },
  weight: async (el) => {
    sheetState = { item: Number(el.dataset.item), set: Number(el.dataset.set) };
    const kg = Math.max(0, (session.items[sheetState.item].sets[sheetState.set].load.kg ?? 0) + Number(el.dataset.step) * data.settings.weightStep);
    const saving = changeLoad({ kg: Math.round(kg * 100) / 100 });
    sheetState = null;
    renderWorkout();
    $(`[data-act=weight][data-step="${el.dataset.step}"]`)?.focus();
    await saving;
  },
  ride: (el) => rideSheet(data.rides.find((r) => r.id === el.dataset.id)),
  walk: (el) => walkSheet(data.walks.find((w) => w.id === el.dataset.id)),
  'walk-minutes': (el) => { $('[name=minutes]', sheet).value = el.dataset.value; },
  add: addSheet,
  filter: (el) => { historyFilter = el.dataset.value; renderHistory(); },
  exercise: (el) => exerciseSheet(data.exercises.find((e) => e.id === el.dataset.id)),
  replace: (el) => exerciseSheet(data.exercises.find((e) => e.id === el.dataset.id), true),
  'edit-band': (el) => bandSheet(data.bands.find((b) => b.id === el.dataset.id)),
  'delete-session': async () => {
    if (await removeRecord('sessions', session.id, `Видалити тренування ${session.workout} за ${dateText(session.date)}?`)) { session = null; go('#/history'); }
  },
  'delete-ride': async (el) => { if (await removeRecord('rides', el.dataset.id, 'Видалити цей запис велотренажера?')) { sheet.close(); render(); } },
  'delete-walk': async (el) => { if (await removeRecord('walks', el.dataset.id, 'Видалити цей запис ходьби?')) { sheet.close(); render(); } },
  'delete-band': async (el) => { if (await removeRecord('bands', el.dataset.id, 'Видалити гумку зі списку? Старі записи не зміняться.')) { sheet.close(); render(); } },
  share,
  download,
  install: async () => { const prompt = installPrompt; installPrompt = null; await prompt?.prompt(); render(); },
  reload: () => location.reload()
};

const FORMS = {
  reps: (values) => setReps(Number(values.reps)),
  ride: async (values) => {
    const km = parseKm(values.km);
    if (!Number.isFinite(km) || km < 0 || km > 1000) return toast('Вкажіть відстань числом, наприклад 15,5.', true);
    const { record } = sheetState;
    const ride = { id: record?.id || newId('ride'), createdAt: record?.createdAt || new Date().toISOString(), date: values.date,
      minutes: Number(values.minutes), km, resistance: Number(values.resistance), type: values.type };
    return finish(await save('rides', ride));
  },
  walk: async (values) => {
    const { record } = sheetState;
    return finish(await save('walks', { id: record?.id || newId('walk'), createdAt: record?.createdAt || new Date().toISOString(), date: values.date, minutes: Number(values.minutes) }));
  },
  add: (values, submitter) => { sheet.close(); go(`#/workout/${submitter?.value || 'A'}/${values.date}`); },
  exercise: async (values) => {
    const { record, replacing } = sheetState;
    const name = values.name.trim();
    const numbers = { sets: Number(values.sets), min: Number(values.min), max: Number(values.max), rest: Number(values.rest) };
    if (!name) return toast('Вкажіть назву вправи.', true);
    if (numbers.min > numbers.max) return toast('«Від» не може бути більшим за «До».', true);
    const changed = replacing
      ? [{ ...record, archived: true }, { ...record, ...numbers, name, id: newId('exercise'), mode: values.mode, unit: values.unit, perSide: values.perSide || null }]
      : [{ ...record, ...numbers, name }];
    const ok = await guard(() => db.putAll(changed.map((e) => ['exercises', e])));
    if (ok) changed.forEach((e) => upsert(data.exercises, e));
    return finish(ok);
  },
  band: async (values) => {
    const name = values.name.trim();
    if (!name) return toast('Вкажіть назву гумки.', true);
    const band = { id: sheetState.record?.id || newId('band'), name };
    const order = data.bands.filter((b) => b.id !== band.id).sort((a, b) => a.level - b.level);
    order.splice(order.findIndex((b) => b.id === values.after) + 1, 0, band);
    const bands = order.map((b, level) => ({ ...b, level }));
    const ok = await guard(() => db.putAll(bands.map((b) => ['bands', b])));
    if (ok) data.bands = bands;
    return finish(ok);
  },
  settings: async (values) => {
    const weightStep = parseKg(values.weightStep);
    if (!weightStep || weightStep < 0.1 || weightStep > 100) return toast('Крок ваги має бути від 0,1 до 100 кг.', true);
    const settings = { ...data.settings, startDate: values.startDate, weightStep };
    if (await guard(() => db.put('settings', settings))) { data.settings = settings; render(); toast('Збережено.'); }
    return undefined;
  }
};

function finish(ok) {
  if (!ok) return;
  sheet.close();
  render();
  toast('Збережено.');
}

document.addEventListener('click', (event) => {
  if (event.target === sheet) { sheet.close(); return; }
  const el = event.target.closest('[data-act]');
  if (el) ACTIONS[el.dataset.act]?.(el);
  const mark = event.target.closest('[data-tip]');
  if (mark) showTip(mark); else hideTip();
});

document.addEventListener('submit', (event) => {
  const form = event.target.closest('[data-form]');
  if (!form) return;
  event.preventDefault();
  const values = Object.fromEntries(new FormData(form));
  if (values.date && values.date > today()) { toast('Дата не може бути в майбутньому.', true); return; }
  FORMS[form.dataset.form](values, event.submitter);
});

document.addEventListener('input', (event) => {
  const { target } = event;
  if (target.id === 'note') { session.note = target.value; saveSession(); }
  if (target.form?.dataset.form === 'ride') {
    const { minutes, km } = target.form.elements;
    $('#speed').textContent = speedText({ minutes: Number(minutes.value), km: parseKm(km.value) }) || '–';
  }
  if (target.id === 'variant') changeLoad({ variant: target.value.trim() });
  if (target.id === 'kg') {
    const kg = parseKg(target.value);
    target.setAttribute('aria-invalid', String(kg == null && target.value.trim() !== ''));
    if (kg != null || !target.value.trim()) changeLoad({ kg });
  }
});

document.addEventListener('change', (event) => {
  const { target } = event;
  if (target.id === 'sessionDate') moveSession(target);
  if (target.id === 'import') importFile(target);
  if (target.id === 'progressExercise') { progressExercise = target.value; const y = window.scrollY; renderProgress(); window.scrollTo(0, y); }
});

// Load changes made in the sheet must show on the cards after it closes.
sheet.addEventListener('close', () => { document.body.append(toastBox); sheetState = null; if (document.body.dataset.screen === 'workout' && session) renderWorkout(); });

// ---- Chart tooltip

const tip = $('#tip');
function showTip(mark) {
  const box = (mark.querySelector('.dot, .ride, .walk, .value, circle') || mark).getBoundingClientRect();
  tip.textContent = mark.dataset.tip;
  tip.hidden = false;
  const width = tip.offsetWidth;
  tip.style.left = `${Math.max(8, Math.min(document.documentElement.clientWidth - width - 8, box.left + box.width / 2 - width / 2))}px`;
  tip.style.top = `${Math.max(8, box.top - tip.offsetHeight - 8)}px`;
}
function hideTip() { tip.hidden = true; }
document.addEventListener('pointerover', (event) => {
  if (event.pointerType !== 'mouse') return;
  const mark = event.target.closest('[data-tip]');
  if (mark) showTip(mark); else hideTip();
});
document.addEventListener('focusin', (event) => { const mark = event.target.closest('[data-tip]'); if (mark) showTip(mark); });
window.addEventListener('scroll', hideTip, { passive: true });

// ---- Start

// The phone may be unlocked the next day with the app still open.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && shownDate !== today() && !sheet.open && document.body.dataset.screen !== 'workout') render();
});

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  if (data && ['today', 'plan'].includes(document.body.dataset.screen) && !sheet.open) render();
});

function restoreScreen() {
  if (location.hash) return;
  try {
    const last = JSON.parse(localStorage.getItem('training-2:screen'));
    if (last?.hash.startsWith('#/workout/') && last.hash.endsWith(today()) && Date.now() - last.at < RESUME_MS) history.replaceState(null, '', last.hash);
  } catch { /* optional */ }
}

async function startServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const updating = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) $('#update').hidden = false; });
  await navigator.serviceWorker.register('./service-worker.js', { updateViaCache: 'none' });
  const registration = await navigator.serviceWorker.ready;
  // The other apps on this origin clear every cache when they update, so check ours on each start.
  registration.active?.postMessage('check-cache');
}

try {
  data = await db.loadAll();
  restoreScreen();
  render();
  document.body.dataset.ready = 'true';
} catch (error) {
  console.error(error);
  view.innerHTML = '<p class="empty">Не вдалося відкрити сховище. Закрийте інші вкладки додатка й спробуйте ще раз.</p>';
}
startServiceWorker().catch(console.error);
navigator.storage?.persist?.().catch(() => {});
