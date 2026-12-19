// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// The search box (US-4): the person's saved places as they type (on the device), then towns and
// cities of the world from our own index, searched in a same-origin worker that fetches the index on
// the first search. Nothing typed leaves the device. A combobox with a listbox of results.

import { h } from '../dom.js';
import { icon } from '../icons.js';
import { countryName, getLang, t } from '../i18n.js';
import { searchPlaces } from '../search/local.js';
import { trustedScriptUrl } from '../trusted.js';
import { TOWNS_URL } from '../config.js';

let worker = null;
let reqId = 0;
const pending = new Map();
let onLoading = null;

function townsWorker() {
  if (worker) return worker;
  worker = new Worker(trustedScriptUrl('src/search/towns-worker.js'), { type: 'module', name: 'towns' });
  worker.addEventListener('message', (e) => {
    const d = e.data || {};
    if (d.loading) { onLoading && onLoading(); return; }
    const p = pending.get(d.id);
    if (!p) return;
    pending.delete(d.id);
    if (d.error) p.reject(new Error(d.error)); else p.resolve(d.results);
  });
  return worker;
}

function searchTowns(q, near) {
  const id = ++reqId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    townsWorker().postMessage({ id, q, lang: getLang(), url: TOWNS_URL, near });
  });
}

export class Search {
  constructor(ctx, { settingsButton = false } = {}) {
    this.ctx = ctx;
    this.active = -1;
    this.options = [];
    this.seq = 0;
    this.input = h('input', {
      type: 'search', id: 'q', enterkeyhint: 'search', autocomplete: 'off', spellcheck: 'false',
      role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': 'q-results',
      'aria-label': t('search_label'), placeholder: t('search_ph'),
      oninput: () => this.run(), onkeydown: (e) => this.key(e), onfocus: () => { if (this.input.value) this.run(); },
    });
    this.clearBtn = h('button', { class: 'ib', type: 'button', 'aria-label': t('search_clear'), onclick: () => { this.clear(); this.input.focus(); } }, icon('x', 's'));
    this.clearBtn.hidden = true;
    this.results = h('div', { class: 'results', id: 'q-results', role: 'listbox', 'aria-label': t('search_label') });
    this.results.hidden = true;
    this.el = h('div', { class: 'msearch', role: 'search' }, icon('search', 's'), this.input, this.clearBtn,
      settingsButton ? h('button', { class: 'ib search-gear', type: 'button', 'aria-label': t('settings'), onclick: () => ctx.openSettings() }, icon('gear')) : null,
      this.results);
    document.addEventListener('pointerdown', (e) => { if (!this.el.contains(e.target)) this.close(); });
  }

  clear() {
    this.input.value = '';
    this.clearBtn.hidden = true;
    this.close();
  }

  close() {
    this.results.hidden = true;
    this.input.setAttribute('aria-expanded', 'false');
    this.input.removeAttribute('aria-activedescendant');
    this.active = -1;
  }

  async run() {
    const q = this.input.value.trim();
    this.clearBtn.hidden = !this.input.value;
    const seq = ++this.seq;
    if (!q) return this.close();
    const mine = searchPlaces(this.ctx.model.placeArray(), q, { limit: 6 });
    this.render(q, mine, q.length >= 2 ? 'loading' : null);
    if (q.length < 2) return;
    await new Promise((r) => setTimeout(r, 120));
    if (seq !== this.seq) return;
    let towns;
    onLoading = () => { if (seq === this.seq) this.render(q, mine, 'loading-index'); };
    try {
      // The map's centre, rounded to 0.1°, makes nearby towns come first. It stays in this page.
      const c = this.ctx.map ? this.ctx.map.center() : null;
      const near = c ? { lat_e7: Math.round(c.lat_e7 / 1e6) * 1e6, lon_e7: Math.round(c.lon_e7 / 1e6) * 1e6 } : null;
      towns = await searchTowns(q, near);
    } catch {
      towns = 'failed';
    }
    if (seq !== this.seq) return;
    this.render(q, mine, towns);
  }

  render(q, mine, towns) {
    const ctx = this.ctx;
    this.options = [];
    const kids = [];
    let n = 0;
    const opt = (main, sub, ic, action) => {
      const id = `q-opt-${n++}`;
      const el = h('div', { class: 'opt', role: 'option', id, 'aria-selected': 'false', onclick: () => { this.close(); action(); } },
        h('span', { class: 'ic' }, icon(ic, 'xs')), h('span', { class: 't' }, h('b', {}, main), sub ? h('small', {}, sub) : null));
      this.options.push({ el, action });
      return el;
    };
    if (mine.length) {
      kids.push(h('h3', { 'aria-hidden': 'true' }, t('res_mine')));
      for (const p of mine) kids.push(opt(p.name || t('untitled'), p.note ? p.note.split('\n')[0] : '', ctx.model.placeIcon(p), () => ctx.openPlace(p.pid)));
    }
    if (Array.isArray(towns) && towns.length) {
      kids.push(h('h3', { 'aria-hidden': 'true' }, t('res_towns')));
      for (const tw of towns) {
        const sub = [tw.region, countryName(tw.cc)].filter(Boolean).join(', ');
        kids.push(opt(tw.name, sub, 'pin', () => ctx.openTown({ ...tw, sub })));
      }
    } else if (towns === 'loading-index') {
      kids.push(h('p', { class: 'msg' }, t('res_loading')));
    } else if (towns === 'failed') {
      kids.push(h('p', { class: 'msg' }, t('res_failed')));
    } else if (towns === null && !mine.length) {
      kids.push(h('p', { class: 'msg' }, t('res_hint')));
    } else if (Array.isArray(towns) && !mine.length) {
      kids.push(h('p', { class: 'msg' }, t('res_none', { q })));
    }
    this.results.replaceChildren(...kids);
    const open = kids.length > 0;
    this.results.hidden = !open;
    this.input.setAttribute('aria-expanded', String(open && this.options.length > 0));
    this.active = -1;
    this.input.removeAttribute('aria-activedescendant');
  }

  key(e) {
    if (e.key === 'Escape') { if (!this.results.hidden) { e.stopPropagation(); this.close(); } else if (this.input.value) this.clear(); return; }
    if (!this.options.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (this.results.hidden) this.results.hidden = false;
      const d = e.key === 'ArrowDown' ? 1 : -1;
      this.active = (this.active + d + this.options.length) % this.options.length;
      this.options.forEach((o, i) => o.el.setAttribute('aria-selected', String(i === this.active)));
      const cur = this.options[this.active].el;
      this.input.setAttribute('aria-activedescendant', cur.id);
      cur.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const o = this.options[this.active >= 0 ? this.active : 0];
      this.close();
      o.action();
    }
  }
}
