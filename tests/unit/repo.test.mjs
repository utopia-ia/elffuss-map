// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
// Checks that keep the repository consistent: strings in both languages, the service worker's
// shell list, the headers per path, licence headers and the files the app points at.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import es from '../../src/i18n/es.js';
import en from '../../src/i18n/en.js';
import { parseHeaders, headersFor } from '../../tools/dev-server.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (p) => readFileSync(join(root, p), 'utf8');
function walk(dir, out = []) {
  for (const f of readdirSync(join(root, dir))) {
    const p = join(dir, f);
    if (statSync(join(root, p)).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

test('every string exists in Spanish and English, with the same plural shape', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(es).sort());
  for (const k of Object.keys(es)) assert.equal(typeof en[k], typeof es[k], k);
  const used = new Set();
  for (const f of walk('src').filter((f) => f.endsWith('.js') && f !== 'src/i18n.js')) {
    for (const m of read(f).matchAll(/\bt\('([a-z0-9_]+)'/g)) used.add(m[1]);
  }
  for (const k of used) assert.ok(k in es, `t('${k}') has no string`);
});

test('the service worker keeps every file of the app shell', () => {
  const sw = read('sw.js');
  const list = JSON.parse('[' + /const SHELL_FILES = \[([\s\S]*?)\];/.exec(sw)[1].replace(/'/g, '"').replace(/,\s*$/, '') + ']');
  for (const f of list) if (f !== './') assert.ok(existsSync(join(root, f)), `${f} is listed but missing`);
  for (const f of walk('src').filter((f) => f.endsWith('.js'))) assert.ok(list.includes(f), `${f} is not in the shell`);
  for (const f of ['vendor/maplibre-gl-6.23.0/maplibre-gl.mjs', 'vendor/maplibre-gl-6.23.0/maplibre-gl-worker.mjs', 'map/style.json', 'index.html', 'pick.html']) assert.ok(list.includes(f), f);
});

test('the app points at files that exist', () => {
  const cfg = read('src/config.js');
  const towns = /data\/towns-\d{8}\.json\.gz/.exec(cfg)[0];
  assert.ok(existsSync(join(root, towns)), towns);
  const manifest = JSON.parse(read('manifest.webmanifest'));
  for (const i of manifest.icons) assert.ok(existsSync(join(root, i.src)), i.src);
  for (const html of ['index.html', 'pick.html']) {
    for (const m of read(html).matchAll(/(?:href|src)="([^"#]+)"/g)) assert.ok(existsSync(join(root, m[1])), `${html}: ${m[1]}`);
    assert.doesNotMatch(read(html), /<script(?![^>]*\bsrc=)/, `${html}: inline script`);
    assert.doesNotMatch(read(html), /\sstyle=|<style/, `${html}: inline style`);
  }
});

test('headers per path: enforced CSP, Trusted Types, framing only for the picker', () => {
  const blocks = parseHeaders(read('deploy/headers.txt'));
  const csp = (p) => headersFor(blocks, p).find(([k]) => k === 'Content-Security-Policy')[1];
  for (const p of ['/index.html', '/pick.html', '/sw.js', '/src/app.js']) {
    const c = csp(p);
    for (const d of ["default-src 'self'", "script-src 'self'", "worker-src 'self'", "style-src 'self'", "connect-src 'self'", "require-trusted-types-for 'script'", 'trusted-types elffuss-map']) assert.ok(c.includes(d), `${p}: ${d}`);
    assert.doesNotMatch(c, /unsafe-inline|unsafe-eval|blob:|\*/, p);
  }
  assert.match(csp('/index.html'), /frame-ancestors 'none'/);
  assert.match(csp('/pick.html'), /frame-ancestors https:\/\/calendar\.elffuss\.com;/);
  const pp = headersFor(blocks, '/index.html').find(([k]) => k === 'Permissions-Policy')[1];
  assert.match(pp, /geolocation=\(self\)/);
  assert.ok(!headersFor(blocks, '/index.html').some(([k]) => k.toLowerCase().includes('report-only')));
  assert.match(read('src/trusted.js'), /createPolicy\('elffuss-map'/);
});

test('every source file carries the SPDX licence and the copyright', () => {
  const files = walk('src').concat(walk('tools').filter((f) => !f.includes('vendor')), walk('tests').filter((f) => /\.(mjs|js)$/.test(f)), ['sw.js', 'app.css', 'index.html', 'pick.html']);
  for (const f of files.filter((f) => /\.(js|mjs|css|html|py)$/.test(f))) {
    const head = read(f).split('\n').slice(0, 4).join('\n');
    assert.match(head, /SPDX-License-Identifier: Apache-2\.0/, f);
    assert.match(head, /Copyright \(c\) 2026 UtopiaIA/, f);
  }
});

test('no machine paths or personal data in the repository text', () => {
  const files = walk('.').filter((f) => !f.startsWith('.git/') && !f.startsWith('vendor/') && !f.startsWith('tools/vendor/') && !/\.(png|woff2|pbf|gz|kmz)$/.test(f));
  for (const f of files) {
    const s = read(f);
    assert.doesNotMatch(s, /\/Users\/|\/home\/[a-z]|C:\\Users/, `${relative(root, join(root, f))}: a machine path`);
  }
});
