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
  const main = new Array(n);
  const alts = new Array(n);
  for (let i = 0; i < n; i++) {
    const own = new Set([fold(idx.name[i])]);
    if (idx.ascii[i]) own.add(fold(idx.ascii[i]));
    // «\u0001key1\u0001key2…»: one indexOf finds the start of any name, ' ' + q the start of a later word.
    main[i] = '\u0001' + [...own].join('\u0001');
    const other = new Set();
    if (idx.alt && idx.alt[i]) for (const a of idx.alt[i].split('|')) { const f = fold(a); if (!own.has(f)) other.add(f); }
    alts[i] = other.size ? '\u0001' + [...other].join('\u0001') : '';
  }
  return { idx, main, alts, n };
}

function admin1Name(t, i, lang) {
  const code = `${t.idx.cc[i]}.${t.idx.a1[i]}`;
  if (lang === 'es' && t.idx.admin1_es && t.idx.admin1_es[code]) return t.idx.admin1_es[code];
  return (t.idx.admin1 && t.idx.admin1[code]) || '';
}

/** Places near the map's centre count up to 5 times more (Toledo from Madrid is the Spanish one). */
function nearBoost(near, lat_e7, lon_e7) {
  const toRad = Math.PI / 180;
  const p1 = (near.lat_e7 / 1e7) * toRad, p2 = (lat_e7 / 1e7) * toRad;
  const dl = ((lon_e7 - near.lon_e7) / 1e7) * toRad;
  const c = Math.sin(p1) * Math.sin(p2) + Math.cos(p1) * Math.cos(p2) * Math.cos(dl);
  const km = 6371 * Math.acos(Math.max(-1, Math.min(1, c)));
  return 1 + 4 * Math.exp(-km / 500);
}

// How much a kind of match counts against population: a place's own name beats a name in another
// language, and the start of a name beats the start of a later word.
const WEIGHT = [1, 1 / 20, 1 / 50, 1 / 1000];

/**
 * Finds towns: the start of a name or of a later word of it, in its own name, ASCII name or a Latin
 * alternate name (so «londres» finds London and «san» finds «San Sebastián» before «Puerto de San
 * Vicente»), ranked by population and kind of match. Returns [{ name, region, cc, pop, lat_e7, lon_e7 }].
 */
export function searchTowns(t, query, { limit = 8, lang = 'es', near = null } = {}) {
  const q = fold(query);
  if (q.length < 2) return [];
  const start = '\u0001' + q;
  const word = ' ' + q;
  const top = []; // [score, i], best first, at most `limit`
  for (let i = 0; i < t.n; i++) {
    let kind = -1;
    if (t.main[i].includes(start)) kind = 0;
    else if (t.alts[i] && t.alts[i].includes(start)) kind = 1;
    else if (t.main[i].includes(word)) kind = 2;
    else if (t.alts[i] && t.alts[i].includes(word)) kind = 3;
    if (kind < 0) continue;
    let score = Math.max(1, t.idx.pop[i]) * WEIGHT[kind];
    if (near) score *= nearBoost(near, t.idx.lat_e7[i], t.idx.lon_e7[i]);
    if (top.length === limit && score <= top[top.length - 1][0]) continue;
    let j = top.length;
    while (j > 0 && top[j - 1][0] < score) j--;
    top.splice(j, 0, [score, i]);
    if (top.length > limit) top.pop();
  }
  return top.map(([, i]) => ({
    name: t.idx.name[i],
    region: admin1Name(t, i, lang),
    cc: t.idx.cc[i],
    pop: t.idx.pop[i],
    lat_e7: t.idx.lat_e7[i],
    lon_e7: t.idx.lon_e7[i],
  }));
}
