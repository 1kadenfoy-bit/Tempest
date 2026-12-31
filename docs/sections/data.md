# Area guide: Data

Where the numbers come from:
- the forecast models and their runs;
- new data sources, turned into the app's standard shapes;
- caching and the one read path;
- saved areas for use without signal;
- recorded weather for the dev server and the tests.

Read `docs/working.md` first. It covers the round with Kaden, recorded
weather, the preview address and the checks.

## Its files

The exact list is `data` in `docs/sections/sections.json`.

| Area | Files |
| --- | --- |
| Runs, the time line joining the models, the pin's series | `app/data/forecast.ts`, `app/data/profile-source.ts` |
| Fetching politely and keeping answers | `app/data/api-cache.ts`, `kept-fetch.ts`, `connection.ts`; map file pieces kept on the phone: `render/openmeteo-starter/kept-blocks.ts`; terrain already seen: `public/sw.js` |
| Open-Meteo map files and point API, ECCC precipitation analysis | `adapters/openmeteo-maps/`, `adapters/openmeteo-api/`, `adapters/eccc-geomet/hrdpa*`, the US's `adapters/nws-rfc-precip/`, `render/openmeteo-starter/` |
| The source catalogue and its picker (Data rule 4): what each source gives, where, when, how sharp, offline; the model chains | `core/sources/` (picker, areas), `app/data/catalogue.ts` (the list), each adapter's `source`, `adapters/openmeteo-maps/catalogue.ts` (the models); `docs/03-architecture.md`, "The resolver" and "How to add a source" |
| Store, time, grid requests; the run timetable and retries (when to ask again, Data rule 1) | `core/store/`, `core/time/` (`run-schedule.ts`, `retry.ts`), `core/geo/grid-request*` |
| Saved areas and the region file; the app's offline copy | `app/offline/`, `core/offline/`, `core/region-file/`, `public/sw.js` (stamped per build by `tools/stamp-sw.ts`, so each version installs whole) |
| Recorded weather | `app/data/recorded.ts`, `app/data/recorded-replay.ts`, `public/recorded-sw.js`, `tools/record-weather.mjs`, `tools/record/`, `recorded/`; the workflow `.github/workflows/record-weather.yml` |
| Browser tests | `e2e/offline.spec.ts`, `e2e/models.spec.ts`, `e2e/consistency.spec.ts`, `e2e/requests.spec.ts` (the server budget: runs early on every branch); `e2e/kept-pieces.spec.ts` (nothing downloaded twice across openings); the sequences (Nov 28): `e2e/signal.spec.ts` (signal lost mid-load), `e2e/new-run.spec.ts` (a new run while open), `e2e/save-interrupted.spec.ts` (closed mid-save), `e2e/update.spec.ts` (a new version over the offline copy); shared readers `e2e/readings.ts`, `e2e/save-area.ts` |
| The data viewer page | `data-viewer.html`, `app/data-viewer/` |

## Showing work without the app

Data work often has nothing to see in the app yet. Show Kaden:
- tables of what a source returns, in the chat;
- the source's output on the data viewer page (`data-viewer.html`): a plain
  map with the features, plus a table.

Drawing a new source nicely in the app belongs to another area (read its
guide and rules too):
- Weather on the map for weather, avalanche, air quality and fire;
- Maps for places and routes;
- Interface for weather alerts.

## Wide views without the point service (Dec 23, 2026)

From zoom 4 to about 8 the map's nodes are hundreds of kilometres apart. When the point service
cannot be asked (the free limit is spent, the phone holds requests back for more than 3 s, or it
failed twice in a row) the hour shown is read from the map files, each node's own cell only
(`readPlaces` in `render/openmeteo-starter/om-reader.ts`), the same numbers. Before, a fine model
(HRDPS, HRRR) was left empty there. It costs about 8 MB an hour of forecast per model, so the next
hour is not read ahead.

## How a new source joins

Example: plane routes.
1. **Check it first:** terms, licence, attribution, rate limits, whether it
   may be saved offline, CORS for a browser.
   - Record what you found in `docs/05-data-sources.md`.
2. **New server:** Kaden must allow its host in the environment's network
   settings. Name the host.
3. **An adapter** in `adapters/<source>/` turns it into one of the five
   standard shapes (`docs/03-architecture.md`, "How to add a source"):
   - its `source` declares its kind, variables, area, time, sharpness and
     offline use for the source catalogue (`app/data/catalogue.ts`);
   - it carries the source's licence and attribution as metadata (the credits
     screen is built from it);
   - it comes with recorded answers in `fixtures/` and unit tests.
4. **New variable names** go in `core/vocabulary.ts` (shared), with one
   name, one unit and one meaning.

## Asking inside the area (Dec 4, globe task 10)

A source is asked only inside its declared `area` (`core/sources/area.ts`: `boxOfBounds`,
`touches`, `areaContains`). The declared area is the source's promise; a wrong one now means
requests that never happen, so keep each adapter's `area` honest.

## Recorded weather

The Data area keeps the recorded sets.
- `npm run weather:record -- --set=<name> --description="..."` records one:
  the tour (layers, spots, hours, the summary), then every browser test on
  the new set, each filling what it reads (`docs/testing.md`, "Recording a
  set that covers every test");
  - add `--add` to add to an existing set (only while its runs still exist);
  - add `--spots=` and `--layers=` to choose the tour, `--tests=` to run only
    some test files, `--step=tour|tests|merge` for one step.
- **Better on GitHub:** the "Record weather" workflow (Actions › Record
  weather › Run workflow) records on GitHub's machines and opens a pull
  request with the set and its report. The cloud chat machine's share of the
  point service can be spent (refused all day on Nov 27).
- A piece of a map file is replayed from any recorded pieces that hold its
  bytes (`app/data/recorded-replay.ts`), so a change in how files are read
  does not need a new recording.
- Record interesting days when they come: a storm, a big wind, deep cold. Tell
  Kaden.
- **When the Open-Meteo daily limit is spent** (shared by every chat), the
  recorder reads the map files instead. It still works, but it is slower and
  bigger.
- **The "world" set** (Dec 4, globe task 6): Zermatt and Aspen, for Auto by area outside BC (`e2e/auto-area.spec.ts`) and layers outside their area (`e2e/layers-area.spec.ts`, which needs no new answers). Recorded on GitHub with the workflow's `spots`, `layers` and `tests` inputs: `spots=zermatt,aspen`, `layers=precipitation,temperature,wind`, `tests=e2e/auto-area.spec.ts`. A test picks it with `test.use({ weather: 'world' })`; the dev server with `?weather=world`.
- **The "everywhere" set** (Dec 4, globe task 8): Seymour, then zoomed out to North America and across the 180° line, for `e2e/everywhere.spec.ts`. Recorded on GitHub with `spots=seymour`, `layers=precipitation,temperature,wind`, `tests=e2e/everywhere.spec.ts` (10 MB; recorded again Dec 22, 2026, since the Dec 4 one held only one of the models on screen zoomed out). Zoomed out (below zoom 4) the map reads the model's own surface values from the map files on a coarse grid (`adapters/openmeteo-maps/surface-field.ts`, 64 kB blocks for wide boxes), never the point service.
- **Where a set's files live** (Kaden, Dec 11, 2026): `meta.json`,
  `index.json` and `bodies.json` are in git; the answers' bytes
  (`bodies*.bin`) are GitHub release files, one release per set, named in
  `bodies.json` with each file's size and checksum. `npm run weather:get`
  (`tools/recorded-weather.mjs`) fetches what is missing or outdated; it runs
  by itself before `npm run dev` and before the browser tests. The Record
  weather workflow uploads a new set's files (`publish`); the "Recorded
  weather files" workflow uploads any a release lacks. Sets recorded before
  Dec 11 also stay in git's history; nothing was rewritten.
- **Size:** keep sets to tens of MB; each download costs every machine that
  runs the tests. The recorder reports the size and stops over 120 MB on disk
  (`--max-mb=`; Kaden, Nov 28: a set covering every test is about 110 MB).

## Rules for this area

- **One read path for live and saved data.** Offline is not a separate mode.
- **Respect each source's limits and terms.** Cache politely, and never fetch
  in the background.
- **Stale data is shown with its age, never hidden.**
- **Layers never see a provider.** They ask by variable name.
