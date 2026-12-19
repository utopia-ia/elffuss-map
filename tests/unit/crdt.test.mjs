// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, mergeDocs, cmpHlc, nextHlc, receiveHlc, isDeleted, docValues, canonical, b64url, fromB64url, randomId, SKEW_MS, HOLD_MAX_MS } from '../../src/store/crdt.js';

const D1 = b64url(new Uint8Array(16).fill(1));
const D2 = b64url(new Uint8Array(16).fill(2));
const D3 = b64url(new Uint8Array(16).fill(200));

test('base64url round trip and random ids', () => {
  for (let n = 0; n < 40; n++) {
    const b = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n) & 255);
    assert.deepEqual(fromB64url(b64url(b)), b);
  }
  const id = randomId();
  assert.match(id, /^[A-Za-z0-9_-]{22}$/);
  assert.notEqual(randomId(), id);
});

test('clock order: t, then c, then device id bytewise (not the text order of base64url)', () => {
  assert.equal(cmpHlc({ t: 1, c: 0, d: D2 }, { t: 2, c: 0, d: D1 }), -1);
  assert.equal(cmpHlc({ t: 2, c: 1, d: D1 }, { t: 2, c: 0, d: D2 }), 1);
  assert.equal(cmpHlc({ t: 2, c: 0, d: D1 }, { t: 2, c: 0, d: D2 }), -1);
  // 'y' sorts after 'A' as text, but byte 200 ('yA…') is greater than byte 1 ('AQ…') as bytes too; check a case where text and bytes disagree:
  const a = b64url(Uint8Array.from([0xfb, ...new Array(15).fill(0)])); // starts with '-'
  const b = b64url(Uint8Array.from([0x04, ...new Array(15).fill(0)])); // starts with 'B'
  assert.ok(a < b, 'as text, "-" sorts before "B"');
  assert.equal(cmpHlc({ t: 1, c: 0, d: a }, { t: 1, c: 0, d: b }), 1, 'as bytes, 0xfb > 0x04');
  assert.equal(cmpHlc(null, { t: 0, c: 0, d: D1 }), -1);
});

test('local clock: monotonic, counter on equal time, overflow moves time', () => {
  let h = nextHlc(null, 1000, D1);
  assert.deepEqual(h, { t: 1000, c: 0, d: D1 });
  h = nextHlc(h, 999, D1); // wall clock went back
  assert.deepEqual(h, { t: 1000, c: 1, d: D1 });
  h = nextHlc({ t: 1000, c: 65535, d: D1 }, 1000, D1);
  assert.deepEqual(h, { t: 1001, c: 0, d: D1 });
  h = nextHlc(h, 5000, D1);
  assert.deepEqual(h, { t: 5000, c: 0, d: D1 });
});

test('bounded clocks: an op from the future is held, far future dropped', () => {
  const wall = 10_000_000;
  assert.equal(receiveHlc(null, { t: wall + SKEW_MS, c: 0, d: D2 }, wall).action, 'apply');
  assert.equal(receiveHlc(null, { t: wall + SKEW_MS + 1, c: 0, d: D2 }, wall).action, 'hold');
  assert.equal(receiveHlc(null, { t: wall + HOLD_MAX_MS + 1, c: 0, d: D2 }, wall).action, 'drop');
  const r = receiveHlc({ t: 5, c: 0, d: D1 }, { t: wall, c: 3, d: D2 }, wall);
  assert.deepEqual(r.last, { t: wall, c: 3, d: D1 });
  assert.equal(receiveHlc(null, { t: 1, c: 0, d: 'short' }, wall).action, 'drop');
});

test('per-field last writer wins; concurrent fields both survive', () => {
  let doc = applyOp(null, { doc: 'p1', set: { name: 'Bar', note: 'x' }, at: { t: 1, c: 0, d: D1 } });
  doc = applyOp(doc, { doc: 'p1', set: { name: 'Bar Pepe' }, at: { t: 2, c: 0, d: D2 } });
  doc = applyOp(doc, { doc: 'p1', set: { note: 'y' }, at: { t: 2, c: 0, d: D1 } });
  doc = applyOp(doc, { doc: 'p1', set: { name: 'old' }, at: { t: 1, c: 5, d: D3 } });
  assert.deepEqual(docValues(doc), { name: 'Bar Pepe', note: 'y' });
});

test('delete empties values, keeps clocks; a later write brings the document back', () => {
  let doc = applyOp(null, { doc: 'p1', set: { name: 'Secreto', note: 'nota', lat_e7: 1 }, at: { t: 1, c: 0, d: D1 } });
  doc = applyOp(doc, { doc: 'p1', del: true, at: { t: 2, c: 0, d: D1 } });
  assert.equal(isDeleted(doc), true);
  assert.equal(docValues(doc), null);
  assert.ok(!JSON.stringify(doc).includes('Secreto'), 'a tombstone carries no title');
  assert.ok(!JSON.stringify(doc).includes('nota'));
  // An older write arriving late stays empty.
  doc = applyOp(doc, { doc: 'p1', set: { name: 'tarde' }, at: { t: 1, c: 9, d: D2 } });
  assert.ok(!JSON.stringify(doc).includes('tarde'));
  assert.equal(isDeleted(doc), true);
  // A newer write (undo) brings it back with what it sets.
  doc = applyOp(doc, { doc: 'p1', set: { name: 'Secreto', lat_e7: 1 }, at: { t: 3, c: 0, d: D1 } });
  assert.deepEqual(docValues(doc), { name: 'Secreto', lat_e7: 1 });
});

test('refuses floats and other non-canonical values', () => {
  assert.throws(() => applyOp(null, { doc: 'p1', set: { lat: 40.4 }, at: { t: 1, c: 0, d: D1 } }), /canonical/);
  assert.throws(() => applyOp(null, { doc: 'p1', set: { v: undefined }, at: { t: 1, c: 0, d: D1 } }), /canonical/);
  assert.throws(() => applyOp(null, { doc: 'p1', set: { v: new Date() }, at: { t: 1, c: 0, d: D1 } }), /canonical/);
  assert.throws(() => applyOp(null, { doc: 'bad id!', set: {}, at: { t: 1, c: 0, d: D1 } }), /bad op/);
  assert.throws(() => applyOp(null, { doc: 'p1', set: {}, at: { t: 1.5, c: 0, d: D1 } }), /bad op/);
});

// Property test: random ops, random order, duplicates; three replicas converge byte for byte.
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}
const FIELDS = ['name', 'note', 'lat_e7', 'lon_e7', 'icon'];
const DEVICES = [D1, D2, D3];

test('merge converges for any delivery order (300 seeds)', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const r = rng(seed);
    const ops = [];
    const clocks = DEVICES.map(() => null);
    for (let i = 0; i < 40; i++) {
      const k = Math.floor(r() * 3);
      clocks[k] = nextHlc(clocks[k], 1000 + Math.floor(r() * 50), DEVICES[k]);
      const doc = 'd' + Math.floor(r() * 3);
      if (r() < 0.15) ops.push({ doc, del: true, at: clocks[k] });
      else {
        const set = {};
        for (const f of FIELDS) if (r() < 0.4) set[f] = f.endsWith('e7') ? Math.floor(r() * 1e9) : 'v' + Math.floor(r() * 1000);
        ops.push({ doc, set, at: clocks[k] });
      }
    }
    const replicas = [0, 1, 2].map((rep) => {
      const order = ops.map((o, i) => [r(), o]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
      if (rep === 1) order.push(...order.slice(0, 10)); // duplicates
      const docs = {};
      for (const op of order) docs[op.doc] = applyOp(docs[op.doc], op);
      return docs;
    });
    const want = canonical(replicas[0]);
    assert.equal(canonical(replicas[1]), want, `seed ${seed}`);
    assert.equal(canonical(replicas[2]), want, `seed ${seed}`);
    // Snapshot merge gives the same result as replaying.
    const half = {};
    for (const op of ops.slice(0, 20)) half[op.doc] = applyOp(half[op.doc], op);
    const rest = {};
    for (const op of ops.slice(20)) rest[op.doc] = applyOp(rest[op.doc], op);
    const merged = {};
    for (const id of new Set([...Object.keys(half), ...Object.keys(rest)])) merged[id] = mergeDocs(half[id], rest[id]);
    assert.equal(canonical(merged), want, `snapshot seed ${seed}`);
  }
});
