#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Builds map/style.json: the Protomaps basemap layers (@protomaps/basemaps 5.7.2, BSD-3,
// vendored in tools/vendor/) in its dark flavour, recoloured to the slate palette of the app.
// Fails if any label colour has a contrast under 4.5:1 against what it is drawn on.
//
// Usage: node tools/build-style.mjs [out=map/style.json]

import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { layers, namedFlavor } from './vendor/protomaps-basemaps-5.7.2/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '..', process.argv[2] || 'map/style.json');

// Slate tokens of the app (app.css): wall #303752, surface #272c44, ink #f1eff7, graphite #b9bed6.
const LAND = '#303752';
const WATER = '#232842';
const PARK = '#34483f';

const slate = {
  ...namedFlavor('dark'),
  background: '#2a2f49', // where no tile is drawn (offline, not yet seen): plain, a shade under land
  earth: LAND,
  park_a: PARK, park_b: PARK, zoo: PARK,
  wood_a: '#334540', wood_b: '#334540',
  scrub_a: '#343f47', scrub_b: '#343f47',
  hospital: '#343a59', school: '#343a59', military: '#343a59', aerodrome: '#343a59',
  industrial: '#2e3450',
  glacier: '#3a4263',
  sand: '#3a3d55', beach: '#3a3d55',
  pedestrian: '#373e5e',
  runway: '#4a5378', pier: '#3d4566',
  water: WATER,
  buildings: '#3d4566',

  tunnel_other_casing: '#2a3049', tunnel_minor_casing: '#2a3049', tunnel_link_casing: '#2a3049',
  tunnel_major_casing: '#2a3049', tunnel_highway_casing: '#2a3049',
  tunnel_other: '#4a5378', tunnel_minor: '#4a5378', tunnel_link: '#4a5378', tunnel_major: '#56608a',
  tunnel_highway: '#5d6791',

  minor_service_casing: '#2a3049', minor_casing: '#2a3049', link_casing: '#2a3049',
  major_casing_late: '#2a3049', highway_casing_late: '#2a3049',
  major_casing_early: '#2a3049', highway_casing_early: '#2a3049',
  other: '#58618a', minor_service: '#58618a', minor_a: '#5d6791', minor_b: '#5d6791',
  link: '#7d86a8', major: '#8790b2', highway: '#a3aac8',

  railway: '#646c94',
  boundaries: '#7d86a8',

  bridges_other_casing: '#2a3049', bridges_minor_casing: '#2a3049', bridges_link_casing: '#2a3049',
  bridges_major_casing: '#2a3049', bridges_highway_casing: '#2a3049',
  bridges_other: '#58618a', bridges_minor: '#5d6791', bridges_link: '#7d86a8', bridges_major: '#8790b2',
  bridges_highway: '#a3aac8',

  roads_label_minor: '#c3c8de', roads_label_minor_halo: LAND,
  roads_label_major: '#dfe2ee', roads_label_major_halo: LAND,
  ocean_label: '#9aa6d0',
  subplace_label: '#b9bed6', subplace_label_halo: LAND,
  city_label: '#f1eff7', city_label_halo: LAND,
  state_label: '#a9afcb', state_label_halo: LAND,
  country_label: '#d4d7e6',
  address_label: '#b9bed6', address_label_halo: LAND,

  // Muted toward graphite, so the person's brass pins come first.
  pois: {
    blue: '#b3c7de', green: '#a9cdb7', lapis: '#b8c2ee', pink: '#d9b8cd',
    red: '#e3b6c1', slategray: '#bfc4d9', tangerine: '#e2c4a8', turquoise: '#a9d0d6',
  },
  landcover: {
    // Kept close to the land so the slate reads first; forests and grass lean a little to the park green.
    grassland: 'rgba(49, 61, 76, 1)', barren: 'rgba(54, 59, 86, 1)', urban_area: 'rgba(45, 51, 77, 1)',
    farmland: 'rgba(48, 57, 80, 1)', glacier: 'rgba(58, 66, 99, 1)', scrub: 'rgba(50, 59, 78, 1)',
    forest: 'rgba(48, 63, 72, 1)',
  },

};

const style = {
  version: 8,
  name: 'Elffuss Map slate',
  metadata: { 'elffuss:generator': 'tools/build-style.mjs', 'elffuss:basemaps': '@protomaps/basemaps 5.7.2 (dark, recoloured)' },
  // Absolute URLs are filled in at run time (src/map/style.js): tiles from the configured tile base,
  // glyphs and sprite from the app's own origin.
  glyphs: '/fonts/{fontstack}/{range}.pbf',
  sprite: '/sprite/dark',
  sources: {
    protomaps: {
      type: 'vector',
      tiles: ['https://map.elffuss.com/t/{z}/{x}/{y}.mvt'],
      minzoom: 0,
      maxzoom: 14,
      attribution: '© OpenStreetMap',
    },
  },
  layers: layers('protomaps', slate, { lang: 'es' }),
};

// POI icons from the sprite are drawn softer than the labels.
for (const l of style.layers) if (l.id === 'pois') l.paint = { ...l.paint, 'icon-opacity': 0.62 };

// The Devanagari stack is not served here (glyphs are Latin, Greek and Cyrillic): those labels use
// Noto Sans Regular, whose missing ranges come back empty, so the map never asks for a font it lacks.
function swapFont(v) {
  if (v === 'Noto Sans Devanagari Regular v1') return 'Noto Sans Regular';
  if (Array.isArray(v)) return v.map(swapFont);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swapFont(x)]));
  return v;
}
for (const l of style.layers) if (l.layout) l.layout = swapFont(l.layout);

// ---- contrast check (WCAG 2): every text colour against the colour it sits on ----
function lum(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) {
  const la = lum(a), lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function hexes(v, acc = []) {
  if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) acc.push(v);
  else if (Array.isArray(v)) v.forEach((x) => hexes(x, acc));
  return acc;
}
const problems = [];
const report = [];
for (const layer of style.layers) {
  if (layer.type !== 'symbol' || !layer.paint || !layer.paint['text-color']) continue;
  const onWater = /^water/.test(layer.id);
  const ground = onWater ? WATER : LAND;
  for (const c of new Set(hexes(layer.paint['text-color']))) {
    // Protomaps hides the labels of POI kinds it does not style by painting them in the land colour;
    // they still count for collisions and for the name suggested under a point. Kept as it is.
    if (c.toLowerCase() === ground.toLowerCase()) continue;
    const r = ratio(c, ground);
    report.push(`${layer.id.padEnd(22)} ${c} on ${ground}  ${r.toFixed(2)}:1`);
    if (r < 4.5) problems.push(`${layer.id}: ${c} on ${ground} is ${r.toFixed(2)}:1`);
  }
}
if (problems.length) {
  console.error('Label contrast under 4.5:1:\n  ' + problems.join('\n  '));
  process.exit(1);
}

// One layer per line: small, and a colour change is a one-line diff.
const { layers: ls, ...head } = style;
const text = JSON.stringify(head).replace(/}$/, ',"layers":[\n') + ls.map((l) => JSON.stringify(l)).join(',\n') + '\n]}\n';
JSON.parse(text);
writeFileSync(out, text);
console.log(report.join('\n'));
console.log(`wrote ${out}: ${style.layers.length} layers`);
