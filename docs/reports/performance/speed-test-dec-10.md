# Speed test on the phone, Dec 10, 2026: the tour and the feature check

Kaden's iPhone 12, Safari in the browser (not the Home Screen app), iOS 18.7,
live weather, `?perf` on the preview of the speed-test round. One run, 17:53
UTC. The phone ran at full speed: the Yardstick took 9 ms, the same as the
full-speed runs on Nov 27 (15 ms in Low Power Mode). The screen stayed on for
the whole run, no part was interrupted, and every frame was timed. The file:
`data/phone-iphone12-safari-dec10-tour.json`.

This is the first run with the stopwatch. Each freeze now names what was
running during it, so the causes below are measured on the phone itself,
not worked out from the build machine.

## In short

1. **On the globe and on long jumps, the app freezes for 2 to 6 seconds at a
   time.** Turning the globe ran at less than one frame a second for about
   20 s. The cause is one step: fitting each downloaded weather file to the
   map's grid (`Weather file: fit to the map grid`). It took 41 s in this run,
   more than everything else together. It runs on the main thread, and when
   zoomed out it runs over very large files many times in a row. This one is
   new: it is not on the Nov 27 fix list.
2. **In BC, the stops while moving are still rain or snow at real height.**
   It led 19 of the 41 longest stops the test kept (the three longest of each
   part, all over 0.1 s). Each run of it takes 0.1 to 0.2 s, and it ran eight
   times during the pan part alone. This is fix 2 on the list.
3. **Three single frames inside MapLibre's own drawing were very long:**
   4.4 s when zooming out to the globe, 0.49 s during the time drag and 0.30 s
   on the first avalanche picture. MapLibre drew them, not the app's code. The
   feature check found a related one on the globe (see below, fix 15).
4. **A still frame still takes 26 ms** (27 ms on Nov 27), of which the main
   processor uses only 3 ms. The feature check shows the glow is the cause:
   with it off, a frame takes 17 ms, the screen's own limit (fix 1).
5. **Taps, opening, play and doing nothing pass.** Everything loaded in 3.7
   s; taps answered in 0.02 to 0.06 s (the details sheet in 0.21 s); play
   drew 14 of 14 steps; untouched, the map drew nothing and downloaded
   nothing for 15 s.

## Targets (Kaden, Nov 27)

| Target | Dec 10 | Nov 27, full speed | Result |
| --- | --- | --- | --- |
| 1. Open, everything loaded, under 7 s | 3.7 s (files already on the phone) | 3.9 s repeat, 7.2–13.5 s first | **Passes** |
| 2. Pan, pinch, tilt: 30 fps average, slowest 1% at 24 | Pan 15.6 / 3.1; pinch 14.2 / 6.0; tilt 18.6 / 5.8 | Pan 21–30 / 5–6; pinch 17–24 / 5–7; tilt 24–44 / 8 | **Fails**, and lower than Nov 27 |
| 3. Time slider and play keep up | Drag: 14 of 48 steps drawn, 9.9 fps. Play: 14 of 14, 34.7 fps | Drag 21 of 48; play 14 of 14 | **Drag fails, play passes** |
| 4. Taps answer in 0.1–0.2 s | 0.02–0.06 s; the details sheet 0.21 s | 0.02–0.09 s | **Passes** (the sheet just over) |
| 5. Layer switch under 1 s | Temperature 0.1, avalanche 0.4, precipitation 0.0, air quality 1.4, wind 1.5, radar no picture in 15 s | Wind 0.1–1.0, air quality 0.6–1.4, radar 0.3 | **Wind and air quality miss; radar to check** |
| 6. No work while untouched | 0 map draws, 0 downloads in 15 s | 0–24 draws | **Passes** |
| 7. Memory | Safari does not report it | — | Not measurable |

The world parts are new and had no target. Measured by the BC targets:

| Part | Average fps / slowest 1% | Longest stop | Weather after arriving |
| --- | --- | --- | --- |
| Zoom out to the globe | 0.2 / 0.2 | 4.6 s (one MapLibre frame) | 6.6 s |
| Turn the globe | 0.3 / 0.2 | 5.8 s | — |
| Layers on the globe | 20.2 / 1.3 | 2.3 s | temperature 1.3 s, wind 8.5 s, precipitation 0.3 s |
| Fly to the Alps | 14.7 / 1.0 | 1.0 s | 0.1 s |
| Pan in the Alps | 26.8 / 11.0 | 0.13 s | — |
| Layer in the Alps | 43.3 / 7.5 | 0.16 s | temperature 0.4 s |
| The 180° line | 10.1 / 0.5 | 2.0 s (the pan after: 25.2 / 9.3) | 0.1 s |
| Back to BC | 2.8 / 0.2 | 4.4 s | 0 s (after a 25 s wait for the server's free limit) |

Why BC moving is lower than on Nov 27 is not certain from one run. The stops
from rain or snow at height were longer this time (0.1–0.22 s each, against
about 0.12 s estimated then). That depends on how much of the view has
weather on it, which changes from day to day. A second run will tell.

## Where the time went (the whole tour)

The app's own steps that ran on the main thread, longest total first. While
one runs, nothing can be drawn.

| Step | Total | Times | Longest | Freezes it led |
| --- | --- | --- | --- | --- |
| Weather file: fit to the map grid | 41.4 s | 444 | 0.57 s (in a row: 5.4 s) | 9, up to 5.8 s |
| Rain or snow at height | 7.0 s | 67 | 0.22 s | 19, up to 0.32 s |
| Terrain heights: unpack a picture | 2.5 s | 123 | 0.09 s | — |
| 3D wind streaks (drawing, with wind on the globe) | 1.4 s | 634 frames | 0.20 s | — |
| Auto by area: plan the screen | 1.3 s | 171 | 0.14 s | — |
| Terrain heights: piece together | 1.0 s | 651 | 0.01 s | — |
| Mountain shadows: work out (+ make the picture) | 1.3 s | 23 | 0.06 s | — |
| Time chart: draw | 0.8 s | 104 | 0.06 s | 1 |
| Details: update | 0.4 s | 13 | 0.13 s | 1 (the sheet opening) |
| Wind: model ground smoothing | 0.1 s | 1 | 0.11 s | 1 (switching to wind) |

MapLibre's drawing took 9.6 s over 1,285 frames, a median of 2 ms. Three
frames are the exception (4.4 s, 0.49 s and 0.30 s; see "In short", point 3).
The glow's copy took 1 ms of processor time a frame. Its cost is the waiting
it causes, which the feature check measures.

Waits (downloads, not the main thread): during the time drag, each step's
weather file took 0.9 s to arrive (median, 72 files), and one full update took
1.75 s. That is why only 14 of 48 steps were drawn while dragging. Fix 5
helps only with steps already downloaded.

## What this changes in the fix list

- **New, first in importance: fit the weather file to the map grid off the
  main thread** (fix 14 in `docs/tasks/performance-fixes.md`). The work is
  numbers only and moves to a worker unchanged. When zoomed out, the "mean"
  version also walks every point of a global model, so working only over the
  part on screen would save more.
- **Fix 2 (rain or snow) stays the first fix for BC.** It causes almost half
  the stops there.
- **Fix 1 (the glow)** is confirmed by the feature check below: it is the
  one big cost of every frame.
- **Fixes 3, 4 and 10** (shadows, terrain heights, wind smoothing) are
  confirmed but smaller: up to 0.06 s, 0.09 s and 0.11 s each.
- **To check:** radar drew no picture within 15 s in this run (it took 0.3 to
  3.8 s on Nov 27). It may be the radar server that day, or the test's way of
  knowing radar is ready. Switch to radar by hand on the preview to tell.
- **To find with the feature check:** the long MapLibre frames on the globe
  and on the first avalanche picture.

## The feature check (`?perf=features`, 18:01 UTC)

The same phone, the same settings and full speed (Yardstick 8 ms). File:
`data/phone-iphone12-safari-dec10-features.json`. Each feature was switched
on its own, tilted over the North Shore and on the globe, and put back. The
test measured how long one still frame takes and panned for 2 s. The screen
stayed on. The page was hidden for 68 s before the test started, not during
it.

### The glow is the one big cost of every frame

| One still frame | Glow on | Glow off |
| --- | --- | --- |
| Tilted over BC | 25–27 ms (37–40 fps at most) | **17 ms**: every refresh of the screen |
| Globe | 31 ms (32 fps at most) | **17 ms** |

With the glow off, every frame reaches the screen's limit of 60 a second,
and it stays there when any other single feature is switched on or off, with
one exception:

| With the glow off, switched on | One still frame |
| --- | --- |
| 3D clouds | 17 → 23 ms (with the glow on: 25 → 39 ms) |
| Everything else (haze, 3D terrain, 3D buildings, sun, mountain shadows, satellite, water, terrain zones, hillshade, contours, labels, weather colours, the two lines, 3D wind streaks; on the globe also the night side) | 17 → 17 ms |

Most features make no difference to one frame. The glow and the clouds do.
This confirms fix 1 (the glow drawn on the graphics chip) as the largest gain
for smooth movement, and fix 13 (the clouds).

### Switching a feature

Most switches finish in 0.1 s. The slow ones keep the main thread busy:

| Switched | BC | Globe |
| --- | --- | --- |
| Rain/snow line on | 0.43 s (0.38 s of work) | 0.25 s |
| Freezing line on | 0.47 s (0.41 s of work) | 0.26 s |
| Mountain shadows off | 0.29 s (0.15 s of work) | — |
| 3D terrain off | 0.63 s (map pieces reloading) | — |
| Satellite ground on | 0.77 s (pictures downloading) | — |

### Panning, feature by feature, is drowned out

The 2 s pans ranged from 4 to 25 frames a second with no pattern by feature.
In almost every one, the longest stop was rain or snow at height. It ran 84
times during the BC part, 15.7 s in all, up to 0.41 s at a time, longer than
in the tour. Until fix 2 is made, a feature's effect on panning cannot be
told apart from it. Fix 2 matters more than the tour alone showed.

### New on the globe: frames that stop outside the drawing

Once the weather files had arrived, panning the globe ran at about 15 frames
a second, with stops of 0.25 to 0.5 s. The freezes from fitting weather files
to the grid came first (up to 3.6 s, fix 14). In each later stop one frame
took about 82 ms, almost none of it MapLibre's drawing or the app's own
layers (1–2 ms). The time is spent inside the map library's frame, before it
draws. Likely places: updating which map pieces cover the globe, or placing
labels. Switching labels off did not remove it, so it is probably not labels.
Around it ran the zoomed-out rain or snow line (20–100 ms), "Auto by area:
plan the screen" (about 30 ms) and the precipitation list (7–35 ms).
The 4.4 s frame from the tour (zooming out to the globe) is likely the same
place. It is not caught here, because the feature check jumps the camera
instead of flying it.

## What this changes in the fix list (both runs)

| Order | Fix | What the phone showed |
| --- | --- | --- |
| 1 | **14. Weather file to the grid, off the main thread** (new) | Globe and long jumps: stops of 2 to 6 s |
| 2 | **2. Rain or snow at height, off the main thread** | BC: almost every stop while moving, 0.1–0.7 s; drowns out everything else |
| 3 | **1. The glow on the graphics chip** | Every frame: 25–31 ms → 17 ms with it off |
| 4 | **15. Find the slow frames on the globe** (new) | 82 ms frames while panning the globe, 4.4 s zooming out |
| 5 | 13. The clouds | +6 ms a frame (+14 ms with the glow) |
| then | 3, 4, 10 (shadows, terrain heights, wind smoothing), 5 (time slider), the rest | Smaller: up to 0.06–0.11 s each |

Also still to check: radar drew no picture within 15 s in the tour.

## Two more runs after this round's fixes (Dec 10 23:56 and Dec 11 00:07 UTC)

The same phone, Safari, live weather, the preview with fixes 6 and 7 and the
kept results; the second of them also has the pin drops (rule 16). The
Yardstick took 9 and 8 ms (full speed). The files:
`data/phone-iphone12-safari-dec10-tour-2.json` and
`data/phone-iphone12-safari-dec11-tour.json`. The question was only whether
anything got slower; this round changed nothing that draws.

| Part | Dec 10 17:53 | Dec 10 23:56 | Dec 11 00:07 |
| --- | --- | --- | --- |
| Open, everything loaded | 3.7 s | 4.1 s | 2.2 s |
| One still frame | 26 ms | 22 ms flat, 25 ms tilted | 17 ms flat and tilted |
| Pan (fps / slowest 1%) | 15.6 / 3.1 | 18.5 / 5.4 | 33.7 / 6.6 |
| Pinch | 14.2 / 6.0 | 19.3 / 5.8 | 39.1 / 5.7 |
| Tilt 3D | 18.6 / 5.8 | 16.5 / 3.2 | 30.3 / 5.1 |
| Whistler, mountain to range | — | 15.9–17.6 | 22.7–31.6 |
| Drag the time | 14 of 48 steps, 9.9 fps | 14 of 48, 16.4 fps | 13 of 48, 37.7 fps |
| Play | 14 of 14, 34.7 fps | 14 of 14, 44.8 fps | 14 of 14, 49.3 fps |
| Layer switch | wind 1.5 s, air quality 1.4 s, radar no picture in 15 s | wind 0.2 s, air quality 1.2 s, radar no picture | wind 0.2 s, air quality 1.4 s, radar 0.4 s |
| Taps | 19–208 ms (median 30) | 25–271 ms (median 34) | 24–88 ms (median 34) |

Nothing is slower. The 00:07 run was much faster everywhere, a still frame
included (17 ms, the screen's own limit, with the glow on), with the same
app and settings 11 minutes after the 23:56 run. What changed on the phone
is not known (other apps, warmth, the map pieces already on the phone); the
same phone moves this much from one run to the next, so one run is never
enough to call a fix good or bad. In every run rain or snow at height still
leads most stops while moving (0.06–0.28 s each), and the slowest 1% stays
at 3–7 fps.

**The pin drops (rule 16, 00:07 run):**

| Drop | Pin shows its value | Whole forecast in |
| --- | --- | --- |
| Whistler Peak (2,173 m) | 21 ms | 2.1 s |
| Whistler Village (670 m) | 19 ms | **9.2 s** |
| The peak again | 21 ms | 0.3 s |

The map ran at 59.6 fps (slowest 1% at 45) through all three: dropping the
pin does not slow the map. The village took 9 s, much longer than the peak;
the forecast for the pin is not yet timed by the stopwatch, so the file
cannot say whether the service was slow or the app waited. To time it in the
next performance round (6 requests to the forecast service, 46 of its calls,
for the three drops).

**The phone reloaded the page in both runs**: at 23:56 during "Manning:
mountain to range" (about 2.5 minutes in, before the world parts), and at
00:07 during "Layers on the globe" (with wind on the globe: 6.8 s to its
picture, a 2.7 s stop). The kept results showed the card afterwards with
that warning, so the steps up to there are in the files. The 17:53 run,
before the Whistler, pin and Manning steps were added, reached the end. Most
likely Safari ran out of memory: the mountain steps download many more
terrain-height pictures (107 in Whistler's mountain to range alone), and the
globe then downloads large weather files (64 s of downloads zooming out).
This is for the next performance round.

## Still to run

- A run that reaches the end with the mountain steps in, to see the globe
  and the world parts again.
- After fixes 14, 2 and 1: `?perf` and `?perf=features` again, compared with
  these files.
