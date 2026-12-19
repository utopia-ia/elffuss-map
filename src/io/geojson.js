// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// GeoJSON import: any FeatureCollection (or Feature, or bare geometry) of points, including Google
// Takeout's «Saved Places.json» (old and new shapes) and «Labeled places.json», and Elffuss Map's own
// export (which also carries lists and icons). Lines and shapes are counted and left out.

import { addPoint, newResult, toE7Pair } from './common.js';

const NAME_KEYS = ['name', 'Name', 'NAME', 'title', 'Title', 'label', 'Label'];
const NOTE_KEYS = ['note', 'Note', 'comment', 'Comment', 'description', 'Description', 'desc'];

function pick(obj, keys) {
  if (!obj) return '';
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return '';
}

/** Coordinates from a Google Maps URL: ?q=lat,lon, ll=lat,lon, @lat,lon or /place/lat,lon. */
export function coordsFromGoogleUrl(url) {
  if (typeof url !== 'string') return null;
  const m = /[?&](?:q|ll|query|destination)=(-?\d{1,3}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)/.exec(url) ||
    /@(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/.exec(url) ||
    /\/place\/(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/.exec(url);
  return m ? { lat: m[1], lon: m[2] } : null;
}

function isZeroPoint(c) {
  return Array.isArray(c) && Number(c[0]) === 0 && Number(c[1]) === 0;
}

function describe(props) {
  // Name and note across the shapes Google has used, then generic keys.
  const loc = props.location || props.Location || null;
  const name = pick(props, NAME_KEYS) || pick(loc, ['name', 'Business Name', 'business_name']) ||
    pick(loc, ['address', 'Address']) || pick(props, ['address', 'Address']);
  const note = pick(props, NOTE_KEYS);
  return { name, note };
}

function extraProps(props, used) {
  const x = {};
  for (const [k, v] of Object.entries(props)) {
    if (used.has(k)) continue;
    x[k] = v;
  }
  return x;
}

function walkGeometry(res, geom, base) {
  if (!geom || typeof geom !== 'object') { res.dropped.noCoords++; return; }
  switch (geom.type) {
    case 'Point': {
      let c = geom.coordinates;
      if ((!Array.isArray(c) || isZeroPoint(c)) && base.fallback) c = [base.fallback.lon, base.fallback.lat];
      if (!Array.isArray(c) || c.length < 2 || isZeroPoint(c)) { res.dropped.noCoords++; return; }
      const pair = toE7Pair(c[1], c[0]);
      if (!pair) { res.dropped.outOfRange++; return; }
      addPoint(res, { ...pair, name: base.name, note: base.note, group: base.group, x: base.x });
      if (base.onPoint) base.onPoint(res.points[res.points.length - 1]);
      return;
    }
    case 'MultiPoint':
      for (const c of geom.coordinates || []) walkGeometry(res, { type: 'Point', coordinates: c }, base);
      return;
    case 'GeometryCollection':
      for (const g of geom.geometries || []) walkGeometry(res, g, base);
      return;
    case 'LineString':
    case 'MultiLineString':
      res.dropped.lines++; return;
    case 'Polygon':
    case 'MultiPolygon':
      res.dropped.shapes++; return;
    default:
      res.dropped.other++;
  }
}

/** Parses GeoJSON text or an already parsed object. Throws on text that is not JSON or not GeoJSON. */
export function importGeoJSON(input) {
  const data = typeof input === 'string' ? JSON.parse(input.replace(/^\uFEFF/, '')) : input;
  if (!data || typeof data !== 'object') throw new TypeError('not GeoJSON');
  const res = newResult('geojson');
  const own = data.elffuss_map && typeof data.elffuss_map === 'object' ? data.elffuss_map : null;
  if (typeof data.name === 'string') res.title = data.name;
  if (own && typeof own.title === 'string') res.title = own.title;
  if (own && Array.isArray(own.lists)) {
    res.format = 'elffuss';
    res.lists = own.lists
      .filter((l) => l && typeof l.name === 'string')
      .map((l) => ({ key: String(l.key ?? l.name), name: l.name, icon: typeof l.icon === 'string' ? l.icon : null, kind: ['favorites', 'want'].includes(l.kind) ? l.kind : 'normal' }));
  }
  let features;
  if (data.type === 'FeatureCollection') features = Array.isArray(data.features) ? data.features : [];
  else if (data.type === 'Feature') features = [data];
  else if (data.type && data.coordinates !== undefined || data.type === 'GeometryCollection') features = [{ type: 'Feature', geometry: data, properties: {} }];
  else throw new TypeError('not GeoJSON');

  let takeout = 0, labeled = 0;
  for (const f of features) {
    if (!f || typeof f !== 'object') { res.dropped.other++; continue; }
    const props = f.properties && typeof f.properties === 'object' ? f.properties : {};
    if ('google_maps_url' in props || 'Google Maps URL' in props) takeout++;
    else if ('address' in props && 'name' in props && Object.keys(props).length <= 3) labeled++;
    const { name, note } = describe(props);
    const url = props.google_maps_url || props['Google Maps URL'];
    let fallback = coordsFromGoogleUrl(url);
    const geo = props.Location && props.Location['Geo Coordinates'];
    if (!fallback && geo && geo.Latitude != null && geo.Longitude != null) fallback = { lat: String(geo.Latitude), lon: String(geo.Longitude) };
    const mine = own && props.elffuss_map && typeof props.elffuss_map === 'object' ? props.elffuss_map : null;
    const used = new Set(['name', 'note', 'comment', 'Comment', 'description', 'elffuss_map', 'lists']);
    const x = mine ? (props.elffuss_map.x || null) : extraProps(props, used);
    walkGeometry(res, f.geometry, {
      name, note, x, fallback,
      onPoint: mine ? (p) => {
        if (Array.isArray(mine.lists)) p.lists = mine.lists.map(String);
        if (typeof mine.icon === 'string') p.icon = mine.icon;
        if (Number.isSafeInteger(mine.accuracy_m)) p.accuracy_m = mine.accuracy_m;
      } : null,
    });
  }
  if (res.format === 'geojson' && takeout && takeout >= features.length / 2) res.format = 'takeout-saved';
  else if (res.format === 'geojson' && labeled && labeled >= features.length / 2) res.format = 'takeout-labeled';
  return res;
}
