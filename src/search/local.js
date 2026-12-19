// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Search over the person's saved places, on the device, by name and note.

import { fold } from './fold.js';

/** places: [{ pid, name, note, … }] → the matching ones, names before notes, then by name. */
export function searchPlaces(places, query, { limit = 20 } = {}) {
  const q = fold(query);
  if (!q) return [];
  const scored = [];
  for (const p of places) {
    const n = fold(p.name);
    const t = fold(p.note);
    let s = -1;
    if (n.startsWith(q)) s = 0;
    else if ((' ' + n).includes(' ' + q)) s = 1;
    else if (n.includes(q)) s = 2;
    else if ((' ' + t).includes(' ' + q)) s = 3;
    else if (t.includes(q)) s = 4;
    if (s >= 0) scored.push([s, n, p]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
  return scored.slice(0, limit).map((x) => x[2]);
}
