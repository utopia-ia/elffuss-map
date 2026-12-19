// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// IndexedDB `elffuss-map` (001 contracts/collections.md: one database per app). Stores:
//   cols  collection headers  { v: 1, id, app: 'map', owner: 'me', name, color, share: null, at: {field: hlc}, del? }
//   docs  documents           { col, id, f: { field: { v?, at } }, del? }        key [col, id]
//   kv    this device only    device id, last clock, last view, notices, preferences
// Step 0 never syncs: nothing here leaves the device.

const DB_NAME = 'elffuss-map';
const VERSION = 1;

function req(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function openDb(name = DB_NAME) {
  const r = indexedDB.open(name, VERSION);
  r.onupgradeneeded = () => {
    const db = r.result;
    if (!db.objectStoreNames.contains('cols')) db.createObjectStore('cols', { keyPath: 'id' });
    if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: ['col', 'id'] });
    if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
  };
  const db = await req(r);
  return new Store(db);
}

export class Store {
  constructor(db) {
    this.db = db;
  }

  async all(store) {
    const tx = this.db.transaction(store, 'readonly');
    return req(tx.objectStore(store).getAll());
  }

  async get(store, key) {
    const tx = this.db.transaction(store, 'readonly');
    return req(tx.objectStore(store).get(key));
  }

  /** Writes several records in one transaction: [{ store, value, key? }] or [{ store, delete: key }]. */
  async write(items) {
    if (!items.length) return;
    const stores = [...new Set(items.map((i) => i.store))];
    const tx = this.db.transaction(stores, 'readwrite');
    for (const it of items) {
      const os = tx.objectStore(it.store);
      if ('delete' in it) os.delete(it.delete);
      else if (it.key !== undefined) os.put(it.value, it.key);
      else os.put(it.value);
    }
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
    });
  }

  kvGet(key) {
    return this.get('kv', key);
  }

  kvSet(key, value) {
    return this.write([{ store: 'kv', key, value }]);
  }
}
