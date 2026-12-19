// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
import test from 'node:test';
import assert from 'node:assert/strict';
import { e7, deg, wrapLonE7, makePlace, placeError, placeLink, parsePlaceFragment, isPickFragment, distanceM, beyondMercator } from '../../src/place.js';
import { cleanName, cleanNote, isShownText, looksLikeEmail } from '../../src/text.js';

test('e7: integers from decimal digits, half away from zero', () => {
  assert.equal(e7('40.4165'), 404165000);
  assert.equal(e7(-3.70256), -37025600);
  assert.equal(e7(1.23456785), 12345679); // 1.23456785e7 is 12345678.499999998 in binary
  assert.equal(e7(-1.23456785), -12345679);
  assert.equal(e7('1.23456784999'), 12345678);
  assert.equal(e7('0.00000005'), 1);
  assert.equal(e7('-0.00000005'), -1);
  assert.equal(e7('0.000000049999'), 0);
  assert.equal(e7('-0.000000049999'), 0);
  assert.equal(Object.is(e7('-0'), 0), true);
  assert.equal(e7(5e-8), 1);
  assert.equal(e7('1e1'), 100000000);
  assert.equal(e7('.5'), 5000000);
  assert.equal(e7('+12.'), 120000000);
  assert.equal(e7(180), 1800000000);
  assert.equal(e7(-90), -900000000);
  assert.equal(e7('  41.8986108 '), 418986108);
});

test('e7: refuses what is not a decimal number', () => {
  for (const bad of ['', 'abc', '1,5', '1.2.3', '0x10', 'Infinity', NaN, Infinity, null, undefined, {}, '1e30']) {
    assert.throws(() => e7(bad), /./, String(bad));
  }
});

test('longitudes wrap into [-180°, 180°); 180° is written as -180°', () => {
  assert.equal(wrapLonE7(1800000000), -1800000000);
  assert.equal(wrapLonE7(-1800000000), -1800000000);
  assert.equal(wrapLonE7(1900000000), -1700000000);
  assert.equal(wrapLonE7(-1900000000), 1700000000);
  assert.equal(wrapLonE7(3600000000), 0);
  assert.equal(wrapLonE7(123), 123);
  assert.equal(deg(404165000), 40.4165);
});

test('makePlace: ranges, cleaning, accuracy', () => {
  const p = makePlace({ lat: 40.4165, lon: 180, name: '  Casa\u202E de\u200B la abuela ', note: 'Portal 3\r\nsegundo', accuracy_m: 12.4 });
  assert.deepEqual(p, { lat_e7: 404165000, lon_e7: -1800000000, name: 'Casa de la abuela', note: 'Portal 3\nsegundo', accuracy_m: 12 });
  assert.throws(() => makePlace({ lat: 90.0000001, lon: 0 }), RangeError);
  assert.throws(() => makePlace({ lat: -91, lon: 0 }), RangeError);
  assert.deepEqual(makePlace({ lat_e7: 900000000, lon_e7: 0 }), { lat_e7: 900000000, lon_e7: 0 });
  assert.equal(makePlace({ lat: 0, lon: 0, accuracy_m: 1e9 }).accuracy_m, 100000);
  assert.equal(makePlace({ lat: 0, lon: 0, accuracy_m: -4 }).accuracy_m, 0);
  assert.equal('name' in makePlace({ lat: 0, lon: 0, name: ' \u2060 ' }), false);
  assert.equal(Array.from(makePlace({ lat: 0, lon: 0, name: 'x'.repeat(200) }).name).length, 80);
  assert.equal(Array.from(makePlace({ lat: 0, lon: 0, note: 'y'.repeat(1500) }).note).length, 1000);
});

test('placeError: strict check of a received place', () => {
  assert.equal(placeError({ lat_e7: 1, lon_e7: 2, name: 'Bar Pepe', note: 'a\nb', accuracy_m: 5 }), null);
  assert.match(placeError({ lat_e7: 1.5, lon_e7: 2 }), /lat_e7/);
  assert.match(placeError({ lat_e7: '1', lon_e7: 2 }), /lat_e7/);
  assert.match(placeError({ lat_e7: 900000001, lon_e7: 2 }), /lat_e7/);
  assert.match(placeError({ lat_e7: 1, lon_e7: 1800000001 }), /lon_e7/);
  assert.match(placeError({ lat_e7: 1, lon_e7: 2, alt: 3 }), /unknown key/);
  assert.match(placeError({ lat_e7: 1, lon_e7: 2, name: 'a\u202Eb' }), /name/);
  assert.match(placeError({ lat_e7: 1, lon_e7: 2, note: 'n'.repeat(1001) }), /note/);
  assert.match(placeError({ lat_e7: 1, lon_e7: 2, name: 'line\nbreak' }), /name/);
  assert.match(placeError({ lat_e7: 1, lon_e7: 2, accuracy_m: 100001 }), /accuracy/);
  assert.match(placeError(null), /object/);
});

test('links: #p=lat_e7,lon_e7[,name] round trip', () => {
  const p = { lat_e7: 404165000, lon_e7: -37025600, name: 'Casa de la abuela, 2º' };
  const link = placeLink(p);
  assert.equal(link, 'https://map.elffuss.com/#p=404165000,-37025600,Casa%20de%20la%20abuela%2C%202%C2%BA');
  assert.deepEqual(parsePlaceFragment(new URL(link).hash), p);
  assert.deepEqual(parsePlaceFragment('#p=1,2'), { lat_e7: 1, lon_e7: 2 });
  assert.deepEqual(parsePlaceFragment('p=1,1800000000'), { lat_e7: 1, lon_e7: -1800000000 });
  assert.equal(parsePlaceFragment('#p=900000001,0'), null);
  assert.equal(parsePlaceFragment('#p=1.5,2'), null);
  assert.equal(parsePlaceFragment('#q=1,2'), null);
  assert.deepEqual(parsePlaceFragment('#p=1,2,%E0%A4%A'), { lat_e7: 1, lon_e7: 2 }); // bad escape: name dropped
  assert.equal(parsePlaceFragment('#p=1,2,' + encodeURIComponent('a\u202Eb')).name, 'ab');
  assert.equal(isPickFragment('#pick=1'), true);
  assert.equal(isPickFragment('#x=1&pick=1'), true);
  assert.equal(isPickFragment('#pick=0'), false);
});

test('distance and the Mercator edge', () => {
  const madrid = { lat_e7: 404165000, lon_e7: -37025600 };
  const rome = { lat_e7: 418919000, lon_e7: 125113000 };
  const d = distanceM(madrid, rome);
  assert.ok(d > 1355000 && d < 1375000, String(d));
  assert.equal(beyondMercator({ lat_e7: 860000000 }), true);
  assert.equal(beyondMercator({ lat_e7: 850000000 }), false);
});

test('shown text: invisible, bidi and controls; flags and emoji sequences stay', () => {
  assert.equal(cleanName('A\u00ADn\u2060a'), 'Ana');
  assert.equal(cleanName('\u202Bxy\u202C'), 'xy');
  assert.equal(cleanName('a\tb\nc'), 'a b c');
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
  assert.equal(cleanName(family), family);
  const scotland = '\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}';
  assert.equal(cleanName('Ir ' + scotland), 'Ir ' + scotland);
  assert.equal(cleanName('x\u{E0041}y'), 'xy'); // a lone tag character is invisible
  assert.equal(cleanName('Café'), 'Café'); // NFC
  assert.equal(cleanNote('a\r\n\r\n\r\n\r\nb'), 'a\n\nb');
  assert.equal(isShownText('Bar Pepe'), true);
  assert.equal(isShownText(' Bar'), false);
  assert.equal(isShownText(''), false);
  assert.equal(isShownText('a\nb'), false);
  assert.equal(isShownText('a\nb', { lines: true, max: 1000 }), true);
  assert.equal(looksLikeEmail('ana@example.com'), true);
  assert.equal(looksLikeEmail('Viaje a Roma'), false);
});
