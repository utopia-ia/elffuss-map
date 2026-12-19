// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Export of one list or all of them, as GeoJSON (with Elffuss Map's lists, icons and the other
// properties kept at import, so importing it on another device gives everything back) or GPX.
//
// Input: lists [{ id, name, icon, kind }] and places [{ pid, lat_e7, lon_e7, name, note, icon,
// accuracy_m, x, lists: [list ids] }].

import { esc } from './xml.js';

/** e7 integer → exact decimal text with up to 7 decimals ("40.4165", "-3.7025600" → "-3.70256"). */
export function e7ToDecimal(v) {
  const neg = v < 0;
  const a = String(Math.abs(v)).padStart(8, '0');
  const ip = a.slice(0, -7);
  const fp = a.slice(-7).replace(/0+$/, '');
  return (neg ? '-' : '') + ip + (fp ? '.' + fp : '');
}

export function toGeoJSON({ lists, places, title }) {
  const listKey = new Map(lists.map((l, i) => [l.id, `l${i + 1}`]));
  const features = places.map((p) => {
    const inLists = p.lists.filter((id) => listKey.has(id));
    const props = { ...(p.x || {}) };
    props.name = p.name || '';
    if (p.note) props.note = p.note;
    props.lists = inLists.map((id) => lists.find((l) => l.id === id).name);
    const own = { lists: inLists.map((id) => listKey.get(id)) };
    if (p.icon) own.icon = p.icon;
    if (Number.isSafeInteger(p.accuracy_m)) own.accuracy_m = p.accuracy_m;
    if (p.x) own.x = p.x;
    props.elffuss_map = own;
    return { type: 'Feature', geometry: { type: 'Point', coordinates: ['LON', 'LAT'] }, properties: props, _c: [p.lon_e7, p.lat_e7] };
  });
  const doc = {
    type: 'FeatureCollection',
    name: title || 'Elffuss Map',
    elffuss_map: {
      v: 1,
      title: title || '',
      lists: lists.map((l) => ({ key: listKey.get(l.id), name: l.name, icon: l.icon || null, kind: l.kind || 'normal' })),
    },
    features,
  };
  // Coordinates are written from the integers as exact decimals, never through floating point.
  let i = 0;
  const coords = features.map((f) => f._c);
  for (const f of features) delete f._c;
  return JSON.stringify(doc, null, 1).replace(/\[\s*"LON",\s*"LAT"\s*\]/g, () => {
    const [lon, lat] = coords[i++];
    return `[${e7ToDecimal(lon)}, ${e7ToDecimal(lat)}]`;
  }) + '\n';
}

export function toGPX({ lists, places, title }) {
  const name = (id) => (lists.find((l) => l.id === id) || {}).name || '';
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Elffuss Map" xmlns="http://www.topografix.com/GPX/1/1">',
    `  <metadata><name>${esc(title || 'Elffuss Map')}</name></metadata>`,
  ];
  for (const p of places) {
    out.push(`  <wpt lat="${e7ToDecimal(p.lat_e7)}" lon="${e7ToDecimal(p.lon_e7)}">`);
    if (p.name) out.push(`    <name>${esc(p.name)}</name>`);
    if (p.note) out.push(`    <desc>${esc(p.note)}</desc>`);
    const ls = p.lists.map(name).filter(Boolean);
    if (ls.length) out.push(`    <type>${esc(ls.join(', '))}</type>`);
    out.push('  </wpt>');
  }
  out.push('</gpx>', '');
  return out.join('\n');
}

/** A file name like «elffuss-map-viaje-a-roma-2026-12-19.geojson». */
export function exportFileName(label, ext, date = new Date()) {
  const slug = String(label || 'todo').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'lista';
  const d = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return `elffuss-map-${slug}-${d}.${ext}`;
}
