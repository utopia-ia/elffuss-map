// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Ajustes, «Acerca de» (with the attributions: OpenStreetMap, GeoNames, the software), and the step-0
// notices: «Se guarda en este aparato» on first run, «Haz una copia» once after 30 days without an
// export, the home-screen hint, and asking the browser to keep the data (navigator.storage.persist).

import { h } from '../dom.js';
import { icon, leaf } from '../icons.js';
import { getLang, t } from '../i18n.js';
import { COPY_REMINDER_DAYS } from '../config.js';
import { closeSheet, openSheet } from './sheet.js';

export const VERSION = '0.1.0';
const DAY = 24 * 60 * 60 * 1000;

export function isStandalone() {
  return (globalThis.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
}

function isIOS() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export async function openSettings(ctx) {
  const lang = getLang();
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': t('set_lang') },
    [['es', 'Español'], ['en', 'English']].map(([l, label]) => h('button', { type: 'button', lang: l, 'aria-pressed': String(l === lang), onclick: () => ctx.setLanguage(l) }, label)));
  let persisted = false;
  try { persisted = await navigator.storage.persisted(); } catch { /* not offered */ }
  const persistLine = h('p', { class: 'note' }, persisted ? t('set_persist_on') : t('set_persist_off'));
  const persistBtn = persisted ? null : h('button', { class: 'btn ghost', type: 'button', onclick: async () => {
    let ok = false;
    try { ok = await navigator.storage.persist(); } catch { /* not offered */ }
    persistLine.textContent = ok ? t('set_persist_on') : t('set_persist_off');
    if (ok) persistBtn.remove();
  } }, t('set_persist_ask'));
  const install = isStandalone() ? h('p', { class: 'note' }, t('installed'))
    : ctx.installPrompt ? h('button', { class: 'btn ghost', type: 'button', onclick: async () => { ctx.installPrompt.prompt(); ctx.installPrompt = null; closeSheet(); } }, icon('phone', 's'), t('install_btn'))
      : h('p', { class: 'note' }, isIOS() ? t('install_ios') : t('install_other'));
  const row = (ic, label, fn) => h('button', { class: 'row', type: 'button', onclick: () => { closeSheet({ silent: true }); fn(); } },
    h('span', { class: 'ic' }, icon(ic, 's')), h('span', { class: 't' }, h('b', {}, label)));
  openSheet({
    title: t('set_title'),
    body: [
      h('p', { class: 'sec' }, t('set_lang')), seg,
      h('p', { class: 'sec' }, t('set_data')),
      h('p', { class: 'note' }, t('set_device')),
      h('div', { class: 'group' }, row('export', t('set_export_all'), () => ctx.exportFlow(null)), row('import', t('set_import'), () => ctx.importFlow())),
      persistLine, persistBtn,
      h('p', { class: 'sec', id: 'set-install' }, t('set_install')), install,
      h('div', { class: 'group' }, row('info', t('set_about'), () => openAbout())),
      h('p', { class: 'note' }, t('version', { v: VERSION })),
    ],
  });
}

export function openAbout() {
  const a = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
  openSheet({
    title: t('about_title'),
    body: h('div', { class: 'stack about' },
      h('p', { class: 'brand' }, leaf(), 'Elffuss Map'),
      h('p', {}, t('about_text')),
      h('p', {}, t('about_osm'), ' ', a('https://www.openstreetmap.org/copyright', t('about_osm_link'))),
      h('p', {}, t('about_geonames'), ' ', a('https://www.geonames.org/', t('about_geonames_link'))),
      h('p', {}, t('about_software')),
      h('p', {}, t('about_source'), ' ', a('https://github.com/utopia-ia/elffuss-map', 'github.com/utopia-ia/elffuss-map')),
      h('p', {}, a('https://elffuss.com', t('about_home')))),
  });
}

/** The notices of step 0, in priority order. Returns nodes for the notices area. */
export async function notices(ctx) {
  const kv = ctx.store;
  const now = Date.now();
  let first = await kv.kvGet('firstRun');
  if (!first) { first = now; await kv.kvSet('firstRun', first); }
  const out = [];
  const dismiss = (key, node) => h('button', { class: 'ib', type: 'button', 'aria-label': t('dismiss'), onclick: async () => { node.remove(); await kv.kvSet(key, now); } }, icon('x', 's'));

  // «Haz una copia», once after 30 days without an export (and only with places to copy).
  const lastExport = (await kv.kvGet('lastExport')) || first;
  const shownFor = await kv.kvGet('copyReminderFor');
  if (ctx.model.places.size && now - lastExport > COPY_REMINDER_DAYS * DAY && shownFor !== lastExport) {
    const n = h('div', { class: 'notice', role: 'note' }, icon('export', 's'), h('span', {}, t('copy_reminder')));
    n.append(h('button', { class: 'act', type: 'button', onclick: () => { n.remove(); ctx.exportFlow(null); } }, t('copy_now')),
      h('button', { class: 'ib', type: 'button', 'aria-label': t('dismiss'), onclick: () => n.remove() }, icon('x', 's')));
    await kv.kvSet('copyReminderFor', lastExport);
    out.push(n);
  }
  // First run: where things are kept.
  if (!(await kv.kvGet('firstLineDismissed'))) {
    const n = h('div', { class: 'notice', role: 'note' }, icon('phone', 's'), h('span', {}, t('first_line')));
    n.append(dismiss('firstLineDismissed', n));
    out.push(n);
  }
  return out;
}

/** After the first place is saved: ask the browser to keep the data, and offer the home screen once. */
export async function afterFirstSave(ctx) {
  const kv = ctx.store;
  if (!(await kv.kvGet('persistAsked'))) {
    await kv.kvSet('persistAsked', Date.now());
    try { await navigator.storage.persist(); } catch { /* not offered */ }
  }
  if (isStandalone() || (await kv.kvGet('installHintShown'))) return null;
  await kv.kvSet('installHintShown', Date.now());
  const n = h('div', { class: 'notice', role: 'note' }, icon('phone', 's'), h('span', {}, t('install_hint')));
  n.append(h('button', { class: 'act', type: 'button', onclick: () => { n.remove(); ctx.openSettings(); } }, t('install_how')),
    h('button', { class: 'ib', type: 'button', 'aria-label': t('dismiss'), onclick: () => n.remove() }, icon('x', 's')));
  return n;
}
