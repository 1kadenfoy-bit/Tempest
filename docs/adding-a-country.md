# Adding a country

What a country needs so that the app works there as it does in Canada: its
data, its 3D landscapes, its looks. Kaden, Dec 27, 2026: "You should make
instructions [of] everything to add to make it work the same way (data,
environmental 3d models, etc). That way when I ask to include a different
country we don't miss anything."

Go down the table. Each row is one thing the app shows. "Where" is what to
change; the last column is how the USA stands, as the worked example. A row is
done when it works there, or when what is missing and why is written here.

## How to go about it

1. **Outline.** The country in `core/sources/areas.ts` (corners by hand, good
   to about 20 km). Everything that asks "whose data has this place?" uses it.
   A service near a border should say itself whether a place is its own
   (`app/alerts/alerts.ts` asks both sides).
2. **Look for each source in this order:** the country's weather service and
   other official bodies; the neighbours' (Canada's models, radar and stations
   reach over the border); the world's.
3. **Check each source before using it** ("How a new source joins",
   `docs/sections/data.md`): terms, licence, whether a web page may read it
   (CORS), limits, whether a cloud session may reach it (Kaden allows new
   hosts). Three ways in, best first:
   - the app asks the server itself;
   - the station helper copies it every half hour (`tools/stations/`,
     `tools/rivers/`, on the branch `station-data`), for a server that lets no
     web page read it, or an answer too large for a phone;
   - a file built once (`tools/`), for what does not change.
4. **An adapter** per source with its `source` card, listed in
   `app/data/catalogue.ts` and `app/sources/credits.ts`.
5. **Safety data as issued**: alerts, avalanche, fires, air quality index. In
   the service's own words, scale and colours, never turned into Canada's.
6. **Search the code for Canada's names** once the rows are done, for sentences
   that would now be wrong:
   `grep -rnE "Canada|\bBC\b|ECCC" app layers core --include=*.ts`.
7. **Look at it** in five places there: a coast, a range, a plain, a city, the
   far corner; in each season; on every layer. Then tell Kaden what is weak.

Merge one row at a time.

## The list

| What | In Canada | Where | USA |
| --- | --- | --- | --- |
| **Weather models** (temperature, wind, precipitation, clouds) | HRDPS 2.5 km, RDPS, GDPS | a chain in `adapters/openmeteo-maps/catalogue.ts` | Done: HRRR 3 km, RRFS, GFS. HRDPS leads near the border. Alaska has only RDPS (10 km) and Hawaii GDPS (15 km) |
| **Rain already measured** (the time line's past) | ECCC's HRDPA | `adapters/eccc-geomet/hrdpa.ts`; `app/data/forecast.ts` picks by country | Done but for Hawaii: the river forecast centres' daily totals (`adapters/nws-rfc-precip/`) |
| **Radar** | ECCC's composite | `adapters/eccc-radar/` | Done: the same composite holds the US radars |
| **Weather stations** | ECCC and about 25 networks | `adapters/`, `tools/stations/`, `app/stations/networks.ts` | Done: National Weather Service, SNOTEL, NOAA's industry and home stations, airports |
| **Weather alerts** | ECCC | `SERVICES` in `app/alerts/alerts.ts` | Done Dec 30: National Weather Service. Its own colour for each kind of alert is not shown |
| **Smoke and fine particles** | ECCC RAQDPS 10 km | `app/air/air.ts` | Done Dec 30: the same model, except the south tips of Texas and Florida, and Hawaii (the world's 40 km model there) |
| **Air quality index** | AQHI | `adapters/eccc-aqhi/`, `adapters/airnow-aqi/`, `tools/air/`, `layers/air-quality/` | Done Dec 30: AirNow's AQI, with its own scale and words |
| **Wildfires** | BC only | one adapter each, listed in `app/air/fire-services.ts` | Done: the interagency list (`adapters/nifc-wildfire/`) |
| **Avalanche forecasts** | Avalanche Canada | `app/avalanche/`, `adapters/avalanche-org/` | Done: the US centres |
| **Avalanche bands** (where the trees stop) | measured from tree cover | `tools/build-treeline.mjs` | Done in the US centres' zones |
| **Avalanche terrain ratings, field reports, incidents** | Avalanche Canada | `adapters/avalanche-canada/` | None found that is open for the whole country |
| **Snow depth now** | ECCC's analysis | `adapters/eccc-geomet/caldas.ts`, `app/snow/start.ts` picks by country | Done for the lower 48 states: SNODAS once a day, cut up by the station helper (`tools/snow/`, `adapters/nohrsc-snow/`). Alaska and Hawaii: the forecast's own depth, corrected by stations |
| **Snow by the hour, cornices** | worked out | `core/snow/` | Works, from the US models. Its limits are tuned on BC |
| **Rivers: gauges** | Water Survey of Canada | `adapters/eccc-hydrometric/`, `adapters/usgs-rivers/`, `tools/rivers/`, `app/rivers/` | Done: 8,304 gauges of the US Geological Survey (`tools/rivers/usa.mjs`), their past three days copied by the station helper (`relay-us.mjs`) |
| **Rivers: lines** | BC's atlas; OpenStreetMap elsewhere | `tools/rivers/lines.mjs`, `canada.mjs` | Done: OpenStreetMap's, with `canada.mjs --us` |
| **Rivers: forecast** | BC only | `adapters/bc-river-forecast/`, `adapters/nws-rivers/` | Done where the National Weather Service issues one: up to 4,355 gauges, many of them only in high water |
| **Rivers: flow between gauges** | BC's survey; GEOGLOWS's river system elsewhere | `core/rivers/flow.ts`, `tools/rivers/reach-net.mjs`, `hide.mjs` | Done (Dec 31, 2026), with `canada.mjs`. For another country, run `hide.mjs` on its own gauges' past: it says whether the likely range is wide enough there (`wideAt`) |
| **Rivers: rapids** | BC only | `tools/rivers/rapids-us.mjs`, `rapidsOf` in `lib.mjs` | Done (Dec 31, 2026): where they are, some names, few classes. The rest of Canada has none yet |
| **Tides** | 5,690 stations of the world | `adapters/tide-stations/`, gauges in `app/stations/networks.ts` | Done, with NOAA's measured gauges |
| **Currents** | ECCC's coastal models | `app/tide/currents.ts` | The world's 8 km model; ECCC's near the border |
| **Waves** | ECCC 2.5 km; world 8 km; lakes worked out | `adapters/eccc-geomet/waves.ts`, `app/waves/` | Works: ECCC's on the Great Lakes and near the border, the world's elsewhere |
| **Sun and UV** | world | nothing to do | Done |
| **3D landscapes: what covers the ground** | 2020 Land Cover of Canada, 30 m | `adapters/nrcan-landcover/`, put in Canada's classes and joined in `app/map/land-cover.ts` | Done: the National Land Cover Database, read from its own map server (`adapters/mrlc-landcover/`) |
| **3D landscapes: which landscape a place is** | seven, from the world's ecoregions | `tools/build-landscapes.mjs`, `core/landscape/regions.ts` | Done, with four Canada lacks: desert, chaparral, the warm south, Hawaii |
| **3D landscapes: plants, colours, season dates** | drawn for each | `core/landscape/plants.ts`, `app/map/landscape-colours.ts`, `render/effects/plant-models.ts` | Done: saguaros, palms and corn added. Plants of a part of a landscape: `localAt` |
| **Snow on the ground, treeline** | models and stations | `core/snow/snow-line.ts`, `core/elevation/bands.ts` | Done: the treeline climbs toward the south (`usTreeline`), for the landscapes, the weather cards, snow and cornices. |
| **3D buildings, base map, terrain, satellite picture** | world | nothing to do | Done |
| **Fine terrain** (lidar) | where it was flown | `app/map/coverage.ts` reads it by itself | Done: most of the US |
| **Hikes in Find** | 21,042 | Canada: `.github/workflows/trail-source.yml`, `hikes.yml`; another country as the US: `hikes-us.yml`, `tools/hikes/states.mjs`, a folder of its own read by `app/routes/hike-loader.ts` | Built from the map, a group of states to a machine. No park's own list is read yet, only the best known permit hikes are named with their rules (`core/routes/permits.ts`, by hand), and the rest where the map itself says a permit is needed |
| **Place search** | world, and BC's own names | `app/search/search.ts` | Done with the world's list |
| **Ski resorts** | world | nothing to do | Done |
| **Cameras** | roads, resorts, parks | `tools/cameras/`, `adapters/camera-relay/` | Done for 10 states, the national parks and California's fire cameras |
| **Glaciers** | world, finer in BC | `app/map/osm-glaciers.ts` | Done with the world's |
| **Offline** | saved areas; the base map's own files are BC's | `tools/regions.json`, `app/offline/` | The weather can be saved; the base map cannot, by choice (Kaden, Dec 31, 2026: "Leave it out"): the site has a 1 GB limit, and the western states alone take 1 GB or more |
| **Words and links** | Canada's bodies named in cards, notes, "How it's calculated" | each layer's `index.ts` and `method.ts` | With each row |
| **Units** | metric | `core/units/` | Same as in Canada: Kaden's settings, not the country's |
| **Tests** | each area's | `e2e/`, a pin there on recorded weather | With each row |

## What the USA taught

- Land cover: look first for a map server that draws the classes in their legend
  colours and answers any page (a WMS). It saves hosting gigabytes, and it is
  quick zoomed out too. Class names differ: a wooded wetland is bog in the north
  and tall forest in the south.
- A landscape's rule that holds in BC can be about its latitude: the height where
  the dry hills turn to fir, and the treeline, both climb toward the south.
- An official list can hold rows nobody closed: most of the US wildfire list is
  small fires months old. Read a whole day's answer before choosing what to ask.
- The US Geological Survey answers some hundreds of requests, then refuses for
  a while: the gauges' records take hours to fetch. Keep the cache folder, and
  start the script again where it stopped.
- The whole site may hold 1 GB, and BC's base map is 680 MB of it. The US's
  rivers took 30 MB and its hikes about 85: another country of that size does
  not fit until the base map is made smaller or kept elsewhere.
- Look at the new landscapes in the app, in summer and in winter: Florida first
  came out with bare trees and red bushes in December.
- The National Weather Service answers "out of bounds" for a place outside the
  US, so it settles the border itself. Our outlines are too rough to be trusted
  with "no alerts here".
- An answer from one service does not mean another's silence is "none": where
  one could not be reached, the panel says so.
