// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Search over the towns index (data/towns-<date>.json.gz, GeoNames cities1000, CC BY 4.0): names,
// ASCII names and Latin alternate names, folded. Rows come sorted by population, so the first
// matches are the largest places. Pure: used by the worker and by the tests.

import { fold } from './fold.js';

/** Builds the in-memory search structure from the parsed index JSON. */
export function buildTowns(idx) {
  if (!idx || idx.v !== 1 || !Array.isArray(idx.name)) throw new TypeError('bad towns index');
  const n = idx.name.length;
  const keys = new Array(n);
  for (let i = 0; i < n; i++) {
    const parts = [fold(idx.name[i])];
    if (idx.ascii[i]) parts.push(fold(idx.ascii[i]));
    if (idx.alt && idx.alt[i]) for (const a of idx.alt[i].split('|')) parts.push(fold(a));
    // One string per place: «\u0001key1\u0001key2…» lets one indexOf find a word start in any name.
    keys[i] = '\u0001' + [...new Set(parts)].join('\u0001');
  }
  return { idx, keys, n };
}

function admin1Name(t, i, lang) {
  const code = `${t.idx.cc[i]}.${t.idx.a1[i]}`;
  if (lang === 'es' && t.idx.admin1_es && t.idx.admin1_es[code]) return t.idx.admin1_es[code];
  return (t.idx.admin1 && t.idx.admin1[code]) || '';
}

/**
 * Finds towns. A match at the start of a name ranks above a match at the start of a later word
 * («san» finds «San Sebastián» before «Puerto de San Vicente»), then population decides.
 * Returns [{ name, region, cc, pop, lat_e7, lon_e7 }].
 */
export function searchTowns(t, query, { limit = 8, lang = 'es' } = {}) {
  const q = fold(query);
  if (q.length < 2) return [];
  const starts = [];
  const words = [];
  const needleStart = '\u0001' + q;
  const needleWord = ' ' + q;
  for (let i = 0; i < t.n && starts.length < limit; i++) {
    const k = t.keys[i];
    if (k.includes(needleStart)) starts.push(i);
    else if (words.length < limit && k.includes(needleWord)) words.push(i);
  }
  const picked = starts.concat(words).slice(0, limit);
  return picked.map((i) => ({
    name: t.idx.name[i],
    region: admin1Name(t, i, lang),
    cc: t.idx.cc[i],
    pop: t.idx.pop[i],
    lat_e7: t.idx.lat_e7[i],
    lon_e7: t.idx.lon_e7[i],
  }));
}
