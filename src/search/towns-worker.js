// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Same-origin module worker for the towns search. The index is fetched on the first search only,
// decompressed here (DecompressionStream) and kept in memory while the page is open.
// Messages in: { id, q, lang, url, near? }. Out: { id, results } | { id, error } | { loading: true }.

import { buildTowns, searchTowns } from './towns-core.js';

let towns = null;
let loading = null;

async function load(url) {
  if (towns) return towns;
  if (!loading) {
    loading = (async () => {
      self.postMessage({ loading: true });
      const res = await fetch(url, { credentials: 'same-origin' });
      if (!res.ok) throw new Error(`towns index: HTTP ${res.status}`);
      // The file is served as application/gzip (no Content-Encoding), so it is inflated here.
      const stream = res.body.pipeThrough(new DecompressionStream('gzip'));
      const text = await new Response(stream).text();
      towns = buildTowns(JSON.parse(text));
      return towns;
    })().catch((e) => { loading = null; throw e; });
  }
  return loading;
}

self.addEventListener('message', async (ev) => {
  const { id, q, lang, url, near } = ev.data || {};
  try {
    const t = await load(url);
    self.postMessage({ id, results: searchTowns(t, q, { lang, limit: 6, near }) });
  } catch (e) {
    self.postMessage({ id, error: String(e && e.message || e) });
  }
});
