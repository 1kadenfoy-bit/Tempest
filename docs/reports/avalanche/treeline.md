# Avalanche bands from the trees: checks (Dec 21, 2026)

Kaden asked for the alpine, treeline and below-treeline boundaries to be as accurate as possible, by Avalanche Canada's definitions, only where it forecasts. He chose "Build, bands fixed": the bands come from where the trees stop, and snow burying trees does not move them.

Avalanche Canada's glossary defines the bands by trees, not heights: below treeline is forested; treeline is where sparse forest gives way to open terrain; alpine is open terrain with few or no trees. It publishes no heights.

## How the heights are found

`tools/build-treeline.mjs` reads ESA WorldCover's 2021 tree cover (10 m, read at 40 m) and the map's own ground heights (Mapterhorn, zoom 10), inside Avalanche Canada's forecast areas. For every cell of about 5 by 4.5 km and each way a slope faces (north, east, south, west), from the ground nearby:

- **Treeline starts** at the forest top: the highest 50 m step still half or more forest.
- **Alpine starts** at the tree limit: the highest step still with a tenth or more trees (since Jan 1, 2027: the first step from the forest top up with under 12%; see the end).

Both are found from the summits down, so avalanche paths and cutblocks low on a mountain do not count. Each needs open ground above it (50 m for the forest top, 100 m for the tree limit), so a ski area's cleared runs or a bare summit knob on a forested mountain do not make an alpine: the first build called the top of Mt Seymour alpine from its ski runs. The app blends the cells smoothly and, on the map, uses each slope's own direction. The result is `public/avalanche/treeline.json` (18,682 cells, 520 kB, kept on the phone with the app).

## The check

BC's forest inventory (VRI) is a separate source: the province maps every forest stand and marks treed and alpine land. For seven test areas, each about 8 by 8 km, the table gives the share of each band the inventory calls **treed**, and in brackets the share it calls **alpine**. If the bands are right, below treeline is mostly forest, treeline is a mix, and alpine has almost no trees. "–" means the band hardly appears in that area.

| Area | Method | Below treeline | Treeline | Alpine |
| --- | --- | --- | --- | --- |
| Rogers Pass | Trees (new) | 66% (0%) | 30% (13%) | 2% (60%) |
| Rogers Pass | Typical (before) | 69% (0%) | 43% (6%) | 2% (60%) |
| North Shore (Seymour) | Trees (new) | 92% (0%) | – | – |
| North Shore (Seymour) | Typical (before) | 94% (0%) | 67% (3%) | – |
| Whistler | Trees (new) | 86% (7%) | 17% (78%) | 0% (99%) |
| Whistler | Typical (before) | 91% (1%) | 62% (31%) | 1% (99%) |
| Kootenay Pass | Trees (new) | 86% (0%) | 50% (14%) | – |
| Kootenay Pass | Typical (before) | 90% (0%) | 81% (1%) | – |
| Coquihalla | Trees (new) | 84% (0%) | 30% (0%) | – |
| Coquihalla | Typical (before) | 87% (0%) | 63% (0%) | – |
| Duffey (Joffre) | Trees (new) | 79% (13%) | 20% (73%) | 0% (98%) |
| Duffey (Joffre) | Typical (before) | 87% (4%) | 49% (45%) | 3% (93%) |
| Shames | Trees (new) | 63% (33%) | 5% (95%) | 0% (100%) |
| Shames | Typical (before) | 52% (44%) | 3% (97%) | – |

What it shows:

- **The old treeline band sat too low** almost everywhere: at Kootenay Pass it was 81% forest, at the Coquihalla 63%, at Whistler 62%. It was mostly painted on forest.
- **The new treeline band is a real mix** (30–50% forest) in the interior ranges and the Coquihalla, and the alpine is treeless (0–2% forest) wherever there is real alpine.
- **On the Coast (Whistler, Duffey, Shames)** the inventory calls much of the new treeline band alpine. The inventory draws large shapes here, and its "alpine" includes the parkland where the last trees grow, so this is expected. The satellite pictures below show the band sitting where the forest breaks up.
- **On the North Shore** the forest reaches the summits of Seymour (about 1,450 m), so there is almost no treeline or alpine. The old rule painted treeline above 1,200 m.

## Pictures

In the app, Whistler Mountain at zoom 11.3 on the test ratings (below treeline 1 Low, treeline 2 Moderate, alpine 3 Considerable). The pin on Mt Seymour at 1,316 m reads below treeline:

![Whistler in the app](treeline/app-whistler.png)


Summer satellite pictures (Sentinel-2 cloudless, EOX) with the new bands: below treeline tinted green, treeline yellow, alpine white, and white lines where they meet.

Rogers Pass:

![Rogers Pass](treeline/rogers.jpg)

Duffey (Joffre Lakes):

![Duffey](treeline/duffey.jpg)

Whistler:

![Whistler](treeline/whistler.jpg)

Shames:

![Shames](treeline/shames.jpg)

## The US zones (added Dec 21)

Kaden asked for the same accuracy on the American side. The file now covers all 92 US zones too. Where a centre publishes heights for its bands (NWAC and a few others), the centre's heights are used, as issued. Where it publishes none (Colorado's CAIC, Utah's UAC and most others), the bands come from the trees. Before this, those zones fell back to BC's typical treelines: 2,200 m in Colorado, where the trees reach about 3,500 m, so nearly every slope there was painted alpine. The US has no inventory like BC's that is open to read, so the US check is the pictures.

Berthoud Pass, Colorado (forest top about 3,500 m):

![Berthoud Pass](treeline/berthoud.jpg)

Little Cottonwood Canyon, Utah:

![Little Cottonwood](treeline/cottonwood.jpg)

Alaska is the least sure: thick alder and willow above the conifers reads as open ground, so some Alaskan forest tops come out low.

Winter pictures were not made: the service that finds clear winter Sentinel-2 scenes is blocked from the cloud session.

## Limits

- The tree map is from 2021. Newer burns and cutblocks near the tops can pull a forest top down.
- A cell is about 5 km across. Within it, the heights change only with the direction a slope faces.
- The pin, the route chart and the table use the same heights as the map. The pin uses the direction of its own slope.

## Alpine too high in some areas (Jan 1, 2027)

Kaden: the alpine colour starts higher on the map than the alpine likely does in some areas. Checked against a second BC source, the province's ecosystem zones (BEC, whose alpine and parkland zones are drawn by ecologists), over 12 areas of about 70 by 90 km. Four causes, all in `tools/build-treeline.mjs`:

- **Steep coast peaks** (the Lions, Brunswick, Sky Pilot) read as bush to their summits, and their heights were then kept above every summit: no alpine or treeline at all.
- **Open country with no forest** (the Alaska Range, parts of the Yukon) was treated as forest to the summits, so bare mountains were painted below treeline up to 3,000 m.
- **A few shaded summit pixels** that read as trees pushed the tree limit to the top of the mountain (the Cariboos near McBride: 2,220 m, now 1,940 m).
- **The limit was the highest step** with a tenth of trees, a long thin tail where many mountains are pooled.

Share of the province's alpine painted alpine, and share of what is painted alpine that the province calls alpine:

| Area | Found, before | Found, now | Right, before | Right, now |
| --- | --- | --- | --- | --- |
| Sea to Sky | 86% | 89% | 73% | 71% |
| North Shore and Howe Sound | 78% | 86% | 80% | 75% |
| Duffey | 74% | 80% | 63% | 61% |
| Rogers Pass | 100% | 100% | 56% | 53% |
| Kootenay Pass | 93% | 100% | 27% | 18% |
| Rockies (Banff, Kootenay) | 98% | 99% | 37% | 36% |
| Coquihalla | 2% | 34% | 2% | 14% |
| Cariboos | 85% | 92% | 62% | 59% |
| Shames | 95% | 96% | 60% | 56% |
| Smithers | 92% | 95% | 77% | 72% |
| Vancouver Island | 30% | 77% | 56% | 55% |
| Flathead | 97% | 99% | 37% | 25% |

In the dry interior the province draws its alpine some 150 to 200 m above where the satellite sees the trees end. The ground painted alpine there is open (2 to 6% trees), which is Avalanche Canada's definition, so it stays. The least sure places are low, mostly forested mountains (the Coquihalla, Kootenay Pass).
