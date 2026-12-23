# Area guide: Maps

The map itself and the information printed on it: the base map, terrain,
place names, and how the map moves and feels.

Read `docs/working.md` first. It covers the round with Kaden, recorded
weather, the preview address and the checks.

## Its files

The exact list is `maps` in `docs/sections/sections.json`.

| Area | Files |
| --- | --- |
| Creating the map, its padding, the pin's start, locate, the map panel; the globe (`?flat` for the flat map) | `app/map/setup.ts`, `globe.ts` |
| Base map style and colours (Protomaps, OpenStreetMap) | `app/map/style.ts` |
| Reading the base map pieces (saved, then Protomaps' hosted map with the key, then our own BC files), overzoom, byte-range reads | `app/map/basemap-router.ts`, `hosted-map.ts`, `overzoom.ts`, `range-source.ts`, `maplibre.ts` |
| Glaciers outside BC (OpenStreetMap's, none inside BC) | `app/map/osm-glaciers.ts`, `glacier-filter.ts`, `core/basemap/region.ts` |
| Terrain: hillshade, contours, 3D terrain and buildings, the compass; the fix to the contour library's cache, applied as the app is built (Dec 11: it held decoded terrain pictures it had let go) | `app/map/terrain.ts`, `terrain-source.ts`, `three-d.ts`, `elevation.ts`, `tools/vite-plugin-contour-fix.ts` |
| The look (after Geographical Adventures): lighting, sun and mountain shadows, sky and haze, water, glow, terrain colours, the grey map under every condition layer but Map (Dec 3; it replaced the ground veil) | `app/map/look.ts`, `sun.ts`, `solar.ts` (the astronomy), `night.ts` (the night side of the globe, zoomed out), `shadows.ts`, `shadow-mask.ts`, `shadow-worker.ts` (worked out off the main thread since Dec 11), `atmosphere.ts`, `water.ts`, `bloom.ts` and `glow.ts` (the glow, drawn on the graphics chip since Dec 11), `tuning.ts` (the settled values), `terrain-colours.ts`, `grey-map.ts` |
| Satellite ground, trails, huts and peaks, what the map panel's switches do | `app/map/satellite.ts`, `places.ts`, `map-settings.ts` |
| Ski resorts (Dec 22, rule 42): runs, lifts and resorts of the whole world, cut into squares of one degree; the layers, the panels, and the clearing that takes trails and small roads out of a resort. The snow goes under the weather fills, runs and lifts over them, in their own colours on the grey map too. Rebuild the files with `tools/build-ski.mjs`, once or twice a winter | `app/map/ski.ts`, `clearing.ts`, `core/ski/`, `public/ski/`, `tools/build-ski.mjs` |
| Tracing the area to save | `app/map/draw-shape.ts` |
| Place search and names (BC's names, then Open-Meteo's worldwide search; the pin's name from the map's labels, `nameNear` in `app/shell/pin.ts`) | `app/search/`, `core/search/`, `adapters/bc-geonames/`, `adapters/openmeteo-geocoding/` |
| The map pieces: regions, detail areas, cutting tools | `tools/build-basemap.mjs`, `tools/regions.json`, `tools/pmtiles-extract.mjs`, `tools/lib/`, `core/basemap/`, `core/pmtiles/` |
| The Routes layer (Dec 12), the one layer of the map alone: the list, search and filters (concept D, `core/routes/list.ts`); the pencil, which follows trails between taps; picking a trail and following it at zoom 14.6, where the base map names trails; the route card (concept E), and its pencil, which edits a picked route by its points (`core/routes/edit.ts`); the route on the map. The maths (joining a trail's tile pieces, heights, pace, key points, the way along trails) has no UI | `layers/routes/`, `app/routes/`, `core/routes/` |
| My hikes (Dec 22, rules 43 and 44): the saved and completed lists beside Find, the bookmark on the route card, a kept hike's name, day and note, and the backup file. One file in a private folder of its own on the phone, never sent anywhere; a preview has a folder of its own. A hike keeps its heights, so it opens offline. Whatever a file holds is checked before use (`readBook`). Never put a real person's track in the repository: tests use made-up ones | `core/routes/saved.ts`, `app/routes/hike-store.ts`, `app/routes/card.ts` |
| The list of trails, `public/places/trails.json`: every named path of 300 m or more in the detail pieces, joined, simplified to 3 m, with a campsite flag; the hikes to places over several trails (the shortest way from the nearest trailhead, where trails meet roads or car parks, `core/routes/hikes.ts`); and the named places near the trails, for key points. Built with the base map (`npm run tiles`, about 30 s for Sea to Sky) | `tools/lib/trails.mjs` |
| Browser tests | `e2e/3d.spec.ts`, `e2e/search.spec.ts`, `e2e/routes.spec.ts`, `e2e/my-hikes.spec.ts`, `e2e/ski.spec.ts` |

Not Maps', though they sit in `app/map/`:
- the freezing line, wind field and radar pictures (Weather on the map);
- the map panel's look (`app/shell/map-panel.ts`, Interface). Maps decides what
  its switches do.

## Connection points

- **The grey map** (`app/map/grey-map.ts`, Dec 3). Under every condition
  layer but Map, the map's own colours turn grey and water a grey blue
  (rules 14, 24). Every module that builds a map colour asks `greyMapOn()`:
  the base style (`style.ts`, including the base map's icons), the relief and
  the satellite picture (`look.ts`), trails and labels (`places.ts`), water
  (`water.ts`) and 3D buildings (`three-d.ts`). A new map layer with colours
  of its own does the same. The night wash and mountain shadows are not
  greyed (rule 26); the weather layers' colours are never touched.

- **The stacking order** (what draws under what) is in the `load` handler of
  `app/main.ts` (a shared file). Weather fills sit under the hillshade and
  contours, and lines and labels sit on top.
  - A new level, such as trails over the weather or effects over the
    terrain, is changed there; say so in the pull request.
- **Terrain heights** (`app/map/elevation.ts`) feed the temperature and wind
  fills, rain or snow, the mountain shadows and the pin. Keep their meaning
  and units the same, or note the change. Since Dec 11 (performance task 4)
  they come from the map's own terrain worker (maplibre-contour's, set up in
  `app/map/terrain.ts`), which also feeds the hillshade, contours and 3D: one
  download and one decoding per tile, off the main thread. A tile the worker
  cannot give is read on the page as before.
- **The finest ground** (Kaden, Dec 23). Mapterhorn's outlines
  (`app/map/coverage.ts`) say where a detailed survey exists. There the map reads
  terrain to zoom 14 (`app/map/terrain.ts`), elsewhere to zoom 12 and stretched, as
  before. A picked route is measured again after it opens (`app/routes/ground.ts`):
  zoom 14 where scanned, and where only the satellite has been, its height with the
  trees taken out by GEDTM30 (`adapters/gedtm30`, 7 MB per 63 × 40 km, kept on the
  phone). The weather, shadows and pin still read zoom 12.
- **Mountain shadows** are worked out in a worker since Dec 11 (performance
  task 3, `app/map/shadow-worker.ts`) and handed to the map as pixels.
- **Colours** come from `design/tokens.json` (`app/theme/tokens.ts` reads
  them). New colours are Kaden's call.

## Ideas waiting

Most need a design or decision from Kaden first.
- Routes: sending a hike to a Garmin and adding a recorded activity (Kaden, Dec 22), the temperature at each key
  point, a slope ramp of its own in the design tokens (the graph borrows the
  warm ends of the wind and temperature ramps, `app/routes/slope.ts`), trails outside the detail areas, ski tours and paddling routes
  (not in the map's data).
- Finer terrain where scans exist: Mapterhorn zoom 15 (1.5 m a pixel; zoom 14 is used), and LidarBC's own files as they are flown (all of BC by 2029).
- How the map feels: gestures, zoom limits, tilt, labels.
- How saved areas keep their map pieces, shared with Data.

## Rules for this area

- **Base map sources stay free and open,** with attribution: Protomaps and
  OpenStreetMap, and Mapterhorn for terrain. Check licences before adding any
  source.
- **Keep the map pieces small.** The published site has a 1 GB limit, and the
  base map already takes about 680 MB. Measure before adding pieces.
- **Test on recorded weather.** The base map pieces in `public/tiles` come from
  `npm run tiles`. The tests never read Protomaps' hosted map: their builds
  carry no key, and an automated browser is refused it (`?basemap=hosted`
  overrides, for a check by hand with `VITE_PROTOMAPS_KEY` set).
- **The hosted map is never kept on the phone** (Protomaps' terms): saved
  areas copy our own BC files, so the publish keeps copying them.
