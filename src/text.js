// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// «Shown name» and «shown text» (contracts/place.md, after the people message contract): written in
// NFC, trimmed (ECMAScript whitespace), with no control, bidi or invisible characters; shown text keeps
// line breaks. The invisible characters are a fixed list, the same as the chat's, with no engine tables.
// ZWNJ, ZWJ and U+FE00–U+FE0F stay allowed (emoji sequences), and so do the tag characters of a flag
// (U+1F3F4, one or more of U+E0020–U+E007E, then U+E007F). Lengths count code points.

export const NAME_MAX = 80;
export const NOTE_MAX = 1000;

const INVISIBLE = [
  [0x00ad, 0x00ad], [0x034f, 0x034f], [0x115f, 0x1160], [0x17b4, 0x17b5], [0x180b, 0x180f],
  [0x200b, 0x200b], [0x2060, 0x2064], [0x206a, 0x206f], [0x2800, 0x2800], [0x3164, 0x3164],
  [0xfeff, 0xfeff], [0xffa0, 0xffa0], [0xfff0, 0xfffb], [0x1bca0, 0x1bca3], [0x1d173, 0x1d17a],
  [0xe0000, 0xe0fff],
];
const BIDI = [[0x061c, 0x061c], [0x200e, 0x200f], [0x202a, 0x202e], [0x2066, 0x2069]];

const inRanges = (cp, ranges) => ranges.some(([a, b]) => cp >= a && cp <= b);
const isControl = (cp) => cp <= 0x1f || (cp >= 0x7f && cp <= 0x9f);
const BLACK_FLAG = 0x1f3f4;
const isTag = (cp) => cp >= 0xe0020 && cp <= 0xe007e;
const CANCEL_TAG = 0xe007f;

/** Length of a valid flag tag sequence starting at index i of `cps`, or 0. */
function flagAt(cps, i) {
  if (cps[i] !== BLACK_FLAG) return 0;
  let j = i + 1;
  while (j < cps.length && isTag(cps[j])) j++;
  if (j > i + 1 && cps[j] === CANCEL_TAG) return j - i + 1;
  return 0;
}

/** Removes invisible and bidi characters (and controls; line feeds too unless `lines`). */
function strip(s, lines) {
  const cps = Array.from(s, (c) => c.codePointAt(0));
  const out = [];
  for (let i = 0; i < cps.length; i++) {
    const f = flagAt(cps, i);
    if (f) { out.push(...cps.slice(i, i + f)); i += f - 1; continue; }
    const cp = cps[i];
    if (cp === 0x0a && lines) { out.push(cp); continue; }
    if (isControl(cp) || inRanges(cp, INVISIBLE) || inRanges(cp, BIDI)) continue;
    out.push(cp);
  }
  return String.fromCodePoint(...out);
}

function cut(s, max) {
  const cps = Array.from(s);
  return cps.length > max ? cps.slice(0, max).join('').trim() : s;
}

/** Cleans a name (sender side): one line, NFC, nothing invisible, trimmed, at most `max` code points. */
export function cleanName(input, max = NAME_MAX) {
  if (input == null) return '';
  let s = String(input).normalize('NFC').replace(/\r\n?|\n|\t/g, ' ');
  s = strip(s, false).replace(/ {2,}/g, ' ').trim();
  return cut(s, max);
}

/** Cleans a note (sender side): line breaks kept (CRLF → LF), NFC, nothing invisible, trimmed. */
export function cleanNote(input, max = NOTE_MAX) {
  if (input == null) return '';
  let s = String(input).normalize('NFC').replace(/\r\n?/g, '\n').replace(/\t/g, ' ');
  s = strip(s, true).replace(/\n{3,}/g, '\n\n').trim();
  return cut(s, max);
}

/** True when `s` already follows the rules (a receiver checks; it never rewrites). NFC is not tested on receive. */
export function isShownText(s, { max = NAME_MAX, lines = false } = {}) {
  if (typeof s !== 'string' || s.length === 0) return false;
  if (s !== s.trim()) return false;
  if (strip(s, lines) !== s) return false;
  return Array.from(s).length <= max;
}

/** True for a name that looks like an e-mail address (red team RT-17: such list names are replaced). */
export function looksLikeEmail(s) {
  return /[^\s@]+@[^\s@]+\.[^\s@]{2,}/.test(String(s || ''));
}
