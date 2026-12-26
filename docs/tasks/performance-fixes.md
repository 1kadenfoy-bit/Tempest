# Tasks: the performance fixes

From the performance report (`docs/reports/performance/report.md`, "Fix
list"), Nov 27, 2026. One new chat per task (`docs/working.md`): paste the
starter prompt, then the task's lines. Tick a task off here in its own pull
request.

**The rule for all of them (Kaden, Nov 27):** speed only. Nothing may look or
behave differently. Any trade-off is offered to Kaden, never made.

## The starter prompt (paste first, in every new chat)

```
You are working on Tempest. I'm Kaden; I design and test, I don't read code. Talk to me in plain language.

Read CLAUDE.md, then docs/working.md, and follow it: start from the latest main, read the area guide (docs/sections/<area>.md) and my rules (docs/wishes/<area>.md) for every area you touch, work with me on your preview address, run the checks, open a pull request and merge it once GitHub's tests pass. Then tell me it's live.

The task:
```

## The order, and what can run at the same time

The same area runs one task at a time: the tasks share files. Two chats at once
is fine across different lines of this table.

| Order | Maps | Weather on the map | Data | App start and timers (`app/main.ts`) | Effects |
| --- | --- | --- | --- | --- | --- |
| 1st | **1. The glow** (every frame: 25–31 ms → 17 ms without it, Dec 10) | 2. Rain or snow height | **14. Weather file to the grid, off the main thread** (Dec 10: the globe's 2–6 s freezes) | | |
| 2nd | 3. Mountain shadows, then 16. The phone's memory | 7. Retry a failed layer | 6. No silent 90 s wait, then 9. Read variables together, then 17. The pin's forecast time | 8. Weather starts with the map | 13. Clouds' cost |
| 3rd | 4. One terrain-height reader | 10. Wind smoothing | 12. Installed app's first start | 5. Time slider draws what it has | |
| 4th | 15. Slow frames on the globe | | | 11. No redraws while untouched | |

Model: **Opus, high effort**, for 1 to 4 and 13 to 16 (work done off the main thread
or on the graphics chip; easy to get subtly wrong). **Sonnet** for the rest.

After 1 to 4, run the `?perf` tour on the iPhone again and compare with the
report.

## The tasks

Each line after the number is what to paste after the starter prompt.

- [x] **1. The glow without copying the frame back** (Maps, Opus). Done Dec 11: drawn on the graphics chip into the map's own frame (app/map/glow.ts), the same steps and strength; at rest within 4 shades of 255 of the old glow except the pin's label, which no longer takes the glow's tint (Kaden chose that, Maps rule 29).
  Performance fix 1 in docs/reports/performance/report.md: make the same glow
  (app/map/bloom.ts) inside the map's own drawing on the graphics chip, with no
  copy of the frame back to the processor. Same look, the same strength (Maps
  rules 19, 21, 23), and no white pulse while panning. Compare screenshots at
  rest pixel by pixel, and `?perf` with and without `&off=bloom`, before and
  after.
- [x] **2. Rain or snow at real height off the main thread** (Weather, Opus). Done Dec 11: worked out in a worker (app/weather/lines.ts), the same numbers to the bit (app/weather/lines-worker.test.ts), and not again when nothing it reads changed. On the build machine's pan, its time on the main thread went from about 1.3 s to 0.03 s.
  Performance fix 2: run levelLine and its inputs in a worker, and skip it
  when nothing it reads changed. Same numbers: add a unit test comparing the
  worker's output with today's (decision "Rain or snow", Nov 16).
- [x] **3. Mountain shadows off the main thread** (Maps, Opus).
  Performance fix 3: the shadow mask (app/map/shadows.ts, shadow-mask.ts)
  worked out in a worker, with the pixels handed over directly instead of
  through a PNG. Same mask, colour and opacity (Maps rules 18, 20, 23).
  Done Dec 11, with task 4: worked out in a worker (app/map/shadow-worker.ts)
  that keeps the grid, so a moving sun sends only the sun; the pixels go to
  the map as they are. The same picture (a unit test compares it with the
  page's old one cell for cell; the map's pixels at Whistler, flat and in 3D,
  match before and after). On the build machine's tour at midday, the
  shadows' time on the main thread went from 1.8 s to 0.34 s (what is left is
  shrinking the heights before handing them over).
- [x] **4. One terrain-height reader, in a worker** (Maps, Opus).
  Performance fix 4: read the heights under the view once, off the main
  thread, and share them among shadows, rain or snow, temperature and wind.
  Reuse the terrain tiles the map already downloaded where possible. Same
  heights.
  Done Dec 11: the heights come from the map's own terrain worker
  (maplibre-contour's, which already downloads, decodes and keeps the tiles
  for the hillshade, contours and 3D; app/map/elevation.ts). No second
  download, no decoding on the main thread, no second cache (42 MB); its
  cache is 64 tiles. The same heights: compared on ten tiles from Whistler to
  the whole globe, no point differs. A tile the worker cannot give (offline,
  where only the page reaches the saved copies) is read on the page as
  before. On the build machine's tour, the terrain heights' time on the main
  thread went from 1.1 s to 0.19 s (copying rows into the view's mosaic).
  The fills and the shadows still build their own mosaic (their margins and
  sharpness differ); they share the tiles.
- [x] **5. The time slider draws each step it already has** (app start and
  timers, with Weather; Sonnet). Done Dec 26: precipitation, temperature and wind
  are drawn at most every 0.1 s while the time is dragged, from memory only
  (`drawHeldStep`, app/weather/fills.ts).
  Performance fix 5: when a step's weather is already in memory, draw it at
  once while dragging or playing. Keep the short wait only for steps that must
  be downloaded. Same steps; one time cursor.
- [x] **6. Don't hold a map layer back silently** (Data, Sonnet). Done Dec 10: a map request that would wait over 3 s on the phone's own count reads the map files at once (a wide view, where the files are not read, keeps its wait).
  Performance fix 6: the map's requests no longer wait up to 90 s for the
  allowance (app/data/api-cache.ts, profile-source.ts). The map takes the
  map-file route at once (decision "Temperature data", M4); saving keeps the
  long wait. Stay under the free limits.
- [x] **7. Try a failed weather picture again by itself** (Weather, Sonnet). Done Dec 10: a piece that did not come is asked again after 3, 6, 12, 24, 48 and 96 s (app/weather/fills.ts, pieceMissing).
  Performance fix 7: a failed fill (updateFills) asks again with the same
  back-off the pin's forecast uses.
- [x] **8. Start the weather while the map loads** (app start, with Data;
  Sonnet). Done Dec 26: the place, the runs and the pin's forecast are asked
  for as soon as the map exists, and the weather is drawn once the plain ground
  is in, or 1.2 s later on a slow connection (app/main.ts).
  Performance fix 8: ask for the newest runs, HRDPS's description, the decoder
  and the location at start, not after the map's first picture. Nothing is
  drawn before the map exists; one read path.
- [ ] **9. Read a weather file's variables together** (Data, Sonnet).
  Performance fix 9: readNativeBox reads them at the same time, like
  readBoxFast does for saving. Same numbers; keep the starter library behind
  render/.
- [ ] **10. Wind's ground smoothing once per view** (Weather, Sonnet).
  Performance fix 10: smoothGround (core/wind) once per view, in a worker or
  kept between steps. Same smoothing.
- [ ] **11. Nothing redrawn while untouched** (Interface and app start;
  Sonnet).
  Performance fix 11: the time chart and run age redraw only when what they
  show would change. Find the redraws seen once on the phone. The age still
  updates when it changes.
- [ ] **12. The installed app's first start fetches the map first** (Data,
  Sonnet).
  Performance fix 12: public/sw.js keeps every file as now, but fetches the
  test pages' files after the map and weather have loaded.
- [ ] **13. The clouds' cost** (Effects, Opus).
  Performance fix 13: profile the clouds and cut work that doesn't show.
  Same look (Effects rule 4).
- [x] **14. Fit the weather file to the map grid off the main thread** (Data,
  with Weather on the map; Opus). Added Dec 10 from the phone's speed test
  (docs/reports/performance/speed-test-dec-10.md): on the globe and after long
  jumps, `regridNative` (render/openmeteo-starter/index.ts, called from
  app/weather/fills.ts) froze the app for 2 to 6 s at a time, 41 s in one
  tour. Run it in a worker with the same code, so the same numbers (a unit
  test compares them), and keep the starter library behind render/. When
  zoomed out, the "mean" version walks every point of a global model: work
  only over the part on screen. Check with `?perf` on the phone: "Turn the
  globe" and "Back to BC" should have no stop over 0.2 s from this step.
  Done Dec 11: in two workers (render/openmeteo-starter/regrid.ts), the same
  numbers to the bit (regrid-worker.test.ts). Zoomed out, the time went into
  finding where each cell of the bent-grid models (HRDPS, RDPS, HRRR) falls,
  again for every variable; now once per file: six variables of one HRDPS
  file, 1.47 s of work before, 0.33 s now, none of it on the main thread.
- [x] **15. Find the slow frames on the globe** (Maps, Opus). Added Dec 10
  from the feature check (docs/reports/performance/speed-test-dec-10.md):
  panning the globe, frames of about 82 ms, almost none of it MapLibre's
  drawing or the app's layers; and one 4.4 s frame zooming out to the globe.
  Time the parts of MapLibre's frame before it draws (which pieces cover the
  globe, label placement, terrain) with `?perf`, find the cause, and fix it
  without changing the look. Labels off did not remove it.
  Done Dec 11: MapLibre's frame is now timed in parts (app/perf/frame-timing.ts).
  The time was not MapLibre's: "the map moved" listeners run inside its frame,
  and the weather's refresh while moving (twice a second) did its planning
  there: cutting the screen into each model's region worked out each of
  about 600,000 squares' latitude and longitude every time (now once per row
  and column), and the air quality layer, the model picker and the runs to
  fetch still tested model outlines edge by edge (now the quick test of task
  18, in core/sources/area.ts). The same answers (plan-index.test.ts compares
  with the old code on every model's outline). On the build machine's tour,
  the app's work inside the globe's frames went from about 1.0 s to 0.25 s,
  and the worst frame turning the globe from 90 to 37 ms (zooming out 119 to
  43 ms, the Alps 69 to 16 ms). "Layers on the globe" keeps its slow frames
  here: that is the 3D wind streaks drawn in software on this machine.
- [x] **16. The phone reloads the page during the speed test** (Maps, with
  Data; Opus). Added Dec 11 from two phone runs
  (docs/reports/performance/speed-test-dec-10.md, "Two more runs"): Safari
  reloaded the page once at Manning Park and once on the globe, most likely
  out of memory. The Dec 10 17:53 run, before the Whistler, pin and Manning
  steps, reached the end. Likely parts: the terrain-height pictures (107 in
  Whistler's mountain to range alone) and the globe's large weather files.
  Find what the app holds on to after a place is left, and let go of what
  is not on screen, without anything looking different or loading again
  where you are looking. Safari does not report memory: measure on the build
  machine (Chromium's memory figures) and check on the phone that `?perf`
  reaches the end.
  Done Dec 11 (docs/reports/performance/memory-dec-11.md): the contour
  library kept decoded terrain pictures alive after its cache let them go
  (fixed as the app is built, tools/vite-plugin-contour-fix.ts; its cache 48
  tiles instead of 100), the wind's smoothed ground was kept for past places,
  and terrain pictures are let go at once. On the build machine the contour
  worker stays at 45–80 MB instead of 200, and the page's process in BC is
  100–250 MB lower. The globe's peak is not lower: reading fewer models at
  once there is a trade-off offered to Kaden. Measured with
  `node tools/perf/memory.mjs --kaden`.
- [ ] **17. Time the pin's forecast; why the village took 9 s** (Data,
  Sonnet). Added Dec 11 from the pin drops (performance rule 16): the pin
  shows its value in about 20 ms, but its whole forecast took 2.1 s on
  Whistler Peak and 9.2 s in the village. The stopwatch does not time the
  pin's download (`pinSeries` in app/data/profile-source.ts), so the file
  cannot say whether the service was slow or the app waited. Add the
  stopwatch there (only with `?perf`), find where the time goes, and fix it
  if it is the app's.
  Timed Dec 11 (the cause waits for Kaden's next `?perf` run): "Pin
  forecast: first model" (what the readout waits for), "…: point service
  (model)" (the pin's own request, retries included), "…: waiting out the
  per-minute limit", "…: from the map files" and "…: waiting to ask again"
  (the app's own retry, 3 s then 6 s: the village's 9.2 s is exactly two).
  On the build machine, after the service refused for its per-minute limit,
  the pin's forecast came from the map files and took 5 to 29 s; this
  machine shares its address with others, so the limit is not Kaden's.
- [x] **18. Auto by area plans the screen faster** (Data, Opus). Added Dec 11
  from Kaden's phone run on fix 2's preview: once rain or snow left the main
  thread, "Auto by area: plan the screen" (app/weather/source-plan.ts,
  core/sources/plan.ts) led most of the remaining stops while moving the map
  in BC, 0.06 to 0.12 s each. Done Dec 11: each pick tested the spot against
  every edge of each model's outline; now each outline's edges are filed by
  latitude, and a spot reads only the edges that can count. The same picks
  (adapters/openmeteo-maps/plan-index.test.ts compares with the old test on
  every model's outline); the screen's mask at Whistler, 108 ms before, 6 ms
  now on the build machine.
- [x] **19. Map layers nobody sees** (Maps). Added Dec 26: Kaden noticed layers
  loading on top of each other. In 3D over Canada, twelve finer parts of the
  flat ground (soft zone edges, the forest's grain, towns) were loaded and
  painted, then covered whole by the landscape picture. They are now drawn only
  where that picture leaves ground in sight: outside Canada, offline, with 3D
  landscapes off, or where a piece did not come (app/map/landscape.ts,
  `showUnder`).
- [x] **20. The ground painted three times over in 3D** (Maps and Weather).
  Added Dec 26: Kaden's phone closed the app low and tilted in the mountains.
  That view holds the most graphics memory: about 280 MB of textures over
  Whistler (zoom 15, tilted 75°) on the build machine, 201 MB of them the
  painted ground. The radar's layer stands over the buildings, apart from the
  other painted ones, so every piece of ground had one texture more for it,
  also with another layer on show. It is now off while it shows nothing: 210
  MB, and the ground 134 MB (e2e/radar.spec.ts counts the paintings). The
  camera backing into a slope added nothing. That this was what closed the app
  is likely, not proven: Safari does not say why it reloads.
- [x] **21. Two hitches from the phone's speed test** (Snow and Data). Added
  Dec 26. The cornices' shapes were worked out again in one go each time new
  ground came in (22 to 47 ms a time): now at most about 3 ms in a picture, the
  old ones staying until the new are done. "Auto by area: plan the screen"
  (114 to 133 ms on a change of layer): the last six plans are kept, so a plan
  made for one layer serves the others for the same view.
- [ ] **22. Map pictures let go as soon as they are used** (Maps). Added Dec 26.
  The map library leaves each picture it has put on the graphics chip to the
  browser's own clean-up (up to 60 held, 30 MB, after a flight to Whistler),
  and keeps up to 50 spare textures of each size. Measure on the phone's kind
  of browser first.
