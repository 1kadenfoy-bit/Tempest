# Kaden's rules: Maps

How Kaden wants this section to behave and look, in his words where possible.
The Maps chat keeps this list up to date (`docs/sections/README.md`). One rule per
line, numbered, with the date. When he changes his mind, the rule is edited and
the old wording moves to "Changed".

## Views

1. The map is always in 3D: there is no 2D | 3D switch. The compass shows only when there is something to put right: it turns a turned map north up, and leans back a map that looks straight down. Two fingers tilt the map to look straight down. (Nov 20, 2026: opens in 3D; always since Dec 23; Dec 24)
25. The map is a globe: zoom out to see the whole Earth and look anywhere in the world. Areas keep their true size and shape, never stretched. BC keeps all its detail. The map comes from Protomaps' map for the whole globe, BC included. Plan: docs/tasks/globe.md. (Dec 3, 2026)
26. With day/night sync on, the day, dusk, night and mountain shadows still show under a weather layer. (Dec 3, 2026)
27. The sun, the night and the mountain shadows work anywhere on the globe; zoomed out, the night side of the Earth darkens along the real line between day and night. (Dec 3, 2026)

## Colours and look

2. Dark mode must not be too dark; it should be easy to see things on it. (Nov 20, 2026)
3. The ground is coloured by a short list of terrain types that matter for outdoor conditions: forest, treeline, alpine, glacier, grass and fields (farmland counts as grass), wetland, sand, and urban (everything built by people is one colour). The BC treeline and alpine zones are the official ones. A city must never look like forest. The list is in docs/reports/maps-terrain/terrain-colours.md. (Nov 20, 2026)
4. The three zones (forest, treeline, alpine) look clearly distinct from each other. The aesthetic is "almost cartoonish". (Nov 20, 2026)

7. Never assume a terrain type. Terrain colours come only from real data, and where there is no data the ground stays plain. (Nov 20, 2026)
8. The three zones come from the BC government's biogeoclimatic (BEC) map: alpine, parkland (the treeline mix) and forest, as issued. (Nov 20, 2026)
10. Natural terrain types (forest, treeline, alpine and the rest) blend smoothly into each other along their edges, with rounded, not sharp, corners, so the map looks natural; urban areas stay crisp. (Nov 20, 2026)
14. Lakes, rivers and the sea are a clear blue, not black, under every layer. (Nov 20, 2026)
15. Glaciers come from the BC government's outlines, with rounded edges, not from OpenStreetMap. (Nov 20, 2026)
16. Roads are drawn a bit narrower than Protomaps draws them (about 30% less). (Nov 21, 2026)
17. Water gets a sun glint and sheen like the video (Geographical Adventures). No glare or shine ever washes the map out or makes labels or the map hard to read; the shine is on water only. (Nov 22, 2026)
18. Sun and shadows must never wash the map out, on the light theme or the dark one: at night the map takes an even, bluish dusk with its colours kept. (Nov 21, 2026)
19. The map looks like Sebastian Lague's game Geographical Adventures, on our real BC data: soft sun, warm-to-cool tinted shadows (never grey), contrast, relief that still shows on flat-lit ground, a hazy sky and fading distance in 3D, and glinting water. Both Terrain and Satellite get it; Terrain keeps its terrain-type colours, Satellite uses the picture. The sky is the same for both. (Nov 22, 2026)
20. The sun and shadows button sets the map to the time of day on the scrubber. At night (say 3 am) the map is dark but still readable. By day it looks as it does now, plus the mountains' cast shadows, in the direction the sun is. (Nov 22, 2026)
21. There is no tuning panel or Tune button on the map page any more (removed Nov 27, 2026). The look it settled stays fixed (rule 23), and what its switches did (satellite, sun and shadows, overlays) is in the map panel.
22. The map is shown in 2D while a shape is drawn for offline saving (the tilt comes back afterwards). One finger draws, two fingers pan and zoom. (Nov 22, 2026)
23. The map's settings (until Kaden changes them): haze 0.85, relief strength 1.2, shadow and light tint 0.55, mountain shadows 0.65, bloom 0.65. (Nov 22, 2026)
24. Every combination (dark or light theme; day/night sync off, by day, at dusk or at night; any layer or none) keeps the desired look, and the map's details stay easy to read. The map keeps its **own natural colours under every weather layer**, with the weather's colour drawn over them; the grey map is gone. The glow is only a hint on the light theme and is softened under a weather layer; the night is a clear blue dusk on both themes. (Nov 27, 2026; natural under every layer from Dec 23)
29. The glow is drawn under the pin's label: the label stays plain whatever is behind it (it used to pick up a faint tint over bright map). Kaden chose this with performance fix 1, which draws the glow on the graphics chip: "I notice almost no difference." (Dec 11, 2026)

## The Map panel

11. The Map options panel has Overlays (toggles): trails, huts and campsites; peaks; contour lines; small roads; ski resorts; boundaries; weather stations; rain/snow line; freezing line. Light, buildings and clouds: day/night sync, 3D buildings, clouds. Ground, on Find, Trips and the plain Map layer only: Terrain or Satellite (one at a time). (Nov 22, 2026; Dec 22; Dec 23)
12. Day and night with shadows: the sun lights the terrain and the map darkens at night, following the time scrubber. (Nov 20, 2026; the cast shadows are done, see rule 20)
13. The rain/snow line and freezing line hold still when zooming, like contour lines (built Dec 22: Weather rule 20). (Nov 20, 2026)
39. The satellite picture covers the whole world, as sharp as the free source allows (about 10 m a pixel), and is offered on Find, Trips and the plain Map layer only, where no weather covers the map. (Dec 22, 2026; Dec 23, Dec 24)
40. Regional and municipal boundaries are easy to see on every layer: regional ones a heavier long dash and dot, municipal ones a thinner short dash, both neutral, with a soft edge. (Dec 22, 2026)
41. 3D buildings show from well further out (about zoom 11.5; they began at 14), drawn taller while far away and at their true height close in. (Dec 22, 2026)
42. Ski resorts (Map panel switch): runs are drawn as wide as they are on the ground, green, blue and black by difficulty, black with a yellow dash for experts; lifts are obvious, red with their towers and name. Inside a resort the trails and small roads step aside and the contour lines fade. A tap on a lift shows its length, climb and top; a tap on a resort's name its lifts, heights and the colour key. Every downhill resort in the world. (Dec 22, 2026: "For ski resort I pick A") A lift has one name, the English one, never a second name after it. (Dec 24, 2026: "too much text")

## Labels and map features

5. Peak names show like they used to, but a bit further zoomed out, with the peak's elevation under the name. (Nov 20, 2026)
6. Trails and huts are shown on the map, with their names. (Nov 20, 2026)
9. Tapping near a named peak, hut or trail puts the pin on that named place and uses its name. (Nov 20, 2026)
71. The pin stands on its spot on the 3D ground from the moment it is placed, and stays there when the ground's finer heights arrive, also with the map standing still. (Kaden, Dec 27, 2026: "pin locations seem to not look correctly located when placed (like floating or just off of location)")
28. Search finds places worldwide: BC's own names come first, then the rest of the world's (Open-Meteo's place search). Outside BC the pin takes the name of the nearest place the map labels, and if there is none, what the ground is, as the map draws it. (Dec 4, 2026)

## Routes

30. Hikes, like AllTrails or Garmin, live on Find and Trips, opened from the Map layer's card (Interface rule 63). Picking or making a route opens its trip page (Interface rule 67): the route highlighted on the map, the walk drawn over the clock with arrival times at the stops (from a pace estimate), and the route's own numbers. A 3D picture of the mountain, drawn from the real terrain, stands for each route, as there are no photos. (Kaden, Dec 11 to 12, 2026; Dec 23)
31. Find has a filter window: a search that looks up all hikes, where to (peak, lake, waterfall, view, hut or camp), length and climb. The list is the hikes near the middle of the map, closest first. A pencil draws your own route: tap points on the map, following the trails or in straight lines. (Kaden, Dec 11, 2026, concept D; Dec 23; waterfall and view added Dec 25, our choice with rule 70)
32. Find and Trips show the map alone, with no weather over it, and so does the plain Map layer they open from (rule 53). (Kaden, Dec 12, 2026: "the route layer is all that's needed"; pages since Dec 23)
33. Drawing with Follow trails puts each point on the trail, so the route never has short pieces off the trail, and it finds a way along the trails between points rather than giving up. The route's distance, climb, descent and time show live while drawing. (Kaden, Dec 12, 2026)
34. The search finds hikes, not only single trails: most hikes use several trails named differently, so a hike to a place (a peak, lake, hut or campsite) is listed by the place's name with the trails it follows. (Kaden, Dec 12, 2026)
35. The route's stops include peaks, campsites, water sources, the highest point and the lowest point, and each kind can be switched on or off on the trip page. (Kaden, Dec 12, 2026)
36. A route can be made out and back, one way, or a loop that comes back by other trails. (Kaden, Dec 13, 2026)
37. The elevation graph shows the slope along the route, redder the steeper it gets. (Kaden, Dec 13, 2026)
38. The length and climb filters are two-sided sliders; the two ends cannot pass each other. (Kaden, Dec 13, 2026)
41. A route can be changed after it is picked: Edit on its trip page. (Kaden, Dec 22, 2026)
43. Any route, drawn and edited ones too, can be saved for later ("like a favourites, or bucket list"). (Kaden, Dec 22, 2026)
44. There is a list of completed hikes. (Kaden, Dec 22, 2026)
45. The map and a picked route use the finest ground there is, everywhere in the world: detailed government surveys where they exist, and elsewhere a worldwide model. Recording a hike with the watch is not a way to fill gaps: the app is for planning trips not yet done. (Kaden, Dec 22 to 23, 2026)
69. A route's trip page has a button that sends it to Garmin Connect, for the watch: the whole walk with its heights and stops, and every bend of the trail. (Kaden, Dec 25, 2026: "There should be a button to export it to my garmin"; "look at how course the saved file is vs the garmin trail")
70. The hikes are complete ones, all over Canada, with proper names: each starts where people really start (a trailhead, a car park, a bus stop, a ferry, the top of a gondola), goes to a real place, round a loop or along a named trail to its end, and stays on mapped trails. Never one that starts half way up a mountain and goes to a random ridge. The parks' own trails, names and ratings are used where they publish them. (Kaden, Dec 25, 2026: "actually create a true set of complete hikes in Canada! It should be better than alltrails or garmin trails"; "Parks Canada could also be a good resource")

## Like the mockup (Dec 23)

46. The mountains look like the always-3D mockup's: green forest with the grain of trees, rock above it, snow above the day's snow line, and ridge behind ridge fading into the distance. The snow line is the app's own estimate (rule 58), and How it's calculated on the map options says so. (Kaden, Dec 23, 2026: "Yes make the map like the mock up") The ground is drawn about twice as far away as at first. (Dec 24, 2026: see farther)
47. On the layers whose value depends on height, up to three peaks in view show their own value and name. A peak's tag never stands on a ski resort's name, so a tap there opens the resort. (Dec 23, 2026) (Dec 24: Kaden likes these; no height slider)
48. There is no button for the whole region; the map is moved by hand. (Dec 24, 2026)
49. **Towns look like towns.** Built-up ground is one quiet grey (cream in light), out to the edges of the blocks and the streets between them, never forest; parks, playing fields and woods inside a town keep their own green; streets are clearer than the ground they cross; shops and offices have no icons. (Kaden, Dec 24, 2026: "The maps look okay in forests but cities need to be improved")
50. 3D buildings are on unless switched off, coloured by height. (Dec 24, 2026, our choice for rule 49; they were off until then) Close in, from about zoom 15, they have windows, lit at night. (Dec 24, 2026: more real, with windows, if not too heavy)
51. City streets with a walking or cycling lane are not offered as hikes in Find; typing a street's name still finds it. (Dec 24, 2026, our choice for rule 49)
52. The ground never turns to plain haze close in, however high the ground is. (Kaden, Dec 24, 2026: "Zooming in close the map bugs out and goes all white")

## From the 29 comments (Dec 24)

53. **Map** is the first layer: the map in its own colours with no weather on it. (Kaden, Dec 24, 2026)
54. With no route picked, the route the cards make up is on the map as a thin dashed line, from about zoom 10, on the layers with an Along the route graph. It goes from the pin up to the top of the slope it stands on, and down to the valley under it. A pin on a peak or in a valley stays there: it never goes on to a higher peak or a lower valley. Under a bowl, the line goes on past the bowl's floor to the valley below it. (Kaden, Dec 24, 26 and 27, 2026: "the peak valley auto selector should be a bit more aggressive for the valley. I find it stops like at the base of bowls. This is just a tweak.")
55. In the dark look the map itself is sunny while the sun is up at the time shown, and dark after sunset; the cards and buttons stay dark. (Kaden, Dec 24, 2026)

## 3D landscapes (Dec 24)

Tried by Kaden on the preview the same day: "Okay I like these environments."

56. Close in around The Black Tusk, single 3D trees stand where a satellite survey saw them, as tall as it measured: many in the forest, fewer toward the treeline, none on lakes or lava. They show the day's snow, and are part see-through under a weather layer and with a hike on the map. "3D landscapes" (until later that day "3D trees (Black Tusk)") in Map options switches them off. (Kaden, Dec 24, 2026: "How hard would it be to make actual trees?", and on the first look: "I like the look of this!!!!")
57. The forest in the valleys is thick: where the survey shows tall, unbroken forest, trees fill the gaps between those it saw one by one. (Kaden, Dec 24, 2026: "Can we make the forest more dense at the valleys?")
58. The ground has the colour it likely has that day: forest green, and white wherever snow lies. Where the white begins comes from the models' snow depth and the weather stations nearby that measure snow, and differs from valley to valley. (Kaden, Dec 24, 2026: "where ever there is snow on the ground and like it to be white. Figuring out this transition should be done in a somewhat accurate manner")
59. The 3D trees show from far off, nearly 30 km, fading into the haze as the ground does, and clearings in the forest show as clearings. (Kaden, Dec 24, 2026: "I'd like the trees to be visible from an even farther distance"; Dec 27: "it would be nice to display 3d objects farther away")
60. **Everywhere in Canada the map has its own landscape in 3D**, where it really is: coastal rainforest (cedars, ferns), dry interior (ponderosa pines, golden grass, sagebrush), high alpine (wind-bent trees, larches, flowers, boulders), northern spruce (thin spruce, bog), leafy forest (maples and birches), prairie (wheat, canola, bales, aspens) and Arctic tundra (no trees). The ground has the matching colours. Roads, houses, water and towns stay clear. (Kaden, Dec 24, 2026, on the demo of the seven: "I like all of those! Implement them!") Outside The Black Tusk's surveyed trees, what grows is real and each plant's exact place is ours.
61. The landscapes wear the season of the day on the time line: fresh spring green with the first flowers, summer green, fall colours, bare trees. "Season of the landscapes" in Map options shows another season, as a picture only, until the app is opened again; picked winter is white everywhere, picked summer and fall have no snow, and picked spring has it left on the high ground of the west only, 300 m below the treeline and up. (Dec 24, 2026, our choice: the demo had the three seasons, and the time line reaches only two weeks; spring added Dec 30, Kaden: "the season landscape is missing spring")
62. In 3D the map comes two steps closer than before, to stand among the trees. (Dec 24, 2026, our choice for rule 60)
63. Where the landscapes are drawn, a town's ground is lawns and paving, more paved the more built up it is, never plain white, and the ground keeps its colour however the map leans. The town colours of rule 49 stay where there are no landscapes. (Kaden, Dec 24, 2026: "Building cases ground to just be white. It looks weird"; "Color's of the ground change depending on the tilt")
64. One landscape gives way to the next gradually: the treeline and the forest's borders wander up and down the slopes, and the trees of both sides mix. (Kaden, Dec 24, 2026: "The boundary between regions should be a bit more natural. You can see the tree line as a line across the contour line")
65. Snow shows as soon as anything is known of it: first from the stations that measure it, or from the lines worked out earlier that day, then from the forecast. (Dec 24, 2026, after Kaden found Garibaldi green with snow on the highway)

## Tried in the live app (Dec 24)

66. Zooming in close never ends the app. The 3D ground holds a quarter of the graphics memory it did. (Kaden, Dec 24, 2026: "it crashes if I zoom in close")
67. The app opens on you. After a crash it opens where the map was, with its pin; left, closed or loaded again by hand, it opens on you. (Kaden, Dec 24, 2026: "if the app crashes it opens where you were last looking")
68. The ground keeps its colours all the way out: forest, fields, tundra and snow look from the whole country as they do close in, only smaller, with the forest green showing through the snow once its trees are too small to stand alone. Canada only for now; elsewhere the map keeps its flat colours, with the day's snow. (Kaden, Dec 24, 2026: "If it's white from snow it should stay that as it goes out"; "I want to keep that visualization as you zoom way out (all the way)"; "let's just focus on canada for now")
69. The weather never stays gone from the map. When the phone takes the map's drawing away (short of graphics memory, most often in the background), the app loads itself again by itself and comes back with the same layer, place and time; with Find or a trip open it waits for the map. (Kaden, Dec 24, 2026: "The cloud seems back now that it reloaded")

## Roofs (Dec 30)

72. 3D buildings have roofs: close in, shingles on houses and gravel with seams and vents on larger ones; white with snow where the ground around them is white, from as far out as the buildings show. (Kaden, Dec 27, 2026: "Like a snowy room dry roof or dry roof")
73. The landscapes are drawn in the USA as in Canada, with four of its own: desert (saguaros, sagebrush on sand), chaparral (oaks, golden hills), the warm south (pines, palms, green bushes in winter) and Hawaii (palms, rainforest). Farmland there has corn too. (Kaden, Dec 27, 2026: "make all of North America unified... (data, environmental 3d models, etc)")
74. Things in 3D never appear all at once: trees grow out of the ground over about a second when their piece of the map comes, sparse ones first over the whole view and then the full forest, and those they replace go back only as they rise. Buildings rise as the map comes closer, from zoom 11. (Kaden, Dec 27, 2026: "I'd like to minimize popin")

## Waves on the water (Dec 31)

75. The sea and lakes have the forecast's waves on every layer that shows the map's own water, as the mountains have their snow: crests from zoom 8, the 3D sea close in. They move while the map does, then settle within a few seconds and stand still, so that a map left alone draws nothing (battery). A switch in the Map panel puts them away. (Kaden, Dec 27, 2026: "having the wave layers on the water might be a nice default layer. Like having snow on the landscape". When they move, the zoom, the switch and the layers left out are our choices.)

## Changed

- Rule 54's line went to the nearest named peak at least 150 m higher within 15 km, and to the lowest ground within 3 km, until Dec 26, 2026 (Kaden: "If you select a peak it often just finds a higher peak to go to, same with the valley. Instead it should just have the pin be at the peak or valley. Also sometimes it finds mountains and valleys that make no sense").
- Rule 1 said: "The compass turns the map north up; a second tap looks straight down." until Dec 24, 2026 (Kaden: fewer buttons on the map, so the compass goes once north is up).
- Rule 39 was: "The satellite picture covers the whole world, as sharp as the free source allows (about 10 m a pixel), and is offered on Find and Trips only, where no weather covers the map. (Dec 22, 2026; Dec 23)" until Dec 24, 2026 (the plain Map layer has no weather either).
- Rule 32 was: "Find and Trips show the map alone, with no weather over it: there is no separate Map layer. (Kaden, Dec 12, 2026: "the route layer is all that's needed"; tabs since Dec 23)" until Dec 24, 2026 (Kaden: a plain map with no weather, as its own layer).
- Rule 42 was: "Ski resorts (Map panel switch): runs are drawn as wide as they are on the ground, green, blue and black by difficulty, black with a yellow dash for experts; lifts are obvious, red with their towers and name. Inside a resort the trails and small roads step aside and the contour lines fade. A tap on a lift shows its length, climb and top; a tap on a resort's name its lifts, heights and the colour key. Every downhill resort in the world. (Dec 22, 2026: "For ski resort I pick A")" until Dec 24, 2026 (Kaden: one name for each lift).
- Rule 46 was: "The mountains look like the always-3D mockup's: green forest with the grain of trees, rock above it, snow above the day's snow line, and ridge behind ridge fading into the distance. The snow line is the app's own estimate from the models' snow depth, and How it's calculated on the map options says so. (Kaden, Dec 23, 2026: "Yes make the map like the mock up")" until Dec 24, 2026 (Kaden: see farther).
- Rule 47 was: "On the layers whose value depends on height, up to three peaks in view show their own value, and a height tag at the right gives the pin's place higher or lower. A peak's tag never stands on a ski resort's name, so a tap there opens the resort. (Dec 23, 2026)" until Dec 24, 2026 (Kaden: the height slider is "not super useful").
- Rule 48 was: "A zoom-out button goes from the mountain to the region around it, and back to exactly where the map was. (Dec 23, 2026)" until Dec 24, 2026 (Kaden: remove the button).
- Rule 50 was: "3D buildings are on unless switched off, coloured by height. (Dec 24, 2026, our choice for rule 49; they were off until then)" until Dec 24, 2026 (Kaden: more real buildings, with windows).
- Rule 1 was: "The map opens in 3D by default. (Nov 20, 2026)" until Dec 23, 2026 (Kaden: "Yes make the map like the mock up").
- Rule 26 was: "With day/night sync on, the day, dusk, night and mountain shadows still show under a condition layer, over the grey map. (Dec 3, 2026)" until Dec 23, 2026 (Kaden: "Yes make the map like the mock up").
- Rule 14 was: "Lakes, rivers and the sea are a clear blue, not black, on the Map layer. Under any other condition layer they are a grey blue (rule 24). (Nov 20, 2026; grey blue under a layer from Dec 3)" until Dec 23, 2026 (Kaden: "Yes make the map like the mock up").
- Rule 24 was: "Every combination (dark or light theme; day/night sync off, by day, at dusk or at night; the Map layer or another condition layer) keeps the desired look, and the map's details stay easy to read. Under a condition layer other than Map, the map is grey (terrain colours, roads, labels and the satellite picture), with water a grey blue, so the layer's colours are the only colour on screen and gaps in its data show; the relief shading stays, in grey. The Map layer shows the map in its own colours. The glow is only a hint on the light theme and is softened under a condition layer; the night is a clear blue dusk on both themes. (Nov 27, 2026; grey map from Dec 3)" until Dec 23, 2026 (Kaden: "Yes make the map like the mock up").
- Rule 29 was: "The glow is drawn under the pin's label: the label stays the plain dark chip whatever is behind it (it used to pick up a faint tint over bright map). Kaden chose this with performance fix 1, which draws the glow on the graphics chip: "I notice almost no difference." (Dec 11, 2026)" until Dec 23, 2026 (Kaden: "Yes make the map like the mock up").
- Rule 11 was: "The Map panel has three parts. View: a 2D | 3D switch. Ground, on the Routes layer only: Terrain or Satellite (one at a time). Overlays (toggles): trails, huts and campsites; peaks; contour lines; small roads; ski resorts; boundaries; weather stations; rain/snow line; freezing line. 3D animations: day/night sync, 3D buildings, clouds. (Nov 22, 2026; Dec 22)" until Dec 23, 2026 (Kaden: "Yes make the map like the mock up").
- Rule 39 was: "The satellite picture covers the whole world, as sharp as the free source allows (about 10 m a pixel), and is offered on the Routes layer only, the one layer that shows it. (Dec 22, 2026)" until Dec 23, 2026 (Kaden: "Yes make the map like the mock up").
- Rule 30 was: "A Routes layer, like AllTrails or Garmin: not weather. All the route parts live in the layer's card at the bottom. Picking or making a route shows a summary: the route highlighted on the map, an elevation graph of the whole trip with arrival times at the key points (from a pace estimate), and a card per key point. A route-shape picture stands for each route, as there are no photos. (Kaden, Dec 11 to 12, 2026, concept E on the mockup board)" until Dec 23, 2026 (Kaden: "You can make the route layer the same as the trip section").
- Rule 31 was: "The card opens on a search bar that looks up all hikes, then filters for length, climb and activity, then a list of the routes in the map area, closest first, each with its shape. A pencil draws your own route: tap points on the map, following the trails or in straight lines. (Kaden, Dec 11, 2026, concept D; built Dec 12)" until Dec 23, 2026 (Kaden: "You can make the route layer the same as the trip section").
- Rule 32 was: "The Routes layer is the one layer of the map alone: there is no separate Map layer. (Kaden, Dec 12, 2026: "the route layer is all that's needed")" until Dec 23, 2026 (Kaden: "You can make the route layer the same as the trip section").
- Rule 35 was: "The route's points include peaks, campsites, water sources, the highest point and the lowest point, and each kind can be switched on or off in the card. (Kaden, Dec 12, 2026)" until Dec 23, 2026 (Kaden: "You can make the route layer the same as the trip section").
- Rule 41 was: "A route can be changed after it is picked: a pencil on its card, beside the close button. (Kaden, Dec 22, 2026)" until Dec 23, 2026 (Kaden: "You can make the route layer the same as the trip section").
- Rule 11 offered Terrain or Satellite on every layer, until Dec 22, 2026 (Kaden: Satellite is only ever used on Routes).

- Rule 31 said "Still to come: search all hikes, a list of the routes in the map area with filters for length, elevation and activity (hiking, skiing, camping, canoe and kayak), and a pencil to draw your own route (concept D)." until Dec 12, 2026 (built). Skiing and canoe/kayak are not offered: the map's trail data does not say which trails are ski tours or paddling routes. The pencil sits beside the search in the card rather than on the map, where it met the map's buttons.

- Rule 24 said "the terrain colours are quietened (not hidden) under such a layer so the weather colours read true", until Dec 3, 2026 (under a condition layer the map is now grey, with water a grey blue).
- Rule 14 said only "Lakes, rivers and the sea are a clear blue, not black.", until Dec 3, 2026 (under a condition layer water is a grey blue).
- Rule 21 was: "There is a temporary tuning panel on the map page (a Tune button). It is now mainly for the wind's look (Effects rule 7), with the wind sliders first; below them stay: overlays off (the map's peaks, trails and so on), weather layers off (the weather fills, wind flow, lines, avalanche, smoke and radar), satellite on, sun and shadows, and sliders for haze, lighting and bloom. It goes away once the look is settled. (Nov 22, 2026; wind added Nov 27)" until Nov 27, 2026 (Kaden removed the Tune button).
- Rule 21 was: "There is a temporary tuning panel on the map page (a Tune button) with: overlays off (the map's peaks, trails and so on), weather layers off (the weather fills, wind flow, lines, avalanche, smoke and radar), satellite on, sun and shadows, and sliders for haze, lighting and bloom, so Kaden can play with the design. It goes away once the look is settled." until Nov 27, 2026 (the panel now tunes the wind's look first).
- Rule 59 said "The 3D trees show from far off, about 20 km" until Dec 31, 2026 (now nearly 30).
- Rule 12 said "Cast shadows are for later." until Nov 26, 2026 (they are built: rule 20).
- Rule 11 was: "The Map panel has three parts. View: a 2D | 3D switch. Ground: Plain, Shaded terrain or Satellite (one at a time), plus a sun and shadows toggle. Overlays (toggles): trails, huts and campsites; peaks; contour lines; small roads; ski resorts; boundaries; weather stations; rain/snow line; freezing line. Satellite appears only when it works. The buttons and what they call are in docs/reports/maps-settings/panel-spec.md." until Nov 22, 2026 (Plain is gone: Ground is Terrain or Satellite).
- Rule 17 was: "The map looks matte, with no shine or reflective look, including with sun and shadows on. Water may have a slight sheen." until Nov 22, 2026 (the game's water glint is wanted; the earlier glare is what Kaden did not want).
- Rule 10 was: "Natural terrain types blend softly into each other along their edges so the map looks natural; urban areas stay crisp." until Nov 20, 2026 (now also rounded corners, and wider blending).
- Rule 3 was: "The ground is coloured by terrain type: forest in green, alpine \"rocky\", the treeline a mix of the two, and every other type the map software knows (cities, farmland, glaciers, sand and so on) has its own colour. A city must never look like forest. The full list is in docs/reports/maps-terrain/terrain-colours.md." until Nov 20, 2026 (replaced by a short list; farmland is grass and everything built is urban).
- Rule 3 was: "The ground is shaded by terrain type: forest in green, alpine \"rocky\", and the treeline a mix of the two." until Nov 20, 2026 (now every type is coloured).
- Rule 5 was: "Peak names show when zoomed out further than before, and always with the peak's elevation." until Nov 20, 2026 (now: like they used to, a bit further out, elevation under the name).
- Rule 6 was: "Trails and huts are shown on the map." until Nov 20, 2026 (now with their names).
