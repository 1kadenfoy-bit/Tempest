# Kaden's rules: Weather on the map

How Kaden wants this section to behave and look, in his words where possible.
The Weather on the map chat keeps this list up to date (`docs/sections/README.md`). One rule per
line, numbered, with the date. When he changes his mind, the rule is edited and
the old wording moves to "Changed".

## Weather stations

1. (Dec 3) Every **weather station's panel** acts the same, wherever its marker is on the map: it stands on the bottom edge, takes the screen's full height when it needs it, and scrolls so its last line can always be seen. It still grows out of the marker that was tapped.
13. (Dec 21) **Weather stations** come from as many networks as possible, in Canada and worldwide, including those that need the helper job on GitHub.
14. (Dec 21) **Station markers do not flash** when the map is moved or zoomed: those on screen stay while new ones load.
15. (Dec 21) **The pin's value comes once.** A tapped spot never shows a value, then the loading wheel, then the same value.
16. (Dec 21) A **weather station's window** also shows snow depth as a chart, humidity and visibility, and the times under every chart.
17. (Dec 22) **Weather stations** are everywhere they exist in Canada, Ontario included, and stay on the map when it is zoomed out.
18. (Dec 22) **Weather stations cover all of North America.** Official means any station an industry uses: mines, ski resorts, firefighting, highways, power companies and the like, as well as weather services. Only free sources.
19. (Dec 22) **People's home stations (and open-source, do-it-yourself ones) are shown too, in orange-yellow: the regular marker, only its colour differs**, so it is plain they are less reliable. They give way to official stations.
23. (Dec 22) **Every weather station in Canada, and those of Kyrgyzstan, Japan and the Alps**, wherever a free source exists. The rest of the world gets its official reporting stations with them.
38. (Dec 26) **Weather stations follow the layer**: "if you have weather stations on and are on precip layer. Every weather station that has precip is visible on the map. Same for tides or wind." Only the stations that measure what the layer shows are on the map, each with its value; the Map layer and the Summary show them all.

## Weather everywhere (the globe)

2. (Dec 4) **Zoomed out below zoom 4** (continents and the whole ball, past where the old flat map stopped), the temperature and wind layers show **the model's own 2 m temperature and 10 m wind**, read from the same map files as rain and averaged per cell: real weather patterns, with no point-service calls. Not terrain-corrected there (the model's own smoothed ground). The 0 °C and snow lines are traced from those same values, and the rain/snow colours follow the same wet-bulb rule. Zoom 4 and closer stays terrain-corrected, exactly as before; the pin's readouts stay terrain-corrected at every zoom.

## Model borders (Dec 5)

3. (Dec 5) Every weather layer (precipitation, temperature, wind) uses **all ten models**: Auto fills each spot from the best model that reaches it and draws the labelled border where the model changes (Interface rules 36 to 40). Every one is read at the real ground's height (rule 58); the 3D wind streaks follow whatever the map shows. Air quality: RAQDPS, then CAMS global beyond it, with the line between them. Radar: a line where ECCC's radar network ends. Avalanche: a line where Avalanche Canada's forecast regions end; the issued colours are never changed by it. The Map layer: a plain line only where a source truly stops (the satellite picture's edge). Overlays (stations, alerts, fires) have no border.

## Sun (Dec 13)

4. (Dec 13) With the **Sun layer**, the pin has **rays toward where the sun rises and sets, and where it is now; the same for the moon**. They can be switched off (the layer's settings: "Sun and moon directions at the pin").
5. (Dec 13) The **Sun layer's map shows either the model's UV or the corrected UV**. At a chosen place the details show **the model's value, a separate value for each factor (height, snow), and the total, the predicted UV**. Snow comes from the models' snow depth, placed on the terrain by a local snow line.

## Precipitation colours (Dec 15)

6. (Dec 15) **Precipitation uses the Classic radar colours**, in six hard steps at 0.1, 0.5, 1, 2, 4 and 6+ mm/h: rain green to yellow to red to purple, snow light to deep blue and violet, mixed in pinks (`design/tokens.json`). The radar layer's pictures are ECCC's own and keep their colours.

## Round 9 (Dec 15)

7. (Dec 15) **Precipitation colours are smooth**, blended between the Classic radar colours rather than in steps; the radar picture is drawn again in the same colours, and its legend matches.
8. (Dec 15) **Rain or snow**: all snow at a wet-bulb temperature of 0.5 °C or below, all rain from 1.5 °C, mixed between; the snow line is at 1.0 °C (Sims & Liu 2015, Jennings et al. 2018). **Hiking times** use Tobler's hiking function on every 20 m stretch. UV adds 10 % per 1,000 m and up to 25 % over snow, as before.

## US avalanche forecasts (Dec 18)

9. (Dec 18) **The avalanche layer also covers the US**, from the US avalanche centres through avalanche.org, with the same information as for Avalanche Canada, always as issued and never made up. Kaden has the centres' permission for personal, non-commercial use. Until a key for the observations service exists, a US zone's card links to the centre's own field reports page instead of showing report pins.

## Feels-like models (Dec 20)

10. (Dec 20) **Four feels-like models**, picked with a button beside FEELS LIKE in the temperature card (the same window as the model menu; also in Layer settings): **Simple** (Environment Canada wind chill and humidex, as before; the default), **UTCI**, **IREQ** (ISO 11079, 10 °C and colder) and **HSDA** (the US Army's heat model, 10 to 50 °C). Every model shows **Feels like = Air + Wind + Humidity + Sky** at the pin. Outside a model's range the card says so instead of a number.
11. (Dec 20) **IREQ and HSDA also show Standing, Walking and Active**: the clothing each needs (clo, with an outfit that gives it, and "What is clo?") in the cold, the sweat each loses (litres an hour) in the heat.
12. (Dec 20) The feels-like under the big number and the chart's feels line follow the picked model. The map's feels-like colours stay the Simple model.
45. (Dec 27) **The feels-like uses the wind at the place's own height**, the one the Wind layer shows ("it will be -10 and 40km/h of wind and say no wind chill"), at the pin, in the chart and on the map. Before, it was the model's 10 m wind above its smoothed ground, often calm where a ridge is windy.
13. (Dec 22) **A camera opens in the app.** Tapping a camera marker opens the normal camera window with a picture from the exact camera tapped, never a website. Each resort camera has its own marker.
21. (Dec 22) **Cameras cover the same area as the weather stations**: North America and the Alps, every free camera that can be found.

## Lines on the map (Dec 22)

20. (Dec 22) **The rain/snow line and the freezing line are like contour lines:** they stay where they are when zooming in and out, and they show on **every** layer while their map panel switch is on. The forecast behind them is read at fixed places about 25 km apart whatever the zoom, so close in a line can sit slightly off the edge of the map's finer colours.
57. (Dec 31) **Both lines follow the real ground's height with every model**, HRDPS West and ECMWF IFS included (Kaden: "snow rain line and freezing line seem wrong. They are based on model not elevation"), and come from the model named on the card, on the Summary as elsewhere (our reading of Kaden's photo of the Summary). Zoomed out below zoom 4, rule 2 still holds.
58. (Dec 31) **Every model uses and shows its data the same way, at the real elevation**: "Hrdps west model shows blocky squares for temp … It should use elevation data like the other models. Confirm every model uses and displays the data the same way, correctly", and "Check this for every model (source of data) and layer". Temperature, wind, rain or snow, the two lines, the peaks' labels, the graphs by height and the card all read it at the place's real height. What a source does not publish is said, never made up: HRDPS West has no humidity high in the air, so no clouds.

## Clouds (Dec 22)

21. (Dec 22) **Clouds is a layer of its own, and a forecast:** it shows where the clouds are, what kind, how thick and how big, for the hour on the scrubber, in 2D and 3D. Its card has a bar chart like the other layers' (the share of the sky covered, split into low, middle and high, with the hours the pin is in cloud), the cloud heights through time, a side view through the pin (in the direction picked, rule 26) and the list of clouds. The map panel's Clouds switch draws the same clouds over any layer.
22. (Dec 22, changed Dec 24 and 27) **However cloudy it is, the ground can still be seen.** A See-through button beside the map clears them; another tap brings them back. It is remembered. In the leaning 3D view it clears a round space around the camera, at least 2.5 km and from higher up a little past the nearest ground on screen, and the clouds behind it are cut upright so their heights show (Kaden: "a clear cylinder that's around the camera that cuts the clouds"). Looking straight down it fades them to a faint veil with their edges drawn. Solid clouds always let a little of the ground through.
24. (Dec 24) **Clouds stand at their real height in 3D,** in front of, behind and over the mountains, and their names on the map give the heights they stand between.
23. (Dec 22) **Cameras in all of Canada, and in Kyrgyzstan, Japan and the whole Alps too.** Wherever a source gives its pictures openly; through an open copy of its list where a province asks for a key (Kaden, that evening: "ways around not signing up").
24. (Dec 24) **Precipitation at a place reads the way each falls: snow in cm/h, rain and mixed in mm/h**, on the map's labels as on the card. A label turns the water into snow with the same snow ratio as the card, so the two agree (it said "9.5 mm/h snow", melted, beside the card's 8 cm/h).
25. (Dec 24) **Radar plays like a movie**: "I should see each frame move to the next". Every frame is on the map before the next one comes, however slow the source or the phone; the clock never runs ahead of the picture.
26. (Dec 25) **The direction of the clouds' side view is picked on its card**: "select a direction like E to W or N to S or NE to SW". East–west, north–south and both diagonals; the choice is remembered, and is also in the layer's settings. The west end is on the left, and the north end for north–south.
27. (Dec 25) **The Snow layer shows how deep the snow lies and what changes it, past, now and ahead**: "Snow depth (past present future). And snow rate/growth (past present and future". It looks and works like the other weather layers and counts "every factor that effects snow depth": snow and rain, wind moving snow, sun melt, settling.
28. (Dec 25) **One bar chart shows both on the Snow layer**: "the bars show the difference in snow depth and the location of the bar is the depth". Bars are 6, 12 or 24 hours, because "1hr increments is less useful"; 12 first.
29. (Dec 25) **The Snow map keeps its colours zoomed out, for Depth and Change alike, and the snow ends in a smooth line**, not in squares: "When I zoom out the map seems to loose its color. Depth works but change doesn’t … kinda square boundary for the no snow line".
30. (Dec 25) **No cloud under the height where the lowest air condenses**: damp air near the ground is not drawn as cloud (Kaden: "Implement it", after the test of seven ways). The same on the map, the card, the side view, routes and the Summary, from the science of rising air, not a hand-picked rule.
31. (Dec 25) **Cornices show on the Snow layer in 3D, each with a warning label; a tap on the label opens its card**: "when in the snow layer the cornices show and then have a label on them as a warning. When you click the label it shows the" card. The 3D lip and its shade as in the mockup, a bit bigger. It says "likely", never a size or a safe line.
32. (Dec 26) **The Tides layer shows how high the water stands and how it runs**, at the pin and on the map, past and ahead, and "bc has tidal lakes": Pitt Lake has its own tide, and other places whose tide depends on more than the open sea have theirs (the Fraser and the Pitt, Sechelt Inlet). Kaden, of the mockup: "The tide mockup looks great please implement".
33. (Dec 26) **The tide is drawn as bars**, not as a smooth curve (Kaden, shown both: "Bar").
34. (Dec 26) **The tide's colours stay on the water while the map zooms** (Kaden, of the live app: "Every time you own the color goes blank", read as "zoom"). They may be coarser for a moment, never gone.
35. (Dec 26) **Flow and tide cover at least the whole ocean round Canada**, on the map and at the pin (Kaden: "It should cover the whole ocean around Canada at a min. So should tide").
36. (Dec 26) **A pin on land has no tide and no flow** (Kaden: "I can click the land and still get a ride reading. That doesn't make sense", read as "tide"). It says "On land".
37. (Dec 26) **Buoys and weather stations in the water are weather stations like the others** (Kaden: "Bouyus and weather stations in the water should be added like weather stations"): the same marker and window, with their waves and the water's temperature as well.
39. (Dec 26) **The Tides layer shows the measured tide gauges when weather stations are on** ("Same for tides or wind"), Canada's and the US's. A place with a gauge shows what was measured, not the predicted tag. On Flow there are none, as no station measures it. Kaden accepted the Canadian gauges' licence the same day: Tempest stays free and unsold, and each Canadian gauge's window carries the "not to be used for navigation" notice.
40. (Dec 26) **The Rivers layer says what the rapids are**: their names, and their class at the river's flow where that is on record. No rafting card: "no need to say rafting. It should say the what the rapids are!" Kaden, of the mockup: "The river layer looks good" and "Start implementing it".
41. (Dec 26) **River gauges are marked on the map like weather stations**, each with its reading and a window of its own ("the reading locations should be added like weather stations").
47. (Dec 27) **The river lines match the real rivers, and stop at lakes.** "As you zoom in you can see they don't match. They should", and of lakes: "They should connect to lakes but not run through them."
48. (Dec 27) **A tap beside a river lands on it; far from any, the card says so.** "It should snap to the river if close enough or if far say no river or no data." Close enough is a finger's width on screen, or 300 m where that is more (our pick).
42. (Dec 26) **The Waves layer shows wave heights on oceans and lakes**, at the pin and on the map, for now and the days ahead: "This should do oceans and lakes … Presumably surfer forecasts would be good to research". Kaden, of the mockup: "I like the mock up", then "Looks good implement layer".
43. (Dec 26) **From a distance the waves are moving half circles; close in they are real waves in 3D**: "I like the semi circle wave animations for at a distance. But once we zoom in up close you should make 3d waves like you did with cornices etc".
44. (Dec 26) **The movement looks like waves, with "the relative size and direction and frequency as the forecast"**: a higher forecast draws higher waves, a longer period longer ones that come less often, and they run the way the forecast says.
46. (Dec 27) **The waves are not white, and moving the map never takes their colour away**: "They are two white (I think there’s a bug in the color). Also panning and zooming causes them to loose that color and go the base blue again." A calm sea is blue green, and lakes and inlets keep the last picture’s waves until the next view’s are worked out.
55. (Dec 27) **Air quality works in the USA as in Canada**: the 10 km smoke map over both, and the US index (AQI) at a pin in the US, in its own numbers and words, never turned into Canada's. (Kaden: "I'd like to now include USA in the mix")
53. (Dec 27) **The Rivers layer covers all of Canada**: "The river data is currently just for bc. Find all the data for all of Canada." Of the US too since Dec 31 (Kaden, Dec 27: "make all of North America unified"), in the same looks, with the US services named.
50. (Dec 27) **The colours of Waves and Tides end at the map's own shoreline, and the flow keeps to the water**: "waves and tides shore lines don’t match to the land very well. There is a nice shore on the map of blue to land but the layers don’t match"; "You can see arrows that just flow through islands or the shore line." Beside a shore the flow's streaks turn to run along it.
51. (Dec 27) **The waves react to the shore**: "waves should have a shore effect. They look really weird when close to objects and shores. They just travel unchanged into the shore or from it. They should interact a bit with the land."
52. (Dec 27) **The waves move on the Tides layer too**: "might be cool to have the wave animation play on the tide layer."
49. (Dec 27) **The river card shows the past year and each month’s average over the whole record**: "So you can see the trend of the river over the year but also what it’s been like on average at the current time if the year."
54. (Dec 27) **Rivers have a flow between and beyond the gauges**: "You can estimate its flow along that river based on the gauge. Up until there is a fork in the river. But if one of the forks also has a gauge you should be able to deduce the other one", with the distance from the gauge shown, as it "lets you know it's less accurate". An estimate never looks like a measurement (our reading). All of Canada and the US since Dec 31.
56. (Dec 31) **The precipitation by height graphs work with every model that gives temperatures by height**, not HRDPS alone (Kaden: "The precip by height graphs only seem to work with hrps"). Since Jan 1, 2027 (rule 58) ECMWF IFS and HRDPS West have them too. Hours whose temperatures have not loaded are blank, never 0 (our reading).
59. (Jan 1, 2027) **The waves hold still under a pinch**: zooming in or out, no wave jumps to another place, none vanishes before the next look is there, and the water keeps its colour (Kaden: "The waves also are buggy when zooming in and out. That's a area that needs work").
60. (Jan 1, 2027) **How the waves look: a sunlit sea with a sea chart's lines**: fine dark lines along the waves in the troughs, sparkles on the crests, white caps when it is windy; the same from a distance, where each crest is a few lines and sparkles (Kaden: "The wave visuals aren't good right now. They will need to be reworked"; then, of eight looks: "Do a combo of 5 and 6").

## Changed

- ECMWF IFS and HRDPS West showed temperature and wind as the model's own values on its own ground ("no terrain detail"), and had no graphs by height, until Jan 1, 2027 (rule 58).

- Rule 22's clear space reached a little past the middle of the map until Kaden's list of Dec 27, 2026 ("the cloud see through feature pushes the clouds to far away. They should be more like 2-3 km away from the screen (maybe)").
- Rule 22's See-through button faded the clouds to a faint veil in every view, until Dec 24, 2026 (Kaden: "The view through the clouds doesn't work very").

- Home stations wore a house for a few hours, until Dec 22, 2026 (Kaden: "I don't like the house icon", rule 19).
- The two lines showed on Temperature and Precipitation only, and moved with the zoom, until Dec 22, 2026 (rule 20).

- A ski resort had one camera marker that opened the resort's page, for a few hours until Dec 22, 2026 (Kaden, rule 13).
- Rule 6 said the colours came in six hard steps, until Dec 15, 2026 (Kaden, Round 6: a continuous gradient, rule 7).
- The rain/snow threshold was a wet-bulb temperature of 0.5 °C (all snow at 0 °C, all rain at 1 °C), until Dec 16, 2026 (Kaden approved the Round 9 research proposal, rule 8).

- Precipitation colours were continuous ramps (rain blue, mixed orange, snow purple) until Dec 15, 2026 (rule 6).
