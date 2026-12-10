# Speed test on the phone, Dec 10, 2026: the tour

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
   feature check (`?perf=features`) will show which feature is behind them.
4. **A still frame still takes 26 ms** (27 ms on Nov 27), of which the main
   processor uses only 3 ms. The rest is the graphics chip, and the glow's
   copy makes the processor wait for it (fix 1). The feature check will
   measure the glow on its own.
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
- **Fix 1 (the glow)** waits for the feature check's glow-off numbers on the
  phone.
- **Fixes 3, 4 and 10** (shadows, terrain heights, wind smoothing) are
  confirmed but smaller: up to 0.06 s, 0.09 s and 0.11 s each.
- **To check:** radar drew no picture within 15 s in this run (it took 0.3 to
  3.8 s on Nov 27). It may be the radar server that day, or the test's way of
  knowing radar is ready. Switch to radar by hand on the preview to tell.
- **To find with the feature check:** the long MapLibre frames on the globe
  and on the first avalanche picture.

## Still to run

- `?perf=features` on the phone: each feature's cost, tilted over BC and on
  the globe, and the glow on its own.
- A second `?perf` run on another day, to see how much the BC numbers move
  with the weather.
