// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Step 0, story by story, in Chromium and WebKit at 390 and 1280 px, against the dev server with
// the production headers. Run: node tests/e2e/run.mjs (see harness.mjs for the environment).

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BROWSERS, WIDTHS, axe, jump, launch, lists, mapReady, openApp, pinDrawn, places, startServers } from './harness.mjs';

const fixture = (name) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
const MADRID = [-3.7038, 40.4168];

let srv;
before(async () => { srv = await startServers(); });
after(async () => { await srv.stop(); });

function onlyOwnOrigin(requests) {
  const others = requests.filter((u) => !u.startsWith(srv.origin + '/') && !u.startsWith('data:') && !u.startsWith('blob:'));
  assert.deepEqual(others, [], 'requests to another origin');
}

async function seed(page, items) {
  return page.evaluate(async (items) => {
    const m = window.__elffussMap.model;
    const ids = Object.fromEntries(m.listArray().map((l) => [l.kind, l.id]));
    const out = [];
    for (const [name, lat_e7, lon_e7, kinds, note = ''] of items) out.push(await m.savePlace({ name, lat_e7, lon_e7, note }, kinds.map((k) => ids[k])));
    return out;
  }, items);
}

async function clean(page, errors) {
  const v = await page.evaluate(() => window.__violations);
  assert.deepEqual(v, [], 'CSP violations');
  assert.deepEqual(errors.filter((e) => !/WebGL|GPU stall|Failed to load resource: the server responded with a status of 204/.test(e)), [], 'page errors');
}

for (const browserName of BROWSERS) {
  for (const width of WIDTHS) {
    const wide = width >= 900;
    describe(`${browserName} ${width}px`, () => {
      let browser;
      before(async () => { browser = await launch(browserName); });
      after(async () => { await browser.close(); });

      it('US-1: the world map loads from our own origin, with «© OpenStreetMap», and nothing asks for the location', async () => {
        const { ctx, page, requests, errors } = await openApp(browser, srv, { width });
        try {
          await mapReady(page);
          await assert.doesNotReject(page.getByRole('button', { name: '© OpenStreetMap' }).waitFor({ state: 'visible' }));
          const box = await page.getByRole('button', { name: '© OpenStreetMap' }).boundingBox();
          assert.ok(box.x + box.width <= width && box.y + box.height <= (width < 600 ? 844 : 800), 'attribution inside the viewport');
          await jump(page, ...MADRID, 14);
          const roads = await page.evaluate(() => window.__elffussMap.map.map.queryRenderedFeatures().filter((f) => f.sourceLayer === 'roads').length);
          assert.ok(roads > 0, 'basemap tiles drawn');
          assert.deepEqual(await page.evaluate(() => window.__geo), [], 'no geolocation or permission call on load');
          assert.ok(requests.some((u) => /\/t\/\d+\/\d+\/\d+\.mvt$/.test(u)), 'tiles requested');
          assert.ok(requests.some((u) => u.includes('/vendor/maplibre-gl-6.23.0/maplibre-gl-worker.mjs')), 'MapLibre worker from our origin');
          onlyOwnOrigin(requests);
          await clean(page, errors);
          assert.deepEqual(await axe(page), [], 'axe');
        } finally { await ctx.close(); }
      });

      it('US-1: «Dónde estoy» with permission: read once after the tap, circle and accuracy, then saved in two taps', async () => {
        const { ctx, page, errors } = await openApp(browser, srv, { width, grant: true, geolocation: { latitude: 40.4253, longitude: -3.7065, accuracy: 12 } });
        try {
          await mapReady(page);
          assert.deepEqual(await page.evaluate(() => window.__geo), []);
          await page.getByRole('button', { name: 'Dónde estoy' }).click();
          await page.getByRole('dialog', { name: 'Estás aquí' }).waitFor();
          await page.getByText('Precisión: 12 m').waitFor();
          const geo = await page.evaluate(() => window.__geo);
          assert.deepEqual(geo.filter((g) => !g.startsWith('permissions')), ['getCurrentPosition']);
          const me = await page.evaluate(async () => (await window.__elffussMap.map.map.getSource('me').getData()).features.map((f) => f.geometry.type));
          assert.deepEqual(me.sort(), ['Point', 'Polygon']);
          await page.getByRole('button', { name: 'Guardar este sitio' }).click(); // tap 1
          await page.getByRole('dialog', { name: 'Guardar sitio' }).waitFor();
          await page.getByText('Precisión: 12 m').waitFor();
          await page.getByRole('button', { name: 'Guardar', exact: true }).click(); // tap 2
          await page.waitForFunction(() => window.__elffussMap.model.places.size === 1);
          await page.getByRole('button', { name: 'Cómo llegar' }).waitFor(); // the new place's card
          const ps = await places(page);
          assert.equal(ps.length, 1);
          assert.deepEqual([ps[0].lat_e7, ps[0].lon_e7, ps[0].accuracy_m], [404253000, -37065000, 12]);
          assert.ok(!(await page.evaluate(() => window.__geo)).includes('watchPosition'), 'never watchPosition');
          await clean(page, errors);
        } finally { await ctx.close(); }
      });

      it('US-1: without permission, the sheet comes first; the browser is asked only after «Continuar»; denied explains how', async () => {
        const { ctx, page, errors } = await openApp(browser, srv, { width });
        try {
          await mapReady(page);
          await page.getByRole('button', { name: 'Dónde estoy' }).click();
          await page.getByRole('dialog', { name: 'Usar tu ubicación' }).waitFor();
          assert.ok(!(await page.evaluate(() => window.__geo)).includes('getCurrentPosition'), 'nothing read before «Continuar»');
          await page.getByRole('button', { name: 'Ahora no' }).click();
          assert.ok(!(await page.evaluate(() => window.__geo)).includes('getCurrentPosition'), 'nothing read after «Ahora no»');
          await page.getByRole('button', { name: 'Dónde estoy' }).click();
          await page.getByRole('button', { name: 'Continuar' }).click();
          await page.getByRole('dialog', { name: 'Tu navegador no deja usar tu ubicación' }).waitFor({ timeout: 25000 });
          await page.getByText(/activa «Ubicación»/).waitFor();
          assert.deepEqual((await page.evaluate(() => window.__geo)).filter((g) => !g.startsWith('permissions')), ['getCurrentPosition']);
          await page.getByRole('button', { name: 'Entendido' }).click();
          await page.getByRole('button', { name: 'Guardar un sitio' }).click(); // the rest works
          await page.getByRole('dialog', { name: 'Guardar sitio' }).waitFor();
          await clean(page, errors);
        } finally { await ctx.close(); }
      });

      it('US-1: a coarse location says «Ubicación aproximada»', async () => {
        const { ctx, page } = await openApp(browser, srv, { width, grant: true, geolocation: { latitude: 40.42, longitude: -3.7, accuracy: 3000 } });
        try {
          await mapReady(page);
          await page.getByRole('button', { name: 'Dónde estoy' }).click();
          await page.getByRole('dialog', { name: 'Ubicación aproximada' }).waitFor();
          await page.getByText(/unos 3 km/).waitFor();
        } finally { await ctx.close(); }
      });

      it('US-2: save with «+» (name from the map), card, edit, move, delete with «Deshacer»', async () => {
        const { ctx, page, requests, errors } = await openApp(browser, srv, { width, test: { undoMs: 2500 } });
        try {
          await mapReady(page);
          await jump(page, -3.70225, 40.42614, 17);
          await page.getByRole('button', { name: 'Guardar un sitio' }).click();
          const dlg = page.getByRole('dialog', { name: 'Guardar sitio' });
          await dlg.waitFor();
          const suggested = await dlg.getByLabel('Nombre').inputValue();
          assert.ok(suggested.length > 0, 'a name suggested by the map');
          await dlg.getByText('Sugerido por el mapa').waitFor();
          await dlg.getByLabel('Nombre').fill('Casa de prueba');
          await dlg.getByLabel('Nota').fill('Portal 3\nsegundo');
          await dlg.getByText('Quiero ir').click();
          await page.getByRole('button', { name: 'Guardar', exact: true }).click();
          await page.getByRole('heading', { name: 'Casa de prueba' }).waitFor();
          let ps = await places(page);
          assert.equal(ps.length, 1);
          assert.equal(ps[0].note, 'Portal 3\nsegundo');
          assert.equal(ps[0].lists.length, 2, 'Favoritos and Quiero ir');
          const docs = await page.evaluate(() => [...window.__elffussMap.model.docs.values()].filter((d) => d.id !== '_meta').map((d) => d.f.pid.v));
          assert.deepEqual(docs, [ps[0].pid, ps[0].pid], 'one document per list, same pid');
          await pinDrawn(page, ps[0].pid);
          await page.locator('.meta-l', { hasText: 'En Favoritos y Quiero ir' }).waitFor();
          // Edit.
          await page.getByRole('button', { name: 'Editar' }).click();
          await page.getByRole('dialog', { name: 'Editar sitio' }).getByLabel('Nombre').fill('Casa de la prueba');
          await page.getByRole('button', { name: 'Guardar', exact: true }).click();
          await page.getByRole('heading', { name: 'Casa de la prueba', exact: true }).waitFor();
          // Move with the keyboard: the pin takes the focus, arrows move it.
          const before = (await places(page))[0];
          await page.getByRole('button', { name: 'Mover' }).click();
          await page.getByRole('dialog', { name: /Mover/ }).waitFor();
          await page.getByRole('button', { name: /Marca de «Casa de la prueba»/ }).focus();
          for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
          await page.getByRole('button', { name: 'Guardar aquí' }).click();
          await page.getByRole('heading', { name: 'Casa de la prueba', exact: true }).waitFor();
          await page.waitForFunction((lon) => [...window.__elffussMap.model.places.values()][0].lon_e7 !== lon, before.lon_e7);
          const moved = (await places(page))[0];
          assert.ok(moved.lon_e7 > before.lon_e7, 'moved east');
          assert.equal(moved.accuracy_m, null);
          // Delete, undo, delete for good.
          await page.getByRole('button', { name: 'Borrar' }).click();
          await page.getByRole('dialog', { name: '¿Borrar «Casa de la prueba»?' }).waitFor();
          await page.getByRole('button', { name: 'Borrar' }).click();
          await page.getByRole('button', { name: 'Deshacer' }).click();
          await page.waitForFunction(() => window.__elffussMap.model.places.size === 1);
          ps = await places(page);
          assert.equal(ps.length, 1);
          assert.equal(ps[0].name, 'Casa de la prueba');
          await page.getByRole('dialog').waitFor({ state: 'detached' }).catch(() => {});
          await page.evaluate((pid) => window.__elffussMap.openPlace(pid), ps[0].pid);
          await page.getByRole('button', { name: 'Borrar' }).click();
          await page.getByRole('button', { name: 'Borrar' }).click();
          await page.getByRole('button', { name: 'Deshacer' }).waitFor();
          await page.getByRole('button', { name: 'Deshacer' }).waitFor({ state: 'detached', timeout: 6000 });
          await page.waitForTimeout(300);
          assert.equal((await places(page)).length, 0, 'deleted for good once «Deshacer» is gone');
          onlyOwnOrigin(requests);
          await clean(page, errors);
        } finally { await ctx.close(); }
      });

      it('US-2: right click on the map opens the save sheet at that point', async () => {
        const { ctx, page } = await openApp(browser, srv, { width });
        try {
          await mapReady(page);
          await jump(page, ...MADRID, 15);
          const box = await page.locator('#map').boundingBox();
          await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.5, { button: 'right' });
          await page.getByRole('dialog', { name: 'Guardar sitio' }).waitFor();
          const draft = await page.evaluate(() => window.__elffussMap.state.draft);
          assert.ok(Number.isInteger(draft.lat_e7) && Number.isInteger(draft.lon_e7));
          await page.keyboard.press('Escape');
          await page.getByRole('dialog').waitFor({ state: 'detached' });
          assert.equal(await page.evaluate(() => window.__elffussMap.state.draft), null, 'closing drops the draft');
        } finally { await ctx.close(); }
      });

      it('US-3: lists — defaults, a new list, a place in several lists, sorting, the map filtered to one list', async () => {
        const { ctx, page, errors } = await openApp(browser, srv, { width });
        try {
          await mapReady(page);
          assert.deepEqual((await lists(page)).map((l) => [l.name, l.kind]), [['Favoritos', 'favorites'], ['Quiero ir', 'want']]);
          await seed(page, [['Zeta', 404170000, -37040000, ['favorites']], ['Alfa', 404300000, -37200000, ['favorites', 'want']]]);
          if (!wide) await page.getByRole('button', { name: 'Listas' }).last().click();
          await page.getByRole('button', { name: 'Nueva lista' }).click();
          const dlg = page.getByRole('dialog', { name: 'Nueva lista' });
          await dlg.getByLabel('Nombre').fill('Viaje a Roma');
          await dlg.getByRole('radio', { name: 'avión' }).click();
          await page.getByRole('button', { name: 'Crear' }).click();
          await page.getByRole('heading', { name: 'Viaje a Roma', level: 1 }).waitFor();
          const ls = await lists(page);
          assert.deepEqual(ls.map((l) => [l.name, l.icon]), [['Favoritos', 'star'], ['Quiero ir', 'flag'], ['Viaje a Roma', 'plane']]);
          await page.getByText('Aún no hay sitios en esta lista').waitFor();
          // Favoritos sorted by distance from the map centre, then by name.
          await page.getByRole('button', { name: 'Listas', exact: true }).first().click();
          await page.locator('#side').getByRole('button', { name: /^Favoritos/ }).click();
          await jump(page, -3.704, 40.417, 15);
          const rows = () => page.locator('.prow b').allTextContents();
          await page.getByRole('button', { name: 'Por distancia' }).click();
          assert.deepEqual(await rows(), ['Zeta', 'Alfa']);
          await page.getByRole('button', { name: 'Por nombre' }).click();
          assert.deepEqual(await rows(), ['Alfa', 'Zeta']);
          // The map shows only that list.
          const want = ls.find((l) => l.kind === 'want').id;
          await page.evaluate((id) => window.__elffussMap.setFilter(id), want);
          const src = await page.evaluate(async () => (await window.__elffussMap.map.map.getSource('places').getData()).features.map((f) => f.properties.name));
          assert.deepEqual(src, ['Alfa']);
          if (!wide) {
            await page.getByRole('button', { name: 'Mapa', exact: true }).click();
            await page.getByRole('button', { name: 'Todos' }).click();
            assert.equal(await page.evaluate(() => window.__elffussMap.state.filter), null);
            await page.getByRole('button', { name: 'Quiero ir' }).click();
            assert.equal(await page.evaluate(() => window.__elffussMap.state.filter), want);
          }
          await clean(page, errors);
          assert.deepEqual(await axe(page), [], 'axe');
        } finally { await ctx.close(); }
      });

      it('US-4: search finds saved places by note on the device, and towns of the world from our index', async () => {
        const { ctx, page, requests, errors } = await openApp(browser, srv, { width });
        try {
          await mapReady(page);
          await seed(page, [['Dra. Prueba', 404300000, -36990000, ['favorites'], 'Consulta los martes']]);
          const box = page.getByRole('combobox');
          await box.fill('martes');
          await page.getByRole('option', { name: /Dra\. Prueba/ }).waitFor();
          await box.fill('toledo');
          await page.getByRole('option', { name: /Toledo.*Castilla-La Mancha/ }).waitFor({ timeout: 30000 });
          const towns = await page.getByRole('option').allTextContents();
          assert.match(towns[0], /Toledo/);
          assert.ok(requests.some((u) => /\/data\/towns-\d{8}\.json\.gz$/.test(u)), 'index loaded on the first search');
          await box.press('ArrowDown');
          await box.press('Enter');
          await page.getByRole('dialog', { name: 'Toledo' }).waitFor();
          await page.getByRole('button', { name: 'Guardar este sitio' }).click();
          assert.equal(await page.getByRole('dialog', { name: 'Guardar sitio' }).getByLabel('Nombre').inputValue(), 'Toledo');
          onlyOwnOrigin(requests);
          await clean(page, errors);
        } finally { await ctx.close(); }
      });

      it('US-8: import Takeout «Saved Places.json» with its summary; export GeoJSON and GPX', async () => {
        const { ctx, page, errors } = await openApp(browser, srv, { width });
        try {
          await mapReady(page);
          if (!wide) await page.getByRole('button', { name: 'Listas' }).last().click();
          await page.getByRole('button', { name: /Traer sitios de otro mapa/ }).click();
          const chooser = page.waitForEvent('filechooser');
          await page.getByRole('button', { name: 'Elegir fichero' }).click();
          await (await chooser).setFiles(fixture('Saved Places.json'));
          const dlg = page.getByRole('dialog', { name: 'Traer sitios de otro mapa' });
          await dlg.getByText('5 sitios', { exact: true }).waitFor();
          await dlg.getByText('1 sin coordenadas', { exact: true }).waitFor();
          await dlg.getByText(/se guarda solo en este aparato/).waitFor();
          await page.getByRole('button', { name: 'Importar 5 sitios' }).click();
          await page.getByRole('heading', { name: 'Saved Places', level: 1 }).waitFor();
          const ps = await places(page);
          assert.deepEqual(ps.map((p) => p.name).sort(), ['Café de la Prueba', 'Librería Inventada', 'Punto Medio Imaginario', 'Trattoria Ficticia', '架空の喫茶店'].sort());
          // Export the list.
          await page.getByRole('button', { name: 'Opciones de la lista' }).click();
          await page.getByRole('button', { name: 'Exportar esta lista' }).click();
          let dl = page.waitForEvent('download');
          await page.getByRole('button', { name: /GeoJSON/ }).click();
          const gj = JSON.parse(readFileSync(await (await dl).path(), 'utf8'));
          assert.equal(gj.features.length, 5);
          assert.equal(gj.elffuss_map.lists[0].name, 'Saved Places');
          assert.ok(gj.features.some((f) => f.properties.location && f.properties.location.address), 'imported properties come back');
          await page.getByRole('button', { name: 'Opciones de la lista' }).click();
          await page.getByRole('button', { name: 'Exportar esta lista' }).click();
          dl = page.waitForEvent('download');
          await page.getByRole('button', { name: /GPX/ }).click();
          const gpx = readFileSync(await (await dl).path(), 'utf8');
          assert.equal((gpx.match(/<wpt /g) || []).length, 5);
          assert.ok(await page.evaluate(() => window.__elffussMap.store.kvGet('lastExport')), 'export remembered for «Haz una copia»');
          await clean(page, errors);
        } finally { await ctx.close(); }
      });

      it('US-8: a broken file says why, and imports nothing', async () => {
        const { ctx, page } = await openApp(browser, srv, { width });
        try {
          await mapReady(page);
          await page.evaluate(() => window.__elffussMap.importFlow());
          const chooser = page.waitForEvent('filechooser');
          await page.getByRole('button', { name: 'Elegir fichero' }).click();
          await (await chooser).setFiles(fixture('broken.json'));
          await page.getByText('El fichero está dañado o incompleto.').waitFor();
          assert.equal((await places(page)).length, 0);
        } finally { await ctx.close(); }
      });

      it('US-9: «Cómo llegar» warns first, then links with coordinates only', async () => {
        const { ctx, page } = await openApp(browser, srv, { width });
        try {
          await mapReady(page);
          const [pid] = await seed(page, [['Casa secreta', 404258000, -37050000, ['favorites']]]);
          await page.evaluate((pid) => window.__elffussMap.openPlace(pid), pid);
          await page.getByRole('button', { name: 'Cómo llegar' }).click();
          await page.getByText(/sabrá adónde vas/).waitFor();
          const apple = await page.getByRole('link', { name: 'Abrir en Mapas de Apple' }).getAttribute('href');
          const google = await page.getByRole('link', { name: 'Abrir en Google Maps' }).getAttribute('href');
          assert.equal(apple, 'https://maps.apple.com/?daddr=40.4258,-3.705');
          assert.equal(google, 'https://www.google.com/maps/dir/?api=1&destination=40.4258,-3.705');
          assert.equal(await page.getByRole('link', { name: 'Abrir en Google Maps' }).getAttribute('rel'), 'noopener noreferrer');
          for (const h of [apple, google]) assert.doesNotMatch(h, /Casa|secreta/);
        } finally { await ctx.close(); }
      });

      it('Languages: Spanish first, English second', async () => {
        const { ctx, page } = await openApp(browser, srv, { width, locale: 'en-GB' });
        try {
          await page.getByRole('combobox', { name: 'Search your places or the map' }).waitFor();
          assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
          await page.getByRole('button', { name: 'Where am I' }).waitFor();
          await page.evaluate(() => window.__elffussMap.openSettings());
          await page.getByRole('button', { name: 'Español' }).click();
          await page.waitForLoadState('load');
          await page.getByRole('combobox', { name: 'Buscar en tus sitios o en el mapa' }).waitFor();
          assert.equal(await page.evaluate(() => document.documentElement.lang), 'es');
        } finally { await ctx.close(); }
      });

      it('Links: #p=lat_e7,lon_e7,name opens the map there with the save sheet', async () => {
        const { ctx, page, errors } = await openApp(browser, srv, { width, path: '#p=418986108,124768000,Pante%C3%B3n' });
        try {
          await mapReady(page);
          const dlg = page.getByRole('dialog', { name: 'Guardar sitio' });
          await dlg.waitFor();
          assert.equal(await dlg.getByLabel('Nombre').inputValue(), 'Panteón');
          assert.deepEqual(await page.evaluate(() => [window.__elffussMap.state.draft.lat_e7, window.__elffussMap.state.draft.lon_e7]), [418986108, 124768000]);
          // The map is there, close up, and the place is on screen, not under the sheet.
          const at = await page.evaluate(() => {
            const m = window.__elffussMap.map.map;
            const box = m.getContainer().getBoundingClientRect();
            const pt = m.project([12.4768, 41.8986108]);
            return { zoom: m.getZoom(), x: box.left + pt.x, y: box.top + pt.y, box: [box.left, box.top, box.right, box.bottom] };
          });
          const sb = await dlg.boundingBox();
          at.sheet = [sb.x, sb.y, sb.x + sb.width, sb.y + sb.height];
          assert.ok(at.zoom >= 15, `zoom ${at.zoom}`);
          assert.ok(at.x > at.box[0] && at.x < at.box[2] && at.y > at.box[1] && at.y < at.box[3], `place on the map ${JSON.stringify(at)}`);
          const under = at.x > at.sheet[0] && at.x < at.sheet[2] && at.y > at.sheet[1] && at.y < at.sheet[3];
          assert.ok(!under, `place not under the sheet ${JSON.stringify(at)}`);
          assert.equal(await page.evaluate(() => location.hash), '');
          await page.getByRole('button', { name: 'Guardar', exact: true }).click();
          await page.getByRole('heading', { name: 'Panteón' }).waitFor();
          // The share link of a place carries the point and the name, not the note.
          await page.getByRole('button', { name: 'Compartir' }).click();
          assert.equal(await page.getByLabel('Enlace del sitio').inputValue(), 'https://map.elffuss.com/#p=418986108,124768000,Pante%C3%B3n');
          await clean(page, errors);
        } finally { await ctx.close(); }
      });

      it('Step 0: kept on this device — reload keeps places and the last view; first-run line', async () => {
        const { ctx, page } = await openApp(browser, srv, { width });
        try {
          await mapReady(page);
          await page.getByText('Se guarda en este aparato. Para llevarlo a otro, exporta e importa.').first().waitFor();
          await seed(page, [['Casa', 404258000, -37050000, ['favorites']]]);
          await jump(page, 12.4768, 41.8986, 13.5);
          await page.waitForTimeout(800);
          await page.reload();
          await mapReady(page);
          assert.equal((await places(page)).length, 1);
          const v = await page.evaluate(() => window.__elffussMap.map.view());
          assert.ok(Math.abs(v.lng - 12.4768) < 0.01 && Math.abs(v.lat - 41.8986) < 0.01 && Math.abs(v.zoom - 13.5) < 0.1, JSON.stringify(v));
          assert.ok(await page.evaluate(() => indexedDB.databases ? indexedDB.databases().then((d) => d.some((x) => x.name === 'elffuss-map')) : true));
        } finally { await ctx.close(); }
      });

      it('Offline after load: the app opens and the areas already seen still draw', async (t) => {
        // A server of its own, taken down after the first visit: no connection at all, whatever the
        // browser believes. In Chromium the context is also put offline.
        const own = await srv.extraApp();
        const { ctx, page, errors } = await openApp(browser, { ...srv, base: own.base, origin: own.origin }, { width });
        try {
          const sw = await page.evaluate(() => 'serviceWorker' in navigator);
          if (!sw) return t.skip('no service worker in this browser build');
          await mapReady(page);
          const controlled = await page.evaluate(async () => {
            await navigator.serviceWorker.ready;
            if (!navigator.serviceWorker.controller) await new Promise((r) => { navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }); setTimeout(r, 5000); });
            return !!navigator.serviceWorker.controller;
          });
          if (!controlled) return t.skip('the service worker does not control pages in this browser build');
          await jump(page, ...MADRID, 14);
          await page.waitForTimeout(1500); // let the tile cache write
          await own.close();
          if (browserName === 'chromium') await ctx.setOffline(true);
          await page.reload();
          await mapReady(page);
          const roads = await page.evaluate(() => window.__elffussMap.map.map.queryRenderedFeatures().filter((f) => f.sourceLayer === 'roads').length);
          assert.ok(roads > 0, 'cached tiles drawn offline');
          await jump(page, 2.17, 41.38, 14); // never seen: plain background, no error
          const seen = await page.evaluate(() => window.__elffussMap.map.map.queryRenderedFeatures().filter((f) => f.sourceLayer === 'roads').length);
          assert.equal(seen, 0);
          await page.getByText('Sin conexión: se ve lo que ya habías visto').waitFor();
          await clean(page, errors);
        } finally { await ctx.close(); await own.close().catch(() => {}); }
      });

      it('Picker: posts one place to the calendar only after «Elegir este sitio», and to no other origin', async () => {
        const ctx = await browser.newContext({ viewport: { width, height: 800 }, locale: 'es-ES' });
        try {
          await ctx.addInitScript((o) => { window.ELFFUSS_MAP_TEST = { calendarOrigin: o }; }, srv.calendar);
          const page = await ctx.newPage();
          await page.goto(`${srv.calendar}/frame.html?src=${encodeURIComponent(srv.base + 'pick.html#p=404168000,-37038000')}`);
          await page.evaluate(() => { window.__got = []; window.addEventListener('message', (e) => window.__got.push({ origin: e.origin, data: e.data })); });
          const frame = page.frameLocator('#f');
          await frame.getByRole('button', { name: 'Elegir este sitio' }).waitFor({ timeout: 45000 });
          const f = page.frames().find((x) => x.url().includes('/pick.html'));
          await f.waitForFunction(() => window.__elffussMap && window.__elffussMap.map, null, { timeout: 45000 });
          await page.waitForTimeout(1500);
          assert.deepEqual(await page.evaluate(() => window.__got), [], 'nothing before the tap');
          await frame.getByRole('textbox').fill('Sala de prueba');
          await frame.getByRole('button', { name: 'Elegir este sitio' }).click();
          await page.waitForFunction(() => window.__got.length > 0);
          const got = await page.evaluate(() => window.__got);
          assert.equal(got.length, 1);
          assert.equal(got[0].origin, srv.origin);
          // The calendar's receiver (elffuss-calendar src/model/place.js placeFromMessage) takes exactly this shape.
          assert.deepEqual(Object.keys(got[0].data).sort(), ['place', 'type']);
          assert.equal(got[0].data.type, 'place');
          const pl = got[0].data.place;
          assert.deepEqual(Object.keys(pl).sort(), ['lat_e7', 'lon_e7', 'name']);
          assert.ok(Number.isInteger(pl.lat_e7) && Number.isInteger(pl.lon_e7));
          assert.ok(Math.abs(pl.lat_e7 - 404168000) < 2000 && Math.abs(pl.lon_e7 + 37038000) < 2000, JSON.stringify(pl));
          assert.equal(pl.name, 'Sala de prueba');

          // Opened by a page of another origin: the place is posted to the calendar's origin only, so it gets nothing.
          const other = await ctx.newPage();
          await other.goto(`${srv.other}/`);
          await other.evaluate(() => { window.__got = []; window.addEventListener('message', (e) => window.__got.push(e.data)); });
          const [popup] = await Promise.all([other.waitForEvent('popup'), other.evaluate((u) => { window.open(u); }, srv.base + 'pick.html#p=404168000,-37038000')]);
          await popup.getByRole('button', { name: 'Elegir este sitio' }).waitFor({ timeout: 45000 });
          await popup.waitForFunction(() => window.__elffussMap && window.__elffussMap.map, null, { timeout: 45000 });
          await popup.getByRole('button', { name: 'Elegir este sitio' }).click();
          await other.waitForTimeout(1200);
          assert.deepEqual(await other.evaluate(() => window.__got), [], 'another origin receives nothing');

          // Framing: only the calendar may frame pick.html, and nobody may frame the app.
          const framed = await ctx.newPage();
          await framed.goto(`${srv.other}/frame.html?src=${encodeURIComponent(srv.base + 'pick.html')}`);
          await framed.waitForTimeout(2500);
          const inner = framed.frames().find((x) => x !== framed.mainFrame());
          const blocked = !inner || !(await inner.evaluate(() => !!document.querySelector('.pickbar')).catch(() => false));
          assert.ok(blocked, 'pick.html refused in a frame of another origin');
          const framedApp = await ctx.newPage();
          await framedApp.goto(`${srv.calendar}/frame.html?src=${encodeURIComponent(srv.base)}`);
          await framedApp.waitForTimeout(2500);
          const inner2 = framedApp.frames().find((x) => x !== framedApp.mainFrame());
          const blocked2 = !inner2 || !(await inner2.evaluate(() => !!document.querySelector('.tabs, .side')).catch(() => false));
          assert.ok(blocked2, 'the app itself is never framed');
        } finally { await ctx.close(); }
      });
    });
  }
}
