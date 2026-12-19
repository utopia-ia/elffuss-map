// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Elffuss Map, step 0: the world map with your places, kept on this device. Builds the shell, ties the
// map, the lists and the sheets together, and handles the two other ways in: #p= links and the
// calendar's place picker (pick.html or #pick=1).

import { openDb } from './store/db.js';
import { Model } from './model.js';
import { detectLang, setLang, t } from './i18n.js';
import { clear, h } from './dom.js';
import { icon, leaf, pinSvg } from './icons.js';
import { APP_ROOT, CALENDAR_ORIGIN, DEFAULT_VIEW, IS_DEV } from './config.js';
import { isPickFragment, makePlace, parsePlaceFragment, deg } from './place.js';
import { trustedScriptUrl } from './trusted.js';
import { MapView } from './map/view.js';
import { closeSheet, initSheets, openSheet, sheetHeight, sheetOpen, toast } from './ui/sheet.js';
import { openCard, openChooser, openSave } from './ui/places.js';
import { openList, renderSide } from './ui/lists.js';
import { whereAmI } from './ui/locate.js';
import { Search } from './ui/search.js';
import { exportFlow, importFlow } from './ui/files.js';
import { afterFirstSave, notices, openAbout, openSettings } from './ui/settings.js';

const WIDE = '(min-width: 900px)';
const reduced = globalThis.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)').matches : false;

async function main() {
  const store = await openDb();
  setLang(detectLang(await store.kvGet('lang')));
  const model = await Model.load(store);
  const pick = document.body.dataset.mode === 'pick' || isPickFragment(location.hash);
  if (!pick) await model.ensureDefaults({ favorites: t('default_favorites'), want: t('default_want') });

  const ctx = {
    store, model, map: null, el: {}, installPrompt: null,
    state: {
      wide: matchMedia(WIDE).matches, tab: 'map', panel: { kind: 'lists' }, filter: null,
      sort: (await store.kvGet('sort')) || 'distance', selected: null, moving: null, draft: null, me: null, pick,
    },
  };
  if (IS_DEV) globalThis.__elffussMap = ctx; // test hook, local only

  Object.assign(ctx, {
    select(pid) {
      ctx.state.selected = pid;
      if (ctx.map) ctx.map.setSelected(pid);
      if (ctx.state.panel.kind === 'list') markCurrent(ctx);
    },
    setFilter(id) {
      ctx.state.filter = id && model.lists.has(id) ? id : null;
      renderChips(ctx);
      pushPins(ctx);
    },
    showMap({ fit } = {}) {
      if (!ctx.state.wide) setTab(ctx, 'map');
      if (fit) fitList(ctx, fit);
    },
    showList(id) {
      if (!ctx.state.wide) setTab(ctx, 'lists');
      openList(ctx, id);
      fitList(ctx, id);
    },
    openPlace(pid) {
      const p = model.places.get(pid);
      if (!p) return;
      if (ctx.state.filter && !p.copies.has(ctx.state.filter)) ctx.setFilter(null);
      ctx.showMap();
      openCard(ctx, pid, { fly: false });
      if (ctx.map) ctx.map.flyTo(p, Math.max(15, ctx.map.view().zoom), { offset: ctx.sheetOffset() });
    },
    openTown(town) {
      ctx.showMap();
      const zoom = town.pop > 1_000_000 ? 11 : town.pop > 100_000 ? 12 : 13.5;
      openSheet({
        title: town.name,
        body: h('p', { class: 'note' }, town.sub),
        foot: h('button', { class: 'btn wide', type: 'button', onclick: () => {
          closeSheet({ silent: true });
          openSave(ctx, { lat_e7: town.lat_e7, lon_e7: town.lon_e7, name: town.name });
        } }, icon('pin', 's'), t('save_here')),
      });
      if (ctx.map) ctx.map.flyTo(town, zoom, { offset: ctx.sheetOffset() });
    },
    /** Where the uncovered part of the map is: [x, y] from the map's middle to the middle of what shows. */
    sheetOffset() {
      const r = ctx.el.mapEl.getBoundingClientRect();
      if (ctx.state.wide) return sheetOpen() ? [Math.round(432 / 2), 0] : [0, 0];
      const top = 130; // search and chips
      const bottom = r.height - sheetHeight();
      return [0, Math.round((top + bottom) / 2 - r.height / 2)];
    },
    /** Padding for one fitBounds/fitRadius, around the sheet (`fallback`: its height before it opens). */
    sheetPadding(fallback = 0) {
      if (ctx.state.wide) return { left: sheetOpen() || fallback ? 450 : 40, top: 40, right: 40, bottom: 40 };
      return { top: 140, bottom: Math.max(sheetHeight(), fallback) + 20, left: 40, right: 40 };
    },
    padForSheet() {},
    openSettings: () => openSettings(ctx),
    importFlow: () => importFlow(ctx),
    exportFlow: (id) => exportFlow(ctx, id),
    async markExported() { await store.kvSet('lastExport', Date.now()); },
    async afterFirstSave() {
      const n = await afterFirstSave(ctx);
      // One notice at a time over the map: the home-screen hint says the same thing as the first-run line, and more.
      if (n) ctx.el.notices.replaceChildren(n);
    },
    savePref: (k, v) => store.kvSet(k, v),
    async setLanguage(l) {
      await store.kvSet('lang', l);
      location.reload();
    },
  });

  if (pick) return startPicker(ctx);

  buildShell(ctx);
  renderChips(ctx);
  renderSide(ctx);
  for (const n of await notices(ctx)) ctx.el.notices.append(n);
  model.addEventListener('change', () => {
    pushPins(ctx);
    renderChips(ctx);
    renderSide(ctx);
  });
  startMap(ctx);
  window.addEventListener('hashchange', () => openLink(ctx));
  registerServiceWorker();
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ctx.installPrompt = e; });
}

// ---------------------------------------------------------------- shell

function buildShell(ctx) {
  const root = h('div', { class: 'app', id: 'app' });
  const search = new Search(ctx, { settingsButton: true });
  ctx.search = search;
  ctx.el.notices = h('div', { class: 'side-notices' });
  ctx.el.sideNotices = h('div', { class: 'side-notices' });
  ctx.el.sideBody = h('div', { class: 'side-body' });
  ctx.el.sideSearch = h('div', { class: 'side-search' });
  ctx.el.side = h('aside', { class: 'side', id: 'side', 'aria-labelledby': 'side-title' },
    h('div', { class: 'side-top' }, h('span', { class: 'brand' }, leaf(), t('brand')), h('span', { class: 'grow' }),
      h('button', { class: 'ib', type: 'button', 'aria-label': t('settings'), onclick: () => ctx.openSettings() }, icon('gear'))),
    ctx.el.sideSearch, ctx.el.sideBody);
  ctx.el.chips = h('div', { class: 'mchips', role: 'group', 'aria-label': t('filter_label') });
  ctx.el.offline = h('p', { class: 'offline', role: 'status' }, icon('offline', 's'), t('offline'));
  ctx.el.offline.hidden = navigator.onLine !== false;
  ctx.el.mtop = h('div', { class: 'mtop' });
  ctx.el.mapEl = h('div', { id: 'map' });
  ctx.el.loading = h('div', { class: 'maploading', role: 'status' }, t('loading_map'));
  const locBtn = h('button', { class: 'mbtn go', type: 'button', 'aria-label': t('where_am_i'), onclick: () => whereAmI(ctx, locBtn) }, icon('locate'));
  const addBtn = h('button', { class: 'mbtn', type: 'button', 'aria-label': t('add_place'), onclick: () => addAtCenter(ctx) }, icon('plus'), icon('pinplus'));
  addBtn.firstChild.classList.add('narrow-only');
  addBtn.lastChild.classList.add('wide-only');
  const zoom = h('div', { class: 'zoom' },
    h('button', { type: 'button', 'aria-label': t('zoom_in'), onclick: () => ctx.map && ctx.map.zoomBy(1) }, icon('plus', 's')),
    h('button', { type: 'button', 'aria-label': t('zoom_out'), onclick: () => ctx.map && ctx.map.zoomBy(-1) }, icon('minus', 's')));
  ctx.el.fabs = h('div', { class: 'fabs' }, zoom, addBtn, locBtn);
  ctx.el.attr = h('button', { class: 'attr', type: 'button', onclick: () => openAbout() }, '© OpenStreetMap');
  ctx.el.mapwrap = h('main', { class: 'mapwrap' }, ctx.el.mapEl, ctx.el.loading, ctx.el.mtop, ctx.el.fabs, ctx.el.attr);
  ctx.el.tabMap = h('button', { type: 'button', 'aria-current': 'page', onclick: () => setTab(ctx, 'map') }, icon('map'), t('tab_map'));
  ctx.el.tabLists = h('button', { type: 'button', onclick: () => setTab(ctx, 'lists') }, icon('list'), t('tab_lists'));
  ctx.el.tabs = h('nav', { class: 'tabs', 'aria-label': t('tabs_label') }, ctx.el.tabMap, ctx.el.tabLists);
  root.append(ctx.el.side, ctx.el.mapwrap, ctx.el.tabs);
  clear(document.body).append(root);
  ctx.el.root = root;
  initSheets(root);
  const place = () => {
    const wide = matchMedia(WIDE).matches;
    ctx.state.wide = wide;
    if (wide) {
      ctx.el.sideSearch.append(search.el);
      ctx.el.sideNotices.append(ctx.el.notices);
      ctx.el.mtop.replaceChildren(ctx.el.offline);
      ctx.el.side.hidden = false;
    } else {
      ctx.el.mtop.replaceChildren(search.el, ctx.el.chips, ctx.el.notices, ctx.el.offline);
      ctx.el.side.hidden = ctx.state.tab !== 'lists';
    }
    renderSide(ctx);
    if (ctx.map) ctx.map.resize();
  };
  matchMedia(WIDE).addEventListener('change', place);
  place();
  window.addEventListener('online', () => { ctx.el.offline.hidden = true; });
  window.addEventListener('offline', () => { ctx.el.offline.hidden = false; });
  // The service worker says when tiles stop (or start) coming from the network.
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'elffuss-map:net') ctx.el.offline.hidden = !!e.data.online && navigator.onLine !== false;
  });
}

function setTab(ctx, tab) {
  ctx.state.tab = tab;
  ctx.el.tabMap.setAttribute('aria-current', tab === 'map' ? 'page' : 'false');
  ctx.el.tabLists.setAttribute('aria-current', tab === 'lists' ? 'page' : 'false');
  if (!ctx.state.wide) ctx.el.side.hidden = tab !== 'lists';
  if (tab === 'lists') { closeSheet({ silent: true }); renderSide(ctx); }
  if (tab === 'map' && ctx.map) requestAnimationFrame(() => ctx.map.resize());
}

function renderChips(ctx) {
  if (!ctx.el.chips) return;
  const chip = (id, label) => h('button', { class: 'mchip', type: 'button', 'aria-pressed': String(ctx.state.filter === id), onclick: () => ctx.setFilter(id) }, label);
  ctx.el.chips.replaceChildren(chip(null, t('all')), ...ctx.model.listArray().map((l) => chip(l.id, l.name)));
  const on = ctx.el.chips.querySelector('[aria-pressed="true"]');
  if (on && ctx.state.filter) requestAnimationFrame(() => {
    const c = ctx.el.chips;
    c.scrollLeft = Math.max(0, on.offsetLeft - (c.clientWidth - on.offsetWidth) / 2);
  });
}

function pushPins(ctx) {
  if (!ctx.map) return;
  ctx.map.setPlaces(ctx.model.placeArray(ctx.state.filter).map((p) => ({ pid: p.pid, lat_e7: p.lat_e7, lon_e7: p.lon_e7, name: p.name, icon: ctx.model.placeIcon(p) })));
}

function markCurrent(ctx) {
  for (const b of ctx.el.sideBody.querySelectorAll('.prow')) b.setAttribute('aria-current', 'false');
  renderSide(ctx);
}

function fitList(ctx, id) {
  if (!ctx.map || !ctx.map.map) return;
  const ps = ctx.model.placeArray(id);
  if (!ps.length) return;
  if (ps.length === 1) return ctx.map.flyTo(ps[0], 15);
  let w = 180, s = 90, e = -180, n = -90;
  for (const p of ps) { const x = deg(p.lon_e7), y = deg(p.lat_e7); w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  ctx.map.map.fitBounds([[w, Math.max(s, -85)], [e, Math.min(n, 85)]], { padding: ctx.state.wide ? 80 : { top: 150, bottom: 120, left: 40, right: 40 }, maxZoom: 16, duration: reduced ? 0 : 600 });
}

function addAtCenter(ctx) {
  if (!ctx.map || !ctx.map.map) return;
  const c = ctx.map.center();
  const pt = ctx.map.map.project([deg(c.lon_e7), deg(c.lat_e7)]);
  const name = ctx.map.suggestName(pt);
  openSave(ctx, { ...c, name, suggested: !!name });
}

// ---------------------------------------------------------------- map

async function startMap(ctx) {
  const saved = await ctx.store.kvGet('view');
  const view = saved && Number.isFinite(saved.lat) ? saved : DEFAULT_VIEW;
  const map = new MapView(ctx.el.mapEl, { lang: document.documentElement.lang, view, reducedMotion: reduced, labels: { map: t('map_label') } });
  try {
    await map.init();
  } catch (e) {
    ctx.el.loading.replaceChildren(h('p', { class: 'mapfail' }, t('map_failed')));
    return;
  }
  ctx.el.loading.remove();
  ctx.map = map;
  pushPins(ctx);
  if (!saved && ctx.model.places.size) fitAll(ctx);
  let viewTimer = null;
  map.addEventListener('view', (e) => {
    clearTimeout(viewTimer);
    viewTimer = setTimeout(() => {
      ctx.store.kvSet('view', e.detail); // this device only: never synced (data-model.md)
      if (ctx.state.panel.kind === 'list') renderSide(ctx);
    }, 400);
  });
  map.addEventListener('pins', (e) => {
    if (ctx.state.moveDraft) return;
    const pids = e.detail.pids;
    if (pids.length > 1) openChooser(ctx, pids);
    else openCard(ctx, pids[0], { fly: false });
  });
  map.addEventListener('tap', (e) => {
    ctx.search.close();
    if (ctx.state.moveDraft) return ctx.state.moveDraft(e.detail);
    if (sheetOpen()) closeSheet();
  });
  map.addEventListener('longpress', (e) => {
    if (ctx.state.moveDraft) return ctx.state.moveDraft(e.detail);
    const name = map.suggestName(e.detail.point);
    openSave(ctx, { lat_e7: e.detail.lat_e7, lon_e7: e.detail.lon_e7, name, suggested: !!name });
  });
  openLink(ctx);
}

function fitAll(ctx) {
  const ps = ctx.model.placeArray();
  if (ps.length === 1) return ctx.map.flyTo(ps[0], 14);
  let w = 180, s = 90, e = -180, n = -90;
  for (const p of ps) { const x = deg(p.lon_e7), y = deg(p.lat_e7); w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  ctx.map.map.fitBounds([[w, Math.max(s, -85)], [e, Math.min(n, 85)]], { padding: 80, maxZoom: 15, duration: 0 });
}

/** #p=lat_e7,lon_e7[,name]: opens the map there with the save sheet offered. */
function openLink(ctx) {
  const p = parsePlaceFragment(location.hash);
  if (!p) return;
  const clearHash = () => history.replaceState(null, '', location.pathname + location.search);
  ctx.showMap();
  // The sheet first, then one jump (no animation for the sheet to cut short) that puts the place above it.
  openSave(ctx, { lat_e7: p.lat_e7, lon_e7: p.lon_e7, name: p.name || '' });
  // The sheet grows as its lists fill in: jump again each time it changes size, for its first moments only.
  // On a phone the save sheet has a scrim, which sheetHeight() leaves out: measure its real top edge.
  const offset = () => {
    const el = sheetOpen();
    if (!el || ctx.state.wide) return ctx.sheetOffset();
    const r = ctx.el.mapEl.getBoundingClientRect();
    const bottom = el.getBoundingClientRect().top - r.top;
    return [0, Math.round((130 + bottom) / 2 - r.height / 2)];
  };
  const jump = () => { if (ctx.map) ctx.map.flyTo(p, 16, { offset: offset(), instant: true }); };
  jump();
  const sheet = sheetOpen();
  if (sheet && typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(jump);
    ro.observe(sheet);
    setTimeout(() => ro.disconnect(), 1500);
  }
  clearHash();
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register(trustedScriptUrl('sw.js'), { scope: APP_ROOT }).catch(() => {});
}

// ---------------------------------------------------------------- picker (for the calendar)

function startPicker(ctx) {
  const target = window.parent !== window ? window.parent : window.opener;
  const root = h('div', { class: 'app pick', id: 'app' });
  const search = new Search(ctx);
  ctx.search = search;
  ctx.el.mapEl = h('div', { id: 'map' });
  ctx.el.loading = h('div', { class: 'maploading', role: 'status' }, t('loading_map'));
  const name = h('input', { class: 'input', type: 'text', maxlength: '80', autocomplete: 'off', placeholder: t('pick_name_ph'), 'aria-label': t('f_name') });
  let touched = false;
  name.addEventListener('input', () => { touched = true; });
  const status = h('p', { class: 'note', role: 'status' }, target ? t('pick_hint') : t('pick_noparent'));
  const go = h('button', { class: 'btn wide', type: 'button', disabled: !target, onclick: () => {
    if (!ctx.map || !target) return;
    const c = ctx.map.center();
    const place = makePlace({ lat_e7: c.lat_e7, lon_e7: c.lon_e7, name: name.value });
    // One `place` (contracts/place.md): coordinates and an optional name; nothing else.
    // Typed message, the shape the calendar checks: { type: 'place', place }.
    const msg = { type: 'place', place: { lat_e7: place.lat_e7, lon_e7: place.lon_e7 } };
    if (place.name) msg.place.name = place.name;
    target.postMessage(msg, CALENDAR_ORIGIN);
    status.textContent = t('pick_sent');
  } }, icon('check', 's'), t('pick_go'));
  const bar = h('section', { class: 'pickbar', 'aria-labelledby': 'pick-t' }, h('h2', { id: 'pick-t' }, t('pick_title')), name, go, status);
  const cross = h('div', { class: 'crosshair', 'aria-hidden': 'true' }, pinSvg('pin'));
  ctx.el.mtop = h('div', { class: 'mtop' }, search.el);
  ctx.el.attr = h('button', { class: 'attr', type: 'button', onclick: () => openAbout() }, '© OpenStreetMap');
  root.append(h('main', { class: 'mapwrap' }, ctx.el.mapEl, ctx.el.loading, cross, ctx.el.mtop, ctx.el.attr), bar);
  clear(document.body).append(root);
  initSheets(root);
  Object.assign(ctx, {
    showMap() {},
    openPlace(pid) {
      const p = ctx.model.places.get(pid);
      if (!p || !ctx.map) return;
      ctx.map.flyTo(p, Math.max(16, ctx.map.view().zoom));
      name.value = p.name || '';
      touched = true;
    },
    openTown(town) {
      if (!ctx.map) return;
      ctx.map.flyTo(town, town.pop > 100_000 ? 12 : 14);
      name.value = town.name;
      touched = true;
    },
  });
  (async () => {
    const saved = await ctx.store.kvGet('view');
    const map = new MapView(ctx.el.mapEl, { lang: document.documentElement.lang, view: saved && Number.isFinite(saved.lat) ? saved : DEFAULT_VIEW, reducedMotion: reduced, labels: { map: t('map_label') } });
    try { await map.init(); } catch { ctx.el.loading.replaceChildren(h('p', { class: 'mapfail' }, t('map_failed'))); return; }
    ctx.el.loading.remove();
    ctx.map = map;
    map.setPlaces(ctx.model.placeArray().map((p) => ({ pid: p.pid, lat_e7: p.lat_e7, lon_e7: p.lon_e7, name: p.name, icon: ctx.model.placeIcon(p) })));
    const suggest = () => {
      if (touched) return;
      const c = map.center();
      name.value = map.suggestName(map.map.project([deg(c.lon_e7), deg(c.lat_e7)]));
    };
    map.addEventListener('view', suggest);
    map.map.on('idle', suggest); // once what is under the pin has been drawn
    map.addEventListener('tap', (e) => { touched = false; map.flyTo(e.detail, map.view().zoom); });
    map.addEventListener('pins', (e) => ctx.openPlace(e.detail.pids[0]));
    map.addEventListener('longpress', (e) => { touched = false; map.flyTo(e.detail, map.view().zoom); });
    const p = parsePlaceFragment(location.hash);
    if (p) { map.flyTo(p, 16); if (p.name) { name.value = p.name; touched = true; } }
    suggest();
  })();
  registerServiceWorker();
}

main().catch((e) => {
  const msg = document.createElement('p');
  msg.className = 'mapfail';
  msg.textContent = String(e && e.message || e);
  document.body.append(msg);
});
