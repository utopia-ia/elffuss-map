// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// US-8: bring places from another map (GeoJSON / Takeout, KML, KMZ, GPX) with a summary sheet first,
// and export one list or all as GeoJSON or GPX. In step 0 this is also how places move to another
// device.

import { h } from '../dom.js';
import { icon } from '../icons.js';
import { t } from '../i18n.js';
import { importBytes, ImportError } from '../io/import.js';
import { exportFileName, toGeoJSON, toGPX } from '../io/export.js';
import { LIST_MAX, Model } from '../model.js';
import { closeSheet, openSheet, toast } from './sheet.js';

const ACCEPT = '.json,.geojson,.kml,.kmz,.gpx,application/json,application/geo+json,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz,application/gpx+xml';

export function importFlow(ctx) {
  const input = h('input', { type: 'file', accept: ACCEPT, class: 'sr', tabindex: '-1', 'aria-hidden': 'true', onchange: () => {
    const f = input.files && input.files[0];
    if (f) readFile(ctx, f);
  } });
  openSheet({
    title: t('imp_title'),
    body: [h('p', { class: 'lead' }, t('imp_help')), input],
    foot: h('button', { class: 'btn wide', type: 'button', onclick: () => input.click() }, icon('import', 's'), t('imp_choose')),
  });
}

async function readFile(ctx, file) {
  openSheet({ title: t('imp_title'), body: h('p', { class: 'note', role: 'status' }, t('imp_reading', { file: file.name })) });
  let res;
  try {
    res = await importBytes(new Uint8Array(await file.arrayBuffer()), file.name);
  } catch (e) {
    const reason = e instanceof ImportError ? e.reason : 'broken';
    const key = { 'too-big': 'imp_err_big', unknown: 'imp_err_unknown', empty: 'imp_err_empty' }[reason] || 'imp_err_broken';
    openSheet({ title: t('imp_title'), body: h('p', { class: 'lead', role: 'alert' }, t(key)),
      foot: h('button', { class: 'btn wide ghost', type: 'button', onclick: () => importFlow(ctx) }, t('imp_choose')) });
    return;
  }
  summary(ctx, res, file.name);
}

function summary(ctx, res, fileName) {
  const n = res.points.length;
  const lists = ctx.model.listArray();
  const title = Model.importName(res.title, t('imported_list'));
  const body = [h('div', { class: 'sum' }, h('b', {}, t('imp_found', { n })), h('small', {}, t('imp_from', { file: fileName })))];
  if (!n) {
    body.push(h('p', { class: 'lead' }, t('imp_none')));
  }
  // Where they go.
  const choices = [];
  const ownLists = res.format === 'elffuss' && res.lists && res.lists.length ? res.lists : null;
  if (ownLists) choices.push(['own', t('imp_own_lists', { n: ownLists.length })]);
  if (res.groups && res.groups.length > 1) choices.push(['folders', t('imp_by_folder', { n: res.groups.length })]);
  choices.push(['new', t('imp_new_list', { name: title })]);
  if (lists.length) choices.push(['existing', t('imp_existing')]);
  let dest = choices[0][0];
  const select = h('select', { class: 'input', 'aria-label': t('imp_existing') },
    lists.map((l) => h('option', { value: l.id }, l.name)));
  select.hidden = true;
  if (n) {
    const radios = choices.map(([k, label]) => {
      const r = h('input', { type: 'radio', name: 'dest', class: 'cb', value: k, checked: k === dest, onchange: () => { dest = k; select.hidden = k !== 'existing'; } });
      return h('label', { class: 'row' }, r, h('span', { class: 'chk', 'aria-hidden': 'true' }, icon('check', 'xs')), h('span', { class: 't' }, h('b', {}, label)));
    });
    body.push(h('p', { class: 'sec', id: 'dest-l' }, t('imp_dest')), h('div', { class: 'group', role: 'radiogroup', 'aria-labelledby': 'dest-l' }, radios));
    if (lists.length) body.push(select);
  }
  // What is left out.
  const d = res.dropped;
  const items = [['lines', 'imp_lines'], ['shapes', 'imp_shapes'], ['images', 'imp_images'], ['noCoords', 'imp_nocoords'], ['outOfRange', 'imp_range'], ['other', 'imp_other']]
    .filter(([k]) => d[k] > 0).map(([k, key]) => h('li', {}, t(key, { n: d[k] })));
  body.push(h('p', { class: 'sec' }, t('imp_left_out')));
  body.push(items.length ? h('ul', { class: 'drops' }, items) : h('p', { class: 'note' }, t('imp_nothing_out')));
  if (res.keptProps) body.push(h('p', { class: 'note' }, t('imp_props')));
  if (n > LIST_MAX) body.push(h('p', { class: 'note', role: 'alert' }, t('imp_too_many', { n, max: LIST_MAX })));

  const go = h('button', { class: 'btn wide', type: 'button', disabled: !n, onclick: async () => {
    go.disabled = true;
    const plan = {};
    let focusList = null;
    if (dest === 'own') {
      plan.own = {};
      for (const l of ownLists) {
        const match = lists.find((x) => (l.kind !== 'normal' && x.kind === l.kind) || (l.kind === 'normal' && x.kind === 'normal' && x.name === l.name));
        plan.own[l.key] = match ? match.id : await ctx.model.createList({ name: Model.importName(l.name, t('imported_list')), icon: l.icon || 'pin' });
      }
      focusList = plan.own[ownLists[0].key];
      plan.fallback = focusList;
    } else if (dest === 'folders') {
      plan.groupLists = {};
      for (const g of res.groups) plan.groupLists[g] = await ctx.model.createList({ name: Model.importName(g, t('imported_list')), icon: 'pin' });
      plan.fallback = plan.groupLists[res.groups[0]];
      focusList = plan.fallback;
    } else if (dest === 'existing') {
      plan.target = select.value;
      focusList = plan.target;
    } else {
      plan.target = await ctx.model.createList({ name: title, icon: 'pin' });
      focusList = plan.target;
    }
    const added = await ctx.model.importPoints(res.points.slice(0, LIST_MAX), plan);
    closeSheet({ silent: true });
    toast(t('imp_done', { n: added }));
    ctx.afterFirstSave();
    ctx.showList(focusList);
  } }, t('imp_go', { n: Math.min(n, LIST_MAX) }));
  openSheet({ title: t('imp_title'), body, foot: n ? [go, h('button', { class: 'btn text wide', type: 'button', onclick: () => closeSheet() }, t('cancel'))]
    : h('button', { class: 'btn wide ghost', type: 'button', onclick: () => importFlow(ctx) }, t('imp_choose')) });
}

// ---------------------------------------------------------------- export

export function exportFlow(ctx, listId = null) {
  const list = listId ? ctx.model.lists.get(listId) : null;
  const run = (kind) => {
    const lists = list ? [list] : ctx.model.listArray();
    const places = ctx.model.placeArray(listId).map((p) => ({ ...p, lists: p.lists.filter((id) => lists.some((l) => l.id === id)) }));
    const label = list ? list.name : t('exp_all');
    const text = kind === 'gpx' ? toGPX({ lists, places, title: label }) : toGeoJSON({ lists, places, title: label });
    const file = exportFileName(list ? list.name : 'todo', kind === 'gpx' ? 'gpx' : 'geojson');
    const blob = new Blob([text], { type: kind === 'gpx' ? 'application/gpx+xml' : 'application/geo+json' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: file, class: 'sr' });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
    ctx.markExported();
    closeSheet({ silent: true });
    toast(t('exp_done', { file }));
  };
  const row = (kind, title, sub) => h('button', { class: 'row tall', type: 'button', onclick: () => run(kind) },
    h('span', { class: 'ic' }, icon('export', 's')), h('span', { class: 't' }, h('b', {}, title), h('small', { class: 'wrap' }, sub)));
  openSheet({
    title: list ? t('exp_title_list', { name: list.name }) : t('exp_title'),
    body: [h('p', { class: 'note' }, t('exp_text')), h('div', { class: 'group' }, row('geojson', t('exp_geojson'), t('exp_geojson_sub')), row('gpx', t('exp_gpx'), t('exp_gpx_sub')))],
  });
}
