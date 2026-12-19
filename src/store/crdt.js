// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Documents and clocks of personal collections (001 contracts/collections.md), the pure part:
//   hlc = { t: int(0, 2^42) ms, c: int(0, 65535), d: b64url(16) device id }, ordered by t, c, then d bytewise
//   doc = { id, f: { <field>: { v?, at: hlc } }, del?: hlc }
// Merge is per field, last writer wins. A document is deleted while `del` is greater than every
// field's clock. Deleting keeps the clocks and drops the values (RT-3). Values are canonical JSON:
// no floats. Step 0 has no sync, but every change already goes through these functions.

export const SKEW_MS = 5 * 60 * 1000;
export const HOLD_MAX_MS = 24 * 60 * 60 * 1000;
export const T_MAX = 2 ** 42;
export const C_MAX = 65535;
export const DOC_ID = /^[A-Za-z0-9_-]{1,64}$/;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function b64url(bytes) {
  let s = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  if (i < bytes.length) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    if (i + 1 < bytes.length) s += B64[(n >> 6) & 63];
  }
  return s;
}

export function fromB64url(s) {
  const out = [];
  let acc = 0, bits = 0;
  for (const ch of s) {
    const v = B64.indexOf(ch);
    if (v < 0) throw new TypeError('not base64url');
    acc = (acc << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 255); }
  }
  return Uint8Array.from(out);
}

/** A random id of 16 bytes, base64url (22 characters). */
export function randomId(rand = globalThis.crypto) {
  const b = new Uint8Array(16);
  rand.getRandomValues(b);
  return b64url(b);
}

function cmpBytes(a, b) {
  const x = fromB64url(a), y = fromB64url(b);
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return x.length === y.length ? 0 : x.length < y.length ? -1 : 1;
}

/** Orders two clocks: t, then c, then the device id bytewise. A missing clock is the smallest. */
export function cmpHlc(a, b) {
  if (!a) return b ? -1 : 0;
  if (!b) return 1;
  if (a.t !== b.t) return a.t < b.t ? -1 : 1;
  if (a.c !== b.c) return a.c < b.c ? -1 : 1;
  return cmpBytes(a.d, b.d);
}

/** The clock of a local op: t = max(wall, last.t); c resets when t grew, else counts; overflow moves t by 1 ms. */
export function nextHlc(last, wall, device) {
  let t = Math.max(Math.floor(wall), last ? last.t : 0);
  let c = 0;
  if (last && t === last.t) {
    c = last.c + 1;
    if (c > C_MAX) { t += 1; c = 0; }
  }
  if (t >= T_MAX) throw new RangeError('clock out of range');
  return { t, c, d: device };
}

/**
 * A received op's clock (bounded clocks, RT-5): adopted only if it is not more than SKEW ahead of
 * the wall clock. Returns { action: 'apply' | 'hold' | 'drop', last }.
 */
export function receiveHlc(last, at, wall) {
  if (!isHlc(at)) return { action: 'drop', last };
  if (at.t > wall + HOLD_MAX_MS) return { action: 'drop', last };
  if (at.t > wall + SKEW_MS) return { action: 'hold', last };
  const adopt = !last || at.t > last.t ? { t: at.t, c: at.c, d: last ? last.d : at.d } : last;
  return { action: 'apply', last: adopt };
}

export function isHlc(x) {
  return !!x && Number.isSafeInteger(x.t) && x.t >= 0 && x.t < T_MAX && Number.isInteger(x.c) && x.c >= 0 &&
    x.c <= C_MAX && typeof x.d === 'string' && /^[A-Za-z0-9_-]{22}$/.test(x.d);
}

/** Canonical JSON values only: no floats, no undefined, no NaN; plain objects and arrays. */
export function isCanonicalValue(v, depth = 0) {
  if (depth > 16) return false;
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isSafeInteger(v);
  if (Array.isArray(v)) return v.every((x) => isCanonicalValue(x, depth + 1));
  if (typeof v === 'object') {
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) return false;
    return Object.values(v).every((x) => isCanonicalValue(x, depth + 1));
  }
  return false;
}

/** The greatest field clock of a document (or null). */
export function maxFieldAt(doc) {
  let m = null;
  for (const k in doc.f) if (cmpHlc(doc.f[k].at, m) > 0) m = doc.f[k].at;
  return m;
}

export function isDeleted(doc) {
  return !!doc.del && cmpHlc(doc.del, maxFieldAt(doc)) > 0;
}

function emptyDoc(id) {
  return { id, f: {} };
}

/** Drops the values of fields older than the delete (a tombstone carries no title, note or place). */
function settle(doc) {
  if (!doc.del) return doc;
  for (const k in doc.f) {
    if (cmpHlc(doc.f[k].at, doc.del) < 0 && 'v' in doc.f[k]) doc.f[k] = { at: doc.f[k].at };
  }
  return doc;
}

/**
 * Applies one op to a document (or to nothing, creating it). Pure: returns a new document.
 *   op = { doc: id, set?: { field: value }, del?: true, at: hlc }
 * Commutative, associative and idempotent: any delivery order gives the same document.
 */
export function applyOp(doc, op) {
  if (!op || !DOC_ID.test(op.doc) || !isHlc(op.at)) throw new TypeError('bad op');
  const out = doc ? { id: doc.id, f: { ...doc.f }, ...(doc.del ? { del: doc.del } : {}) } : emptyDoc(op.doc);
  if (out.id !== op.doc) throw new TypeError('op for another document');
  if (op.set) {
    for (const [k, v] of Object.entries(op.set)) {
      if (!isCanonicalValue(v)) throw new TypeError(`field ${k}: not a canonical JSON value`);
      const cur = out.f[k];
      if (!cur || cmpHlc(op.at, cur.at) > 0) out.f[k] = { v, at: op.at };
    }
  }
  if (op.del && cmpHlc(op.at, out.del) > 0) out.del = op.at;
  return settle(out);
}

/** Merges two copies of one document field by field (for snapshots). Pure. */
export function mergeDocs(a, b) {
  if (!a) return b ? settle(structuredCloneDoc(b)) : null;
  if (!b) return settle(structuredCloneDoc(a));
  const out = { id: a.id, f: { ...a.f } };
  for (const [k, fb] of Object.entries(b.f)) {
    const fa = out.f[k];
    if (!fa || cmpHlc(fb.at, fa.at) > 0) out.f[k] = fb;
    else if (cmpHlc(fb.at, fa.at) === 0 && !('v' in fa) && 'v' in fb) out.f[k] = fb;
  }
  const del = cmpHlc(a.del, b.del) >= 0 ? a.del : b.del;
  if (del) out.del = del;
  return settle(out);
}

function structuredCloneDoc(d) {
  return { id: d.id, f: { ...d.f }, ...(d.del ? { del: d.del } : {}) };
}

/** The live values of a document, or null when it is deleted. */
export function docValues(doc) {
  if (!doc || isDeleted(doc)) return null;
  const o = {};
  for (const [k, f] of Object.entries(doc.f)) if ('v' in f && f.v !== null) o[k] = f.v;
  return o;
}

/** Canonical JSON text (sorted keys) of a value, for byte-for-byte comparisons. */
export function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
}
