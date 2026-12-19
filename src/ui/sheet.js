// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Bottom sheets (one at a time) and toasts. A sheet is a dialog: it takes the focus, Escape closes
// it, and the focus goes back to what opened it. With `modal`, a scrim covers the map.

import { h } from '../dom.js';
import { icon } from '../icons.js';
import { t } from '../i18n.js';

let host = null;
let toastHost = null;
let current = null;
let seq = 0;

export function initSheets(root) {
  host = root;
  toastHost = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
  root.append(toastHost);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && current && current.dismissable) {
      e.preventDefault();
      closeSheet();
    }
  });
}

/**
 * openSheet({ title, head, body, foot, label, modal, dismissable, onClose, className, focus })
 * `head` replaces the default title row; `body` and `foot` are nodes or arrays of nodes.
 * Returns { el, close, update }.
 */
export function openSheet(opts) {
  closeSheet({ silent: true });
  const id = `sheet-${++seq}`;
  const opener = document.activeElement;
  const dismissable = opts.dismissable !== false;
  let titleEl = null;
  let head = opts.head;
  if (!head) {
    titleEl = h('h2', { id: `${id}-t`, tabindex: '-1' }, opts.title || '');
    head = h('div', { class: 'sheet-h' }, titleEl,
      dismissable ? h('button', { class: 'ib', type: 'button', 'aria-label': t('close'), onclick: () => closeSheet() }, icon('x')) : null);
  } else {
    titleEl = head.querySelector('h2');
    if (titleEl) { titleEl.id = `${id}-t`; titleEl.tabIndex = -1; }
  }
  const body = h('div', { class: 'sheet-body' }, opts.body || []);
  const foot = opts.foot ? h('div', { class: 'sheet-foot' }, opts.foot) : null;
  const el = h('section', {
    class: `sheet ${opts.className || ''}`.trim(), role: 'dialog', 'aria-modal': opts.modal ? 'true' : 'false',
    'aria-labelledby': titleEl ? `${id}-t` : null, 'aria-label': titleEl ? null : opts.label, tabindex: '-1',
  }, h('div', { class: 'handle', 'aria-hidden': 'true' }), head, body, foot);
  const scrim = opts.modal ? h('div', { class: 'scrim', onclick: () => dismissable && closeSheet() }) : null;
  if (scrim) host.append(scrim);
  host.append(el);
  current = { el, scrim, opener, onClose: opts.onClose, dismissable, body, foot };
  const target = opts.focus === 'first' ? el.querySelector('input, textarea, button:not(.ib)') : titleEl || el;
  requestAnimationFrame(() => (target || el).focus({ preventScroll: true }));
  if (opts.onOpen) opts.onOpen(el);
  // Toasts sit above an open sheet, never on its buttons.
  host.classList.add('has-sheet');
  requestAnimationFrame(() => { if (current && current.el === el) host.style.setProperty('--sheet-h', `${Math.round(el.getBoundingClientRect().height)}px`); });
  host.dispatchEvent(new CustomEvent('sheet', { detail: { open: true, el } }));
  const me = current;
  return { el, body, foot, close: () => { if (current === me) closeSheet(); } };
}

export function closeSheet({ silent = false } = {}) {
  if (!current) return;
  const { el, scrim, opener, onClose } = current;
  current = null;
  el.remove();
  if (scrim) scrim.remove();
  host.classList.remove('has-sheet');
  host.style.removeProperty('--sheet-h');
  if (onClose) onClose({ silent });
  if (!silent) {
    host.dispatchEvent(new CustomEvent('sheet', { detail: { open: false } }));
    if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
  }
}

export function sheetOpen() {
  return current ? current.el : null;
}

/** Height a sheet takes from the bottom of the map (for the map's padding). */
export function sheetHeight() {
  return current && !current.scrim ? current.el.getBoundingClientRect().height : 0;
}

/**
 * toast(text, { action, onAction, ms }) → { close }. With an action (e.g. «Deshacer»), it stays for `ms`.
 */
export function toast(text, { action, onAction, ms = 3200 } = {}) {
  const el = h('div', { class: 'toast' }, h('span', {}, text));
  let timer = null;
  const close = () => { clearTimeout(timer); el.remove(); };
  if (action) el.append(h('button', { type: 'button', onclick: () => { close(); onAction && onAction(); } }, action));
  toastHost.replaceChildren(el);
  timer = setTimeout(close, ms);
  return { close, el };
}
