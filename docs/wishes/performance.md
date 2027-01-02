# Kaden's rules: Performance

How Kaden wants this section to behave and look, in his words where possible.
The Performance chat keeps this list up to date (`docs/sections/README.md`). One rule per
line, numbered, with the date. When he changes his mind, the rule is edited and
the old wording moves to "Changed".

## Targets

1. The app loads in under 7 seconds, with everything loaded. (Nov 27, 2026)
2. Pan, pinch and tilt: at least 30 frames a second, and the slowest 1% no lower than 24. (Nov 27, 2026)
3. Dragging the time slider or playing keeps up with the map. "Check that the map updates in real time with the play button": Play shows every hour on the map before the clock moves on, on every layer, however slow the source, and the clouds' side view follows the time too. (Nov 27, 2026, changed Dec 27, 2026)
4. Tapping buttons feels instant: 0.1 to 0.2 seconds. (Nov 27, 2026)
5. Switching layers takes under 1 second, at most a momentary hitch. (Nov 27, 2026)
6. The app only works while it is being used. (Nov 27, 2026)
7. Memory stays under what works for Safari. (Nov 27, 2026)
8. Things must feel snappy: clicking and panning feel "live". (Nov 27, 2026)

## The speed test

9. The speed test finds out how long each compute step takes. (Dec 5, 2026)
10. The speed test runs on my phone by itself: it pans, zooms out, switches layers and so on. (Dec 5, 2026)
11. The test goes global, on live weather. (Dec 5, 2026)
12. Part of the test measures what each feature costs. (Dec 5, 2026)
13. When the test runs on my phone, the screen doesn't turn off. (Dec 5, 2026)
14. The test runs in the mountains, around Whistler or Manning Park, not over water and flat ground. (Dec 10, 2026)
15. The test zooms from one mountain in view out to a whole mountain range and back: that is a lot of what I do on a real day. (Dec 10, 2026)
16. The test drops the pin around Whistler, on the top of the mountain and at the bottom, and measures how quickly it shows its forecast and how smoothly the screen keeps drawing. (Dec 10, 2026)

## The recorder

17. A recording tool watches how I use the app and records its performance, so we can see the best way to make it feel even snappier. (Dec 27, 2026)

18. The manual performance recording stays. Beside it there is an automatic button that tests every feature by itself, and looks for bugs as well as performance. (Dec 31, 2026)

## Testers' feedback (temporary)

19. A temporary button, not in the way, lets a friend make comments on the screen, to report bugs and give feedback. A report holds everything needed to look into it, and goes to a place Claude can read. (Dec 31, 2026)
20. Reports go straight to a private GitHub repository, with the key in the private link sent to the friend ("Lets do this method"). (Dec 31, 2026)
21. The map draws at most 60 pictures a second while it is moved, to spare the battery ("Yes, limit it to 60", on a card we offered). (Jan 2, 2027)

## Changed

_Nothing yet._
