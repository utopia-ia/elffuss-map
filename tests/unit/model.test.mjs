// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
import test from 'node:test';
import assert from 'node:assert/strict';
import { Model, LIST_MAX } from '../../src/model.js';
import { docValues, canonical } from '../../src/store/crdt.js';

/** The store's interface, in memory (the browser uses IndexedDB, src/store/db.js). */
class MemStore {
  constructor() { this.s = { cols: new Map(), docs: new Map(), kv: new Map() }; }
  async all(store) { return [...this.s[store].values()].map((v) => structuredClone(v)); }
  async get(store, k) { return structuredClone(this.s[store].get(store === 'docs' ? k.join('/') : k)); }
  async kvGet(k) { return structuredClone(this.s.kv.get(k)); }
  async kvSet(k, v) { this.s.kv.set(k, structuredClone(v)); }
  async write(items) {
    for (const it of items) {
      const map = this.s[it.store];
      const k = it.store === 'docs' ? `${it.value.col}/${it.value.id}` : it.store === 'cols' ? it.value.id : it.key;
      map.set(k, structuredClone(it.value));
    }
  }
}

function clock(start = 1_700_000_000_000) {
  let t = start;
  return () => (t += 7);
}

async function fresh(store = new MemStore()) {
  const m = await Model.load(store, { now: clock() });
  await m.ensureDefaults({ favorites: 'Favoritos', want: 'Quiero ir' });
  return m;
}

test('first open creates «Favoritos» and «Quiero ir» once', async () => {
  const store = new MemStore();
  const m = await fresh(store);
  assert.deepEqual(m.listArray().map((l) => [l.name, l.kind, l.icon]), [['Favoritos', 'favorites', 'star'], ['Quiero ir', 'want', 'flag']]);
  const fav = m.listArray()[0].id;
  await m.deleteList(fav);
  const again = await Model.load(store, { now: clock(1_800_000_000_000) });
  assert.equal(await again.ensureDefaults({ favorites: 'Favoritos', want: 'Quiero ir' }), false);
  assert.deepEqual(again.listArray().map((l) => l.name), ['Quiero ir'], 'a deleted default list does not come back');
});

test('a place in several lists is one document per list, linked by pid', async () => {
  const m = await fresh();
  const [fav, want] = m.listArray().map((l) => l.id);
  const roma = await m.createList({ name: 'Viaje a Roma', icon: 'plane' });
  const pid = await m.savePlace({ lat_e7: 418986108, lon_e7: 124730052, name: 'Panteón', note: 'Mejor a primera hora', accuracy_m: 12 }, [fav, roma]);
  const docs = [...m.docs.values()].filter((d) => d.id !== '_meta' && docValues(d)?.pid === pid);
  assert.equal(docs.length, 2);
  assert.deepEqual(new Set(docs.map((d) => d.col)), new Set([fav, roma]));
  assert.notEqual(docs[0].id, docs[1].id);
  const v = m.view(m.places.get(pid));
  assert.deepEqual(v.lists, [fav, roma]);
  assert.equal(m.placeIcon(v), 'star', 'no own icon: the first list\'s');
  // Edit: every copy changes.
  await m.updatePlace(pid, { name: 'Panteón de Agripa', icon: 'eye' });
  for (const d of [...m.docs.values()].filter((d) => docValues(d)?.pid === pid)) assert.equal(docValues(d).name, 'Panteón de Agripa');
  assert.equal(m.placeIcon(m.view(m.places.get(pid))), 'eye');
  // Out of one list: only that copy goes.
  await m.setPlaceLists(pid, [roma, want]);
  assert.deepEqual(m.view(m.places.get(pid)).lists, [want, roma]);
  assert.equal(m.countIn(fav), 0);
  assert.equal(m.places.get(pid).name, 'Panteón de Agripa', 'the new copy carries the values');
  await assert.rejects(m.setPlaceLists(pid, []), /at least one list/);
});

test('«Borrar» deletes every copy and leaves no text; «Deshacer» brings it back', async () => {
  const m = await fresh();
  const [fav, want] = m.listArray().map((l) => l.id);
  const pid = await m.savePlace({ lat_e7: 1, lon_e7: 2, name: 'Secreto', note: 'nota privada' }, [fav, want]);
  const token = await m.deletePlace(pid);
  assert.equal(m.places.size, 0);
  const all = JSON.stringify([...m.docs.values()]);
  assert.ok(!all.includes('Secreto') && !all.includes('nota privada'), 'tombstones carry no name or note');
  await m.undoDelete(token);
  const back = m.view(m.places.get(pid));
  assert.equal(back.name, 'Secreto');
  assert.deepEqual(back.lists, [fav, want]);
});

test('deleting a list removes places only in it; the store reloads to the same state', async () => {
  const store = new MemStore();
  const m = await fresh(store);
  const [fav] = m.listArray().map((l) => l.id);
  const med = await m.createList({ name: 'Médicos', icon: 'health' });
  const a = await m.savePlace({ lat_e7: 10, lon_e7: 20, name: 'Dra. Prueba' }, [med]);
  const b = await m.savePlace({ lat_e7: 11, lon_e7: 21, name: 'Farmacia' }, [med, fav]);
  await m.deleteList(med);
  assert.equal(m.places.has(a), false);
  assert.deepEqual(m.view(m.places.get(b)).lists, [fav]);
  const again = await Model.load(store, { now: clock(1_900_000_000_000) });
  assert.equal(canonical([...again.places.values()].map((p) => again.view(p))), canonical([...m.places.values()].map((p) => m.view(p))));
  assert.equal(again.device, m.device, 'the device id stays');
  assert.ok(again.hlc.t >= m.hlc.t);
});

test('values are cleaned and checked on the way in', async () => {
  const m = await fresh();
  const [fav] = m.listArray().map((l) => l.id);
  await assert.rejects(m.savePlace({ lat_e7: 900000001, lon_e7: 0 }, [fav]), /latitude/);
  await assert.rejects(m.savePlace({ lat_e7: 0 }, [fav]), /coordinates/);
  await assert.rejects(m.savePlace({ lat_e7: 0, lon_e7: 0 }, []), /at least one list/);
  const pid = await m.savePlace({ lat_e7: 0, lon_e7: 1800000000, name: '  Bar\u202E  Pepe ', icon: 'not-an-icon' }, [fav]);
  const p = m.places.get(pid);
  assert.equal(p.lon_e7, -1800000000);
  assert.equal(p.name, 'Bar Pepe');
  assert.equal(p.icon, null);
  await assert.rejects(m.createList({ name: '   ' }), /name/);
});

test('import: one list per folder, own lists, and the 20 000 limit', async () => {
  const m = await fresh();
  const comer = await m.createList({ name: 'Para comer' });
  const ver = await m.createList({ name: 'Para ver' });
  const n = await m.importPoints([
    { lat_e7: 1, lon_e7: 1, name: 'A', group: 'Para comer' },
    { lat_e7: 2, lon_e7: 2, name: 'B', group: 'Para ver', x: { phone: '000' } },
    { lat_e7: 3, lon_e7: 3, name: 'C' },
  ], { groupLists: { 'Para comer': comer, 'Para ver': ver }, fallback: comer });
  assert.equal(n, 3);
  assert.equal(m.countIn(comer), 2);
  assert.deepEqual(m.placeArray(ver)[0].x, { phone: '000' });
  const big = await m.createList({ name: 'Grande' });
  const pts = Array.from({ length: 30 }, (_, i) => ({ lat_e7: i, lon_e7: i, name: `P${i}` }));
  const real = LIST_MAX;
  // Exercise the limit on a small scale by filling the list close to it.
  m.countIn = (id) => (id === big ? real - 10 : Model.prototype.countIn.call(m, id));
  assert.equal(await m.importPoints(pts, { target: big }, { batch: 7 }), 10);
  assert.equal(Model.importName('ana@example.com', 'Lista importada'), 'Lista importada');
  assert.equal(Model.importName('  Viaje de prueba ', 'x'), 'Viaje de prueba');
});
