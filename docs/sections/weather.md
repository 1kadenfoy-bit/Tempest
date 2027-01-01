# Area guide: Weather on the map

Each forecast and observed weather layer, from its colours to its numbers:
- the fills drawn on the GPU, colour ramps and legends;
- the 0 °C and snow lines, and the wind they hand to the 3D streaks;
- radar pictures, weather stations and cameras;
- each layer's readout, chart, summary, cards and settings.

Read `docs/working.md` first. It covers the round with Kaden, recorded
weather, the preview address and the checks.

## Its files

The exact list is `weather` in `docs/sections/sections.json`.

| Area | Files |
| --- | --- |
| The clouds: working them out from the air (`core/clouds/`), wiring (`app/clouds/`), the card (`layers/clouds/`, pictures in `app/shell/cards-clouds.ts`), the drawing on the map (`render/effects/cloud-volume-layer.ts`) | as named |
| Snow (Dec 25): the snow lying now, the hour-by-hour sum, the map worked out in a worker, the card; cornices: the ridges (`cornice.ts`), the wind over them (`cornice-load.ts`), labels and card (`app/snow/cornice*`), the 3D shape (`render/effects/cornice-layer.ts`, Effects) | `core/snow/` except `snow-line` (Maps), `app/snow/`, `layers/snow/`, `adapters/eccc-geomet/caldas*` |
| Tides (Dec 26): the tide stations and their waves, the river method, Pitt Lake, the map's heights (`core/tide/`), wiring (`app/tide/`), the card (`layers/tide/`, pictures in `app/shell/cards-tide.ts`), the stations file (`tools/tides/build-stations.mjs` makes `public/tides/stations.bin`); its streaks are the wind's (`render/effects/`, Effects) | `core/tide/`, `app/tide/`, `layers/tide/`, `adapters/tide-stations/`, `adapters/eccc-geomet/sea*`, `adapters/eccc-hydrometric/` |
| Waves (Dec 26): a sea and its parts, waves from the wind, the picture of a view, crests, what is drawn (`core/waves/`), wiring (`app/waves/`: `sources.ts` asks, `pin.ts` the pin, `lakes.ts` the shores, `close.ts` the 3D sea), the card (`layers/waves/`, pictures in `app/shell/cards-waves.ts`), the crests and the 3D sea on the map (`render/effects/wave-crests-layer.ts`, `sea-layer.ts`, Effects) | `core/waves/`, `app/waves/`, `layers/waves/`, `adapters/eccc-geomet/waves*`, `adapters/openmeteo-maps/waves.ts` |
| Rivers (Dec 26): how high each river stands in its own record, the join of readings and forecast, rivers without a gauge, the named rapids (`core/rivers/`), wiring, coloured lines, gauges and their window (`app/rivers/`), the card (`layers/rivers/`, pictures in `app/shell/cards-rivers.ts`), the files with the app (`tools/rivers/build.mjs` makes `public/rivers/`) and the helper's part (`tools/rivers/relay.mjs`) | `core/rivers/`, `app/rivers/`, `layers/rivers/`, `adapters/bc-river-forecast/`, `adapters/river-lines/`, `adapters/eccc-hydrometric/flows.ts`, `adapters/openmeteo-api/basin.ts` |
| The layers: precipitation, temperature, wind, radar, and new ones | `layers/precipitation/`, `layers/temperature/`, `layers/wind/`, `layers/radar/`, new `layers/<id>/` |
| The fills on the map, the line, In view, what the map holds | `app/weather/fills.ts` |
| Radar frames and pictures | `app/radar/frames.ts`, `app/radar/pictures.ts` (fetching ahead), `render/grid-gl/picture-layer.ts` (drawing), `adapters/eccc-radar/` |
| The GPU renderer | `render/grid-gl/` (temperature and wind share `profile-terrain-layer.ts`; every fill draws its boxes through `surface.ts`: flat, into a 3D terrain tile, or on the globe); WebGL helpers shared with Effects in `render/webgl.ts` and, for the globe, `render/globe.ts` |
| Lines and wind on the terrain | `app/map/freezing-line.ts` (HRDPS West, which has no pressure levels, gets its heights from `app/weather/near-ground.ts` and `app/data/near-ground.ts`), `app/map/wind-field.ts`; rain or snow at real height (the lines, In view's temperatures, the snow share) is worked out in a worker since Dec 11 (`app/weather/lines.ts` hands it over, `lines-worker.ts`, `lines-pack.ts`; Performance fix 2). `app/weather/lines-worker.test.ts` keeps the code from before the fix and checks the worker gives the same numbers: change both together. The two lines on the map are drawn from their own fixed grid and worker (`app/weather/steady-lines.ts`, Dec 22), on every layer |
| Weather maths | `core/temperature/`, `core/wind/`, `core/precip/`, `core/elevation/`, `core/color/` |
| Cameras (Dec 22): a map panel switch, a marker per place, its newest pictures on a tap; highway, ski resort, mountain and city cameras, the lists outside BC copied daily by the helper | `app/cameras/`, `core/cameras/`, `adapters/drivebc-cameras/`, `adapters/resort-cameras/`, `adapters/camera-relay/`, `tools/cameras/` |
| Weather stations. A layer's `stationReading` names what it shows of them; a new kind of reading is one entry in `READINGS` (`core/stations/stations.ts`) | `app/stations/`, `core/stations/`, `adapters/eccc-swob/`, `adapters/avcan-weather/`, `adapters/nws-stations/`, `adapters/usda-snotel/`, `adapters/geosphere-tawes/`, `adapters/station-relay/`; the station helper: `tools/stations/`, `.github/workflows/stations.yml` |
| Avalanche: regions, bulletins, reports, ATES terrain ratings (from the Safety area, Nov 22) | `app/avalanche/`, `layers/avalanche/`, `core/avalanche/`, `adapters/avalanche-canada/`, `public/ates/`, `tools/ates-index.mjs` |
| Sun (Dec 12): the UV fill and the pin's UV from GFS's map files, sun and moon times worked out on the phone; corrected UV for height and snow (Dec 13, `core/sun/correction.ts`, snow depth from HRDPS then GFS) | `app/sun/`, `layers/sun/`, `core/sun/`, `adapters/openmeteo-maps/uv.ts` (Data area) |
| Air quality and fires (from the Safety area, Nov 22) | `app/air/`, `layers/air-quality/`, `core/air/`, `adapters/eccc-aqhi/`, `adapters/bc-wildfire/`, `adapters/nifc-wildfire/` (listed in `app/air/fire-services.ts`), `adapters/openmeteo-air/`, `adapters/eccc-geomet/raqdps*` and `geotiff*` |
| Browser tests | `e2e/temperature.spec.ts`, `wind.spec.ts`, `globe.spec.ts` (the colours on the globe, with Effects), `everywhere.spec.ts` (zoomed out, the 180° line), `radar.spec.ts`, `stations.spec.ts`, `cameras.spec.ts`, `avalanche.spec.ts`, `ates.spec.ts`, `air-quality.spec.ts`, `sun.spec.ts`, `tide.spec.ts`, `waves.spec.ts`, `rivers.spec.ts`, `snow.spec.ts`, `weather-lines.spec.ts` |

## Connection points

- **Data comes by variable name only** (`core/vocabulary.ts`). A layer never
  names a provider.
  - A new variable is added in the Data area first
    (`docs/sections/data.md`, "How a new source joins").
- **The layer template** (`layers/contract.ts`, shared) is what a layer fills.
  The interface draws it.
- **A new layer joins the app in two places:**
  - the list in `app/main.ts` (`S.layers`);
  - and, if it fills the map, `updateFills` in `app/weather/fills.ts`.

  Name both in the pull request.
- **Colours:** the ramps come from `design/tokens.json` (`data.*`), coloured
  on the device from a lookup strip.
  - New ramps or colour schemes are Kaden's call. Show him options side by
    side; his pick goes into the tokens.
- **The wind's animation** is Effects' 3D streaks (`render/effects/`). The
  wind layer hands them its forecast wind (`onForecastWind` in
  `app/weather/fills.ts`); the flat flow canvas is gone (Nov 27).

## On the globe

MapLibre's globe (`?globe` on the address until task 5 of
`docs/tasks/globe.md` turns it on) is round up to zoom 11 and flat from 12.
On the globe a fill is drawn with the globe code MapLibre hands it each frame,
as a grid of cells over its box so it bends with the ball
(`render/grid-gl/surface.ts`, `render/globe.ts`). The fragment shaders are the
same everywhere, so a colour is worked out the same way flat, in 3D and on the
globe. A new fill draws its boxes through `GridSurface` and gets this for free.
`e2e/globe.spec.ts` checks where the colours land.

## Weather everywhere (Dec 4, globe task 8)

- **No box.** The fills cover whatever is on screen, from the models Auto
  picks there. The grid for a view comes from `gridRequests` in
  `core/geo/grid-request.ts`: below zoom 4 its cells grow (0.125° to 1°, about
  2.5 screen points each at the view's latitude), each the mean of the model's
  cells inside it; a view across the 180° line is two pieces, each drawn
  where the screen shows it (`shift`).
- **Zoomed out, below zoom 4 (Weather rule 2):** temperature and wind are the
  model's own 2 m temperature and 10 m wind from the map files
  (`adapters/openmeteo-maps/surface-field.ts`), drawn by
  `render/grid-gl/model-ground-layer.ts` one colour per cell (finished values
  are never blended between cells). The lines and the rain/snow share come
  from the same 2 m values (`groundLines` in `app/map/freezing-line.ts`). No
  point-service calls for the map there. Zoom 4 and closer: the terrain
  layers and their 5 × 5 nodes, as before (`GROUND_BELOW` in
  `app/weather/fills.ts`). With saved data only, the saved area's profiles
  are used at any zoom.
- **Wide reads** use 64 kB blocks (`render/openmeteo-starter/om-reader.ts`):
  a third of the Earth's wind is about 45 requests and 2.6 MB.
- `e2e/everywhere.spec.ts` (recorded set "everywhere") checks the zoomed-out
  temperature and its 0 °C line, and the two pieces across the 180° line.

## Layers outside their area (Dec 4, globe task 10)

Radar, avalanche, air quality (ECCC's smoke, the AQHI, the fires of BC and the US), alerts, weather stations and
observed rain are each asked only where their declared area reaches the screen or holds the pin
(`docs/03-architecture.md`, "Layers outside their area"). A new source or layer does the same
with `touches` / `areaContains` on its `source.area`, and says in plain words what is missing
where it is not asked. Safety data inside its area is unchanged.

## Ideas waiting

- **Clouds layer next steps:** a recorded set holding the humidity by height, so the browser tests can check the map's clouds from the files; clouds in saved areas; telling fog from low cloud (`docs/05-data-sources.md`, "Clouds").
- **Snow layer next steps:** days of rain take too little off; the wind's part checked against ridge stations; a recorded set holding ECCC's snow analysis and the stations; snow in saved areas; how soft, wet or icy it is.
- **Tides layer next steps:** the narrow passes (Skookumchuck, Seymour), whose published times come from the Canadian Hydrographic Service under a licence not read yet; a gauge or a measured day on Pitt Lake to check our estimate; the weather's part checked over a stormy month; a recorded set holding the sea forecasts and gauges.
- **Waves layer next steps:** the wind's method checked on a BC lake; the surf checked against a beach; a recorded set holding the wave models; how many frames a second the 3D sea keeps on a phone; more surf beaches.
- **Sun layer next steps:** a recorded set holding GFS's UV files, so the browser tests can check the UV fill; saving the UV in saved areas.
- **Colour scheme options** for Kaden to compare, from the same recorded day.
- **Compare two models,** in `docs/04-milestones.md` and waiting for a design.
- **From the Safety area** (ask Kaden which comes first):
  - **Avalanche Canada's daily forecasts** started Nov 25. Check the layer
    against the first real ones.
  - **US avalanche forecasts** (avalanche.org, the National Avalanche Center)
    as a second source in the avalanche source menu (`adapters/avalanche-org/`,
    not built yet). They are readable from the browser. NWAC's observations
    are not: they need permission. Do not
    build those without it.
  - **BC Wildfire overlays:** fire danger rating, bans and restricted areas.
  - **Air quality's open questions:** keep CAMS in the source menu? Smoke
    only, or all PM2.5, by default?

## Rules for this area

**Safety data is shown exactly as issued** (avalanche, terrain ratings, air
quality, fire):
- with its source, issue time and link;
- never re-scored, recoloured or summarised by the app;
- official danger and alert colours stay as issued, outside the app's ramps;
- an expired bulletin says so, and its age is always shown.

When a source's words or colours look odd, show them anyway and tell Kaden.
For these sources, permission and terms come first:
- read each source's terms before using it, and record them;
- where a source asks to be contacted, Kaden writes and the chat
  drafts;
- never work around a source that refuses access;
- online only unless the source allows saving. The latest bulletins and fires
  may be kept automatically, with their fetch time.

**For every layer:**

- **Values reach the GPU as numbers** and are coloured on the device. Never
  bake colour into data.
- **Interpolate profiles, never finished temperatures.** Readouts use real
  model steps; blending between steps is for the picture only.
- **Units are formatted in one place** (`core/units/`).
- **Every value can say which model, run and elevation it came from.** Stale
  data is shown with its age.
- **The GPL starter library stays behind `render/`** (the lint rules enforce
  it).
