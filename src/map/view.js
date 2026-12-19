// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// The map: MapLibre GL JS (vendored, its CSP build) with our basemap, the person's places as one
// GeoJSON source drawn as brass pins, the «Dónde estoy» circle, and a DOM marker for a place being
// saved or moved. Events: 'pins' (tapped pids), 'tap' (an empty spot), 'longpress', 'view'.

import { policy } from '../trusted.js';
import { drawPin, pinSvg } from '../icons.js';
import { deg, e7, wrapLonE7 } from '../place.js';
import { h } from '../dom.js';
import { labelFields, loadStyle } from './style.js';
import { TILE_MAXZOOM } from '../config.js';

const LONG_PRESS_MS = 550;
const MOVE_TOLERANCE = 10;

export function toE7(lngLat) {
  return { lat_e7: e7(Math.max(-90, Math.min(90, Number(lngLat.lat.toFixed(7))))), lon_e7: wrapLonE7(e7(Number(lngLat.lng.toFixed(7)))) };
}

/** A circle of `radius` metres around a point, as a GeoJSON polygon (64 sides). */
export function circlePolygon(lat, lon, radius) {
  const R = 6371008.8;
  const d = radius / R;
  const la = (lat * Math.PI) / 180, lo = (lon * Math.PI) / 180;
  const ring = [];
  for (let i = 0; i <= 64; i++) {
    const b = (i / 64) * 2 * Math.PI;
    const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
    const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
    ring.push([(lo2 * 180) / Math.PI, (la2 * 180) / Math.PI]);
  }
  return { type: 'Polygon', coordinates: [ring] };
}

export class MapView extends EventTarget {
  constructor(container, { lang, view, reducedMotion = false, labels = {} }) {
    super();
    this.container = container;
    this.lang = lang;
    this.initial = view;
    this.reduced = reducedMotion;
    this.labels = labels;
    this.map = null;
    this.ml = null;
    this.features = [];
    this.selected = null;
    this.hidden = null;
    this.marker = null;
  }

  _emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  async init() {
    const ml = await import('../../vendor/maplibre-gl-6.23.0/maplibre-gl.mjs');
    this.ml = ml;
    // MapLibre makes no Trusted Types policy of its own: it asks ours for its worker's URL.
    ml.setTrustedTypesPolicy(policy);
    const style = await loadStyle(this.lang);
    const map = new ml.Map({
      container: this.container,
      style,
      center: [this.initial.lng, this.initial.lat],
      zoom: this.initial.zoom,
      maxZoom: 19,
      attributionControl: false, // the app draws «© OpenStreetMap» itself, always visible
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      maxPitch: 0,
      fadeDuration: this.reduced ? 0 : 200,
      validateStyle: false,
      locale: { 'Map.Title': this.labels.map || 'Map' },
    });
    this.map = map;
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    // Pins are drawn on demand; POI kinds the sprite has no drawing for get an empty image (text only).
    map.setMissingStyleImageResolver((id) => this._pinImage(id));
    await new Promise((resolve, reject) => {
      map.once('load', resolve);
      map.once('error', (e) => { if (!map.loaded()) reject(e.error || e); });
    });
    this._layers();
    this._events();
    return this;
  }

  _pinImage(id) {
    if (this.map.hasImage(id)) return;
    const m = /^pin-([a-z]+)(-sel)?$/.exec(id);
    if (!m) { this.map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) }); return; }
    const ratio = Math.min(3, Math.max(2, Math.ceil(globalThis.devicePixelRatio || 1)));
    this.map.addImage(id, drawPin(m[1], { scale: m[2] ? 1.3 : 1, ratio }), { pixelRatio: ratio });
  }

  _layers() {
    const map = this.map;
    map.addSource('places', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addSource('me', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'me-acc', type: 'fill', source: 'me', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#d9b27a', 'fill-opacity': 0.13 } });
    map.addLayer({ id: 'me-acc-line', type: 'line', source: 'me', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'line-color': '#d9b27a', 'line-opacity': 0.7, 'line-width': 1.5 } });
    map.addLayer({
      id: 'pins', type: 'symbol', source: 'places',
      layout: {
        'icon-image': ['concat', 'pin-', ['get', 'icon'], ['case', ['get', 'sel'], '-sel', '']],
        'icon-anchor': 'bottom',
        'icon-allow-overlap': true,
        'symbol-sort-key': ['case', ['get', 'sel'], 1, 0],
        'symbol-z-order': 'source',
        'text-field': ['step', ['zoom'], '', 11, ['get', 'name']],
        'text-font': ['Noto Sans Medium'],
        'text-size': 12.5,
        'text-anchor': 'top',
        'text-offset': [0, 0.3],
        'text-max-width': 9,
        'text-optional': true,
      },
      paint: { 'text-color': '#f1eff7', 'text-halo-color': '#303752', 'text-halo-width': 1.6 },
    });
    map.addLayer({ id: 'me-dot', type: 'circle', source: 'me', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 7, 'circle-color': '#d9b27a', 'circle-stroke-color': '#f1eff7', 'circle-stroke-width': 3 } });
  }

  _events() {
    const map = this.map;
    const canvas = map.getCanvasContainer();
    map.on('click', (e) => {
      const pids = this.pidsAt(e.point);
      if (pids.length) this._emit('pins', { pids, point: e.point });
      else this._emit('tap', { ...toE7(e.lngLat), point: e.point });
    });
    map.on('mousemove', (e) => {
      map.getCanvas().style.cursor = this.pidsAt(e.point).length ? 'pointer' : '';
    });
    // Right click (mouse) and long press (touch) save a place.
    map.on('contextmenu', (e) => this._emit('longpress', { ...toE7(e.lngLat), point: e.point }));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    let lp = null;
    const cancel = () => { if (lp) { clearTimeout(lp.timer); lp = null; } };
    canvas.addEventListener('touchstart', (e) => {
      cancel();
      if (e.touches.length !== 1) return;
      const r = canvas.getBoundingClientRect();
      const x = e.touches[0].clientX - r.left, y = e.touches[0].clientY - r.top;
      lp = { x, y, timer: setTimeout(() => {
        const p = lp; lp = null;
        if (!p) return;
        const ll = map.unproject([p.x, p.y]);
        this._emit('longpress', { ...toE7(ll), point: { x: p.x, y: p.y } });
      }, LONG_PRESS_MS) };
    }, { passive: true });
    canvas.addEventListener('touchmove', (e) => {
      if (!lp || e.touches.length !== 1) return cancel();
      const r = canvas.getBoundingClientRect();
      if (Math.hypot(e.touches[0].clientX - r.left - lp.x, e.touches[0].clientY - r.top - lp.y) > MOVE_TOLERANCE) cancel();
    }, { passive: true });
    canvas.addEventListener('touchend', cancel, { passive: true });
    canvas.addEventListener('touchcancel', cancel, { passive: true });
    map.on('moveend', () => this._emit('view', this.view()));
    map.on('error', (e) => this._emit('maperror', { error: e.error }));
  }

  /** Distinct pids of the pins under a screen point (pins stand above their point). */
  pidsAt(point) {
    const box = [[point.x - 14, point.y - 34], [point.x + 14, point.y + 6]];
    const feats = this.map.queryRenderedFeatures(box, { layers: ['pins'] });
    return [...new Set(feats.map((f) => f.properties.pid))];
  }

  view() {
    const c = this.map.getCenter();
    return { lng: Number(c.lng.toFixed(6)), lat: Number(c.lat.toFixed(6)), zoom: Number(this.map.getZoom().toFixed(2)) };
  }

  center() {
    return toE7(this.map.getCenter());
  }

  bounds() {
    return this.map.getBounds();
  }

  /** places: [{ pid, lat_e7, lon_e7, name, icon }] */
  setPlaces(places) {
    this.features = places.map((p) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [deg(p.lon_e7), Math.max(-85.0511, Math.min(85.0511, deg(p.lat_e7)))] },
      properties: { pid: p.pid, name: p.name || '', icon: p.icon || 'pin' },
    }));
    this._pushPlaces();
  }

  setSelected(pid) {
    this.selected = pid;
    this._pushPlaces();
  }

  setHidden(pid) {
    this.hidden = pid;
    this._pushPlaces();
  }

  _pushPlaces() {
    if (!this.map) return;
    const feats = [];
    for (const f of this.features) {
      if (f.properties.pid === this.hidden) continue;
      feats.push({ ...f, properties: { ...f.properties, sel: f.properties.pid === this.selected } });
    }
    this.map.getSource('places').setData({ type: 'FeatureCollection', features: feats });
  }

  /** The person's location (only while it is shown): a dot and its accuracy circle. */
  setMe(me) {
    if (!this.map) return;
    const feats = [];
    if (me) {
      const lat = deg(me.lat_e7), lon = deg(me.lon_e7);
      if (me.accuracy_m) feats.push({ type: 'Feature', geometry: circlePolygon(lat, lon, me.accuracy_m), properties: {} });
      if (me.dot !== false) feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: {} });
    }
    this.map.getSource('me').setData({ type: 'FeatureCollection', features: feats });
  }

  /** Centres a place; `offset` [x, y] puts it off the middle (to sit above a sheet). Never sets padding. */
  flyTo(p, zoom, { offset, instant = false } = {}) {
    if (!this.map) return;
    const opts = { center: [deg(p.lon_e7), deg(p.lat_e7)], zoom: zoom ?? Math.max(this.map.getZoom(), 15), essential: true };
    if (offset) opts.offset = offset;
    // jumpTo ignores `offset` (an animation option): an instant move is an easeTo of 0 ms.
    this.map.easeTo({ ...opts, duration: this.reduced || instant ? 0 : 600 });
  }

  /** Frames a circle of `radius` metres; `padding` only for this move. */
  fitRadius(p, radius, padding) {
    const lat = deg(p.lat_e7), lon = deg(p.lon_e7);
    const ring = circlePolygon(lat, lon, Math.max(radius, 60)).coordinates[0];
    let w = 180, s = 90, e = -180, n = -90;
    for (const [x, y] of ring) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
    this.map.fitBounds([[w, s], [e, n]], { padding: padding || 40, maxZoom: 17, duration: this.reduced ? 0 : 600 });
  }

  zoomBy(d) {
    if (this.map) this.map.zoomTo(this.map.getZoom() + d, { duration: this.reduced ? 0 : 250 });
  }

  resize() {
    if (this.map) this.map.resize();
  }

  isVisible(p) {
    if (!this.map) return true;
    return this.map.getBounds().contains([deg(p.lon_e7), deg(p.lat_e7)]);
  }

  /**
   * Name for a point from what the map has drawn around it, without any request: a labelled place
   * (POI) first, then the street it is on (its line, even where the label is drawn elsewhere), then a
   * park or square it is in, then the neighbourhood or town.
   */
  suggestName(point) {
    if (!this.map) return '';
    const ranks = {
      pois: 0,
      roads_minor: 1, roads_minor_service: 1, roads_major: 1, roads_link: 1, roads_highway: 1, roads_other: 1.5,
      roads_bridges_minor: 1, roads_bridges_major: 1, roads_tunnels_minor: 1, roads_tunnels_major: 1,
      roads_labels_minor: 1, roads_labels_major: 1,
      landuse_park: 2, landuse_pedestrian: 2,
      places_subplace: 3, places_locality: 4, water_label_lakes: 5, water_waterway_label: 5, earth_label_islands: 5,
    };
    const reach = { pois: 32, landuse_park: 0, landuse_pedestrian: 0 };
    const layers = Object.keys(ranks).filter((id) => this.map.getLayer(id));
    const r = 36;
    const feats = this.map.queryRenderedFeatures([[point.x - r, point.y - r], [point.x + r, point.y + r]], { layers });
    let best = null;
    for (const f of feats) {
      const name = this._name(f.properties);
      if (!name) continue;
      const id = f.layer.id;
      const d = /Polygon/.test(f.geometry.type) ? 0 : this._screenDistance(f.geometry, point);
      if (id in reach && reach[id] > 0 && d > reach[id]) continue;
      if (/^roads_(?!labels)/.test(id) && d > 14) continue; // on the street, not near it
      const rank = ranks[id] ?? 9;
      if (!best || rank < best.rank || (rank === best.rank && d < best.d)) best = { rank, d, name };
    }
    return best ? best.name : '';
  }

  /** «Calle de San Bernardo · Malasaña» near a place, from what is drawn; '' when nothing is. */
  nearbyLabel(p) {
    if (!this.map || this.map.getZoom() < 13 || !this.isVisible(p)) return '';
    const pt = this.map.project([deg(p.lon_e7), deg(p.lat_e7)]);
    const pick = (layers, r) => {
      const ids = layers.filter((id) => this.map.getLayer(id));
      let best = null;
      for (const f of this.map.queryRenderedFeatures([[pt.x - r, pt.y - r], [pt.x + r, pt.y + r]], { layers: ids })) {
        const name = this._name(f.properties);
        if (!name) continue;
        const d = this._screenDistance(f.geometry, pt);
        if (!best || d < best.d) best = { d, name };
      }
      return best ? best.name : '';
    };
    const road = pick(['roads_labels_minor', 'roads_labels_major'], 60);
    const area = pick(['places_subplace', 'places_locality'], 220);
    return [road, area].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(' · ');
  }

  _name(props) {
    return props[`name:${this.lang}`] || props.name || props['pgf:name'] || '';
  }

  _screenDistance(geom, pt) {
    const proj = (c) => this.map.project(c);
    const segs = (coords) => {
      let best = Infinity;
      for (let i = 0; i + 1 < coords.length && i < 200; i++) {
        const a = proj(coords[i]), b = proj(coords[i + 1]);
        const dx = b.x - a.x, dy = b.y - a.y;
        const L = dx * dx + dy * dy;
        const tt = L ? Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / L)) : 0;
        best = Math.min(best, Math.hypot(a.x + tt * dx - pt.x, a.y + tt * dy - pt.y));
      }
      return best;
    };
    switch (geom.type) {
      case 'Point': { const q = proj(geom.coordinates); return Math.hypot(q.x - pt.x, q.y - pt.y); }
      case 'MultiPoint': return Math.min(...geom.coordinates.map((c) => { const q = proj(c); return Math.hypot(q.x - pt.x, q.y - pt.y); }));
      case 'LineString': return segs(geom.coordinates);
      case 'MultiLineString': return Math.min(...geom.coordinates.map(segs));
      default: return 1e6;
    }
  }

  /**
   * A DOM pin for a place being saved or moved. Draggable with a finger or a mouse; with the keyboard,
   * the arrow keys move it (Shift for small steps). onMove receives { lat_e7, lon_e7 }.
   */
  showMarker(p, { icon = 'pin', label = '', onMove } = {}) {
    this.hideMarker();
    const el = h('div', { class: 'draft', tabindex: '0', role: 'button', 'aria-label': label });
    el.append(pinSvg(icon));
    const marker = new this.ml.Marker({ element: el, draggable: true, anchor: 'bottom' })
      .setLngLat([deg(p.lon_e7), deg(p.lat_e7)])
      .addTo(this.map);
    el.setAttribute('aria-label', label);
    marker.on('dragend', () => onMove && onMove(toE7(marker.getLngLat())));
    el.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 2 : 12;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (!d) return;
      e.preventDefault();
      e.stopPropagation();
      const q = this.map.project(marker.getLngLat());
      const ll = this.map.unproject([q.x + d[0], q.y + d[1]]);
      marker.setLngLat(ll);
      if (onMove) onMove(toE7(ll));
    });
    this.marker = marker;
    return el;
  }

  moveMarker(p) {
    if (this.marker) this.marker.setLngLat([deg(p.lon_e7), deg(p.lat_e7)]);
  }

  setMarkerIcon(icon) {
    if (!this.marker) return;
    const el = this.marker.getElement();
    el.replaceChildren(pinSvg(icon));
  }

  hideMarker() {
    if (this.marker) { this.marker.remove(); this.marker = null; }
  }

  setLang(lang) {
    this.lang = lang;
    if (!this.map) return;
    for (const [id, field] of labelFields(lang)) if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'text-field', field);
  }

  /** True when the current zoom shows more than the tiles carry (they stop at z14). */
  overzoomed() {
    return this.map ? this.map.getZoom() > TILE_MAXZOOM : false;
  }
}
