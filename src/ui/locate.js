// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// «Dónde estoy» (US-1, FR-004): the location is read only after the tap, once, with
// getCurrentPosition (never watchPosition), after the sheet that says what it is for (m7). The
// position lives in memory while it is shown and is kept only if the person saves the place.

import { h } from '../dom.js';
import { icon } from '../icons.js';
import { fmtDistance, t } from '../i18n.js';
import { makePlace } from '../place.js';
import { closeSheet, openSheet, toast } from './sheet.js';
import { openSave } from './places.js';

/** Above this, the phone gave an approximate location (iOS «Ubicación aproximada» is kilometres). */
export const COARSE_M = 1500;

async function permissionState() {
  try {
    const p = await navigator.permissions.query({ name: 'geolocation' });
    return p.state; // 'granted' | 'prompt' | 'denied'
  } catch {
    return 'unknown';
  }
}

export async function whereAmI(ctx, button) {
  if (!('geolocation' in navigator)) return showDenied();
  const state = await permissionState();
  if (state === 'denied') return showDenied();
  if (state === 'granted') return locate(ctx, button);
  openSheet({
    label: t('loc_title'),
    modal: true,
    head: h('div', { class: 'sheet-h' }),
    body: [
      h('span', { class: 'loc-ic', 'aria-hidden': 'true' }, icon('locate')),
      h('h2', { class: 'sheet-title-lg' }, t('loc_title')),
      h('p', { class: 'lead' }, t('loc_text')),
      h('p', { class: 'note' }, t('loc_note')),
    ],
    foot: [
      h('button', { class: 'btn wide', type: 'button', onclick: () => { closeSheet({ silent: true }); locate(ctx, button); } }, t('continue')),
      h('button', { class: 'btn text wide', type: 'button', onclick: () => closeSheet() }, t('not_now')),
    ],
  });
}

function showDenied() {
  openSheet({
    title: t('loc_denied_title'),
    body: h('p', { class: 'lead' }, t('loc_denied_text')),
    foot: h('button', { class: 'btn wide ghost', type: 'button', onclick: () => closeSheet() }, t('ok')),
  });
}

function locate(ctx, button) {
  if (button) button.setAttribute('aria-busy', 'true');
  const waiting = toast(t('loc_wait'), { ms: 20000 });
  navigator.geolocation.getCurrentPosition((pos) => {
    if (button) button.removeAttribute('aria-busy');
    waiting.close();
    const c = pos.coords;
    let place;
    try {
      place = makePlace({ lat: Number(c.latitude.toFixed(7)), lon: Number(c.longitude.toFixed(7)), accuracy_m: c.accuracy });
    } catch {
      toast(t('loc_failed'));
      return;
    }
    showHere(ctx, place);
  }, (err) => {
    if (button) button.removeAttribute('aria-busy');
    waiting.close();
    if (err && err.code === 1) showDenied();
    else toast(t('loc_failed'));
  }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
}

function showHere(ctx, place) {
  const coarse = (place.accuracy_m || 0) > COARSE_M;
  ctx.state.me = place;
  ctx.showMap();
  if (ctx.map) {
    ctx.map.setMe(place);
    ctx.map.fitRadius(place, place.accuracy_m || 50, ctx.sheetPadding(200));
  }
  const accText = coarse ? t('approx_acc', { d: fmtDistance(place.accuracy_m) }) : t('accuracy', { d: fmtDistance(place.accuracy_m || 0) });
  openSheet({
    title: coarse ? t('approx') : t('you_here'),
    body: h('p', { class: 'acc' }, icon('target', 's'), accText),
    foot: [
      h('button', { class: 'btn wide', type: 'button', onclick: () => {
        closeSheet({ silent: true });
        const suggested = ctx.map && !coarse ? ctx.map.suggestName(ctx.map.map.project([place.lon_e7 / 1e7, place.lat_e7 / 1e7])) : '';
        openSave(ctx, { ...place, name: suggested, suggested: !!suggested, coarse });
      } }, icon('pin', 's'), t('save_here')),
    ],
    onClose: ({ silent }) => {
      if (!silent) forget(ctx);
    },
  });
}

/** Drops the location from memory and from the map. */
export function forget(ctx) {
  ctx.state.me = null;
  if (ctx.map) ctx.map.setMe(null);
}
