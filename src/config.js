// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Where things live. On map.elffuss.com (and, from S0b, elffuss.com/map/) the tiles come from
// https://map.elffuss.com/t/{z}/{x}/{y}.mvt; anywhere else (local development and tests) from the
// page's own origin, which the dev server answers. Tests on localhost may override a few values
// through globalThis.ELFFUSS_MAP_TEST, set before the app loads; elsewhere that object is ignored.

const PROD_HOSTS = new Set(['map.elffuss.com', 'elffuss.com']);
const DEV_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export const IS_DEV = typeof location !== 'undefined' && DEV_HOSTS.has(location.hostname);
const test = IS_DEV && globalThis.ELFFUSS_MAP_TEST ? globalThis.ELFFUSS_MAP_TEST : {};

/** The app's root URL (ends with /), wherever it is served from. */
export const APP_ROOT = new URL('../', import.meta.url).href;

export const TILE_ORIGIN = 'https://map.elffuss.com';
export const TILE_PATH = '/t/{z}/{x}/{y}.mvt';
export const TILE_MAXZOOM = 14;

/** The tile URL template; braces are kept literally (not through new URL()). */
export function tileUrl() {
  if (test.tileUrl) return test.tileUrl;
  const origin = typeof location !== 'undefined' && PROD_HOSTS.has(location.hostname) ? TILE_ORIGIN : location.origin;
  return origin + TILE_PATH;
}

/** The only origin the picker answers (postMessage targetOrigin, exact). */
export const CALENDAR_ORIGIN = test.calendarOrigin || 'https://calendar.elffuss.com';

/** The base of links into Map (#p=…). */
export const LINK_BASE = 'https://map.elffuss.com/';

export const TOWNS_URL = new URL('../data/towns-20261216.json.gz', import.meta.url).href;
export const STYLE_URL = new URL('../map/style.json', import.meta.url).href;

/** First view when nothing was seen yet: Spain and its neighbours. */
export const DEFAULT_VIEW = { lng: -3.7, lat: 40.2, zoom: 4.6 };

export const COPY_REMINDER_DAYS = test.copyReminderDays ?? 30;
export const UNDO_MS = test.undoMs ?? 10000;
