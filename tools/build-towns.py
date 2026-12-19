#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
# Copyright (c) 2026 UtopiaIA
"""Build the compact towns index (data/towns-<YYYYMMDD>.json.gz) from GeoNames.

Inputs (downloaded once, CC BY 4.0, https://www.geonames.org/):
  cities1000.zip        https://download.geonames.org/export/dump/cities1000.zip
  admin1CodesASCII.txt  https://download.geonames.org/export/dump/admin1CodesASCII.txt

Usage: tools/build-towns.py <cities1000.zip> <admin1CodesASCII.txt> <out_dir> [--alt-min-pop N]

The index is columnar JSON, rows sorted by population (largest first):
  name, ascii ("" when equal to name), cc, a1 (admin1 code), pop, lat_e7, lon_e7,
  alt (Latin-script alternate names joined by "|", only for places with pop >= --alt-min-pop).
Coordinates are degrees x 10^7, rounded half away from zero (contracts/place.md).
"""
import gzip, io, json, sys, unicodedata, zipfile
from decimal import Decimal, ROUND_HALF_UP

# Spanish names of Spain's autonomous communities (GeoNames' admin1 names are English).
ES_ADMIN1_ES = {
    'ES.51': 'Andalucía', 'ES.52': 'Aragón', 'ES.34': 'Asturias', 'ES.07': 'Islas Baleares',
    'ES.53': 'Canarias', 'ES.39': 'Cantabria', 'ES.54': 'Castilla-La Mancha', 'ES.55': 'Castilla y León',
    'ES.56': 'Cataluña', 'ES.57': 'Extremadura', 'ES.58': 'Galicia', 'ES.27': 'La Rioja', 'ES.29': 'Madrid',
    'ES.31': 'Murcia', 'ES.32': 'Navarra', 'ES.59': 'País Vasco', 'ES.60': 'Comunidad Valenciana',
    'ES.CE': 'Ceuta', 'ES.ML': 'Melilla',
}


ALT_CAP = 48


def e7(text):
    # Exact decimal rounding, half away from zero (ROUND_HALF_UP on Decimal is away from zero).
    return int((Decimal(text) * 10_000_000).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def fold(s):
    s = unicodedata.normalize('NFD', s.lower())
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return s.replace('ß', 'ss').replace('ø', 'o').replace('æ', 'ae').replace('œ', 'oe').replace('ł', 'l').replace('đ', 'd')


def latin(s):
    for c in s:
        if c.isalpha() and not ('LATIN' in unicodedata.name(c, '')):
            return False
    return True


def main():
    args = sys.argv[1:]
    alt_min = 100000
    if '--alt-min-pop' in args:
        i = args.index('--alt-min-pop'); alt_min = int(args[i + 1]); del args[i:i + 2]
    zpath, a1path, out_dir = args
    admin1 = {}
    for line in open(a1path, encoding='utf-8'):
        p = line.rstrip('\n').split('\t')
        if len(p) >= 2:
            admin1[p[0]] = p[1]
    admin1_es = dict(ES_ADMIN1_ES)
    z = zipfile.ZipFile(zpath)
    info = z.getinfo('cities1000.txt')
    date = '%04d%02d%02d' % info.date_time[:3]
    rows = []
    with z.open(info) as f:
        for raw in io.TextIOWrapper(f, encoding='utf-8'):
            p = raw.rstrip('\n').split('\t')
            name, ascii_, alts, lat, lon, cc, a1, pop = p[1], p[2], p[3], p[4], p[5], p[8], p[10], int(p[14] or 0)
            keys = {fold(name), fold(ascii_)}
            alt = []
            if pop >= alt_min and alts:
                for a in alts.split(','):
                    a = a.strip()
                    if not a or len(a) > 60 or not latin(a) or any(ch.isdigit() for ch in a) or (a.isupper() and len(a) <= 4):
                        continue
                    k = fold(a)
                    if k in keys:
                        continue
                    keys.add(k); alt.append(a)
                    if len(alt) >= ALT_CAP:
                        break
            rows.append((name, '' if ascii_ == name else ascii_, cc, a1, pop, e7(lat), e7(lon), '|'.join(alt)))
    rows.sort(key=lambda r: (-r[4], r[0]))
    used_a1 = {'%s.%s' % (r[2], r[3]) for r in rows}
    idx = {
        'v': 1, 'source': 'GeoNames cities1000', 'date': date, 'license': 'CC BY 4.0',
        'attribution': 'GeoNames (https://www.geonames.org/), CC BY 4.0',
        'admin1': {k: v for k, v in sorted(admin1.items()) if k in used_a1},
        'admin1_es': admin1_es,
        'n': len(rows),
        'name': [r[0] for r in rows], 'ascii': [r[1] for r in rows], 'cc': [r[2] for r in rows],
        'a1': [r[3] for r in rows], 'pop': [r[4] for r in rows], 'lat_e7': [r[5] for r in rows],
        'lon_e7': [r[6] for r in rows], 'alt': [r[7] for r in rows],
    }
    data = json.dumps(idx, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    out = '%s/towns-%s.json.gz' % (out_dir.rstrip('/'), date)
    with open(out, 'wb') as f:
        # mtime=0 and no file name: the same input gives the same bytes.
        with gzip.GzipFile(filename='', mode='wb', fileobj=f, compresslevel=9, mtime=0) as g:
            g.write(data)
    import os
    print('%s rows=%d raw=%d gz=%d' % (out, len(rows), len(data), os.path.getsize(out)))


if __name__ == '__main__':
    main()
