// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Lists and places (data-model.md) over the collection store. A list is a collection with
// app 'map' and a `_meta` document (icon, kind); a place is one document per list it is in, the
// copies linked by `pid`. Every change is an op with a clock (store/crdt.js), so the same data can
// sync once step 1 arrives. Emits 'change' after every write.

import { applyOp, cmpHlc, docValues, isDeleted, nextHlc, randomId } from './store/crdt.js';
import { isPlaceIcon } from './icons.js';
import { cleanName, cleanNote, looksLikeEmail } from './text.js';
import { wrapLonE7, LAT_MAX } from './place.js';

export const LIST_MAX = 20000;
export const META = '_meta';
const PLACE_FIELDS = ['pid', 'lat_e7', 'lon_e7', 'name', 'note', 'accuracy_m', 'icon', 'created_at', 'from', 'x'];
/** Fields that never leave the owner's own devices (001 FR-005; accuracy_m too once a list is shared). */
export const LOCAL_ONLY = ['x', 'created_at', 'from'];

const key = (col, id) => `${col}/${id}`;

export class Model extends EventTarget {
  constructor(store, { now = () => Date.now(), crypto = globalThis.crypto } = {}) {
    super();
    this.store = store;
    this.now = now;
    this.crypto = crypto;
    this.cols = new Map(); // id → header
    this.docs = new Map(); // col/id → doc
    this.lists = new Map(); // id → { id, name, icon, kind, color }
    this.places = new Map(); // pid → place
    this.device = null;
    this.hlc = null;
  }

  static async load(store, opts) {
    const m = new Model(store, opts);
    await m._load();
    return m;
  }

  async _load() {
    this.device = await this.store.kvGet('device');
    if (!this.device) {
      this.device = randomId(this.crypto);
      await this.store.kvSet('device', this.device);
    }
    this.hlc = (await this.store.kvGet('hlc')) || null;
    for (const c of await this.store.all('cols')) this.cols.set(c.id, c);
    for (const d of await this.store.all('docs')) this.docs.set(key(d.col, d.id), d);
    this._derive();
  }

  _clock() {
    this.hlc = nextHlc(this.hlc, this.now(), this.device);
    return this.hlc;
  }

  _emit(detail = {}) {
    this.dispatchEvent(new CustomEvent('change', { detail }));
  }

  // ---------- derived views ----------

  _derive() {
    this.lists.clear();
    for (const c of this.cols.values()) {
      if (c.del) continue;
      const meta = docValues(this.docs.get(key(c.id, META))) || {};
      this.lists.set(c.id, {
        id: c.id, name: c.name, color: c.color || 0,
        icon: isPlaceIcon(meta.icon) ? meta.icon : 'pin',
        kind: meta.kind === 'favorites' || meta.kind === 'want' ? meta.kind : 'normal',
        created: c.created || 0,
      });
    }
    this.places.clear();
    const best = new Map(); // pid → { field: { v, at } }
    for (const d of this.docs.values()) {
      if (d.id === META || !this.lists.has(d.col) || isDeleted(d)) continue;
      const pid = d.f.pid && d.f.pid.v;
      if (!pid) continue;
      let p = this.places.get(pid);
      if (!p) {
        p = { pid, copies: new Map() };
        this.places.set(pid, p);
        best.set(pid, {});
      }
      p.copies.set(d.col, d.id);
      const b = best.get(pid);
      for (const f of PLACE_FIELDS) {
        const fd = d.f[f];
        if (fd && 'v' in fd && (!b[f] || cmpHlc(fd.at, b[f].at) > 0)) b[f] = fd;
      }
    }
    for (const [pid, p] of this.places) {
      const b = best.get(pid);
      for (const f of PLACE_FIELDS) if (b[f]) p[f] = b[f].v;
      if (!Number.isSafeInteger(p.lat_e7) || !Number.isSafeInteger(p.lon_e7)) this.places.delete(pid);
    }
  }

  /** Lists in display order: Favoritos, Quiero ir, then the others by creation. */
  listArray() {
    const rank = { favorites: 0, want: 1, normal: 2 };
    return [...this.lists.values()].sort((a, b) => rank[a.kind] - rank[b.kind] || a.created - b.created || a.name.localeCompare(b.name));
  }

  /** A place as the UI sees it: values plus the ids of its lists. */
  view(p) {
    return { ...p, lists: this.listArray().filter((l) => p.copies.has(l.id)).map((l) => l.id), copies: undefined };
  }

  placeArray(listId = null) {
    const out = [];
    for (const p of this.places.values()) if (!listId || p.copies.has(listId)) out.push(this.view(p));
    return out;
  }

  placeIcon(p) {
    if (p.icon && isPlaceIcon(p.icon)) return p.icon;
    const first = this.listArray().find((l) => p.copies ? p.copies.has(l.id) : (p.lists || []).includes(l.id));
    return first ? first.icon : 'pin';
  }

  countIn(listId) {
    let n = 0;
    for (const p of this.places.values()) if (p.copies.has(listId)) n++;
    return n;
  }

  // ---------- writes ----------

  async _commit(ops, headers = [], extraKv = []) {
    const items = [];
    for (const op of ops) {
      const k = key(op.col, op.doc);
      const doc = applyOp(this.docs.get(k), { doc: op.doc, set: op.set, del: op.del, at: op.at });
      const rec = { col: op.col, ...doc };
      this.docs.set(k, rec);
      items.push({ store: 'docs', value: rec });
    }
    for (const h of headers) {
      this.cols.set(h.id, h);
      items.push({ store: 'cols', value: h });
    }
    items.push({ store: 'kv', key: 'hlc', value: this.hlc });
    for (const [k, v] of extraKv) items.push({ store: 'kv', key: k, value: v });
    await this.store.write(items);
    this._derive();
    this._emit();
  }

  /** Creates «Favoritos» and «Quiero ir» the first time the app opens on this device. */
  async ensureDefaults(names) {
    if (await this.store.kvGet('defaults')) return false;
    const have = new Set([...this.lists.values()].map((l) => l.kind));
    const ops = [], headers = [];
    for (const [kind, name, icon] of [['favorites', names.favorites, 'star'], ['want', names.want, 'flag']]) {
      if (have.has(kind)) continue;
      const { header, op } = this._newList({ name, icon, kind });
      headers.push(header); ops.push(op);
    }
    await this._commit(ops, headers, [['defaults', 1]]);
    return true;
  }

  _newList({ name, icon = 'pin', kind = 'normal', color = 0 }) {
    const id = randomId(this.crypto);
    const at = this._clock();
    let nm = cleanName(name, 60);
    if (!nm) throw new RangeError('a list needs a name');
    const header = { v: 1, id, app: 'map', owner: 'me', name: nm, color, share: null, created: this.now(), at: { name: at, color: at } };
    const op = { col: id, doc: META, set: { icon: isPlaceIcon(icon) ? icon : 'pin', kind }, at };
    return { id, header, op };
  }

  async createList(fields) {
    const { id, header, op } = this._newList(fields);
    await this._commit([op], [header]);
    return id;
  }

  async updateList(id, { name, icon }) {
    const h = this.cols.get(id);
    if (!h || h.del) throw new RangeError('no such list');
    const at = this._clock();
    const ops = [], headers = [];
    if (name != null) {
      const nm = cleanName(name, 60);
      if (!nm) throw new RangeError('a list needs a name');
      headers.push({ ...h, name: nm, at: { ...h.at, name: at } });
    }
    if (icon != null && isPlaceIcon(icon)) ops.push({ col: id, doc: META, set: { icon }, at });
    await this._commit(ops, headers);
  }

  /** Deletes a list and its documents; a place only in this list is gone with it. */
  async deleteList(id) {
    const h = this.cols.get(id);
    if (!h || h.del) return;
    const at = this._clock();
    const ops = [];
    for (const d of this.docs.values()) if (d.col === id && !isDeleted(d)) ops.push({ col: id, doc: d.id, del: true, at });
    await this._commit(ops, [{ ...h, del: at }]);
  }

  _placeFields(fields) {
    const out = {};
    if ('lat_e7' in fields) {
      if (!Number.isSafeInteger(fields.lat_e7) || Math.abs(fields.lat_e7) > LAT_MAX) throw new RangeError('bad latitude');
      out.lat_e7 = fields.lat_e7;
    }
    if ('lon_e7' in fields) {
      if (!Number.isSafeInteger(fields.lon_e7)) throw new RangeError('bad longitude');
      out.lon_e7 = wrapLonE7(fields.lon_e7);
    }
    if ('name' in fields) out.name = cleanName(fields.name) || null;
    if ('note' in fields) out.note = cleanNote(fields.note) || null;
    if ('accuracy_m' in fields) out.accuracy_m = Number.isSafeInteger(fields.accuracy_m) ? Math.max(0, Math.min(100000, fields.accuracy_m)) : null;
    if ('icon' in fields) out.icon = isPlaceIcon(fields.icon) ? fields.icon : null;
    if ('x' in fields) out.x = fields.x && typeof fields.x === 'object' ? fields.x : null;
    if ('from' in fields) out.from = fields.from || null;
    return out;
  }

  _checkRoom(listId, adding) {
    if (this.countIn(listId) + adding > LIST_MAX) {
      const e = new RangeError('list full');
      e.code = 'list-full';
      throw e;
    }
  }

  /** Saves a new place in one or more lists. Returns its pid. */
  async savePlace(fields, listIds) {
    const ids = [...new Set(listIds)].filter((id) => this.lists.has(id));
    if (!ids.length) throw new RangeError('a place goes in at least one list');
    for (const id of ids) this._checkRoom(id, 1);
    const pid = randomId(this.crypto);
    const set = { pid, created_at: this.now(), ...this._placeFields({ name: '', note: '', icon: null, accuracy_m: null, ...fields }) };
    if (!('lat_e7' in set) || !('lon_e7' in set)) throw new RangeError('a place needs coordinates');
    const at = this._clock();
    const ops = ids.map((col) => ({ col, doc: randomId(this.crypto), set, at }));
    await this._commit(ops);
    return pid;
  }

  /** Edits a place: every copy (one per list) gets the same op. */
  async updatePlace(pid, fields) {
    const p = this.places.get(pid);
    if (!p) throw new RangeError('no such place');
    const set = this._placeFields(fields);
    if (!Object.keys(set).length) return;
    const at = this._clock();
    await this._commit([...p.copies].map(([col, doc]) => ({ col, doc, set, at })));
  }

  /** Puts a place in exactly these lists: new copies where it was not, deletes where it no longer is. */
  async setPlaceLists(pid, listIds) {
    const p = this.places.get(pid);
    if (!p) throw new RangeError('no such place');
    const want = new Set(listIds.filter((id) => this.lists.has(id)));
    if (!want.size) throw new RangeError('a place goes in at least one list');
    const at = this._clock();
    const ops = [];
    const set = {};
    for (const f of PLACE_FIELDS) if (p[f] !== undefined) set[f] = p[f];
    for (const id of want) if (!p.copies.has(id)) { this._checkRoom(id, 1); ops.push({ col: id, doc: randomId(this.crypto), set, at }); }
    for (const [col, doc] of p.copies) if (!want.has(col)) ops.push({ col, doc, del: true, at });
    if (ops.length) await this._commit(ops);
  }

  /** «Borrar»: deletes every copy. Returns what «Deshacer» needs. */
  async deletePlace(pid) {
    const p = this.places.get(pid);
    if (!p) return null;
    const values = {};
    for (const f of PLACE_FIELDS) if (p[f] !== undefined) values[f] = p[f];
    const copies = [...p.copies];
    const at = this._clock();
    await this._commit(copies.map(([col, doc]) => ({ col, doc, del: true, at })));
    return { pid, values, copies };
  }

  /** «Deshacer»: writes the values again with a newer clock, which brings the copies back. */
  async undoDelete(token) {
    if (!token) return;
    const at = this._clock();
    const ops = token.copies.filter(([col]) => this.lists.has(col)).map(([col, doc]) => ({ col, doc, set: token.values, at }));
    if (ops.length) await this._commit(ops);
  }

  /**
   * Imports points. plan: { target: listId } or { byGroup: true, groupLists: { group → listId }, fallback }
   * or { own: { key → listId } } for Elffuss Map's own export. Returns how many places were added.
   */
  async importPoints(points, plan, { batch = 500 } = {}) {
    let added = 0;
    const counts = new Map();
    for (let i = 0; i < points.length; i += batch) {
      const ops = [];
      const at = this._clock();
      for (const pt of points.slice(i, i + batch)) {
        let ids;
        if (plan.own && pt.lists) ids = pt.lists.map((k) => plan.own[k]).filter(Boolean);
        else if (plan.groupLists && pt.group && plan.groupLists[pt.group]) ids = [plan.groupLists[pt.group]];
        else ids = [plan.target || plan.fallback];
        ids = [...new Set(ids.filter((id) => this.lists.has(id)))];
        if (!ids.length) continue;
        if (ids.some((id) => this.countIn(id) + (counts.get(id) || 0) + 1 > LIST_MAX)) continue;
        for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
        const set = { pid: randomId(this.crypto), created_at: this.now(), ...this._placeFields({
          lat_e7: pt.lat_e7, lon_e7: pt.lon_e7, name: pt.name || '', note: pt.note || '',
          icon: pt.icon || null, accuracy_m: Number.isSafeInteger(pt.accuracy_m) ? pt.accuracy_m : null, x: pt.x || null,
        }) };
        for (const col of ids) ops.push({ col, doc: randomId(this.crypto), set, at });
        added++;
      }
      if (ops.length) await this._commit(ops);
    }
    return added;
  }

  /** A list name for an import: the file's title, unless it looks like an e-mail address (RT-17). */
  static importName(title, fallback) {
    const n = cleanName(title, 60);
    return !n || looksLikeEmail(n) ? fallback : n;
  }
}
