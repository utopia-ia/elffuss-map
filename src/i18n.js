// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Strings in Spanish first and English second. The language is the person's choice in Ajustes
// (kept on this device), else the browser's first of es/en, else Spanish.

import es from './i18n/es.js';
import en from './i18n/en.js';

export const LANGS = { es, en };
let lang = 'es';

export function detectLang(saved, languages = globalThis.navigator ? navigator.languages || [navigator.language] : []) {
  if (saved === 'es' || saved === 'en') return saved;
  for (const l of languages || []) {
    const base = String(l || '').toLowerCase().split('-')[0];
    if (base === 'es') return 'es';
    if (base === 'en') return 'en';
  }
  return 'es';
}

export function setLang(l) {
  lang = l === 'en' ? 'en' : 'es';
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

export function getLang() {
  return lang;
}

/** t('key', { n, name, … }). Plural entries pick one/other by n. */
export function t(key, vars = {}) {
  let s = LANGS[lang][key] ?? LANGS.es[key];
  if (s == null) return key;
  if (typeof s === 'object') s = vars.n === 1 ? s.one : s.other;
  return s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? (typeof vars[k] === 'number' ? fmtInt(vars[k]) : String(vars[k])) : m));
}

export function fmtInt(n) {
  return new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'es-ES').format(n);
}

/** «40 m», «1,1 km» (es) / «1.1 km» (en). */
export function fmtDistance(m) {
  if (m < 1000) return t('m', { n: Math.max(1, Math.round(m / (m < 100 ? 1 : 10)) * (m < 100 ? 1 : 10)) });
  const km = m / 1000;
  const nf = new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'es-ES', { maximumFractionDigits: km < 10 ? 1 : 0 });
  return t('km', { n: nf.format(km) });
}

/** A list of names joined with commas and «y»/«and». */
export function joinNames(names) {
  if (names.length <= 1) return names.join('');
  return names.slice(0, -1).join(', ') + ' ' + t('and') + ' ' + names[names.length - 1];
}

/** Country name in the current language, from its ISO code. */
export function countryName(cc) {
  try {
    return new Intl.DisplayNames([lang], { type: 'region' }).of(cc) || cc;
  } catch {
    return cc;
  }
}

/** Degrees as «40,41650° N, 3,70256° O» (es) / «40.41650° N, 3.70256° W» (en). */
export function fmtCoords(lat_e7, lon_e7) {
  const nf = new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'es-ES', { minimumFractionDigits: 5, maximumFractionDigits: 5 });
  const ns = lat_e7 >= 0 ? 'N' : 'S';
  const ew = lon_e7 >= 0 ? 'E' : (lang === 'en' ? 'W' : 'O');
  return t('coords', { lat: `${nf.format(Math.abs(lat_e7) / 1e7)}° ${ns}`, lon: `${nf.format(Math.abs(lon_e7) / 1e7)}° ${ew}` });
}
