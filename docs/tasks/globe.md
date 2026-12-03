# Tasks: the whole world on a globe, and Auto by region

Kaden, Dec 3, 2026: "Right now this map and weather is located to BC and a
little around. I want to be able to scan the globe. That means I want the map
projection to be like a globe, i.e. the area is correct (not being stretched).
Also the weather model auto selection should account now for regions. So it
should select the best model for the area the user is looking at."

Start one new chat per task (`docs/working.md`). Paste the starter prompt, then
the task's lines. Each task's pull request ticks it off here.

**For every task:** BC keeps everything it has, with the same look, detail and
speed. Run `?perf` before and after the change, and say which decision below
the task followed.

## What Kaden gets at the end

- **The whole Earth.** Zoom out until the Earth is a ball, turn it, and zoom
  in anywhere.
- **True sizes.** Countries keep their true size and shape, so Canada no
  longer looks bigger than Africa.
- **Close in, the same as now.** Around the zoom of a ski day the map goes
  flat by itself. At that scale a globe and a flat map look the same.
- **Weather everywhere, from the sharpest model.** Auto picks the sharpest
  model for the area on screen:
  - HRDPS in Canada, as now;
  - HRRR in the United States;
  - ICON-D2 in the Alps;
  - the world model everywhere else.

  As today, Auto hands over to the next model in time when the sharp one
  ends, and marks the seam.
- **Local times.** Times read in the pin's local time (decision 2).
- **Nothing that looks broken.** Some things exist only for Canada or BC:
  avalanche bulletins, alerts, stations, fires, the terrain zones and the
  satellite picture. Outside their area they say where they work instead of
  looking broken (decision 3).

## What was checked (Dec 3, 2026)

### The map library

MapLibre GL JS 6.18, the installed version, can draw a globe
(`projection: {type: 'globe'}`). It switches back to the flat map by itself
when zoomed in.

- **Already follow the globe:** MapLibre's own layers (base map, hillshade,
  contours, lines, radar pictures, markers).
- **Need changing:** the app's own weather drawing.
  - Which: the precipitation, temperature and wind colours
    (`render/grid-gl/`), and the wind streaks and clouds
    (`render/effects/`).
  - Why: today they are drawn for the flat map only.
  - How: MapLibre gives such layers its globe code
    (`shaderData.vertexShaderPrelude`, `projectTile`, `projectTileFor3D`).
    Each picture must also be cut into a fine mesh so it bends around the
    ball.
  - 3D: the colours are painted into the terrain's tiles there
    (`renderToTerrainTile`), and should follow the globe unchanged. Still
    to check.

### The base map

The base map is cut from Protomaps' daily world file. The sizes below are
from the build of Dec 3, measured with `tools/pmtiles-extract.mjs --dry-run`:

| Zoom | Whole world |
| --- | --- |
| 0 to 4 | 6 MB |
| 5 | 9 MB |
| 6 | 30 MB |
| **0 to 6, total** | **45 MB, one file** |
| 7 alone | 146 MB more |

The GitHub Pages site has a 1 GB limit. These would fit:

- BC's map, about 680 MB;
- the satellite picture;
- a world piece to zoom 6.

A world piece to zoom 7 would not fit. Closer in than zoom 6 outside BC, the
map needs another source (decision 1).

### What is BC only today

- **Already worldwide:** terrain heights (Mapterhorn).
- **BC only:**
  - the terrain colours' zones and glaciers;
  - the satellite picture;
  - place names for search and the pin.

### Where BC is hard-coded

- the map's bounds and smallest zoom: `app/map/setup.ts`;
- the weather box, `BC_BOX`: `app/weather/fills.ts`;
- the search box: `core/search/search.ts`;
- the Pacific time zone, in 9 files (`grep -rn America/Vancouver`);
- the base map regions: `tools/regions.json`.

### Models in Open-Meteo's map files

Each model's latest run, read Dec 3. "Height profile" means its map files
hold temperature by height. The temperature and wind layers need it.

| Model | Grid | Reach | Area | Height profile |
| --- | --- | --- | --- | --- |
| HRDPS | 2.5 km | 48 h | Canada and the northern US | yes |
| RDPS | 10 km | 84 h | North America | yes |
| GDPS | 15 km | 10 days | World | yes, every 3 h, separate file |
| HRRR | 3 km | 18 h; 48 h from the 00, 06, 12 and 18 UTC runs | Lower 48 states | yes |
| GFS | 13 km | 16 days | World | only in its 25 km file |
| ICON-D2 | 2 km | 48 h | Germany, Switzerland, Austria, the Alps | yes |
| ICON-EU | 7 km | 5 days | Europe | yes |
| ICON | 13 km | 7.5 days | World | yes |
| AROME France | 2.5 km | 51 h | France and the western Alps | yes |
| UKV | 2 km | about 54 h | UK and Ireland | yes |
| MSM | 5 km | 78 h | Japan | no |
| MeteoSwiss ICON-CH1 | 1 km | 33 h | Switzerland and around | no |
| MET Nordic | 1 km | 57 h | Norway, Sweden, Finland | no |

Two warnings from that check:

- **Stale files.** ICON's map files (D2, EU and the world one) were three
  days old on Dec 3: the newest run was from Nov 30. The app must treat a
  run that old as missing, and say so.
- **Short HRRR runs.** Most HRRR runs reach only 18 h.

### Open-Meteo's own chains

Open-Meteo's own map already joins these into chains like the app's. The
starter library calls them "seamless" models and gives each model's outline:

- HRDPS West, then HRDPS, then RDPS, then GDPS;
- HRRR, then GFS;
- ICON-D2, then ICON-EU, then ICON;
- AROME, then ARPEGE Europe, then ARPEGE World;
- UKV, then the UK Met Office's 10 km global;
- MSM, then GSM.

The starter library is kept behind `render/openmeteo-starter/`.

### Open-Meteo's point forecast service

- **Height profile:** ICON-D2 returned one at 46.5° N 8° E. The other models
  could not be checked: this build machine had used up the free daily limit.
- **Time zone:** the service names the place's time zone. Asked with
  `timezone=auto`, it returned "Europe/Zurich".

## Decisions for Kaden

Each decision has a recommendation, and the tasks follow it unless Kaden says
otherwise. Kaden: tell the chat doing the task if you choose differently.

1. **The map up close, outside BC.**
   - **Recommended: Protomaps' hosted map** for zoom 7 and closer outside
     the BC pieces.
     - *Look:* the same map data as BC, so it keeps the same look: roads,
       peaks, trails, water.
     - *Cost:* free for personal, non-commercial use, about a million map
       pieces a month.
     - *Key:* it needs a key from a free Protomaps account. The key sits in
       the app, as map keys always do, and is locked to the app's address.
     - *Privacy:* Protomaps sees which map pieces are asked for, as
       Mapterhorn and Open-Meteo already do.
     - *Offline:* an area saved outside BC keeps its weather. Whether the
       hosted map may also be saved must be checked in Protomaps' terms.
   - **Or more self-hosted regions,** added by hand like BC (for example the
     Alps). They work offline and need no key. The site's 1 GB limit leaves
     room for about one more region the size of BC.
   - **Or nothing.** Outside BC the map stops getting sharper after zoom 6.
     The weather still works.
2. **Which clock.**
   - **Recommended: the pin's local time.** A day in the Alps reads in Alps
     time. When that differs from the phone's time, the zone's short name
     shows, as in "Wed 9 AM CET".
   - **Or:** always the phone's time.
3. **Layers that only work in some places.** Where each one works:

   | Layer | Works in |
   | --- | --- |
   | Radar | Canada and the US |
   | Avalanche | Canada |
   | Alerts | Canada |
   | Weather stations | Canada |
   | Observed past precipitation | Canada |
   | Fires | BC |

   Air quality's smoke (CAMS) works everywhere; its AQHI is Canadian.
   - **Recommended: the layer stays in the menu.**
     - While the screen is outside its area, its tile is dimmed, with where
       it works under its name ("Canada only").
     - Choosing it there says "No radar here" in the status line.
   - **Or:** the layer leaves the menu outside its area.
4. **The world model.**
   - **Recommended: GDPS stays the world model** in Auto, as today. It has
     the height profile the temperature and wind layers need. ECMWF IFS
     stays a choice for precipitation.
   - **Or:** ICON (13 km, with a height profile).
5. **Where two areas overlap.** For example, HRDPS reaches into the northern
   US, and ICON-D2 and AROME both cover the Alps.
   - **Recommended: Canada first,** since the brief says "Canadian data
     first", then the order in task 4. The order can be changed later in one
     list.
6. **The pin when you look elsewhere.**
   - **Recommended: the pin keeps its place** and reads the best models
     there. When those differ from the map's models, its card names its
     model, as it does now.
   - **Or:** the pin moves to the middle of the screen when you stop on a
     far-away area.
7. **Ground colours outside BC.**
   - **Recommended:**
     - forest, grass, wetland, sand, urban and water come from the base
       map's own land-cover data;
     - glaciers come from the base map's OpenStreetMap outlines (Maps rule
       15 keeps the government outlines inside BC);
     - there are no treeline or alpine zones outside BC (Maps rule 7: never
       assume a terrain type).
8. **Search outside BC.**
   - **Recommended: Open-Meteo's place search,** listed below the BC
     results. It covers the world, is free, and comes from the same provider
     as the weather.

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
| 1st | 1. Weather drawing ready for a globe | Weather, Effects | | Opus, high effort |
| 1st | 2. The clock follows the place | Data, Interface | | Sonnet |
| 2nd | 3. The globe and the world map | Maps | 1 | Opus, high effort |
| 3rd | 4. Models by region | Data, Interface | 2, 3 | Opus, high effort |
| 3rd | 5. The map up close outside BC | Maps | 3, decisions 1 and 7 | Sonnet |
| 4th | 6. Weather everywhere | Weather | 4 | Opus, high effort |
| 4th | 7. Search and place names worldwide | Maps | 5 | Sonnet |
| 5th | 8. Layers that only work in some places | Interface, Weather, Data | 6 | Sonnet |

What Kaden can try along the way:

- **After task 3:** the globe and the world map, with weather still over BC
  only.
- **After task 4:** Auto names the right model wherever you look, and the
  pin reads anywhere.
- **After task 6:** weather colours everywhere.

## The tasks

Each line after the number is what to paste after the starter prompt.

- [ ] **1. Weather drawing ready for a globe** (Weather on the map and
  Effects, Opus).
  From docs/tasks/globe.md. Make the app's own weather drawing work on
  MapLibre's globe:
  - **What changes:** the precipitation, temperature and wind colours
    (render/grid-gl/), and the wind streaks and clouds (render/effects/).
  - **How:**
    - use the globe code MapLibre hands custom layers
      (shaderData.vertexShaderPrelude with projectTile, and projectTileFor3D
      for the streaks and clouds);
    - cut each picture into a mesh fine enough to bend with the ball;
    - check that the 3D draping (renderToTerrainTile) follows the globe.
  - **Hidden switch:** add a `?globe` switch on the address that turns the
    globe on for testing. Without it nothing changes, and every screenshot
    stays the same.
  - **Tests:** add browser tests with `?globe`, in 2D and 3D, zoomed out and
    in. They check that the colours sit in the right places, for example a
    known value under the pin.
  - **Speed:** report `?perf` with and without `?globe`.
- [ ] **2. The clock follows the place** (Data and Interface, Sonnet).
  From docs/tasks/globe.md, decision 2. Times are shown in the pin's local
  time instead of always Pacific time.
  - **One zone:** keep the time zone in one place and format every time
    through core/units/format.ts. Replace the 9 hard-coded "America/Vancouver"
    (grep for them), including day starts, the week strip and the scrubber.
  - **Finding the zone:** check a small offline lookup from position to
    zone, for example a maintained "tz-lookup" package. It must work offline
    for saved areas. Record what you chose in docs/03-architecture.md.
  - **Short name:** when the zone differs from the phone's, show its short
    name.
  - **Bulletins:** safety bulletins keep their issue times as issued.
  - **Tests:** cover a place outside BC through the tests' own setup (the
    map is still held to BC until task 3). In BC nothing may change.
- [ ] **3. The globe and the world map** (Maps, Opus).
  From docs/tasks/globe.md. Turn the globe on and open the world (Maps rule
  25):
  - **Globe:** projection globe, as task 1 made ready. Remove the map's
    bounds, and let it zoom out until the whole Earth shows.
  - **World map piece:**
    - add a world base map piece to zoom 6 (about 45 MB) through
      tools/regions.json and tools/build-basemap.mjs, published with the
      rest;
    - BC's pieces stay as they are;
    - previews read the base map from the main site, so this piece reaches
      previews only after this task merges.
  - **Space around the globe:** there is no v8 design for it. Build the
    plainest version from the existing sky and haze, with colours from
    design/tokens.json, and say so.
  - **Check on the globe:**
    - the pin, the mountain shadows, the radar pictures, the rain/snow and
      freezing lines;
    - drawing a box to save (Maps rule 22);
    - the glow, the water glint, and fly-to from search.
  - **Weather:** still only over BC (BC_BOX) until task 6. Say so on the
    preview.
  - **Pictures:** the shell's pixel pictures change where the map now
    curves. Update them under Maps rule 25 and name the rule.
  - **Speed:** run `?perf` on the iPhone before and after.
  - **Docs:** update docs/01-product-brief.md and docs/03-architecture.md.
- [ ] **4. Models by region** (Data and Interface, Opus).
  From docs/tasks/globe.md, decisions 4, 5 and 6. Auto picks the sharpest
  model for the area on screen (Interface rule 4, widened Dec 3).
  - **The regions:** give the model registry (adapters/openmeteo-maps/models.ts)
    a list of regions, finest model first, each handing over in time to the
    next:

    | Region | Chain |
    | --- | --- |
    | Canada | HRDPS, RDPS, GDPS (as now) |
    | United States | HRRR, then GFS (check whether NAM 3 km fits between) |
    | Europe | ICON-D2, ICON-EU, ICON |
    | World | GDPS |

    For each model, record:
    - its outline, from the starter library through
      render/openmeteo-starter/;
    - its reach and time steps;
    - which layers it can serve. Temperature and wind need a height profile:
      check each model in the map files and in the point service.

    Write what you found in docs/05-data-sources.md, with the licence and
    attribution of each new maker (DWD, NOAA), so the credits list them.
  - **The choice:** pure core logic, with unit tests.
    - The sharpest model whose outline holds the whole screen starts the
      chain. A sliver at the edge may be left out.
    - Zoomed out, that is the world model.
    - Auto decides when the map comes to rest, and keeps its choice while
      that model still holds the screen. Nothing flickers while panning.
  - **Old runs:** a run that is too old counts as missing and is named, as a
    missing model is today. ICON's files were 3 days old on Dec 3.
  - **The model menu:** lists Auto, then the models that cover the screen.
    If a model chosen by hand does not cover the screen, Auto stands in and
    the top bar says so.
  - **The pin:** reads the best models at the pin (decision 6).
  - **Saving:** a saved area saves its own region's models. "Model end" in
    the save window is the end of the area's second model.
  - **Tests:**
    - record a second weather set outside BC, for example
      `npm run weather:record -- --set=alps`;
    - tests read only recorded weather.
  - **Docs:** update the "Models" and "Save window" rows of
    docs/06-decisions-and-open-items.md.
- [ ] **5. The map up close outside BC** (Maps, Sonnet).
  From docs/tasks/globe.md, decisions 1 and 7.
  - **Hosted map:**
    - beyond zoom 6, outside the BC pieces, read the hosted map;
    - first check it serves the same version of the map data as BC's
      pieces, or the style breaks;
    - the key goes in a GitHub repository variable read at build time,
      never typed into the code;
    - tests keep using BC's own files only.
  - **Ground colours outside BC:** as in decision 7.
  - **Peaks and trails:** names and heights come from the hosted map, as in
    BC.
  - **Credits:** add the source.
  - **Saving offline outside BC:** follow what Protomaps' terms allow, and
    record it in docs/05-data-sources.md.
- [ ] **6. Weather everywhere** (Weather on the map, Opus).
  From docs/tasks/globe.md. Lift the BC box (BC_BOX) so the weather colours
  cover whatever is on screen, from the models task 4 picks.
  - **Coarser grids when zoomed out:** core/geo/grid-request.ts stops at
    0.09°, which would be millions of cells for the whole Earth. Add steps
    such as 0.25°, 0.5° and 1°.
  - **The 180° line:** split a view that crosses it in two.
  - **Temperature and wind nodes:** keep their number per view about what it
    is today, so wide views do not spend the point service's free daily
    limit. That limit was used up on the build machine on Dec 3.
  - **Zoomed out to the globe:** if terrain correction means nothing there,
    say what the layers show instead and ask Kaden before changing it (the
    decision "Temperature: always 2 m above the terrain").
  - **Lines and data:** the rain/snow and freezing lines follow. Data stays
    polite (Data rule 1).
  - **Speed:** run `?perf` on the iPhone zoomed out and over BC, before and
    after.
- [ ] **7. Search and place names worldwide** (Maps, Sonnet).
  From docs/tasks/globe.md, decision 8.
  - **Search:**
    - BC names first, as now, then Open-Meteo's place search for the world;
    - check its terms and limits;
    - widen the search box in core/search/search.ts.
  - **The pin's name outside BC:** the nearest named place from the map's
    labels. Failing that, the ground type, as the map draws it (Interface
    rule 9).
- [ ] **8. Layers that only work in some places** (Interface, Weather on the
  map, Data; Sonnet).
  From docs/tasks/globe.md, decision 3.
  - **Areas in the adapters:** each adapter carries the area it covers next
    to its licence:
    - radar: Canada and the US;
    - avalanche, alerts, stations, observed past precipitation: Canada;
    - fires: BC.
  - **Layers and overlays outside their area:** do as decision 3 says.
  - **The scrubber's past:** outside Canada it starts at the model's first
    hour.
  - **Satellite:** shown only where its picture exists.
  - **Stay as now:** safety data is still shown exactly as issued, with its
    source, time and link.
