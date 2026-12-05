# Tasks: the whole world on a globe, sources by place, and the Map layer

Kaden, Dec 3, 2026:

> "I want to be able to scan the globe. That means I want the map projection
> to be like a globe, i.e. the area is correct (not being stretched). Also the
> weather model auto selection should account now for regions. So it should
> select the best model for the area the user is looking at."

> "I want this app to be sorta modular where the app has multiple data
> sources and it auto picks the best one based on location and time. The data
> is then formatted to what the app expects. This allows for custom data for
> specific regions like BC."

Start one new chat per task (`docs/working.md`). Paste the starter prompt, then
the task's lines. Each task's pull request ticks it off here.

**For every task:**

- BC keeps everything it has, with the same detail and speed.
- Run `?perf` before and after the change.

## What Kaden gets at the end

- **The whole Earth.** Zoom out until the Earth is a ball, turn it, and zoom in
  anywhere.
- **True sizes.** Countries keep their true size and shape: Canada no longer
  looks bigger than Africa. Close in, at ski-day zooms, the map goes flat by
  itself, as now.
- **One map source.** Protomaps' map covers the whole globe, BC included.
- **The best source for the place and time.** The app has many data sources
  and picks the best one for the place and time you look at.
  - **Weather models:** HRDPS in Canada as now, HRRR in the United States,
    ICON-D2 in the Alps, a world model everywhere else.
  - **Hand-overs:** as today, the app hands over in time to the next model
    and marks the seam.
  - **Adding a source:** each source's data is translated into the app's
    standard format for its kind (weather model, weather station, avalanche
    bulletin, and so on). American stations, a new model or another
    avalanche service then takes one translator each, and the screens stay
    as they are.
  - **Regional sources:** a region can have its own data, like BC's terrain
    zones.
- **The Map layer.** A condition layer called **Map** shows just the map, in
  its own colours (terrain or satellite).
- **The grey map.** With any other condition layer on, the map turns grey,
  with water a grey blue, so the layer's colours are the only colour on
  screen. Where the layer has no data, you see the grey map.
- **Times and the sun.**
  - **Local times:** times read in the local time of the pin's place; a UTC
    setting comes later.
  - **The sun:** day, night and mountain shadows work anywhere on the globe,
    under every layer.

## What Kaden decided (Dec 3)

1. **The map comes from Protomaps' hosted map, for the whole globe, BC
   included.** Our own BC map files stay only for the browser tests and, if
   Protomaps' terms don't allow storing their map on the phone, for saving
   BC areas offline.
2. **Times read in local time by default.** A setting to show UTC comes
   later.
3. **Layer tiles are never greyed out.** A layer with no data where you look
   shows the grey map there, for now.
4. **A Map layer** shows just the map data, in place of a separate on/off
   switch.
5. **The grey map.** Under a condition layer the map turns grey, with water a
   grey blue. With day/night sync on, the day, dusk, night and mountain
   shadows still show over the grey map.
6. **The sun, the night and the mountain shadows work on the whole globe.**
7. **Sources are modular,** picked by place and time (the second quote
   above).

His rules: Maps 14, 24, 25, 26, 27; Interface 4, 33, 34, 35; Data 4.

### Recommendations that stand

Kaden did not change these on Dec 3. The tasks follow them unless he says
otherwise.

- **The world model.** GDPS stays the world model in Auto, as today:
  - it has the height data the temperature and wind layers need;
  - ECMWF IFS stays a choice for precipitation.
- **Overlapping regions.** Where two regions overlap, Canada's models come
  first (the brief: "Canadian data first"), then the order in task 2. Two
  examples:
  - HRDPS reaches into the northern US;
  - ICON-D2 and AROME both cover the Alps.
- **The pin.** It keeps its place and reads the best models there. When those
  differ from the map's, its card names its model, as now.
- **Ground colours outside BC.**
  - Forest, grass, wetland, sand, urban and water come from the map's own
    land-cover data.
  - Glaciers come from the map's OpenStreetMap outlines. Inside BC, the
    government outlines stay (Maps rule 15).
  - Treeline and alpine zones exist only in BC (Maps rule 7: never assume).
- **Search outside BC.** Open-Meteo's worldwide place search, below the BC
  results.

## What was checked (Dec 3, 2026)

### The map library

MapLibre GL JS 6.18 (installed) can draw a globe (`projection: {type:
'globe'}`). It turns into the flat map by itself when zoomed in.

- **Follow the globe already:** MapLibre's own layers (map, hillshade,
  contours, lines, radar pictures, markers).
- **Changed in task 3: the app's own weather drawing.** This means the
  precipitation, temperature and wind colours (`render/grid-gl/`) and the
  wind streaks and clouds (`render/effects/`). Until task 3 they were drawn
  for the flat map only.
  - **The globe code:** MapLibre hands such layers its globe code
    (`shaderData.vertexShaderPrelude`, `projectTile`, `projectTileFor3D`).
  - **Bending:** each picture must be cut into a fine mesh so it bends around
    the ball.
  - **In 3D:** the colours are painted into the terrain's tiles
    (`renderToTerrainTile`). Checked in task 3: it follows the globe
    unchanged.
- **One sun for the whole screen.** The sun is worked out for the middle of
  the screen only (`app/map/sun.ts`), so the whole screen is either day or
  night. (Task 7 gave the globe, zoomed out, each place's own night.)

### The map

- **The hosted map.** Protomaps' hosted map covers the whole planet. It is
  free for personal, non-commercial use, with a key from a free account, and
  the key is locked to the app's address. About a million map pieces a month
  are free.
- **Not yet checked: protomaps.com was unreachable** from the build machine,
  so three things wait for task 5:
  - its terms on storing the map for offline use;
  - which version of the map data it serves;
  - its closest zoom.
- **A world piece of our own, the fallback.** If the hosted map can't be used
  for something, a world piece of our own fits on the site up to zoom 6.
  - **Size:** 45 MB in one file.
  - **Zoom 7 would not fit:** it adds 146 MB. That would pass the site's
    1 GB limit next to BC's map (about 680 MB) and the satellite picture.
- **Terrain heights** (Mapterhorn) already cover the world.

### Which sources cover where

| Covers | Sources |
| --- | --- |
| Whole world | Weather models, the pin's forecast, smoke (all Open-Meteo); terrain heights; Protomaps |
| Canada and the US | Radar (ECCC's North American composite) |
| Canada | Alerts, weather stations (ECCC, Avalanche Canada), avalanche bulletins, AQHI, observed past precipitation |
| BC | Fires, place names for search and the pin, the terrain zones and glaciers, the satellite picture |

### Where BC is hard-coded

| What | Where |
| --- | --- |
| The map's bounds and smallest zoom | `app/map/setup.ts` |
| The weather box (`BC_BOX`) | `app/weather/fills.ts` (lifted Dec 4, task 8) |
| The search box | `core/search/search.ts` |
| The Pacific time zone | 9 files (`grep -rn America/Vancouver`) |
| The map regions | `tools/regions.json` |

### Models in Open-Meteo's map files

These come from each model's latest run, read Dec 3. "Height data" is
temperature by height, which the temperature and wind layers need.

| Model | Grid | Reach | Area | Height data |
| --- | --- | --- | --- | --- |
| HRDPS | 2.5 km | 48 h | Canada and the northern US | yes |
| RDPS | 10 km | 84 h | North America | yes |
| GDPS | 15 km | 10 days | World | yes, every 3 h, separate file |
| HRRR | 3 km | 18 h; 48 h from the 00, 06, 12, 18 UTC runs | Lower 48 states | yes |
| GFS | 13 km | 16 days | World | only in its 25 km file |
| ICON-D2 | 2 km | 48 h | Germany, Switzerland, Austria, the Alps | yes |
| ICON-EU | 7 km | 5 days | Europe | yes |
| ICON | 13 km | 7.5 days | World | yes |
| AROME France | 2.5 km | 51 h | France and the western Alps | yes |
| UKV | 2 km | about 54 h | UK and Ireland | yes |
| MSM | 5 km | 78 h | Japan | no |
| MeteoSwiss ICON-CH1 | 1 km | 33 h | Switzerland and around | no |
| MET Nordic | 1 km | 57 h | Norway, Sweden, Finland | no |

- **Old ICON files.** ICON's map files (D2, EU and world) were three days
  old on Dec 3: the newest run was from Nov 30. A run that old must count
  as missing, and the app must say so.
- **Open-Meteo's own chains.** Its map joins these into chains like ours (its
  "seamless" models). The starter library, kept behind
  `render/openmeteo-starter/`, gives each model's outline. The chains:
  - HRDPS West, then HRDPS, then RDPS, then GDPS;
  - HRRR, then GFS;
  - ICON-D2, then ICON-EU, then ICON;
  - AROME, then ARPEGE;
  - UKV, then UK global;
  - MSM, then GSM.
- **The point forecast service.**
  - **Height data:** ICON-D2 gave height data at 46.5° N 8° E. The other
    models were not checked: the free daily limit was used up on the build
    machine.
  - **Time zone:** the service names the place's time zone (`timezone=auto`
    answered "Europe/Zurich").

## The starter prompt (paste first, in every new chat)

```
You are working on Tempest. I'm Kaden; I design and test, I don't read code. Talk to me in plain language.

Read CLAUDE.md, then docs/working.md, and follow it: start from the latest main, read the area guide (docs/sections/<area>.md) and my rules (docs/wishes/<area>.md) for every area you touch, work with me on your preview address, run the checks, open a pull request and merge it once GitHub's tests pass. Then tell me it's live.

The task:
```

## The order

Tasks on the same line can run in two chats at once: they touch different
areas.

| Order | Task | Areas | Needs first | Model |
| --- | --- | --- | --- | --- |
| 1st | 1. The Map layer and the grey map | Interface, Maps, Weather | | Opus, high effort |
| 1st | 2. Sources by place and time | Data | | Opus, high effort |
| 2nd | 3. Weather drawing ready for a globe | Weather, Effects | 1 | Opus, high effort |
| 2nd | 4. The clock follows the place | Data, Interface | 1, 2 | Sonnet |
| 3rd | 5. The globe and Protomaps' map | Maps | 3, Kaden's key | Opus, high effort |
| 4th | 6. Auto by area | Data, Interface | 2, 4, 5 | Opus, high effort |
| 4th | 7. Sun, night and shadows on the whole globe | Maps | 5 | Opus, high effort |
| 5th | 8. Weather everywhere | Weather | 6 | Opus, high effort |
| 5th | 9. Search and place names worldwide | Maps | 7 | Sonnet |
| 6th | 10. Layers outside their area | Interface, Weather, Data | 8 | Sonnet |
| Later | 11. A UTC setting | Interface | 4 | Sonnet |

**Before task 5, Kaden** makes a free Protomaps account and a key locked to
`1kadenfoy-bit.github.io` and `localhost`. The chat doing task 5 tells him
where to put it.

What Kaden can try along the way:

| After | He can try |
| --- | --- |
| Task 1 | The Map layer and the grey map |
| Task 5 | The globe and the world map, with weather still over BC only |
| Task 6 | Auto names the right model anywhere, and the pin reads anywhere |
| Task 8 | Weather colours everywhere |

## The tasks

Each block after the number is what to paste after the starter prompt.

- [x] **1. The Map layer and the grey map** (Interface, Maps, Weather; Opus).
  Done Dec 3, 2026.
  From docs/tasks/globe.md. Two changes (Maps rules 14, 24, 26; Interface
  rules 33, 34).
  - **The Map layer.** A new condition layer called **Map** shows just the
    map, in its own colours (terrain or satellite), with no weather.
    - **In the layer menu:** it is the first tile, with the approved Terrain
      mountain icon.
    - **When chosen:** the top bar names it, and its source button lists Auto
      and the map's source. The pin shows place · elevation. The time bar
      has no chart but still sets the time for the sun and night.
    - **No v8 design exists:** build the plainest version from the existing
      parts, and say so.
    - **On opening:** the app still starts on the layer it starts on today.
  - **The grey map.** With any other condition layer on, the whole map turns
    grey and water turns a grey blue. That covers the terrain colours,
    roads, labels and the satellite picture.
    - **Relief:** the relief shading stays, in grey.
    - **Day/night sync on:** the day, dusk, night and mountain shadows still
      show over the grey map.
    - **The layer's own colours:** they stay exactly as they are. Where the
      layer has no data, the grey map shows.
  - **Combinations to check:** dark and light themes; day/night sync off, by
    day, at dusk and at night; terrain and satellite. Every combination
    (Maps rule 24).
  - **Pictures:** the shell's pixel pictures change. Update them under Maps
    rule 24 and name it.
- [x] **2. Sources by place and time** (Data; Opus).
  Done Dec 3, 2026. The catalogue and picker are in `core/sources/` and
  `app/data/catalogue.ts`; every adapter declares its area; HRRR, RRFS
  (NAM's successor: NAM is retired and has no map files), GFS, ICON-D2,
  ICON-EU and ICON are catalogue entries; NOAA and DWD are in the credits;
  height data per model in `docs/05-data-sources.md`; the checklist and the
  format check in `docs/03-architecture.md`. Over BC the picker gives HRDPS,
  RDPS, GDPS.
  From docs/tasks/globe.md (Data rule 4). Make real the catalogue and
  resolver that docs/03-architecture.md describes.
  - **The catalogue.** Every source declares, next to its licence and
    attribution:
    - what it gives: its kind and variables;
    - where: its area outline;
    - when: reach, time steps, runs;
    - how sharp it is;
    - whether it may be stored offline.
  - **The picker.** It is pure core logic, with unit tests. For a kind, an
    area and a time, it returns the best sources:
    - models: finest first, handing over in time;
    - one-of-a-kind sources (stations, avalanche, alerts): every source with
      data for the area (Interface rule 4).
  - **Every existing adapter declares its area.**
    - Open-Meteo models: their outlines, read from the starter library
      through render/openmeteo-starter/.
    - Radar: Canada and the US.
    - ECCC alerts, stations, AQHI and observed precipitation, and Avalanche
      Canada: Canada.
    - BC Wildfire, BC names, terrain zones and the satellite picture: BC.
  - **New regional models,** as catalogue entries:

    | Region | Chain |
    | --- | --- |
    | United States | HRRR, then GFS (check whether NAM 3 km fits between; Dec 3: NAM is retired, its successor RRFS fits) |
    | Europe | ICON-D2, ICON-EU, ICON |
    | World | GDPS |

    - **Height data:** check each model's height data in the map files and
      in the point forecast service, and write it in
      docs/05-data-sources.md.
    - **Credits:** add each new maker's licence and attribution (NOAA, DWD)
      so the credits list them.
  - **Standard formats.** Check that stations and avalanche bulletins have
    nothing Canadian-only built in, so an American or European source can
    use them. The formats are in core/stations/ and core/avalanche/.
  - **How to add a source.** Write a short checklist in
    docs/03-architecture.md.
  - **In BC nothing changes on screen:** the picker gives today's chain.
    Tests prove it.
- [x] **3. Weather drawing ready for a globe** (Weather on the map and
  Effects; Opus). Done Dec 3, 2026. `?globe` on the address turns the globe
  on (`app/map/globe.ts`); without it nothing changes. The globe code is in
  `render/globe.ts`, shared by the fills (`render/grid-gl/surface.ts`) and
  the effects; the tests are `e2e/globe.spec.ts`. What was found:
  - **Where the globe is round.** MapLibre 6.18's globe is fully round up
    to zoom 11, blends into the flat map between zoom 11 and 12, and is
    flat from 12. The app opens at zoom 11, so its opening view is already
    on the ball.
  - **Heights in 3D.** For a custom layer, MapLibre's flat matrix takes
    heights in map units, while `projectTileFor3D` passes metres to both
    the ball and the flat map it blends into. `render/globe.ts` scales the
    flat matrix to take metres, so the streaks and clouds keep their height
    through the blend.
  - **3D draping** follows the globe unchanged.
  - **With ?globe** the map may zoom out to zoom 1, so the ball shows; the
    bounds stay BC's until task 5.
  - **For task 5:** in 3D on the globe MapLibre warns "calculateFogMatrix is
    not supported on globe projection" (the sky and haze); the camera in a
    tilted 3D view sits slightly differently on the globe than on the flat
    map (MapLibre's own camera, not the weather drawing).
  - **Not covered by the recorded weather:** the recorded day holds no
    colours far out (dry where the tests look, and temperature and wind
    are read only for views other tests visit), so the zoomed-out and 3D
    tests paint a checkerboard of rain into the precipitation layer and
    check each square's colour, on the flat map and the globe.
  - **Speed** (the build machine's tour, `tools/perf/tour.mjs`, recorded
    weather, software drawing with no graphics card, so only the
    comparison counts; main and the branch run back to back on Dec 4):

    | | main | branch | branch with `?globe` |
    | --- | --- | --- | --- |
    | Yardstick (the machine's own speed) | 15.3 ms | 17.6 ms | 18.5 ms |
    | One frame, flat / tilted | 290 / 315 ms | 301 / 320 ms | 399 / 466 ms |
    | Pan, pinch, tilt (fps) | 3.1, 3.1, 0.6 | 2.9, 3.4, 0.7 | 2.3, 2.2, 0.5 |
    | Drag time: steps drawn, caught up | 48 of 48, 0.63 s | 48 of 48, 0.32 s | 48 of 48, 0.46 s |

    Without `?globe` the branch matches main within the machine's own
    swing. With `?globe` a frame takes about a third longer here, part of
    it MapLibre drawing its own map on the ball; check it on the iPhone in
    task 5.
  The task as given:
  From docs/tasks/globe.md. Make the app's own weather drawing work on
  MapLibre's globe.
  - **What changes:** the precipitation, temperature and wind colours
    (render/grid-gl/), and the wind streaks and clouds (render/effects/).
  - **How:** use the globe code MapLibre hands custom layers:
    - shaderData.vertexShaderPrelude with projectTile;
    - projectTileFor3D for the streaks and clouds.

    Cut each picture into a mesh fine enough to bend with the ball. Check
    that the 3D draping (renderToTerrainTile) follows the globe.
  - **A hidden switch for testing.** Add a `?globe` switch on the address
    that turns the globe on. Without it nothing changes, and every
    screenshot stays the same.
  - **Tests.** Add browser tests with `?globe`, in 2D and 3D, zoomed out and
    in. They check that the colours sit in the right places, for example a
    known value under the pin.
  - **Speed:** report `?perf` with and without `?globe`.
- [x] **4. The clock follows the place** (Data, Interface; Sonnet). Done Dec 4,
  2026. The zone lives in `core/units/format.ts`, the pin sets it, and
  `core/geo/zone.ts` finds it from the position with `@photostructure/tz-lookup`
  (what was checked: `docs/03-architecture.md`, "The clock follows the
  place"). The speed check is in the pull request.
  From docs/tasks/globe.md (Interface rule 35). Times are shown in the pin's
  local time instead of always Pacific time.
  - **One time zone.** Keep the time zone in one place, and format every
    time through core/units/format.ts.
    - Replace the 9 hard-coded "America/Vancouver" (grep for them).
    - That includes day starts, the week strip and the scrubber.
  - **Finding the zone.** Use a small offline lookup from position to zone,
    for example a maintained "tz-lookup" package. It must work offline for
    saved areas. Record what you chose in docs/03-architecture.md.
  - **Short name.** When the zone differs from the phone's, show the zone's
    short name, as in "Wed 9 AM CET".
  - **Safety bulletins.** They keep their issue times as issued.
  - **Tests.** Test a place outside BC through the tests' own setup: the map
    stays held to BC until task 5. In BC nothing may change.
- [x] **5. The globe and Protomaps' map** (Maps; Opus). Done Dec 4, 2026.
  What was built and found (`docs/03-architecture.md`, "The globe and the
  base map"; `docs/05-data-sources.md`):
  - **The globe** is on for everyone, with no bounds, down to zoom 0 (the
    whole Earth fits on a phone; zoom 1 does not at BC's latitude). `?flat`
    draws the flat map to compare. Space: the `water` token behind the ball
    and MapLibre's own atmosphere glow at its rim (no v8 design).
  - **The hosted map, checked Dec 4 with Kaden's key:** Basemap layers
    4.15.1 (our BC files 4.15.x, the same nine layers; a North Shore zoom-15
    piece held the same features in both); the whole planet; zoom 0 to 15.
    protomaps.com and api.protomaps.com were added to the environment's
    network. The key is the repository variable `ProtomapsAPIKey`.
  - **Offline:** Protomaps' terms of use forbid keeping copies of what it
    serves ("stream catching"), so saved areas copy our own BC files as
    before and areas outside BC save the weather only. The publish keeps
    copying the BC files.
  - **Ground outside BC** comes from the same style layers as in BC (land
    cover, OpenStreetMap land use); OpenStreetMap's glaciers are added
    outside BC only. The land cover's "barren" (deserts and bare mountains
    alike) draws as bare rock: the Sahara is rock-coloured, not sand.
  - **Checked on the globe:** the pin, radar pictures, the 3D view, drawing
    an area to save and flying to a search result (their browser tests
    pass); the shell's pixel pictures did not change past their tolerance
    at the opening zoom (11), so none was refreshed.
  - **Speed** (build machine, software drawing, recorded weather, back to
    back):

    | | main | branch (globe) | branch `?flat` |
    | --- | --- | --- | --- |
    | Yardstick | 16.7 ms | 17 ms | 17.9 ms |
    | One frame, flat / tilted | 247 / 267 ms | 368 / 394 ms | 286 / 289 ms |
    | Pan, pinch, tilt (fps) | 3.7, 3.8, 0.7 | 2.6, 2.5, 0.5 | 3.7, 3.7, 0.7 |
    | Drag time: caught up | 0.53 s | 0.73 s | 0.61 s |

    The globe cost about half as much again per frame here, as in task 3.
    The cause: MapLibre's globe still bends towards the ball at zoom 11, where
    the app opens, and the bend cuts the base map's shapes finer. Its tests
    timed out on GitHub's machines. So the app's globe is round up to zoom 10
    and flat from 11 (MapLibre's own: flat from 12; `app/map/globe.ts`). At
    zoom 11 a phone's screen spans about 10 km, where the flat map's stretch
    cannot be seen. After the change: one frame 289 / 317 ms (`?flat` 265 /
    310 ms), pan, pinch, tilt 3.1, 3.2, 0.6 fps (`?flat` 3.2, 3.6, 0.6).
    The globe tests' zoomed-in views moved from zoom 11 and 11.5 to 10 and
    10.5 (round and half way, as before), and the recorded weather gained
    the pieces they read (docs/testing.md, "The Nov 28 set").
    The iPhone's `?perf` was not run in this chat.
  The task as given:
  From docs/tasks/globe.md (Maps rule 25). Needs Kaden's Protomaps key.
  - **The globe.**
    - Turn on the globe projection, which task 3 made ready.
    - Remove the map's bounds, and let it zoom out until the whole Earth
      shows.
    - **Space around the globe:** build the plainest version from the
      existing sky and haze, with colours from design/tokens.json, and say
      so (no v8 design).
  - **Protomaps' hosted map for the whole globe, BC included.** Check before
    relying on it:
    - **Data version:** it must serve the same version of the map data as
      BC's files, or the style breaks.
    - **Coverage:** it must cover the whole planet.
    - **Closest zoom:** BC's North Shore piece goes to zoom 15.
    - **Network:** protomaps.com was unreachable from the build machine on
      Dec 3. If it still is, ask Kaden to allow it in the environment's
      network settings.

    How it is wired:
    - **The key:** it goes in a GitHub repository variable read at build
      time, never typed into the code.
    - **Tests:** the browser tests keep using our own BC files (public/tiles
      from `npm run tiles`), never the internet map.
  - **Saving areas offline.** Read Protomaps' terms on storing their map on
    the phone.
    - **If allowed:** saving copies the hosted map pieces.
    - **If not:** our own BC files stay for saving BC areas, and areas
      outside BC save the weather only. Tell Kaden.
    - **The site:** if our own BC files are no longer needed for the app,
      ask Kaden before the publish stops copying them. That frees about
      680 MB.
  - **Ground colours outside BC:** as in "Recommendations that stand". BC's
    terrain zones and glaciers stay BC's own data, on top.
  - **Check on the globe:**
    - the pin, mountain shadows, radar pictures, and the rain/snow and
      freezing lines;
    - drawing an area to save (Maps rule 22);
    - the glow and water glint;
    - flying to a search result.
  - **Weather:** it stays over BC only (BC_BOX) until task 8. Say so on the
    preview.
  - **Pictures:** the shell's pixel pictures change where the map curves.
    Update them under Maps rule 25 and name it.
  - **Speed:** run `?perf` on the iPhone before and after.
  - **Docs:** update docs/01-product-brief.md, docs/03-architecture.md and
    docs/05-data-sources.md.
- [x] **6. Auto by area** (Data, Interface; Opus). Done Dec 4, 2026. What was
  built (`docs/03-architecture.md`, "Auto by area"; the "Models" and "Save
  window" rows of `docs/06-decisions-and-open-items.md`):
  - **The models** of the US and Europe joined the app's model list
    (`adapters/openmeteo-maps/models.ts`), with info cards.
  - **The choice** is made each time the map comes to rest
    (`viewSettled`). The model that led keeps the lead while it holds three
    quarters of the screen, unless a sharper class of model or Canada's
    chain holds it. HRRR's grid reaches about 50.5° N on the coast, so it
    holds the North Shore too; Canada's chain goes first there.
  - **Old runs:** older than a day and a cycle (`runTooOld`). ICON's map files
    were still from Nov 30 on Dec 4, so in the Alps Auto names ICON-D2,
    ICON-EU and ICON "too old" and shows GDPS.
  - **Missing pressure levels** are filled from the levels a model has
    (`fillLevels`), so the pin's temperature works with the US and European
    models.
  - **Not done here:** the menu lists only the screen's chain (not every
    model reaching the screen: GFS and ICON reach everywhere and would change
    BC's menu); weather colours outside BC wait for task 8; saving outside BC
    saves the area's region models' map files (precipitation checked by
    unit tests only).
  - **Tests:** `e2e/auto-area.spec.ts` on the new "world" set (Zermatt and
    Aspen), recorded on GitHub with the workflow's new `spots`, `layers`
    and `tests` inputs.
  From docs/tasks/globe.md (Interface rule 4). Auto uses the picker from
  task 2 for the area on screen.
  - **Which model.** The sharpest model whose area holds the whole screen
    starts the chain; a sliver at the edge may be left out. Zoomed out to
    the globe, that is the world model.
  - **When it switches.** It decides when the map comes to rest. It keeps
    its choice while that model still holds the screen, so nothing flickers
    while panning.
  - **Old runs.** A run that is too old counts as missing and is named, as a
    missing model is today. ICON's files were 3 days old on Dec 3.
  - **The model menu** lists Auto, then the models that cover the screen. If
    a model chosen by hand does not cover the screen, Auto stands in and the
    top bar says so.
  - **The pin** reads the best models at the pin. When they differ from the
    map's, its card names them.
  - **Saving.** A saved area saves its own region's models. "Model end" in
    the save window is the end of the area's second model.
  - **Tests.** Record a second weather set outside BC, for example
    `npm run weather:record -- --set=alps`. Tests read recorded weather only.
  - **Docs.** Update the "Models" and "Save window" rows of
    docs/06-decisions-and-open-items.md.
- [x] **7. Sun, night and shadows on the whole globe** (Maps; Opus). Done
  Dec 4, 2026. What was built (`docs/03-architecture.md`, "The sun on the
  globe"):
  - **Zoomed out** (below zoom 8) the night is a picture of the whole world,
    each place darkened by its own sun (`app/map/night.ts`, `solar.ts`), with
    the night wash's colour and strength. Close in, the wash is as before.
  - **Mountain shadows** already read the world's terrain heights: checked at
    Aspen, on the Map layer and under precipitation.
  - **Still from the middle of the screen:** the relief lighting, the sky and
    the water's shine (one screen close in spans too little to matter).
  - **Test:** `e2e/3d.spec.ts`, "sun on the globe".
  From docs/tasks/globe.md (Maps rules 26, 27).
  - **Today:** the sun is worked out for the middle of the screen
    (app/map/sun.ts), so the whole screen is day or night.
  - **Zoomed out:** the night side of the Earth darkens along the real line
    between day and night.
  - **Close in:** as now.
  - **Mountain shadows:** they work anywhere, since terrain heights cover
    the world, and they show under every layer (rule 26).
  - **Look:** keep Maps rules 18, 20, 23 and 24.
  - **Speed:** check `?perf` on the iPhone.
- [x] **8. Weather everywhere** (Weather on the map; Opus).
  Done Dec 4, 2026 (Weather rule 2: below zoom 4, the model's own 2 m values).
  From docs/tasks/globe.md. Lift the BC box (BC_BOX) so the weather colours
  cover whatever is on screen, from the models task 6 picks.
  - **Coarser grids when zoomed out.** core/geo/grid-request.ts stops at
    0.09°, which would be millions of cells for the whole Earth. Add steps
    such as 0.25°, 0.5° and 1°.
  - **The 180° line.** Split a view that crosses it in two.
  - **Point-forecast calls.** Keep the number of temperature and wind points
    per view about where it is today. That stops wide views from spending
    the point service's free daily limit, which ran out on the build
    machine on Dec 3.
  - **Terrain correction zoomed out.** If it means nothing at globe zooms,
    say what the layers show instead and ask Kaden before changing it (the
    decision "Temperature: always 2 m above the terrain").
  - **The lines.** The rain/snow and freezing lines follow.
  - **Data.** Stays polite (Data rule 1).
  - **Speed:** run `?perf` on the iPhone, zoomed out and over BC.
- [x] **9. Search and place names worldwide** (done Dec 4) (Maps; Sonnet).
  From docs/tasks/globe.md.
  - **Search.** BC names first, as now, then Open-Meteo's worldwide place
    search.
    - Check its terms and limits.
    - Widen the search box in core/search/search.ts.
  - **The pin's name outside BC.** The nearest named place from the map's
    labels; failing that, the ground type as the map draws it (Interface
    rule 9).
- [x] **10. Layers outside their area** (Interface, Weather on the map, Data;
  Sonnet). Done Dec 4, 2026. What was built (`docs/03-architecture.md`,
  "Layers outside their area"):
  - **Each source is asked only where its area reaches the screen** (or holds
    the pin): radar, avalanche bulletins and reports, ECCC's smoke forecast,
    the AQHI, BC fires, alerts, both station sources and observed rain. Where
    nothing is asked, each layer says so in the top bar, the readout or the
    details; the cursor steps through the forecast's hours so the time and
    the details still work.
  - **The scrubber's past** starts at the model's first hour outside Canada
    (decided by the pin's place; with no pin, by the screen).
  - **Satellite** asks for tiles only inside BC's box and says "no picture
    here yet" elsewhere.
  - **Test:** `e2e/layers-area.spec.ts` on the "world" set (Zermatt, Aspen,
    and a jump to Whistler): the Canadian hosts are refused and counted.
    The test map has no base map outside BC, so what it checks outside BC is
    what is asked and what the words say, not the picture.
  - **air-quality:160** failed on main because the build machine's time-zone
    data (tzdata 2026e) keeps BC on daylight time after Nov 1, 2026, so
    12:00 UTC reads 5 AM, and the test hard-wired the winter 4 AM. The test
    now asks the browser's own time-zone data.
  From docs/tasks/globe.md (Interface rule 34).
  - **Asking for data.** Each layer and overlay asks its sources only inside
    their declared areas (task 2). Elsewhere it draws nothing and the grey
    map shows. Layer tiles are never greyed out.
  - **Covered layers:** radar, avalanche, air quality (the AQHI part),
    alerts, weather stations and fires.
  - **The scrubber's past.** Outside Canada it starts at the model's first
    hour, because observed past precipitation is Canadian.
  - **Satellite.** It shows only where its picture exists. A world picture
    from the same maker (EOX) is a later source.
  - **Safety data.** Still shown exactly as issued, with source, time and
    link.
- [x] **11. A UTC setting** (Interface; Sonnet). Done Dec 5 (Interface rule 35). App settings has a "Time" row: "Place's time" (default) or "UTC". On, every time reads in UTC with "UTC" after it; alerts keep the pin's own zone, avalanche bulletins their issuer's zone. Remembered on the phone.
  A setting in app settings shows every time in UTC instead of local time.
