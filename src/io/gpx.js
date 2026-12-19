// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// GPX import: waypoints become places; tracks and routes are counted as lines and left out.

import { addPoint, newResult, toE7Pair } from './common.js';
import { child, childText, children, parseXml } from './xml.js';

export function importGPX(text) {
  const root = parseXml(text);
  if (root.local !== 'gpx') throw new TypeError('not GPX');
  const res = newResult('gpx');
  const meta = child(root, 'metadata');
  res.title = meta ? childText(meta, 'name') : childText(root, 'name');
  for (const w of children(root, 'wpt')) {
    const pair = w.attrs.lat != null && w.attrs.lon != null ? toE7Pair(w.attrs.lat, w.attrs.lon) : null;
    if (!pair) { (w.attrs.lat == null || w.attrs.lon == null) ? res.dropped.noCoords++ : res.dropped.outOfRange++; continue; }
    const desc = childText(w, 'desc');
    const cmt = childText(w, 'cmt');
    const x = {};
    for (const k of ['sym', 'type', 'time', 'ele']) { const v = childText(w, k); if (v) x[k] = v; }
    const link = child(w, 'link');
    if (link && link.attrs.href) x.link = link.attrs.href;
    if (desc && cmt && desc !== cmt) x.cmt = cmt;
    addPoint(res, { ...pair, name: childText(w, 'name'), note: desc || cmt, x });
  }
  res.dropped.lines += children(root, 'trk').length + children(root, 'rte').length;
  return res;
}
