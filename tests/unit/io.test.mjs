// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importBytes, ImportError } from '../../src/io/import.js';
import { importGeoJSON, coordsFromGoogleUrl } from '../../src/io/geojson.js';
import { parseXml, XmlError } from '../../src/io/xml.js';
import { listZip, readEntry } from '../../src/io/zip.js';
import { toGeoJSON, toGPX, e7ToDecimal, exportFileName } from '../../src/io/export.js';
import { htmlToText, keepX } from '../../src/io/common.js';

const fx = (name) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url));

test('Takeout «Saved Places.json»: every point and name (SC-004)', async () => {
  const r = await importBytes(fx('Saved Places.json'), 'Saved Places.json');
  assert.equal(r.format, 'takeout-saved');
  assert.deepEqual(r.points.map((p) => p.name), ['Café de la Prueba', 'Trattoria Ficticia', 'Librería Inventada', 'Punto Medio Imaginario', '架空の喫茶店']);
  assert.deepEqual(r.points.map((p) => [p.lat_e7, p.lon_e7]), [
    [404167754, -37037902], [418986108, 124730052], [432630126, -29349852], [1, -1], [356580339, 1397016358],
  ]);
  assert.equal(r.points[0].note, 'El de las tostadas');
  assert.equal(r.points[0].x.location.address, 'Plaza Imaginaria 1, 28013 Madrid, España');
  assert.equal(r.points[0].x.google_maps_url, 'http://maps.google.com/?cid=1000000000000000001');
  assert.equal(r.dropped.noCoords, 1, 'the one without coordinates is left out and counted');
  assert.equal(r.title, 'Saved Places');
});

test('Takeout old shape and «Labeled places.json»', async () => {
  const old = await importBytes(fx('Saved Places (old).json'), 'Saved Places.json');
  assert.equal(old.format, 'takeout-saved');
  assert.equal(old.points[0].name, 'Forn de Mentida');
  assert.deepEqual([old.points[0].lat_e7, old.points[0].lon_e7], [413850639, 21734035]);
  const lab = await importBytes(fx('Labeled places.json'), 'Labeled places.json');
  assert.equal(lab.format, 'takeout-labeled');
  assert.deepEqual(lab.points.map((p) => p.name), ['Casa', 'Trabajo']);
  assert.equal(lab.points[0].x.address, 'Calle Inexistente 12, Madrid');
});

test('coordinates from Google Maps URLs', () => {
  assert.deepEqual(coordsFromGoogleUrl('https://www.google.com/maps/search/?api=1&query=43.26,-2.93'), { lat: '43.26', lon: '-2.93' });
  assert.deepEqual(coordsFromGoogleUrl('https://maps.google.com/?q=1.5,2.5'), { lat: '1.5', lon: '2.5' });
  assert.deepEqual(coordsFromGoogleUrl('https://www.google.com/maps/@40.1,-3.2,15z'), { lat: '40.1', lon: '-3.2' });
  assert.equal(coordsFromGoogleUrl('http://maps.google.com/?cid=1'), null);
});

test('KML (My Maps): folders, points, what is left out', async () => {
  const r = await importBytes(fx('mymaps.kml'), 'mymaps.kml');
  assert.equal(r.format, 'kml');
  assert.equal(r.title, 'Viaje de prueba');
  assert.deepEqual(r.points.map((p) => p.name), ['Osteria del Ejemplo', 'Heladería & Compañía', 'Mirador Inventado', 'Dos puntos', 'Dos puntos']);
  assert.deepEqual(r.points.map((p) => p.group), ['Para comer', 'Para comer', 'Para ver', 'Para ver', 'Para ver']);
  assert.deepEqual(r.groups, ['Para comer', 'Para ver']);
  assert.equal(r.points[0].note, 'Pasta fresca\nReservar antes');
  assert.deepEqual([r.points[0].lat_e7, r.points[0].lon_e7], [418955555, 124699999]);
  assert.equal(r.points[0].x['Teléfono'], '000 000 000');
  assert.equal(r.dropped.lines, 1);
  assert.equal(r.dropped.shapes, 1);
  assert.equal(r.dropped.images, 1 + 2 + 1, '<img>, two media links, one overlay');
});

test('KMZ deflated (with a picture inside) and stored', async () => {
  const r = await importBytes(fx('mymaps.kmz'), 'mymaps.kmz');
  assert.equal(r.format, 'kmz');
  assert.equal(r.points.length, 5);
  assert.equal(r.dropped.images, 4 + 1);
  const s = await importBytes(fx('stored.kmz'), 'x.kmz');
  assert.deepEqual(s.points, [{ lat_e7: 404000000, lon_e7: -37000000, name: 'Solo uno', note: '' }]);
  const entries = listZip(fx('mymaps.kmz'));
  assert.deepEqual(entries.map((e) => [e.name, e.method]), [['doc.kml', 8], ['images/icon-1.png', 0]]);
  const doc = new TextDecoder().decode(await readEntry(fx('mymaps.kmz'), entries[0]));
  assert.equal(doc, fx('mymaps.kml').toString('utf8'));
  await assert.rejects(readEntry(fx('mymaps.kmz'), entries[0], 100), /too large/);
});

test('GPX: waypoints in, tracks and routes counted', async () => {
  const r = await importBytes(fx('waypoints.gpx'), 'waypoints.gpx');
  assert.equal(r.format, 'gpx');
  assert.equal(r.title, 'Ruta de prueba');
  assert.deepEqual(r.points.map((p) => [p.name, p.note, p.lat_e7, p.lon_e7]), [
    ['Fuente Ficticia', 'Agua potable', 428782132, -85448445],
    ['Refugio <inventado>', 'Abre en verano', 428800000, -85500000],
  ]);
  assert.equal(r.points[0].x.sym, 'Drinking Water');
  assert.equal(r.dropped.outOfRange, 1);
  assert.equal(r.dropped.noCoords, 1);
  assert.equal(r.dropped.lines, 2);
});

test('malformed files give a reason, never a crash', async () => {
  await assert.rejects(importBytes(fx('broken.json'), 'broken.json'), (e) => e instanceof ImportError && e.reason === 'broken');
  await assert.rejects(importBytes(fx('broken.kmz'), 'broken.kmz'), (e) => e instanceof ImportError && e.reason === 'unknown');
  await assert.rejects(importBytes(fx('empty.gpx'), 'empty.gpx'), (e) => e instanceof ImportError && e.reason === 'empty');
  await assert.rejects(importBytes(new TextEncoder().encode('<kml><Placemark><name>x</na'), 'x.kml'), (e) => e.reason === 'broken');
  await assert.rejects(importBytes(new TextEncoder().encode('{"hello": 1}'), 'x.json'), (e) => e.reason === 'broken');
  await assert.rejects(importBytes(Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0]), 'x.kmz'), (e) => e.reason === 'broken');
  const cut = await importBytes(fx('broken.kml'), 'broken.kml'); // lenient: what is there, nothing more
  assert.equal(cut.points.length, 0);
  assert.equal(cut.dropped.noCoords, 1);
  const lines = await importBytes(fx('only-lines.geojson'), 'only-lines.geojson');
  assert.equal(lines.points.length, 0);
  assert.deepEqual([lines.dropped.lines, lines.dropped.shapes, lines.dropped.outOfRange], [1, 1, 1]);
});

test('XML reader: entities, CDATA, no DOCTYPE expansion', () => {
  const doc = parseXml('<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "boom">]><r a="1 &amp; 2"><n>&a;&#65;&#x42;&lt;</n><c><![CDATA[<b>x</b>]]></c></r>');
  assert.equal(doc.attrs.a, '1 & 2');
  assert.equal(doc.children[0].text, '&a;AB<');
  assert.equal(doc.children[1].text, '<b>x</b>');
  assert.throws(() => parseXml('<a'), XmlError);
  assert.throws(() => parseXml('just text'), XmlError);
});

test('html to text and kept properties limit', () => {
  assert.equal(htmlToText('a<br/>b<p>c</p><img src=x>&nbsp;&amp;'), 'a\nb\nc\n &');
  assert.deepEqual(keepX({ a: 1.5, b: 2, c: [1, 'x', null], d: undefined }), { a: '1.5', b: 2, c: [1, 'x', null] });
  assert.equal(keepX({ big: 'x'.repeat(9000) }), null);
});

const LISTS = [
  { id: 'L1', name: 'Favoritos', icon: 'star', kind: 'favorites' },
  { id: 'L2', name: 'Viaje a Roma', icon: 'plane', kind: 'normal' },
];
const PLACES = [
  { pid: 'a', lat_e7: 418986108, lon_e7: 124730052, name: 'Trattoria <Ficticia> & Co', note: 'reservar\nantes', icon: 'food', accuracy_m: 12, lists: ['L1', 'L2'], x: { phone: '000' } },
  { pid: 'b', lat_e7: -1, lon_e7: -1800000000, name: 'Antimeridiano', note: '', icon: null, lists: ['L2'] },
];

test('export GeoJSON: exact decimals, lists and icons; imports back to the same places', async () => {
  const text = toGeoJSON({ lists: LISTS, places: PLACES, title: 'Todo' });
  assert.match(text, /\[12\.4730052, 41\.8986108\]/);
  assert.match(text, /\[-180, -0\.0000001\]/);
  const back = importGeoJSON(text);
  assert.equal(back.format, 'elffuss');
  assert.deepEqual(back.lists.map((l) => [l.name, l.icon, l.kind]), [['Favoritos', 'star', 'favorites'], ['Viaje a Roma', 'plane', 'normal']]);
  assert.deepEqual(back.points.map((p) => [p.lat_e7, p.lon_e7, p.name, p.note, p.icon ?? null, p.lists]), [
    [418986108, 124730052, 'Trattoria <Ficticia> & Co', 'reservar\nantes', 'food', ['l1', 'l2']],
    [-1, -1800000000, 'Antimeridiano', '', null, ['l2']],
  ]);
  assert.equal(back.points[0].accuracy_m, 12);
  assert.deepEqual(back.points[0].x, { phone: '000' });
});

test('export GPX: escaped, exact; imports back', async () => {
  const text = toGPX({ lists: LISTS, places: PLACES, title: 'Viaje a Roma' });
  assert.match(text, /<wpt lat="41.8986108" lon="12.4730052">/);
  assert.match(text, /<name>Trattoria &lt;Ficticia&gt; &amp; Co<\/name>/);
  const back = await importBytes(new TextEncoder().encode(text), 'x.gpx');
  assert.deepEqual(back.points.map((p) => [p.lat_e7, p.lon_e7, p.name]), PLACES.map((p) => [p.lat_e7, p.lon_e7, p.name]));
});

test('decimal text of e7 integers and file names', () => {
  assert.equal(e7ToDecimal(404165000), '40.4165');
  assert.equal(e7ToDecimal(-37025600), '-3.70256');
  assert.equal(e7ToDecimal(1), '0.0000001');
  assert.equal(e7ToDecimal(-1800000000), '-180');
  assert.equal(e7ToDecimal(0), '0');
  assert.equal(exportFileName('Viaje a Roma', 'gpx', new Date(2026, 11, 19)), 'elffuss-map-viaje-a-roma-2026-12-19.gpx');
  assert.equal(exportFileName('Médicos & más', 'geojson', new Date(2026, 0, 2)), 'elffuss-map-medicos-mas-2026-01-02.geojson');
});
