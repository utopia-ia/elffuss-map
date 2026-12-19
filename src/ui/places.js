// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// A place: its card (m2), saving and editing (m3), moving, sharing a link, «Cómo llegar» (US-9) and
// deleting with «Deshacer».

import { h } from '../dom.js';
import { icon } from '../icons.js';
import { fmtCoords, fmtDistance, getLang, joinNames, t } from '../i18n.js';
import { beyondMercator, placeLink } from '../place.js';
import { e7ToDecimal } from '../io/export.js';
import { LINK_BASE, UNDO_MS } from '../config.js';
import { closeSheet, openSheet, toast } from './sheet.js';
import { iconName, iconPicker, listChecks } from './forms.js';
import { LIST_MAX } from '../model.js';

function placeName(p) {
  return p.name || t('untitled');
}

// ---------------------------------------------------------------- card

export function openCard(ctx, pid, { fly = true } = {}) {
  const raw = ctx.model.places.get(pid);
  if (!raw) return;
  const p = ctx.model.view(raw);
  ctx.select(pid);

  const lists = ctx.model.listArray().filter((l) => p.lists.includes(l.id));
  const near = ctx.map ? ctx.map.nearbyLabel(p) : '';
  const sub = near || fmtCoords(p.lat_e7, p.lon_e7);
  const ic = ctx.model.placeIcon(p);
  const head = h('div', { class: 'placeh' },
    h('span', { class: 'badge', 'aria-hidden': 'true' }, icon(ic)),
    h('div', { class: 't' }, h('h2', {}, placeName(p)), h('small', { class: 'sub' }, sub)),
    h('button', { class: 'ib', type: 'button', 'aria-label': t('close'), onclick: () => closeSheet() }, icon('x')));
  const body = [];
  if (p.note) body.push(h('p', { class: 'pnote' }, p.note));
  body.push(h('p', { class: 'meta-l' },
    h('span', { class: 'brass-i' }, icon(lists[0] ? lists[0].icon : 'pin', 'xs')),
    t('in_lists', { lists: joinNames(lists.map((l) => l.name)) }), h('span', { 'aria-hidden': 'true' }, '·'),
    icon('lock', 'xs'), t('only_you_cap')));
  if (beyondMercator(p)) body.push(h('p', { class: 'warn-l' }, icon('info', 's'), t('beyond_edge')));
  body.push(h('div', { class: 'acts' },
    h('button', { class: 'btn', type: 'button', onclick: () => openDirections(ctx, p) }, icon('route', 's'), t('directions')),
    h('button', { class: 'btn ghost', type: 'button', onclick: () => openShare(ctx, p) }, icon('share', 's'), t('share')),
    h('button', { class: 'btn ghost', type: 'button', onclick: () => openEdit(ctx, pid) }, icon('pencil', 's'), t('edit'))));
  body.push(h('div', { class: 'acts2' },
    h('button', { class: 'btn text', type: 'button', onclick: () => startMove(ctx, pid) }, icon('move', 's'), t('move')),
    h('button', { class: 'btn text', type: 'button', onclick: () => confirmDelete(ctx, pid) }, icon('trash', 's'), t('delete'))));
  const sheet = openSheet({ head, body, className: 'card', onClose: () => ctx.select(null) });
  if (fly && ctx.map) ctx.map.flyTo(p, Math.max(15, ctx.map.view().zoom), { offset: ctx.sheetOffset() });
  // Once the map has settled around the place, name the street and the area it is in (from what is drawn).
  if (!near && ctx.map && ctx.map.map) {
    ctx.map.map.once('idle', () => {
      const label = sheet.el.isConnected && ctx.map.nearbyLabel(p);
      if (label) sheet.el.querySelector('small.sub').textContent = label;
    });
  }
}

/** Several pins under one tap: choose one. */
export function openChooser(ctx, pids) {
  const rows = pids.map((pid) => ctx.model.places.get(pid)).filter(Boolean).map((raw) => {
    const p = ctx.model.view(raw);
    return h('button', { class: 'prow', type: 'button', onclick: () => openCard(ctx, p.pid) },
      h('span', { class: 'ic' }, icon(ctx.model.placeIcon(p), 'xs')),
      h('span', { class: 't' }, h('b', {}, placeName(p)), p.note ? h('small', {}, p.note) : null));
  });
  openSheet({ title: t('here_n', { n: rows.length }), body: h('div', { class: 'prows' }, rows) });
}

// ---------------------------------------------------------------- delete

function confirmDelete(ctx, pid) {
  const raw = ctx.model.places.get(pid);
  if (!raw) return;
  const p = ctx.model.view(raw);
  openSheet({
    title: t('delete_q', { name: placeName(p) }),
    body: h('p', { class: 'note' }, t('delete_sub', { n: p.lists.length })),
    foot: [
      h('button', { class: 'btn wide danger', type: 'button', onclick: async () => {
        closeSheet({ silent: true });
        ctx.select(null);
        const token = await ctx.model.deletePlace(pid);
        toast(t('deleted_toast', { name: placeName(p) }), { action: t('undo'), ms: UNDO_MS, onAction: () => ctx.model.undoDelete(token) });
      } }, icon('trash', 's'), t('delete')),
      h('button', { class: 'btn text wide', type: 'button', onclick: () => openCard(ctx, pid, { fly: false }) }, t('cancel')),
    ],
    onClose: () => ctx.select(null),
  });
}

// ---------------------------------------------------------------- save and edit

/**
 * The sheet to save a new place. draft: { lat_e7, lon_e7, name?, suggested?, accuracy_m?, coarse?, lists? }
 */
export function openSave(ctx, draft) {
  openPlaceForm(ctx, { mode: 'new', draft });
}

export function openEdit(ctx, pid) {
  const raw = ctx.model.places.get(pid);
  if (!raw) return;
  const p = ctx.model.view(raw);
  openPlaceForm(ctx, { mode: 'edit', pid, draft: { lat_e7: p.lat_e7, lon_e7: p.lon_e7, name: p.name || '', note: p.note || '', icon: p.icon || null, accuracy_m: p.accuracy_m ?? null, lists: p.lists } });
}

function openPlaceForm(ctx, { mode, pid, draft }) {
  const lang = getLang();
  const lists = ctx.model.listArray();
  const defaults = draft.lists || (ctx.state.filter && ctx.model.lists.has(ctx.state.filter) ? [ctx.state.filter] : [lists.find((l) => l.kind === 'favorites')?.id || lists[0]?.id].filter(Boolean));
  const st = { ...draft, icon: draft.icon || null, lists: defaults, nameTouched: mode === 'edit' || !!draft.name && !draft.suggested };
  const iconOf = () => st.icon || (lists.find((l) => st.lists.includes(l.id)) || {}).icon || 'pin';

  if (mode === 'new') {
    ctx.state.draft = st;
    ctx.map && ctx.map.showMarker(st, { icon: iconOf(), label: t('draft_hint'), onMove: (q) => moveDraft(q) });
    if (st.accuracy_m) ctx.map && ctx.map.setMe({ ...st, dot: false });
  } else {
    ctx.select(pid);
  }

  const name = h('input', { class: 'input', id: 'f-name', type: 'text', maxlength: '120', autocomplete: 'off', value: st.name || '', placeholder: t('f_name_ph'),
    oninput: () => { st.nameTouched = true; sugg.hidden = true; } });
  const sugg = h('span', {}, t('f_suggested'));
  sugg.hidden = !(st.suggested && st.name);
  const note = h('textarea', { class: 'input', id: 'f-note', rows: '2', maxlength: '1200', placeholder: t('f_note_ph') });
  note.value = st.note || '';
  const acc = h('p', { class: 'acc' }, icon('target', 's'), h('span', {}));
  const showAcc = () => {
    acc.hidden = !st.accuracy_m;
    if (st.accuracy_m) acc.lastChild.textContent = st.coarse ? t('approx_acc', { d: fmtDistance(st.accuracy_m) }) : t('accuracy', { d: fmtDistance(st.accuracy_m) });
  };
  showAcc();
  const err = h('p', { class: 'err', role: 'alert' });
  err.hidden = true;
  const checks = listChecks(lists, st.lists, (v) => {
    st.lists = v;
    err.hidden = !!v.length;
    if (v.length) err.textContent = '';
    if (!st.icon) refreshIcon();
  });
  const iconLabel = h('span', { class: 't' });
  const iconBadge = h('span', { class: 'ic' });
  const pickerBox = h('div', {});
  pickerBox.hidden = true;
  const refreshIcon = () => {
    iconBadge.replaceChildren(icon(iconOf(), 's'));
    iconLabel.textContent = st.icon ? iconName(st.icon, lang) : t('icon_auto');
    if (mode === 'new' && ctx.map) ctx.map.setMarkerIcon(iconOf());
  };
  const toggle = h('button', { class: 'btn text', type: 'button', 'aria-expanded': 'false', onclick: () => {
    pickerBox.hidden = !pickerBox.hidden;
    toggle.setAttribute('aria-expanded', String(!pickerBox.hidden));
    if (!pickerBox.firstChild) pickerBox.append(iconPicker({ value: st.icon, auto: true, lang, label: t('f_icon'), onChange: (v) => { st.icon = v; refreshIcon(); } }).el);
  } }, t('icon_choose'));
  refreshIcon();

  function moveDraft(q) {
    st.lat_e7 = q.lat_e7;
    st.lon_e7 = q.lon_e7;
    if (st.accuracy_m) { st.accuracy_m = null; st.coarse = false; showAcc(); ctx.map && ctx.map.setMe(null); }
    if (!st.nameTouched && ctx.map) {
      const s = ctx.map.suggestName(ctx.map.map.project([q.lon_e7 / 1e7, q.lat_e7 / 1e7]));
      name.value = s;
      st.suggested = !!s;
      sugg.hidden = !s;
    }
  }
  if (mode === 'new') ctx.state.moveDraft = (q) => { ctx.map && ctx.map.moveMarker(q); moveDraft(q); };

  const saveBtn = h('button', { class: 'btn wide', type: 'submit' }, t('save'));
  const form = h('form', { class: 'stack', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (!st.lists.length) { err.textContent = t('pick_one_list'); err.hidden = false; return; }
    saveBtn.disabled = true;
    try {
      const fields = { name: name.value, note: note.value, icon: st.icon };
      if (mode === 'new') {
        const newPid = await ctx.model.savePlace({ ...fields, lat_e7: st.lat_e7, lon_e7: st.lon_e7, accuracy_m: st.accuracy_m ?? null }, st.lists);
        ctx.state.draft = null;
        closeSheet({ silent: true });
        cleanupDraft(ctx);
        const names = lists.filter((l) => st.lists.includes(l.id)).map((l) => l.name);
        toast(t('saved_toast', { list: joinNames(names) }));
        ctx.afterFirstSave();
        openCard(ctx, newPid, { fly: false });
      } else {
        await ctx.model.updatePlace(pid, fields);
        await ctx.model.setPlaceLists(pid, st.lists);
        closeSheet({ silent: true });
        toast(t('edited_toast'));
        openCard(ctx, pid, { fly: false });
      }
    } catch (ex) {
      saveBtn.disabled = false;
      err.textContent = ex && ex.code === 'list-full' ? t('list_full', { max: LIST_MAX }) : String(ex.message || ex);
      err.hidden = false;
    }
  } },
  h('label', { class: 'flab', for: 'f-name' }, t('f_name'), sugg), name,
  h('label', { class: 'flab', for: 'f-note' }, t('f_note')), note,
  acc,
  h('p', { class: 'sec' }, t('f_lists')), checks.el,
  h('div', { class: 'icon-row' }, iconBadge, h('span', { class: 't' }, h('span', { class: 'sr' }, t('f_icon') + ': '), iconLabel), toggle),
  pickerBox, err);

  openSheet({
    title: mode === 'new' ? t('save_title') : t('edit_title'),
    body: form,
    foot: saveBtn,
    focus: mode === 'edit' || !st.name ? 'first' : undefined,
    onClose: ({ silent }) => {
      if (mode === 'new') {
        ctx.state.draft = null;
        cleanupDraft(ctx);
      } else if (!silent) ctx.select(null);
    },
  });
  // The submit button lives in the sheet's foot: tie it to the form.
  form.id = 'place-form';
  saveBtn.setAttribute('form', 'place-form');
  if (mode === 'new' && ctx.map) ctx.map.flyTo(st, Math.max(ctx.map.view().zoom, 15), { offset: ctx.sheetOffset() });
}

function cleanupDraft(ctx) {
  ctx.state.moveDraft = null;
  // The location, if the draft came from «Dónde estoy», is forgotten: it is in the place if it was saved.
  ctx.state.me = null;
  if (ctx.map) { ctx.map.hideMarker(); ctx.map.setMe(null); }
}

// ---------------------------------------------------------------- move

export function startMove(ctx, pid) {
  const raw = ctx.model.places.get(pid);
  if (!raw || !ctx.map) return;
  const p = ctx.model.view(raw);
  closeSheet({ silent: true });
  ctx.showMap();
  ctx.state.moving = pid;
  ctx.select(pid);
  ctx.map.setHidden(pid);
  let pending = { lat_e7: p.lat_e7, lon_e7: p.lon_e7 };
  const markerEl = ctx.map.showMarker(p, { icon: ctx.model.placeIcon(p), label: t('move_pin', { name: placeName(p) }), onMove: (q) => { pending = q; } });
  ctx.state.moveDraft = (q) => { pending = q; ctx.map.moveMarker(q); };
  const done = h('button', { class: 'btn wide', type: 'button', onclick: async () => {
    await ctx.model.updatePlace(pid, { lat_e7: pending.lat_e7, lon_e7: pending.lon_e7, accuracy_m: null });
    closeSheet({ silent: true });
    endMove(ctx);
    toast(t('moved_toast'));
    openCard(ctx, pid, { fly: false });
  } }, icon('check', 's'), t('move_save'));
  openSheet({
    title: t('move_title', { name: placeName(p) }),
    body: h('p', { class: 'note' }, t('move_hint')),
    foot: [done, h('button', { class: 'btn text wide', type: 'button', onclick: () => closeSheet() }, t('cancel'))],
    onClose: ({ silent }) => { if (!silent) { endMove(ctx); ctx.select(null); } },
  });
  ctx.map.flyTo(p, Math.max(16, ctx.map.view().zoom), { offset: ctx.sheetOffset() });
  requestAnimationFrame(() => markerEl.focus({ preventScroll: true }));
}

function endMove(ctx) {
  ctx.state.moving = null;
  ctx.state.moveDraft = null;
  if (ctx.map) { ctx.map.hideMarker(); ctx.map.setHidden(null); }
}

// ---------------------------------------------------------------- share (S0: a link)

export function openShare(ctx, p) {
  const link = placeLink(p, LINK_BASE);
  const box = h('input', { class: 'linkbox', type: 'text', readonly: true, value: link, 'aria-label': t('share_link_label'), onfocus: () => box.select() });
  const foot = [h('button', { class: 'btn wide', type: 'button', onclick: async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast(t('copied'));
    } catch {
      box.focus();
      box.select();
      toast(t('copy_failed'));
    }
  } }, icon('copy', 's'), t('copy_link'))];
  if (typeof navigator.share === 'function') {
    foot.push(h('button', { class: 'btn ghost wide', type: 'button', onclick: () => {
      navigator.share({ title: placeName(p), url: link }).catch(() => {});
    } }, icon('share', 's'), t('share_more')));
  }
  openSheet({ title: t('share_title', { name: placeName(p) }), body: [h('p', { class: 'note' }, t('share_text')), box], foot, onClose: ({ silent }) => { if (!silent) openCard(ctx, p.pid, { fly: false }); } });
}

// ---------------------------------------------------------------- directions (US-9)

export function isAndroid() {
  const ua = navigator.userAgentData;
  if (ua && ua.platform) return /android/i.test(ua.platform);
  return /Android/i.test(navigator.userAgent);
}

export function directionsUrls(p) {
  const lat = e7ToDecimal(p.lat_e7), lon = e7ToDecimal(p.lon_e7);
  return {
    apple: `https://maps.apple.com/?daddr=${lat},${lon}`,
    google: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`,
    geo: `geo:${lat},${lon}?q=${lat},${lon}`,
  };
}

export function openDirections(ctx, p) {
  const u = directionsUrls(p);
  const a = (href, text, cls) => h('a', { class: `btn wide ${cls}`, href, target: '_blank', rel: 'noopener noreferrer', onclick: () => closeSheet() }, text);
  const foot = [];
  if (isAndroid()) foot.push(a(u.geo, t('dir_geo'), ''));
  foot.push(a(u.apple, t('dir_apple'), isAndroid() ? 'ghost' : ''), a(u.google, t('dir_google'), 'ghost'));
  openSheet({ title: t('dir_title'), body: h('p', { class: 'lead' }, t('dir_text')), foot, onClose: ({ silent }) => { if (!silent) openCard(ctx, p.pid, { fly: false }); } });
}

export function distanceLabel(m) {
  return fmtDistance(m);
}
