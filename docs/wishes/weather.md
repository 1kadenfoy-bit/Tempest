# Kaden's rules: Weather on the map

How Kaden wants this section to behave and look, in his words where possible.
The Weather on the map chat keeps this list up to date (`docs/sections/README.md`). One rule per
line, numbered, with the date. When he changes his mind, the rule is edited and
the old wording moves to "Changed".

## Weather stations

1. (Dec 3) Every **weather station's panel** acts the same, wherever its marker is on the map: it stands on the bottom edge, takes the screen's full height when it needs it, and scrolls so its last line can always be seen. It still grows out of the marker that was tapped.

## Weather everywhere (the globe)

2. (Dec 4) **Zoomed out below zoom 4** (continents and the whole ball, past where the old flat map stopped), the temperature and wind layers show **the model's own 2 m temperature and 10 m wind**, read from the same map files as rain and averaged per cell: real weather patterns, with no point-service calls. Not terrain-corrected there (the model's own smoothed ground). The 0 °C and snow lines are traced from those same values, and the rain/snow colours follow the same wet-bulb rule. Zoom 4 and closer stays terrain-corrected, exactly as before; the pin's readouts stay terrain-corrected at every zoom.

## Changed

_Nothing yet._
