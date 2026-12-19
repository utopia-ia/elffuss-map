// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// End-to-end harness: a local tile server (`pmtiles serve` over small extracts), the dev server
// (which sends the production headers of deploy/headers.txt), a «calendar» page on another origin
// for the picker, and the browsers (Chromium and WebKit, headless, one at a time).
//
// Environment:
//   PLAYWRIGHT_MODULE  path to playwright's index.mjs (dynamic import)
//   PMTILES_BIN        the pmtiles CLI
//   TILES_DIR          a directory with dev.pmtiles (central Madrid and Rome, z0-14) and world.pmtiles (z0-5)
//   BROWSERS           comma list (default chromium,webkit); WIDTHS (default 390,1280)

import { spawn } from 'node:child_process';
import http from 'node:http';
import { createServer as netServer } from 'node:net';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';

export const BROWSERS = (process.env.BROWSERS || 'chromium,webkit').split(',').filter(Boolean);
export const WIDTHS = (process.env.WIDTHS || '390,1280').split(',').map(Number);

async function freePort() {
  return new Promise((resolve) => {
    const s = netServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

async function waitFor(url, ms = 15000) {
  const t0 = Date.now();
  for (;;) {
    try { const r = await fetch(url); if (r.status < 500) return; } catch { /* not yet */ }
    if (Date.now() - t0 > ms) throw new Error(`timeout waiting for ${url}`);
    await new Promise((r) => setTimeout(r, 150));
  }
}

export async function startServers() {
  const bin = process.env.PMTILES_BIN, dir = process.env.TILES_DIR;
  if (!bin || !existsSync(bin) || !dir || !existsSync(join(dir, 'dev.pmtiles'))) throw new Error('set PMTILES_BIN and TILES_DIR (with dev.pmtiles and world.pmtiles)');
  const tilePort = await freePort();
  const tiles = spawn(bin, ['serve', dir, '--port', String(tilePort), '--interface', '127.0.0.1', '-q'], { stdio: 'ignore' });
  await waitFor(`http://127.0.0.1:${tilePort}/`);

  // The «calendar»: another origin (localhost instead of 127.0.0.1) that frames or opens the picker.
  const calendar = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const target = url.searchParams.get('src') || '';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(url.pathname === '/frame.html'
      ? `<!doctype html><title>calendar</title><iframe id="f" src="${target}" width="390" height="700"></iframe>`
      : '<!doctype html><title>calendar</title><p>calendar</p>');
  });
  const calPort = await freePort();
  await new Promise((r) => calendar.listen(calPort, '127.0.0.1', r));
  const other = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(url.pathname === '/frame.html' ? `<!doctype html><title>other</title><iframe id="f" src="${url.searchParams.get('src')}" width="390" height="700"></iframe>` : '<!doctype html><title>other</title>');
  });
  const otherPort = await freePort();
  await new Promise((r) => other.listen(otherPort, '127.0.0.1', r));

  const appPort = await freePort();
  process.env.TILES = `http://127.0.0.1:${tilePort}`;
  process.env.NAMES = 'dev,world';
  process.env.PICK_PARENT = `http://localhost:${calPort}`;
  const { createServer } = await import('../../tools/dev-server.mjs');
  const app = createServer();
  await new Promise((r) => app.listen(appPort, '127.0.0.1', r));
  return {
    /** A second app server of its own (another origin), for a test that takes it down. */
    async extraApp() {
      const port = await freePort();
      const server = createServer();
      await new Promise((r) => server.listen(port, '127.0.0.1', r));
      return { base: `http://127.0.0.1:${port}/`, origin: `http://127.0.0.1:${port}`, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
    },
    base: `http://127.0.0.1:${appPort}/`,
    origin: `http://127.0.0.1:${appPort}`,
    calendar: `http://localhost:${calPort}`,
    other: `http://localhost:${otherPort}`,
    async stop() {
      tiles.kill();
      await new Promise((r) => app.close(r));
      await new Promise((r) => calendar.close(r));
      await new Promise((r) => other.close(r));
    },
  };
}

let pw = null;
export async function playwright() {
  if (!pw) pw = await import(process.env.PLAYWRIGHT_MODULE);
  return pw;
}

export function axePath() {
  return process.env.AXE_PATH || join(dirname(dirname(process.env.PLAYWRIGHT_MODULE)), 'axe-core', 'axe.min.js');
}

export async function launch(name) {
  const p = await playwright();
  // Headless WebGL: Chromium draws with SwiftShader (software); WebKit uses its own.
  const args = name === 'chromium' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : [];
  return p[name].launch({ headless: true, args });
}

/**
 * A fresh context and page at `width`, with instrumentation: CSP violations, geolocation calls,
 * console errors, every request's origin (page and, where the browser reports them, workers).
 */
export async function openApp(browser, srv, { width, path = '', geolocation, grant = false, locale = 'es-ES', test = {}, serviceWorkers = 'allow' } = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height: width < 600 ? 844 : 800 }, locale, serviceWorkers,
    ...(geolocation ? { geolocation } : {}),
  });
  if (grant) await ctx.grantPermissions(['geolocation'], { origin: srv.origin });
  await ctx.addInitScript((t) => {
    window.ELFFUSS_MAP_TEST = t;
    window.__violations = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
    window.__geo = [];
    const g = navigator.geolocation;
    if (g) {
      const get = g.getCurrentPosition.bind(g);
      const watch = g.watchPosition.bind(g);
      g.getCurrentPosition = (...a) => { window.__geo.push('getCurrentPosition'); return get(...a); };
      g.watchPosition = (...a) => { window.__geo.push('watchPosition'); return watch(...a); };
    }
    if (navigator.permissions) {
      const q = navigator.permissions.query.bind(navigator.permissions);
      navigator.permissions.query = (d) => { window.__geo.push(`permissions.query:${d && d.name}`); return q(d); };
    }
  }, test);
  const page = await ctx.newPage();
  const requests = [];
  const errors = [];
  ctx.on('request', (r) => requests.push(r.url()));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(srv.base + path);
  return { ctx, page, requests, errors };
}

/** Waits until the map has loaded and drawn what it needs. */
export async function mapReady(page, ms = 45000) {
  await page.waitForFunction(() => window.__elffussMap && window.__elffussMap.map && window.__elffussMap.map.map, null, { timeout: ms });
  await idle(page, ms);
}

export async function idle(page, ms = 45000) {
  await page.evaluate((ms) => new Promise((resolve, reject) => {
    const m = window.__elffussMap.map.map;
    const t = setTimeout(() => reject(new Error('map not idle')), ms);
    const done = () => { clearTimeout(t); setTimeout(resolve, 150); };
    if (m.loaded() && m.areTilesLoaded() && !m.isMoving()) done(); else m.once('idle', done);
  }), ms);
}

export async function jump(page, lng, lat, zoom) {
  await page.evaluate(([lng, lat, zoom]) => window.__elffussMap.map.map.jumpTo({ center: [lng, lat], zoom }), [lng, lat, zoom]);
  await idle(page);
}

/** The places as the app holds them. */
export function places(page) {
  return page.evaluate(() => window.__elffussMap.model.placeArray().map((p) => ({ pid: p.pid, name: p.name, note: p.note, lat_e7: p.lat_e7, lon_e7: p.lon_e7, lists: p.lists, accuracy_m: p.accuracy_m ?? null, icon: p.icon })));
}

export function lists(page) {
  return page.evaluate(() => window.__elffussMap.model.listArray().map((l) => ({ id: l.id, name: l.name, icon: l.icon, kind: l.kind })));
}

/** Waits until the map has drawn the pin of `pid` (the GeoJSON update is asynchronous). */
export async function pinDrawn(page, pid, ms = 15000) {
  await page.waitForFunction((pid) => window.__elffussMap.map.map.queryRenderedFeatures({ layers: ['pins'] }).some((f) => f.properties.pid === pid), pid, { timeout: ms });
}

/** Pins the map has drawn (by pid). */
export function drawnPins(page) {
  return page.evaluate(() => [...new Set(window.__elffussMap.map.map.queryRenderedFeatures({ layers: ['pins'] }).map((f) => f.properties.pid))]);
}

export async function axe(page) {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(axePath(), 'utf8');
  await page.evaluate(src); // evaluated by the test driver, not as a page script
  return page.evaluate(async () => {
    const r = await window.axe.run(document, { resultTypes: ['violations'], rules: { region: { enabled: false } } });
    return r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
  });
}
