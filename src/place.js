// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// The place value (contracts/place.md): integers in units of 10^-7 degrees, WGS 84.
//   place = { lat_e7, lon_e7, name?, note?, accuracy_m? }
// A sender rounds half away from zero; 180° and -180° are the same meridian and -180° is written.

import { cleanName, cleanNote, isShownText, NAME_MAX, NOTE_MAX } from './text.js';

export const LAT_MAX = 900000000;
export const LON_MAX = 1800000000;
export const ACCURACY_MAX = 100000;
export const LINK_BASE = 'https://map.elffuss.com/';
const PLACE_KEYS = new Set(['lat_e7', 'lon_e7', 'name', 'note', 'accuracy_m']);
const DECIMAL = /^([+-]?)(\d+\.?\d*|\.\d+)(?:[eE]([+-]?\d+))?$/;

/**
 * Degrees (a number or a decimal string) → integer degrees × 10^7, rounded half away from zero.
 * Works on the decimal digits, so 1.23456785 gives 12345679 even though 1.23456785 * 1e7 is
 * 12345678.499999998 in binary floating point.
 */
export function e7(value) {
  let s;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new RangeError('coordinate is not a finite number');
    s = String(value);
  } else if (typeof value === 'string') {
    s = value.trim();
  } else {
    throw new TypeError('coordinate must be a number or a decimal string');
  }
  const m = DECIMAL.exec(s);
  if (!m) throw new RangeError(`not a decimal number: ${JSON.stringify(String(value)).slice(0, 40)}`);
  const neg = m[1] === '-';
  const [ip, fp = ''] = m[2].split('.');
  const exp = m[3] ? parseInt(m[3], 10) : 0;
  let digits = ip + fp;
  let point = ip.length + exp + 7; // digits before the decimal point once scaled by 10^7
  if (point > 24) throw new RangeError('coordinate out of range');
  if (point < 0) { digits = '0'.repeat(-point) + digits; point = 0; }
  if (point > digits.length) digits += '0'.repeat(point - digits.length);
  let n = BigInt(digits.slice(0, point) || '0');
  if ((digits[point] || '0') >= '5') n += 1n;
  const out = Number(neg ? -n : n);
  return out === 0 ? 0 : out; // never -0
}

/** Integer × 10^7 → degrees as a number (for MapLibre and distances only; never stored). */
export function deg(v) {
  return v / 1e7;
}

/** Wraps a longitude in units of 10^-7 degrees into [-180°, 180°). 180° becomes -180°. */
export function wrapLonE7(lon) {
  const span = 2 * LON_MAX;
  let x = (lon + LON_MAX) % span;
  if (x < 0) x += span;
  return x - LON_MAX;
}

/**
 * Builds a place from degrees or e7 integers. Throws RangeError for a latitude beyond ±90°.
 * Longitudes outside [-180°, 180°) are wrapped. Text fields are cleaned (sender side).
 */
export function makePlace({ lat, lon, lat_e7, lon_e7, name, note, accuracy_m } = {}) {
  const la = lat_e7 ?? e7(lat);
  const lo = lon_e7 ?? e7(lon);
  if (!Number.isSafeInteger(la) || !Number.isSafeInteger(lo)) throw new TypeError('coordinates must be integers');
  if (la < -LAT_MAX || la > LAT_MAX) throw new RangeError('latitude out of range');
  const p = { lat_e7: la, lon_e7: wrapLonE7(lo) };
  const n = cleanName(name);
  if (n) p.name = n;
  const t = cleanNote(note);
  if (t) p.note = t;
  if (accuracy_m != null) {
    const a = Math.round(Number(accuracy_m));
    if (Number.isFinite(a)) p.accuracy_m = Math.min(ACCURACY_MAX, Math.max(0, a));
  }
  return p;
}

/** Strict check of a received place (no rewriting). Returns null when valid, else a reason. */
export function placeError(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'not an object';
  for (const k of Object.keys(p)) if (!PLACE_KEYS.has(k)) return `unknown key ${k}`;
  if (!Number.isSafeInteger(p.lat_e7) || p.lat_e7 < -LAT_MAX || p.lat_e7 > LAT_MAX) return 'bad lat_e7';
  if (!Number.isSafeInteger(p.lon_e7) || p.lon_e7 < -LON_MAX || p.lon_e7 > LON_MAX) return 'bad lon_e7';
  if ('name' in p && !isShownText(p.name, { max: NAME_MAX })) return 'bad name';
  if ('note' in p && !isShownText(p.note, { max: NOTE_MAX, lines: true })) return 'bad note';
  if ('accuracy_m' in p && (!Number.isSafeInteger(p.accuracy_m) || p.accuracy_m < 0 || p.accuracy_m > ACCURACY_MAX)) return 'bad accuracy_m';
  return null;
}

/** The link into Map: https://map.elffuss.com/#p=<lat_e7>,<lon_e7>[,<name>] (the fragment never reaches a server). */
export function placeLink(p, base = LINK_BASE) {
  let s = `${base}#p=${p.lat_e7},${wrapLonE7(p.lon_e7)}`;
  const n = cleanName(p.name);
  if (n) s += ',' + encodeURIComponent(n);
  return s;
}

/** Parses `#p=lat_e7,lon_e7[,name]` (with or without the leading #). Returns a place or null. */
export function parsePlaceFragment(hash) {
  const h = String(hash || '').replace(/^#/, '');
  const params = h.split('&');
  const entry = params.find((x) => x.startsWith('p='));
  if (!entry) return null;
  const body = entry.slice(2);
  const m = /^(-?\d{1,10}),(-?\d{1,10})(?:,(.*))?$/.exec(body);
  if (!m) return null;
  const la = Number(m[1]);
  const lo = Number(m[2]);
  if (la < -LAT_MAX || la > LAT_MAX || lo < -LON_MAX || lo > LON_MAX) return null;
  let name = '';
  if (m[3]) {
    try { name = decodeURIComponent(m[3]); } catch { name = ''; }
  }
  return makePlace({ lat_e7: la, lon_e7: lo, name });
}

/** True for `#pick=1` (the calendar's picker mode). */
export function isPickFragment(hash) {
  return String(hash || '').replace(/^#/, '').split('&').includes('pick=1');
}

/** Great-circle distance in metres between two places (e7 integers). */
export function distanceM(a, b) {
  const R = 6371008.8;
  const toRad = Math.PI / 180;
  const p1 = deg(a.lat_e7) * toRad, p2 = deg(b.lat_e7) * toRad;
  const dp = p2 - p1;
  const dl = (deg(b.lon_e7) - deg(a.lon_e7)) * toRad;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Web Mercator draws up to ±85.0511°; beyond it a place is kept and listed but drawn at the edge. */
export const MERCATOR_MAX_E7 = 850511287;
export function beyondMercator(p) {
  return Math.abs(p.lat_e7) > MERCATOR_MAX_E7;
}
