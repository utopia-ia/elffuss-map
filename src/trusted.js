// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// The one Trusted Types policy of the app, «elffuss-map» (named in the CSP header). It only turns
// into script URLs the app's own workers: MapLibre's worker, the towns search worker and the
// service worker, all on this origin. It makes no HTML: nothing in the app writes markup.

const root = new URL('../', import.meta.url);
const ALLOWED = new Set([
  new URL('vendor/maplibre-gl-6.23.0/maplibre-gl-worker.mjs', root).pathname,
  new URL('src/search/towns-worker.js', root).pathname,
  new URL('sw.js', root).pathname,
]);

function scriptUrl(input) {
  const u = new URL(String(input), location.href);
  if (u.origin !== location.origin || !ALLOWED.has(u.pathname) || u.hash) throw new TypeError(`script URL not allowed: ${u.pathname}`);
  return u.href;
}

function noHtml() {
  throw new TypeError('elffuss-map writes no HTML');
}

export const policy = globalThis.trustedTypes && globalThis.trustedTypes.createPolicy
  ? globalThis.trustedTypes.createPolicy('elffuss-map', { createScriptURL: scriptUrl, createHTML: noHtml })
  : { createScriptURL: scriptUrl, createHTML: noHtml };

export function trustedScriptUrl(path) {
  return policy.createScriptURL(new URL(path, root).href);
}
