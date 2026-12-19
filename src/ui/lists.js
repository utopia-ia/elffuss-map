// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// The lists (m4) and one list's places (m5's side), sorted by distance from the map's centre or by
// name. On a phone this is the «Listas» page; on a wide screen, the column beside the map. Everything
// the map does can be done from here with a keyboard or a screen reader.

import { clear, h } from '../dom.js';
import { icon } from '../icons.js';
import { fmtDistance, getLang, t } from '../i18n.js';
import { distanceM } from '../place.js';
import { closeSheet, openSheet, toast } from './sheet.js';
import { iconPicker } from './forms.js';

const PAGE = 300;

function countLine(ctx, id) {
  return `${t('n_places', { n: ctx.model.countIn(id) })} · ${t('only_you')}`;
}

export function renderSide(ctx) {
  const body = ctx.el.sideBody;
  const keepScroll = body.scrollTop;
  clear(body);
  body.append(ctx.el.sideNotices);
  const panel = ctx.state.panel;
  if (panel.kind === 'list' && ctx.model.lists.has(panel.id)) renderList(ctx, body, panel.id);
  else { ctx.state.panel = { kind: 'lists' }; renderLists(ctx, body); }
  body.scrollTop = keepScroll;
}

function renderLists(ctx, body) {
  const lists = ctx.model.listArray();
  body.append(h('div', { class: 'pagehead lists' },
    h('h1', { id: 'side-title' }, t('lists_title')),
    ctx.state.wide ? null : h('button', { class: 'ib', type: 'button', 'aria-label': t('more'), 'aria-haspopup': 'dialog', onclick: () => openListsMenu(ctx) }, icon('more'))));
  body.append(h('div', { class: 'group' }, lists.map((l) =>
    h('button', { class: 'row tall', type: 'button', onclick: () => openList(ctx, l.id) },
      h('span', { class: 'ic lg' }, icon(l.icon)),
      h('span', { class: 't' }, h('b', {}, l.name), h('small', {}, countLine(ctx, l.id))),
      icon('chev-r', 'xs chev')))));
  body.append(h('div', { class: 'group' },
    h('button', { class: 'row action', type: 'button', onclick: () => openListForm(ctx) },
      h('span', { class: 'ic' }, icon('plus', 's')), h('span', { class: 't' }, h('b', {}, t('new_list')))),
    h('button', { class: 'row action', type: 'button', onclick: () => ctx.importFlow() },
      h('span', { class: 'ic' }, icon('import', 's')),
      h('span', { class: 't' }, h('b', {}, t('import_title')), h('small', {}, t('import_sub'))))));
  body.append(h('p', { class: 'foot' }, t('lists_foot')));
}

export function openList(ctx, id) {
  ctx.state.panel = { kind: 'list', id };
  ctx.state.shown = PAGE;
  ctx.setFilter(id);
  renderSide(ctx);
  ctx.el.sideBody.scrollTop = 0;
  const h1 = ctx.el.sideBody.querySelector('h1');
  if (h1) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); }
}

function renderList(ctx, body, id) {
  const l = ctx.model.lists.get(id);
  const lang = getLang();
  const places = ctx.model.placeArray(id);
  const center = ctx.map ? ctx.map.center() : null;
  for (const p of places) p.dist = center ? distanceM(center, p) : null;
  const collator = new Intl.Collator(lang, { sensitivity: 'base', numeric: true });
  if (ctx.state.sort === 'name' || !center) places.sort((a, b) => collator.compare(a.name || '', b.name || ''));
  else places.sort((a, b) => a.dist - b.dist);

  body.append(h('button', { class: 'crumb', type: 'button', onclick: () => { ctx.state.panel = { kind: 'lists' }; ctx.setFilter(null); renderSide(ctx); } },
    icon('back', 's'), t('back_lists')));
  body.append(h('div', { class: 'lhead' },
    h('span', { class: 'ic lg' }, icon(l.icon)),
    h('div', { class: 't' }, h('h1', { id: 'side-title' }, l.name), h('small', {}, countLine(ctx, id))),
    h('button', { class: 'ib', type: 'button', 'aria-label': t('list_menu'), 'aria-haspopup': 'dialog', onclick: () => openListMenu(ctx, id) }, icon('more'))));
  if (!places.length) {
    body.append(h('p', { class: 'empty' }, t('list_empty')));
    return;
  }
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': t('sort_label') },
    ['distance', 'name'].map((k) => h('button', { type: 'button', 'aria-pressed': String((ctx.state.sort || 'distance') === k), disabled: k === 'distance' && !center,
      onclick: () => { ctx.state.sort = k; ctx.savePref('sort', k); renderSide(ctx); } }, t(k === 'distance' ? 'by_distance' : 'by_name'))));
  body.append(seg);
  if (!ctx.state.wide) {
    body.append(h('button', { class: 'btn ghost', type: 'button', onclick: () => { ctx.setFilter(id); ctx.showMap({ fit: id }); } }, icon('map', 's'), t('show_on_map')));
  }
  const shown = places.slice(0, ctx.state.shown || PAGE);
  const rows = h('div', { class: 'prows' }, shown.map((p) => {
    const far = ctx.map && !ctx.map.isVisible(p);
    return h('button', { class: `prow${far ? ' far' : ''}`, type: 'button', 'aria-current': String(ctx.state.selected === p.pid),
      onclick: () => ctx.openPlace(p.pid) },
    h('span', { class: 'ic' }, icon(ctx.model.placeIcon(p), 'xs')),
    h('span', { class: 't' }, h('b', {}, p.name || t('untitled')), p.note ? h('small', {}, p.note.split('\n')[0]) : null),
    p.dist != null ? h('span', { class: 'dist' }, fmtDistance(p.dist)) : null);
  }));
  body.append(rows);
  if (places.length > shown.length) {
    body.append(h('button', { class: 'btn text', type: 'button', onclick: () => { ctx.state.shown = (ctx.state.shown || PAGE) + PAGE; renderSide(ctx); } },
      `${shown.length} / ${places.length}`));
  }
}

// ---------------------------------------------------------------- list sheets

function openListsMenu(ctx) {
  const row = (ic, label, fn) => h('button', { class: 'row', type: 'button', onclick: () => { closeSheet({ silent: true }); fn(); } },
    h('span', { class: 'ic' }, icon(ic, 's')), h('span', { class: 't' }, h('b', {}, label)));
  openSheet({ title: t('lists_title'), body: h('div', { class: 'group' },
    row('plus', t('new_list'), () => openListForm(ctx)),
    row('import', t('import_title'), () => ctx.importFlow()),
    row('export', t('set_export_all'), () => ctx.exportFlow(null)),
    row('gear', t('settings'), () => ctx.openSettings())) });
}

function openListMenu(ctx, id) {
  const l = ctx.model.lists.get(id);
  const row = (ic, label, fn, cls = '') => h('button', { class: `row ${cls}`, type: 'button', onclick: () => { closeSheet({ silent: true }); fn(); } },
    h('span', { class: 'ic' }, icon(ic, 's')), h('span', { class: 't' }, h('b', {}, label)));
  openSheet({ title: l.name, body: h('div', { class: 'group' },
    row('map', t('show_on_map'), () => { ctx.setFilter(id); ctx.showMap({ fit: id }); }),
    row('pencil', t('rename'), () => openListForm(ctx, id)),
    row('export', t('export_list'), () => ctx.exportFlow(id)),
    row('trash', t('delete_list'), () => confirmDeleteList(ctx, id))) });
}

function confirmDeleteList(ctx, id) {
  const l = ctx.model.lists.get(id);
  openSheet({
    title: t('delete_list_q', { name: l.name }),
    body: h('p', { class: 'note' }, t('delete_list_sub')),
    foot: [
      h('button', { class: 'btn wide danger', type: 'button', onclick: async () => {
        closeSheet({ silent: true });
        await ctx.model.deleteList(id);
        if (ctx.state.filter === id) ctx.setFilter(null);
        ctx.state.panel = { kind: 'lists' };
        renderSide(ctx);
        toast(t('list_deleted', { name: l.name }));
      } }, icon('trash', 's'), t('delete')),
      h('button', { class: 'btn text wide', type: 'button', onclick: () => closeSheet() }, t('cancel')),
    ],
  });
}

/** New list, or edit one (name and drawing). */
export function openListForm(ctx, id = null, { onDone } = {}) {
  const l = id ? ctx.model.lists.get(id) : null;
  let chosen = l ? l.icon : 'pin';
  const name = h('input', { class: 'input', id: 'l-name', type: 'text', maxlength: '60', autocomplete: 'off', value: l ? l.name : '', placeholder: t('new_list_ph') });
  const err = h('p', { class: 'err', role: 'alert' });
  err.hidden = true;
  const picker = iconPicker({ value: chosen, lang: getLang(), label: t('list_icon'), onChange: (v) => { chosen = v; } });
  const btn = h('button', { class: 'btn wide', type: 'submit', form: 'list-form' }, l ? t('save') : t('create'));
  const form = h('form', { class: 'stack', id: 'list-form', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (!name.value.trim()) { err.textContent = t('list_name'); err.hidden = false; name.focus(); return; }
    btn.disabled = true;
    let newId = id;
    if (l) await ctx.model.updateList(id, { name: name.value, icon: chosen });
    else newId = await ctx.model.createList({ name: name.value, icon: chosen });
    closeSheet({ silent: true });
    if (onDone) onDone(newId);
    else openList(ctx, newId);
  } }, h('label', { class: 'flab', for: 'l-name' }, t('list_name')), name, h('p', { class: 'sec' }, t('list_icon')), picker.el, err);
  openSheet({ title: l ? t('list_title_edit') : t('new_list'), body: form, foot: btn, focus: 'first' });
}
