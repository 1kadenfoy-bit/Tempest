# The world's weather models: who runs them, their limits, and whether going to them directly would help (Dec 10, 2026)

Written for Kaden's question: "if we used individual model sources, could that be
part of the solution for the wind?" Checked against each source's own pages where
the search reached them, Dec 10, 2026. **Not checked** means the page could not be
read or says nothing; treat it as unknown, not as "no limit". Reference only: no
decision has been made.

## The short answer

**Yes, it could be half the fix for wind, but the half that matters most is in the app.**

- The wind test fails because the forecast **point service** (Open-Meteo's "give me
  these spots" service) turns part of a zoomed-out wind request away, and the app
  then shows "not available" and never asks again. Fix 7 on the speed list is the
  second half: try again by itself.
- The point service's limit is **Open-Meteo's own**, not the models': 600 calls a
  minute, 5,000 an hour, 10,000 a day, counted per internet address (and a call
  with many spots or variables counts as several). One new map view costs about
  120 to 190 of them, so roughly 60 to 80 fresh views a day.
- **Every model the app uses is already available without that limit**: Open-Meteo
  also publishes each model's full grids as **map files** on Amazon's open-data
  storage, which have no request limit. The weather colours already come from
  them. The air at height for temperature and wind comes from the point service
  first, only because it is quicker (a few small answers instead of many file
  pieces).
- So for the limit, going to each model's maker is **no better than the map files
  we already read**. It helps in two other ways: models Open-Meteo does not carry,
  and finer versions of some models (HRDPS West at 1 km, ECMWF at 9 km).
- For **BC wind specifically**, the one direct source a phone can read today is
  **ECCC's GeoMet** (the same service the app already uses for air quality and
  radar): free, anonymous, readable from a browser, and ECCC only asks you to get
  in touch above **86,400 requests a day** (about one a second). Roughly 50
  requests make one view's wind (about 14 heights × 3 to 4 variables), so about
  **1,500 views a day against today's 60 to 80: some 20 times more**. Not checked:
  whether GeoMet serves HRDPS at all 14 heights the app needs.

## Today's setup, for comparison

| Route | Limit | What the app gets from it |
| --- | --- | --- |
| Open-Meteo point service (`api.open-meteo.com`) | 600 a minute, 5,000 an hour, 10,000 a day per address; non-commercial only | The pin's forecast; the air at height for the map's temperature, wind and rain/snow (first choice) |
| Open-Meteo map files (`openmeteo.s3.amazonaws.com`) | None (Amazon open data) | The weather colours; the air at height when the point service refuses |
| ECCC GeoMet (`geo.weather.gc.ca`) | Contact ECCC above 86,400 a day | Radar, air quality (RAQDPS) |

The app reads 10 models: HRDPS, RDPS, GDPS (Canada), HRRR, RRFS, GFS (US), ICON-D2,
ICON-EU, ICON (Germany), ECMWF IFS (Europe).

**"Better than today?"** below means: would reading this model from its maker give
more requests, finer detail, or a model the app cannot get now. **Browser** means a
phone web page can read it directly (the source allows it, CORS); without that the
app would need a server of its own, which the app's rules forbid (no backend).

## Global models

| Model | Run by | Detail | Direct from the maker | The maker's limit | Browser | In the app now | Better than today? |
| --- | --- | --- | --- | --- | --- | --- | --- |
| IFS HRES | ECMWF (Europe's centre, 35 countries) | 9 km | data.ecmwf.int, mirrored on Amazon, Azure, Google. Open CC BY 4.0 since Oct 1, 2025. 0.25° (~25 km) in real time; 0.1° (~9 km) free with a 2-hour delay (2026) | No per-person limit; 500 to 2,000 connections at once, shared by everyone | Not checked | Yes (map files) | **Detail, maybe**: the 9 km version if the map files carry less. Limit: no gain |
| AIFS (AI model) | ECMWF | 0.25° | The same portal | The same | Not checked | No | A second ECMWF opinion; coarse for mountains |
| GFS | NOAA (US) | 13 km (0.25° files) | NOMADS server; copies on Amazon, Google, Azure | NOMADS: 120 requests a minute per address. Amazon copies: none published | Not checked | Yes (map files) | No |
| GDPS | ECCC (Canada) | 15 km | Datamart (files), GeoMet (map service) | Contact ECCC above 86,400 a day; Datamart wants systematic downloads by subscription (AMQPS) | GeoMet yes; Datamart no | Yes (map files) | No (the map files have it) |
| ICON | DWD (Germany) | 13 km | opendata.dwd.de, free, no registration | None published | Not checked | Yes (map files) | No |
| UM Global | UK Met Office | 10 km | Weather DataHub | Free plan **1 GB a month**; paid beyond | Not checked | No | **Worse**: 1 GB is a few views |
| ARPEGE | Météo-France | ~10 km over Europe, coarser elsewhere | Météo-France API portal (free, token) and data.gouv.fr files | Not published (a 50 a minute figure circulates; not confirmed) | Not checked | No | A model the app lacks; little use over BC |
| GSM | JMA (Japan) | ~20 km | Files exist (GRIB2); JMA's free terms for overseas use not confirmed | Not checked | Not checked | No | Unknown |
| KIM / GDPS | KMA (Korea) | ~10 to 12 km | KMA API Hub, with a key | Not published | Not checked | No | Unknown |
| CMA-GFS (GRAPES) | CMA (China) | ~25 km | Not found openly | Not checked | Not checked | No | Unlikely |
| ACCESS-G | Bureau of Meteorology (Australia) | ~12 km | Registered users by FTP | Licence not confirmed | Not checked | No | Unlikely |
| NAVGEM | US Navy (FNMOC) | ~19 km | Not checked | Not checked | Not checked | No | Unknown |
| NCUM | NCMRWF (India) | ~12 km | Not checked | Not checked | Not checked | No | Unknown |
| BAM | CPTEC/INPE (Brazil) | ~20 km | Not checked | Not checked | Not checked | No | Unknown |

AI models from companies (Google's WeatherNext, Microsoft's Aurora, Huawei's
Pangu) have no free live feed a web app could read; not checked further.

## North America (the models over BC)

| Model | Run by | Detail | Direct from the maker | The maker's limit | Browser | In the app now | Better than today? |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **HRDPS** | ECCC | 2.5 km, 48 h | Datamart (files), GeoMet (map service, also WCS numbers) | Contact ECCC above 86,400 a day | GeoMet yes | Yes (map files; air at height from the point service first) | **Yes for the limit, against the point service**: about 20 × more views a day through GeoMet (if it has the heights). No gain against the map files |
| HRDPS West (experimental) | ECCC | **1 km** over BC | Datamart test server only | As above; a test server | No (Datamart) | No | **Finer detail**, but a test server and no browser access |
| RDPS | ECCC | 10 km | Datamart, GeoMet | As HRDPS | GeoMet yes | Yes | As HRDPS |
| HRRR | NOAA | 3 km, US (reaches southern BC) | NOMADS; Amazon copy (`noaa-hrrr-bdp-pds`, no account needed) | NOMADS 120 a minute; Amazon none published | Not checked | Yes (map files) | No |
| RRFS | NOAA | 3 km, North America | NOMADS; Amazon | As HRRR | Not checked | Yes (map files) | No |
| NAM | NOAA | 12 km (3 km nests) | NOMADS; Amazon | As HRRR | Not checked | No | No: being replaced by RRFS |
| RAP | NOAA | 13 km | NOMADS; Amazon | As HRRR | Not checked | No | No: coarser than HRRR |
| NBM (National Blend) | NOAA | 2.5 km, a blend of models | NOMADS; Amazon | As HRRR | Not checked | No | A blend, not a model; US-focused |

## Europe

| Model | Run by | Detail | Direct from the maker | The maker's limit | Browser | In the app now | Better than today? |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ICON-EU | DWD | 7 km | opendata.dwd.de | None published | Not checked | Yes (map files) | No |
| ICON-D2 | DWD | 2.2 km, Germany and the Alps | opendata.dwd.de | None published | Not checked | Yes (map files) | No |
| ICON-CH1 / CH2 | MeteoSwiss | **1 km** / 2.1 km, the Alps | Open since May 2025 (STAC API); only the last 24 hours kept | None published | Not checked | No | **Finer Alps detail** than ICON-D2 |
| AROME, AROME-HD | Météo-France | 2.5 km / **1.3 km**, France and the Alps | API portal (free, token), data.gouv.fr | Not published | Not checked | No | Finer Alps detail |
| UKV | UK Met Office | 2 km, UK | Weather DataHub | 1 GB a month free | Not checked | No | Worse (the limit) |
| MEPS (MetCoOp) | MET Norway, SMHI, FMI | 2.5 km, Scandinavia | MET Norway's servers | api.met.no: 20 requests a second per app; the file server not checked | Not checked | No | For Scandinavia only |
| HARMONIE DINI | DMI (Denmark) | ~2 km, Nordic area | STAC API, no key; last 48 hours | Fair use; its point service once capped at one request per 10 s | Not checked | No | For Denmark only |
| HARMONIE-AROME | KNMI (Netherlands) | 2.5 km | Open Data API, with a key | A rate limit and hourly quota per key; the shared anonymous key is shared by everyone | Not checked | No | For the Netherlands only |
| ICON-2I, AEMET HARMONIE | Italy, Spain | ~2 km | Not checked | Not checked | Not checked | No | Unknown |

## Asia and the Pacific

| Model | Run by | Detail | Direct from the maker | The maker's limit | Browser | In the app now | Better than today? |
| --- | --- | --- | --- | --- | --- | --- | --- |
| MSM | JMA | 5 km, Japan | Files exist; free overseas terms not confirmed | Not checked | Not checked | No | Unknown |
| LDPS | KMA | 1.5 km, Korea | KMA API Hub, with a key | Not published | Not checked | No | Unknown |
| ACCESS-C | Bureau of Meteorology | ~1.5 to 4 km, Australian cities | Registered users by FTP | Not confirmed | Not checked | No | Unlikely |

## Ensembles (many runs of one model, for "how sure")

GEFS (NOAA, Amazon copy), ECMWF ENS (open, 0.25°), GEPS and REPS (ECCC), ICON-EPS
(DWD), MOGREPS (Met Office, DataHub plan). The app uses none yet; open ones have
the same limits as their makers' other models.

## What this means for the app

1. **The limit is not the models'.** For every model the app reads, Open-Meteo's
   map files already give the same numbers with no request limit. Reading the
   air at height from them instead of the point service removes the limit
   completely, at the cost of more downloading per view; the speed test can
   measure that before anyone chooses it.
2. **For BC, ECCC's GeoMet is the one direct source worth a test.** It is
   readable from a phone, the app already reads air quality from it, and ECCC's
   threshold is about 20 times what the point service allows for our use. To
   check first: whether it has HRDPS at the 14 heights, and how fast a view comes.
3. **Finer models the app cannot get now** are the real gain of going direct:
   HRDPS West (1 km over BC, but a test server with no browser access),
   MeteoSwiss ICON-CH1 and Météo-France AROME-HD (about 1 km over the Alps), and
   ECMWF's 9 km.
4. **Any of these alone does not fix the wind test.** The app must also try a
   refused piece again by itself (fix 7), or the next refusal from any server
   gives the same "not available".
5. **Each new source costs work**: its own adapter (the "layers never see a
   provider" rule keeps that tidy), its own file format (GRIB2 for most;
   GeoMet can answer GeoTIFF, which the app already reads), and its own credits.
   Sources that need a key, a registration or a server of our own (Datamart,
   Met Office, Bureau of Meteorology) do not fit the no-backend rule.

## Sources

- [Open-Meteo terms (free limits, per IP)](https://open-meteo.com/en/terms), [pricing](https://open-meteo.com/en/pricing)
- [MSC Open Data usage policy (86,400 a day)](https://eccc-msc.github.io/open-data/usage-policy/readme_en), [HRDPS on the Datamart](https://eccc-msc.github.io/open-data/msc-data/nwp_hrdps/readme_hrdps-datamart_en), [HRDPS data](https://eccc-msc.github.io/open-data/msc-data/nwp_hrdps/readme_hrdps_en)
- [NOAA notice: 120 hits a minute on NOMADS](https://www.weather.gov/media/notification/pdf2/scn21-32nomad_changes.pdf), [HRRR on Amazon](https://registry.opendata.aws/noaa-hrrr-pds), [GFS on Amazon](https://registry.opendata.aws/noaa-gfs-bdp-pds)
- [ECMWF open data portal](https://data.ecmwf.int/), [ECMWF open data](https://ecmwf.int/en/forecasts/datasets/open-data), [9 km open data (2026)](https://www.ecmwf.int/en/about/media-centre/news/2026/9-km-free-and-open-data-offers-step-change-localised-forecasts), [fully open in 2025](https://www.ecmwf.int/node/29328)
- [DWD open data server](https://opendata.dwd.de/README.txt)
- [Met Office DataHub atmospheric pricing](https://datahub.metoffice.gov.uk/pricing/atmospheric)
- [Météo-France on data.gouv.fr](https://www.data.gouv.fr/organizations/meteo-france/dataservices)
- [MeteoSwiss open data](https://www.meteoswiss.admin.ch/services-and-publications/service/open-data.html), [ICON-CH1/2 documentation](https://opendatadocs.meteoswiss.ch/e-forecast-data/e2-e3-numerical-weather-forecasting-model)
- [MET Norway terms of service](https://api.met.no/doc/TermsOfService)
- [DMI open data authentication](https://www.dmi.dk/friedata/dokumentation/authentication), [DMI forecast data](https://www.dmi.dk/friedata/dokumentation/forecast-data)
- [KNMI fair use policy](https://developer.dataplatform.knmi.nl/fair-use), [KNMI FAQ](https://developer.dataplatform.knmi.nl/faq)
- [JMA GSM format](https://www.data.jma.go.jp/add/suishin/catalogue/format/FcdNwpGrbGsmRjp_format.pdf)
- [Bureau of Meteorology ACCESS NWP data](https://www.bom.gov.au/nwp/doc/access/NWPData.shtml), [ACCESS-C user guide](https://www.bom.gov.au/catalogue/Bureau_of_Meteorology_ACCESS-C_user_guide.pdf)
- [KMA on Open-Meteo](https://open-meteo.com/en/docs/kma-api), [KMA data portal](https://data.kma.go.kr/resources/html/en/aowdp.html)
