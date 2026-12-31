# Area guide: Effects (3D and animation)

Animated weather over the map: falling rain and snow, drifting cloud and fog,
and wind particles that follow the 3D terrain. It is a "scenic" view of the
forecast, off by default.

Read `docs/working.md` first. It covers the round with Kaden, recorded
weather, the preview address and the checks.

## Its files

The exact list is `effects` in `docs/sections/sections.json`.

| Area | Files |
| --- | --- |
| The effects (MapLibre custom layers, WebGL): wind streaks, clouds, rain and snow | `render/effects/` (programs built with `render/webgl.ts`, shared with the weather renderer) |
| The wind streaks' look (fixed values settled with Kaden, Effects rules 3, 7, 9 and 10) and the forecast wind they follow | `app/effects/wind-look.ts`, `app/effects/index.ts` |
| How the hills, patchiness and gusts shape the wind, for the app and the lab (moved out of the lab Dec 11: the app never imports a test page) | `app/effects/shape-wind.ts` |
| Wiring the effects into the app | `app/effects/` |
| The effects lab, to build and judge effects on their own | `effects.html`, `app/effects-lab/` |
| Browser test | `e2e/effects.spec.ts` |

## On the globe

With `?globe` (`docs/tasks/globe.md`, task 3) the streaks and clouds are
placed by MapLibre's `projectTileFor3D`, in a second program built from the
globe code MapLibre hands each frame (`render/globe.ts`); on the flat map they
draw as before. Heights reach the globe code in metres. The streaks' spread
over the screen uses the same placement on the processor
(`ParticleView.clip`). The clouds are looked through ray by ray in the ball's
own space (`render/effects/cloud-volume-layer.ts`), at their real height where
the map leans over raised ground; See-through cuts a round space out of them
there. `e2e/globe.spec.ts` and
`e2e/clouds.spec.ts` check they draw there. The effects lab has no
globe.

## How a streak is drawn

- One ribbon per streak: two vertices a point, each seeing its neighbours in
  the same buffer. Both edges keep their side all the way along; when they
  swapped at one end of each piece (until Dec 24, 2026) every streak looked
  like a twisted rope.
- Positions are written from the view's middle, not from the edge of the
  world: 32 bits cannot hold the last pixel close in.
- The points lie on the ground the map draws (`queryTerrainElevation`); a
  trail is laid again when finer terrain arrives under it. The coarse height
  picture (`height-grid.ts`) only spreads the streaks and shapes the wind.
- Pace, length and height above the ground: `app/effects/wind-look.ts`.
- Streaks keep to lanes: small squares of the screen, each holding one streak.
  A new one starts only where there is room, and one that would lie over
  another fades. So a strong wind shows fewer, longer streaks.
- Gusts lie along the view's average wind and ride the distance the streaks
  have gone (`windClock`), so neither a turn in the wind nor a zoom shuffles them.

## Battery (Dec 31, 2026)

Every picture of an effect redraws the whole 3D map; a layer with nothing
moving draws nothing while left alone.

- `render/effects/frame-timer.ts` asks for the next picture, and holds every
  animation still at once (`restMotion`). A new effect asks through it, never
  with `triggerRepaint` straight from its drawing: on a 120 Hz screen that is
  120 full maps a second.
- `app/effects/calm.ts` holds the choices: the wind's 30 pictures a second,
  and standing still under the pulled-up card or a window. Both can be put
  back there.
- The waves every layer has on its water move by a clock of their own
  (`RestingClock`): it runs while the map moves, when the map is redrawn
  anyway, and stops 3.5 seconds later. A look that is always on should use it.
- With a timer the map comes to rest after every picture, so MapLibre's
  `idle` fires each time: work hung on `idle` must check it has something new
  to do.

## The effects lab

The biggest risk is speed and battery on a phone. The test machine draws with
software, not a graphics chip, so only Kaden's phone can judge it. A new
effect is built and judged first in the lab (`effects.html` on the preview
address: the North Shore in 3D, driven by recorded weather, with a frame-rate
readout), and joins the app's map once Kaden is happy with it there.

## Connection points

- **Weather by variable name** (`core/vocabulary.ts`):
  - precipitation and snowfall per step, wind on pressure levels, and cloud
    cover (all, low, mid, high) are there today;
  - check `core/vocabulary.ts` before asking for a new variable; a new one
    is added in the Data area.
- **The time cursor** (`S.cursor` in `app/state.ts`): effects show the hour
  under the cursor and never keep their own clock.
- **3D terrain and the stacking order** (Maps, and the shared `app/main.ts`):
  - effects draw over the terrain and under the labels;
  - their place is in the `load` handler of `app/main.ts`
    (`setupEffects`).
- **Switches for effects** live in the map panel (Interface's look, Maps'
  switches).

## Rules for this area

- **Off by default.**
  - Animation pauses when the page is hidden.
  - It costs nothing while still, and never runs as background work.
- **Effects are for the eye.** Readouts and numbers never come from an effect.
- **Keep it cheap on a phone:**
  - a fixed particle budget, nothing allocated per frame;
  - measure the frame rate (`?fps` shows the streaks').
- **The wind animation is the 3D streaks only** (Kaden, Nov 27). The flat
  flow canvas is gone. The streaks follow the Wind layer's
  forecast wind (`onForecastWind` in `app/weather/fills.ts`).
