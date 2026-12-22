# Tempest: decisions and open items

Started Nov 15, 2026; kept up to date since. Newer decisions replace older ones. When a document in this repo disagrees with this file, this file wins.

## 1. Settled by Kaden

| Topic | Decision |
| --- | --- |
| Name | Tempest |
| Icon | "Wind over peaks", chosen for now |
| Design | Template v8 is the only design to build from |
| Builder | Claude Code on the web. The milestones M0 to M9 ran Nov 15 to 18, each stopping for Kaden; since then work goes in rounds (next row) |
| How work is done (Nov 27) | One new chat per round of changes: it starts from the latest `main`, works with Kaden on its preview address, runs the checks, opens a pull request and merges it once GitHub's tests pass (`docs/working.md`). Replaces the section chats and the lead (Nov 19 to 27). The app is still divided into areas (Maps, Interface, Weather on the map, Effects, Data, Performance; `docs/sections/`), each with its files and Kaden's rules. Every pushed branch is published as a preview for Kaden (`docs/working.md`) |
| Product | Personal, shareable with friends, never sold. No tracking, background work or push alerts |
| Offline | Only for hand-saved areas, with chosen layers and a time window |
| Top bar | Sits just below the phone's status bar |
| Full forecast | The Summary layer, last in the layer menu (Kaden, Dec 15 2026). Press-and-hold and the summary window are gone |
| Model choice | Remembered per layer |
| Open menus | Dim the map 35% |
| Colour scales | Continuous, saturating at the top stop as drawn. Avalanche stays stepped, as issued |
| Pin | Always present; starts on your location |
| Scrubber | One control for every layer; the layer draws its own chart in it. One window control sets the chart span and the week-strip box |
| Details | Standard cards in a fixed order for every layer |
| Model cautions | One tap away behind the model's i, never in the layer details |
| Precipitation | Fixed 0.1 mm/h cutoff. Snow line shown by default. Snow in cm only in totals |
| Temperature | Always 2 m above the terrain, terrain-corrected. No height control. Zoomed out below zoom 4 (the globe, Dec 4, globe task 8; Weather rule 2), the map shows the model's own 2 m temperature (and wind its own 10 m wind) instead; the pin stays terrain-corrected |
| Sheet, pulled up (Nov 15, after M1) | Nothing in the scrubber part changes as the sheet rises; the window row stays. Pulling up only exposes more below. Replaces "the window row is hidden when the sheet is pulled up" in the design spec |
| Sheet, tucked away (Nov 15, after M1) | The sheet can be slid down until only its handle shows, to clear the map; tap or drag the handle to bring it back |
| Page zoom (Nov 15, after M1) | Pinching zooms the map only; the interface itself never zooms, including over open panels |
| Window summary (Nov 16, after M2) | Split at the needle: the total for the half before it and for the half after ("Last 24 h" · "Next 24 h" at now; "24 h before" · "24 h after" when moved). Where the window reaches past the model's hours the label says what is covered ("Since Sun 5 PM") |
| Info sheet, tucked (Nov 16, after M3) | When slid down, the sheet stops with its handle on screen, measured from the visible screen height (the installed iPhone app reports a taller box than it shows) |
| Saving an area (Nov 16, after M3) | Save for offline opens the adjustable box with corner handles (v8 08-SaveArea), brought forward from M8; the box is what is saved |
| Totals lines (Nov 16, after M3) | When more than one kind fell, each total sits on its own line |
| Pin readout (Nov 16, after M4) | Centred over the pin, moved only as far as needed to stay on screen. Replaces v8's left-aligned readout |
| Panning (Nov 16, after M4) | Colour should be there while panning, not only after letting go: the fill reaches a margin past the screen and refreshes during long pans |
| Map detail (Nov 15, after M1) | North Vancouver area at the base map's finest level (zoom 15), Horseshoe Bay to Deep Cove up to Cypress, Grouse and Seymour |
| Layer plan | As in `docs/01-product-brief.md` |
| The world on a globe (Dec 3) | The map becomes a globe covering the whole world (Maps rule 25), with Protomaps' hosted map for the whole globe, BC included; our own BC map files stay for the tests and offline saving (Dec 4, task 5: Protomaps' terms forbid keeping its hosted map on the phone, so saved areas outside BC keep the weather only; the publish keeps copying the BC files). Sources are picked by place and time, each translated into the app's standard format (Data rule 4); Auto picks the best model for the area on screen (Interface rule 4). Times in local time, UTC setting later (Interface rule 35). A Map layer, and a grey map under every other condition layer (Interface 33, Maps 24). Planned in `docs/tasks/globe.md` |
| Kaden's rules by area (from Nov 20) | Kaden's rules for each area are in `docs/wishes/<area>.md`. Those files are the current word and win over older rows here; a chat reads them for every area it touches and writes new rules there (`docs/working.md`, "Kaden's rules") |
| Feels-like models (Dec 20, 2026) | Simple (default), UTCI, IREQ and HSDA, picked beside FEELS LIKE; each split into Air + Wind + Humidity + Sky (Weather rules 10 to 12). Chosen after a research thread compared PHS, SET, Steadman and the Army's HSDA: HSDA was kept for the heat because it accepts wind to 9 m/s at the person, where ISO 7933 (PHS) stops at 3. The map's feels-like stays Simple |

## 2. Defaults taken on Kaden's behalf

Kaden asked not to be interrupted, so these were chosen for him. Each is easy to change. Those not yet confirmed are listed in section 4.

| Topic | Default | Why |
| --- | --- | --- |
| Start region | North Shore and Sea to Sky | It is the area on every design screen |
| First platform | iPhone, as a home-screen web app | Fastest route to a phone; no Mac needed |
| Units | Metric; Imperial (°F, in, mph, ft, mi) in app settings since M9. Only text changes: map colours, thresholds and stored data stay metric. Imperial rain rates show two decimals (three under 0.01 in/h); snow in whole inches | The screens are metric |
| Theme (M9) | Dark; Light and Match phone in app settings. Light uses the light tokens for the shell, map ground, roads, labels and contours; hillshade shadows are the light ground darkened toward the ink. Weather ramps stay as they are. Rain and snow amounts written as text use the darkest stop of each light ramp in light, since the tokens give text accents for dark only | v8 has no light screens |
| Sources | Free ones only | Budget is "free for now" |
| Routes and trails | A Routes layer, built Dec 12, 2026 (Kaden's concepts D and E): search, filters, the trails in view, a pencil to draw, and a route card. It replaced the Map layer | Trails are the base map's (OpenStreetMap through Protomaps), listed at build time in `public/places/trails.json` for the detail areas; heights are the map's terrain (Mapterhorn). Activities are hiking and camping only: the data does not mark ski tours or paddling routes. Hikes over several trails are worked out at build time (the shortest way from the nearest trailhead to each peak, lake, hut or campsite), not curated. Drawn routes are not saved yet |
| Icon variant | The dark two-peak version | It was the lead option on the icon board |
| Sun layer (Dec 12, 2026) | UV index from GFS (13 km, the only model in the set that forecasts it), with the forecast clouds by default and a clear-sky option in its settings; coloured by the international UV scale (Low green to Extreme violet), blended; nothing drawn under 0.5. Sun and moon times worked out on the phone for a flat horizon. No v8 design: the plainest version from existing parts | Kaden asked for UV at the ground, sunrise and sunset, and the moon; the colours are the scale people already know, as air quality uses ECCC's own |
| Corrected UV (Dec 13, 2026) | The map shows the corrected UV by default ("Corrected UV"; "Model UV" in the settings). The pin's details break it down: the model's value, × height (+10% per 1,000 m above the model's ground), × snow (up to +25% with all the ground within 10 km above the local snow line), = predicted. Snow line from HRDPS's snow depth for two days, then GFS's | Kaden asked for both on the map and the breakdown at the pin; DWD forecasts UV the same way. Kaden has not yet ruled on corrected as the default |
| Temperature averages | Daytime and night-time averages restored as a note in the TODAY card | Asked for in an early comment, dropped by accident in a later redraw |
| Layer menu | Shows the whole layer plan; unbuilt layers are hidden in the app | The template menu had placeholder tiles |
| Top bar offset | 8 px below the safe area | "Just below the status bar" needed a number |
| Stack | As recommended in the architecture spec | Not overruled |
| Temperature data (M4) | The pin's series and the map's profile nodes come from Open-Meteo's point API (every hour in one request); the map files answer when the API cannot (over its limit, or no signal), slower but the same numbers. One run for the whole app: the newest both have | One map-file hour of a temperature profile costs about 30 variable reads; a 48 h pin series that way is about 1,500 reads |
| Which models where (Dec 3, task 2) | The source catalogue's picker chooses one chain per place: kilometre-scale models first, Canada's chain before the US's before Europe's where they overlap (HRDPS leads in Seattle); among coarser models the sharper wins (ICON-EU beats RDPS in northern Europe); GDPS is the world model and the last fallback after every chain. Chains: HRDPS, RDPS, GDPS; HRRR, RRFS, GFS; ICON-D2, ICON-EU, ICON. ECMWF IFS stays a choice by hand. A box counts as covered when the model holds 90% of it | Follows "Recommendations that stand" in `docs/tasks/globe.md`. RRFS replaces NAM 3 km, which NOAA retired on Nov 3, 2026 and which has no map files |
| Temperature profile (M4) | 14 pressure levels, 1015 to 600 hPa (sea level to about 4,100 m) | Covers BC's terrain; higher levels change nothing on the ground |
| Feels-like on the map (M4) | The map shows air temperature; the Feels-like map setting comes with layer settings | Settings are M5 |
| Week strip values (M4) | Daily high and low only for days with 12 or more model hours | A high from part of a day would mislead |
| Elevation bands (M5, proposal) | Alpine starts at the region's typical treeline; valley ends 800 m below it. Treelines: South Coast 1,400 m, Sea to Sky 1,650, Coast inland 1,800, Columbia Mountains 1,950, Rockies 2,200, Northern BC 1,300. Labelled approximate until Kaden agrees | Matches the v8 screens on the North Shore (600 and 1,400 m) |
| Avalanche bands (Dec 21, 2026, Kaden: "Build, bands fixed"; US zones added the same day) | In Avalanche Canada's areas and US zones whose centre publishes no heights, the bands come from where the trees stop on the ground, per 5 km cell and per way a slope faces (ESA WorldCover tree cover and the map's ground heights): treeline starts where the forest thins below half, alpine where trees drop below a tenth. Snow burying trees does not move them. Labelled approximate. The issuer's own heights win where published (US); the typical treelines above stand in until the file loads | Avalanche Canada defines the bands by trees and publishes no heights; checked against BC's forest inventory at seven sites (`docs/reports/avalanche/treeline.md`) |
| Snow line (M5) | Where the wet-bulb temperature falls to 1.0 °C (0.5 °C until Dec 15 2026; Kaden, Round 9: Sims & Liu 2015, Jennings et al. 2018), from the model's temperature and humidity on each pressure level | HRDPS's files carry no snow line of its own, so the "Model" choice is left out |
| Snow ratio (M5; default changed Nov 16) | 7:1 (fixed; Open-Meteo's conversion), Kuchera (per hour from the column's warmest temperature), or 10:1. Default Kuchera: Kaden asked for the most reliable, and a 2026 comparison of 10 methods over 14 storms found Kuchera among the most accurate (US Northeast; not yet checked in BC) | HRDPS has no ratio of its own; "Model's own" would have meant 7:1 |
| Wind at the terrain (M7) | The model's 10 m wind at 10 m above the model's own ground, then its pressure-level winds above that, read at the real ground height (east and north parts blended, never speeds). The model's ground is estimated by smoothing the terrain over one model cell (2.5 km for HRDPS), since the files carry no model terrain or surface pressure. Ground below the model's ground keeps the 10 m wind | Ridges stand in the stronger wind aloft; sheltered valleys do not. Matches the design's "ridge vs valley" card and its footer |
| Gusts at the terrain (M7) | The wind at the terrain times the model's 10 m gust factor, capped at 1.5, and never less than the 10 m gust's excess over the wind | Uncapped, a 40 km/h ridge wind under a gusty valley read as 90 km/h gusts (Mt Seymour, Nov 15). Exposed ridges see factors of about 1.3 to 1.6 |
| Wind flow (M7; particles after Kaden, Nov 17; **replaced Nov 27** by the 3D wind streaks, Effects rules 5 to 9, `docs/wishes/effects.md`; the flat flow, its arrows and their two settings are gone. Kept as history) | Particles carried by the wind, each trailing a fading tail of about half a second: about one per 800 square pixels (about 400 on a phone), moving at 2.2 px a second per km/h, living 3 to 6 seconds, at most 60 frames a second. Hidden while the map moves; stopped when the app is hidden or wind is not shown. Arrows every 52 px when the animation is off | Kaden asked for a particle simulation that stays light: tails are kept as each particle's last 10 positions and drawn in five strokes, with no full-screen fading buffer |
| Wind direction (M7) | Eight compass points with degrees ("SW 230°"). A direction shift is a change of 60° or more to another compass point that holds for 3 hours, ignoring winds under 5 km/h | Light winds turn about without meaning anything |
| Rain or snow (Nov 16, after M5) | One rule everywhere: the wet-bulb temperature at the ground, from the profile, at each spot's real height. All snow at 0.5 °C or below, all rain from 1.5 °C, mixed between; the snow line (1.0 °C, Dec 15 2026; it was 0.5 °C) runs down the middle of the mixed band. The map, the pin's readout, chart, totals and the table all use it. Without a profile (rare) the model's own split is used | Kaden saw the snow line and the orange band disagree when zoomed in: they came from two methods |
| Mixed totals (Nov 16, after M5) | Totals read only rain and snow: a mixed hour is split by its snow share | Kaden: "4 cm snow / 2 mm mixed" should read as rain |
| Headline and NOW (Nov 16, after M5) | Always describe the present hour, not the time slider | Kaden |
| Totals table (Nov 16, after M5) | Spans the model covers only in part show what it holds, faded, instead of "–" | Kaden: the 48 h columns were empty |
| Saved precipitation (Nov 16, after M5) | Keeps the profile too (temperature, height and humidity per level), since it decides rain or snow at the pin; offline numbers equal online ones | About 40 more values an hour to download |
| Type shown (M5) | Rain only and Snow only each hide mixed as well | Mixed is both |
| Totals by elevation (M5) | The pin's model cell's amount, typed as rain or snow at each band's height by that hour's wet-bulb temperature. The pin's own band uses the pin's height; others the band's middle. Past columns before the run show "–" until observed data (M6) | |
| Freeze-thaw areas (M5) | Not built: the setting has no map design yet, so the switch is not shown | "A switch appears only when it works" |
| Models (M6; by area Dec 4, globe task 6) | Auto picks the models for the area on screen, from the source catalogue's picker: the sharpest model whose area holds the whole screen (a sliver at the edge, 10%, may be left out) starts its chain, and the world model (GDPS) comes last. Canada's chain goes first where regions overlap (HRDPS and HRRR both hold the North Shore). Over BC: HRDPS, then RDPS, then GDPS, as before; the US: HRRR, RRFS, GFS; the Alps: ICON-D2, ICON-EU, ICON; elsewhere and zoomed out to the globe: GDPS. It decides when the map comes to rest, and the model that led keeps the lead while it still holds three quarters of the screen, unless a sharper class of model or Canada's chain holds it. A run older than a day and one cycle (HRDPS 30 h, GDPS 36 h) counts as missing and is named in the top bar ("ICON-D2 too old"); its menu row shows its age and cannot be picked. Since Dec 5 (next row) Auto also fills each spot the main model does not reach from the next best model there, with a labelled border; the model menu lists all ten models, grouped "Covers this view" and "Elsewhere"; a model picked by hand stands alone, everywhere and at every time (no stand-in, no hand-over down the chain; replaces "Auto stands in" of Dec 4). The pin reads the best models at the pin; where they differ from the map's, the details card names them ("At the pin: HRRR, then RRFS…"). Until task 8 the weather colours come only from Canada's models and ECMWF IFS, over BC | Interface rule 4 |
| Model borders (Dec 5) | Every layer, Auto: the best source everywhere on screen, and where it does not reach, the next best source that covers each spot (profile nodes by where each one sits, asked inside that model's area; map grids piece by piece), so no gap is left that a source in the layer's list could fill. A neutral dashed line (the ink tokens, like the freezing line) wherever the source changes on screen, labelled on each side with that side's source and grid ("HRDPS 2.5 km" | "GDPS 15 km"; "· 3-hourly" where that side's steps are coarser; "· no terrain detail" for ECMWF IFS on temperature and wind), repeated along long lines; a hard edge (each pixel is one source, chosen on the device from a small mask texture); it follows the cursor. A source picked by hand: only it, grey beyond with "HRDPS ends here", the time bar ending where it ends ("Beyond HRDPS"), a pin outside reading "Outside HRDPS". The point service's "No data is available for this location" (HTTP 400) means outside the model: never retried, never called "busy". Air quality: RAQDPS (where the app reads it, BC and its neighbours) then CAMS global; radar: ECCC's network edge (Canada and the US); avalanche: the forecast regions' outer edge; the Map layer: the satellite picture's edge. No v8 design: the plainest version from the freezing line's parts and the menu's rows | Interface rules 36 to 40, Weather rule 3 |
| Model menu order (M6) | HRDPS, RDPS; ECMWF IFS, GDPS (v8 04); elsewhere the screen's chain in the same groups (high resolution, then global, ECMWF IFS before GDPS). "Compare two models" left out until designed | |
| Radar (Nov 17; no v8 design) | ECCC's 1 km composite as ECCC draws it, online only. Settings: Shown (Type by default, Rain rate, Snow rate) and grey beyond radar range (on). While Radar is shown the one cursor steps through its frames (last 3 h, every 6 min); the chart spans 3 h with no window choice; Now goes to the newest frame; Play loops the last hour. The readout is ECCC's value at the pin's pixel for the frame the cursor rests on | Plainest version from existing parts until Kaden designs it |
| Observed precipitation (M6) | ECCC HRDPA 6-hour totals at the pin for the week's past, online only; final where it exists, else preliminary; spread evenly over the 6 hours in totals | GeoMet is not for bulk copying, so saved areas leave it out |
| Temperature's past (M6) | Earlier model runs (point API past days), hatched; no gridded temperature analysis is used yet | |
| Scrubbing the past (Nov 17, after M7) | The cursor reaches the 48 hours before the forecast, hour by hour, at the pin (readout, chart, summary, details). The map holds the forecast's first hour and says "map from …". Not with a saved area (no past is saved) | Past maps from earlier runs' grids not yet checked |
| Saved areas (M8) | Many side by side, newest first. Each is named after the map label nearest the box's centre (else "Area N") and remembers its box, layers and window, so Refresh saves the same again from the newest forecast and then removes the old copy | v8 has no list screen: built from the existing rows, switch and notes |
| Save window (M8; by area Dec 4, globe task 6) | 24 h, 48 h, 3 days, Model end, counted from now. A saved area saves its own region's first two models with a usable run, the second for the hours after the first ends (the chain, as online): over BC HRDPS, then RDPS; in the US HRRR, then RRFS; in the Alps ICON-D2, then ICON-EU. "Model end" is the end of the area's second model (over BC RDPS's, about 3½ days). Default 48 h, as in v8 08 | World models (GDPS, GFS, ICON, ECMWF IFS) are not saved: 10 days of a coarse model would mostly add size, and GDPS's saved steps do not match (Nov 26). An area with no regional model (the open ocean) saves no weather |
| How a save reads profiles and wind (M8) | From the point API for every model cell in the box (a few requests, all hours each), when that fits in about five minutes of the free limit (about a 35 km box); else from the map files hour by hour. Amounts always from the map files | Map files: about 9 minutes for any box (about 80 small reads an hour of forecast, six at a time). Checked Nov 17: pressure-level values and 10 m wind are identical from both; 2 m temperature differs (the API adjusts it to the real ground height, as it does online) |
| Offline fill (M8) | With saved data only, temperature and wind fill the saved area in view, not the screen | The fill's points are spaced to the view; over a small area none landed inside |
| Saved data only (M8) | A switch in the saved areas list. While on and an area is saved, the app makes no network requests for weather; with nothing saved it is kept but has no effect | Weak signal hangs requests and drains the battery (architecture) |
| Expired (M8) | An area is marked Expired when every hour it holds has passed | |
| Run refresh (M6) | Look for new runs every 10 minutes while the app is on screen | Open-Meteo's 12Z HRDPS stalled on Nov 16 |
| Air quality (Nov 18; no v8 design) | Map: PM2.5 near the ground for the cursor's hour, from ECCC's RAQDPS (wildfire smoke by default; All PM2.5 in settings), or CAMS global (all PM2.5, 40 km) from the source button. Colours: ECCC's own PM2.5 scale (1–500 µg/m³), blended continuously; nothing drawn under 1. The layer's hours are its source's own (ECCC: 2 days back through earlier runs, 72 h ahead). AQHI: nearest station within 100 km, observed and forecast, as issued (whole number as ECCC shows it, the API's unrounded value beside it). Fires: BC Wildfire Service points and perimeters, neutral marks, status in words; shown when their issued dates say they were burning on the cursor's BC day (the out day counts as out); without an out date, from now on unless Out. Online only; fires kept on the phone | Plainest version from existing parts until Kaden designs it |
| More weather stations (Dec 21, Kaden: "implement them all") | US (National Weather Service, SNOTEL), Austria, BC snow stations, BC Hydro, more BC highways, Alberta, Swiss avalanche stations, airports worldwide. Sources a web page may not read come through a scheduled GitHub job (the station helper), an agreed exception to "no backend". ECCC's and Avalanche Canada's stations always show; the others fill the room between, highest first, never touching | Kaden approved the helper job. `docs/05-data-sources.md` |
| Cameras (Dec 22, Kaden: "add camera to the map overlays"; no v8 design) | A Cameras tile in the map panel, off by default. BC's highway cameras (DriveBC), a neutral marker per place, the highest first where they would touch; a tap opens every picture taken there. The pictures are always the newest, whatever the time slider says. Online only. Ski resorts (16) have a marker that opens the resort's own live camera page (Kaden's choice, Dec 21) | Resort pictures are not open data: Vail Resorts' terms, for one, do not allow posting them elsewhere. Read as live webcams on the map. The plainest version from existing parts. `docs/05-data-sources.md` |
| Layers outside their area (Dec 4, globe task 10) | Each source is asked only where its declared area reaches the screen (or holds the pin): radar, avalanche, ECCC's smoke forecast, the AQHI, BC fires, alerts, weather stations (the world's since Dec 21) and observed rain. Elsewhere nothing is asked or drawn and the grey map shows; the layer says why in plain words. The scrubber starts at the model's first hour outside Canada (observed past rain is Canadian). Satellite shows only where its picture exists (BC) and says "no picture here yet"; a world picture from EOX is a later source. Safety data inside the areas is shown exactly as issued, as before | Interface rule 34 |
| Renderer licence | The GPL-2.0 library stays behind one seam (`render/openmeteo-starter/`). Since M3 it only reads Open-Meteo's map files; the drawing is the app's own (`render/grid-gl/`) | Keeps the choice open if the app is shared |

## 3. Replaced by v8

Do not build these, even where older text mentions them.

- Scrubber options A to D, day tabs, and per-layer scrubbers.
- Panels that slide in from the side. Panels grow from their control.
- A "no pin" state, a "map centre" mode, and a point sheet separate from the layer details.
- Evenly stepped colour scales.
- A "minimum shown" precipitation setting, and "last 6/24/48/72 h" chips in the collapsed sheet.
- A height selector for temperature.
- Double-tap for the full forecast.
- Weather, Snow and Hazards groups in the layer menu.
- The name "Weather app", and the names Zephyrus and Ptarmigan.
- "Codex" as the builder.

## 4. Open: Kaden decides later

- Elevation band rule (valley, mid, alpine) per region. Proposed in M5 (section 2); Kaden to agree or adjust.
- Designs for alerts, search, app settings, saved areas list (plain version in M8), compare, full forecast, light theme, and every layer after wind.
- Whether to keep the repo public (the simple answer to the GPL question) or private.
- Whether any paid source is worth it after a season on the free ones.
- Capacitor and the app stores.
- Maps rule 4 ("almost cartoonish" terrain colours) against the game's natural palette, and each terrain hue (Maps' proposals). Asked Nov 22.
- How see-through clouds are over the weather colours (Effects; they draw over the fills today). Settled Nov 27: the 3D wind streaks replaced the flat wind flow everywhere (Effects rules).
- Colours for the Avalanche and Air quality circles in the layer menu (no token ramp exists).
- For the world on a globe (Dec 3), recommendations Kaden has not changed: GDPS as the world model, Canada first where regions overlap, the pin keeps its place, ground colours and search outside BC (`docs/tasks/globe.md`, "Recommendations that stand").

## 5. Facts to check before relying on them

These came from research and were not all confirmed. Check each before relying on it and record the result here or in `docs/05-data-sources.md`.

- Whether Open-Meteo's map files offer HRDPS as its own model, and whether partial reads work in an iPhone web view.
- The starter library's current name and API. Last seen: npm package `@openmeteo/weather-map-layer`, an `om://` protocol registered with MapLibre's `addProtocol`, data under `openmeteo-data-spatial.b-cdn.net`. It is young and changes often; read its README first.
- Real download sizes for a saved area. M8, Nov 17: an 8 × 6 km box with all three layers for 3 days was 7.3 MB (weather 1.9, map 1.6, terrain 3.0, labels 0.9); the estimate said about 7.
- Avalanche Canada's terms, including keeping bulletins offline. Settled Nov 17 (`docs/05-data-sources.md`, Avalanche): no licence for the API, website material not to be reproduced without written consent, nothing on offline. Kaden decided no email is needed for a personal hobby app using the public API, as long as requests are polite; the latest bulletins and reports are kept on the phone automatically.
- Avalanche Canada's ATES (terrain complexity) data. Nov 17: Kaden decided no permission email is needed (personal hobby app, public government-funded service; polite requests, attribution, shown as published). Built from the per-area KMZ files on Avalanche Canada's services API (`docs/05-data-sources.md`, Avalanche). Still unconfirmed: the colours for Non-avalanche (class 0) and Extreme (class 4) zones. No file on Nov 17 has either; Tempest would show them white and red (placeholders in `core/avalanche/ates.ts`), named in words in the legend. Check if one appears.
- The ATES area index (`public/ates/index.json`) is a copy made by hand: refresh it about monthly in winter with `tools/ates-index.mjs` (see `docs/05-data-sources.md`). A new area is missing from the map until then.
- Mapterhorn's coverage and resolution in BC.
- How much storage iOS grants a home-screen web app, and when it evicts it. M8 asks for persistent storage on every save and the saved areas list says whether the phone agreed: Kaden to report what it says on the iPhone.
- Every access detail marked "not confirmed" in `docs/05-data-sources.md`.
- Current stable versions of every library. Do not trust version numbers written in these documents.
- When ECCC shows wind chill and humidex (M4). The formulas are confirmed; the thresholds used (wind chill at 0 °C or below with wind of 5 km/h or more; humidex from 20 °C when it reaches 25) could not be read on canada.ca from the build machine.
- Whether Open-Meteo keeps older runs' map files long enough. Checked Nov 16: the 00Z and 18Z runs of the previous day were still there.
- The units of wind in Open-Meteo's map files (M7). Checked Nov 17: the files store m/s (1.0 in the file was 3.6 km/h from the point service, same place and hour); the app converts on reading. Before this, the feels-like map's file fallback used m/s as km/h.
- Whether the wind at the terrain matches stations on ridges (M7). Not yet compared: needs a windy day and ridge stations (for example Mt Seymour, Grouse, Whistler Roundhouse).

## 6. Things only Kaden can do

1. Try each round's work on its preview address and say go or change.
2. Approve a new server for the cloud environment's network settings when a chat names one.
3. Start the "Record weather" workflow on GitHub when a new recorded day is needed (`docs/sections/data.md`).
4. Design new screens and layers, and export them into `design/`.
5. Keep the Protomaps key: the repository variable `ProtomapsAPIKey` (done Dec 4), locked to `1kadenfoy-bit.github.io` and `localhost` on Protomaps' account page.
