# Tempest: data sources and models reference

2026-11-14 · Kaden Foy

Everything the app needs is available free for personal use: Open-Meteo for forecasts, ECCC for Canada-only products, Avalanche Canada and BC open data for hazards, and OpenStreetMap for trails. This is the condensed reference; the full research report has the detail.

## Picks at a glance

The app can run on free, open data: Open-Meteo for forecasts, ECCC for the Canada-only data, and open map and terrain files drawn by MapLibre. Every pick below came out of the research report; nothing here is new.

| Decision | Pick | Runner-up | Confidence |
| --- | --- | --- | --- |
| Forecast data | Open-Meteo (free for non-commercial use) | Raw GRIB from ECCC and ECMWF, processed on a home server | High |
| Models | HRDPS to 48 h, RDPS to day 3.5, then ECMWF IFS and GDPS | RRFS as a second high-resolution opinion | High for the Canadian models, medium for the rest |
| Probability | ECMWF ENS and GEPS through Open-Meteo's Ensemble API | ECCC's ready-made REPS probability layers | Medium |
| Canada-only data | ECCC GeoMet and its OGC API (radar, alerts, smoke, rivers) | None needed | High |
| Base map and terrain | Protomaps and Mapterhorn as PMTiles, contours drawn on the device | NRCan HRDEM lidar where it exists | Medium until sizes are tested |
| Weather drawing | Open-Meteo's weather-map-layer to start | WeatherLayers GL or a hand-written shader | Medium; the library is young |
| Avalanche | Avalanche Canada's API, shown unaltered | None | High; read their terms first |
| Hiking trails | OpenStreetMap, BC open data, Kaden's own GPX | None open | Medium; BC coverage not yet checked |
| Touring routes | Draw your own, plus Avalanche Canada's ATES areas | OpenStreetMap ski-tour tags | High that no open catalogue exists |
| Meteoblue and Windy APIs | Skip both | Meteoblue's free year, for comparison only | High |
| Canadian extras | Mountain station feeds, resource roads, lidar terrain for regular zones, then lightning, evacuation orders and highway events | Wave and current models, for paddling | High that they are open; some access details unchecked |

## Weather models

For BC mountains the working stack is HRDPS for the next 48 hours, RDPS to day 3.5, then ECMWF IFS and GDPS, with ensembles supplying probability. All are free to use; only the way they are fetched differs.

### Deterministic models

| Rank for BC | Model | Operator | Grid | Range | Runs | Strongest at |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | [HRDPS Continental](https://eccc-msc.github.io/open-data/msc-data/nwp_hrdps/readme_hrdps-datamart_en) | ECCC | 2.5 km | 48 h | 4 a day | Short-range mountain weather; Avalanche Canada forecasters rate it the best short-term match to mountain terrain |
| 2 | [ECMWF IFS HRES](https://open-meteo.com/en/docs/ecmwf-api) | ECMWF | 9 km | 10 to 15 days | 4 a day | Days 3 to 10; open since 1 Oct 2025 under CC BY 4.0 |
| 3 | [RDPS](https://avalanche.ca/blogs/gettingthemeteogram) | ECCC | 10 km | 84 h | 4 a day | Trends for days 2 to 3.5; handles terrain less well than HRDPS |
| 4 | [RRFS](https://www.fox10tv.com/2026/11/06/noaa-retires-nam-weather-model-introduces-new-rrfs-forecasting-system/) | NOAA | 3 km | 18 h hourly, 84 h four times a day | Hourly | A second high-resolution opinion covering Canada; operational 3 Nov 2026, replacing NAM |
| 5 | [GDPS](https://avalanche.ca/blogs/gettingthemeteogram) | ECCC | 15 km | 10 days | 2 a day | Long-range planning; a cross-check on ECMWF |
| 6 | [GFS](https://open-meteo.com/en/docs/gfs-api) | NOAA | 13 km | 16 days | 4 a day | Longest range; a third independent global opinion |
| 7 | [ICON Global](https://open-meteo.com/en/docs) | DWD | about 11 km | 7.5 days | Every 3 to 6 h | Another global cross-check |
| 8 | [HRDPS West (experimental)](https://eccc-msc.github.io/open-data/msc-data/nwp_hrdps/readme_hrdps-datamart-alpha_en) | ECCC | 1 km | 48 h | 2 a day | Finest terrain detail over BC; experimental, on a test server |
| 9 | [HRRR](https://wherobots.com/discover/hrrr/) | NOAA | 3 km | 18 to 48 h | Hourly | Rapid updates, but a US domain; only useful near the border |

### Models by region (Dec 3, 2026)

The source catalogue (`adapters/openmeteo-maps/catalogue.ts`; `docs/03-architecture.md`, "The resolver") holds these chains. The picker gives Canada's over BC, as before. The US and European models are catalogue entries only until Auto by area (`docs/tasks/globe.md`, task 6).

| Region | Chain, finest first | Map files (surface; profile) | Grid | Reach | Runs a day | Maker |
| --- | --- | --- | --- | --- | --- | --- |
| Canada | HRDPS, RDPS, GDPS | `cmc_gem_hrdps`; `cmc_gem_rdps_10km`; `cmc_gem_gdps_15km` and `cmc_gem_gdps_15km_upper_level` | 2.5, 10, 15 km | 48 h, 84 h, 10 days | 4, 4, 2 | ECCC |
| United States | HRRR, RRFS, GFS | `ncep_hrrr_conus`; `ncep_rrfs_conus`; `ncep_gfs013` and `ncep_gfs025` | 3, 3, 13 km (GFS profile 25 km) | 18 h (48 h from the 00, 06, 12, 18 Z runs), 84 h, 16 days | 24, 4, 4 | NOAA NCEP |
| Europe | ICON-D2, ICON-EU, ICON | `dwd_icon_d2`; `dwd_icon_eu`; `dwd_icon` | 2, 7, 13 km | 48 h, 5 days, 7.5 days | 8, 8, 4 | DWD |
| World | GDPS | as above | 15 km | 10 days | 2 | ECCC |

- **Areas.** Each model's outline is its grid's, read from the starter library. HRDPS reaches into the northern US (Seattle, Mount Baker, New England): there Canada's chain leads. RDPS's square grid reaches over the North Pole into Europe north of about 49° N; there ICON-EU's sharper grid wins.
- **NAM 3 km.** It is not in the map files (no `latest.json`, nothing under `data_spatial/`); NOAA retired it on Nov 3, 2026. Its successor **RRFS** fits between HRRR and GFS instead: 3 km on HRRR's grid, 84 h, four runs a day, the full profile. It is in the map files and the point service (`ncep_rrfs_conus`), and new: operational since Nov 3, 2026.
- **ICON's files moved to DWD's own triangles (found Jan 1, 2027).** `dwd_icon_d2`, `dwd_icon_eu` and `dwd_icon` answer 404 in the map files; the same models are there as `dwd_icon_d2_native`, `dwd_icon_eu_native` and `dwd_icon_global_native`, each a list of triangles (542,040, 768,608 and 2,949,120) whose places are in `data/<name>/static/coordinates.om` (3, 5 and 18 MB). The reader (`render/openmeteo-starter/icon-cells.ts`) gives each cell of the old latitude and longitude grid the value of its nearest triangle, and reads only the blocks under the view, from the outlines `tools/icon-cells.mjs` made. Checked against the point service at six places: temperature within 0.6 °C, and rain within what neighbouring cells differ by (5.7 against 3.1 mm at most). Recorded weather still holds the old files under the old names; `app/data/recorded-replay.ts` gives them under the new ones.
- **ICON's files were old again.** On the evening of Dec 3 the newest ICON-D2, ICON-EU and ICON runs in the map files were from Nov 30, as on the morning. A run that old must count as missing (task 6).
- **NOAA and DWD credits.** NOAA's forecasts are a US government work, in the public domain (weather.gov disclaimer, which Open-Meteo's licence page links). DWD's are CC BY 4.0 with "Deutscher Wetterdienst" as the source (Open-Meteo's licence page; DWD's copyright page could not be reached from the build machine). Both are in the credits.

#### Height data (temperature, height and humidity on pressure levels)

The temperature and wind layers need the profile on the app's 14 levels, 1015 to 600 hPa (`core/vocabulary.ts`). Read Dec 3, 2026 from each model's newest `latest.json` in the map files:

| Model | Levels in the files | The app's levels missing | Wind stored as |
| --- | --- | --- | --- |
| HRDPS | 28 | none | speed and direction |
| RDPS | 31 | none | speed and direction |
| GDPS (upper-level files, every 3 h) | 31 | none | speed and direction |
| HRRR | 39 | 1015, 985, 970 | east and north parts |
| RRFS | 39 | 1015, 985, 970 | speed and direction |
| GFS (only in `ncep_gfs025`; `ncep_gfs013` has none) | 44 | 1015, 985, 970 | east and north parts |
| ICON-D2 | 11 (200 to 1000 hPa) | 1015, 985, 970, 925, 900, 875, 800, 750, 650: keeps only 1000, 950, 850, 700, 600 | east and north parts |
| ICON-EU | 17 | 1015, 985, 970, 875, 750, 650 | east and north parts |
| ICON | 18 | 1015, 985, 970, 875, 750, 650 | east and north parts |
| ECMWF IFS (`ecmwf_ifs`, 9 km) | none; `ecmwf_ifs025` (25 km, every 3 h) has 5 of the app's: 1000, 925, 850, 700, 600 hPa (read Jan 1, 2027) | the other nine are filled from those five | east and north parts |
| HRDPS West (`cmc_gem_hrdps_west`, read Dec 18) | none (the point API `gem_hrdps_west` answers nothing at 850 hPa either) | all: worked out from its values near its own ground, below | speed and direction |

- **What it means for task 8.** Every new model has a profile, but on fewer levels near the ground. Terrain correction must then work from the levels a model has (not yet checked in `core/temperature/`); with ICON-D2's five levels below 4 km it will be coarser. The reader turns east and north parts into speed and direction (the starter library's derivation rules), so wind needs no change.
- **Checked Dec 5 (model borders).** HRRR answers the point service with nulls at 1015, 985 and 970 hPa (heights, winds, humidity), as the table says, and the units "undefined" for them. The app fills those levels from the model's others (`fillLevels`, core/temperature/profile.ts), from heights alone when wind reads them. Before Dec 5 the snow line's humidity check and the wind's height check threw away every HRRR node, so HRRR never drew temperature or wind on the map. Outside a model's area the point service answers HTTP 400 "No data is available for this location" for the whole request: the app now asks only places inside each model's area, splits a refused request to find the place, remembers it, and never asks it again.
- **HRDPS West, in the app since Dec 18 (Kaden).** Open-Meteo calls it `cmc_gem_hrdps_west` in the map files and `gem_hrdps_west` in the point API (its server code, `Sources/App/Gem/GemDomain.swift`, reads it from ECCC's experimental server `dd.alpha.weather.gc.ca`). 1 km rotated grid (1330 × 1180 points), 48 h hourly, runs at 00 and 12 UTC. Its outline covers BC south of about 57° N in the west and 60° N in the east (Haida Gwaii and Victoria in, Atlin out), western Alberta to Calgary, and Washington and northern Idaho and Montana. Map files list precipitation, snowfall, 2 m temperature and humidity, 10 m wind and gusts, cloud cover (total only), snow depth, radiation, and wind and temperature at 40, 80 and 120 m; no pressure levels. It is picked by hand only, like ECMWF IFS, and is in no Auto chain.
- **ECMWF IFS by height (Jan 1, 2027).** Open-Meteo keeps the 9 km surface values as `ecmwf_ifs` and the values by height as `ecmwf_ifs025`, in the map files and the point service alike; each answers nothing for the other's. The app asks both and joins them hour by hour (`SPLIT` in `adapters/openmeteo-api/point-series.ts`).
- **HRDPS West by height (Jan 1, 2027).** It publishes temperature at 40 m above its own ground, wind at 10, 40, 80 and 120 m, and humidity at 2 m. The ground's height is its `HSURF` file, or `elevation=nan` in the point service, which then gives the model's own values and ground. How temperature and humidity change with height is worked out from the cells within 40 km, which lie at many heights (`core/temperature/ground-profile.ts`), and the wind is the published one at the place's height above the model's ground (`core/wind/near-ground.ts`). The layers then read it like every other model's levels. The 40 m temperature is used because the one at 2 m also holds the cold air of valley floors: against HRDPS's own levels at four places in BC, every 3 hours for 42 hours, at 100 to 1,500 m, it was 1.2 °C too cold from 2 m, and 0.1 °C too warm with a mean error of 0.6 °C from 40 m. Above the highest ground near a place the temperature falls at the standard 6.5 °C a kilometre, so high up it is a guess. No clouds: they need humidity by height.
- **The point forecast service.** Its server code (open-meteo on GitHub, read Dec 3) gives HRRR 39 pressure levels (temperature, height, humidity, wind), GFS 44, and pressure-level variables for the ICON family; ICON-D2 answered with height data at 46.5° N 8° E on Dec 3. A live call on Dec 3 (`gfs_seamless`, the Wasatch) returned temperature and height at 700 and 850 hPa for 10 days. The other models could not be called live: the free daily limit was spent on the build machine. Point-service names: `gfs_hrrr`, `ncep_rrfs_conus`, `gfs_global`, `icon_d2`, `icon_eu`, `icon_global`.

### Ensembles, for probability layers

| Rank | Ensemble | Members | Grid | Range | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | [ECMWF IFS ENS](https://open-meteo.com/en/docs/ensemble-api) | 51 | 25 km (open tier) | 15 days | Best general-purpose spread; every 6 h |
| 2 | [REPS](https://eccc-msc.github.io/open-data/msc-data/nwp_reps/readme_reps_en) | 20 + control | 10 km | 3 days | Canada-focused; ECCC publishes ready-made probability and percentile grids; not on Open-Meteo |
| 3 | [GEPS](https://open-meteo.com/en/docs/ensemble-api) | 21 | 25 km | 16 days | Canadian global ensemble; every 12 h |
| 4 | [GFS ensemble](https://open-meteo.com/en/docs/ensemble-api) | 31 | 25 km | 10 days (35 at 50 km) | Every 6 h |
| 5 | [RRFS/REFS](https://open-meteo.com/en/docs/ensemble-api) | 5 | 3 km | 2.5 days | The only convection-scale ensemble reaching Canada; few members |
| 6 | [Google WeatherNext 2](https://open-meteo.com/en/docs/ensemble-api), ECMWF AIFS | 64 / 51 | 25 km | 15 days | AI ensembles; extra opinions, less proven in mountains |

### Cautions that shape the design

- **HRDPS runs dry in the mountains.** A [Fernie study](https://arc.lib.montana.edu/snow-science/objects/ISSW2023_P1.06.pdf) found it under-forecast precipitation on 83% of winter precipitation days. Show the model name on every layer and treat snowfall totals as a floor.

- **Ensembles are coarse.** At 10 to 25 km they say how confident the forecast is, not what happens on one ridge. Pair their spread with a high-resolution model and terrain downscaling.

- **Rankings beyond the Canadian models are general guidance**, not a BC verification. The app's own model comparison will say more after a season.

## Weather data APIs

Open-Meteo comes first: free for a personal, non-commercial app, no key, and almost every model above can be picked individually. ECCC fills the Canada-only gaps. Meteoblue and Windy are priced for businesses.

| Rank | Source | Cost | What you get | Catches |
| --- | --- | --- | --- | --- |
| 1 | [Open-Meteo](https://open-meteo.com/en/pricing) | Free for non-commercial use: 600 calls a minute, 5,000 an hour, 10,000 a day; attribution under CC BY 4.0 | About 49 selectable models including HRDPS, RDPS, GDPS, ECMWF IFS 9 km, GFS, HRRR and ICON. The free tier also has the Ensemble, Historical, Previous Runs, Air Quality, Elevation, Marine and Flood APIs, and gridded map files for MapLibre | No uptime guarantee. No radar, alerts or REPS |
| 2 | [ECCC MSC GeoMet and Datamart](https://eccc-msc.github.io/open-data/usage-policy/readme_en) | Free, anonymous; attribution required | Radar composite, precipitation type, radar extrapolation, alerts, REPS probability layers, AQHI, smoke, river levels, climate observations, plus HRDPS, RDPS and GDPS as map layers or raw GRIB2 | Bulk downloading of WMS tiles is prohibited, so GeoMet suits live viewing, not saved areas. Raw GRIB2 needs your own processing |
| 3 | Direct from source ([ECMWF open data](https://www.ecmwf.int/node/29013), NOAA, Datamart GRIB2) | Free data; costs effort | Full control, any variable, your own tiles and saved files | Needs an always-on machine to fetch and convert GRIB; a home server would do. Phase 2 at the earliest |
| 4 | [Meteoblue](https://business.meteoblue.com/pricing) | Free Weather API for one year, 10 million credits; then prepaid credits, or Premium API listed at EUR 2,400 a year; map tiles EUR 2,400 a year | Their own blended forecast, multimodel packages, good meteogram images | A standard hourly 7-day call costs about 8,000 credits, so the free year is roughly 1,250 calls. No raw grids for drawing your own layers |
| 5 | [Windy API](https://api.windy.com/point-forecast/pricing) | Point Forecast EUR 990 a year; [Map Forecast](https://api.windy.com/map-forecast/pricing) EUR 990 a year plus EUR 1,000 for ECMWF | Windy's layers and models in an embeddable map | The free tier is for development only and returns deliberately shuffled data. No ECMWF in point forecasts |

**Use:** Open-Meteo for point forecasts, model comparison, ensembles and gridded layers. GeoMet for radar, alerts and smoke while online. Direct GRIB processing only if a wall is hit: REPS probabilities, HRDPS fields Open-Meteo lacks, or saved-area files. Meteoblue's free year is worth taking only to compare its forecast against HRDPS at Kaden's spots.

### How often the app asks (Data rule 1, Nov 27, 2026)

The free limits are shared by the app, the tests and every chat, so the app asks a server again only when something new could be there, and uses what it already has in between (in memory, or kept on the phone). Never at the cost of speed: a new run still shows as soon as before. Checked by the server budget test (`e2e/requests.spec.ts`, `docs/testing.md`).

**When each model's runs appear.** Measured Nov 27 from Open-Meteo's own map-file bucket (when each run's last file and its `latest.json` were written, every run from Nov 20 to 27) and the point API's `meta.json` (`update_interval_seconds` 21600 for HRDPS, `last_run_availability_time` 3 h 23 min after the 12Z run). Open-Meteo's model-updates page and ECCC's HRDPS page could not be opened from the build machine (their hosts are not allowed in this environment); the timestamps are the source's own record.

| Model | Runs (UTC) | Complete on Open-Meteo after the run time | The app asks again from |
| --- | --- | --- | --- |
| HRDPS | 00, 06, 12, 18 | 3.3 to 5.4 h (most 3.3 to 4.5) | run + 6 h + 3 h |
| RDPS | 00, 06, 12, 18 | 3.9 to 4.9 h | run + 6 h + 3.5 h |
| GDPS (surface and profile files) | 00, 12 | 4.8 to 5.9 h | run + 12 h + 4.5 h |
| ECMWF IFS | 00, 06, 12, 18 (06 and 18 shorter: 109 hours, not 145) | 6.0 to 7.0 h | run + 6 h + 5.5 h |
| HRDPS West (Dec 18: one run seen; Open-Meteo's code expects 6 h 27 min) | 00, 12 | 6.9 h | run + 12 h + 6 h |
| The point API's HRDPS run | as HRDPS | about the same as the map files | when the map files have a newer run than the point API served |

"Asks again from" sits below the fastest run seen, so a run is never shown later. From then the app looks every 10 minutes while it is on screen, and when it comes back to the screen, as it always did. On opening it always asks (one small file per model). Without signal it always asks: the failure is what sends it to a saved area. The timetable is `core/time/run-schedule.ts`; a model not listed there is asked every time.

**Every source:**

| What | Changes | The app asks |
| --- | --- | --- |
| Newest run of each model (`latest.json`) | At the times above | On opening; then only once a newer run could be complete; then every 10 min while on screen |
| Point forecasts (pin, map nodes, saved areas) | With each run | Once per run and place; kept on the phone until the next run (`app/data/api-cache.ts`); opening the layer menu asks for the view's temperature and wind before one is picked (Dec 22); a count of the free limit kept on the phone |
| Map files (`.om` pieces) | Never, once written | Each piece once: kept in memory (32 MB of pieces; the size of up to 1,024 files, before Nov 27 only 64) and, since Dec 22, on the phone (200 MB at most, dropped 36 hours after last use: `render/openmeteo-starter/kept-blocks.ts`). Precipitation, zoom 7 and closer: the next 12 hours are read once the map has rested 1.5 s and finished loading, only within a minute of a touch, about 3 to 4 MB per new view, and not when the phone asks apps to save data (`app/weather/read-ahead.ts`) |
| Terrain tiles, map letters and icons | Never, once published | Once each: the newest 1,500 stay on the phone (`tempest-seen-v1`, `public/sw.js`), apart from saved areas' own copies |
| Tree-free ground (GEDTM30) | Never, for one version of the file | One 7 MB block when a route on satellite-only ground is opened; the newest 4 stay on the phone (`tempest-tree-free-v1`) |
| Radar frames (GeoMet) | Every 6 minutes | At most once every 6 minutes, only while radar is shown |
| Radar at the pin | Final once issued | Once per frame and place; a failure once more after 3 s |
| Observed precipitation (HRDPA; the US's daily totals) | Every 6 hours; once a day | Once per place and 6 hours; the last 16 places kept |
| Avalanche bulletins | Once a day (late afternoon), updated now and then | At most every 30 min, only while the layer or its summary strip is shown; kept on the phone. Safety data: an update is never held back for a day |
| Avalanche field reports | As they come | At most every 10 min while shown |
| Weather alerts | As issued | When the pin moves or the app comes back, at most every 5 min per place |
| Stations | Hourly (ECCC), 10 to 60 min (Avalanche Canada) | Only while the overlay is on: ECCC at most every 5 min, Avalanche Canada's list once a day, its readings every 10 min |
| Air quality: RAQDPS runs, AQHI, fires | Twice a day; hourly; about every 15 min | Only while shown: runs every 10 min, AQHI every 15 min, fires every 30 min (kept on the phone) |
| ATES areas | Rarely | Kept on the phone 30 days |

**After a refusal or an error.** The pin's forecast and the forecast summary ask again after 3, 6, 12, 24, 48 and 96 seconds (about 3 minutes), or at the time the service gave, then stop (`core/time/retry.ts`). With nothing to show, the time line says "The forecast service is not answering · move the pin to try again". Another place, layer or run starts afresh, and so do the app coming back to the screen and the connection coming back. Before Nov 27 a dropped pin's forecast was asked every minute for as long as the service refused (99 times in an hour). While the service refuses only briefly, a dropped pin reads just its next 48 hours of rain and snow amounts from the map files; its air profile and the longer models wait for the service (Data rule 3, Nov 28: before, a refused pin on Precipitation read about 6,000 map-file pieces hour by hour). Once the service is out for long (its daily limit), everything is read from the map files as before; outside HRDPS (Dec 22: a pin in Kyrgyzstan said "busy" all day) the pin's first model gives its next 48 hours from them, and the later days come when the service answers again. The phone also counts the day (`app/data/api-cache.ts`): a view of the map costs 45 to 85 calls and a pin about 8, so past 8,000 calls the map reads the map files and the rest is kept for the pin. Bulletins, alerts and fires try once more after 3 s, then show the copy kept on the phone with its age; avalanche and air quality say "tap to retry".

**A pin read from the map files (Jan 2, 2027).** Open-Meteo keeps the same numbers a second way: one file a variable with all its hours together (`data/<model>/<variable>/chunk_<n>.om`), which the point service itself answers from. While the service is out for long, the pin's hours now come from those (`adapters/openmeteo-maps/hours.ts`). Measured live with the service refusing, nine variables over a whole run: HRDPS 136 downloads in place of 880, RDPS 70 of 1,536, GFS 44 of 1,672 (three variables), each value the same. The files of one run are written over half an hour, and `static/meta.json` after the last of them: when it does not name the run wanted, or a file is newer than it, the files by hour are read as before, so two runs never mix. Saving an area uses them too for what the point service does not give, from 24 hours on. Also found: where a long model steps by three hours (GDPS after 84 h, GFS after 120 h), the files by hour hold what fell in all three, and the pin took it for an hourly rate, so its rain came out three times too high while the service was out; now every hour has its own amount.

**After a dropped connection (Nov 28, `e2e/signal.spec.ts`).** The same waits (3 s to 96 s, then stop) now also cover what used to wait for a tap or a move: the models' newest runs when none was reached ("Weather unavailable"), the map's weather, the observed precipitation at the pin, and the pin's height. When the phone says the signal is back, each is asked at once. While there is no signal the time line says so ("No signal · … will load when it is back"), not "Loading" or "busy". A request that fails for want of a connection is never kept as "nothing there": before, the observed precipitation counted no signal as no rain, for 6 hours. On a saved area because the signal was gone (not "Saved data only"), the 10-minute look for new runs goes on, so the app goes back to live data once the signal returns.

## Map, terrain and base layers

MapLibre GL JS draws everything. Base map, terrain and contours can all be free, open and cut out by region as PMTiles files.

### Base map and terrain

| Need | Pick | Notes |
| --- | --- | --- |
| Roads, trails, water, labels | [Protomaps basemap](https://docs.protomaps.com/basemaps/downloads) (OpenStreetMap as one PMTiles file) | Free daily builds; `pmtiles extract` cuts out any bounding box; the topo style is ours to write |
| The whole globe (since Dec 4) | [Protomaps' hosted map](https://protomaps.com/api) (`api.protomaps.com/tiles/v4/{z}/{x}/{y}.mvt`) | Checked Dec 4, 2026, with Kaden's key: Basemap layers version 4.15.1 (our BC files: 4.15.x, the same nine layers, and a North Shore zoom-15 piece held the same features in both); bounds the whole planet (±180°, ±85.05°); zoom 0 to 15; answers with `Cache-Control: public, max-age=14400`, brotli-compressed. Free for non-commercial use with a key from a free account, locked to the app's addresses; a soft limit of 1,000,000 pieces a month (going over is not cut off). The key is the repository variable `ProtomapsAPIKey`, read at build time (`docs/03-architecture.md`). **Not kept offline:** Protomaps' terms of use forbid "stream catching" (downloading, storing or passing on copies of what it serves), and nothing on its site allows keeping its map on the phone, so saved areas copy our own BC files and areas outside BC keep the weather only. Updated "at an irregular, less-than-weekly frequency", with no date in its TileJSON, so the Map layer names no date for it |
| Hillshade and 3D terrain | [Mapterhorn](https://protomaps.com/blog/mapterhorn-terrain/) terrain tiles | Open terrain as PMTiles, Copernicus 30 m globally with lidar where countries publish it; extractable by bounding box |
| Trees out of a route's heights | [GEDTM30 1.2](https://codeberg.org/openlandmap/GEDTM30), OpenGeoHub, CC BY 4.0 | Worldwide bare-ground model, 30 m, one 432 GB file read by byte range, about 7 MB a block. Against laser scans (Dec 23, 2026): typical error 4.4 m on BC trails where the satellite model has 15 m; better or level in 11 of 14 mountain areas in nine countries, up to 2 m worse in three |
| What covers the ground, for the 3D landscapes | [2020 Land Cover of Canada](https://open.canada.ca/data/en/dataset/ee1580ab-a23d-4f86-a09b-79763677eb47), Natural Resources Canada, Open Government Licence – Canada | Checked Dec 24, 2026: one cloud-optimised GeoTIFF on `datacube-prod-data-public.s3.ca-central-1.amazonaws.com`, which answers any page and byte ranges, so the app reads it directly: 30 m, 15 classes, blocks of 512 × 512 (15 km of ground, 1 to 150 KB) with halved copies. Canada only; the same project's North American map has no copy a web page may read that we found. ESA WorldCover (the world, 10 m) refuses web pages |
| The same in the US | [National Land Cover Database](https://www.mrlc.gov/), US Geological Survey and the MRLC Consortium, public domain | Checked Dec 31, 2026: the makers' own map server (WMS) answers any page; it draws each class in its legend colour, so the app reads the class from the colour. 512 × 512 points in about half a second, 6 to 85 KB, kept on the phone. Lower 48 states 2021, Alaska 2016, Hawaii 2001. Its classes are put in Canada's (`adapters/mrlc-landcover/landcover.ts`) |
| Which landscape a place has | [RESOLVE Ecoregions 2017](https://ecoregions.appspot.com), CC BY 4.0 | The world's 846 ecoregions as outlines (150 MB); `tools/build-landscapes.mjs` sorts those of Canada and the US into eleven and keeps them as a grid of 0.1° (21 KB) |
| Contour lines | [maplibre-contour](https://github.com/maplibre/maplibre-agent-skills/issues/19) | Generated on the device from the same terrain tiles, so no separate download |
| Ski runs, lifts and resorts | [OpenSkiMap](https://openskimap.org), which joins OpenStreetMap's ski data and adds heights | Three world files, refreshed daily (`tiles.openskimap.org/geojson/{ski_areas,lifts,runs}.geojson`, about 1 GB unpacked; send `Accept-Encoding: gzip`). `tools/build-ski.mjs` cuts them down to what is open for downhill skiing: 5,400 resorts, 26,600 lifts and 106,000 runs in 1,743 one-degree squares, 9.5 MB in all, the biggest 0.6 MB (Dec 22). About half the resorts are only a point there, so their outline is drawn round their runs and lifts. Run difficulty is as mapped; 'freeride' and 'extreme' count as expert. It does not say what is open today |
| Satellite picture | [EOX Sentinel-2 cloudless](https://s2maps.eu) 2025, one cloud-free picture for the year | Read from EOX's own tile service (`tiles.maps.eox.at`) as the map needs it, on the Find and Trips tabs only (Kaden, Dec 22; until then the app carried a copy of BC, most of it about 100 m a pixel). The whole world to zoom 14, about 10 m a pixel, the most this source has. Mostly summer; no winter version. Needs the network (`app/map/satellite.ts`) |
| Forest, treeline and alpine zones; glaciers | DataBC: biogeoclimatic zones (BEC) and Freshwater Atlas glaciers, public WFS at `openmaps.gov.bc.ca` | Built once by `tools/build-terrain-tiles.mjs` (Maps, Nov 26) into `terrain.pmtiles`; the app never calls the government server. Zones for the North Shore, Sea to Sky and Kootenay Pass only so far; glaciers for all of BC (outlines may be older than today's ice). Licence assumed Open Government Licence – BC, credit "Province of British Columbia" (not confirmed: the catalogue was blocked from the build machine) |
| Ground and glaciers outside BC (since Dec 4) | The base map's own land cover (zoom 0 to 7) and OpenStreetMap land use: forest, grass and fields, wetland, sand, bare rock, built-up land, water, and OpenStreetMap's glacier outlines (`app/map/osm-glaciers.ts`) | Glaciers from OpenStreetMap are drawn only where their middle lies outside BC (BC's simplified outline, about 20 km), so inside BC the Freshwater Atlas outlines stay the only glaciers (Maps rule 15). The BC zones (forest, parkland, alpine) exist only in BC (Maps rule 7). The land cover calls deserts and bare mountains alike "barren", drawn as bare rock |
| Cloud cover | Open-Meteo, the existing point forecast and map files (Data, Nov 22) | Total, low, mid and high cover in % at a place from all four models (HRDPS, RDPS, GDPS, ECMWF). Over a map view, HRDPS, RDPS and GDPS give total cover only; ECMWF gives all four. No model gives cloud base or top; the Clouds layer works them out from humidity by height ("Clouds", below). Variable names `cloud_cover`, `cloud_cover_low`, `_mid`, `_high` |
| Better Canadian elevation | [NRCan MRDEM-30 and HRDEM](https://geo.ca/initiatives/national-elevation-data-strategy/) | MRDEM is 30 m nationwide; HRDEM is 1 to 2 m lidar where flown |

In BC, Mapterhorn's detailed zooms are mostly the 30 m model stretched, with lidar in few places, according to [one developer's testing on Vancouver Island](https://github.com/TecnaGamer/BeamNG.Earth/pull/206). Fine for hillshade and contours; it matters for slope shading.

### Canadian terrain

| Rank | Dataset | Detail | Access | Use |
| --- | --- | --- | --- | --- |
| 1 | [NRCan HRDEM](https://natural-resources.canada.ca/science-data/science-research/geomatics/more-high-resolution-lidar-elevation-data-now-available) | 1 to 2 m lidar where flown; BC coverage grew by about 20,500 km2 after May 2024 | Open, federal licence | Slope shading in zones it covers |
| 2 | [LidarBC](https://www2.gov.bc.ca/gov/content/data/geographic-data-services/topographic-data/lidarbc) | Point clouds and derived elevation models by project area | Open, BC licence | Where HRDEM has gaps |
| 3 | NRCan MRDEM-30 | 30 m nationwide | Open | Fallback everywhere |
| 4 | [BC 25 m DEM](https://open.canada.ca/data/en/dataset/7b4fef7e-7cae-4379-97b8-62b03e9ac83d) | Province-wide, from older TRIM mapping | Free download | Little gain over 30 m |
| 5 | [CHS NONNA bathymetry](https://open.canada.ca/data/dataset/d3881c4c-650d-4070-bf9b-1e00aabf0a1d) | Sea-floor depth at 10 m or 100 m, GeoTIFF | Free; non-navigational use only | Depth shading for paddling |

Plan: keep Mapterhorn for hillshade and contours everywhere; for slope shading, build terrain tiles from lidar for the few zones toured most, as a one-off job saved as PMTiles like any other region file.

### Extra map layers

| Rank | Dataset | What it adds | Access |
| --- | --- | --- | --- |
| 1 | [Forest Tenure Road Segment Lines](https://open.canada.ca/data/dataset/9e5bfa62-2339-445e-bf67-81657180c682) and the [Digital Road Atlas](https://www2.gov.bc.ca/gov/content/data/geographic-data-services/topographic-data/roads) | Forest service and resource roads; the authoritative source for trailhead access | Open, BC licence |
| 2 | [Parks Canada trails](https://open.canada.ca/data/en/dataset/64a90e8d-5bc0-4027-8645-b5881b4068d4) | Hiking trails Parks Canada is responsible for, refreshed weekly; companion layers for gates, campsites, place names | GeoJSON and ArcGIS REST |
| 3 | [BC Freshwater Atlas](https://www2.gov.bc.ca/gov/content/data/geographic-data-services/topographic-data/freshwater) | Streams, lakes and watersheds in more detail | Open, BC licence |
| 4 | [CanVec](https://open.canada.ca/data/en/dataset/8ba2aa2a-7bb9-4448-b4d7-f164409fe056) | National 1:50,000 topographic vectors | WMS and an extraction tool |
| 5 | [BC Vegetation Resources Inventory](https://catalogue.data.gov.bc.ca/dataset/2ebb35d8-c82f-4a17-9c96-612ac3532d55) | Forest cover, updated yearly; the forest-density input AutoATES needs | Open |
| 6 | [Alberta Crown Land Trails](https://open.canada.ca/data/dataset/97415cb9-1a6f-4886-9212-d91097c9a23e) | Trails on Alberta public land and in provincial parks | Open |

### How weather overlays get drawn

| Rank | Approach | Fit |
| --- | --- | --- |
| 1 | [Open-Meteo weather-map-layer](https://github.com/open-meteo/weather-map-layer): reads `.om` files from a public AWS bucket and draws rasters, contours, arrows and value labels in MapLibre, colour scales on the device | Fastest route to a prototype; not yet production-ready by its authors' own flag; GPL-2.0 |
| 2 | [GeoMet WMS](https://eccc-msc.github.io/open-data/msc-data/obs_radar/readme_radar_geomet_en) image layers | Right for radar, alerts and smoke; online only, ECCC's colours |
| 3 | [WeatherLayers GL](https://github.com/weatherlayers/weatherlayers-gl) with our own data | Mature (raster, contour, particles, high/low) on deck.gl, MPL-2.0 since 2025; we must supply the data. Phase 2 |
| 4 | Hand-written WebGL layer, the way [Yr.no does](https://client.yr-maps.met.no/usage) | Full control; most work |

Animated wind options: [maplibre-gl-wind](https://github.com/geoql/maplibre-gl-wind) (MIT, deck.gl), mapbox-exif-layer, and WeatherLayers GL's particle layer.

### Place names for search

Checked Nov 17, 2026 (used by `adapters/bc-geonames/`, search panel in M9):

- **Source.** BC Geographical Names Web Service (BCGNWS), the Province's official names: peaks, ranges, passes, glaciers, lakes, creeks, parks and communities, with feature type and position. OpenAPI spec `bcgov/api-specs` `bcgnws/bcgnws.json`, version 3.x.x.
- **Request.** `GET https://apps.gov.bc.ca/pub/bcgnws/names/search?outputFormat=json&name=Seymour*&outputSRS=4326&outputStyle=detail&itemsPerPage=40`. `*` is the wildcard. Matching is by whole words of the name, so "Seymour" finds Mount Seymour, Seymour Lake and Seymour Creek; several words return names with any of them, relevance first, so the app filters again. Other parameters: `exactSpelling`, `featureClass`, `featureCategory`, `featureType`, `sortBy` (relevance, name, featureType, decisionDate), `startIndex`.
- **Answer.** GeoJSON. Per name: `name`, `status` (adopted, recorded, rescinded), `isOfficial`, `featureType` ("Mount", "Creek (1)"), `featureCategory` (15 Elevated, 19 Depressed, 21 glaciers and névés, 10 lakes, 2 rural communities, 4 parks…), `feature.id`; with `outputStyle=detail` also `feature.relativeLocation` ("Between Seymour River and Indian Arm, S of Mount Elsay, NE corner of North Vancouver") and `feature.landDistrict`. `geometry.coordinates` is `[lon, lat]`. **No elevation.** Rescinded (former) names come back too; the app leaves them out.
- **Browsers.** `Access-Control-Allow-Origin: *` on GET and OPTIONS, so the app calls it directly. 40 detailed names are about 80 kB in about 0.6 s.
- **Licence.** The OpenAPI spec states "Crown Copyright" and links the B.C. copyright page. BC's data catalogue lists the service under the Open Government Licence – British Columbia, but the catalogue (catalogue.data.gov.bc.ca) and gov.bc.ca pages could not be opened from this session: confirm before publishing. No published rate limit; the app asks only while someone types (300 ms pause, one request at a time, answers kept for the session).
- **Worldwide second source (Dec 4, globe task 9).** Open-Meteo's geocoding API is now asked beside BC's names, for places outside BC (adapter `adapters/openmeteo-geocoding`). It answers `count` up to 100 (the app asks 20), `language=en`, matches the start of names from 3 letters, and has no "results" key when nothing matches. Place data is GeoNames (CC BY 4.0). Free for non-commercial use under the shared Open-Meteo limits (10,000 calls a day); the app asks once per search, 300 ms after typing stops, and keeps answers for the session. **Unconfirmed:** open-meteo.com could not be opened from the build machine on Dec 4, so the exact terms and attribution wording on its pages are not checked; the line above is from the pricing notes in this file. Check them before a public release. Earlier note: Open-Meteo's geocoding API (`geocoding-api.open-meteo.com/v1/search`) also answers browsers (`Access-Control-Allow-Origin: *`) and gives elevation (Mount Seymour, 1,449 m), but it is GeoNames-based and knows fewer BC peaks by official name.
- Test answers saved in `adapters/bc-geonames/fixtures/` (Seymour*, Garibaldi*).

### Radar (GeoMet WMS)

Checked Nov 17, 2026 (used by `adapters/eccc-radar/`, the Radar layer). Base address `https://geo.weather.gc.ca/geomet` (GeoMet-Weather 2.40.4), WMS 1.3.0.

- **Layers used.** `RADAR_1KM_RRAI` (rain rate, mm/h; style `Radar-Rain_14colors`), `RADAR_1KM_RSNO` (snow rate, cm/h; style `Radar-Snow_14colors`), `Radar_1km_SfcPrecipType` (surface precipitation type: light, moderate, heavy snow, mixed and rain, light and moderate-to-heavy freezing rain, hail; style `SfcPrecipType_Dis`), and `RADAR_COVERAGE_RRAI.INV` (everything outside radar range; style `Radar-Coverage_Inv-DarkGray`, a half-transparent grey). All are the 1 km North American composite (Canadian and US radars, up to 180). `RADAR_COVERAGE_RRAI` (inside range) also exists. Not found under the names tried: `RADAR_1KM_RDBR`, `RADAR_1KM_RDPR`, extrapolation layers (`RADAR-EXTRAPOLATION_1KM_RRAI`, `RADAR_EXTRAPOLATION_1KM_RRAI`); the extrapolation product was not located and is not used.
- **Time.** Each layer's `GetCapabilities&layer=NAME` (about 20 kB) gives `<Dimension name="time" … nearestValue="0">2026-11-17T10:54:00Z/2026-11-17T13:54:00Z/PT6M</Dimension>`: the last 3 hours every 6 minutes, 31 frames, newest a few minutes behind real time. The type product runs one frame (6 min) behind the rates. `nearestValue="0"`: a TIME must be one of the listed frames.
- **Pictures.** `GetMap` with `crs=EPSG:3857`, `bbox` per tile, `format=image/png&transparent=true&time=…`. A 256 px tile took 0.2 to 1.3 s. ECCC's picture, redrawn on the phone in the app's rain, mixed and snow colours (Kaden, Dec 15 2026; each ECCC colour stands for a type and rate, `colourMeanings` in the adapter), shown at 85% opacity over the map.
- **Value at a point.** `GetFeatureInfo&info_format=application/json`. The rates answer for the exact 1 km pixel: `value` (mm/h or cm/h) and `class` ("0.1 - 1.0 (mm/h)"), or `value 0`, `class "Undetected"`; outside radar range the answer is `{}`. **The type product answers with the nearest precipitating pixel, which can be 20 km away** (asked at 49.38, −123.02, it answered for −123.28), and `{}` when none is near: the app uses its class only when its point is within 1.5 km of the pin, and uses the rain-rate pixel to tell "nothing seen" from "outside range".
- **Legends.** `GetLegendGraphic` gives tall PNGs (124 × 413 for rates, 299 × 482 for type) with black text on white, which do not fit the 24 px legend row or the dark theme. The app copies their colours (15 key colours of the rate bar, 12 type classes) into the adapter; a unit test reads the saved legend images and checks every colour. `GetStyles` returns an empty SLD.
- **Coverage.** The coverage layer shows radar range only (circles around each radar), not beams blocked by mountains, so valleys in a radar's shadow are inside the "covered" area. The app says so in the details.
- **Browsers.** `Access-Control-Allow-Origin: *` on all four requests. `Cache-Control: max-age=360` (one frame).
- **Terms.** Open Government Licence – Canada, attribution required; the usage policy prohibits bulk downloading of WMS tiles, so radar is online only and the save panel shows it greyed out. The app asks for one picture a frame for the screen and a margin round it, at most 1024 pixels a side and no finer than 250 m a pixel (1 km data), four at a time: the frame shown and the next two, then, once the map is still, the hour Play loops through (11 frames). It keeps about 14, on the screen's graphics chip only. An answer takes about a second whatever its size (measured Dec 24, 2026), so one picture comes far sooner than the same view in tiles.
- **From this session.** GeoMet was reachable, but some requests were cut after 10 s by this session's network tunnel ("connection reset"); a retry worked. This is the session's network, not GeoMet.
- Test answers saved in `adapters/eccc-radar/fixtures/` (capabilities, point answers, legends, two tiles).

## Observations and Canadian models

Stations give the ground truth models miss: ridge wind, valley cold pools, new snow. The ECCC partner feed is the single most useful find, because one adapter reaches most mountain stations in BC.

### Past weather

| Source | What it gives | Access |
| --- | --- | --- |
| [HRDPA (CaPA)](https://eccc-msc.github.io/open-data/msc-data/nwp_hrdpa/readme_hrdpa_en) | Best-estimate 6 h and 24 h precipitation at 2.5 km, blending gauges, radar and HRDPS | GeoMet layers; GRIB2 on Datamart |
| [US river forecast centers' estimates](https://mapservices.weather.noaa.gov/raster/rest/services/obs/rfc_qpe/MapServer) | What fell in 24 h (to 12 UTC) at about 4 km, from gauges, radar and satellites, checked by a forecaster; hour by hour only in the East and the Plains; none in Hawaii | NOAA's map service (`obs/rfc_qpe`), one question per point, public domain. Used as `adapters/nws-rfc-precip/`. The radar-only totals beside it (`obs/mrms_qpe`) are not: a radar misses what falls behind a mountain |
| [BC Automated Snow Weather Stations](https://catalogue.data.gov.bc.ca/dataset/current-season-automated-snow-weather-station-data) | Hourly snow depth, snow water equivalent, temperature and precipitation at high remote sites | CSV, near real time |
| [Avalanche Canada weather stations](https://avalanche.ca/api-docs) | Station list and measurements, last week by default | JSON API |
| ECCC observations | Real-time surface observations and hourly climate records | [OGC API collections](https://api.weather.gc.ca/collections) |
| Open-Meteo Historical and Previous Runs APIs | What each model said, and reanalysis back decades | Free tier |

Checked Nov 17, 2026 (after M7), for real measurements of the past at the pin:

- **ECCC's own stations** (`swob-realtime` on the OGC API) answer from a browser (CORS open), every minute, with temperature, wind, gusts and precipitation. Near the North Shore and Sea to Sky they are low: Callaghan Valley 887 m, Whistler Nesters 662 m, Squamish, Pemberton, Point Atkinson.
- **Partner stations** (BC highways' avalanche stations such as Blowdown Peak 2,320 m, BC snow pillows, BC Hydro, BC Wildfire) are listed with locations in `swob-partner-stations` (CORS open), but their readings are only on the Datamart (`dd.weather.gc.ca/…/swob-ml/partners/bc-tran/…`), which sends no CORS header: a web app cannot read them without a server of its own. Their notices say "All rights reserved" (BC government), so the terms need checking before any use.
- Gridded analyses of temperature and wind (as HRDPA is for precipitation) were not found as open files.

Checked Nov 17, 2026 (weather stations overlay; adapters `eccc-swob` and `avcan-weather`):

- **ECCC `swob-realtime`** (`https://api.weather.gc.ca/collections/swob-realtime/items`, pygeoapi 0.20.0): `Access-Control-Allow-Origin: *`, gzip. Works: `bbox`, `datetime=<start>/..`, `msc_id-value=<id>`, `_is-minutely_obs-value=false` (hourly reports only), `sortby=(-)date_tm-value`, `properties=<list>`. A name missing from `/queryables` fails the whole request with HTTP 400 (`max_wnd_spd_pst1hr` did), so the adapter retries without the list. A 1° cell over 24 h of hourly reports with the fields used: about 96 kB, 6 kB compressed. 48 h of one station: about 25 kB. Retention about a month.
  - Fields used: `air_temp` (else `avg_air_temp_pst1hr`), `avg_wnd_spd_10m_pst10mts` / `avg_wnd_dir_10m_pst10mts` (else `avg_wnd_spd_pst10mts` / `avg_wnd_dir_pst10mts`, Parks Canada), `max_wnd_spd_10m_pst1hr` (else NAV CANADA's `max_wnd_gst_spd_10m_pst10mts`), `pcpn_amt_pst1hr` (else `rnfl_amt_pst1hr`, BC Wildfire), `snw_dpth` (else `avg_snw_dpth_pst5mts`), station `msc_id-value`, `stn_nam-value`, `data_pvdr-value`, `data_attrib_not-value`, elevation from the point's third coordinate. Units °C, km/h, mm, cm.
  - **Not only ECCC's own stations.** The collection also carries NAV CANADA, BC Wildfire (`BC-FOR`, e.g. Mount Cayley 1,592 m, which reports only now and then), Parks Canada (`PC-NRMB`) and Metro Vancouver (`BC-MVRD`). Each partner report carries its notice, e.g. "Observational data provided by the Government of British Columbia: Ministry of Forests (BC-FOR). All rights reserved." BC highways (`BC-TRAN`) and BC snow pillows (`BC-ENV-ASW`) return zero reports here.
  - The Datamart still sends no CORS header (checked again).
- **Avalanche Canada forecasts, checked Dec 18, 2026.** `GET api.avalanche.ca/forecasts/en/products?date=<ISO time>` and `/forecasts/en/areas?date=<ISO time>` answer with the products and the forecast areas as they were at that time; the archived area ids match that day's products. Avalanche Canada regroups its small regions into forecast areas day by day (23 to 25 areas that week), so a past day keeps its own outlines. In each problem, `aspects[].display` is a full word except South (`"s"`), so the app reads `aspects[].value`; `aspectElevations` (`"n_alp"`) lists exactly where it applies and wins over aspects times elevations, as on Avalanche Canada's pages; `likelihood.value` can be a range (`"likely_possible"`, `"veryLikely_likely"`). The website's size words are Small (1), Large (2 to 3) and Very Large (3.5 to 5). Its map also has layers the app lacks: Mountain Conditions Reports, fatal incidents, Special Public Avalanche Warnings drawn as areas, the Ice Climbing Atlas, and closure zones (a Mapbox tileset under Avalanche Canada's own key, "prohibited" and "restricted"; no public source found).
- **Avalanche Canada's other map layers, checked Dec 18, 2026.** Mountain Conditions Reports: `GET api.avalanche.ca/mcr` lists the recent reports (id, location [lon, lat], title, body HTML, permalink, dates, images on mountainconditions.ca, author and certifications); the app filters by the reports' age setting. Special Public Avalanche Warnings: `GET api.avalanche.ca/spaw/en/areas` (GeoJSON of the warned areas, empty when none) and `/spaw/en/products` (the warning, with `issueDateTime`, `expiryDateTime` and its message; null when none; read with a warning on, Jan 2, 2027). The app outlines it with a dark dashed line named "Special avalanche warning", only between those times: Avalanche Canada's red looked like a High rating on the regions' outlines; the warning's words are on avalanche.ca/spaw. Fatal incidents: `GET incidents-api.avalanche.ca/v1/public/en/incidents/current-season` (no key; text fields per language, codes with underscores, photos on res.cloudinary.com), full report at `incidents.avalanche.ca/incident/<id>`. The Ice Climbing Atlas has no API: its climbs are bundled inside avalanche.ca's own scripts, so the app does not show it. None of these four is documented on Avalanche Canada's API page; each may change without notice.
- **Avalanche Canada weather stations.** The API docs (https://avalanche.ca/api-docs) give base `https://weather.prod.avalanche.ca`: `GET /stations` (stationId, name, latitude, longitude, elevation, timezone, externalId, source) and `GET /stations/{id}/measurements?fromDate=&toDate=` (the past week by default; measurementDateTime, airTempAvg/Max/Min, windSpeedAvg, windDirAvg, windSpeedGust, relativeHumidity, snowHeight, and when measured hourlyPrecip, hourlySnow, newSnow, snowWaterEquivalent, stationPressure, snowTemp). The old `api.avalanche.ca/weather/stations` paths answer 404.
  - The public page https://avalanche.ca/weather/stations carries the same station list: 154 stations (107 BC highways, 28 Parks Canada, 8 Avalanche Canada, 5 Kananaskis, 5 Avalanche Québec, 1 Yukon). Near the North Shore and Sea to Sky: Mt. Strachan 1,420 m and Mt. Strachan Precip 1,220 m (Cypress), Eagle Ridge 140 m, Tantalus 320 m, Brandywine 496 m, Cayoosh Summit 1,250 m, Blowdown Mid 1,890 m, Blowdown Peak 2,320 m, Highline 742 m. These are the BC highways stations ECCC does not serve to a browser.
  - **Checked live Dec 21, 2026:** CORS `*`; 159 stations, 150 with readings in the past day. No API terms or published rate limit; the website Terms of Use and Data Sharing Policy apply. The station pages say "Avalanche Canada makes no guarantee regarding the completeness or accuracy of this data."

Checked Dec 21, 2026 (more networks, Kaden: "make the weather station data source bigger", "implement them all"; `app/stations/networks.ts`):

| Network | How it is read | Stations | Licence |
| --- | --- | --- | --- |
| US National Weather Service (`nws-stations`) | By the app, `api.weather.gov`, CORS `*`, no key, one request per station: at most 20 a view, kept 10 min | About 20,300 listed. Left out: river and tide gauges, entries without a network; home stations come through MADIS (below). Silent for a day: not shown | Public domain |
| SNOTEL, US mountain snow (`usda-snotel`) | By the app, `wcc.sc.egov.usda.gov/awdbRestApi`, CORS `*`, no key, many stations per request | 919 | Public domain |
| Austria (`geosphere-tawes`) | By the app, `dataset.api.hub.geosphere.at`, CORS `*`, no key, 240 requests an hour | 288, 27 above 1,500 m | CC BY 4.0 |
| BC snow stations (`bc-snow`) | Station helper, ECCC Datamart `partners/bc-env-snow` | 111 folders | Open Government Licence – BC |
| BC Hydro, BC highways, Rio Tinto, Capital Regional District, Alberta wildfire and agriculture | Station helper, ECCC Datamart partner folders | 96, 176, 5, 8, 134 and 165 folders | Each provider's notice ("All rights reserved"), shown word for word |
| SLF avalanche stations, Switzerland (`slf`) | Station helper, `measurement-api.slf.ch` | 207 | CC BY 4.0, with a link to slf.ch |
| Airports outside Canada and the US (`airports`) | Station helper, `aviationweather.gov` cache file | About 2,000 | Public domain |

- **The station helper** (`tools/stations/relay.mjs`, `.github/workflows/stations.yml`): these servers send no CORS header, so a web page may not read them. A GitHub job reads them about every half hour and replaces the one commit on the branch `station-data`; the app reads its files from `raw.githubusercontent.com` (CORS `*`). It asks the Datamart once an hour, for each station's folder listing (about 1,600) and only new hourly reports. When a machine cannot reach every server (some of GitHub's regions could not, Dec 22), what was read is published and a second job tries on another machine. Once a week it also files the US station lists by place, since the US servers have no box filter. GitHub's own schedule started it once in the first 12 hours (Dec 22), so each run also starts the next, after the 30-minute "Wait timer" of the environment `stations-wait` (repository settings, Environments); without that timer only the schedule is left, and GitHub stops schedules after 60 days without activity in the repository.
- **More Canadian networks, checked Dec 22, 2026** (Kaden, in Ontario: "there are many I am still missing"). `swob-realtime` carries only some of the Datamart's partners, and some only in part: in three hours, 41 of Ontario's 191 highway stations and 91 of BC's 227 wildfire stations. The helper now also reads `on-mto`, `on-trca`, `on_water` (rain only), `mb_agriculture`, `mb-firewx`, `nb-rwin`, `ns-rwin`, `pe-rwin`, `nb-firewx`, `nl-water`, `bc-mvrd`, `bc-env-aq` and `bc-forestry`: about 1,000 more stations. Road stations report every 5 to 20 minutes, Ontario's never on the hour, so the report nearest each hour is kept; most send only two-minute mean winds, which are used when there is no ten-minute one. Left out because `swob-realtime` has them: the wildfire stations of Ontario, Saskatchewan, Yukon, the Northwest Territories, Nova Scotia and Newfoundland, Parks Canada, Grand River, BC agriculture and Quebec's port stations.
- **All of North America, and home stations, checked Dec 22, 2026** (Kaden: "add home stations but make their icon unique so I know it's less reliable", "find stations for all of North America"; `adapters/noaa-madis/madis.ts`, `tools/stations/netcdf.mjs`). NOAA's MADIS puts out one public file an hour with every network it may pass on (33 MB, no account, no CORS header). The helper keeps each North American station's newest reading in `latest/<cell>.json`: about 29,000 in all, 10,300 of them home stations (`APRSWXNET`, the Citizen Weather Observer Program; about 300 in Canada, 60 in Ontario), and 2,250 US airports from the airports' file. A station's past two days come from `api.weather.gov` when it is opened; it carries the same ids, Canada's home stations too.
  - *Checks:* MADIS marks each value. Those that failed (X, B) are left out; for home stations those it questioned (Q) too. Some home stations give a wrong height.
  - *Precipitation* only from home stations: their column is the past hour's amount (checked against raw reports). Other networks put running totals in it.
  - *Terms* (madis.ncep.noaa.gov/madis_restrictions.shtml): only "Public - Full distribution" providers may be passed on. The public file still held Colorado's avalanche centre (NOAA only), so the helper names the closed ones and leaves them out. NOAA asks to be told before the data is shown (MADIS team), to have the source named, and its disclaimer shown.
  - *Effect on asking:* the National Weather Service is now asked one station at a time only for what the helper has no reading of from the past two hours.
- **Quebec's climate network** (`quebec`, RSCQ), checked Dec 22, 2026: one CSV of every station's past 24 hours, renewed at 20 past each hour, no CORS header, so the helper reads it. 257 stations: 179 with temperature, 146 precipitation, 150 snow depth, 31 wind; highest 1,145 m (Gaspésie). CC BY 4.0. Its times are Eastern without saying so.
- **Buoys and stations in the water, checked Dec 26, 2026** (Kaden: "Bouyus and weather stations in the water should be added like weather stations"; `tools/stations/sea.mjs`, `buoys` and `coast`). NOAA's National Data Buoy Center passes on its own buoys, Environment Canada's and other countries', and lighthouses, piers and harbours: every station's newest reading in one 96 kB file, no key, no CORS header, so the station helper reads it on every run. 795 stations with a reading that day: 250 buoys and platforms, 545 on the shore. All 24 Canadian buoys that Environment Canada's own files held were in it. A station new to the helper has its past days asked for once, at most 250 a run, Canada's side of the world first.
  - *What is measured:* wind, gusts, air, wave height (average of the highest third), time between the strongest waves, water temperature, sometimes humidity and visibility. No precipitation. A buoy's wind is measured 3 to 5 m above the water, so it reads lower than a land station's 10 m.
  - *Not in it:* tide gauges' water levels (only 35, all in Florida): those come from the two services below.
- **Measured tide gauges, checked Dec 26, 2026** (Kaden: "Same for tides"). Both answer any page, so the app asks them itself; no key.
  - *Canada* (`adapters/chs-gauges`): the Canadian Hydrographic Service's `api-iwls.dfo-mpo.gc.ca`. One answer holds the past 20 minutes of every working gauge: 114, of which 75 stand in tidal water, 39 of the 114 west of 122° W. Metres above the chart's zero, as the layer counts. Its firewall turns away automated browsers (an error 500), so browser tests and screenshots use saved answers. Licence: free, not for sale or profit, not for navigation, with a set notice; accepted by Kaden, Dec 26.
  - *US* (`adapters/noaa-gauges`): NOAA CO-OPS, 239 tidal gauges, one request each, at most 20 a view. Metres above MLLW, the US chart's zero. Public domain.
  - *One look:* at 2 PM Pacific on Dec 26 the Vancouver gauge measured 4.08 m; the app's own tide with the weather's part said 3.9 m for English Bay, 10 km away.
- **The rest of Canada, Japan, the whole Alps, and the world's reporting stations, checked Dec 22, 2026** (Kaden: "I want all of Canada's cameras and weather stations. Also ideally I get Kyrgyzstan, Japan, and alps stations"; `tools/stations/world.mjs`). All read by the station helper:

  | Network | How it is read | Stations | Licence |
  | --- | --- | --- | --- |
  | 13 more Datamart partners: Ontario, Saskatchewan, Yukon, NWT, Parks Canada, Nova Scotia and Newfoundland wildfire; BC farms; Grand River; NWT rivers; Yukon avalanche; BC lighthouses; Port of Montréal | `partners/<folder>`, as the others | 465 | Each provider's notice, word for word (Grand River sends none) |
  | Hydro-Québec (`hydro-quebec`) | One JSON file (15 MB), once an hour; readings are 2 to 4 hours old. It publishes each hour's lowest and highest temperature only: the app keeps the middle of the two and says so | 156, two thirds of them north of 50° N; 3 stand where Quebec's network has one | CC BY-NC 4.0: this app is free and earns nothing |
  | Japan, AMeDAS (`japan`) | `jma.go.jp/bosai/amedas`, one file of all stations per hour. No gusts | 1,286; 915 with temperature, the rest rain | Public Data License 1.0: name the source, say it was edited |
  | MeteoSwiss (`meteoswiss`) | One small file a station, once an hour (hourly means) | 155 | CC BY 4.0, "Source: MeteoSwiss" |
  | Tyrol (`tyrol`) | avalanche.report's GeoJSON, stations of the Land Tirol only: the file also passes on companies' and universities' | 221 | CC BY 4.0 (named for the avalanche service's station data; the file itself carries no licence) |
  | Italy (`italy`, `italy-home`) | MeteoHub, the national agency's open API: the regions' stations, South Tyrol, Trentino, Piedmont and Veneto included, and MeteoNetwork's home stations. A station's height takes a request each: 150 a run until all are known | About 3,200, and 960 home stations | CC BY 4.0 |
  | Germany (`dwd`) | `opendata.dwd.de` hourly reports as GeoJSON | 1,016; 486 with temperature, the rest rain | CC BY 4.0 |
  | Slovenia (`arso`) | One XML file, every 10 minutes | 97 | Free reuse, "Source: ARSO" |
  | World reports, SYNOP (`synop`) | The National Weather Service's gateway (`tgftp.nws.noaa.gov`, new files every 5 minutes), places from NCEI's station history. Countries read at their source are left out | About 4,100; 13 in Kyrgyzstan, up to Tien-Shan at 3,639 m | US government distribution |

  - *Checked against airports* within 4 km at the same hour: SYNOP's temperature is the same in the middle, within 0.8 °C nine times in ten (869 pairs); MeteoSwiss 0.2 °C and 1.3 °C (96 pairs).
  - *Left out as broken:* reports without a temperature (garbled ones gave 349 km/h), an Italian mean wind of 184 km/h, Hydro-Québec's 0 % humidity, and precipitation from the Yukon avalanche stations (a gauge shaking in the wind).
  - *Kyrgyzstan:* about 10 more stations report under numbers no public list places, so they cannot be put on the map.
  - *Not available:* France's mountain stations (Météo-France's live readings need a personal key; its open files are a day old, and France sends no SYNOP text), so France shows airports. Aosta Valley is not in MeteoHub. Alberta's road stations need a personal 511 Alberta key.
- **Looked at Dec 22, 2026, not used:** Quebec's road stations (published only as daily frost depth), Mexico's weather service (its web service holds forecasts, not readings; Mexican stations come through MADIS and airports), openSenseMap (5 outdoor boxes in North America).
- **Zoomed out** (zoom 5 to 7): ECCC is asked by 5° boxes for the past three hours, about 15 kB compressed each.
- **Humidity and visibility** (Kaden, Dec 21; checked live Dec 22): humidity as measured, or worked out from the dew point where a report carries only that (airports). Visibility comes from airports mostly (ECCC, NWS, aviationweather.gov), which stop counting at 10 to 24 km. BC's snow stations and BC Hydro send neither.
- **Values out of an instrument's range are left out** (an Alberta station reported −137.5 °C, a BC highway one −0.1 mm). SNOTEL's precipitation is a jittery season total, so none is shown.
- **Not used:** Synoptic (free only for US universities), WeatherFlow Tempest (own stations only), Netatmo (needs a login).
- ECCC `climate-hourly` (delayed, quality-controlled) was not needed for this.

### Stations and observation networks

| Rank | Network | What it gives | Access |
| --- | --- | --- | --- |
| 1 | [ECCC partner station feed](https://eccc-msc.github.io/open-data/msc-data/obs_station/readme_obs_insitu_en) (SWOB) | One format across BC snow stations, BC Wildfire, BC highways, BC air quality, Parks Canada and Avalanche Canada | [Datamart partner folders](https://dd.weather.gc.ca/observations/swob-ml/partners/); also a real-time OGC API collection |
| 2 | [BC Wildfire weather stations](https://www2.gov.bc.ca/gov/content/safety/wildfire-status/prepare/weather-fire-danger/fire-weather) | About 260 stations reporting hourly | Partner feed, or a DataBC layer |
| 3 | BC snow and Avalanche Canada stations | Snow depth and water equivalent at elevation | CSV; JSON API |
| 4 | [PCIC BC Station Data](https://www.uvic.ca/pcic/data-analysis-tools/data-portal/station-data/index.php) | History from more than 6,000 stations | Download portal; for normals and later calibration |
| 5 | [Lightning density](https://eccc-msc.github.io/open-data/msc-data/lightning/readme_lightning_en) | Canadian Lightning Detection Network strikes at 2.5 km every 10 minutes | GeoMet layer, plus [GeoTIFF with 24 h history](https://eccc-msc.github.io/open-data/msc-data/lightning/readme_lightning-datamart_en) |
| 6 | [Radar](https://eccc-msc.github.io/open-data/msc-data/obs_radar/readme_radar_geomet_en) | 1 km North American composite, precipitation type, short-range extrapolation, coverage masks; last 3 hours kept | GeoMet |

### Canadian models beyond the main stack

| Product | Maker | What it gives | Access | Fit |
| --- | --- | --- | --- | --- |
| [RDWPS](https://eccc-msc.github.io/open-data/msc-data/nwp_rdwps/readme_rdwps_en) waves | ECCC | Wave height and period from HRDPS winds, North-East Pacific domain; national version at 2.5 km | Datamart and GeoMet | First choice for coastal paddling |
| [GDWPS](https://eccc-msc.github.io/open-data/msc-data/nwp_gdwps/readme_gdwps_en) waves | ECCC | Global waves and swell, 25 km, 10 days | Datamart and GeoMet | Open-coast swell outlook |
| [CIOPS-West](https://donnees.iriu.ca/dataset/4296c034-8271-4e79-9be3-21c1c4cb73c3) | ECCC | 48 h ocean forecast, four runs a day, 1/36 degree, West and Salish Sea domains | Listed as open; access route not checked | Currents outside the Salish Sea |
| [SalishSeaCast](https://salishsea.eos.ubc.ca/erddap) | UBC | Hourly currents across the Strait of Georgia, Juan de Fuca and Puget Sound; water levels every 10 minutes at named sites; waves | Public ERDDAP | Best local current data; UBC copyright; curved grid needs regridding |
| [BlueSky Canada](https://firesmoke.ca/contact) smoke | UBC | Ground-level smoke PM2.5, four runs a day; fire-weather forecasts since 2020 | [NetCDF and KMZ](https://bluesky4.eos.ubc.ca/data) | Second opinion beside RAQDPS; [attribution required, no embedding](https://firesmoke.ca/faq/); experimental |
| [CWFIS](https://cwfis.cfs.nrcan.gc.ca/datamart) fire weather | NRCan | Daily Fire Weather Index, fire danger, hotspots, active fires for Canada | [WMS, WFS, WCS](https://scifv.scf.rncan.gc.ca/downloads/CWFIS_DataServices_HowtoAccessDailyMaps&DataLayers.pdf) | National fire picture; [rebuilt April 2026](https://cwfis.cfs.nrcan.gc.ca/downloads/docs/en/release-notes/whats-new-in-cwfif-and-cwfis.pdf), so addresses may move |
| [CaLDAS](https://nhs-dev.github.io/NHS-Practitioners-Guide/products/CALDAS-SAT/CALDAS-SAT-2.1.3) snow analysis | ECCC | Snow depth and near-surface temperature on the HRDPS grid every 3 hours | Public access not confirmed | A snow-on-ground map if reachable |
| [PCIC PRISM normals](https://pacificclimate.org/data) | PCIC | 30-year temperature and precipitation normals for BC at about 800 m | Data portal | Precipitation downscaling; research-grade, later |
| Port Ocean Prediction Systems | DFO | Fine current and water-level models for six ports, [per a January 2026 review](https://waves-vagues.dfo-mpo.gc.ca/library-bibliotheque/41315911.pdf) | Not confirmed | Watch |

No BC-only weather model beats HRDPS for general forecasting; the BC-made models are specialised (smoke, fire weather, the Salish Sea).

## Safety and hazard data

Every source here is official and free. The app shows each one unaltered with its issue time and a link, and never computes a danger rating of its own.

### Avalanche

| Rank | Source | What it gives | Catches |
| --- | --- | --- | --- |
| 1 | [Avalanche Canada API](https://avalanche.ca/api-docs) | Forecast-area outlines as GeoJSON, area metadata, every forecast product, and a lookup by latitude and longitude. Each product has daily ratings for alpine, treeline and below treeline, problems, issue and expiry times, summaries and travel advice | Links a Terms of Use and a Data Sharing Policy, states no rate limits. Read both and email info@avalanche.ca first |
| 2 | [ATES-rated areas](https://avalanche.ca/news/maps-of-ates-rated-regions-available-for-download) | Simple, challenging and complex terrain zones with access trails, avalanche paths and decision points, including the [Spearhead Traverse](https://avalanche.ca/news/ates-ratings-for-the-spearhead-traverse-in-whistler) | One KMZ per area from Avalanche Canada's services API (175 areas, Nov 17); no list of ids, so an index is built by hand. In use (below) |
| 3 | [AutoATES v2.0](https://nhess.copernicus.org/articles/24/1779/2024/) | Open-source model generating ATES-style maps from terrain and forest density | Tuning per region is the hard part; a model output, never an official rating. Phase 3 at the earliest |
| 4 | Mountain Information Network reports | Field observations from other users | Undocumented endpoint, needs a key, capped at 31 days a request. Ask first |

Layer design: colour each forecast region by today's highest rating; tapping shows the three bands, problems, expiry and a link. The bands are not fixed elevations, so matching a route to treeline needs a per-region height, labelled approximate.

Checked Nov 17, 2026 (used by `adapters/avalanche-canada/`):

- **Terms.** The [Terms of Use](https://avalanche.ca/terms-of-use) cover the website: "The material on this site may not be reproduced or copied without prior written consent from Avalanche Canada"; trademarks and logos need written permission. The [Data Sharing Policy](https://avalanche.ca/data-sharing-policy) (updated 2026-02-12) is about bulk requests from researchers and professionals (research@avalanche.ca) and points public users to "our public APIs". The [API page](https://avalanche.ca/api-docs) documents the forecast endpoints for building "a complete forecast interface" but states no licence, attribution wording, rate limit or offline rule. Nothing found allows or forbids keeping bulletins offline. Unclear for a personal app; the layer is built for Kaden's testing, online only, marked "pending Avalanche Canada's confirmation".
- **Host.** The docs give `https://avcan-services-api.prod.avalanche.ca`; that host is blocked from the cloud session. `https://api.avalanche.ca` answers the same paths and shapes, with `Access-Control-Allow-Origin: *` and no key. The app reads `api.avalanche.ca`.
- **Areas.** `GET /forecasts/en/areas`: GeoJSON, 8 MultiPolygon areas, 140 kB. In early season one Avalanche Canada area covers every BC region (its title is the 94 region names joined by hyphens).
- **Products.** `GET /forecasts/en/products` (33 kB): per product `report.dateIssued`, `validUntil`, `timezone`, `highlights` (HTML), `confidence`, `summaries[]` (HTML), `problems[]` (type, elevations, aspects, likelihood, expected size, comment HTML), `terrainAndTravelAdvice[]`, and `dangerRatings[]`: three days, each `{date.value, date.display}` with `alp`, `tln`, `btl` ratings `{value, display}`. Also `GET /forecasts/en/metadata` (`highestDanger` per area, used by Avalanche Canada's map) and `/products/point?lat=&long=`; not used.
- **Rating values.** `low`, `moderate`, `considerable`, `high`, `extreme`, `norating`, `earlyseason`, `spring`, `offseason`, `noforecast` (from the site's code). On Nov 17 every product is early season; Avalanche Canada's BC bulletin says daily forecasts begin November 25 at 4 PM.
- **Colours.** From the colour table in avalanche.ca's own map code: Low `#50B848`, Moderate `#FFF200`, Considerable `#F7941E`, High `#ED1C24`, Extreme `#231F20`, No rating and Off season `#FFFFFF`, Early season and Spring `#0072C6`. The metadata's `highestDanger.colour` agrees (`#0072C6` for early season, `white` for no forecast). Its rating icons (`assets.avalanche.ca`) are blocked from the session.
- **Which band colours the map.** Avalanche Canada's map colours each area by `highestDanger`, the highest of the three bands. Tempest does the same by default; a setting picks one band instead. Avalanche Canada publishes no per-region band heights; since Dec 21, 2026 the app works them out from where the trees stop (below), labelled approximate.
- **Mountain Information Network.** `GET https://api.avalanche.ca/min/submissions?fromdate=&todate=` answers every report in the window, no key, CORS open, `Cache-Control: public, max-age=60`; windows over 31 days are refused. `GET /min/submissions/{id}` answers the same object. The API page lists it under its own host with an `x-api-key` header and calls it "not documented and subject to change without notice". Photos are Cloudinary URLs (`res.cloudinary.com/avcan-min`, 2000 px originals); that host is blocked from the session, so photos and Cloudinary's resize-on-request form were not checked, nor whether its answers carry the CORS header the app's cross-origin isolation needs. Each report's page: `https://avalanche.ca/mountain-information-network/submissions/{id}`.
- **Terrain complexity (ATES).** Checked Nov 17, 2026 (used by `adapters/avalanche-canada/ates.ts`, built on Kaden's decision that no permission email is needed for a personal hobby app, as long as requests are polite, attributed and shown as published).
  - **Where the Trip Planner gets it.** The [Trip Planner](https://avalanche.ca/planning/trip-planner) draws zones from a private Mapbox style (`mapbox://styles/avalanchecanada/cle4srunl000201qoj7e7054b`) with Avalanche Canada's own token: not usable. Its code (Next.js chunk read Nov 17) uses three map layers, `zones`, `areas` and `decision-points`, rates zones 1 Simple, 2 Challenging, 3 Complex only, and asks `GET /ates/{lang}/decision-points/{id}.json` for a popup (`{warnings: [{type, warning}]}`), with ids taken from the Mapbox features. Ids 1, 100 and 1000 answer 404; the ids are not in the KMZ files, so that endpoint is not used.
  - **The files.** `GET https://avcan-services-api.prod.avalanche.ca/ates/{en|fr}/areas/{id}.kmz`: `application/vnd.google-earth.kmz`, `Access-Control-Allow-Origin: *`, served through CloudFront (`x-cache: Hit from cloudfront`), no key, no stated rate limit, `content-disposition` names the area. Unknown ids answer 404. This host answered from the session on Nov 17 (it was blocked before).
  - **Which ids.** No list is published. `tools/ates-index.mjs` walked ids 300 to 575 at one request a second: **175 areas, ids 349 to 535** (with gaps), 22.1 MB of KMZ in all (38 kB to 2.2 MB each; most under 150 kB; Tetrahedron, 2.2 MB, and Brandywine, 245 kB, are the largest near the Sea to Sky). They include Quebec areas (Mont Lyall, Km 49 et 52), not only BC. Sea to Sky and North Shore: Brandywine 356, Mt. Seymour 446, Grouse-Lynn 445, Cypress Mountain 456, Brohm Ridge 478, Sea To Sky Gondola 488, Spearhead Traverse 492, Garibaldi Lake 514, Elfin Lake 516, Tetrahedron 532, Joffre Cerrise 531. BC's DataBC layer (`WHSE_HUMAN_CULTURAL_ECONOMIC.RST_ATES_RECREATION_BNDRY_SP`, 116 areas) sends no CORS header, so a browser cannot read it; not used.
  - **Inside a KMZ.** A zip of `doc.kml` plus `icons/` (`parking.png`, `shelter.png`, `destination.png` (a snowflake), `decision-point-icon.png` (an orange warning triangle), `dot.png`; 250 × 250 PNG; the first three are black glyphs on transparent). `doc.kml` has one Document with Styles, then a Folder named after the area holding the outline Placemark (`#area_styles`, a MultiGeometry of Polygons, white edge `ffffffff`) and the folders "Points of Interest", "Decision Points", "Access Routes", "Avalanche Paths" and "Zones" (subfolders "Class 1 – Simple", "Class 2 – Challenging", "Class 3 – Complex"). Styles used across all 175 files: `zone_green_style` 1,026, `zone_blue_style` 2,564, `zone_black_style` 2,477, `ates_line_green_style` 2 (rated lines; only Longworth and one other), `access_road_styles` 906 (yellow `ff00ffff`, 3 px), `avalanche_path_styles` 1,499 (red `ff0000ff`), `decision_point_styles` 188, `point_of_interest_{parking,cabin,destination,other}_styles` 158, 146, 558, 18. No Non-avalanche (class 0) or Extreme (class 4) zones and no first-aid style; "First Aid" and "Rescue Cache" points use the `other` style (a small dot). No ExtendedData; many zones have holes (inner rings), which the reader keeps.
  - **Colours.** Zone PolyStyles in KML `aabbggrr`: green `8800ff55` (#55FF00), blue `88ff0000` (#0000FF), black `88000000` (#000000), all at alpha 0x88 (53 %). Tempest draws exactly these (`core/avalanche/ates.ts`; a unit test reads them from the saved file).
  - **Descriptions.** Zones carry the scale's wording for their class ("Exposure to low angle or primarily forested terrain…"). Decision points carry a small HTML table, "Concern" and "Managing risk" with one line per row; the app reads it into two lists, words unchanged. Seven placemarks carry only a cut-off `<html><head><style>` block; shown with no description. Some lines carry the publisher's `\'` escapes; shown as published.
  - **How Tempest uses it.** The index (175 areas, simplified outlines, 130 kB, 34 kB compressed) ships in `public/ates/index.json`. Area files are fetched only when the switch is on, from zoom 10, for the areas on screen (at most three per view, one at a time), and kept on the phone for 30 days (Cache Storage) so they work without signal. No bulk download.
  - **Refreshing the index.** Run `NODE_USE_ENV_PROXY=1 node tools/ates-index.mjs` by hand about once a month in winter, or when Avalanche Canada announces new areas (about three minutes at one request a second); commit `public/ates/index.json`. Do not commit KMZ files. `--keep=DIR` saves them for checks; `--dir=DIR` rebuilds the index from saved ones without asking the network.

Checked Dec 21, 2026 (the avalanche bands' heights; `tools/build-treeline.mjs`, `core/avalanche/treeline.ts`; the US zones added the same day):

- **Avalanche Canada's bands are about trees.** Its glossary: below treeline is the forested band; treeline is where sparse forest gives way to open terrain, between uniform forest below and the alpine above; alpine is open, exposed terrain with few or no trees. No heights are published for any area.
- **Tree cover.** [ESA WorldCover](https://esa-worldcover.org) 2021 v200, 10 m, CC BY 4.0, one cloud-optimised GeoTIFF per 3° tile on `esa-worldcover.s3.eu-central-1.amazonaws.com` (8-bit classes, deflate, 1,024-pixel tiles, overviews at 20, 40, 80 m…). Class 10 is tree cover; 20 shrubs, 30 grass, 60 bare, 70 snow and ice, 100 moss and lichen count as open ground; water, wetland, crops and built-up are left out. Read at 40 m. Covers every forecast area, in and outside BC, and every US zone.
- **How the heights are found.** For each cell of 0.05° × 0.0625° (about 5 by 4.5 km) and each way a slope faces, the ground of the cell and its neighbours in 50 m steps: the forest top is the highest step that is still half or more forest (two steps together); the tree limit (since Jan 1, 2027) the first step from the forest top up with under 12% trees. The forest top is found from the summits down, so avalanche paths and cutblocks low down do not count. Cells forested to the top, or with no forest at all, take their neighbours' heights. Heights are stored in 20 m steps, one byte each (up to 5,080 m: Colorado's treeline is near 3,500 m).
- **Checked against BC's forest inventory** (VRI, `WHSE_FOREST_VEGETATION.VEG_COMP_LYR_R1_POLY` on openmaps.gov.bc.ca: `BCLCS_LEVEL_2` T treed, `ALPINE_DESIGNATION` A) and Sentinel-2 summer pictures at seven sites: `docs/reports/avalanche/treeline.md`. The inventory is a separate source, so it is a fair check, though coarse in places (Whistler).
- **US zones.** The 92 zones of avalanche.org's map layer are built too. Only some centres publish heights for their bands (NWAC and a few others; Dec 21: 67 of 399 zones in the centres' settings carry numbers, none from CAIC or UAC). Where a centre publishes none, the bands come from the trees; before this they fell back to BC's typical treelines (2,200 m in Colorado, where the treeline is near 3,500 m).
- **Limits.** The tree map is of 2021: newer burns and cutblocks near the tops can pull a forest top down. Snow burying small trees is not counted: Avalanche Canada's bands stay put through the winter (Kaden, Dec 21 2026).
- **Refreshing.** `NODE_USE_ENV_PROXY=1 node tools/build-treeline.mjs` (about 15 minutes, 1,165 Mapterhorn pieces at zoom 10 and 29 WorldCover files; keeps them in `.cache/treeline`, never committed) when Avalanche Canada adds areas.

Checked Dec 18, 2026 (US avalanche centres; adapter `avalanche-org`, used by `app/avalanche/us.ts`):

- **Permission.** Kaden has an email from the centres saying personal, non-commercial use is fine. No licence or rate limit is published. The app asks politely: the zones and a centre's bulletins at most every 30 minutes and only for centres on screen (at most 8 a pass), a centre's band names once a day, and the full forecast only for the pin's zone.
- **API.** `https://api.avalanche.org/v2/public`, no key, `Access-Control-Allow-Origin: *`. `/products/map-layer` (every US zone as GeoJSON, 93 zones from 29 centres, 350 kB; feature id is the zone id), `/products?avalanche_center_id=X&date_start=&date_end=` (a centre's products in a window: per forecast `danger[]` with `upper`, `middle`, `lower` levels for `current` and `tomorrow`, and the bottom line), `/product?type=forecast&center_id=X&zone_id=Z` (the full forecast: problems with `location` such as "north upper", `likelihood`, `size`, discussion HTML; hazard and weather discussions), `/avalanche-center/X` (each zone's `elevation_band_names`, such as "Upper Elevations <br> 7500-5500ft").
- **Which day.** The API dates nothing: centres publish in the morning for that day or in the evening for the next. The day is the local date 12 hours after publishing, which matched every bulletin naming its day on Dec 17.
- **Scales.** US likelihood: Unlikely, Possible, Likely, Very Likely, Almost Certain, Certain; sizes 1 Small to 4 Historic (the NWAC app's types, github.com/NWACus/avy). The cards show these, not Avalanche Canada's. Danger colours are drawn in Avalanche Canada's version of the same North American scale (avalanche.org's are slightly different shades, e.g. Moderate `#f4e500`, and grey for no rating).
- **Not rated here.** Some centres (Utah on Dec 18) publish bulletins without band ratings to avalanche.org; their zones show no rating, never a made-up one.
- **Field reports.** `/obs/v1/public/graphql` answers 401 to the app (it serves the centres' own sites and apps); not used. US cards link to the centre's observations page (nwac.us/observations checked; other centres linked at their home page).

### Wildfire and smoke

| Source | What it gives | Access |
| --- | --- | --- |
| [BC Wildfire perimeters](https://open.canada.ca/data/dataset/cdfc2d7b-c046-4bf0-90ac-4897232619e1) and [fire locations](https://open.canada.ca/data/en/dataset/2790e3f7-6395-4230-8545-04efb5a18800) | Current-season perimeters and points, refreshed every 15 minutes; reference only | WMS, KML, shapefile, ArcGIS REST |
| [ECCC RAQDPS](https://www.canada.ca/en/environment-climate-change/services/air-quality-health-index/weather) | Smoke PM2.5 forecast maps at 10 km for 72 h (FireWork folded in) | GeoMet; GRIB2 on Datamart |
| AQHI | Observed and forecast Air Quality Health Index by station | [OGC API](https://open.canada.ca/data/en/dataset/a563e47d-6eb9-4f7f-933c-222ae49fe57f) |
| [BC Parks API](https://open.canada.ca/data/en/dataset/fb1c834b-5a59-44f4-8ed9-6585e826f88d) | Open REST and GraphQL data on provincial parks | Advisories endpoint not checked |

Checked Nov 18, 2026 (used by the Air quality layer: `adapters/eccc-geomet/raqdps.ts`, `adapters/eccc-aqhi/`, `adapters/bc-wildfire/`, `adapters/openmeteo-air/`):

- **RAQDPS (FireWork) on GeoMet.** Layers `RAQDPS.Sfc_PM2.5-WildfireSmokePlume` (PM2.5 near the ground from wildfire smoke) and `RAQDPS.SFC_PM2.5` (all PM2.5), also `RAQDPS.EAtm_PM2.5-WildfireSmokePlume` (column), O3, NO2, PM10. Units **kg/m³** (1e-9 kg/m³ = 1 µg/m³). WMS `GetCapabilities&layer=<name>` gives `time` hourly from the newest run to 72 h later (`2026-11-18T00:00:00Z/2026-11-21T00:00:00Z/PT1H`) and `reference_time` every 12 h for the last 2 days. CORS `*`.
  - **Numbers: WCS 2.0.1** `request=GetCoverage&coverageId=<name>&subset=lat(s,n)&subset=long(w,e)&scalesize=long(nx),lat(ny)&format=image/tiff&time=<hour>&dim_reference_time=<run>`. The axis is `long` (`lon` is refused). Without a size GeoMet answers a coarse 0.2° grid; the native grid is 0.09°. The TIFF is one band of 32-bit floats, uncompressed, in strips, with a top-left tie point (PixelIsArea) and no nodata tag; the app reads it with its own 80-line reader (no library). A 5° × 3° box at native spacing is 7.8 kB. `image/x-aaigrid` (ASCII) and `image/netcdf` also exist; ASCII comes inside a multipart answer and is about six times larger. An hour outside the run is refused (HTTP 400, NoMatch). The run is named in `Content-Disposition`, which a browser cannot read cross-origin, so the app always sends `dim_reference_time`.
  - **A point:** WMS `GetFeatureInfo` (`info_format=application/json`) gives `value` (kg/m³), `time` and `dim_reference_time`. No time ranges: one request per hour.
  - **Colour scale:** GeoMet's legend for these layers (style `PM2.5_0to500ugm3_Dis`) steps at 1, 10, 20 … 100, 250, 500 µg/m³ in `#ABD1FA #38B3F3 #0376B0 #A3CD68 #44A405 #298187 #F9FC11 #F28A0B #F60000 #F2A6E0 #F406E2 #995CB4 #540874` (read from the legend picture). The app blends these continuously.
  - **Analysis `RDAQA-FW_10km_PM2.5`:** hourly, about the last 36 h (`2026-11-16T16:00:00Z/2026-11-18T04:00:00Z`). It is total PM2.5 (FireWork product, observations blended in), not smoke only: not used yet.
  - **No August smoke** on GeoMet: it keeps 2 days.
- **AQHI.** `https://api.weather.gc.ca/collections/aqhi-observations-realtime/items?f=json&latest=true&bbox=…` (one point per station, newest hour; fields `location_name_en`, `location_id`, `observation_datetime`, `observation_datetime_text_en`, unrounded `aqhi` such as 1.41). Forecasts: `…/aqhi-forecasts-realtime/items?f=json&location_id=<id>&sortby=-publication_datetime,forecast_datetime` (hourly whole numbers; publications at 00Z and 13Z, about 38 h each). CORS `*`. Nearest to Manning Park: Eastern Fraser Valley (JCVCC, 84 km), then South Okanagan and Central Fraser Valley. ECCC's AQHI web page (`weather.gc.ca/airquality/…`) could not be opened from the build machine.
- **RAQDPS reaches further than Canada** (its whole grid read on Dec 30, 2026): all of Canada to about 78° N and the US to about 27° N; Hawaii and the south tips of Texas and Florida have no values. Until then the app read it only around BC.
- **US Air Quality Index (AirNow)**, Dec 30, 2026 (`tools/air/`, `adapters/airnow-aqi/`). `https://s3-us-west-1.amazonaws.com//files.airnowtech.org/airnow/today/reportingarea.dat`: open, no key, CORS `*`, 1.7 MB, new about twice an hour. One line per reporting area, day and pollutant: the hour's AQI measured, and a forecast by the day. The station helper cuts it to 854 US areas, 29 kB on the way to the phone. AirNow's layer on ArcGIS was a day old and is not used. AirNow's terms page was not opened: from general knowledge it asks to be named with the agencies and to have its data called preliminary, which the app does.
- **BC Wildfire fire points.** `https://openmaps.gov.bc.ca/geo/pub/wfs?service=WFS&version=2.0.0&request=GetFeature&typeName=pub:WHSE_LAND_AND_NATURAL_RESOURCE.PROT_CURRENT_FIRE_PNTS_SP&outputFormat=application/json&srsName=EPSG:4326`. The whole season stays listed (1,480 fires on Nov 18: 1,462 Out, 17 Under Control, 1 Being Held; about 1 MB with the fields the app uses). GeoServer's `CQL_FILTER` works, so the app asks only for `FIRE_STATUS<>'Out' OR FIRE_OUT_DATE>='<3 days ago>'` (28 fires on Nov 18). Dates are calendar dates with a Z (`2026-07-24Z`); a few are typing slips (1429, 1900, 2044). `FIRE_CENTRE` is a number; matched against the fire numbers' first letter: 2 Coastal (V), 3 Northwest (R), 4 Prince George (G), 5 Kamloops (K), 6 Southeast (N), 7 Cariboo (C). No status colours were found published, so the app shows status in words. CORS: the server answers a browser's Origin (checked by the coordinator in a real browser; curl without browser headers shows no CORS header).
- **BC Wildfire perimeters.** `…PROT_CURRENT_FIRE_POLYS_SP`: one polygon per fire with `FIRE_NUMBER`, `FIRE_SIZE_HECTARES`, `TRACK_DATE` (when mapped), `FIRE_STATUS`, `SOURCE` (for example "Hand sketch of any type"), `FIRE_URL`. 14 near Manning Park (240 kB; the largest, K51490, 140 kB alone). The app asks for the 120 largest of the fires it holds, by number.
- **BC Wildfire licence:** the dataset pages (catalogue.data.gov.bc.ca, open.canada.ca) are blocked from the build machine. A search found Open Canada's listing saying the data is for "reference purposes" and may not reflect the current situation; a third-party copy of the related historical dataset lists the Open Government Licence – British Columbia. **Not confirmed.**
- **US wildfires (checked Dec 31, 2026; `adapters/nifc-wildfire/`).** The interagency list (WFIGS) of the National Interagency Fire Center: `https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Incident_Locations_Current/FeatureServer/0/query` and `WFIGS_Interagency_Perimeters_Current`. No key, CORS `*`, public domain. 250 wildfires that day, 216 of them of a tenth of an acre or less, or with no size, many months old and never closed: the app asks for fires of 1 acre or more, and any found in the last 7 days (48). A fire leaves the list once declared out, so past days show only fires still listed. There is no page for each fire, so the panel links to the centre's maps.
- **CAMS global via Open-Meteo.** `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=a,b&longitude=x,y&hourly=pm2_5&domains=cams_global&start_date=…&end_date=…` answers µg/m³, hourly, UTC, a list for several places (CORS `*`). Values sit on 0.4° cells centred on multiples of 0.4° (places inside one cell answered the same number; the answer's own coordinates are on a 0.1° grid). Forecast to about 4½ days (Nov 22 12Z from Nov 18); August 2026 still there. Every place counts as a call against the free daily limit shared with the weather. Licence: Open-Meteo CC BY 4.0; CAMS data under the Copernicus licence — the exact attribution wording on open-meteo.com could not be opened from the build machine. Manning Park cell (49.2, −120.8) daily maximum PM2.5 in August 2026: Aug 10 265 µg/m³, Aug 13 247, Aug 20 253, Aug 22 236; under 11 on Aug 25, 28, 29, 30.

### Sunshine and cloud for the feels-like (Dec 20, 2026)

- **`shortwave_radiation` and `cloud_cover` at the pin** (`adapters/openmeteo-maps/sky.ts`, `app/data/pin-sky.ts`), for the feels-like's Sky part (UTCI, IREQ, HSDA). Every model's map files list both (checked Dec 20, 2026 in `latest.json`: HRDPS, HRDPS West, RDPS, GDPS, ECMWF IFS, HRRR, GFS). Asked from the point service, one request per model on the pin's time line, only while a model that uses the sky is picked; where the service does not answer, the map files for the next 48 h (one file per hour, slow). `shortwave_radiation` is the mean over the hour before each step. Not in saved areas yet: offline, Sky shows a dash.

### Clouds (Dec 22, 2026)

- **Humidity by height** (`adapters/openmeteo-maps/cloud-air.ts`): `relative_humidity_<hPa>` on 19 levels from 1000 to 200 hPa, `temperature_<hPa>` on 9 and `geopotential_height_<hPa>` on 6. In `latest.json` of HRDPS, RDPS, GDPS (its upper-level files), HRRR, RRFS and GFS 0.25° (checked Dec 22, 2026). A model without them says so and draws no clouds.
- **The air next to the ground** (Dec 25, 2026): `relative_humidity_2m` from the same files (HRDPS, RDPS, HRRR, RRFS; GDPS and GFS keep it in another file set and do without), and the height of each model's own ground from `https://openmeteo.s3.amazonaws.com/data/<model>/static/HSURF.om`, one field on the model's grid, metres, −999 for sea (checked for HRDPS, RDPS, GDPS, HRRR, RRFS and GFS). If the ground does not come, clouds are worked out from the air alone, as before Dec 25. The 2 m temperature is not used, because the point service fits it to the real ground's height rather than the model's (from memory of its docs; not tried on Dec 25, when the free daily limit was used up): the lowest level's temperature is carried down instead, which tested the same.
- **The map** reads one map file per hour shown (about 2 MB close in). Far out, where whole continents are read, 8 of the 34 variables with standard heights. **The pin** is one point-service request per model on its time line (35 variables, so 4 calls against the free limit). The upper levels' names in the point service are the documented ones, but the free daily limit was used up on Dec 22 when they were to be tried live: where it does not answer, the map files are read, every third hour for two days.
- **Method** (`core/clouds/clouds.ts`): humidity over ice when cold (from −5 °C, fully by −25 °C); share covered = 1 − √((100 − RH) / 30), cloud where it is 0.3 or more; base and top where the line between levels crosses that. **No cloud under the height where the lowest air condenses** (Dec 25, 2026; `overGround`): the lowest 300 m over the model's ground stirred together, 125 m for each °C between its temperature and dew point (the mixed-layer lifting condensation level). Until then damp air near the ground was drawn as cloud down to the ground.
- **Checked** on HRDPS, Nov 26 to Dec 25, 2026, against airport reports (727 stations; a sample of 16,000 pairs per lead time). Before the change → after:

  | | 6–9 h ahead | 24–29 h | 42–47 h |
  | --- | --- | --- | --- |
  | Cloud below 1,500 m or not, right | 79 → 83 % | 76 → 80 % | 74 → 77 % |
  | Right height band (fog, to 1,500 m, to 3,000 m, higher or none) | 47 → 67 % | 43 → 63 % | 41 → 60 % |
  | Base, on average too low by | 413 → 158 m | 436 → 181 m | 437 → 180 m |
  | Base, typical miss | 365 → 166 m | 384 → 178 m | 396 → 183 m |

  It misses low cloud somewhat more often (8 → 12 %) and invents it less (29 → 23 %). The 300 m was chosen on a year of GFS and HRRR in 24 climates, not on these. At 56 judged pictures from BC mountains and passes: in cloud 6 of 6 caught, wrongly said 5 of 50. Limits: it does not tell fog from low cloud on flat ground, and valley fog, deserts and US mountain-top stations are its weakest places. Tops, against 98 balloons over six sites, are typically within about 565 m. The 70 % threshold was tuned on Dec 21 and 22 at 24 BC airports.
- Not in saved areas: offline, the layer says it needs a connection.

### Snow layer (Dec 25, 2026)

- **The snow lying now** (`adapters/eccc-geomet/caldas.ts`): ECCC's analysis of the snow on the ground, `CaLDAS-NSRPS_2.5km_SnowDepth` on GeoMet, metres on 2.5 km squares over Canada and the northern US, a new one every 3 hours, out about 6 hours later. GeoMet keeps the newest hour only for this layer; another hour is refused with a small XML text and HTTP 200. WCS GeoTIFF, CORS `*`, no key, Open Government Licence – Canada. Outside it, the forecast's own `snow_depth`.
- **The snow lying now in the US** (`adapters/nohrsc-snow/snow.ts`, `tools/snow/`): SNODAS, the National Weather Service's daily analysis, public domain, 1 km, the lower 48 states. One file a day of 10 to 20 MB at `noaadata.apps.nsidc.org/NOAA/G02158/masked/`, for 06:00 UTC, out about 14:00; no CORS. The station helper cuts the depth into 53 tiles in squares of about 2.5 km (210 kB in all, checked Dec 31, 2026). It never melts old snow on glaciers (27 m on Mount Rainier), so depths past 12 m are taken as not known. Not checked against stations yet.
- **To the real height** (`core/snow/ground-depth.ts`): the change of depth with height in the squares within about 14 km, then the stations within about 60 km and 800 m of height. Stations read more than 6 hours from the analysis are left out, and BC's fire weather stations always (their snow sensors proved unreliable). Each of 102 BC stations over 900 m left out in turn, Dec 25, 12 UTC: the plain analysis missed by 17 cm (median; mean 27), at the real height 15 (21), with stations 11 (19). Of 51 lower stations: 7.5, then 6.6. ECCC may use some of these stations itself.
- **Hour by hour** (`core/snow/terms.ts`, `core/snow/budget.ts`): published formulas, named in `layers/snow/method.ts`. Tried against BC's Automated Snow Weather Stations' current season (`https://www.env.gov.bc.ca/wsd/data_searches/snow/asws/data/`, `SD.csv`, `SW.csv`, `TA.csv`, `PC.csv`; hourly, no CORS header, so for checking only): 1,743 days at 68 stations, run on the temperature and precipitation the stations measured.
  - Anderson's settling, meant for thin layers, took 8 to 18% a day off a whole old pack; the stations lose about 1.6% a day in dry cold, whatever the density. That measured rate is used for old snow, and Anderson's for new snow. Snow in rain settles 7 times faster, tuned on the same days.
  - Then half of all days came within 1.7 cm of the measured change; 5 to 15 mm of water falling as cold snow: 2.1 cm (6 to 7 cm fell on average); 15 mm and more: 4.4 cm (15 to 18). **Weak: days of rain** (37 of them): the stations lost 9 cm on average, the sum nearly none.
  - This checks the sum, not the forecast it runs on. Sunshine and humidity were assumed, and wind was left out: how it moves snow is an estimate of ours and unchecked.
- **The weather for the map** (`app/snow/map-snow.ts`): one point-service request for the places around the view, 24 variables, past two days included, from the maker's blend of its own models (`gem_seamless`, `gfs_seamless`, `icon_seamless`). About 9 to 20 places a view, so it counts against the free daily limit more than most layers. Where the service does not answer, the pin's own weather stands for the map around it. Checked live on Dec 25 (7 PM Toronto): all three blends give the values and their past hours without gaps, and the map runs on them.
- **Cornices** (`core/snow/cornice.ts`, `core/snow/cornice-load.ts`, `app/snow/cornices.ts`): from zoom 11, ridges within 6 km of the view's middle that fall 31° or steeper on one side, from the terrain tiles at zoom 12; then one more point-service request for one place, 14 variables, 30 days back and as far ahead as the time line (the free limit counts it as about 4 calls), shared by everything within about 14 km and kept for the run. Without an answer the pin's own two past days stand in. The limits (5,000 kg of snow carried over each metre in 30 days, 1,000 in 24 hours for "growing", 60 cm of snow) are ours and not checked against real cornices. Tried on the real month up to Dec 25, 2026 (`gem_seamless`, all 14 variables without gaps 30 days back) around Brunswick, Whistler, The Black Tusk and Cheam, on 150 cm of snow: 20 to 46% of the steep edges marked that evening, on the sides facing northwest round to east, and 7 to 41% growing after each storm.
- Not in saved areas: offline, the layer says it needs a connection.

### Tides layer (Dec 26, 2026)

- **The tide itself** (`adapters/tide-stations`, `public/tides/stations.bin`, 995 kB, 428 kB on the way to the phone): the waves of 5,690 stations from the npm package `@neaps/tide-database`: TICON-4 (CC BY 4.0) and NOAA (public domain), without the stations whose licence is non-commercial and without current stations; up to 40 waves each. The heights are worked out on the phone for any date, offline too, and agree with the `@neaps/tide-predictor` library (MIT) within 1 cm. Against ECCC's gauges at Steveston, Woodwards Landing, Little River and others, Nov 26 to Dec 26, 2026: typically 19 to 24 cm off, 50 at the worst, most of it weather.
- **The weather's part and the open sea** (`adapters/eccc-geomet/sea.ts`): ECCC's GDSPS on GeoMet, `GDSPS_15km_StormSurge` and `GDSPS_15km_SeaSfcHeight`, 15 km, hourly for 10 days, two runs a day, about 6 hours to come out. One layer and one hour a request; exactly 0 where there is no sea; WCS needs `scalesize`. CORS `*`, no key, Open Government Licence – Canada. Without its weather part it was 8 to 15 cm off the stations' predictions at six ports over 3 days, 28 cm at Newlyn; at Bella Bella its square is wrong by 80 cm, so a station more than 0.8 m off the forecast does not correct the map. How well its weather part does over a stormy month is not checked.
- **The map** (`core/tide/map.ts`): that forecast, corrected towards the nearest five stations (reach about 45 km), from zoom 5; further out the forecast alone; without a connection the stations alone. Cut to the base map's own water, read from the map's pieces (`app/tide/water-shape.ts`): the screen's own, a wide one round it and the whole world's, so a zoom never uncovers water without a shape. While a new view's numbers are on their way, the whole sea in 2° squares stands in (the whole area's currents for Flow). Every place is coloured by its height from its own middle level.
- **Up the Fraser and the Pitt** (`adapters/eccc-hydrometric`, `core/tide/river.ts`): Water Survey of Canada's real-time levels, `api.weather.gc.ca/collections/hydrometric-realtime`, 30 days, no key, CORS `*`; read for Steveston (08MH028), Port Mann (08MH126), Pitt River (08MH035), Whonnock (08MH044) and Mission (08MH024). How each follows the sea is learned from its last 10 days and carried ahead. Tried in December 2026 with the sea's level known, days 2 and 3 ahead: 10 cm off at Port Mann, 11 at the Pitt River, 14 at Whonnock, 18 at Mission; with the tide alone and no weather, 22 to 27.
- **Pitt Lake** has no gauge we found: its level is worked out from the river's, set to the 1.2 m swing Ashley measured in the 1970s. An estimate, unchecked, and the card says so. **Harrison Lake** (08MG012) showed under 1 cm of tide over the same month: "No tide".
- **Flow** (`app/tide/currents.ts`): the finest forecast with water at a square speaks for it, on the map and at the pin. ECCC on GeoMet, hourly for 2 days: CIOPS Salish Sea (`CIOPS-SalishSea_500m_SeaWaterVelocityX_0.5m` and `…Y_0.5m`, experimental, no water in Burrard Inlet past the First Narrows), CIOPS West and East (2 km), CAPS (`CAPS-Ocean_3km_…`, experimental: the Arctic, Hudson Bay, both oceans north of 44° N). Then the world's, below, which also has the hours before and after ECCC's two days, except in the Salish Sea, too narrow for it.
  - **CAPS keeps its parts along its own turned grid**, not east and north: pole at 0° N, 83.875° E, from the headers of its files on `dd.weather.gc.ca/today/model_caps/3km/`. Turned by it, its directions agree with CIOPS East and West within about 2° (Dec 27, 2026, 00 UTC); without, 42° to 52° off.
  - One hour (Dec 27, 00 UTC) compared between forecasts, 1 being the same: CAPS with CIOPS 0.68 to 0.84, the world's with CIOPS West and East 0.55, with CAPS 0.65 to 0.82. They differ in the eddies; none was checked against measured currents.
  - The Great Lakes (WCPS) come only as a speed, without a way, and are left out.
- **The flow's streaks keep to the map's water** (`app/tide/along-shore.ts`): the forecasts' squares are wider than a small island, so a streak stops at the shore the map shows, and within 16 points of it turns to run along it. That turn is for the picture only; the pin's number is the forecast's own.
- **The world's currents and sea level** (`adapters/openmeteo-maps/ocean.ts`): Mercator Ocean's forecast through Open-Meteo's files (`meteofrance_currents`), 8 km, hourly to 9 days, one run a day, tides included. The map reads a file per hour; the pin reads `data/…/chunk_<n>.om`, 15 days at one place in one small read. Open-Meteo's page and the Copernicus Marine licence could not be opened from the build machine: the credit line is the usual one and still to be read against them.
- **The open sea's tide**: a pin more than 60 km from a tide station, on the sea, takes its level from that world forecast, counted from its lowest in the last 15 days and the days ahead. Against GDSPS over a day at 11 places round Canada: 3 to 24 cm apart at nine, 60 cm in Foxe Basin, 1 m in Ungava Bay (swings of 5 and 10 m).
- **A pin on land has no tide** (`shownAt` in `app/tide/water-shape.ts`): read from the base map's own water at zoom 14. A pin within 500 m of a tide station keeps that station's.
- **Tried and left out**: Météo-France's sea level through Open-Meteo is wrong in the Strait of Georgia (2.4 m of error).

### Waves layer (Dec 26, 2026)

- **Canada's coasts and the Great Lakes** (`adapters/eccc-geomet/waves.ts`): ECCC's RDWPS on GeoMet, 2.5 km, hourly for 2 days, four runs a day, no key: `RDWPS_2.5km_SignificantWaveHeight`, `_PeakWavePeriod`, `_PeakWaveDir`, and the same for the first swell, second swell and wind waves. One layer and one hour a request, about half a second; exactly 0 where there is no sea; directions are where the waves come from. Against 13 buoys, Nov 28 to Dec 26, 2026, 24 to 45 h ahead: typically 9 to 17% off on the open coast, 23 to 26% (15 cm) in the Strait of Georgia.
- **Every ocean** (`adapters/openmeteo-maps/waves.ts`): Météo-France's MFWAM (Copernicus Marine) in Open-Meteo's map files, `meteofrance_wave`, 8 km, every 3 hours for 10 days, two runs a day. **Traps**, checked at eight places against RDWPS and ECMWF's model: the directions in these files are where the waves go, so 180° is added; the periods are mean periods, about 1.2 times shorter than the peak period the others give, so they are multiplied by 1.2 (1.15 to 1.25 at seven of the eight, 1.4 off Maine).
- **The map zoomed out** (zoom under 5), and what stands in while a view's own numbers come: ECCC's GDWPS, `GDWPS_25km_HTSGW_PT3H` and so on, 25 km, 10 days.
- **Lakes and inlets no model reaches** (`core/waves/growth.ts`): worked out on the phone from the weather models' 10 m wind of the last 10 hours (every third hour) and the open water upwind, measured every 10° on the base map's own water, with the growth formulas of the US Army Corps' Coastal Engineering Manual (II-2). Tried on one Lake Champlain buoy, 2024, with measured wind: typically 4 cm off. Not tried on a BC lake or with forecast wind. Between 4 and 10 km from a model's own water the one gives way to the other.
- **Up to the shore** (`core/waves/field.ts`): on lakes and inlets a square whose middle is on land gets no waves of its own, so the picture is carried three squares over its edge from the squares beside it, and the map's own shoreline cuts it.
- **Surf at the beaches** (Chesterman, Cox Bay, Long Beach, Florencia): each wave group turned onto the beach, then Komar and Gaughan's breaker height (1973). A rough guide: sandbars, reefs and the tide are left out, and it is not checked against any beach.
- **Drawn larger than life** (`core/waves/drawn.ts`): heights 4 times, flatter again where that would be steeper than real waves can be; waves too short to see are drawn 2, 4, 8... times longer, each length fading into the next as the map goes out. The time between crests is always the forecast's. The crests seen from a distance come round three times faster than life.
- **The look** (Jan 1, 2027; `render/effects/sea-layer.ts`, `wave-crests-layer.ts`): the water keeps the layer's colour; lines follow the highest train's own wave (`lead` in `core/waves/drawn.ts`) about 5 to 11 points apart, so they turn with the waves round a shore, and show only in the troughs; sparkles sit on the crests, most on the side towards the sun, fainter on calm water and at night. The map's own still ripples and glints are put away while waves are drawn (`showRipples` in `app/map/water.ts`).
- **Under a pinch** (Jan 1, 2027): a grid is asked for over at least 2°, so that close in every zoom shares it, and once a view is drawn the country round it follows in wider squares; until a view's own numbers are in, those held stand in and fade into the earth's 1° squares at their edge (`heldNear`, `core/waves/field.ts`). The crests of one half zoom fade into the next one's, and stay until the 3D sea has its shore. Each wave keeps its place from picture to picture (`render/effects/sea-layer.ts`), and a shore two zooms further out is kept ready (`app/waves/close.ts`).
- **What the shore does** (`core/waves/shore.ts`, Dec 30): close in, the waves slow down, bunch up and turn towards the shore, bend round islands and points, break, and lie calmer behind land, where they grow back over about 11 waves. Worked out from the shape of the shore and the waves' way only: the depth is not known, so the bottom is taken to rise evenly over the last wave or so, and waves thrown back by cliffs are not drawn. It is the picture alone; the heights in the card and the colours stay the forecast's. From a distance the crests turn to a near shore, are fainter where they come off the land, and stop before it.
- **On the Tides layer** (Dec 30): the same moving crests and 3D sea play over the Height map, in the tide's own colours, from the same wave forecast. Not on Flow, where they would hide which way the water runs, nor on water without a tide. Nothing in Tides waits for them; without a wave forecast the map is as before.
- **On the map itself** (Dec 31, `look` in `app/waves/waves.ts`): layers that leave the map's water in view show the same crests (from zoom 8) and 3D sea, as light and shade over the water's own colour. No forecast is asked for where no sea or lake is in view; nothing is read ahead; and lakes take the wind of the hour alone, not of the ten hours before, so a lake there can look a little rougher or calmer than on the Waves layer. Layers that colour all the water, or move over it themselves, leave it out (`ownWater` in `layers/contract.ts`).
- **Weak**: in a storm the model can move a sea from swell to wind waves within hours, so the Swell map has patches. `ncep_gfswave025` in Open-Meteo gives 0 (a false calm) in the Strait of Georgia and on lakes, so it is not used.

### Rivers layer (Dec 26, 2026)

- **All of Canada since Dec 31, 2026** (Kaden, Dec 27): 2,611 live gauges, 1,985 of them with two years or more of record, in every province and territory. The forecast, the rapids and the smaller streams are BC's only. Quebec is thin: 233 of its gauges are on the federal list, but on Dec 31 only 15 sent readings through it; the province runs its own network, not looked into yet. In winter many Prairie and northern gauges send no flow, so rivers near them are drawn grey.
- **Live gauges** (`adapters/eccc-hydrometric/flows.ts`): Water Survey of Canada's real-time level and flow, the same service as the Tides layer's. A province is one request, asked for when it is on the map or near the pin. All of BC is one (about 415 gauges, 83 kB on the way to the phone), again every 10 minutes while shown. Most gauges report hourly and arrive up to 2 hours late. Not yet checked by the Survey, and shown as measured. Levels are on each gauge's own zero, so some are below 0.
- **Forecast** (`adapters/bc-river-forecast`, `tools/rivers/relay.mjs`): the BC River Forecast Centre's CLEVER model, 325 gauges, hourly for 10 days with a lower and upper bound, issued about once a day, Open Government Licence – British Columbia. Its server lets no web page read it, so the station helper copies it every 6 hours, every third hour of it, with the past three days of every gauge in Canada, one file a province (`past.json` is BC's). In the app it is raised or lowered to meet the last reading, less so days ahead.
  - Checked on one forecast (Dec 24) and the three quiet days after it: typical miss a day ahead 10% as issued, 6 to 7% set to the last reading, against 5% for saying the river stays as it is. **No storm has been checked**, and that is where a forecast matters. Not a flood warning: the card links to the Centre's own.
- **Each river's record** (`public/rivers/gauges.json`, 1.3 MB, 440 kB on the way to the phone, `tools/rivers/build.mjs`; a gauge keeps its number, as the lines name it by that): 1,985 gauges with two years or more of daily means. A flow's place in it, 0 to 10, gives the colour and the words (low, usual, high). Level ahead comes from the forecast flow by a curve fitted to each gauge's last four years: typically 1.4 cm off, 25 cm at the worst.
- **The past year and the averages** (Dec 31, 2026): the card draws each day's average flow over the past year against each month's average over every year on record. The averages come with the app (`avg` in `gauges.json`, `tools/rivers/averages.mjs`: monthly means of whole months from `api.weather.gc.ca`, 1922 on for the Squamish). The year comes from `wateroffice.ec.gc.ca/services/real_time_data` (parameter 6, daily mean flow, partly provisional), because `api.weather.gc.ca` holds only the past month and the checked years, which end with 2025. That server lets no web page read it, so the station helper copies it once a day, 100 requests, into one small file a gauge (`rivers/year/<id>.json`, about 2 kB).
- **River lines** (`public/rivers/rivers.pmtiles`, 7.2 MB, read in pieces, `tools/rivers/lines.mjs`): the BC Freshwater Atlas's surveyed streams (Open Government Licence – British Columbia) since Dec 30, 2026, from the parquet files the open fwapg project keeps on BC's object store. Before that they were GEOGLOWS's, worked out from terrain, which wandered off the real river. The survey's lines through its lakes and reservoirs are left out, so a line stops at the shore and goes on at the outlet. The land each drains is added up from the survey's own pieces of land (its watersheds; since Dec 31, 2026), typically 0.2% off the gauges' own figure. A river that comes in over BC's border is given the land its gauge says is missing. Each piece carries its five nearest gauges by distance and size. Tried at gauges as if they had none: the right one of five classes 64 times in 100, within one class 96 times. Below a dam it can be wrong.
- **Flow between gauges** (Dec 31, 2026, BC first; `core/rivers/flow.ts`, `tools/rivers/net.mjs`): the survey's lines are joined into one river system, so each piece knows the first gauge down the river, the first up each branch, and those on the other branches of the gauge below. What comes in between them is shared out by the flow the land would usually yield: its size times the water a km² gives in GEOGLOWS's model of past weather (nine years, 1990 to 2022). That is averaged with one gauge's flow scaled by land, and with the five gauges nearby, the surer way counting for more. No gauge counts across a reservoir. `rivers.pmtiles` carries it (1.3 MB more).
  - Tested with every gauge hidden in turn (341, on 24 days of 2023 and 2024; `tools/rivers/hide.mjs`): typically 9% off between gauges, 27% on a branch told from its fork (12 gauges), 29% along one river, 57% from rivers nearby; where the card shows one number, 20%. The likely range held the real flow 84 times in 100. Fitted on half the gauges and tried on the other half it held 77 and 86. By distance alone: 31% off at 10 to 30 km from a gauge, 34% at 30 to 80, 52% beyond; how much the river's size differs from the gauge's matters more.
  - Where the likely most is over 2.5 times the estimate the card still leads with high or low, and gives the flow as a range. The hours water takes to come down, and most dams and diversions, are not counted. Slopes and forest are not used by themselves.
- **Flow between gauges outside BC** (Dec 31, 2026; `tools/rivers/reach-net.mjs`, `canada.mjs`): OpenStreetMap's rivers do not say what they flow into, so the river system is GEOGLOWS's (TDX-Hydro), where each piece names the next one down. A gauge stands on the nearest piece that drains about its land (6,808 US gauges and 1,326 Canadian ones outside BC), and so does each 3 km of a river on the map. The sums are BC's, unchanged.
  - Tested as in BC, 24 days from 2023 on (`hide.mjs --us`, `--canada`): in the US typically 10% off between gauges, 38% on a branch told from its fork (360 gauges), 30% along one river, 61% from rivers nearby, and 18% where the card shows one number. In Canada outside BC 12%, 61% (49 gauges), 31%, 50% and 20%. The likely range held the real flow 82 and 85 times in 100.
  - It is weakest between 121 and 97 degrees west, where farms and dams take much of the water: typically 72% off in the south-west, 21 to 27% east of there. The likely range is drawn 1.2 to 1.7 times wider there (`wideAt`), so more of those rivers show a range and not a number. Reservoirs are not known to it outside BC. Tried and left out: setting each gauge's usual flow by its real record, and leaving out gauges far from their usual (no better).
- **River lines outside BC** (`public/rivers/canada.pmtiles`, 18 MB, read in pieces, `tools/rivers/canada.mjs`, Dec 31, 2026): OpenStreetMap's rivers (ODbL) as they are in the Protomaps base map, so they lie on the water the map draws, cut at its lakes and reservoirs. Water the map names no kind for counts as a lake where it is wide for the river inside it. Only what OpenStreetMap calls a river, not a stream, and only up to 160 km from a gauge. The land each drains is GEOGLOWS's for the piece beside it, told to each 3 km by itself: within 1.5 times the gauge's own at 822 of 960 gauges, and at 4,822 of 5,384 in the US, before those gauges were used to correct it. The estimate, tried at a third of the gauges as if they had none on 20 days: the right one of six classes 64 times in 100, within one class 94 times. The federal survey itself (National Hydro Network) could not be reached from the session.
- **The United States** (Dec 31, 2026; `tools/rivers/usa.mjs`, `relay-us.mjs`, `adapters/usgs-rivers`, `adapters/nws-rivers`): 8,304 live gauges of the US Geological Survey (public domain, `api.waterdata.usgs.gov`, open to web pages, no key), 7,917 of them with a record since 2014 and 7,212 with a level told from the flow. Values come in feet and cubic feet a second. `public/rivers/gauges-us.json` is 5.4 MB, 1.8 MB on the way to the phone, and is read only when a US river is near. The lines (`public/rivers/usa.pmtiles`, 35 MB, read in pieces) are OpenStreetMap's, as outside BC. A line names its gauges by number and the US list follows Canada's, so when a gauge is added to either list the US lines are made again (`after` in the file; a unit test checks it).
  - The Survey answers some hundreds of requests, then refuses (HTTP 429) for a while. The station helper asks for one hour of the whole country at a time, 14 hours a run at most.
  - Forecasts are the National Weather Service's (`api.water.noaa.gov`, public domain): 4,355 gauges may have one, asked one by one, up to 900 a run and each every 6 hours. Of the first 900 asked on Dec 31, 337 had one: many centres issue them only in high water.
- **Rapids**: 8,373 places of the BC Freshwater Atlas (Open Government Licence – British Columbia), 52 of them named. The names and classes on the Elaho and Squamish, the Chilliwack and the Thompson (`core/rivers/runs.ts`) come from trip reports, read as search results and not checked on the water; the flows at which the class changes are BC Whitewater's. The card says so.
- **Rapids in the US** (Dec 31, 2026; `tools/rivers/rapids-us.mjs`, `rapids-us.json`): 6,913 places, 1,451 with a name and 168 with a class. Where they are comes from the National Hydrography Dataset (US Geological Survey, public domain; `hydro.nationalmap.gov`, feature type 431, 15,916 pieces, several to a rapid); most names and all classes from OpenStreetMap (ODbL). Run once on a GitHub machine, as a chat cannot reach either (Kaden allowed that, Dec 31). American Whitewater's list has far more classes, but no licence to use it was found. No flow at which a class changes is known for any of them.
- **What feeds it** (`adapters/openmeteo-api/basin.ts`): rain, new snow and melt at up to five places in the land above the gauge, one point-service request a pin. Melt is 3.5 mm a day for each degree above 0 °C, a rough middle value, unchecked.
- **Tried and left out**: GEOGLOWS's own flow forecast was 88% off as published. A model of our own did better on past dates than "stays as it is" (5% against 8%, three days ahead), but needs a server.
- Not in saved areas: offline, the layer says it needs a connection.

### Sun and UV (Dec 12, 2026)

Checked Dec 12, 2026 against the point service at North Vancouver and each model's `latest.json` in the map files.

- **UV index: GFS only, through the map files** (`adapters/openmeteo-maps/uv.ts`). `ncep_gfs013` (13 km) lists `uv_index` and `uv_index_clear_sky`; HRDPS, ECMWF IFS and the others list neither, and the point service answers `null` for them from GEM and ICON. Both values are hourly to 5 days, then every 3 hours to 16 days. `uv_index` includes the forecast clouds; `uv_index_clear_sky` is a clear sky's. On a grey day they differ a lot (Dec 13 1 PM: 0.2 with cloud, 1.35 clear). Open-Meteo's developer has written that its forecast UV comes from GFS, a simplified calculation next to CAMS's. Public domain (NOAA), credited "Forecast data from NOAA/NCEP", through Open-Meteo (CC BY 4.0).
- **CAMS** (the air-quality service above) also gives `uv_index` and `uv_index_clear_sky`, cloud-aware, with ozone and haze modelled more carefully. But it is about 40 km, 5 days ahead, and every place counts against the shared daily limit. Not used.
- **ECCC** issues the UV index only as words in city forecasts ("UV index 3 or moderate"), with no grid. Not used.
- **Limits of the model's value:** the UV is at the model's smoothed ground, with no height levels (GFS's `DUVB` surface flux × 18.9 × 0.025 in Open-Meteo's code; clear sky from `CDUVB`). It knows nothing of real terrain or of snow reflection.
- **Corrected UV (Dec 13, 2026, `core/sun/correction.ts`).** The German weather service's structure: the model's value times separate factors (Staiger & Koepke 2005). Height: +10% per 1,000 m between the place and the model's ground (Schmucki & Philipona 2002, 10.7% per km clear sky in the Swiss Alps; WHO 10%), the model's ground being the app's terrain averaged over 13 km. Snow: up to +25% when all the ground within 10 km is white (22–26% at Hoher Sonnblick). Not counted: trees over the snow, old snow, ridge shade.
- **Snow depth** (`snow_depth`, m) is in the map files of HRDPS (2.5 km, 48 h), RDPS, GDPS, GFS and ECMWF IFS (checked Dec 13, 2026). One value per cell, for the cell's average height. The app reads HRDPS for its two days, then GFS, at noon of each day, and turns the cells within about 20 km into a local snow line (the height that best splits white cells from bare ones); the real terrain above it counts as white. Fewer reads than the point service, and that service's daily limit is not spent. The white ground on the 3D map has a line of its own since Dec 24, 2026: the same cells within 25 km, together with the stations nearby that measure snow (`core/snow/snow-line.ts`).
- **Sun and moon** (rise, set, civil twilight, phase): worked out on the phone (`core/sun/astro.ts`; Meeus's low-precision formulas, as in the SunCalc library). No source, works offline. For a flat horizon.

### Weather alerts

ECCC alerts come as GeoJSON from the [weather-alerts collection](https://api.weather.gc.ca/collections/weather-alerts) and as a map layer. The [GeoMet 3.0 release](https://comm.collab.science.gc.ca/mailman3/hyperkitty/list/dd_info@comm.collab.science.gc.ca/2026/2/) replaced the old `ALERTS` layer with `Current-Alerts`. Fetch on open, cache, show the fetch time.

Checked Nov 17, 2026 (used by `adapters/eccc-alerts/`):

- **Request.** `https://api.weather.gc.ca/collections/weather-alerts/items?f=json&skipGeometry=true&limit=100&bbox=w,s,e,n` (pygeoapi 0.20.0). A box 0.0002° wide around the pin works as a point query: it returns only the areas whose polygons contain the point (a point in the City of Lethbridge returned the city, not the county around it). Without `skipGeometry` the polygons make answers large; whole-country requests were cut off through this session's proxy. The answer is a few kB.
- **CORS.** `Access-Control-Allow-Origin: *`, so the app asks directly. No key.
- **Shape.** One GeoJSON feature per alert per area. `id` is `<alert>_<area>`. Fields used: `alert_type` (warning, watch, advisory, statement), `alert_name_en` ("snowfall warning"), `feature_name_en` (area name), `risk_colour_en` (yellow, orange, red; null for statements), `publication_datetime`, `expiration_datetime`, `status_en` (seen: issued, continued), `province`, `alert_text_en` (the full message, shown word for word since Dec 25, 2026). Also present, not shown: `confidence_en`, `impact_en`, `validity_datetime`, `event_end_datetime`, French versions. Queryables include `province` and `alert_type`.
- **No link field.** Each row links to ECCC's own page for the pin's point, `https://weather.gc.ca/en/location/index.html?coords=49.900,-123.200`: the forecast there, under the alerts in force. Opened Dec 25, 2026 for points around Squamish, where it carried the same statement as the API. The provincial page used before (`warnings/index_e.html?prov=bc`) now answers 404.
- **Colours.** ECCC has colour-coded warnings, watches and advisories since Nov 26, 2025 (yellow, orange, red by impact and confidence); statements have no colour. The hex values come from the legend of ECCC's own `Current-Alerts` map layer (GeoMet GetLegendGraphic): warnings and advisories red `#DA3333`, orange `#FF9500`, yellow `#FFFF00`; watches the lighter `#EB9898`, `#FDC87F`, `#FDFD7F`; statements grey `#DBDBDB`. canada.ca's page on the colours could not be opened from this session.
- **On Nov 17, 2026** there were 119 alert-areas in Canada (Alberta snowfall warnings and statements, a Yukon blizzard warning), none in BC. The test answers saved in `adapters/eccc-alerts/fixtures/` are real ones from Lethbridge, Calgary and the North Shore (empty).
- **Licence.** Open Government Licence – Canada, attribution to ECCC.

Checked Dec 30, 2026 (used by `adapters/nws-alerts/`), the US National Weather Service:

- **Request.** `https://api.weather.gov/alerts/active?point=lat,lon`: GeoJSON, one feature per alert in force at the point. No key, CORS `*`. A point outside the US answers HTTP 400, "out of bounds".
- **Shape.** `event` ("Winter Storm Warning"), `areaDesc`, `sent`, `expires` (when this message runs out) and `ends` (when the event does; null for statements), `messageType` (Alert, Update, Cancel), `description` and `instruction`: the full message, its lines broken every 69 letters, which the app joins back into paragraphs. `references` lists every earlier version and makes most of the answer.
- **Link.** `https://forecast.weather.gov/MapClick.php?lat=…&lon=…`, the service's page for the point. Not opened from the build machine.
- **Colours.** None in the answer. The service's map has one for each kind of alert, on a page the build machine may not open, so none is shown.
- **Licence.** US government work, public domain.

### Water

| Need | Source | Notes |
| --- | --- | --- |
| River level and flow | [ECCC real-time hydrometric data](https://api.meteo.gc.ca/collections/?lang=en) | Over 2,100 stations, last 30 days, same OGC API |
| Tides | [CHS water-level API](https://tides.gc.ca/en/web-services-offered-canadian-hydrographic-service) | Predictions, observations and forecasts at more than 700 stations. The measured levels are in the app since Dec 26, 2026 (`adapters/chs-gauges`) |
| Tidal currents | Same API | Thin: [one analysis](https://runkelcorey.github.io/posts/2025-08-09-canadian-tidal-data/index.html) found fewer than 10 stations nationally |
| Marine wind and waves | Built: the Waves layer, above | |

### Hazards and access

| Need | Source | Notes |
| --- | --- | --- |
| Evacuation orders and alerts | [BC dataset](https://open.canada.ca/data/en/dataset/7efd46d0-b5d3-4dff-af80-d376c42aec33) | Active areas from local governments and First Nations, ArcGIS REST and KML; [reference only](https://wildfiresituation.nrs.gov.bc.ca) |
| Fire bans | BC Wildfire map layer | [Provincial prohibition boundaries, updated daily](https://www2.gov.bc.ca/gov/content/safety/wildfire-status/about-bcws/disclaimer); no municipal bans; no downloadable dataset confirmed |
| Highway closures and events | [DriveBC Open511 API](https://api.open511.gov.bc.ca/help) | Provincial highway events, no key, BC licence; 50 events by default |
| Highway webcams | [BC HighwayCams](https://catalogue.data.gov.bc.ca/dataset/bc-highway-cams) | In the app since Dec 22, 2026 (`adapters/drivebc-cameras/`): 1,045 views at 487 places, Open Government Licence – BC, list read by the app (CORS `*`), pictures from www.drivebc.ca |
| Ski resort cameras | Each resort's camera page | In the app since Dec 22, 2026 (`adapters/resort-cameras/`): 16 BC resorts and 4 in Alberta (Lake Louise, Banff Sunshine, Nakiska, Castle Mountain), stills from the resorts' pages and video services, checked that day. Not open data: shown from the resort's address, never stored, credited and linked. Places are approximate (the lodge, lift or peak a camera is named for). Seymour's and Cypress's are YouTube's live stills: a restarted stream needs its new id. Not in: Apex (refuses the check), Whitewater, Hudson Bay Mountain, Shames, Norquay (its pictures stood still), Marmot Basin (shows none) |
| Cameras outside BC | The camera helper, `tools/cameras/relay.mjs` | In the app since Dec 22, 2026 (`adapters/camera-relay/`): about 19,100 places. See "Cameras outside BC" below |
| Hotspots and fires outside BC | CWFIS | Last-24-hour hotspots as a feature layer |
| Park and trail closures | [BC Parks advisories](https://bcparks.ca/active-advisories/); [Recreation Sites and Trails alerts](https://www2.gov.bc.ca/gov/content/sports-culture/recreation/camping-hiking/sites-trails/alerts) | Advisories endpoint likely but not confirmed; rec-sites alerts are a web page only |

**Cameras outside BC** (Dec 22, 2026, Kaden: "They should cover the same area as weather stations. Find all the cameras you can that are available!"). The station helper's GitHub job copies each source's list of cameras once a day to the branch `station-data`, in 5° cells; each picture loads from its source when it is opened, and is never copied or stored. A source that fails keeps its last list. All of these gave current pictures without a key that day:

| Source | Places | What it says about use |
| --- | --- | --- |
| Caltrans, California highways | 3,285 | "There is no charge for the use of this data" |
| ALERTCalifornia, fire-watch cameras on peaks | 768 | Public use with the credit "ALERTCalifornia \| UC San Diego", its bar left on the picture; places from Cal OES's public layer |
| WSDOT, Washington highways | 1,423 | Public layer "for low volume use": read once a day for everyone |
| ODOT TripCheck, Oregon highways | 1,047 | © ODOT; Oregon Emergency Management's public layer |
| Iowa DOT | 761 | CC BY 4.0 |
| TRIMARC, Kentucky | 238 | Kentucky Transportation Cabinet's public layer, no warranty |
| Louisiana DOTD | 324 | Public layer of the state's emergency office |
| Florida, FL511 | 3,607 | Public layer of the Division of Emergency Management |
| Lake County, Illinois | 478 | CC BY-SA 2.0 (Illinois DOT's layer) |
| King County, Washington | 92 | The county's public layer |
| City of Austin | 616 | City open data, for information only |
| City of Toronto | 334 | Open Government Licence – Toronto |
| City of Calgary | 219 | Open Government Licence – City of Calgary |
| USGS river cameras | 849 | Public domain; only those with a picture from the past two days |
| NOAA buoy cameras | 53 | Public domain |
| US national parks' air quality cameras | 22 | Public domain |
| foto-webcam.eu, the Alps | 310 | A tap on the picture must open the camera's page, the source named and linked, nothing cut or stretched |
| Webcams de México | 13 | No terms found, not open data: treated like the resorts. Most of its 93 cameras have stood still for months; places are approximate |

Added the same evening (Kaden: "I want all of Canadas cameras … Also ideally I get Kyrgyzstan, Japan, and alps"):

| Source | Places | What it says about use |
| --- | --- | --- |
| Saskatchewan Highway Hotline | 55 | Public layer of the Hotline and Esri Canada |
| Nova Scotia highways | 51 | Crown copyright. Its page names no places: they come from the road weather stations of the same names, and nine stand at the village or bridge they are named for. Weavers Mountain is left out |
| City of Vancouver | 221 | Open Government Licence – Vancouver |
| feratel, the Alps and beyond | about 900 | CC0 on South Tyrol's Open Data Hub. Its pictures carry a play button, so a tap opens feratel's page of that camera. A camera showing "no current picture" is left out that day |
| Dolomites and the Brenner motorway | about 90 | CC0 on the same hub (Dolomiti Superski, Autobrennero, IDM); the hub's cameras without a CC0 licence are left out |
| Slovenian Environment Agency (ARSO) | 4 to 7 | Reuse with the source named. It has no list: these are the ones its pages show |
| Kyrgyzstan, kg.camera | 21 | "Only possible with the indication of the copyright holder - LLC "Elkat" and a link to this page" |
| Japan Meteorological Agency, volcanoes | 74 | Public Data License 1.0, with the credit 出典：気象庁ホームページ. Places from its list of observation points; 19 that it lacks stand at the summit, pass or crater they are named for, and 15 are left out |
| Japan's road ministry (MLIT), national highways | 1,915 | Public Data License 1.0, with the credit 出典：国土交通省ウェブサイト; its pages open in a new window |

Added later that evening, when Kaden asked for a way without signing up: Esri Canada keeps public copies of the provinces' 511 lists. Ontario (979 pictures, Open Government Licence – Ontario; one view for each camera, where the province has up to three), Alberta (about 265 without Calgary's own; free to reproduce for personal and non-commercial use), Manitoba (47), New Brunswick (58) and Yukon (19). The pictures load from each province's own address.

Waiting for a key: Newfoundland and Labrador only. Its 511 service gives its list only with a free key, kept as this repository's secret `KEY_511_NL`; the helper passes it over without one, and never writes a key out.

Not in: PEI (no page for a key was found); Alaska, Idaho, New York, Wisconsin, Georgia and Nevada (a free key each); Quebec (its pictures refuse automated checks); Canada's airport cameras (NAV CANADA: personal use only, all rights reserved); the French Alps' roads (no open list was found; a few of feratel's stand there); Japan's river cameras and Hokkaido's own road site (refuse requests); Windy's webcams (their addresses last ten minutes and need a server); Ottawa (needs a registered key, and asks that apps load its pictures through their own server); the FAA's airport cameras (need its permission); Maryland and Delaware (video only). Many cities' and states' lists were not found or had no pictures.

## Trails and touring routes

### Hiking trails

OpenStreetMap is the only source both open and broad, and it is the same raw material AllTrails starts from. What cannot be had openly is the curated layer on top: reviews, photos, popularity and descriptions.

| Rank | Source | What you get | Catches |
| --- | --- | --- | --- |
| 1 | [OpenStreetMap](https://wiki.openstreetmap.org/wiki/Hiking) | Paths, tracks, `route=hiking` relations, difficulty tags ([sac_scale](https://wiki.openstreetmap.org/wiki/Key:sac_scale), trail_visibility); ODbL with attribution; Overpass or a one-off regional extract | Quality varies; BC coverage of named routes and difficulty needs checking |
| 2 | BC government open data | [Recreation Sites and Trails BC trail lines](https://app.geo.ca/en-ca/map-browser/record/7fcb21f7-e51c-4342-a5e1-445a6c42128e), the BC Parks API, regional park trail sets | Authoritative but uneven, few attributes |
| 3 | Kaden's own GPX files | Trusted routes from Garmin, Strava or friends | Manual |
| 4 | [Trailforks](https://www.trailforks.com/about/api) | Large community database | API by approval; not usually granted to individuals |
| 5 | AllTrails | The experience to match | No public API; terms restrict automated access; a scraping project was [shut down at its request](https://mcpservers.org/servers/srinath1510/alltrails_mcp_server) in January 2026. Do not build on it |

Used since Dec 25, 2026 for the hikes in Find (`tools/hikes/`): OpenStreetMap for all of Canada (Geofabrik's daily file, ODbL), and the trails that these publish as open data, all without a key: Parks Canada (504), Sépaq (360, CC BY 4.0), Recreation Sites and Trails BC (480), the Ontario Trail Network (5,646), Alberta (652), the National Capital Commission (153) and Manitoba (60). Counts are named trails for walking, read Dec 25. Parks Canada's web pages gave the published distance, climb and rating of 610 hikes, kept as facts with a link (`tools/hikes/published/`). BC's trailhead dataset is "Access Only", so it is not used.

AllTrails [documents](https://support.alltrails.com/hc/en-us/articles/360019246411) building its trail segments from OpenStreetMap ways pulled through Overpass, so the geometry gap is small.

| AllTrails-style feature | How it gets built |
| --- | --- |
| Trails near the map view | OSM route relations and named paths in the saved region |
| Distance, gain, profile, time | Computed on the device |
| Difficulty | Distance, gain and steepest grade, plus `sac_scale` where tagged |
| Conditions | The app's own layers sampled at the trailhead and high point |
| Downloadable route | Waymarked Trails serves a GPX per OSM route relation (seen in a listing; not checked) |
| Reviews, photos, popularity | Not available openly |

Parks Canada and Alberta Crown land trails are under extra map layers.

### Ski touring routes

There is no open AllTrails for ski touring in BC. Start by drawing your own lines and let terrain analysis do the work.

| Rank | Source | What it gives | Catches |
| --- | --- | --- | --- |
| 1 | Draw your own, or import GPX | Lines from guidebooks, friends, past tracks | Manual |
| 2 | [Avalanche Canada ATES areas](https://avalanche.ca/news/maps-of-ates-rated-regions-available-for-download) | Rated zones with access trails and decision points | Zones, not routes; one KMZ per area |
| 3 | [OpenStreetMap ski-tour tags](https://wiki.openstreetmap.org/wiki/Tag:piste:type%3Dskitour) | Mapped ascent routes, shown on OpenSkiMap | [Limited coverage](https://community.openstreetmap.org/t/ski-routes-import/138798), mostly the Alps; stale data is risky |
| 4 | [Parks Canada ATES trip ratings](https://parks.canada.ca/pn-np/mtn/securiteenmontagne-mountainsafety/avalanche/echelle-ratings) | Ratings for guidebook trips in the mountain parks | A list, not map lines |
| 5 | Trailforks | Community backcountry lines | Same API barrier |
| 6 | Commercial apps, reference only | [onX Backcountry](https://onxmaps.com/backcountry/blog/fatmap-alternative), [OUTMAP](https://www.outmap.pro/blog/fatmap-replacement), CalTopo | No APIs; interface ideas only |

For any drawn line the app can report slope angle on and near the route, aspects crossed, elevation bands against the day's danger ratings, the ATES zone where one exists, freezing level against the route's elevations, and ridge-top wind.

### Limits of slope-angle shading

- **Terrain data sets the accuracy.** A Colorado accident report, [quoted here](https://www.skitalk.com/threads/avalanche-litigation-and-the-caic.22049/), cites errors of about plus or minus 4 degrees for one 10 m cell.

- **BC open terrain is mostly 30 m**, so short steep rolls under-read. Use lidar where it exists and print the resolution on the layer.

- **Shading shows start zones, not runouts**, as [CalTopo's author notes](https://blog.caltopo.com/2012/02/09/avalanche-slope-analysis/).

- **Snow changes the slope.** Loaded lee slopes are steeper than the bare ground measured.

## Licences and terms

Most sources only ask for attribution. The ones below carry extra terms; record each source's terms next to its adapter in code. None of this is legal advice.

| Source | Terms that matter |
| --- | --- |
| Open-Meteo | Free for non-commercial use within the rate limits; CC BY 4.0 attribution; no uptime guarantee |
| ECCC GeoMet and Datamart | Free and anonymous with attribution; no bulk retrieval of WMS tiles |
| ECMWF open data | CC BY 4.0 since 1 Oct 2025 |
| NOAA NCEP models (HRRR, RRFS, GFS) | US government work, public domain; credited "Forecast data from NOAA/NCEP" |
| DWD models (ICON-D2, ICON-EU, ICON) | CC BY 4.0; credited "Source: Deutscher Wetterdienst (DWD)" |
| Open-Meteo weather-map-layer | GPL-2.0: sharing the app may oblige sharing its source |
| WeatherLayers GL; maplibre-gl-wind | MPL-2.0; MIT |
| OpenStreetMap | ODbL with attribution |
| ESA WorldCover (tree cover for the avalanche bands) | CC BY 4.0: credit "© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium" |
| OpenSkiMap (ski runs, lifts and resorts) | OpenStreetMap data, ODbL: credit OpenStreetMap contributors. OpenSkiMap is credited too, as the gatherer |
| EOX Sentinel-2 cloudless (satellite picture) | CC BY-NC-SA 4.0: non-commercial and share-alike. Credit "Contains modified Copernicus Sentinel data 2025, Sentinel-2 cloudless by EOX IT Services GmbH". Fine for a personal app; matters if the app is ever shared or sold |
| Avalanche Canada API | Terms of Use and Data Sharing Policy not yet read; email before relying on it |
| ATES areas | No licence stated; website terms reserve reproduction. Used on Kaden's decision (personal, polite, attributed, as published) |
| Mountain Information Network | Undocumented, needs a key; ask first |
| CHS tides | Accepted by Kaden, Dec 26, 2026: never sold, not for navigation, its notice shown |
| CHS NONNA bathymetry | Non-navigational use only |
| BlueSky Canada | Attribution required; embedding their maps not allowed; experimental |
| CWFIS | Cite NRCan |
| SalishSeaCast | UBC copyright; read the licence text |
| BC Wildfire perimeters, evacuation orders | Stated as reference only |
| BC Geographical Names (place search) | Crown Copyright per its API spec; listed as Open Government Licence – BC (not confirmed this session) |
| Federal and BC open data (HRDEM, LidarBC, roads, trails, DriveBC, HighwayCams) | Open government licences |
| Trailforks | API by approval only |
| AllTrails | No public API; terms restrict automated access |
| Meteoblue, Windy | Paid business pricing; Windy's free tier is development-only with shuffled data |

Provincial data stops at the border, so Rockies trips need the Parks Canada and Alberta layers. Several sources are labelled experimental (BlueSky, HRDPS West, the port models); say so on the layer.

## Not yet checked

These came up in research but were not confirmed. Treat them as questions, not facts.

- Whether Open-Meteo's map files carry HRDPS as its own model, and whether partial reads work in a phone WebView

- Mapterhorn's exact BC coverage, and whether it already folds in LidarBC or HRDEM in Kaden's zones

- Real download sizes for the Sea to Sky and one Kootenay region

- Avalanche Canada's Terms of Use and Data Sharing Policy, and whether ATES data and offline bulletins are allowed

- OpenStreetMap coverage of hiking routes, difficulty tags and `piste:type=skitour` in BC

- Waymarked Trails GPX per route relation

- The BC Parks advisories endpoint

- A downloadable fire-ban dataset

- Public access to ECCC's CaLDAS snow analysis and to the DFO port current models

- CIOPS-West access route

- Regional and municipal park trail data

- Yukon and Alberta equivalents of the BC hazard layers

- Whether UBC's weather forecast team publishes open data

- A few BC government links rebuilt from shortened addresses

## Sources

This reference is condensed from Personal weather app: component research and rankings. Related: Weather app: project brief and Weather app: architecture and technical spec.

Pages read in full:

- [Open-Meteo pricing and free-tier terms](https://open-meteo.com/en/pricing)

- [Open-Meteo Ensemble API documentation](https://open-meteo.com/en/docs/ensemble-api)

- [Open-Meteo weather-map-layer](https://github.com/open-meteo/weather-map-layer)

- [Meteoblue API pricing](https://business.meteoblue.com/pricing)

- [Avalanche Canada: Getting the meteogram](https://avalanche.ca/blogs/gettingthemeteogram)

- [Avalanche Canada API documentation](https://avalanche.ca/api-docs)

- [AllTrails: how its OpenStreetMap-derived database is built](https://support.alltrails.com/hc/en-us/articles/360019246411)

Every other claim links inline to its page. Those were read as search excerpts, not in full, so check the page before relying on a number. Two pages could not be opened at all (Open-Meteo's open-data repository and Mapterhorn's source list), which is why HRDPS in the map files and Mapterhorn's BC coverage are still open.
