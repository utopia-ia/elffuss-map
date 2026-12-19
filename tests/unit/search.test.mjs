// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fold } from '../../src/search/fold.js';
import { buildTowns, searchTowns } from '../../src/search/towns-core.js';
import { searchPlaces } from '../../src/search/local.js';

test('folding: accents, ñ, ligatures, punctuation', () => {
  assert.equal(fold('Logroño'), 'logrono');
  assert.equal(fold('Saint-Étienne'), 'saint etienne');
  assert.equal(fold("L'Hospitalet"), 'lhospitalet');
  assert.equal(fold('Straße'), 'strasse');
  assert.equal(fold('  ŁÓDŹ  '), 'lodz');
  assert.equal(fold('Ålesund'), 'alesund');
  assert.equal(fold('東京'), '東京');
});

const SMALL = {
  v: 1, admin1: { 'ES.29': 'Madrid', 'ES.59': 'Basque Country', 'GB.ENG': 'England', 'US.TX': 'Texas' },
  admin1_es: { 'ES.29': 'Madrid', 'ES.59': 'País Vasco' },
  name: ['Madrid', 'London', 'San Sebastián', 'Puerto de San Vicente', 'Madrid', 'Logroño'],
  ascii: ['', '', 'San Sebastian', '', '', 'Logrono'],
  cc: ['ES', 'GB', 'ES', 'ES', 'US', 'ES'],
  a1: ['29', 'ENG', '59', '29', 'TX', '27'],
  pop: [3255944, 8961989, 186665, 1200, 50, 151164],
  lat_e7: [404165000, 515085300, 433128000, 394000000, 300000000, 424661500],
  lon_e7: [-37025600, -1257400, -19837000, -50000000, -970000000, -24511500],
  alt: ['', 'Londres|Londra', 'Donostia', '', '', ''],
};

test('towns: start of a name first, then a later word, by population; alternate names', () => {
  const t = buildTowns(SMALL);
  assert.deepEqual(searchTowns(t, 'madr').map((r) => [r.name, r.cc]), [['Madrid', 'ES'], ['Madrid', 'US']]);
  assert.deepEqual(searchTowns(t, 'san').map((r) => r.name), ['San Sebastián', 'Puerto de San Vicente']);
  assert.equal(searchTowns(t, 'londres')[0].name, 'London');
  assert.equal(searchTowns(t, 'donostia')[0].name, 'San Sebastián');
  assert.equal(searchTowns(t, 'logrono')[0].name, 'Logroño');
  assert.equal(searchTowns(t, 'san', { lang: 'es' })[0].region, 'País Vasco');
  assert.equal(searchTowns(t, 'san', { lang: 'en' })[0].region, 'Basque Country');
  assert.deepEqual(searchTowns(t, 'm'), [], 'one letter finds nothing');
  assert.equal(searchTowns(t, 'xyz').length, 0);
  const r = searchTowns(t, 'london')[0];
  assert.deepEqual([r.lat_e7, r.lon_e7, r.pop], [515085300, -1257400, 8961989]);
  assert.throws(() => buildTowns({ v: 2 }), /bad towns index/);
});

test('the shipped towns index loads and finds the world', () => {
  const file = readdirSync(new URL('../../data/', import.meta.url)).find((f) => /^towns-\d{8}\.json\.gz$/.test(f));
  assert.ok(file, 'data/towns-<date>.json.gz exists');
  const idx = JSON.parse(gunzipSync(readFileSync(new URL(`../../data/${file}`, import.meta.url))).toString('utf8'));
  assert.equal(idx.v, 1);
  assert.ok(idx.n > 150000, `${idx.n} places`);
  for (const k of ['name', 'ascii', 'cc', 'a1', 'pop', 'lat_e7', 'lon_e7', 'alt']) assert.equal(idx[k].length, idx.n, k);
  assert.ok(idx.lat_e7.every(Number.isSafeInteger) && idx.lon_e7.every(Number.isSafeInteger));
  assert.match(idx.attribution, /GeoNames/);
  const t0 = Date.now();
  const t = buildTowns(idx);
  const built = Date.now() - t0;
  const first = (q) => { const r = searchTowns(t, q)[0]; return r && `${r.name}/${r.cc}`; };
  assert.equal(first('madrid'), 'Madrid/ES');
  assert.equal(first('londres'), 'London/GB');
  assert.equal(first('nueva york'), 'New York City/US');
  assert.equal(first('logrono'), 'Logroño/ES');
  assert.equal(first('roma'), 'Rome/IT');
  assert.equal(first('lisboa'), 'Lisbon/PT');
  const madrid = { lat_e7: 404000000, lon_e7: -37000000 };
  assert.equal(searchTowns(t, 'toledo', { near: madrid })[0].cc, 'ES', 'near the map, the Spanish Toledo');
  assert.equal(searchTowns(t, 'toledo')[0].cc, 'US', 'without a centre, the largest');
  assert.equal(searchTowns(t, 'madrid', { lang: 'es' })[0].region, 'Madrid');
  assert.ok(built < 15000, `built in ${built} ms`);
});

test('saved places: name before note, accents ignored', () => {
  const places = [
    { pid: '1', name: 'Casa de la abuela', note: 'Portal 3' },
    { pid: '2', name: 'Médica', note: 'la del centro de salud' },
    { pid: '3', name: 'Bar Pepe', note: 'casa de comidas' },
  ];
  assert.deepEqual(searchPlaces(places, 'casa').map((p) => p.pid), ['1', '3']);
  assert.deepEqual(searchPlaces(places, 'medica').map((p) => p.pid), ['2']);
  assert.deepEqual(searchPlaces(places, 'salud').map((p) => p.pid), ['2']);
  assert.deepEqual(searchPlaces(places, ''), []);
});
