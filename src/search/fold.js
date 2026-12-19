// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Folding for search: lower case, no accents (ñ → n, ü → u), a few ligatures, punctuation as spaces.
// «Logroño» is found by «logrono», «Múnich» by «munich», «Saint-Étienne» by «saint etienne».

const LIG = { ß: 'ss', ø: 'o', æ: 'ae', œ: 'oe', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' };

export function fold(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ßøæœłđðþı]/g, (c) => LIG[c])
    .replace(/['`\u00b4\u2018\u2019]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
