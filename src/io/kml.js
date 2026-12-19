// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// KML import (Google My Maps, Google Earth): placemarks with a point become places; their folder
// becomes a list when the file has several. Lines, shapes, overlays and pictures are counted and left out.

import { addPoint, countImages, htmlToText, newResult, toE7Pair } from './common.js';
import { child, childText, children, parseXml } from './xml.js';

const LINE = new Set(['linestring', 'linearring', 'track', 'multitrack']);
const OVERLAY = new Set(['groundoverlay', 'screenoverlay', 'photooverlay']);
const MEDIA_KEYS = /^(gx_media_links|media|images?|photos?|pictures?)$/i;

function parseCoords(text) {
  // "lon,lat[,alt]" tuples separated by whitespace; the first tuple is the point.
  const first = String(text || '').trim().split(/\s+/)[0] || '';
  const [lon, lat] = first.split(',');
  if (lon == null || lat == null || lon === '' || lat === '') return null;
  return toE7Pair(lat, lon);
}

function extendedData(pm, res) {
  const x = {};
  const ed = child(pm, 'extendeddata');
  if (!ed) return x;
  for (const d of children(ed, 'data')) {
    const key = d.attrs.name || '';
    const value = childText(d, 'value');
    if (!key) continue;
    if (MEDIA_KEYS.test(key)) { if (value) res.dropped.images += value.split(/\s+/).filter(Boolean).length; continue; }
    x[key] = value;
  }
  for (const sd of children(ed, 'schemadata')) {
    for (const d of children(sd, 'simpledata')) if (d.attrs.name) x[d.attrs.name] = d.text.trim();
  }
  return x;
}

function geometryPoints(node, res, out) {
  for (const g of node.children) {
    if (g.local === 'point') {
      const p = parseCoords(childText(g, 'coordinates'));
      if (p) out.push(p); else res.dropped.noCoords++;
    } else if (g.local === 'multigeometry') {
      geometryPoints(g, res, out);
    } else if (LINE.has(g.local)) {
      res.dropped.lines++;
    } else if (g.local === 'polygon') {
      res.dropped.shapes++;
    } else if (g.local === 'model') {
      res.dropped.other++;
    }
  }
}

function walk(node, res, folder, folders) {
  for (const c of node.children) {
    if (c.local === 'placemark') {
      const pts = [];
      geometryPoints(c, res, pts);
      const hasGeometry = c.children.some((g) => ['point', 'multigeometry', 'polygon', 'model'].includes(g.local) || LINE.has(g.local));
      if (!hasGeometry) res.dropped.noCoords++;
      if (!pts.length) continue;
      const rawDesc = childText(c, 'description');
      res.dropped.images += countImages(rawDesc);
      const x = extendedData(c, res);
      const addr = childText(c, 'address');
      if (addr) x.address = addr;
      const name = childText(c, 'name');
      const note = htmlToText(rawDesc);
      for (const p of pts) addPoint(res, { ...p, name, note, group: folder, x });
      if (folder) folders.add(folder);
    } else if (c.local === 'folder' || c.local === 'document') {
      const nm = childText(c, 'name');
      walk(c, res, c.local === 'folder' ? (folder ? `${folder} / ${nm}` : nm) || folder : folder, folders);
    } else if (OVERLAY.has(c.local)) {
      res.dropped.images++;
    } else if (c.local === 'networklink') {
      res.dropped.other++;
    }
  }
}

export function importKML(text) {
  const root = parseXml(text);
  if (root.local !== 'kml' && root.local !== 'document' && root.local !== 'folder') throw new TypeError('not KML');
  const res = newResult('kml');
  const doc = root.local === 'kml' ? (child(root, 'document') || child(root, 'folder') || root) : root;
  res.title = childText(doc, 'name');
  const folders = new Set();
  walk(root.local === 'kml' ? root : { children: [root] }, res, '', folders);
  res.groups = [...folders];
  if (res.groups.length < 2) for (const p of res.points) delete p.group;
  return res;
}
