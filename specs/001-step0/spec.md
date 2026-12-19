<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) 2026 UtopiaIA -->

# Step 0: Elffuss Map on one device

**Status**: built. **Scope**: everything works on the device it is used on, with no account and no
sync. Moving places to another device is export and import.

## Stories

### US-1 The world, and where I am

The world map opens on the last view seen on this device, or on Spain the first time. The person's
places are brass pins with the drawing of the place or its list. «© OpenStreetMap» is always
visible. «Dónde estoy» shows a sheet first (unless the browser already allows the location), then
reads the location once, centres the map with a circle of the reported accuracy and offers
«Guardar este sitio». When the browser refuses, one sheet says how to allow it and everything else
works. A coarse location (over 1.5 km) is called «Ubicación aproximada».

### US-2 Save a place

A long press (touch), a right click (mouse), «+» (the map's centre) or «Guardar este sitio» opens
the save sheet with a pin that can be dragged or moved by tapping the map. The name is suggested
from what the map has drawn under the point (a place, the street the point is on, a park, the
area), marked «Sugerido por el mapa». The sheet has the note, the lists (at least one) and the
drawing. A place's card shows its name, the street and area around it (or its coordinates), the
note, its lists, «Cómo llegar», «Compartir», «Editar», «Mover» and «Borrar». «Mover» lets the pin be
dragged, tapped into place or moved with the arrow keys. «Borrar» asks once and offers «Deshacer»
for 10 seconds. «Compartir» copies `https://map.elffuss.com/#p=<lat_e7>,<lon_e7>,<name>` or hands it
to the system's share sheet; the note is never in the link.

### US-3 Lists

«Favoritos» and «Quiero ir» are created the first time the app opens on a device. New lists have a
name and one of 32 drawings. A place in several lists is one document per list with the same `pid`;
editing it edits every copy, removing it from one list removes that copy only, «Borrar» removes them
all. A list shows its places by distance from the map's centre or by name. The map can show all
places or one list (chips on a phone; opening a list on a wide screen).

### US-4 Search

The box finds the person's places by name and note as they type, on the device. From two letters
it also finds towns and cities of the world in the GeoNames cities1000 index (172 428 places,
3.5 MB compressed), loaded from this site on the first search and searched in a same-origin worker;
places near the map's centre rank higher. Nothing typed leaves the device. Addresses and streets of
the world are a later step.

### US-8 Import and export

Import reads Google Takeout «Saved Places.json» (both shapes Google has used, including points
whose coordinates are only in the Maps URL) and «Labeled places.json», any GeoJSON of points, KML
and KMZ (with a small zip reader and the browser's DecompressionStream) and GPX waypoints. A summary
says how many places, where they go (a new list named after the file, an existing list, one list
per KML folder, or the lists of an Elffuss Map export) and what is left out: lines and tracks,
shapes, pictures, points without coordinates or off the map. Other properties are kept on the device
(at most 8 KiB per place) and given back on export. A list holds at most 20 000 places. Export gives
one list or all as GeoJSON (with lists, drawings and kept properties) or GPX.

### US-9 Cómo llegar

A sheet says the next app will know the destination, then offers Apple Maps and Google Maps (and
`geo:` on Android) with the coordinates only.

### The picker

`pick.html`, or `#pick=1` on the app, shows the map with a fixed pin in the middle, search and a
name field. «Elegir este sitio» posts one `{ lat_e7, lon_e7, name? }` to its parent frame or opener
with the target origin exactly `https://calendar.elffuss.com`. Only that origin may frame
`pick.html`; nothing may frame the app.

### Keeping it

The data lives in IndexedDB `elffuss-map`. After the first save the app asks the browser to keep it
(`navigator.storage.persist()`) and suggests adding the app to the home screen once. «Se guarda en
este aparato» shows until dismissed. «Haz una copia» shows once after 30 days without an export.
The service worker keeps the app and the last 200 MB of tiles seen, so the app opens offline and
the areas already seen still draw; unseen areas show the plain background and «Sin conexión».

## Not in step 0

Sync between devices, sharing lists, place cards in chats, search of addresses and streets of the
world, routing.

## Success criteria

- No request to any origin but the app's own (end-to-end test with every request recorded).
- The location is asked for only after the tap; never `watchPosition` (end-to-end, granted and
  denied).
- Every point and name of the Takeout fixture is imported (unit and end-to-end tests).
- Axe clean at 390 and 1280 px; everything the map does can be done from the lists by keyboard.
