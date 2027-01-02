import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { startServer } from './server.js';

let server;
let browser;
before(async () => { server = await startServer(); browser = await chromium.launch({ channel: 'chrome' }); });
after(async () => { await browser?.close(); await server?.close(); });

async function openApp(t, { now = '2027-01-04T10:00:00', ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'uk-UA', serviceWorkers: 'block', acceptDownloads: true, ...options });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  t.after(() => assert.deepEqual(errors, []));
  await page.clock.setFixedTime(new Date(now));
  await page.goto(server.url);
  await page.waitForSelector('body[data-ready]');
  return { context, page };
}
const card = (page, id) => page.locator(`[data-exercise="${id}"]`);
const stored = (page) => page.evaluate(async () => (await import('./src/db.js')).loadAll());
// The workout screen shows one exercise at a time.
async function show(page, id) {
  await page.locator(`.strip [data-id="${id}"]`).click();
  await card(page, id).waitFor();
}
async function logSet(page, id, index, reps) {
  await show(page, id);
  await card(page, id).locator('.set').nth(index).click();
  await page.locator(`.numbers [data-value="${reps}"]`).click();
  await card(page, id).locator(`.set.done >> nth=${index}`).waitFor();
}
async function restart(page, now) {
  await page.clock.setFixedTime(new Date(now));
  await page.goto('about:blank');
  await page.goto(`${server.url}#/today`);
  await page.waitForSelector('body[data-ready]');
}

test('sets start at zero, save at once and show the rest time', async (t) => {
  const { page } = await openApp(t);
  await page.getByRole('link', { name: 'Почати тренування' }).click();
  await card(page, 'pullups').waitFor();
  await show(page, 'pullups');
  assert.deepEqual(await card(page, 'pullups').locator('.set b').allTextContents(), ['0', '0', '0']);
  await card(page, 'pullups').locator('.set').first().click();
  await page.getByRole('button', { name: 'Фіолетова' }).click();
  await page.locator('.numbers [data-value="6"]').click();
  await card(page, 'pullups').locator('.set.done').waitFor();
  assert.match(await page.locator('.dial').innerText(), /2:00\s*відпочинок\s*далі підхід 2/);
  await page.reload();
  await page.waitForSelector('body[data-ready]');
  await show(page, 'pullups');
  assert.deepEqual(await card(page, 'pullups').locator('.set b').allTextContents(), ['6', '0', '0']);
  assert.deepEqual(await card(page, 'pullups').locator('.set small').allTextContents(), ['Фіолетова', 'Фіолетова', 'Фіолетова']);
});

test('one-sided exercises explain when to rest, others do not', async (t) => {
  const { page } = await openApp(t);
  await page.goto(`${server.url}#/workout/A/2027-01-04`);
  await show(page, 'bulgarian-squats');
  assert.match(await card(page, 'bulgarian-squats').innerText(), /обидві ноги, потім відпочинок\. Між ногами до 30 с/);
  await show(page, 'pullups');
  assert.doesNotMatch(await card(page, 'pullups').innerText(), /Підхід =/);
  await page.goto(`${server.url}#/workout/C/2027-01-04`);
  await show(page, 'dumbbell-rows');
  assert.match(await card(page, 'dumbbell-rows').innerText(), /обидві руки, потім відпочинок/);
  await show(page, 'curls');
  assert.equal(await card(page, 'curls').locator('.set').count(), 2);
});

test('the workout screen moves through the exercises and changes the weight in place', async (t) => {
  const { page } = await openApp(t);
  await page.goto(`${server.url}#/workout/C/2027-01-04`);
  await show(page, 'curls');
  assert.equal(await page.locator('.arc').count(), 2);
  await page.getByRole('button', { name: 'Більша вага' }).click();
  await page.getByRole('button', { name: 'Більша вага' }).click();
  assert.deepEqual(await card(page, 'curls').locator('.set small').allTextContents(), ['5 кг', '5 кг']);
  await logSet(page, 'curls', 0, 15);
  assert.equal(await page.locator('.arc.on').count(), 1);
  await page.getByRole('button', { name: 'Більша вага' }).click();
  assert.deepEqual(await card(page, 'curls').locator('.set small').allTextContents(), ['5 кг', '7,5 кг']);
  await logSet(page, 'curls', 1, 12);
  await page.getByRole('button', { name: /^Далі: Розгинання/ }).click();
  await card(page, 'triceps-extensions').waitFor();
  const { sessions } = await stored(page);
  assert.deepEqual(sessions[0].items.find((i) => i.exerciseId === 'curls').sets.map((s) => [s.reps, s.load.kg]), [[15, 5], [12, 7.5]]);
});

for (const [id, name] of [['ring-handstand-pushups', 'Віджимання в стійці на кільцях з гумкою'], ['ring-rows', 'Тяга на кільцях до грудей з гумкою']]) {
  test(`${id} works with bands`, async (t) => {
    const { page } = await openApp(t);
    await page.goto(`${server.url}#/workout/B/2027-01-04`);
    await show(page, id);
    assert.equal(await card(page, id).locator('h2').textContent(), name);
    await page.getByRole('button', { name: /Виберіть гумку/ }).click();
    await page.getByRole('button', { name: 'Зелена' }).click();
    await page.locator('.numbers [data-value="12"]').click();
    await card(page, id).locator('.set.done').waitFor();
    await logSet(page, id, 1, 12);
    await logSet(page, id, 2, 12);
    await restart(page, '2027-01-11T10:00:00');
    await page.goto(`${server.url}#/workout/B/2027-01-11`);
    await show(page, id);
    assert.match(await card(page, id).innerText(), /Спробуйте: Фіолетова, від 8/);
  });
}

test('reaching the top raises the dumbbell weight next week', async (t) => {
  const { page } = await openApp(t, { now: '2027-01-06T10:00:00' });
  await page.goto(`${server.url}#/workout/B/2027-01-06`);
  await show(page, 'romanian-deadlift');
  await card(page, 'romanian-deadlift').locator('.set').first().click();
  await page.locator('#kg').fill('10');
  await page.locator('.numbers [data-value="12"]').click();
  await logSet(page, 'romanian-deadlift', 1, 12);
  await logSet(page, 'romanian-deadlift', 2, 12);
  await restart(page, '2027-01-13T10:00:00');
  await page.goto(`${server.url}#/workout/B/2027-01-13`);
  await show(page, 'romanian-deadlift');
  const text = await card(page, 'romanian-deadlift').innerText();
  assert.match(text, /12 \/ 12 \/ 12/);
  assert.match(text, /Спробуйте: 12,5 кг, від 8/);
  assert.deepEqual(await card(page, 'romanian-deadlift').locator('.set small').allTextContents(), ['12,5 кг', '12,5 кг', '12,5 кг']);
});

test('a late workout A is offered on Tuesday, and B the next day comes with a warning', async (t) => {
  const { page } = await openApp(t, { now: '2027-01-05T10:00:00' });
  assert.match(await page.locator('[data-card=strength]').innerText(), /Тренування A[\s\S]*Силове цього тижня пропущено/);
  await page.getByRole('link', { name: 'Почати тренування' }).click();
  await logSet(page, 'plank', 0, 30);
  await restart(page, '2027-01-06T10:00:00');
  assert.match(await page.locator('[data-card=strength]').innerText(), /Тренування B[\s\S]*Учора вже було силове/);
  await restart(page, '2027-01-11T10:00:00');
  assert.match(await page.locator('[data-card=strength]').innerText(), /Тренування B/);
});

test('the week strip shows the workout that was done, not the one planned for that day', async (t) => {
  const { page } = await openApp(t, { now: '2027-01-01T10:00:00' });
  const friday = page.locator('.week li').nth(4);
  await page.goto(`${server.url}#/workout/A/2027-01-01`);
  await logSet(page, 'pullups', 0, 5);
  await restart(page, '2027-01-01T12:00:00');
  assert.equal(await friday.locator('b').textContent(), 'A');
  assert.equal(await friday.getAttribute('aria-label'), 'Пт: зроблено A');
  await restart(page, '2027-01-02T10:00:00');
  assert.equal(await friday.locator('b').textContent(), 'A');
  assert.match(await page.locator('[data-card=strength]').innerText(), /Тренування B/);
  await restart(page, '2027-01-04T10:00:00');
  assert.match(await page.locator('[data-card=strength]').innerText(), /Тренування B/);
  assert.deepEqual(await page.locator('.week b').allTextContents(), ['B', 'вело', 'C', '·', 'A', 'вело', '·']);});

test('rides and walks are saved, counted for the week and can be corrected', async (t) => {
  const { page } = await openApp(t, { now: '2027-01-05T18:00:00' });
  await page.getByRole('button', { name: 'Записати велотренажер' }).click();
  await page.getByLabel('Час, хв').fill('40');
  assert.equal(await page.locator('#speed').textContent(), '–');
  await page.getByLabel('Відстань, км').fill('15,5');
  assert.equal(await page.locator('#speed').textContent(), '23,3 км/год');
  await page.locator('.pick', { hasText: /^7$/ }).click();
  await page.getByRole('button', { name: 'Зберегти', exact: true }).click();
  for (const minutes of ['10', '20']) {
    await page.getByRole('button', { name: '+ Ходьба' }).click();
    await page.locator(`[data-act=walk-minutes][data-value="${minutes}"]`).click();
    await page.getByRole('button', { name: 'Зберегти', exact: true }).click();
  }
  await page.locator('.figure b', { hasText: '70' }).waitFor();
  const { rides } = await stored(page);
  assert.deepEqual([rides[0].minutes, rides[0].km, rides[0].resistance, rides[0].type], [40, 15.5, 7, 'steady']);
  await page.getByRole('link', { name: 'Прогрес' }).click();
  assert.match(await page.locator('[data-card=speed] .mark').getAttribute('data-tip'), /23,3 км\/год, опір 7, спокійний темп/);
  await page.getByRole('link', { name: 'Історія' }).click();
  assert.match(await page.locator('.entry', { hasText: 'Велотренажер' }).innerText(), /40 хв, 15,5 км, 23,3 км\/год, опір 7/);
  await page.locator('.entry', { hasText: '20 хв' }).click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Видалити' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.entry').length === 2);
  assert.equal((await stored(page)).walks.length, 1);
});

test('a forgotten workout can be added for a past date and moved', async (t) => {
  const { page } = await openApp(t, { now: '2027-01-09T10:00:00' });
  await page.getByRole('link', { name: 'Історія' }).click();
  await page.getByRole('button', { name: '+ Додати' }).click();
  await page.getByLabel('Дата').fill('2027-01-06');
  await page.getByRole('button', { name: 'Тренування B' }).click();
  await logSet(page, 'pushups', 0, 15);
  await page.locator('#sessionDate').fill('2027-01-07');
  await page.waitForURL(/2027-01-07$/);
  const { sessions } = await stored(page);
  assert.deepEqual(sessions.map((s) => s.date), ['2027-01-07']);
  await show(page, 'pushups');
  assert.equal(await card(page, 'pushups').locator('.set b').first().textContent(), '15');
});

test('replacing an exercise keeps its history', async (t) => {
  const { page } = await openApp(t);
  await page.goto(`${server.url}#/workout/A/2027-01-04`);
  await logSet(page, 'dips', 0, 8);
  await page.goto(`${server.url}#/plan`);
  await page.getByRole('button', { name: /Бруси на кільцях/ }).click();
  await page.getByRole('button', { name: 'Замінити іншою вправою' }).click();
  await page.getByLabel('Назва').fill('Віджимання <b>вузько</b>');
  await page.locator('#sheet').getByRole('button', { name: 'Зберегти', exact: true }).click();
  await page.getByText('Віджимання <b>вузько</b>').waitFor();
  const { exercises, sessions } = await stored(page);
  assert.equal(exercises.find((e) => e.id === 'dips').archived, true);
  assert.equal(sessions[0].items.find((i) => i.exerciseId === 'dips').sets[0].reps, 8);
  await page.goto(`${server.url}#/progress`);
  assert.match(await page.locator('optgroup[label="Замінені"]').innerHTML(), /Бруси/);
});

test('export and import restore everything; a bad file changes nothing', async (t) => {
  const { page } = await openApp(t);
  await page.goto(`${server.url}#/workout/A/2027-01-04`);
  await logSet(page, 'plank', 0, 45);
  await page.goto(`${server.url}#/plan`);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Завантажити файл' }).click()]);
  const text = await readFile(await download.path(), 'utf8');

  const other = await openApp(t);
  await other.page.goto(`${server.url}#/plan`);
  await other.page.locator('#import').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"x"}') });
  await other.page.locator('#toast.error').waitFor();
  assert.equal((await stored(other.page)).sessions.length, 0);
  other.page.once('dialog', (d) => d.accept());
  await other.page.locator('#import').setInputFiles({ name: 'copy.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
  await other.page.getByText('Дані відновлено.').waitFor();
  assert.deepEqual((await stored(other.page)).sessions, (await stored(page)).sessions);
});

test('an app installed from the first release gets the new bands and names and keeps its records', async (t) => {
  const { page } = await openApp(t, { now: '2027-01-01T10:00:00' });
  await page.goto(`${server.url}#/workout/A/2027-01-01`);
  await show(page, 'pullups');
  await card(page, 'pullups').locator('.set').first().click();
  await page.getByRole('button', { name: 'Зелена' }).click();
  await page.locator('.numbers [data-value="8"]').click();
  await logSet(page, 'pullups', 1, 8);
  await logSet(page, 'pullups', 2, 8);
  const before = await stored(page);
  // Rebuild the database as the first release left it: version 1, bands in the wrong order, exercises without rings.
  await page.goto(`${server.url}manifest.webmanifest`);
  await page.evaluate(async (old) => {
    await new Promise((resolve, reject) => { const r = indexedDB.deleteDatabase('training-2'); r.onsuccess = resolve; r.onerror = reject; });
    await new Promise((resolve, reject) => {
      const r = indexedDB.open('training-2', 1);
      r.onupgradeneeded = () => {
        const wrong = ['none', 'green', 'purple', 'black', 'red', 'yellow'];
        const names = { pullups: 'Підтягування з гумкою', dips: 'Бруси з гумкою', plank: 'Планка', pushups: 'Віджимання' };
        const change = {
          bands: (x) => ({ ...x, level: wrong.indexOf(x.id) }),
          exercises: (x) => (x.id === 'ring-handstand-pushups' ? { ...x, id: 'overhead-press', name: 'Жим гантелей стоячи', mode: 'weight' }
            : x.id === 'ring-rows' ? { ...x, name: 'Тяга на кільцях до грудей', mode: 'body' } : { ...x, name: names[x.id] || x.name })
        };
        for (const [name, records] of Object.entries({ ...old, settings: [old.settings] })) {
          const store = r.result.createObjectStore(name, { keyPath: 'id' });
          for (const x of records) store.put(change[name]?.(x) || x);
        }
      };
      r.onsuccess = () => { r.result.close(); resolve(); };
      r.onerror = reject;
    });
  }, before);
  await restart(page, '2027-01-08T10:00:00');
  const now = await stored(page);
  assert.deepEqual({ ...now, exercises: now.exercises.filter((e) => e.id !== 'overhead-press') }, before);
  assert.equal(now.exercises.find((e) => e.id === 'overhead-press').archived, true);
  await page.goto(`${server.url}#/workout/A/2027-01-08`);
  await card(page, 'pullups').waitFor();
  await show(page, 'pullups');
  assert.match(await card(page, 'pullups').innerText(), /Спробуйте: Фіолетова/);
});

test('sharing sends a text file that import accepts', async (t) => {
  const { page } = await openApp(t);
  await page.evaluate(() => {
    navigator.canShare = () => true;
    navigator.share = async ({ files }) => { window.shared = { name: files[0].name, type: files[0].type, text: await files[0].text() }; };
  });
  await page.getByRole('link', { name: 'План', exact: true }).click();
  await page.getByRole('button', { name: 'Поділитися копією' }).click();
  await page.getByText('Остання копія').waitFor();
  const shared = await page.evaluate(async () => ({ ...window.shared, valid: Boolean((await import('./src/logic.js')).readBackup(window.shared.text)) }));
  assert.equal(shared.name, 'trenuvannia-2027-01-04.txt');
  assert.equal(shared.type, 'text/plain');
  assert.equal(shared.valid, true);
});

test('works offline, also after another app has cleared the caches', async (t) => {
  const { context, page } = await openApp(t, { serviceWorkers: 'allow' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.evaluate(async () => { for (const key of await caches.keys()) await caches.delete(key); });
  await page.reload();
  // waitForFunction does not wait for an async condition here, so poll inside the page.
  await page.evaluate(async () => {
    for (let i = 0; i < 200; i += 1) {
      const [key] = await caches.keys();
      if (key && (await (await caches.open(key)).keys()).length >= 15) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error('The cache was not restored.');
  });
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector('body[data-ready]');
  await page.goto(`${server.url}#/workout/A/2027-01-04`);
  await logSet(page, 'plank', 0, 30);
  await page.reload();
  await page.waitForSelector('body[data-ready]');
  await show(page, 'plank');
  assert.equal(await card(page, 'plank').locator('.set b').first().textContent(), '30');
});

test('the service worker caches every app file', async () => {
  const worker = await readFile(new URL('../service-worker.js', import.meta.url), 'utf8');
  for (const folder of ['src', 'icons', 'fonts']) {
    for (const name of (await readdir(new URL(`../${folder}/`, import.meta.url))).filter((n) => n !== 'OFL.txt')) assert.ok(worker.includes(`'./${folder}/${name}'`), name);
  }
});
