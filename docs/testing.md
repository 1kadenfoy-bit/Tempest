# The tests: what they check, in what order, and what could still go wrong

Nov 27, 2026 (Kaden's round on the tests). How the checks before a merge work,
and a list of what could go wrong in the app with the test that guards each
one, or "not covered" where none does yet.

## What runs before a merge

| Step | What | Time |
| --- | --- | --- |
| Typecheck, lint | The code is consistent; the architecture rules hold | under a minute |
| Unit tests | The calculations, without a browser (572 checks on Dec 11) | under 20 s |
| Browser tests | The app itself at 390 × 844, on recorded weather | about 10 min on each of 5 GitHub machines (Dec 11) |

**The order (Kaden, Nov 27): the tests most likely to fail go first,** on
each machine:
1. the tests that failed on the branch's last run;
2. the test files of the areas the branch changed, and on every branch the
   server budget (`e2e/requests.spec.ts`, below), which any change can trip;
3. the rest.

A machine stops at the first step that fails, so a run that is going to fail
says so in minutes. `npm run test:plan` shows the plan for a working copy;
`tools/test-plan.mjs` makes it. The machines' shares are balanced by how long
each file takes (`e2e/durations.json`), so they finish together. A runner can
be half as fast again as another, so the numbers are for balancing, not
promises.

**Five machines, measured times (Dec 11).** The run of main on Dec 11 took 23
minutes: the shares were built from guesses made Nov 28 to Dec 10 (the borders
zoom tests were guessed at 44 minutes and took 13), so one machine had 15
minutes of tests and another 10. One machine also spent 6 minutes installing
the browser's system libraries, which it already had. Now:
- `e2e/durations.json` holds the times measured in that run (48 minutes of
  tests in all), and each CI machine keeps its times as the run's
  `timings-<machine>` file. Refresh the numbers from a green run of main with
  `node tools/durations.mjs --run=<run id>`, never by hand.
- Five machines instead of four: about 10 minutes of tests each, plus 2 to 3
  of setup. Not six: with three chats at once, three runs of six machines
  would take 18 of the account's 20 machines.
- The system libraries are installed only when the kept browser cannot start.

**Which area a test belongs to.** Each test file names its area(s) on its first
line (`// Area: weather`, or `shared` for the whole app). The area check, the
test plan and the unit test that every file has an owner
(`tools/sections.test.ts`) read it through `tools/lib/sections.mjs`. A new test
file needs no edit to `docs/sections/sections.json`.

## The test files

One line each; the sections further down are dated notes on how they came
about. Minutes are from the Dec 11 run of main (`e2e/durations.json`).

| File | Area | Min | What it checks |
| --- | --- | --- | --- |
| `trees-3d.spec.ts` | maps | 2 | 3D trees around The Black Tusk: there close in, gone from far off, and their switch. The dry interior's pines at Kamloops from the land cover (read live), and the season picker |
| `3d.spec.ts` | maps | 1.3 | The map is always in 3D and its compass; flat only where there is no graphics chip; 3D buildings, the night side of the globe |
| `air-quality.spec.ts` | weather | 0.9 | Air quality from CAMS and ECCC as issued, with fires, the source menu and the save panel |
| `alerts.spec.ts` | interface | 0.2 | Weather alerts at the pin: the bell and its count, only when there is one; the window |
| `ates.spec.ts` | weather | 0.5 | Avalanche terrain ratings: the button, outlines, zones, taps, light theme and 3D |
| `auto-area.spec.ts` | data | 0.4 | Auto picks the models for the area on screen (the Alps, Colorado, the globe) |
| `avalanche.spec.ts` | weather | 1.5 | Avalanche regions and danger as issued, reports, light theme, saved-only mode, where forecasts end |
| `borders.spec.ts` | weather | 1.1 | Where a model ends: grey beyond a hand-picked model, the US border, source menus |
| `borders-zoom-precipitation.spec.ts`, `-temperature`, `-wind` | weather | 4.2, 3.1, 5.3 | Each layer on Auto zoomed from 10 to 3 and back: always a fill, a labelled border (shared steps in `borders-zoom.ts`) |
| `clouds.spec.ts` | weather | 1.6 | The Clouds card at the pin, with the clouds drawn along the route; an overcast covers the map (flat, tilted, globe) and See-through shows the ground again; in 3D it clears a round space and the clouds behind stand (made-up air: no recorded set holds humidity by height) |
| `lost-graphics.spec.ts` | maps | 0.9 | The phone takes the map's drawing away: the app loads again by itself, with the weather, the place and the time; with Find open it waits for the Map tab |
| `content-policy.spec.ts` | shared | 1 | The browser runs only the app's own files (`tools/vite-plugin-content-policy.ts`), and no layer runs into that rule |
| `consistency.spec.ts` | data | 3.7 | The numbers on screen never change with zoom, taps, time zone or units |
| `details.spec.ts` | interface | 0.4 | The details cards for temperature and precipitation |
| `effects.spec.ts` | effects | 0.1 | The effects lab: wind particles draw, follow and pause |
| `everywhere.spec.ts` | weather | 0.8 | Zoomed out: the model's own 2 m temperature; drawing across the 180° line |
| `globe.spec.ts` | weather, effects | 4.4 | Colours sit in the same place on the globe as on the flat map; streaks on the ball |
| `kept-pieces.spec.ts` | data | 1.3 | The next hours are there before the slider reaches them; reopening the app downloads no weather or terrain twice; a changed file is read afresh |
| `layers-area.spec.ts` | weather | 0.5 | Outside BC and Canada no Canadian source is asked; crossing the border |
| `models.spec.ts` | data | 0.3 | The model menu and falling back from a missing model |
| `my-hikes.spec.ts` | maps | 1.5 | The Trips tab: saving a hike with its day and start, marking it done and back, backup and restore |
| `new-run.spec.ts` | data | 0.6 | A new run arriving while the app is open never mixes two runs |
| `offline.spec.ts` | data | 2.5 | A saved area works with no signal, for every layer |
| `perf.spec.ts` | performance | 1.8 | At rest the app does no work; memory does not grow; taps start short work |
| `phone-tests.spec.ts` | shared | 1.5 | The phone test page (`spike.html`) runs every check |
| `place-clock.spec.ts` | interface | 0.1 | The clock follows the place (Zurich time abroad, nothing changes in BC) |
| `radar.spec.ts` | weather | 0.4 | Radar frames on the one cursor, the loop, every frame drawn in order from a slow source, the pin's value, the network's edge |
| `requests.spec.ts` | data | 1.7 | A session, then an hour untouched, stays within each server's budget |
| `routes.spec.ts` | maps | 4 | The Find tab, its filter window, a trip's page, drawing and editing a route, where its heights come from |
| `save-interrupted.spec.ts` | data | 2.3 | Closing the app mid-save leaves nothing half saved |
| `search.spec.ts` | maps | 0.4 | Place search in BC and worldwide, no results, no connection |
| `settings.spec.ts` | interface | 0.6 | Units, theme, credits, save for offline, UTC times |
| `shell.spec.ts` | interface | 1.6 | Where everything sits (pixel pictures); the swipe between layers; the one cursor |
| `signal.spec.ts` | data | 0.4 | The signal drops mid-load and comes back |
| `cameras.spec.ts` | weather | 0.5 | Cameras: the switch, markers that never cover each other, a resort camera opening its own picture in the panel, a highway camera's pictures, a missing picture, cameras in the US and the Alps from the copied lists, Japan's pictures by their time, a panorama, offline |
| `stations.spec.ts` | weather | 1.1 | Weather stations: markers, panels, units, offline; the US, Alps and BC snow networks |
| `summary.spec.ts` | interface | 0.7 | The Summary layer: seven days and a tile for each layer, whose numbers come once (not the valley's wind first); a day is tapped, a tile opens its layer |
| `temperature.spec.ts` | weather | 0.1 | Temperature: menu, fill, readout, summary, week values |
| `update.spec.ts` | data | 2.4 | A new app version over an old offline copy still opens without signal, and takes over only once the app has finished opening |
| `weather-lines.spec.ts` | weather | 2 | The freezing and rain/snow lines show on every layer and stay put while zooming |
| `wind.spec.ts` | weather | 1.7 | Wind: fill, streaks, readout, chart, cards; a missing piece is asked again |

**Flat or in 3D in the tests** (Dec 23). The app is always in 3D (Maps rule 1),
except on a machine that draws without a graphics chip, where it stays flat:
that is most test machines, so most files check the flat map. `?3d` in the
address asks for the 3D map there; the files that check something in 3D use it
(`3d`, `globe`, `ates`, `avalanche`, `stations`). The page also says what is
hard to read from a picture: `data-snow-line` (the day's snow line in metres),
`data-peak-tags` (peaks wearing a value) and `data-hike-pins` (hikes on the map).

Locally, `npm run check:section -- <area>` runs last time's failures first,
then the area's tests and those of every other area whose files changed.

## Recorded weather is strict

The tests run on a recorded day (`recorded/default`: Nov 28, 2026, 07:00 UTC,
which is Fri Nov 27, 11 PM in BC; before Nov 28, Nov 20). Until Nov 27,
anything the recording did not hold was fetched live. Open-Meteo deletes a
run a few days after it is made, so those tests passed for a week, then
waited minutes and failed. That is why the wind, saved-area and phone-tests
checks were red on main. Now an answer not in the recording is refused at
once, and the test's log lists what was missing:

```
[wind: …] 24 answer(s) not in the recorded weather "default" (a new set must cover them …)
```

The fix for those three was a new recording that covers what they read
(`docs/tasks/test-upkeep.md`, task 3: the Nov 28 set, below).

## Recording a set that covers every test (Nov 27)

**A piece of a file is found by what it holds, not only by how it was asked.**
The map-file reader asks for byte ranges of each file. Before, an answer was
found only by its exact range, so a reader that asked slightly different
pieces found nothing. Now the replay answers any range whose every byte the
recording holds: inside one recorded piece, or across pieces that touch or
overlap (the same recorded bytes, so the same numbers). A file's size is
answered from any recorded piece of it. One lookup does this for the tests
(`e2e/recorded.ts`) and the dev server (`public/recorded-sw.js`):
`app/data/recorded-replay.ts`, with its unit tests. The Nov 20 set's missing
pieces were truly missing (not other ranges of recorded ones), so the three
tests stayed red until the Nov 28 recording.

**The tests record what they read.** `npm run weather:record -- --set=<name>`:
1. the tour: each layer at each spot, the hours played through, the forecast
   summary where the summary tests press (200, 300 on the screen at Mt
   Seymour) (`tools/record/tour.spec.ts`);
2. every browser test on the new set with `RECORD=<set>`: what the set lacks
   is asked live and kept, so the phone tests page, the saved area, the
   consistency checks' views and any new test are covered without changing
   the recorder. Live-weather tests run on the set too. A check that fails
   does not stop its test while recording (it is "soft"), so the test still
   asks for everything it reads; the failures are listed;
3. the merge into `recorded/<set>/`, each body kept once (the answer files
   then go in a GitHub release, `bodies.json` names it: `docs/sections/data.md`,
   "Where a set's files live"), and a report: the
   size (on disk and in git), what the servers refused (not recorded), and
   whether a model's newer run came out during the recording (which would mix
   two runs: record again).

**On GitHub: the "Record weather" workflow** (Actions › Record weather › Run
workflow; `.github/workflows/record-weather.yml`). The tour on one machine,
the tests on four at once, then the merge and a pull request with the new
set, its report in the description, and the tests started on it (GitHub does
not start them on a pull request a workflow opened). It stops without a pull
request when the set is over the size limit (120 MB on disk unless changed; the Nov 28 set: 109 MB, about 75 MB in git). For the
pull request to open, Settings › Actions › General › "Allow GitHub Actions to
create and approve pull requests" must be on; otherwise the set is still
pushed to a `record/…` branch and the run says so.

**The server budget keeps its refused case.** `e2e/requests.spec.ts` now
refuses a pin's forecast away from your location itself, instead of relying
on the set to lack it: a set recorded by every test holds the forecasts at
the places other tests drop pins, which are the same places.

## Report pictures

Tests that take report pictures (avalanche, ATES, air quality, stations,
summary) now save them in `test-results/reports/`. Before, every run rewrote
about 25 pictures under `docs/reports/`, ready to be committed by mistake. To
refresh the pictures in `docs/reports/` on purpose: `REPORTS=1 npx playwright test <file>`.

## The server budget (Nov 27, Data rule 1)

**`e2e/requests.spec.ts`: does the app ask the servers more than it needs
to?** A normal session on recorded weather: open, every layer, the pin
dropped in three places and back, the time dragged and Now, the Summary
layer, Temperature at that last pin, then an hour left
open and untouched (the page's clock fast-forwarded), then on to just after
HRDPS's next run could exist (worked out from the runs the set holds, so it
fits any recorded day; Nov 28). The test answers the point forecast at your
location only, so at the dropped pins the point service refuses (busy), as
it does when it is overloaded: the refused case is part of the session on
purpose. About 3 minutes. It fails when:
- a server is asked more than its budget in the session;
- anything at all is asked between 10 and 60 minutes of the untouched hour;
- more than 20 answered requests are asked again in the same words;
- HRDPS's next run is not looked for within 10 minutes once it could exist,
  or RDPS's is looked for before it could (the timetable in
  `docs/05-data-sources.md`, "How often the app asks").

It also checks that "The forecast service is not answering" is on screen once
the retries stop, and prints the whole table in its log.

**The counts, measured Nov 27 on the build machine** (the same session; the
session before the fix did not end on Temperature):

| Server | Before: session | Before: the untouched hour | After: session | After: the untouched hour | Budget |
| --- | --- | --- | --- | --- | --- |
| Open-Meteo point API (forecasts) | 114 to 156 | 99 to 138 | 33 | 18, all in the first 10 min | 45 |
| Open-Meteo point API (which run it serves) | 7 | 6 | 1 | 0 | 2 |
| Open-Meteo air API | 0 | 0 | 0 | 0 | 5 |
| Open-Meteo map files (pieces and sizes) | 7,810 to 8,191 | 5,425 to 5,808 | 1,927 to 2,168 | 0 | 2,800 |
| Open-Meteo map files (each model's newest run) | 35 | 30 | 5 | 0 | 6 |
| ECCC (radar, smoke, observed rain, AQHI, alerts) | 211 | 0 | 201 | 0 | 260 |
| Avalanche Canada | 3 | 0 | 3 | 0 | 5 (8 from Dec 18, Kaden: conditions reports, fatal incidents, warned areas) |
| BC (fires) | 2 | 0 | 2 | 0 | 4 |

**The same request asked twice.** Before: answered requests asked again
4,776 extra times (the map files' sizes, each asked 33 to 34 times: the reader
kept only 64 files' sizes, fewer than one pin's series reads), and refused ones
1,458 extra times (the dropped pin's temperature 99 times in the hour, every
minute, plus the map-file pieces read for it each time). After: 9 and 177 extra
(the refused pin's forecast 21 times in all, every one in the first minutes,
then the app stops and says so).

**What the map files' count is.** Most of the map-file pieces are the
dropped pins' rain and snow amounts for the next 48 hours, read from the map
files because the point service refuses there. With the service answering,
those are a few point requests instead.

**Nov 28: the new day showed what a refusal really cost.** The Nov 20 set
lacked most map-file pieces at the dropped pins, so the app's reads there
failed fast and the counts above looked small. The Nov 28 set holds them (the
tests recorded them), and the same session then asked for **30,612 map-file
pieces and 61 point forecasts**: on Precipitation, a briefly refused pin read
its whole air profile hour by hour from the map files (about 6,000 pieces a
pin), and the longer models' amounts too. Kaden chose (Nov 28, Data rule 3)
that a brief refusal reads only the quick part from the map files (the next
48 hours of amounts) and waits for the service for the rest, as Temperature
already did; reading everything from the files stays for long outages (the
daily limit). Measured on the build machine, Nov 28 set:

| Server | Before the fix | After | Budget |
| --- | --- | --- | --- |
| Open-Meteo point API (forecasts) | 61 | 31 | 45 |
| Open-Meteo map files (pieces and sizes) | 30,612 | 426 | 2,800 |
| ECCC | 179 | 179 | 260 |

The other servers were unchanged and within budget.

## Polite tests (Dec 10, Data rule 1)

The app may use its share of the forecast service freely; the tests must be
polite (Kaden, Dec 10). Each test opens a fresh browser, and the app in it
keeps its own count of Open-Meteo's free limits (600 calls a minute, 5,000
an hour per address; `app/data/api-cache.ts`), so tests running at once on
one machine, or one after another, could together go over. That is how the
borders set lost answers on Dec 5 and Dec 10, and why its wind test failed.

`e2e/pace.ts` keeps one count for every test process on a machine (a file in
the temporary folder): at most 300 calls a minute and 3,000 an hour, well
under the service's limits, since GitHub's machines may share an address
and the app's own count comes on top. It only applies when a test reaches
the live service: while a set is recorded, and with `WEATHER=live`. Recorded
weather never waits.
- The app's forecast requests wait in the app, before they are sent: the
  test puts `window.tempestPace` in the page and `app/data/api-cache.ts`
  waits on it after its own count. Held on its way instead, a request would
  use up the app's 15 s time limit and count as dropped. A phone never has it.
- Air quality and place search (also counted by Open-Meteo) wait on their
  way (`e2e/recorded.ts` while recording, a route with `WEATHER=live`).
- When the count is full, the test log says `[pace] ... waiting N s`.

**A failed piece is asked again (fix 7).** If part of a view still does not
come (refused or timed out with no time given to ask again), the map asks
again by itself after 3, 6, 12, 24, 48 and 96 s, saying "part of the map did
not load · trying again shortly", and only then "not available · move the
map to try again". The borders zoom test fails on "did not load" as well as
"busy" and "not available", so it passes only on a set that holds every
answer. `e2e/wind.spec.ts` ("a piece that did not come") refuses the service
and hangs the map files for 45 s, then checks the chart never said "not
available" and that wind fills by itself once the service answers.

## New tests (Nov 27)

**`e2e/consistency.spec.ts`: is the number on screen the right one?** It
compares the app with itself, so it holds whatever the weather is:
- zooming in close, out over BC, panning and tilting never change the pin's
  value, its height, the summaries, the week, the legend or the chart;
- quick taps end on the last choice: layers switched one after another
  without waiting, the pin dropped in three places in a row, the time dragged
  then Now, each ends with exactly the answer reached slowly;
- a phone set to another time zone shows the same times and days of a BC pin,
  named with BC's zone ("PDT"), since the pin's clock is not the phone's (rule
  35, Dec 4);
- the data's age ("6 h old") matches the run and the clock;
- imperial units show the same weather, correctly converted.

**`e2e/perf.spec.ts`: speed checks that hold on any machine** (frame rates are
measured on the phone with `?perf`):
- untouched, the app does no work: no map redraws, no downloads, no busy
  stretches (Performance rule 6);
- hidden, it does nothing at all;
- going round the layers four times does not keep taking memory (rule 7);
- the work each tap starts stays under 0.2 s, a layer switch under 1 s
  (rules 4 and 5). Measured Nov 27 on the build machine: menus 5 to 7 ms, the
  sheet 36 ms, a layer switch 81 ms.

**Every browser test now runs in BC's time zone,** like Kaden's phone. GitHub's
machines are on UTC, so before, a mistake that only shows in BC time could not
show up in a test.

**Times that depend on the time-zone data (Dec 4).** A test that names a clock
time in winter must not hard-wire BC's offset: the machine's time-zone data
decides it. The build machine's (tzdata 2026e) keeps BC on daylight time after
Nov 1, 2026, so 12:00 UTC reads 5 AM there and 4 AM on a machine with older
data. `air-quality` ("ECCC, AQHI as issued") builds the expected hour from the
browser's own data. The app is right to follow the device's data.

**Layers outside their area (Dec 4, globe task 10).** `e2e/layers-area.spec.ts`
(set "world"): at Zermatt no Canadian or BC source is asked on any layer
(the hosts are refused and counted), each layer says why it is empty, and the
scrubber has no past; at Aspen radar is asked and nothing else Canadian; the
past follows the pin across the border.

## Model borders (Dec 5)

**`e2e/borders.spec.ts` (set "borders": Squamish and the US border, zoomed
out; recorded Dec 5 by these tests on GitHub's machines with the Record
weather workflow: `spots=seymour`, `layers=precipitation,temperature,wind,air-quality`,
`tests=e2e/borders.spec.ts`. The cloud chat machine had used up the forecast
service's daily limit that day).**
- **The zoom glitch:** Temperature, Wind and Precipitation on Auto, centred on
  Squamish, zoomed from 10 to 3 and back by half steps. At every zoom the map
  names the sources it draws, and nothing says the service is busy or not
  available. At zoom 3 the border is on screen with "HRDPS 2.5 km" and the
  other side named; at every zoom the top bar says "beyond the line" exactly
  when a labelled line shows above the sheet and the map's credits; from zoom
  8 in there is no border.
- **HRDPS picked by hand** with the pin on Hawaii, at zoom 3 (at 3.5 HRDPS's
  edge runs under the sheet, where no label is put): only HRDPS on the map,
  "HRDPS ends here", the time line HRDPS's alone (48 h at most, "Beyond
  HRDPS"), the pin "Outside HRDPS" with no value borrowed.
- **The US border** at (-120, 42), zoom 4: "HRDPS 2.5 km" and "HRRR 3 km" on
  the line (HRRR is used there although RDPS covers the whole screen: Auto
  looks up the best model for every part of the screen); at (-120, 47) HRRR by hand shows only HRRR and "HRRR ends here".
- **Every layer's menu:** all ten models for precipitation, temperature and
  wind, grouped "Covers this view" / "Elsewhere", ECMWF IFS saying "no terrain
  detail" on temperature and wind; air quality, radar, avalanche and the map
  list their sources under the same groups.
- **ECMWF IFS by hand on temperature:** its own 2 m value on the map and at the
  pin, "no terrain detail" in the top bar.
- **Air quality on Auto:** RAQDPS, CAMS beyond, the line between them.
- **A pin on the open sea** (36° N, 142° W) reads "0 m" and its value. Kaden,
  Dec 5: "the pin should just use the elevation of that body of water". The
  terrain service has no tile over the open sea (it answers 404); before, the
  pin's wheel spun for good. Lakes and the coast have tiles with the water's
  own height.

The set was recorded again on Dec 10 (20:37 UTC), with the polite tests
(above): 941 answers, 57.9 MB on disk, about 40 MB in git. The forecast
service refused 1 request (429), against 6 on Dec 5 and 8 on Dec 10's first
try, and every check passed while it was recorded. No model's run changed
during the recording.

**One file per zoom test (Dec 10).** On GitHub's machines the zoom tests
take 10 to 15 minutes each (Temperature 13.6, Wind over 15), and the whole
borders file ran on one machine, over its time limit. Each layer's zoom test
is now its own file (`e2e/borders-zoom-temperature.spec.ts`, `-wind`,
`-precipitation`, sharing `e2e/borders-zoom.ts`), so the four machines share
them; the other borders tests stay in `e2e/borders.spec.ts`. The machines'
limit went from 35 to 45 minutes (`.github/workflows/ci.yml`). Each zoom test may take 25 minutes on recorded weather (15 before): about 30 s a step on GitHub's machines, 29 steps.

**The Dec 5 failure, fixed (Dec 10).** On the Dec 5 set, "Wind, Auto: a fill
at every zoom" failed: answers refused while recording were missing, so Wind
stopped filling at about zoom 8.5 on the way out and said "Wind for this view
is not available" until the map moved. Three changes fix it: the tests now
share one polite count (above), so the recording holds the answers; a piece
that does not come is asked again by itself (fix 7); and the test now fails
on "did not load" too, so it cannot pass on a set with gaps.

**Replay of point requests (Dec 5).** Which points go in one request depends
on how fast the answers come, so a replay could ask for a group the
recording never asked for. `e2e/recorded.ts` now puts such an answer together
from recorded answers to the same question that hold each point. The app
also waits for points another read is already asking for instead of asking
again (`app/data/profile-source.ts`).

**Found while recording (Dec 5): the request count's clock.** The tests hold
the date still at the recording's moment. The app counts its point-service
requests against the free limit per minute; with the date still, a minute
never passed, so once Wind zoomed out had filled the count every request
waited the full minute (a minute per view, the zoom test ran out of time).
The count now runs on a clock that keeps moving (`app/data/api-cache.ts`).
On a phone nothing changes.

**Found while recording (Dec 5): a per-minute refusal read the map files.**
When the service said "too many this minute", the map read every point from
the map files (minutes at zoom 8, so the test ran out of time) and, with the
date held still, the end of the wait was already past. Now the map waits for
the next minute, on the page's own clock, and asks once more; only then does
it read the files.

`radar` and `avalanche` each gained an edge test (ECCC's network area; where
Avalanche Canada's regions end, with the danger colours unchanged).

**Tests changed because Kaden's rule changed (Dec 5).** "A hand-picked model
shows only that model; no stand-in": `auto-area` (HRDPS picked in Colorado
was stood in for by Auto and said "HRDPS does not cover this view"; now the
map is grey there and the top bar says where HRDPS covers) and `models` (the
same, for the menu). "The menu lists all sources, grouped": the menu checks in
`auto-area` and `models` now read both groups instead of only the models that
cover the view.

## The weather on the globe (Dec 3, globe task 3)

**`e2e/globe.spec.ts`: do the weather's colours sit in the right places on
MapLibre's globe?** Each check opens the same view twice, on the flat map and
with `?globe`, hides the base map so only the weather is drawn, and reads the
colours at the same places on the ground (the map's own `project()`, which
knows the globe):
- **2D, zoomed in, real weather:** temperature around the pin at zoom 11
  (the globe fully round) and 11.5 (half way to flat); the pin's value is the
  same on both;
- **2D, zoomed out:** a checkerboard of rain painted into the precipitation
  layer over BC, at zoom 4.6 on both maps and at zoom 2.5 on the whole ball:
  each square has rain or none where it should, in the same colour;
- **3D terrain:** the same checkerboard, close in on the pin and far out,
  draped over the terrain on both maps;
- **the effects:** the wind streaks move and are drawn on the ball, close in
  and far out, with the clouds on.

The recorded day holds no colours far out (dry where the tests look, and
temperature and wind are read only for views other tests visit), so the
zoomed-out and 3D checks paint the checkerboard instead of reading the
weather. Taking the globe code out makes the checks fail (tried Dec 3).

## What could go wrong, and what guards it

### Is the data correct, and is it shown correctly?

| What could go wrong | Guarded by |
| --- | --- |
| The pin's value changes when the map is zoomed, panned or tilted (heights read at the view's zoom, a fill's value read as the pin's) | `consistency`: zooming… never change the numbers |
| A late answer for an earlier choice lands on top of the latest one (layer, pin, time) | `consistency`: quick taps |
| A time or day shown in the phone's own time zone instead of the pin's | `consistency`: time zone; `place-clock` (a pin in Switzerland reads Zurich time, named, and its days start at Zurich midnight; a BC pin shows no name); all tests in BC time |
| The data's age wrong (day boundaries, UTC versus local) | `consistency`: the data's age |
| A unit converted in one place and not another | `consistency`: imperial units; `settings`: units everywhere |
| Saved (offline) numbers differ from the live ones | `offline` |
| Safety data re-scored or recoloured | `avalanche`, `alerts`, `air-quality` (ECCC's own colours and words) |
| Readouts blended between model steps | `shell`: one cursor (steps are whole hours) |
| Auto picks the wrong model past HRDPS's end | `offline` (RDPS past HRDPS), `models` |
| A screen that reaches past a model's area loses its fill or says the service is busy (the Dec 5 zoom glitch); a source change not marked | `borders` (zoom 10 to 3 and back on three layers; the US border); unit tests (`core/sources/plan.test.ts`, `adapters/openmeteo-api` 400 answers) |
| A source picked by hand borrows values from another | `borders`, `auto-area` (grey outside, the pin "Outside HRDPS") |
| The weather's colours misplaced or missing on the globe (`?globe`), flat or in 3D | `globe` |
| The source catalogue's picker gives BC a different chain, or picks a source outside its area (Data rule 4) | unit tests (`app/data/catalogue.test.ts`: HRDPS, RDPS, GDPS over BC's box and places; `core/sources/catalogue.test.ts`: the picker and the outlines of BC, Canada and the US); `models` and `offline` in the browser |
| Recorded weather quietly replaced by live (tests pass, then break days later) | strict recorded weather (above) |
| The app asks the free servers more than it needs to (the same answer again before new data could exist, retries that never stop), using up the shared limits (Data rule 1) | `requests`: the server budget |
| A new run is looked for later than before (the timetable too late) | `requests`: HRDPS looked for within 10 min once possible; unit tests (`core/time/run-schedule`): never later than the fastest run seen Nov 20 to 27 |
| The forecast summary's totals differ from the hours charted | **not covered** in the browser; unit tests cover the sums |
| Snow/rain split or freezing line wrong at height | unit tests (`core/precip`, `core/temperature`) only |

### Is the app fast enough?

| What could go wrong | Guarded by |
| --- | --- |
| The map redraws, or something downloads, while untouched | `perf`: untouched |
| Work goes on while the app is hidden (battery) | `perf`: hidden; `wind`: streaks pause |
| Memory grows with each layer switch until Safari reloads the page | `perf`: memory |
| A tap starts too much work at once | `perf`: the work a tap starts |
| Frame rates while panning or playing | **not on GitHub** (software drawing); `?perf` on the phone |
| Load time | **not on GitHub**; `?perf` on the phone (rule 1: under 7 s) |

### Sequences that could cause trouble

| What could go wrong | Guarded by |
| --- | --- |
| Layer switched while the last one is loading | `consistency`: quick taps |
| Pin moved again before its forecast came | `consistency`: quick taps |
| Time dragged, then Now | `consistency`: quick taps; `shell`: one cursor |
| Signal lost while a layer or the forecast loads | `signal` (before the runs are known, and while the map and the pin's forecast load); `stations`, `search` (no connection) |
| Search: a place abroad, BC's names first, one source down, and the pin's name outside BC (a stand-in label and ground, since the test map has none there) | `search` (Dec 4, globe task 9). Its typing step now types the word in one instant: with real key presses 60 ms apart, a busy page stalled past the 300 ms pause and "Seym" was searched, so the test failed now and then |
| A new run lands while the app is open (every 10 minutes) and the readout mixes two runs | `new-run` (the next HRDPS run made from the recorded one) |
| The app closed or reloaded while saving an area | `save-interrupted` |
| A new version of the app installed over an old offline copy | `update` (a second version served at the same address) |
| The forecast service refuses (limits) and the pin waits forever | `requests`: temperature at a refused pin is asked six times in about 3 minutes, then the app stops and says "The forecast service is not answering · move the pin to try again" (before Nov 27 it asked every minute for good); `models` (model unavailable). The map-file route for temperature is still used only once the service is out for hours (performance task 6) |

### Found while writing these tests

- **Fixed: the charts' look depended on the last draw.** A line setting left
  by one draw (round line ends) carried into the next, so the temperature
  chart's dotted 0° line was drawn differently on the first draw and on every
  redraw after it, for example after zooming. Found by the zoom check; each
  draw now starts fresh (`app/shell/scrubber.ts`, `app/summary/summary-window.ts`).
- **Three of the four tests failing on main (Nov 27) failed for one reason:**
  the recording was missing what they read (above). Not an app bug; green
  since the Nov 28 set.
- **Open (Dec 4): the wind streaks sometimes stop for good on the build
  machine.** `e2e/wind.spec.ts:51` (the streaks moving again after the app is
  shown) failed in 3 of 6 runs of main and 3 of 4 of the globe branch (some one
  test at a time). When it fails, the streak layer is gone from the map, though
  the app still holds it, so nothing draws it again. Nothing in the app
  removes it on purpose; the cause was not found (with a recorder attached it
  passed every time). Worth a look in an Effects round: a phone could lose the
  streaks the same way.
- **The effects lab's "paused" check** counted redraws from a terrain piece
  arriving late on GitHub's slower machines. The check now starts once the
  map has every piece in view; it still allows at most 2 frames.
- **The save card's "midnight"** (`app/shell/save-card.ts`) used the phone's
  own time zone, while every other time uses BC's: a day off for a phone set
  elsewhere. Fixed Nov 28 (task 6): BC midnight, and the time-zone check in
  `e2e/consistency.spec.ts` opens the card on a phone set to Tokyo.
- **The forecast-summary tests used live weather**, so they failed when the
  point service refused (it refused this build machine all day on Nov 27).
  Since Nov 28 they run on the recording, which holds the forecast where they
  press and tap. One read the window's time while a drag was still being
  drawn; it now waits for the drawing.

## The sequences (Nov 28, task 5)

Four browser tests for the sequences that were "not covered" above, each
in the Data area, on recorded weather. Each found something; each was fixed
in the same round, and each test was seen failing without its fix.

**`e2e/signal.spec.ts`: the signal drops mid-load, then comes back** (about
45 s). The weather servers' answers and the terrain pieces are held at the
door until the test cuts the connection, so the drop always lands mid-load.
Twice: before the app knows the models' runs, and while the map and the
pin's forecast load. It checks what the app says while the signal is gone,
then that within a minute of its return, without a tap, the app shows
exactly what an uninterrupted load shows (`e2e/readings.ts`, the same reader
as `consistency`), with its age and a next update. Found and fixed:
- no run reached: "Weather unavailable" stayed until tapped, or for up to 10
  minutes; now asked again (3 s, 6 s… then stop) and at once when the signal
  returns (`app/data/forecast.ts`);
- the map's weather fill was never asked again after a failed load: the map
  stayed without weather, saying nothing, until moved (`app/weather/fills.ts`);
- the observed precipitation counted a failed request as "nothing measured"
  and kept that for 6 hours: the last 24 h showed the model's guess instead
  (`adapters/eccc-geomet/hrdpa.ts`);
- the pin's height never came when its terrain piece failed: the pin's wheel
  spun for good (`app/shell/pin.ts`);
- after the signal came back, the pin's forecast could be finished from the
  map files alone (no past hours) and kept as whole until the next run: the
  last 24 h then read "Dry" where the uninterrupted app said "1.0 mm rain,
  10 cm snow". A dropped connection had counted as the service being down for
  15 s; it now ends when the signal returns, and a series holding only the map
  files' part is asked for again rather than kept (`app/data/forecast.ts`,
  `profile-source.ts`; found on GitHub's machines, where it showed now and then);
- the chart said "Loading the pin's forecast…" or "the forecast service is
  busy" with no signal, and nothing at all before a run was known; it now says
  "No signal · … will load when it is back" (`app/shell/scrubber.ts` showed
  its words only once there was a time line).

**`e2e/new-run.spec.ts`: a new run arrives while the app is open** (about
70 s). The recording holds one run per model, so HRDPS's next run (6 hours
later) is made from it: the same map files for the same hours, and the point
service's answers delayed by 6 hours, so its numbers at the pin differ. The
page's clock runs to when that run could be out; the map files publish it
first, the point service 10 minutes later. Checks: while only the map files
are new nothing changes; at no moment does the readout show one run under
the other's age (watched in the page at every change); then the map, the
readout, the chart, the summaries, the age and the details' footer all name
the new run and equal an app opened on it. The page names the run behind the
readout, the map and the age (`data-series-run`, `data-fill-run`,
`data-age-run`). Found and fixed: when the new run's map pieces failed, the
old run's picture stayed on the map under the new run's age; it now goes, and
the chart says the map did not load until the next try fills it. (The new
run's air profiles over the view are not recorded; the snow line there reads
the map files, and the log lists them.)

**`e2e/save-interrupted.spec.ts`: the app closed while an area is saved**
(about 3.5 minutes: two saves of the `offline` test's area). The app is
closed late in the save (weather, base map and terrain pieces kept, the map's
labels held on their way so the moment is the same on any machine) and opened
again. Checks: the area was never listed while unfinished;
nothing of it is left on the phone; the Notification Centre says it did not
finish; without signal there is no saved area to fall back on; the save
started again finishes and works without signal. Found and fixed: the
unfinished save's files (155 files, 3 MB for this small area; tens of MB for a
big one) and its kept map pieces stayed on the phone for good, unlisted and
unused, and nothing said the save had stopped. Saves under way are now noted
on the phone and hold a lock; at the next start what they left is removed and
the Notification Centre says "Download did not finish: … Save it again from
settings" (`app/offline/saved-areas.ts`, `wiring.ts`).

**`e2e/update.spec.ts`: a new version takes over only once the app is open**
(Dec 22). The next version is offered while the map still waits for its
tiles; it must wait too, and take over after the map has opened. Found and
fixed: the new version's worker used to take over the moment it had its
files. Requests the page made in that second were never answered, so the map
never finished loading until the app was reopened. What is left: a page
reloaded within the second of the takeover itself can still hang (1 in 145
reloads timed around it).

**`e2e/update.spec.ts`: a new version installed over an old offline copy**
(about 3 minutes). The test serves `dist/` from its own small server, then a
second version at the same address: the same build with every built file
renamed, as a new build's are, and a mark in the page. An area is saved on
the first version. The second is published, the signal drops while its files
are being kept, and the app is opened without signal: the whole old copy
must open, with the saved area. Then the new version arrives whole: without
signal the new one must open, with the saved area; the old copy's files are
gone; the saved area's pieces and the forecasts kept on the phone stay.
Found and fixed: `public/sw.js` never changed between versions, so a phone
never installed a new one. Without signal it always opened the **first
version it ever installed**, and kept every old file. Had a new version
changed how saved areas are stored, they would not have opened without
signal. The build now stamps the worker with a fingerprint of its file list
(`tools/stamp-sw.ts`, from `tools/vite-plugin-app-manifest.ts`): each version
is a new worker that keeps all its files before taking over and then drops
only the old copy of the app (saved areas' pieces, kept bulletins and
forecasts stay; before, a new worker would have deleted them). A cut install
leaves the old copy whole. Pages are no longer kept as they arrive: one could
belong to a version whose files were not kept, which would open blank.

**Not changed:** what the app looks like, apart from the new words above. No
test was loosened. `consistency` reads through `e2e/readings.ts` (moved, the
same code).

## The Nov 28 set (task 3)

Recorded on GitHub by the "Record weather" workflow: Nov 28, 2026, 07:00 UTC
(Fri Nov 27, 11 PM in BC), at Mt Seymour, Bowen Island and Manning Park, every
layer, then every browser test filling its gaps. 107 MB on disk, about 75 MB
in git; its largest file (`bodies.bin`) is 98.6 MiB, just under GitHub's
100 MiB limit for one file. The models' runs: HRDPS, RDPS, GDPS and ECMWF
00Z.

**Added to on Dec 4 (globe task 5).** The globe now turns flat by zoom 11,
so the globe tests' zoomed-in views moved from zoom 11 to 10, which reads a
wider area. The pieces they lacked were asked live and kept with
`node tools/record-weather.mjs --set=default --add --step=tests
--tests=e2e/globe.spec.ts,e2e/consistency.spec.ts`, then `--step=merge`:
179 answers, 2.6 MB, from the same Nov 28 runs (still on Open-Meteo's
servers then). That took the set past GitHub's 100 MiB limit for one file,
so a set's answers are now kept in parts under it: `bodies.bin`, then
`bodies-2.bin`, listed with their sizes in `index.json`'s `parts`; an
answer's offset counts across the parts as one file
(`tools/record/bodies.mjs`, read the same way by `e2e/recorded.ts`, the
speed runs and the dev server's `public/recorded-sw.js`). `bodies.bin` did
not change; the new answers are in `bodies-2.bin`.

**Tests whose expectation was tied to the Nov 20 day** (changed with Kaden's
word, Nov 28):
- `alerts`: the "fetched" time had to have minutes. The new clock stands at
  exactly 11 PM, which the app writes "11 PM" like every other on-the-hour
  time. Both forms are accepted now.
- `requests`: "two hours later" reached HRDPS's next run but not RDPS's only
  with the Nov 20 runs. The moment is now worked out from the set's runs.

**The map panel's reference picture** (`e2e/shell.spec.ts-snapshots/shell-map-panel-linux.png`)
still showed the Tune button removed on Nov 27, and the parts it ignores
(magenta boxes over live times behind the see-through panel) change size with
the day. Refreshed from GitHub's own drawing on the Nov 28 set, checked by eye:
the same panel, without Tune.

**Found once the wind was there.** The Nov 20 set lacked the wind, so the
Wind layer's streaks never moved in the tests. On the Nov 28 set they redraw
the map every frame, and after each frame the map's glow (the bloom) copies
the picture; on GitHub's software drawing that copy takes about a second, so
the page answers slowly. The zoom check in `consistency` read the screen in
16 separate steps and ran out of time (one reading took about 50 s): it now
reads everything in one step, and its time allowed went from 4 to 6 minutes
(about 3.6 minutes on the build machine). On a phone the copy is done by the
graphics chip; `?perf` on Wind is the way to see whether it costs anything
there.

**"Not in the recorded weather" lines that remain, and why.** A few view
grids: the temperature layer asks the point service for its air profile at
a lattice of points over the map view, and a view reached in the middle of
a move (3D tilt, zooming, the model menu) gives a slightly different lattice
on each machine, depending on its speed. The recording holds the lattices
GitHub's machines reached while recording; another run can reach a
neighbouring one. The app then reads that hour from the map files instead,
as it does when the service refuses, and the tests pass. Also refused, and
not checked by the tests that ask: the observed rain at the last pin used
(`shell`, no location permission), the Mountain Information Network reports
and BC fire points in the server-budget session (asked once each, counted,
not shown). Nothing is read live by accident: an answer not in the set is
refused at once.

**The one test on live data:** `radar` brings its own radar pictures
(ECCC, saved Nov 17, moved to the present) and refuses the point service;
the frames follow the real clock, which recorded weather would freeze. It
reads only the models' run lists live, from the map-file bucket.

## Where the slow files wait (Nov 28, measured on the build machine)

The slow files wait for the page, not for pauses: nearly all of
`consistency` (about 3 minutes for the zoom check, 1.5 for quick taps), `3d`
and `offline` is the map and the weather loading and drawing in software.
- **Cut:** `consistency` read the screen from the test every 1.5 s; on the
  Wind layer each read had to wait for a turn of the page (2 to 5 s, the streaks
  keep it busy). The wait now runs inside the page with the same 1.5 s gap,
  loading test and 20 tries: the zoom check went from 3.4 to 3.0 minutes.
- **Not cut:** the fixed pauses that remain add up to under half a minute a run
  (`3d` 0.8 s ×2, `offline` 2 s ×2 and 1.5 s after each drag, `consistency`
  0.3 s and 0.2 s); each stands between a change and a read of it, so removing
  one would trade time for a flaky check. `3d`'s 20 to 30 s waits are the map
  loading its tiles after a jump (`areTilesLoaded`), `offline`'s 2 minutes is
  the save itself.
- **Runs after a red run are longer:** the failed tests run first, and then
  again with the rest of their files.
- **The map panel picture** (`shell pixels › map panel`) now also waits for
  the fonts (and, until the tile left the weather layers on Dec 22, for
  Satellite to stop saying "Loading…"), as well as
  the panel's animations. The Nov 27 failure could not be reproduced (6 of 6 pass
  here, also with the processor 8 times slower and with the satellite picture
  20 s late), so this closes the one slow-machine state found, not a proven
  cause. On Dec 22 the cause of a steady 1% difference was proven: GitHub's browser
  hinted its letters (words up to 3 px wider), the cloud session's did not.
  `playwright.config.ts` now turns hinting off everywhere, as on the iPhone.
