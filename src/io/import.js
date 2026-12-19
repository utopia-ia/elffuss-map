// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 UtopiaIA
//
// Reads a file someone chose (GeoJSON / Takeout JSON, KML, KMZ, GPX) by its first bytes, not only
// its name, and returns the importer's result. Throws ImportError with a reason the sheet can show.

import { importGeoJSON } from './geojson.js';
import { importGPX } from './gpx.js';
import { importKML } from './kml.js';
import { kmlFromKmz } from './zip.js';

export const FILE_MAX = 64 * 1024 * 1024;

export class ImportError extends Error {
  constructor(reason, cause) {
    super(reason);
    this.reason = reason; // 'too-big' | 'unknown' | 'broken' | 'empty'
    this.cause = cause;
  }
}

function sniff(bytes, name) {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return 'kmz';
  const head = new TextDecoder().decode(bytes.subarray(0, 2048)).replace(/^\uFEFF/, '').trimStart();
  if (head.startsWith('{') || head.startsWith('[')) return 'json';
  if (head.startsWith('<')) {
    if (/<gpx[\s>]/i.test(head)) return 'gpx';
    if (/<kml[\s>]/i.test(head)) return 'kml';
    if (/\.gpx$/i.test(name)) return 'gpx';
    return 'kml';
  }
  return 'unknown';
}

/** @param {Uint8Array|ArrayBuffer} input  @param {string} fileName */
export async function importBytes(input, fileName = '') {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length > FILE_MAX) throw new ImportError('too-big');
  if (!bytes.length) throw new ImportError('empty');
  const kind = sniff(bytes, fileName);
  let res;
  try {
    if (kind === 'kmz') {
      const { text, images } = await kmlFromKmz(bytes);
      res = importKML(text);
      res.format = 'kmz';
      res.dropped.images += images;
    } else if (kind === 'json') {
      res = importGeoJSON(new TextDecoder().decode(bytes));
    } else if (kind === 'gpx') {
      res = importGPX(new TextDecoder().decode(bytes));
    } else if (kind === 'kml') {
      res = importKML(new TextDecoder().decode(bytes));
    } else {
      throw new ImportError('unknown');
    }
  } catch (e) {
    if (e instanceof ImportError) throw e;
    throw new ImportError(kind === 'unknown' ? 'unknown' : 'broken', e);
  }
  if (!res.title) res.title = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  return res;
}
