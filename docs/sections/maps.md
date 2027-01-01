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
| The 3D landscapes (Dec 24): what grows where from the land cover of Canada and the US and the ecoregions, placed in a worker; the ground's colours and the seasons | `app/map/landscape.ts` (asks the worker, draws the ground), `landscape-worker.ts`, `land-cover.ts` (which country's map answers), `landscape-colours.ts`, `season.ts`, `core/landscape/` (which landscape, which plants), `adapters/nrcan-landcover/`, `render/effects/plant-models.ts` (the shapes), `public/landscape/`, `tools/build-landscapes.mjs` |
| The surveyed trees around The Black Tusk (Dec 24): each tree's place and height from Meta and WRI's tree heights, built by hand. Every landscape's trees come in four sets of pieces (zoom 11, 12, 14 and 15): the coarsest reach some 29 km and come first, finer ones take over nearby, and each grows in as the other goes (Dec 31, rules 59 and 74) | `app/map/trees-3d.ts`, `render/effects/tree-layer.ts` (the drawing), `core/trees/`, `public/trees/`, `tools/build-trees.mjs` |
| The look (after Geographical Adventures): lighting, sun and mountain shadows, sky and haze, water, glow, terrain colours, the grain of trees and the snow on the mountains (Dec 23) | `app/map/look.ts`, `sun.ts`, `solar.ts` (the astronomy), `night.ts` (the night side of the globe, zoomed out), `shadows.ts`, `shadow-mask.ts`, `shadow-worker.ts` (worked out off the main thread since Dec 11), `atmosphere.ts`, `water.ts`, `bloom.ts` and `glow.ts` (the glow, drawn on the graphics chip since Dec 11), `tuning.ts` (the settled values), `terrain-colours.ts`, `trees.ts`, `snow.ts` (its line: `core/snow/snow-line.ts`, from the models and the stations), `map-layer.ts` (which weather layer is over the map, for the parts that ask) |
| Always in 3D (Dec 23, rules 1 and 46 to 48): what a leaning camera sees, for everything that loads what is on screen; the peaks' own values; the light map by day in the dark look; windows on buildings; what lets the painted ground go | `app/map/on-screen.ts` (`core/geo/leaning-view.ts`), `peaks.ts`, `map-theme.ts` (`day-theme.ts`), `windows.ts`, `drape-keeper.ts` |
| Satellite ground, trails, huts and peaks, what the map panel's switches do | `app/map/satellite.ts`, `places.ts`, `map-settings.ts` |
| Towns (Dec 24, rules 49 and 50): which land is built up, from the land cover and the mapped blocks; parks that belong to a town; the pieces are made on the phone as the map asks for them. Also where the towns and the water are in the pictures of the hikes | `app/map/town-filter.ts`, `town-tiles.ts`, `town-picture.ts`, the town layers in `style.ts` |
| The fix to the map library's haze, applied as the app is built (Dec 24, rule 52): on high ground close in, it began beyond where it ended and covered everything | `tools/vite-plugin-haze-fix.ts` |
| Ski resorts (Dec 22, rule 42): runs, lifts and resorts of the whole world, cut into squares of one degree; the layers, the panels, and the clearing that takes trails and small roads out of a resort. The snow goes under the weather fills, runs and lifts over them, in their own colours. Rebuild the files with `tools/build-ski.mjs`, once or twice a winter | `app/map/ski.ts`, `clearing.ts`, `core/ski/`, `public/ski/`, `tools/build-ski.mjs` |
| Tracing the area to save | `app/map/draw-shape.ts` |
| Place search and names (BC's names, then Open-Meteo's worldwide search; the pin's name from the map's labels, `nameNear` in `app/shell/pin.ts`) | `app/search/`, `core/search/`, `adapters/bc-geonames/`, `adapters/openmeteo-geocoding/` |
| The map pieces: regions, detail areas, cutting tools | `tools/build-basemap.mjs`, `tools/regions.json`, `tools/pmtiles-extract.mjs`, `tools/lib/`, `core/basemap/`, `core/pmtiles/` |
| Find, Trips and the trip page (Dec 23; a Routes layer from Dec 12), the map alone: the hikes near here and the filters (`core/routes/list.ts`), their lines and pins (`find-map.ts`); the pencil, which follows trails between taps; picking a trail and following it at zoom 14.6, where the base map names trails; the trip page with its day (`trip-page.ts`, `day-chart.ts`, `core/routes/day.ts`, `checks.ts`), and its Edit, which changes a route by its points (`core/routes/edit.ts`); the 3D pictures, drawn on the phone from the map's terrain (`picture.ts`); the route on the map. `views.ts` says what each page shows; `routes.ts` makes it, the `*-view.ts` files draw it. The maths (joining a trail's tile pieces, heights, pace, key points, the way along trails) has no UI | `layers/routes/`, `app/routes/`, `core/routes/` |
| My hikes (Dec 22, rules 43 and 44): the saved and completed lists on the Trips page, the save button on the trip page, a kept hike's name, day and note, and the backup file. One file in a private folder of its own on the phone, never sent anywhere; a preview has a folder of its own. A hike keeps its heights, so it opens offline. Whatever a file holds is checked before use (`readBook`). Never put a real person's track in the repository: tests use made-up ones | `core/routes/saved.ts`, `app/routes/hike-store.ts`, `app/routes/trips-view.ts` |
| The hikes (Dec 25, rule 70), `public/hikes/` and, for the US, `public/hikes-us/` (`.github/workflows/hikes-us.yml`): a file for each square degree, `index.json` and `names.json` for the search. `tools/hikes/build.mjs` works them out: OpenStreetMap's trails and the parks' own (`official.mjs`) become one network (`graph.mjs`), and `make.mjs` finds the way from the best real start to every named place, round every loop and along every named trail; `finish.mjs` gives ways that are one hike one name; `climb.mjs` measures them by the trip page's own rules; `published/` holds what Parks Canada says of its hikes, to check against. A new edition: run the workflows "Trail source for the hikes", then "Hikes of Canada", and put what its summary shows in `tools/hikes/data.json`. The files live in the release `hikes-data`, not in git; `npm run hikes:get` fetches them (before dev and build by itself). The app reads the squares round the middle of the map, a few at a time (`hike-loader.ts`), and keeps those seen for use without signal | `tools/hikes/`, `core/routes/hike-files.ts`, `app/routes/hike-loader.ts` |
| Browser tests | `e2e/3d.spec.ts`, `e2e/search.spec.ts`, `e2e/routes.spec.ts`, `e2e/my-hikes.spec.ts`, `e2e/ski.spec.ts` |

Not Maps', though they sit in `app/map/`:
- the freezing line, wind field and radar pictures (Weather on the map);
- the map panel's look (`app/shell/map-panel.ts`, Interface). Maps decides what
  its switches do.

## Connection points

- **The map's own colours** show under every weather layer (rule 24). The
  weather is drawn over them, so a new map layer with colours of its own must
  stay quiet enough for the weather to read, on light and dark. The glow and
  the satellite picture ask `app/map/map-layer.ts` which layer is over them.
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
- Routes: adding a recorded activity (Kaden, Dec 22), the temperature at each key
  point, a slope ramp of its own in the design tokens (the graph borrows the
  warm ends of the wind and temperature ramps, `app/routes/slope.ts`), ski tours and paddling routes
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
