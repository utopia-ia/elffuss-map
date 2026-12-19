// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// A small zip reader for KMZ: central directory, stored and deflated entries (DecompressionStream
// 'deflate-raw'). No ZIP64, no encryption. Every entry is capped, so a zip bomb stops early.

export const ENTRY_MAX = 64 * 1024 * 1024;

export class ZipError extends Error {}

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** Lists the entries of a zip: [{ name, method, csize, size, offset, encrypted }]. */
export function listZip(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const min = Math.max(0, b.length - 22 - 65535);
  let eocd = -1;
  for (let i = b.length - 22; i >= min; i--) {
    if (u32(b, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new ZipError('not a zip file');
  const count = u16(b, eocd + 10);
  const cdOffset = u32(b, eocd + 16);
  if (cdOffset === 0xffffffff || count === 0xffff) throw new ZipError('ZIP64 is not supported');
  const entries = [];
  let p = cdOffset;
  const dec = new TextDecoder();
  for (let k = 0; k < count; k++) {
    if (p + 46 > b.length || u32(b, p) !== 0x02014b50) throw new ZipError('bad central directory');
    const flags = u16(b, p + 8);
    const method = u16(b, p + 10);
    const csize = u32(b, p + 20);
    const size = u32(b, p + 24);
    const nlen = u16(b, p + 28), xlen = u16(b, p + 30), clen = u16(b, p + 32);
    const offset = u32(b, p + 42);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
    entries.push({ name, method, csize, size, offset, encrypted: !!(flags & 1) });
    p += 46 + nlen + xlen + clen;
  }
  return entries;
}

async function inflateRaw(data, limit) {
  const ds = new DecompressionStream('deflate-raw');
  const reader = new Blob([data]).stream().pipeThrough(ds).getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) { await reader.cancel(); throw new ZipError('entry too large'); }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/** Reads one entry's bytes. */
export async function readEntry(bytes, entry, limit = ENTRY_MAX) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (entry.encrypted) throw new ZipError('encrypted entries are not supported');
  if (entry.size > limit) throw new ZipError('entry too large');
  const p = entry.offset;
  if (u32(b, p) !== 0x04034b50) throw new ZipError('bad local header');
  const start = p + 30 + u16(b, p + 26) + u16(b, p + 28);
  const data = b.subarray(start, start + entry.csize);
  if (data.length !== entry.csize) throw new ZipError('truncated entry');
  if (entry.method === 0) return data.slice();
  if (entry.method === 8) return inflateRaw(data, limit);
  throw new ZipError(`compression method ${entry.method} is not supported`);
}

/** The KML inside a KMZ (doc.kml first, else the first .kml), and how many pictures it carries. */
export async function kmlFromKmz(bytes) {
  const entries = listZip(bytes);
  const kmls = entries.filter((e) => /\.kml$/i.test(e.name) && !e.name.startsWith('__MACOSX/'));
  const main = kmls.find((e) => /(^|\/)doc\.kml$/i.test(e.name)) || kmls[0];
  if (!main) throw new ZipError('no KML inside');
  const images = entries.filter((e) => /\.(jpe?g|png|gif|webp|heic)$/i.test(e.name)).length;
  const text = new TextDecoder().decode(await readEntry(bytes, main));
  return { text, images };
}
