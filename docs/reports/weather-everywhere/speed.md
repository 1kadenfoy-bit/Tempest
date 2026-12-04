# Weather everywhere: speed (Dec 4, 2026, globe task 8)

Build machine (software drawing, a stand-in for the phone), 390 × 844.
`main` and the branch run back to back.

## The ?perf tour (recorded weather "default", close in over BC)

| Step | main | branch |
| --- | --- | --- |
| Load: first weather | 5.5 s | 4.9 s |
| Pan | 3.5 fps | 3.7 fps |
| Pinch | 3.7 fps | 4.1 fps |
| Drag time | 4.4 fps, caught up 0.58 s after | 4.4 fps, caught up 0.59 s after |
| Play | 8.1 fps, each step 0.37 s after it came | 6.4 fps, each step 0.32 s after it came |
| Switch layers | 32.4 fps | 34.8 fps |
| Idle | 0 map draws | 0 map draws |
| Point-service calls (Load, Draw) | 108, 176 | 108, 176 |

Close in, nothing changed: the differences are within run-to-run noise on
this machine (an earlier main run gave Play 6.7 fps).

## Zoomed out (timed by hand; recorded weather "everywhere")

Time from the jump until the map's weather is ready, what it downloaded,
and two pans of the map.

| Layer | View | main | branch |
| --- | --- | --- | --- |
| Precipitation | North America, zoom 3 | 2.5 s, 0.7 MB (BC only), pan 9.6 fps | 3.2 s, 2.4 MB, pan 5.6 fps |
| Precipitation | 180° line, zoom 3.5 | nothing drawn | 1.0 s, 1.8 MB, pan 9.3 fps |
| Temperature | North America, zoom 3 | nothing drawn | 1.4 s, 1.2 MB, pan 9.1 fps |
| Temperature | 180° line, zoom 3.5 | nothing drawn | 1.8 s, 1.2 MB, pan 11.3 fps |
| Wind | North America, zoom 3 | nothing drawn | 4.3 s, 1.9 MB, pan 7.2 fps |
| Wind | 180° line, zoom 3.5 | nothing drawn | 1.3 s, 1.4 MB, pan 9.4 fps |

- Zoomed out the map makes **no point-service calls** (Weather rule 2):
  temperature and wind read the map files, like rain.
- **The cost:** the colours now cover the whole screen, so rain zoomed out
  over North America downloads about three times what BC alone did, and
  panning it is slower on this machine (5.6 against 9.6 frames a second).
- Wide reads use 64 kB blocks: for a third of the Earth's wind, 44 requests
  and 3.2 s instead of 212 requests and 12.9 s with 8 kB blocks (2.6 MB
  against 1.7 MB).

Kaden checks `?perf` on the iPhone, zoomed out and over BC.
