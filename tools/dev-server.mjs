#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Local server for development and tests. Serves the app with the production headers of
// deploy/headers.txt and answers /t/{z}/{x}/{y}.mvt like the real site, from one or more local
// `pmtiles serve` archives (the first that has the tile wins). Missing glyph ranges get an empty
// file, as nginx does with try_files.
//
//   node tools/dev-server.mjs [--port 8765] [--tiles http://127.0.0.1:8766] [--names dev,world]
//                             [--pick-parent http://127.0.0.1:9000]
//
// Nothing here is used in production.

import http from 'node:http';
import { readFileSync, statSync, createReadStream } from 'node:fs';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : process.env[name.toUpperCase().replace(/-/g, '_')] ?? def;
}

const PORT = Number(arg('port', 8765));
const HOST = arg('host', '127.0.0.1');
const TILES = arg('tiles', 'http://127.0.0.1:8766');
const NAMES = arg('names', 'dev,world').split(',').filter(Boolean);
const PICK_PARENT = arg('pick-parent', '');

/** Parses deploy/headers.txt into [{ match, headers }]. */
export function parseHeaders(text) {
  const blocks = [];
  let cur = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^\[(.+)\]$/.exec(line);
    if (m) { cur = { match: m[1], headers: [] }; blocks.push(cur); continue; }
    const i = line.indexOf(':');
    if (!cur || i < 0) throw new Error(`headers.txt: bad line: ${line}`);
    cur.headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
  }
  return blocks;
}

export function headersFor(blocks, path) {
  const out = new Map();
  for (const b of blocks) {
    const ok = b.match === '*' || b.match === path || (b.match.endsWith('/*') && path.startsWith(b.match.slice(0, -1)));
    if (ok) for (const [k, v] of b.headers) out.set(k.toLowerCase(), [k, v]);
  }
  return [...out.values()];
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.pbf': 'application/x-protobuf',
  '.gz': 'application/gzip', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
};

// Only what the site serves: never the tests, tools, deploy or git files.
const PUBLIC = /^\/(index\.html|pick\.html|app\.css|sw\.js|manifest\.webmanifest|src\/.+|vendor\/.+|fonts\/.+|sprite\/.+|map\/style\.json|data\/towns-\d{8}\.json\.gz|icons\/.+)$/;

function send(res, status, headers, body) {
  res.writeHead(status, headers);
  res.end(body);
}

async function tile(path, res, base) {
  for (const name of NAMES) {
    try {
      const up = await fetch(`${TILES}/${name}${path.slice(2)}`);
      if (up.status === 200) {
        const buf = Buffer.from(await up.arrayBuffer());
        const h = { ...base, 'Content-Type': 'application/vnd.mapbox-vector-tile' };
        // fetch() already inflated the body; send it plain.
        return send(res, 200, h, buf);
      }
    } catch { /* upstream down: try the next */ }
  }
  return send(res, 204, base, '');
}

export function createServer() {
  const blocks = parseHeaders(readFileSync(join(root, 'deploy/headers.txt'), 'utf8'));
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    let path = decodeURIComponent(url.pathname);
    if (path === '/') path = '/index.html';
    const base = {};
    for (const [k, v0] of headersFor(blocks, path)) {
      let v = v0;
      if (PICK_PARENT && path === '/pick.html' && k.toLowerCase() === 'content-security-policy') {
        v = v.replace('frame-ancestors https://calendar.elffuss.com', `frame-ancestors ${PICK_PARENT}`);
      }
      if (k.toLowerCase() === 'strict-transport-security') continue; // plain http here
      base[k] = v;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, base, '');
    if (/^\/t\/\d+\/\d+\/\d+\.mvt$/.test(path)) return tile(path, res, base);
    if (!PUBLIC.test(path)) return send(res, 404, { ...base, 'Content-Type': 'text/plain' }, 'Not found');
    const file = normalize(join(root, path));
    if (!file.startsWith(root + '/')) return send(res, 404, base, '');
    let st;
    try { st = statSync(file); } catch { st = null; }
    if (!st || !st.isFile()) {
      if (/^\/fonts\/[^/]+\/\d+-\d+\.pbf$/.test(path)) return send(res, 200, { ...base, 'Content-Type': TYPES['.pbf'] }, '');
      return send(res, 404, { ...base, 'Content-Type': 'text/plain' }, 'Not found');
    }
    res.writeHead(200, { ...base, 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createServer().listen(PORT, HOST, () => console.log(`Elffuss Map on http://${HOST}:${PORT}/ (tiles from ${TILES}: ${NAMES.join(', ')})`));
}
