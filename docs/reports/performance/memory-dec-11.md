# Memory on the speed tour, Dec 11, 2026 (performance task 16)

Kaden's iPhone reloaded the page during `?perf` three times (Dec 10 23:56 at
"Manning: mountain to range", Dec 11 00:07 and 12:34 at "Layers on the
globe"): Safari reloads a page that runs out of memory. Safari reports no
memory, so it was measured on the build machine (`tools/perf/memory.mjs`,
Chromium, phone-sized, Kaden's setup: 3D, sun and shadows on, recorded
weather "everywhere"). Chromium is not Safari: the numbers say where the
memory goes and whether a fix lowers it, not where the phone's limit is.

## Where it went

- **The page's process** (everything the page holds, the map's drawing data
  included) rose from about 430 MB at the start to 650–900 MB in BC and about
  1,000 MB on the globe and in the Alps, and did not come back down.
- **The contour lines' worker** (the maplibre-contour library, which also
  hands the hillshade and 3D terrain their pictures) grew to 150–200 MB and
  never let go. Its cache is meant to hold 100 tiles, but the library keeps
  decoded terrain pictures (about 1 MB each) alive after its cache has let
  them go: each request hangs a "cancel" hook on the asker's signal and never
  takes it off, and a contour tile's signal, which lives as long as that tile
  is cached, held hooks for the nine terrain pictures around it. A memory
  snapshot of the worker showed 72 decoded pictures held this way with the
  cache set to 48. Version 0.2.0 has the same code.
- **The app's own caches** (memory snapshots and counters): terrain heights 42
  MB (40 decoded pictures), weather file pieces up to 64 MB (two caches with
  their own limits), the elevation mosaics 8–26 MB each (one for the fills,
  one for the shadows), the wind's smoothed ground up to eight
  mosaic-sized copies for past places, plus one more for every pan near a
  model's border with no limit, and the weather fields 1–21 MB.
- **On the globe**, the peak is mostly short-lived: up to ten models' worldwide
  files read at once (Weather rule 3), their copies in the two weather-grid
  workers (50–90 MB each for a few seconds), and the file decoder's memory,
  which grows to about 40 MB and cannot shrink.

## What changed (nothing drawn changes)

1. **The contour library's leak** is fixed as the app is built
   (`tools/vite-plugin-contour-fix.ts`): the hook comes off once the picture
   has come. Asking, cancelling and the cache's limit work as before. The
   build stops with a message if a library update changes the code it fixes.
2. **Its cache holds 48 tiles** instead of 100 (`app/map/terrain.ts`): the
   most a tilted view at Whistler used at once was 16 contour tiles (each
   reads the nine terrain tiles around it) and 13 terrain tiles.
3. **The wind's smoothed ground** is kept only for the mosaic in use, four at
   most (`app/weather/fills.ts`).
4. **Terrain heights** (`app/map/elevation.ts`): each decoded picture and its
   canvas are let go at once (Safari's clean-up does not see their size), and
   a mosaic asked for again while it is being put together is shared instead
   of made twice.

## Before and after (MB, the most each step reached)

| Step | Page's process before | after | Contour worker before | after | The page itself before | after |
| --- | --- | --- | --- | --- | --- | --- |
| Open | 429 | 425 | 39 | 40 | 107 | 97 |
| To Whistler | 654 | 514 | 69 | 60 | 240 | 210 |
| Pan | 562 | 538 | 76 | 55 | 217 | 178 |
| Mountain to range | 694 | 534 | 121 | 61 | 248 | 198 |
| Pins at Whistler | 615 | 449 | 103 | 45 | 189 | 141 |
| Tilt 3D | 625 | 487 | 107 | 59 | 231 | 181 |
| Play | 773 | 573 | 100 | 52 | 378 | 209 |
| Switch layers | 818 | 619 | 100 | 52 | 383 | 225 |
| Manning: mountain to range | 901 | 704 | 152 | 60 | 347 | 281 |
| Manning: pan | 925 | 705 | 181 | 56 | 341 | 283 |
| Turn the globe | 1,033 | 949 | 162 | 46 | 398 | 356 |
| Layers on the globe | 918 | 1,038 | 162 | 46 | 319 | 483 |
| Pan in the Alps | 996 | 781 | 201 | 81 | 285 | 244 |
| Back to BC | 999 | 894 | 198 | 72 | 329 | 372 |

In BC the page's process is 100 to 250 MB lower, and the contour worker stays
at 45–80 MB instead of growing to 200 MB. The globe's peak is not lower:
"Layers on the globe" swings by 100 MB from one run to the next with what is
read at that moment. Whether the phone now reaches the end of the tour is the
test (Kaden's `?perf` run).

## Not done: offered to Kaden

- **Read fewer models' worldwide files at once on the globe.** It would lower
  the globe's peak (each model's files and their copies are held while they
  are fitted), but layers on the globe would take longer to appear. A
  trade-off: only with Kaden's word.
- The terrain heights' own cache (42 MB) goes with task 4, which reads the
  heights from the contour worker's cache instead of decoding them twice.

## Since then (Dec 23, 2026)

Temperature still crashed on Kaden's iPhone zoomed out. Measured with a local
copy of the live files (fast answers, as on a good connection), jumping from
the North Shore to zoom 1, feels-like and both lines on: the page grew from
about 425 MB to 1,500 MB and stayed there, the most of any layer. The first
item under "Not done" is now done another way: the files still download side
by side, but they are unpacked in turns (`render/openmeteo-starter/wide-turn.ts`),
and the lines share the layer's own read (`outVars`, `app/weather/fills.ts`).
The page then peaks at 930 to 970 MB, and the colours came in 14.6 to 14.9 s
against 13.1 to 14.6 s before.
