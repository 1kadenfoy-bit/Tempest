# Kaden's rules: Data

How Kaden wants this section to behave and look, in his words where possible.
The Data chat keeps this list up to date (`docs/sections/README.md`). One rule per
line, numbered, with the date. When he changes his mind, the rule is edited and
the old wording moves to "Changed".

## Asking the servers

1. The app uses its share of the weather and safety servers freely for speed, but never spams them: most data changes at known times (a model's new run every few hours, radar every 6 minutes, avalanche bulletins once a day), so it asks again only when something new could be there, and uses what it already has in between. The tests must be polite: together they stay well under each server's free limits. The current Open-Meteo setup works for normal use and stays as it is. A check before every merge makes sure of both. (Dec 10, 2026)

3. When the forecast service briefly refuses (busy), a dropped pin reads only the quick part from the map files (the next 48 hours of rain and snow amounts) and waits for the service for the rest (the air profile, the days after 48 h), instead of reading thousands of map-file pieces hour by hour; if the service stays down, the app says so. Reading everything from the map files is kept for long outages (the daily limit). (Nov 28, 2026)

## Sources

4. The app has many data sources and picks the best one for the place and time being looked at. Each source's data is turned into the app's standard format for its kind (weather model, weather station, avalanche bulletin and so on), so a new source (American stations, another weather model, another avalanche service) is used without changing the screens, and a region can have its own data, like BC's. The forecast services in use cover the whole globe, which is enough for now. (Dec 3, 2026)

## Recorded weather

2. A recorded day that covers every browser test may be up to about 120 MB on disk (about 75 MB in git); a bigger one stops the recording before anything is kept. Re-recording is rare, so the project growing by that much each time is accepted. (Nov 28, 2026)

## Changed

- Rule 1, until Dec 10, 2026: "Be polite to the weather and safety servers (their free limits are shared by the app, the tests and every chat), but never at the cost of speed: the app stays as fast as it is. Most data changes at known times (a model's new run every few hours, radar every 6 minutes, avalanche bulletins once a day), so the app asks again only when something new could be there, and uses what it already has in between. A check before every merge makes sure it stays that way." (Nov 27, 2026) Kaden, Dec 10: "The app doesn't need to be polite but the testing does! The app should[n't] be obnoxious though. Like spamming isn't something I want."
