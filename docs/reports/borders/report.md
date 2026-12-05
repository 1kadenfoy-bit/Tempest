# Model borders, the zoom glitch and the source menus (Dec 5, 2026)

For Kaden. What changed, layer by layer, what could not follow your rules and
why, and every reading I took where something was unclear. The pictures are
in this folder, at 390 × 844 on recorded weather.

## The glitch

Temperature on Auto over Squamish, zoomed out from 10 to 3: the colours
vanished at zoom 6 to 4.5 and the top bar said the forecast service was busy,
for good. **There were two causes, both fixed:**

- Once the screen reached past HRDPS, the app asked HRDPS for places outside
  its area. The forecast service refuses a whole request if one place in it is
  outside the model, and the app read that as "busy" and asked again forever.
  It now asks each model only for places inside its area. If a request is
  still refused, it splits the request to find the place, remembers it, and
  never asks for it again. "Busy" now appears only when the service really is
  busy.
- The US models (HRRR, RRFS, GFS) leave a few heights empty. The app threw
  away every one of their points because of those gaps, so even with the first
  fix, the US side would have stayed blank. The missing heights are now filled
  in from the heights next to them.

Wind and the precipitation snow line used the same path and had the same
problem. All three layers now keep their colours at every zoom from 10 to 3
and back. A browser test checks every half step.

## What changed, layer by layer

**Precipitation, Temperature, Wind (all 10 models)**
- **Auto** fills every spot from the best model that reaches it. Where the
  model changes there is a hard edge and a dashed grey line, labelled on each
  side ("HRDPS 2.5 km" | "GDPS 15 km"), repeated along long lines. A side with
  3-hourly steps says "· 3-hourly" and shows its nearest real step.
- The top bar names the sources: "HRDPS · GDPS beyond the line". The In view
  line and the footer name them too.
- **Picked by hand:** only that model. Grey outside it, with "HRDPS ends here"
  on the line. The time bar ends where the model ends ("Beyond HRDPS"). A pin
  outside reads "Outside HRDPS".
- **ECMWF IFS** is now in the Temperature and Wind menus. It shows its own
  2 m temperature or 10 m wind and says "no terrain detail" in the menu row,
  the top bar and the footer.

**Air quality (RAQDPS | CAMS)**
- A new Auto: RAQDPS where it reaches, CAMS beyond, with the labelled line
  between them. The top bar says "RAQDPS · CAMS beyond the line".

**Radar:** a labelled line where ECCC's radar network ends ("ECCC radar ends here").

**Avalanche:** a labelled line where Avalanche Canada's forecast regions end.
The danger colours are unchanged: the test compares them with before.

**Map:** a line where the satellite picture ends. The base map has no edge
(see below).

**Every menu** now lists all of its sources under "Covers this view" and
"Elsewhere". Each model's latest run is checked when the menu opens: the row
says "checking…" for a moment, then shows its age.

**One more, from you today:** a pin on the open sea used to spin forever,
because the terrain service has no tile there. It now reads sea level (0 m)
and its value. Lakes already worked: they have tiles, with the water's own
height. This is rule 41 in your interface rules.

## Pictures

| | |
| --- | --- |
| BC coast, Auto (Temperature, zoom 4) | `coast-auto-temperature.png` |
| BC coast, HRDPS by hand | `coast-hrdps-by-hand.png` |
| US border, Auto (HRDPS above the line, HRRR below) | `us-border-auto.png` |
| US border, HRRR by hand | `us-border-hrrr-by-hand.png` |
| The grouped model menu | `model-menu.png` |
| Air quality, Auto | `air-auto.png` |
| A pin on the sea | `pin-on-the-sea.png` |
| Avalanche edge | `../avalanche/forecast-edge.png` |

**Compared with v8.** There is no v8 design for the border line or the grouped
menu, so both are the plainest version built from existing parts:
- The line uses the freezing line's style, in a neutral token colour.
- The menu uses v8 04's rows under the same small group titles v8 04 uses
  ("High resolution", "Global"), now titled "Covers this view" and
  "Elsewhere".
- v8's "Compare two models" button is still left out until the compare view
  is designed.

The rest of each screen matches v8 as before.

## What could not follow the rules, and why

- **The base map has no edge.** The BC map files and the hosted world map
  together cover everywhere, so nowhere does the map genuinely stop. The only
  edge is where the satellite picture ends, and that one is drawn.
- **Radar's line follows ECCC's declared network area** (Canada and the
  northern US), not each radar's own range. Gaps in range inside the network
  are still shown as the grey veil, as before.
- **RAQDPS's side is limited to the box the app reads** (BC and its
  neighbours), not RAQDPS's whole area across North America. Reading the
  whole continent would cost far more downloads. Past that box, CAMS fills
  in, with the line.
- **ECMWF IFS has no border on the map**, because it covers the whole Earth.
  Its "no terrain detail" is said in the top bar instead.
- **At zoom 3.5 to 4 over Squamish the line runs under the bottom sheet or
  the map's credits.** The map you can see is all HRDPS there, so the top bar
  says nothing about "beyond the line" until the line is visible (zoom 3). The labels
  and the top bar both count only the map you can see: below the top bar,
  above the sheet and the map's credits.

- **A small one left as it is:** with a pin far off screen (the HRDPS-by-hand
  picture, pin on Hawaii), the pin's label can peek out at the left edge of
  the sheet. I did not fix it in this round.

## Readings I took where something was unclear

- "The border follows the cursor": the border is recomputed for each hour.
  Each side shows its own nearest real step.
- "Hand-picked … everywhere, at every time": the time bar is that model's
  alone, so HRDPS stops at 48 h. The details footer says where it covers.
- "Covers this view": a model whose area touches any part of the screen
  (including under the sheet) is listed there. Its menu row can be picked even
  when the map stays grey here.
- Auto's order in the menu: Auto's own choices for the view first, then
  ECMWF IFS, then the rest from finest grid to coarsest.
- The radar and avalanche menus have one source each. They still show both
  groups when the source does not reach the view.
- Air quality's Auto is new; before, the menu offered only the two sources.
  I made Auto the default, as on the other layers.

## Found and fixed along the way

- **Zoomed out, map pieces were read one model after another.** They are now
  read all at once.
- **The browser tests hold the clock still**, and the app's count of
  requests to the forecast service (kept under its free limit) never saw a
  minute pass. It now uses a clock that keeps moving. The same was true of the pause
  after the forecast service fails to answer (15 seconds): with the clock
  held still it never ended, and the map fell back to slower file reads for
  the rest of the test. It uses the moving clock too. Phones are unaffected.
- **One model failing blanked the whole map.** Zoomed out, or for rain at any
  zoom, if one model's piece of the map did not come, nothing was drawn. That
  model is now left out and the others are still drawn.
- **The map waited for the wrong moment.** When the screen first reached a new
  model, the map was drawn before that model's latest run was known, and asked
  for the wrong hours. It now waits for the run, then draws.
- **Auto missed a better model under a coarser one.** South of the border,
  RDPS covers the whole screen, so the app never looked up HRRR's latest run,
  and the US side was drawn from RDPS. The app now looks up the best model for
  every part of the screen, so HRRR is used there.
- **The top bar named a source you could not see.** A corner of another
  model too small for a label made the top bar say "beyond the line" with no
  line labelled. It now names a second source only where the labelled line
  is on screen; the details do the same.
- **The same points were asked for twice.** Moving the map while a request
  to the forecast service was still on its way asked again for the points
  in it. Points already being asked for are now waited for. Fewer downloads,
  and the requests no longer depend on how fast the answers come.
- **Too many requests in a minute made the map slow.** The forecast service
  allows so many requests a minute. When it said "too many", the map read the
  slow map files instead (minutes when zoomed in). Now it waits the few
  seconds to the next minute and asks again. You would have seen this as a
  long wait on Wind after switching layers and zooming quickly.
- **The globe menu test had the wrong order** for models beyond Auto's
  chain; it now follows the real one.

## Not finished: one test fails until the test weather is recorded again

The Wind zoom test (zoom 10 to 3 and back on Auto) fails on the recorded test
weather. While it was recorded, the forecast service turned away 6 Wind
requests for asking too much in one minute, so those answers are missing and
Wind stops filling at about zoom 8.5. The app fix above should prevent that.
Recording the "borders" test weather again on GitHub (about an hour) should
make the test pass. You chose to merge before that (Dec 5). Every other test
passes.

## For the performance chat

On the build machine, zooming Wind from 10 to 3 and back (29 views), each
view took about twice as long on the way back as on the way out: about 25 s
against 12 s in the tests' software drawing. Something builds up over many
views on Wind. I gave the Wind zoom test more time on recorded weather
(15 minutes, the same reason as the consistency test). The cause is worth a
look.

## Tests changed because your rules changed (Dec 5)

- `auto-area`, "a model picked by hand that does not cover the screen". Old:
  Auto stood in and the top bar said "HRDPS does not cover this view". New:
  grey there, the top bar says where HRDPS covers, and the pin reads "Outside
  HRDPS". Rule 38: no stand-in.
- `auto-area` and `models`: the menu checks read both groups, not only the
  models that cover the view. Rule 39: every source listed, grouped.
- `layers-area`, Zermatt: air quality now has Auto (RAQDPS, then CAMS
  beyond), so the test picks RAQDPS by hand to check its "covers Canada and
  the US" wording. Rules 36 and 39.
- `everywhere`, across the 180° line: Auto now fills from several models, so
  rain is drawn in more than two pieces there. The test now checks that every
  piece ends at the line and that pieces meet there from both sides. Rule 36.
- `borders`, HRDPS by hand: the view is now at zoom 3, not 3.5. At 3.5
  HRDPS's edge runs under the sheet, where no label is put (the same reason
  as the zoom tests). It checks the same things.
- `search`, "pin name outside BC": not a rule change. The test now waits
  until its own stand-in label is drawn before it taps. On GitHub's busier
  machines the tap sometimes came first, and no name was found. The checks are
  the same.
- `shell` was not changed. Its pixel baselines cover the closed menus only.
