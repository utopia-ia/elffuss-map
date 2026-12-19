// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Icons drawn for Elffuss Map: 24×24, strokes of 1.8 with round caps and joins, as path data only
// (so the same drawing serves inline SVG and the canvas pins on the map). The 32 place icons are a
// closed set (data-model.md); a list or a place stores the id.

import { svg } from './dom.js';

const circle = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const rect = (x, y, w, hgt, r) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${hgt - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(hgt - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;

/** The 32 place icons, in the order the picker shows them. */
export const PLACE_ICONS = {
  star: ['M12 4l2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z'],
  heart: ['M12 19.5s-7.5-4.4-7.5-10A4.1 4.1 0 0 1 12 7.2a4.1 4.1 0 0 1 7.5 2.3c0 5.6-7.5 10-7.5 10z'],
  flag: ['M6.5 21V4M6.5 4.5h11l-2.2 4 2.2 4h-11'],
  home: ['M4 11.5l8-6.8 8 6.8M6.3 9.8V20h11.4V9.8M10 20v-5h4v5'],
  work: [rect(3.5, 7.5, 17, 12, 2), 'M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5M3.5 12.5h17'],
  food: ['M7.5 3.5v7.5M5 3.5v5a2.5 2.5 0 0 0 5 0v-5M7.5 11v9.5M17 20.5v-17c-2.2 1.4-3.3 4-3.3 7.3v3.2H17'],
  coffee: ['M5 9.5h11v4.5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z', 'M16 10.5h1.3a2.4 2.4 0 0 1 0 4.8H16M8.5 3.5c-.6.8-.6 1.7 0 2.5M12 3.5c-.6.8-.6 1.7 0 2.5'],
  drink: ['M8 3.5h8c0 4.6-1.6 7.5-4 7.5S8 8.1 8 3.5zM12 11v9.5M8.5 20.5h7M8.4 6.5h7.2'],
  shop: ['M5 8.5h14l-1.1 11.5H6.1z', 'M9 8.5V7a3 3 0 0 1 6 0v1.5'],
  health: ['M9.5 4.5h5v5h5v5h-5v5h-5v-5h-5v-5h5z'],
  school: ['M2.5 9.5L12 5l9.5 4.5L12 14z', 'M6.5 11.6v4.1c1.5 1.5 3.4 2.3 5.5 2.3s4-.8 5.5-2.3v-4.1M21.5 9.5v5'],
  book: ['M12 6.5c-1.8-1.3-4.3-2-7.5-2v13c3.2 0 5.7.7 7.5 2 1.8-1.3 4.3-2 7.5-2v-13c-3.2 0-5.7.7-7.5 2zM12 6.5v13'],
  park: ['M12 21v-5M12 16c-3.6 0-6-2.2-6-5.2 0-2 1.2-3.5 2.8-4.2C9.4 4.6 10.6 3.5 12 3.5s2.6 1.1 3.2 3.1c1.6.7 2.8 2.2 2.8 4.2 0 3-2.4 5.2-6 5.2z'],
  beach: ['M3.5 11.5a8.5 8.5 0 0 1 17 0z', 'M12 11.5V19a1.8 1.8 0 0 1-3.6 0M12 3v.5'],
  mountain: ['M2.5 19.5L9 8.5l4 6.5 2.5-3.5 6 8z', 'M7.2 11.6l1.8 1.4 1.6-1.2'],
  museum: ['M3.5 9.5L12 4.5l8.5 5z', 'M5.5 9.5v8M9.8 9.5v8M14.2 9.5v8M18.5 9.5v8M3.5 20h17'],
  church: ['M12 3v4M10 5h4M6 21v-8l6-5 6 5v8zM10 21v-4a2 2 0 0 1 4 0v4'],
  eye: ['M2.8 12S6.3 5.8 12 5.8 21.2 12 21.2 12 17.7 18.2 12 18.2 2.8 12 2.8 12z', circle(12, 12, 2.8)],
  camera: ['M4 8.5A1.5 1.5 0 0 1 5.5 7h2.3l1.4-2h5.6l1.4 2h2.3A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z', circle(12, 12.8, 3.2)],
  music: ['M9 18V5.5l10-2V16', circle(6.7, 18, 2.3), circle(16.7, 16, 2.3)],
  sport: [circle(12, 12, 8.5), 'M12 7.6l4.2 3-1.6 4.9H9.4l-1.6-4.9zM12 3.5v4.1M16.2 10.6l3.9-1.2M14.6 15.5l2.4 3.3M9.4 15.5L7 18.8M7.8 10.6L3.9 9.4'],
  bike: [circle(6, 16, 3.5), circle(18, 16, 3.5), 'M6 16l3.4-7h5.2L18 16M9.4 9L12 16H6M12 16l2.6-7M13.6 6h1.8'],
  hotel: ['M3.5 6v14M3.5 16.5h17V20M20.5 16.5v-3a3 3 0 0 0-3-3h-7v6', circle(7, 12.3, 1.8)],
  train: [rect(6, 3.5, 12, 13.5, 3), 'M6 11h12M9 20.5l1.4-3.5M15 20.5L13.6 17M9.3 14h.01M14.7 14h.01'],
  plane: ['M10.5 13.5L4 11l1.2-1.6 7 .7 4.1-4.6a1.8 1.8 0 0 1 2.6 2.5l-4.4 4.2.9 6.9-1.6 1.2-2.6-6.4-3 2.9.2 2.3-1.1 1-1.4-3.1-3.1-1.4 1-1.1 2.3.2z'],
  car: ['M3.5 16.5v-4l2-5A1.5 1.5 0 0 1 6.9 6.5h10.2a1.5 1.5 0 0 1 1.4 1l2 5v4zM5.5 16.5V19M18.5 16.5V19M3.5 12.5h17M7 14.5h.01M17 14.5h.01'],
  fuel: ['M5 20.5v-15A1.5 1.5 0 0 1 6.5 4h6A1.5 1.5 0 0 1 14 5.5v15M3.5 20.5h12M5 10.5h9M14 9h2a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 0 3 0V8L18 5.5'],
  parking: [rect(4, 4, 16, 16, 3), 'M10 16.5v-9h2.8a2.7 2.7 0 0 1 0 5.4H10'],
  pet: ['M8.5 17.5c0-2.2 1.6-4.5 3.5-4.5s3.5 2.3 3.5 4.5c0 1.6-1.2 2.5-3.5 2.5s-3.5-.9-3.5-2.5z', circle(6.2, 11.6, 1.6), circle(9.3, 7.6, 1.7), circle(14.7, 7.6, 1.7), circle(17.8, 11.6, 1.6)],
  gift: [rect(4.5, 10.5, 15, 9.5, 1.5), rect(3.5, 7.5, 17, 3, 1), 'M12 7.5V20M12 7.5C10.6 4.6 7.3 4.2 7.3 6.1S10 7.5 12 7.5zM12 7.5c1.4-2.9 4.7-3.3 4.7-1.4S14 7.5 12 7.5z'],
  people: [circle(9, 8.5, 3.2), 'M3.2 19.5c0-3.2 2.6-5.4 5.8-5.4s5.8 2.2 5.8 5.4M15.5 5.4a3.2 3.2 0 0 1 0 6.2M17.6 14.6c1.9.7 3.2 2.5 3.2 4.9'],
  pin: ['M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z', circle(12, 10, 2.3)],
};

export const ICON_IDS = Object.keys(PLACE_ICONS);
export const isPlaceIcon = (id) => Object.prototype.hasOwnProperty.call(PLACE_ICONS, id);

/** Interface icons (same style). */
export const UI_ICONS = {
  back: ['M15 5l-7 7 7 7'],
  'chev-r': ['M9 5l7 7-7 7'],
  plus: ['M12 5v14M5 12h14'],
  minus: ['M5 12h14'],
  more: [circle(5, 12, 1.2), circle(12, 12, 1.2), circle(19, 12, 1.2)],
  lock: [rect(5, 11, 14, 9, 2), 'M8 11V8a4 4 0 0 1 8 0v3'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  x: ['M6 6l12 12M18 6L6 18'],
  search: [circle(11, 11, 6.5), 'M16 16l4.5 4.5'],
  share: ['M12 15V4M8 8l4-4 4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7'],
  gear: ['M18.79 10.31 L21.10 10.63 L21.10 13.37 L18.79 13.69 L18.00 15.61 L19.40 17.47 L17.47 19.40 L15.61 18.00 L13.69 18.79 L13.37 21.10 L10.63 21.10 L10.31 18.79 L8.39 18.00 L6.53 19.40 L4.60 17.47 L6.00 15.61 L5.21 13.69 L2.90 13.37 L2.90 10.63 L5.21 10.31 L6.00 8.39 L4.60 6.53 L6.53 4.60 L8.39 6.00 L10.31 5.21 L10.63 2.90 L13.37 2.90 L13.69 5.21 L15.61 6.00 L17.47 4.60 L19.40 6.53 L18.00 8.39 Z', circle(12, 12, 3.2)],
  map: ['M9 4.5L3.5 6.5v13L9 17.5l6 2 5.5-2v-13L15 6.5z', 'M9 4.5v13M15 6.5v13'],
  list: ['M9.5 6.5h10M9.5 12h10M9.5 17.5h10M4.8 6.5h.4M4.8 12h.4M4.8 17.5h.4'],
  locate: ['M19.5 4.5L4.5 11l6.6 1.9L13 19.5z'],
  target: [circle(12, 12, 6.5), circle(12, 12, 1.8), 'M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3'],
  route: ['M5.5 20v-5.5a4 4 0 0 1 4-4h10M15.5 6.5l4 4-4 4'],
  pencil: ['M4.5 19.5l1-4.4L15.6 5a2.1 2.1 0 0 1 3 3L8.5 18.5z', 'M13.6 7l3 3'],
  trash: ['M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13'],
  import: ['M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14'],
  export: ['M12 15V4M7.5 8.5L12 4l4.5 4.5M5 19.5h14'],
  link: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1', 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'],
  move: ['M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5'],
  info: [circle(12, 12, 8.5), 'M12 11v5.5M12 7.8h.01'],
  globe: [circle(12, 12, 8.5), 'M3.5 12h17M12 3.5c2.3 2.4 3.4 5.2 3.4 8.5s-1.1 6.1-3.4 8.5c-2.3-2.4-3.4-5.2-3.4-8.5S9.7 5.9 12 3.5z'],
  phone: [rect(7, 3, 10, 18, 2.5), 'M11 17.5h2'],
  offline: ['M3.5 9.2a12.5 12.5 0 0 1 17 0M6.6 12.6a8 8 0 0 1 10.8 0M9.7 16a3.5 3.5 0 0 1 4.6 0M12 19.5h.01M4 4l16 16'],
  pinplus: ['M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z', 'M12 7.2v5.6M9.2 10h5.6'],
  copy: [rect(8.5, 8.5, 11, 11, 2), 'M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5'],
};

/** An inline SVG icon element. size: 's' (18), 'xs' (15) or default (22). */
export function icon(id, size = '') {
  const paths = PLACE_ICONS[id] || UI_ICONS[id] || PLACE_ICONS.pin;
  return svg('svg', { class: `i ${size}`.trim(), viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' },
    ...paths.map((d) => svg('path', { d })));
}

/** The brand leaf of Elffuss (filled, brass). */
export function leaf(cls = 'leaf') {
  return svg('svg', { class: cls, viewBox: '0 0 40 40', 'aria-hidden': 'true', focusable: 'false' },
    svg('path', { fill: '#d9b27a', d: 'M13.5 35C6.5 31.5 3.5 23 6.8 14.6 10 6.6 18.2 3.4 24.2 6.6c5.2 2.7 5 8.4.8 11.4-3.1 2.2-7 2-9 5-1.9 3-.6 7.6 1 12z' }),
    svg('circle', { cx: '19.6', cy: '12.2', r: '2.3', fill: '#1f2438' }));
}

export const PIN_PATH = 'M15 38.5C13 32.5 3 27 3 15a12 12 0 0 1 24 0c0 12-10 17.5-12 23.5z';
export const BRASS = '#d9b27a';
export const PIN_INK = '#1b1408';

/** An inline SVG pin (for DOM markers): brass drop with the icon. */
export function pinSvg(iconId, cls = 'pin') {
  const paths = PLACE_ICONS[iconId] || PLACE_ICONS.pin;
  return svg('svg', { class: cls, viewBox: '0 0 30 40', 'aria-hidden': 'true', focusable: 'false' },
    svg('path', { d: PIN_PATH, fill: BRASS, stroke: PIN_INK, 'stroke-width': '1.4' }),
    svg('g', { transform: 'translate(7 7) scale(0.6667)', fill: 'none', stroke: PIN_INK, 'stroke-width': '2.4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
      ...paths.map((d) => svg('path', { d }))));
}

/**
 * Draws a map pin into pixels for map.addImage: the brass drop with the icon in dark ink.
 * Returns { width, height, data } at `ratio` device pixels per CSS pixel.
 */
export function drawPin(iconId, { scale = 1, ratio = 2 } = {}) {
  const w = 26 * scale, hh = 35 * scale;
  const pad = 2 * scale;
  // The tip of the drop is the bottom edge of the image (icon-anchor: bottom).
  const W = Math.ceil((w + 2 * pad) * ratio), H = Math.ceil((hh + pad + 0.7) * ratio);
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.translate(pad, pad);
  ctx.save();
  ctx.scale(w / 30, hh / 40);
  const drop = new Path2D(PIN_PATH);
  ctx.fillStyle = BRASS;
  ctx.fill(drop);
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = PIN_INK;
  ctx.stroke(drop);
  ctx.restore();
  // The icon: 14×14 (at scale 1) centred on the round part of the drop.
  const s = (14 * scale) / 24;
  ctx.save();
  ctx.translate(w / 2 - 7 * scale, 6 * scale);
  ctx.scale(s, s);
  ctx.lineWidth = 2.3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = PIN_INK;
  for (const d of PLACE_ICONS[iconId] || PLACE_ICONS.pin) ctx.stroke(new Path2D(d));
  ctx.restore();
  const img = ctx.getImageData(0, 0, W, H);
  return { width: W, height: H, data: new Uint8Array(img.data.buffer) };
}
