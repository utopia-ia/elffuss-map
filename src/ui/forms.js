// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Form pieces shared by the sheets: the icon picker (a radio group of the 32 drawings) and the list
// checkboxes.

import { h } from '../dom.js';
import { icon, ICON_IDS } from '../icons.js';
import { t } from '../i18n.js';

const ICON_NAMES = {
  es: { star: 'estrella', heart: 'corazón', flag: 'bandera', home: 'casa', work: 'trabajo', food: 'comida', coffee: 'café', drink: 'copa', shop: 'tienda', health: 'salud', school: 'colegio', book: 'libro', park: 'parque', beach: 'playa', mountain: 'montaña', museum: 'museo', church: 'iglesia', eye: 'para ver', camera: 'foto', music: 'música', sport: 'deporte', bike: 'bici', hotel: 'hotel', train: 'tren', plane: 'avión', car: 'coche', fuel: 'gasolinera', parking: 'aparcamiento', pet: 'mascota', gift: 'regalo', people: 'gente', pin: 'marca' },
  en: { star: 'star', heart: 'heart', flag: 'flag', home: 'home', work: 'work', food: 'food', coffee: 'coffee', drink: 'drink', shop: 'shop', health: 'health', school: 'school', book: 'book', park: 'park', beach: 'beach', mountain: 'mountain', museum: 'museum', church: 'church', eye: 'sight', camera: 'photo', music: 'music', sport: 'sport', bike: 'bike', hotel: 'hotel', train: 'train', plane: 'plane', car: 'car', fuel: 'fuel', parking: 'parking', pet: 'pet', gift: 'gift', people: 'people', pin: 'pin' },
};

export function iconName(id, lang) {
  return (ICON_NAMES[lang] || ICON_NAMES.es)[id] || id;
}

/**
 * A radio group of icons. value: an icon id, or null for «the list's» when `auto` is true.
 * Arrow keys move between options (roving tabindex).
 */
export function iconPicker({ value, auto = false, lang, label, onChange }) {
  const opts = (auto ? [null] : []).concat(ICON_IDS);
  const group = h('div', { class: 'icons', role: 'radiogroup', 'aria-label': label });
  const buttons = opts.map((id) => {
    const b = h('button', {
      type: 'button', role: 'radio', class: id ? '' : 'auto',
      'aria-checked': String(id === value), tabindex: id === value ? '0' : '-1',
      'aria-label': id ? iconName(id, lang) : t('icon_auto'),
      onclick: () => select(id, true),
    }, id ? icon(id, 's') : t('icon_auto'));
    b.dataset.icon = id || '';
    return b;
  });
  if (!buttons.some((b) => b.tabIndex === 0)) buttons[0].tabIndex = 0;
  function select(id, focus) {
    value = id;
    for (const b of buttons) {
      const on = (b.dataset.icon || null) === id;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    }
    onChange && onChange(id);
  }
  group.addEventListener('keydown', (e) => {
    const i = buttons.indexOf(document.activeElement);
    if (i < 0) return;
    const cols = Math.max(1, Math.round(group.clientWidth / 48));
    const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols, Home: -i, End: buttons.length - 1 - i }[e.key];
    if (d == null) return;
    e.preventDefault();
    const j = Math.max(0, Math.min(buttons.length - 1, i + d));
    select(buttons[j].dataset.icon || null, true);
  });
  group.append(...buttons);
  return { el: group, get value() { return value; } };
}

/** Checkbox rows for lists. Returns { el, values() }. */
export function listChecks(lists, checked, onChange) {
  const sel = new Set(checked);
  const rows = lists.map((l) => {
    const cb = h('input', { type: 'checkbox', class: 'cb', checked: sel.has(l.id), onchange: () => {
      if (cb.checked) sel.add(l.id); else sel.delete(l.id);
      onChange && onChange([...sel]);
    } });
    cb.dataset.list = l.id;
    return h('label', { class: 'row' }, cb, h('span', { class: 'chk', 'aria-hidden': 'true' }, icon('check', 'xs')),
      h('span', { class: 'ic' }, icon(l.icon, 's')), h('span', { class: 't' }, h('b', {}, l.name)));
  });
  return { el: h('div', { class: 'group', role: 'group', 'aria-label': t('f_lists') }, rows), values: () => [...sel] };
}
