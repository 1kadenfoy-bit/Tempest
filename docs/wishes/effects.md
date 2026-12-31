# Kaden's rules: Effects

How Kaden wants this section to behave and look, in his words where possible.
The Effects chat keeps this list up to date (`docs/sections/README.md`). One rule per
line, numbered, with the date. When he changes his mind, the rule is edited and
the old wording moves to "Changed".

## Wind particles

1. (Nov 21) **Same density on screen while zooming.** Zooming out so the view is 4× bigger: about 3/4 of the particles should quickly disappear and reappear across the rest of the window, so they stay roughly evenly spread. Zooming in does the same.
2. (Nov 21) **Always in the visible part of the screen.** Tilting to look at a mountain from the side, the particles must be where he is looking, not below the camera. The effect is always in the visible part of the screen.
3. (Nov 21, changed Dec 24) **Starting look he likes:** hills bend the wind 0.2, patchiness 0.15, brightness 0.9. (Our values for rules 10 and 11: at most 450 streaks, 1.6 px wide, gusts half as strong as before.)

5. (Nov 27) **The wind animation follows the forecast:** each streak moves in the direction and at the speed the wind layer's forecast gives where it is, for the hour on the scrubber. A calm day has short, slow, faint streaks.
6. (Nov 27, changed Dec 22) **The wind animation shows on the Wind layer by itself,** and only there: it has no button in the map panel.
8. (Nov 27) **The wind animation is the 3D streaks only.** The flat (2D) flow is gone, with its still arrows and its two wind settings (Flow animation, Arrows when animation is off).
9. (Nov 27, changed Dec 24) **The streaks move at one pace on screen at close zooms** (from zoom 11 in), and only a little slower far out. Kaden: "wind speed seems to change to much when you zoom in and out. It makes sense it changes but shouldn't be super noticeable at close zooms".
10. (Dec 24) **The streaks look like wind, not squiggles:** thin, smooth lines that fade at the tail and lie along the ground. Their pace is **in proportion to the wind** (40 km/h always moves twice as fast as 20) and slower than it was: 1.6 px a second for each km/h. The wind's true speed would look frozen across a mountain.
11. (Dec 24) **Streaks are short, and none lie over each other:** about 40 px in a 25 km/h wind, never past 55. Kaden: "I think the streaks are to long. There are a lot that are overlapping. Maybe a couple less and some that don't overlap".
12. (Dec 24) **A streak travels off the edge of the screen**, tail and all. Kaden: "The wind just hits the end of the screen and disappears. It should travel off".
13. (Dec 31, our choice for "improve battery use", not yet judged by Kaden) **The wind draws 30 pictures a second, as the waves do, and both stand still** while the card is pulled up or a window is open.
7. (Nov 27, changed Dec 24) **The wind's look is fixed** (rules 3 and 8 to 12). The temporary Tune button that adjusted it is gone.

## Clouds

4. (Nov 21, changed Dec 22) **Clouds are the forecast's:** where they are, how high, how thick and how much of the sky they cover, for the hour on the scrubber (Weather rules 21 and 22).

## Changed

- Rule 4 ended "They will be linked to the forecast later." until Dec 22, 2026: they are now, and the made-up drifting clouds are only on the effects lab page.
- Rule 6 was: "On the Wind layer the Wind animation switch turns on by itself, and goes back to his own setting once he leaves the Wind layer." until Dec 22, 2026 (Kaden removed the button).
- Rule 6 also said: "While the map is flat on the Wind layer the flat flow shows instead, so the two never show at once." until Nov 27, 2026 (the flat flow is gone: rule 8).
- Rule 7 was: "**The Tune button (temporary) adjusts the look of the wind:** streaks, length, width, brightness, speed, height above ground, how much hills bend it, patchiness and gusts. It goes away once the look is settled." until Nov 27, 2026 (the Tune button was removed).
- Rule 3 was: "(Nov 21) **Starting look he likes** (the test page's sliders): wind from 280°, 36 km/h, hills bend the wind 0.2, patchiness 0.15, 700 streaks, streak length 0.4 s, line width 2 px, brightness 0.9, movement speed 1×, 50 m above ground." until Dec 24, 2026 (Kaden: too fast, and all squiggly).
- Rule 9 was: "(Nov 27) **The streaks get bigger as the map zooms in:** they move faster (so they trail longer) and are a little wider, so a slow wind can still be seen by zooming in on a spot. Zooming out slows them only so far." until Dec 24, 2026 (Kaden: the speed changes too much with the zoom).
