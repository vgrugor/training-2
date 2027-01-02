import { DEFAULT_SETTINGS, DEFAULT_EXERCISES, DEFAULT_BANDS } from './plan.js';
import { fixBandOrder, updateExercises } from './logic.js';

// All vgrugor.github.io apps share one origin, so this name must stay unique.
const DB_NAME = 'training-2';
const DB_VERSION = 4;
const STORES = ['settings', 'exercises', 'bands', 'sessions', 'rides', 'walks'];

let opening;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion) {
        const update = (name, change) => {
          const store = request.transaction.objectStore(name);
          store.getAll().onsuccess = ({ target }) => change(target.result).forEach((record) => store.put(record));
        };
        if (oldVersion < 2) update('bands', fixBandOrder);
        if (oldVersion < 4) update('exercises', (list) => updateExercises(list, oldVersion));
        return;
      }
      for (const name of STORES) request.result.createObjectStore(name, { keyPath: 'id' });
      const tx = request.transaction;
      tx.objectStore('settings').put(DEFAULT_SETTINGS);
      for (const exercise of DEFAULT_EXERCISES) tx.objectStore('exercises').put(exercise);
      for (const band of DEFAULT_BANDS) tx.objectStore('bands').put(band);
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); opening = undefined; };
      resolve(request.result);
    };
    request.onerror = () => { opening = undefined; reject(request.error); };
  });
  return opening;
}

async function write(stores, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
    work(tx);
  });
}

export async function loadAll() {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES);
    const requests = STORES.map((name) => tx.objectStore(name).getAll());
    tx.oncomplete = () => {
      const data = Object.fromEntries(STORES.map((name, i) => [name, requests[i].result]));
      resolve({ ...data, settings: data.settings[0] });
    };
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

// Saves several records in one transaction: [[store, record], ...].
export const putAll = (records) => write([...new Set(records.map(([store]) => store))], (tx) => {
  for (const [store, record] of records) tx.objectStore(store).put(record);
});
export const put = (store, record) => putAll([[store, record]]);
export const remove = (store, id) => write([store], (tx) => tx.objectStore(store).delete(id));

// Replaces everything at once: either the whole backup is applied or nothing changes.
export const replaceAll = (data) => write(STORES, (tx) => {
  for (const name of STORES) {
    const store = tx.objectStore(name);
    store.clear();
    for (const record of name === 'settings' ? [data.settings] : data[name]) store.put(record);
  }
});
