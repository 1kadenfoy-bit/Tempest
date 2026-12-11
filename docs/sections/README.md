# Area guides

How work is done is in [`docs/working.md`](../working.md): one chat per round
of changes, which merges its own pull request. Since Nov 27 there are no
section chats and no lead; the areas below are only a way to divide the app,
its files and its tests.

- **The area guides** (`maps.md`, `interface.md`, `weather.md`, `effects.md`,
  `data.md`, `performance.md`): what each part of the app is, its files, and
  its rules. Read the ones for the areas your task touches, with Kaden's rules
  for them (`docs/wishes/<area>.md`).
- **[`sections.json`](sections.json):** which files belong to which area.
  Browser test files are not listed there: each names its area(s) on its
  first line (`// Area: weather`, or `shared`). `npm run check:section -- <area>`
  uses both (through `tools/lib/sections.mjs`) to run that area's browser tests
  and those of every area whose files changed, and lists the other chats'
  open branches and the files they share with yours. `tools/sections.test.ts`
  fails when a file has no owner. Files under `shared` (the app's start, shared
  state, the layer template, the variable list, units, packages, settings,
  the docs) belong to no area: change them when the task needs it and say why
  in the pull request.

## The areas

| Area | Guide | Covers |
| --- | --- | --- |
| Maps | [maps.md](maps.md) | Base map, terrain, 3D terrain and buildings, place names and search, map pieces and downloads, how the map moves |
| Interface | [interface.md](interface.md) | Everything around the map: top bar, sheet, scrubber, panels, menus, cards, settings, summary window, theme, the Notification Centre and weather alerts |
| Weather on the map | [weather.md](weather.md) | Each weather layer from colours to numbers: fills, colour ramps, legends, lines, radar, stations, readouts, charts, cards; avalanche, terrain ratings, air quality and fire, shown exactly as issued |
| Effects | [effects.md](effects.md) | Animated weather over the map: rain, snow, clouds, wind streaks, in 3D |
| Data | [data.md](data.md) | Where the numbers come from: models, runs, new sources, caching, saved areas, recorded weather |
| Performance | [performance.md](performance.md) | How fast the app opens, moves and answers on Kaden's phones: the `?perf` tour, measures, the fix list |

There was a Safety area until Nov 22: its layers moved to Weather on the map
and its weather alerts to Interface, with the rule that safety data is shown
exactly as issued.

## Which area for what

| Kaden wants to change… | Area |
| --- | --- |
| How the map looks and moves: base map colours, roads, labels, peaks, trails, terrain shading, contours, 3D terrain and buildings, zoom and gestures, place search | **Maps** |
| Anything around the map: top bar, menus, panels, the sheet, the time scrubber's controls, detail card layout, settings, the summary window, light and dark theme, fonts, icons | **Interface** |
| What a weather layer shows: its colours on the map, its legend, its chart, its readout, its cards' content, its settings; the freezing and snow lines, radar, weather stations; new weather layers (cloud, sun, snow) | **Weather on the map** |
| Moving weather drawn over the map: falling rain and snow, drifting cloud, wind streaks, 3D effects | **Effects** |
| Where the numbers come from: models and runs, new data sources, caching, saved areas and offline, recorded weather days | **Data** |
| Avalanche forecasts and terrain ratings, wildfires, air quality and smoke | **Weather on the map** |
| Weather alerts (the bell and the Notification Centre) | **Interface** |
| Why the app is slow, how fast it opens or moves, frame rates | **Performance** |

A round may touch several areas: read each one's guide and rules. The way
something looks inside a layer's chart or card is that layer's (Weather on
the map); the frame around it is the Interface's.

## Where the areas meet

| Connection point | Where |
| --- | --- |
| Variable names and units ("temperature at 2 m, °C"), data shapes | `core/vocabulary.ts` (shared): one name, one unit, one meaning |
| Layer template: readout, legend, chart, cards, settings | `layers/contract.ts` (shared) |
| Shared app state and the calls between parts | `app/state.ts` (shared) |
| The map's stacking order (what draws under what) | the `load` handler in `app/main.ts` (shared) |
| A new layer joins the app | the list in `app/main.ts` (`S.layers`) and, if it fills the map, `updateFills` in `app/weather/fills.ts` |
| Panels, cards, switches, icons | `app/shell/` (Interface) |
| Units formatting | `core/units/` (shared; one place) |
| Colours, sizes, type | `design/tokens.json` (Kaden's only) |

## Pages without the whole app

- `spike.html` (`app/spike/`): the phone test page.
- `effects.html` (`app/effects-lab/`): the effects lab, to judge effects on
  their own.
- `data-viewer.html` (`app/data-viewer/`): a source's output as a table and on
  a plain map.

They have no settings and no time cursor: code reading `S.*` must cope with a
missing part (`docs/working.md`, "Lessons").
