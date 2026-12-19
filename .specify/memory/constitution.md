<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 UtopiaIA -->

# Elffuss Map constitution

These rules hold for every change to this repository. A change that breaks one is wrong, however
useful it looks.

## I. The person's places are theirs

Places, lists and notes are kept on the person's own devices. Step 0 sends them nowhere. Later
steps move them only end to end encrypted between the person's own devices and the people they
choose. No analytics, no telemetry, no third-party script, font, tile or image, ever.

## II. The location is read only when asked

The device's location is read only after the person taps for it, once, after a sheet that says
what it is for. Never on load, never in the background, never `watchPosition`. It is kept only if
the person saves or sends the place.

## III. One origin

At run time the app talks only to the origin it is served from (and, from the Elffuss entrance,
to map.elffuss.com for tiles and search). Everything it runs is in this repository: vendored
libraries are pinned by version and hash, with their licences next to them.

## IV. Enforced policies

The headers in `deploy/headers.txt` are enforced, never report-only: a strict Content Security
Policy with no inline script or style, Trusted Types with one named policy, workers only from this
origin, framing only where a page needs it. Code is written for those headers: DOM by
`createElement` and `textContent`, no markup strings, no `eval`, no `blob:` workers.

## V. Exact values

A place is the shared `place` value: integer coordinates in units of 10^-7 degrees, rounded half
away from zero, a shown name of at most 80 characters and a note of at most 1 000, both cleaned of
control, bidi and invisible characters. Stored values are canonical JSON with no floats.

## VI. Spanish first, English second

Every string exists in both languages before a change lands. The person's choice is kept on the
device.

## VII. Tested as it ships

Every story has an end-to-end test in Chromium and WebKit at phone and desktop widths, run under
the production headers, with axe clean. Data code (encoding, merge, importers, exporters, search)
has unit tests. A bug fixed is a test added.

## VIII. Open and attributed

Apache-2.0, copyright UtopiaIA, with an SPDX header on every source file. Map data
© OpenStreetMap contributors (ODbL) is always attributed on the map and never committed here;
GeoNames (CC BY 4.0) and every vendored work are credited in `NOTICE` and in the app.
