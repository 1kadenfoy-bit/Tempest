# Kaden's rules: Interface

How Kaden wants this section to behave and look, in his words where possible.
The Interface chat keeps this list up to date (`docs/sections/README.md`). One rule per
line, numbered, with the date. When he changes his mind, the rule is edited and
the old wording moves to "Changed".

## Top bar

1. (Nov 20, changed Dec 23) The warning icon is the **Notification Centre**. It is on the map, under the layer pill, only when there is something to tell: a warning icon with a count while a warning is in force, a bell while a notice is unread. **Alerts and notices** is always a row in the Layers window.
2. (Nov 20, changed Dec 23) The **layer pill** at the top names the layer it is on. Below the name: how old the data is, and when the next update should arrive. The run number is dropped. Layers we can refresh whenever show when the next refresh will happen. A tap opens the Layers window; a **sideways swipe** goes to the next layer or the one before.
3. (Nov 20, changed Dec 23) The **source button** (the model, "Auto") is on the card beside the bar sizes, always shown, even with only one source. It lists the sources that can be used for the layer.
4. (Nov 20, widened Nov 21 and Dec 3) The source list **always has Auto** as its first choice, even for layers with one source today. Auto works three ways: (1) it picks the best model for each time (high resolution first, lower resolution once the high resolution ones stop predicting); (2) it picks the best model for the area being looked at, anywhere in the world (docs/tasks/globe.md); (3) it uses every source that has good data for the area, so two avalanche forecasts that cover different regions would both show.
5. (Nov 20) Where it makes sense to combine sources, the list lets him choose one, neither or both (for example a Canadian and an American avalanche source).
6. (Nov 20, changed Dec 23) **App settings** is a row with a **gear** at the bottom of the Layers window. (Kaden: "You can change that around however you want.")
7. (Nov 20) The **status line** gives just the age of the data and when the next update comes. The source button beside it says which data. With Auto, it shows the times of the model currently being viewed.
7a. (Nov 20) When offline and the models cannot be updated, the status line gives just how old the data is and "offline".

## Map buttons

8. (Nov 20, changed Dec 23) **Search** is the round button beside the Map, Find and Trips bar. The **map options button** opens a panel with **On the map** (toggle tiles: Trails, huts and campsites; Peaks; Contour lines; Small roads; Ski resorts; Park boundaries; Regional boundaries; Municipal boundaries; Weather stations; Rain/snow line; Freezing line) and **Light, buildings and clouds** (rule 27). There is no 2D | 3D switch: the map is always in 3D (Maps rule 1). **Ground** (Terrain | Satellite) is there only on Find and Trips, where no weather covers the map (rule 26).
8a. (Nov 20, changed Dec 23) A **Sync map day/night time** toggle: the map's sun and shadows follow the time scrubber. It works on Terrain and on Satellite. The panel remembers its choices. Nothing in the panel appears or disappears when a button is pressed.

## Pin

9. (Nov 20, changed Dec 23) The pin shows only its **value**, on the value's own colour, and the **place's name**. The height is on the card and on the height tag. Where there is no actual place name, the location is what the ground is ("Alpine", "Glacier", "Forest", "Grassland", "Treeline", "Wetland", "Beach", "Urban"), as the map draws it. No "You" label, no extra notes. While the data is still loading it shows just a small spinning wheel: no "…" placeholders or partial text. Up to three peaks in view wear the same kind of label with their own value.

## App settings window

10. (Nov 20) **Credits** sit in a collapsed section at the bottom of settings.
11. (Nov 20) **Saved data** is just a button to save data, with what is currently saved listed below it. Swipe a saved item left to delete it (like mail and messages).

## Map panel

13. (Nov 20) **Trail names** and **peak heights** (names and elevations on the map) are always on. They are not choices in the map panel.
12. (Nov 20) The **Offline** section is not in the map panel. Saving and saved areas live in app settings only.

## Layer menu

14. (Nov 21, changed Dec 23) The **Layers window** lists the layers as tiles, each with its **icon in a disc of the layer's own colours and its name**, then the rows Alerts and notices and Settings.

## Opening and closing windows

15. (Nov 21) When a button or selector opens a window, **the button's shape turns continuously into the window's shape** (box and corner radius together), starting exactly over the button, and shrinks back onto it on close; no pop-up, no jump. Every window works the same way, the notification button included. The Layers window grows from the whole layer pill. 0.4 s to open (closing takes 80% of that). A page opened from inside a window turns that window's page, with a Back button.

## Search

16. (Nov 21) The search window sits **at the top of the screen**: the round search button turns into the search bar and moves to the top, with the same button-to-window animation. Searching leaves the weather window (the sheet) alone: it does not move when the keyboard comes up.

## App settings (more)

17. (Nov 22) **"Saved data only" is gone** from app settings. Keep the Save data button and the list of what is saved below it.

## Save for offline (planned, nothing built yet)

18. (Nov 22) **Save data** in settings closes settings and returns to the Home screen (the map with the weather card). A "Save for offline" card slides up from the bottom and looks and acts like the weather card: it starts partly showing (selected area size and space for the map), most of the screen is map, and it can be pushed down to see the map.
19. (Nov 22) **No starting area.** The user traces a closed shape on the map (any shape, not only a rectangle or circle). Map pieces are cut to the outline; the weather covers the shape's bounding box.
20. (Nov 22) Pulling the card up shows the bottom part of the scrubber (the date and the model's end time for the selected layer). The **white frame** is stretched or squeezed over the time to save, **both ends adjustable** (past data can be included).
21. (Nov 22) Below the scrubber is a **list of every layer**. A selected layer is saved with the map piece. Beside each layer is its **model choice: a model, or Auto** (Auto saves only the relevant times for each model, the best one for each time). Each layer shows its **size to save**. At the bottom is the final **Save data** button with the **total space**.
22. (Nov 22) Every layer can be selected. A layer that cannot cover the window (radar, avalanche, air quality) saves as much as exists, up to the end of its data. Each layer shows how old its data is, and the user judges. Offline, the status line says "offline", not a next-refresh time.
23. (Nov 22) After pressing Save, the user is back on the Home screen. The **Notification Centre** gets "Download started" (with a progress bar if it takes time; just the notification if quick) and another notification when it is **finished**.

## Save card and panels (Nov 22, round two)

24. (Nov 22) While tracing the area, **two fingers move and zoom the map**; one finger draws.
25. (Nov 22) The Save for offline card **starts partly up from the bottom**, like the weather card (not all the way down): it shows the title, the area and map size, the time strip, and a **Save data button at the bottom**. The button is there once the area is drawn and layers chosen. **Redraw removes the current tracing**.
26. (Nov 22, changed Dec 23) Ground has **Terrain and Satellite**, on Find and Trips only (no weather layer shows the picture). The **phone tests button and feature are gone**.
27. (Nov 22, changed Dec 22) The map options have a section for light, buildings and clouds: **Sync map day/night time**, 3D buildings and Clouds (the forecast's clouds, over any layer: Weather rule 21). The wind streaks have no button: they come with the Wind layer (Effects rule 6).
28. (Nov 22) The settings window's buttons have **icons**.

29. (Nov 22, changed Dec 23) In the map options, **3D buildings is a tile beside day/night sync and clouds**. The Terrain and Satellite tiles are the same compact size as the other tiles. Every panel has extra room at the bottom so the last row can always be scrolled into view. Every button has an icon beside its name (approved Nov 22): Terrain mountain, Satellite globe with orbit, Trails/huts/camps tent, Peaks flagged mountain, Contour lines rings, Small roads dashed road, Ski resorts gondola, Park boundaries pine in a dashed ring, Regional boundaries dashed region, Municipal boundaries city skyline, Weather stations mast with wind cups, Rain/snow line (snowflake above, drop below), Freezing line, Day/night sync half sun half moon, 3D buildings, Clouds.
30. (Nov 22) The map layers panel opens the same way whatever state the weather card is in: anchored to the bottom, fully scrollable.
31. (Nov 26) The map layers, locate and search buttons ride with the weather card while it is dragged (no waiting for release), and fade out as it nears full height.
32. (Nov 26) Each weather layer's icon sits in a circle filled with that layer's own colours (from the token ramps; radar uses precipitation's). Avalanche and air quality stay neutral until Kaden picks colours.

## The world (Dec 3)

33. (Dec 12, changed Dec 23) **Routes** is not in the layer list any more: it is the **Find** and **Trips** tabs (rule 63), the map in its own colours with its trails and no weather.
34. (Dec 3) Layer tiles are **never greyed out**. A layer with no data where you are looking shows the plain map there (for now).
35. (Dec 3) Times are shown in the **local time of the place** (the pin's) by default. A setting in app settings ("Time": Place's time or UTC, Dec 5) shows every time in UTC, named "UTC". (Dec 4) When that clock differs from the phone's, the time carries the zone's short name ("Wed 9 AM CET"). Safety bulletins keep their issue times as issued, in the issuer's own zone.

## Sources and model borders (Dec 5)

36. (Dec 5) **Auto, on every layer**, shows the best source everywhere on screen. Where the main source does not reach, it fills in from the next best source that covers that spot (profile nodes by where each one sits, map grids piece by piece). It never leaves a gap that some source in the layer's list could fill.
37. (Dec 5) Wherever the source changes on screen, a **labelled border**: a neutral dashed line (not a data colour), with a label on each side naming that side's source and grid ("HRDPS 2.5 km" | "GDPS 15 km"), repeated along long lines like the freezing line's labels. No border when one source fills the screen. The edge is hard: every pixel on one side is purely that side's source. The border follows the time cursor (sources hand over at different hours). A side whose source has coarser steps shows its nearest real step and says so ("GDPS 15 km · 3-hourly"). Readouts still use real steps only.
38. (Dec 5) A source **picked by hand**, on any layer, shows only that source, everywhere, at every time: no stand-in, no fill-in, no handing down the chain. Outside its area the map is grey, with the same labelled line saying where it ends ("HRDPS ends here"). The time bar stops where the source stops (HRDPS: 48 h; the week strip says "Beyond HRDPS" after). A pin outside its area reads "Outside HRDPS", never a borrowed value.
39. (Dec 5) The **source menu lists all the layer's sources**, grouped: "Covers this view" and "Elsewhere". Picking one from Elsewhere leaves the map grey here with a note naming the area it covers; the map does not move. Every listed model's latest run is checked when the menu opens, so each row shows its age. A source that cannot do the layer's full method is still listed: ECMWF IFS on temperature and wind shows its plain 2 m temperature or 10 m wind with no terrain adjustment, and says "no terrain detail" in the menu row, on the map and in the details footer.
40. (Dec 5) The top bar **names both sources** where there is a border ("HRDPS · GDPS beyond the line"), and says what is true when a source picked by hand does not cover the view ("this view reaches outside HRDPS"; never "the forecast service is busy" for a place a model does not cover). The details footer and the In view line name the source or sources.
41. (Dec 5) A **pin on water** uses the height of that water: sea level on the sea (no terrain tile there), the lake's own surface on a lake. It never waits for a height. Kaden: "the pin should just use the elevation of that body of water".

## The weather card, Round 5 (Dec 15)

From Kaden's Round 5 mockups (Design canvas, Dec 15 2026), built into the app the same day.

42. (Dec 15) **The card is always the same; it just shows more as it is pulled up.** Card down is exactly the top of card up: time and Now/Play, the place and the bar-size picker, the big number with its two facts, the bars and the line saying what each bar is. (Dec 15, second pass) No week strip; the legend sits under the parts when pulled up, then one source line with How it's calculated and Layer settings. The chart looks back a little (a sixth of it) and mostly ahead. Everything the card uncovers is already drawn while it is being dragged up, not only once it is let go.
43. (Dec 15) **One big hero value** at the pin and cursor, with a chip under it ("Feels like −4°", "Gust 76 km/h", "Dry", the danger name). Two facts sit beside it (Temperature: Next 24 h high/low, Freezing level; Wind: Lulls, From; Precipitation: Next 24 h, Snow line; Sun: Clear sky, Sun rise–set; Air quality: AQHI as issued, Wildfires; Radar: this frame's age, frames kept; Avalanche: Your band, Problems).
44. (Dec 15) **Bar charts, not lines.** Each bar is one bar size of time (1, 3 or 6 h, picked per layer and remembered), from low to high in the layer's colours, with a white average tick and its value above it (the current bar bold, past bars dimmed). Every bar has **the same width on every layer**: a bigger bar size shows more time, never wider bars (16 bars on a phone: 6 h bars show 4 days). Bars start on the place's midnight. Bars nearly touch: the gap is 18% of a bar, at least 3 px, rounded ends. Radar keeps its own frame chart and has no picker.
45. (Dec 15) **Calculated values are shown as a sum**: the base value, plus each factor, equals the total (Temperature: Air + Wind + Humidity = Feels like; Sun: Model + Height + Snow = Corrected UV), placed under the bars.
46. (Dec 15) **Height × time grids** when pulled up: Y = height from the region's valleys to its peaks (Peak, Mid, Valley marked), X = the same bars as the chart, cells in the layer's colours with the value inside, tap a cell for its value. The pin's row is outlined (no pin line). Temperature draws only the freezing line; Wind draws direction arrows on top, all pointing downwind, no threshold line. Precipitation uses three small bar rows (Alpine, Mid, Base) with amounts on each bar and the row's total.
47. (Dec 15) **Sun** pulled up shows the sun and moon across the sky (height over the day). **Avalanche** shows the danger table with the days as columns and the bands as rows, in Avalanche Canada's own colours and names, in card down. (Dec 15, second pass) A tap on a region moves the pin there and fills the card with that region's forecast (no window over the map): highlights, each problem's four questions (what elevation, which slopes, chances, expected size) with its comment, terrain and travel advice, confidence, the summaries and the full bulletin link. The map paints each slope in its band's colour (below treeline, treeline, alpine) from zoom 8 and outlines each region in the colour of its highest band; the band heights are approximate and the card says so.
48. (Dec 15) **The forecast summary** shows one row per layer, for the pin only: the layer's value in a box on the left, its bars to the right on one shared time line.

## Round 9 (Dec 15–17)

From Kaden's comments on the Round 6 to Round 9 boards (canvas, Dec 15 2026), built into the app Dec 16–17. Round 9 is the version he asked to build from.

49. (Dec 15) **Chart time axes** have a label every 6 hours, and the day with its date at midnight ("Wed 16"). Temperature bars that meet share their boundary hour, so neighbouring bars overlap rather than float apart. The freezing line's label sits on top of everything in the height grid.
50. (Dec 15) **The layer menu**: every tile in its own layer's colours (Routes too), a distinct colour per layer, a simple Sun icon, and a **Summary** tile last. Press-and-hold on the map does nothing now; the summary window is gone.
51. (Dec 15, changed Dec 23) **The Summary layer**: three big numbers at the top (Temperature, Precipitation with the freezing level under it, Wind), then a section per layer drawn by that layer itself (its value and its own bars; Avalanche its danger table). No chart and no map colours of its own: the map in its own colours with the pin.
52. (Dec 15) **Radar** has its own bars, one per radar frame from ECCC's rate at the pin, no bar-size picker; the now line sits near the right with past frames to its left (radar has no forecast). No "no elevation chart" note.
53. (Dec 15) **Wind**'s direction is drawn as an arrow icon, never a text arrow.
54. (Dec 15) **Avalanche**: moving the pin or tapping the map never pulls the card up. The danger table shows the past three days as issued (from Avalanche Canada's archive, dimmed) before the forecast days. The mountain at the top right is three separate bands with gaps, the rating inside each. Where two forecast regions meet, each region's colour sits on its own side of the line; band edges are smooth.
55. (Dec 15, changed Dec 23) **Hikes** start and end at logical places (car parks, trailheads, lodges, ski areas, campsites, roads). "Reverse direction" sits beside One way / Out and back / Loop, on the trip page under **The route**. No hint texts. The info line gives resolution and accuracy (heights every 20 m, trail ±5–10 m: distance ±3 %, climb ±10 %, time ±25 %). Towns on the map are warm grey, not purple.
56. (Dec 15) **Along the route**: every weather layer's card has a bar chart of its value against distance along the route in use, in the layer's chart style, that scrolls sideways on its own (not tied to time). Avalanche shows the danger for the band each stretch lies in, and the ATES rating under it where one is published. With no route picked, the route is the nearest peak ← the pin → the valley floor, the pin in the middle (Dec 22); a picked route replaces it.
57. (Dec 15, widened Dec 23) **How it's calculated** is the last button on **every page that has calculations**: each weather layer, Summary, Find, Trips and the trip page, the weather station window, the model list, saving for offline and the map options. Equations typeset as maths, each symbol named, and the sources cited at the end.
58. (Dec 15) **The station panel**'s charts look like the layers' own: air as Temperature's bars, wind as Wind's lull-to-gust bars with arrows, precipitation as water per 3 h; all three the same height.
59. (Dec 16) **Along the route** bars are as wide as the time chart's bars above them, so more of the route shows at once; Wind's are drawn like its other bars, lull to gust with the average tick, no whisker.
60. (Dec 16) **Settings** ends with the version: the build's commit and when it was built, so Kaden knows which version he is using.

## The new look (Dec 23)

From the always-3D mockup (Design canvas, Dec 23 2026) and Kaden's answers the same evening: "I want to make the current app have the same scheme", "make the map like the mock up", "You can change that around however you want". How it all works, with diagrams, is in the plan he asked for (the Claude Doc "How the new Tempest works").

63. (Dec 23) **Three tabs at the bottom: Map, Find, Trips**, with Search beside them. The place, the time and an open trip are shared by all three.
64. (Dec 23) **Everything floats**: the layer pill, the round buttons, the card and the tab bar are rounded shapes over the map, 12 px from the edges. Light or dark **follows the phone** until one is chosen in Settings.
65. (Dec 23) **The graphs stay as they were, a bit nicer**: the same bars and the same facts, cleaner. ("The graphs of the current app are pretty good just need to be made a bit nicer.")
66. (Dec 23) **Find** shows the hikes closest to the middle of the map as orange lines with a pin each, and the one picked as a card with a 3D picture of its mountain. The filters are in a window of their own. A list and map button switches between the cards and the map. A tap on any trail picks it, and a route can be drawn by hand.
67. (Dec 23) **A hike opens a trip page**: the days side by side, **Your day** (the walk drawn as a mountain over the clock, coloured by the chosen layer), the time you leave, **Check first**, the stops with their arrival times, the route itself, then saving, marking as done and How it's calculated. A saved trip keeps its day and its start.
68. (Dec 23) **Trips** shows the next trip as a big picture, then the other saved hikes, the completed ones, and the backup.
69. (Dec 23, our choice, not Kaden's words) Parts of the mockup's trip section that have **no data behind them** in the app are left out: who is coming, dogs, the drive, roads, the watch and Ask.
70. (Dec 24) **The card scrolls and moves with a finger started anywhere on it**, buttons and charts too. The first direction decides: up and down moves or scrolls the card, sideways moves a chart's time or slides a row. At the top of the page, pulling down lowers the card. (Kaden: "scrolling up and down on the card can be impossible")

## Avalanche accuracy (Dec 18)

59. (Dec 18) **The avalanche layer always shows exactly what Avalanche Canada issued** and never makes anything up: each problem's elevations, slopes (aspect by band), chances and sizes are drawn as Avalanche Canada's own page draws them, in its words (Small, Large, Very Large; Certain to Unlikely).
60. (Dec 18) **Past days can be picked**: a tap on a day in the danger table moves the time to it, and a past day shows that day's whole bulletin as issued (from Avalanche Canada's archive), with that day's own forecast areas on the map.
61. (Dec 18) The avalanche map should have **every feature Avalanche Canada's map has** (an effective clone), except that it paints the alpine and treeline bands in their own colours on the slopes. Closure zones wait for a data source (Kaden chose to leave them out for now).
62. (Dec 18) Like Avalanche Canada's map, the avalanche layer shows **Mountain Conditions Reports** (guides' reports, their own pin and switch), **this season's fatal incidents** (their own pin and switch, Avalanche Canada's description, details and photos, linking to the full report), and **Special Public Avalanche Warnings** (the warned areas outlined in Avalanche Canada's red, and a link card first in the details when the pin is inside one). The Ice Climbing Atlas waits for a data source.

## Changed

- Rule 1 was: "(Nov 20) The warning icon is the **Notification Centre**. It shows a notification (bell) icon at rest. While a warning is in force it changes to the warning icon; once the warning has passed it goes back to the bell." until Dec 23, 2026 (Kaden: "I want to make the current app have the same scheme" as the always-3D mockup).
- Rule 2 was: "(Nov 20) The **layer name** stays at the top and describes the layer it is on. Below it: how old the data is, and when the next update should arrive. The run number is dropped. Layers we can refresh whenever show when the next refresh will happen." until Dec 23, 2026 (Kaden: "I want to make the current app have the same scheme" as the always-3D mockup).
- Rule 3 was: "(Nov 20) The **source button** (right of the layer name) is always shown, even with only one source. It lists the sources that can be used for the layer." until Dec 23, 2026 (Kaden: "I want to make the current app have the same scheme" as the always-3D mockup).
- Rule 6 was: "(Nov 20) The button at the top right is the **app settings** button, drawn as a **gear**." until Dec 23, 2026 (Kaden: "I want to make the current app have the same scheme" as the always-3D mockup).
- Rule 8 was: "(Nov 20) **Search** is its own map button above locate. The **map layers button stays**, with a panel of three parts: **View** (2D | 3D switch), **Ground** (big tiles, one at a time: Terrain | Satellite; Plain is gone since Nov 22) and **Overlays** (toggle tiles: Trails, huts and campsites; Peaks; Contour lines; Small roads; Ski resorts; Park boundaries; Regional boundaries; Municipal boundaries; Weather stations; Rain/snow line; Freezing line). The Rain/snow line and Freezing line tiles are real switches since Nov 22 (no "Soon"); Weather listens to them. Ground is on the Routes layer only since Dec 22 (rule 26)." until Dec 23, 2026 (Kaden: "I want to make the current app have the same scheme" as the always-3D mockup).
- Rule 8a was: "(Nov 20) Map panel details (from the Maps chat, passed on by Kaden): a **Sync map day/night time** toggle (it was called Sun and shadows) sits with the Ground tiles: the map's sun and shadows follow the time scrubber. It works on Terrain and on Satellite. **3D buildings** is a small option under the View switch, greyed out in 2D. The panel remembers its choices. Nothing in the panel appears or disappears when a button is pressed." until Dec 23, 2026 (Kaden: "I want to make the current app have the same scheme" as the always-3D mockup).
- Rule 9 was: "(Nov 20, tightened Nov 21) The pin shows only, in this order: **location name · layer data value · elevation**. Where there is no actual place name, the location is what the ground is ("Alpine", "Glacier", "Forest", "Grassland", "Treeline", "Wetland", "Beach", "Urban"), as the map draws it. No "You" label, no extra notes (feels-like, snow line and so on). While the data is still loading it shows just a small spinning wheel: no "…" placeholders or partial text." until Dec 23, 2026 (Kaden: "I want to make the current app have the same scheme" as the always-3D mockup).
- Rule 14 was: "(Nov 21) Each layer tile in the layer menu has its **icon on the left and its name on the right**. No colour bars under the name. Approved icons: Map (the map panel's Terrain mountain, Dec 3), Precipitation (cloud with drops), Temperature (thermometer), Wind (curling lines), Radar (rings with a sweep), Avalanche (mountain with tumbling snow), Air quality (haze lines with particles)." until Dec 23, 2026 (Kaden: "I want to make the current app have the same scheme" as the always-3D mockup).
- Rule 15 was: "(Nov 21) When a button or selector opens a window, **the button's shape turns continuously into the window's shape** (box and corner radius together), starting exactly over the button, and shrinks back onto it on close; no pop-up, no jump. Every window works the same way, the notification button included. The layer window grows from the whole top bar bar the layer button sits in (so it includes the source button's area), not just the layer label. 0.4 s to open (closing takes 80% of that). The speed slider is gone." until Dec 23, 2026 (Kaden: "I want to make the current app have the same scheme" as the always-3D mockup).
- Rule 26 was: "(Nov 22) The map panel's Ground has **Terrain and Satellite**, on the Routes layer only (Dec 22: no other layer shows the picture). The **phone tests button and feature are gone**." until Dec 23, 2026 (Kaden: "I want to make the current app have the same scheme" as the always-3D mockup).
- Rule 29 was: "(Nov 22) In the map panel, **3D buildings is a tile in the 3D ANIMATIONS section** (greyed out in 2D), not under View. The Terrain and Satellite tiles are the same compact size as the other tiles. Every panel has extra room at the bottom so the last row can always be scrolled into view. Every map panel button has an icon beside its name (approved Nov 22): 2D folded map, 3D cube, Terrain mountain, Satellite globe with orbit, Trails/huts/camps tent, Peaks flagged mountain, Contour lines rings, Small roads dashed road, Ski resorts gondola, Park boundaries pine in a dashed ring, Regional boundaries dashed region, Municipal boundaries city skyline, Weather stations mast with wind cups, Rain/snow line (snowflake above, drop below), Freezing line, Day/night sync half sun half moon, 3D buildings, Clouds." until Dec 23, 2026 (Kaden: "I want to make the current app have the same scheme" as the always-3D mockup).
- Rule 33 was: "(Dec 12) The **Routes** layer is the one condition layer with no weather: the map in its own colours, with its trails. It took the place of the Map layer, which Kaden removed as redundant." until Dec 23, 2026 (Kaden: "You can make the route layer the same as the trip section").
- Rule 34 was: "(Dec 3) Layer tiles are **never greyed out**. A layer with no data where you are looking shows the grey map there (for now)." until Dec 23, 2026 (Kaden: "I want to make the current app have the same scheme" as the always-3D mockup).
- Rule 51 was: "(Dec 15) **The Summary layer**: three big numbers at the top (Temperature, Precipitation with the freezing level under it, Wind), then a section per layer drawn by that layer itself (its value and its own bars; Avalanche its danger table). No chart and no map colours of its own: the grey base map with the pin." until Dec 23, 2026 (Kaden: "I want to make the current app have the same scheme" as the always-3D mockup).
- Rule 55 was: "(Dec 15) **Routes**: hikes start and end at logical places (car parks, trailheads, lodges, ski areas, campsites, roads). "Reverse direction" sits beside One way / Out and back / Loop. The picked route's card lists its key points as tiles (Temp, Snow, Wind, and Watch only when it matters) with the arrival time; no hint texts. The info line gives resolution and accuracy (heights every 20 m, trail ±5–10 m: distance ±3 %, climb ±10 %, time ±25 %). Towns on the map are warm grey, not purple." until Dec 23, 2026 (Kaden: "I want to make the current app have the same scheme" as the always-3D mockup).
- Rule 57 was: "(Dec 15) **How it's calculated** on every layer (and Routes and Summary): equations typeset as maths, each symbol named, and the sources cited at the end." until Dec 23, 2026 (Kaden: "I'd like a 'how it's calculated' bottom on each page that has calculations").
- Rule 56: with no route picked, the route was the pin up to the nearest peak and down to the valley floor, until Dec 22, 2026 (Kaden: "It should actually go peak <- pin -> base").
- Rule 27 also had Wind, Saved data wall (a wall that forms around the saved area, like the Great Wall of China), Water (waves and moving water) and Trees, until Dec 22, 2026 (Kaden removed them; all but Wind did nothing yet).
- Rule 26 offered Terrain and Satellite on every layer, until Dec 22, 2026.
- Rule 46 named the precipitation rows Alpine, Mid, Base until Dec 15, 2026 (Kaden, Round 7: the top row reads Peak).
- Rule 48 was: "(Dec 15) **The forecast summary** shows one row per layer, for the pin only: the layer's value in a box on the left, its bars to the right on one shared time line." until Dec 16, 2026 (Kaden, Rounds 7–9: Summary is a layer, rule 51).
- Rule 33 was: "(Dec 3) There is a condition layer called **Map**: it shows just the map data (terrain or satellite, in its own colours), with no weather. It takes the place of an on/off switch for the condition layer." until Dec 12, 2026 (Kaden: the Routes layer is all that's needed, the Map layer is redundant).
- Rule 4 (Dec 3 wording): "a model chosen by hand starts the chain there where it holds the screen; where it does not, Auto stands in and the top bar says 'HRDPS does not cover this view'", and the model menu listed only the screen's models (ECMWF IFS for precipitation only), until Dec 5 (rules 36 to 40).

- Rules 8 and 27: unbuilt tiles were shown dimmed and marked "Soon", until Nov 22.

- Rule 8: Ground had three tiles, Plain | Shaded terrain | Satellite (Satellite dimmed "Soon" until it worked), and rule 8a greyed the sun toggle out on Plain, until Nov 22.
- Rule 9 showed nothing at all while loading, for a few hours on Nov 21, before the spinning wheel.
- Rule 9 also showed the layer's own extra notes ("feels −6", "0 °C at 1,150 m", "snow line") and "…" while loading, until Nov 21.
- Rule 4 said Auto only appears where a layer has several sources, until Nov 21.
- Rule 4 said Auto works two ways (the best model for each time; every source with good data for the area), until Dec 3, 2026 (Auto now also picks the best model for the area being looked at).
- Rule 8: Boundaries was one tile (with Parks, Provincial and regional, Municipal options in a row that opened under it) until Nov 20; it is now three tiles. Rule 8a also had option rows for trail names, peak heights and boundary kinds that opened under their tiles (until Nov 20).
- Rule 8 was: "Search sits where the map layers button is. The map layers' settings move into the settings window." (Nov 20, until later the same day)
- Rule 9 was: "The pin on the user's location shows just the layer's data (temperature, wind speed and so on) and the elevation. No 'You' label." (Nov 20, until later the same day)
