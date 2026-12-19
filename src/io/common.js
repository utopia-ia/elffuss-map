// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// What every importer returns, and the helpers they share.
//   { format, title, points: [{ lat_e7, lon_e7, name, note, group, x }], lists?, dropped: {...} }
// `x` keeps the other properties of an imported point (local-only, at most 8 KiB) so an export can
// give them back; `group` is a folder of the source file (a KML folder), offered as a list.

import { e7, LAT_MAX, wrapLonE7 } from '../place.js';
import { cleanName, cleanNote } from '../text.js';

export const X_MAX_BYTES = 8 * 1024;
export const MAX_POINTS = 20000; // 001's limit for one collection

export function newResult(format) {
  return {
    format,
    title: '',
    points: [],
    dropped: { lines: 0, shapes: 0, images: 0, noCoords: 0, outOfRange: 0, other: 0 },
    keptProps: 0,
  };
}

/** Degrees (numbers or strings) → integers, or null when unusable. Longitudes wrap; latitudes beyond ±90° are refused. */
export function toE7Pair(lat, lon) {
  try {
    const la = e7(typeof lat === 'string' ? lat.trim() : lat);
    const lo = e7(typeof lon === 'string' ? lon.trim() : lon);
    if (la < -LAT_MAX || la > LAT_MAX) return null;
    return { lat_e7: la, lon_e7: wrapLonE7(lo) };
  } catch {
    return null;
  }
}

/** Keeps a JSON-able copy of extra properties when it fits in 8 KiB; numbers that are not integers become strings. */
export function keepX(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const clean = canonicalize(obj, 0);
  if (!clean || !Object.keys(clean).length) return null;
  const text = JSON.stringify(clean);
  if (new TextEncoder().encode(text).length > X_MAX_BYTES) return null;
  return clean;
}

function canonicalize(v, depth) {
  if (depth > 6) return undefined;
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isSafeInteger(v) ? v : Number.isFinite(v) ? String(v) : undefined;
  if (Array.isArray(v)) return v.map((x) => canonicalize(x, depth + 1)).filter((x) => x !== undefined);
  if (typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) {
      const c = canonicalize(x, depth + 1);
      if (c !== undefined) o[k] = c;
    }
    return o;
  }
  return undefined;
}

/** Plain text from an HTML-ish description (KML, GPX): line breaks kept, tags dropped, entities decoded. */
export function htmlToText(s) {
  if (!s) return '';
  let t = String(s)
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*\/?\s*(p|div|li|tr|h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '');
  t = t.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos|nbsp);/g, (m, e) => {
    if (e === 'nbsp') return ' ';
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '';
    }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e];
  });
  return t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Counts images in an HTML description (<img>) or media links. */
export function countImages(s) {
  if (!s) return 0;
  return (String(s).match(/<\s*img\b/gi) || []).length;
}

/** Adds a point (cleaned) to a result. */
export function addPoint(res, { lat_e7, lon_e7, name, note, group, x }) {
  const p = { lat_e7, lon_e7, name: cleanName(name), note: cleanNote(note) };
  if (group) p.group = cleanName(group, 60);
  const kept = keepX(x);
  if (kept) { p.x = kept; res.keptProps++; }
  res.points.push(p);
}
