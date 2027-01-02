# Area guide: Interface

Everything around the map that Kaden touches:
- the layer pill and Layers window, the way to Find and Trips, the pin's label, the card and its time scrubber and chart;
- panels and menus;
- the detail cards;
- app settings, the Summary layer, the theme (light and dark), and
  the credits screen.

Read `docs/working.md` first. It covers the round with Kaden, recorded
weather, the preview address and the checks.

## Its files

The exact list is `interface` in `docs/sections/sections.json`.

| Area | Files |
| --- | --- |
| Layer pill and its swipe, Layers window, model and source menus, run age, legend row | `app/shell/top-bar.ts`, `layer-menu.ts`, `layer-groups.ts` (the window's groups and the swipe's order), `model-menu.ts`, `map-source.ts` (the status line of the pages with no weather: the map's) |
| The way between the map, Find and Trips (what the last two show is Maps') | `app/shell/pages.ts` |
| How it's calculated: the button and the page | `app/shell/method.ts`; each area's words are in its own `method.ts` |
| Card, scrubber, chart frame, Now and Play | `app/shell/sheet.ts`, `scrubber.ts` |
| Detail cards and the layer settings panel | `app/shell/details.ts`, `cards.ts` |
| Panels (grow panel), the map options' look, the pin and its label (`map-tag.ts`, which the peaks wear too), icons, insets | `app/shell/panel.ts`, `map-panel.ts`, `pin.ts`, `icons.ts`, `insets.ts`, `viewport.ts`, `prefs.ts` |
| Styles | `app/shell/shell.css`, `app/main.css`, `app/fonts/` |
| App settings, theme, credits | `app/settings/`, `app/theme/`, `app/sources/` |
| The Summary layer (its card, and the pin's series every layer shares) | `app/summary/` |
| Page markup and app icons | `index.html`, `public/icon*` |
| Browser tests and the shell's reference pictures | `e2e/shell.spec.ts` (and `e2e/shell.spec.ts-snapshots/`), `settings.spec.ts`, `summary.spec.ts`, `details.spec.ts` |

## Connection points

- **The layer template** (`layers/contract.ts`, shared) decides what a
  layer gives you:
  - a readout, a legend, a chart, a summary;
  - cards described as data;
  - its settings.

  The Interface decides how they look. A new kind of card, or a new slot, is
  a template change: say why in the pull request.
- **Every layer's numbers and words come from its own folder,** owned by
  Weather on the map. Do not change what a layer says; change how
  the interface shows it.
- **Shared app state** (`app/state.ts`): read it freely. Ask before adding to
  it.
- **Tokens:** every colour, size, radius and font comes from
  `design/tokens.json`. Never type a colour or size by hand in CSS or code.
- **The shell's reference pictures** (`e2e/shell.spec.ts-snapshots/`) are
  the Interface's.
  - When Kaden approves a visual change, refresh them with
    `npx playwright test e2e/shell.spec.ts --update-snapshots`.
  - Say so in the pull request.

## Outside a source's area (Dec 4, globe task 10; Interface rule 34)

Where a layer's source does not reach, the top bar, readout or details say so in plain words
("Outside radar range", "No avalanche forecast here", "not covered at the pin") instead of
"loading" or "none in force"; layer tiles are never greyed out. The scrubber has no past outside
Canada. `data-alerts`, `data-stations`, `data-radar`, `data-air-aqhi` read `outside` there, and
`data-past-steps` is the past's length.

## Ideas waiting

- Any redesign Kaden hands over. The design reference is `design/v8/png` and
  `docs/02-design-spec.md`.
- Screens with no v8 design use the plainest version built from existing parts
  (CLAUDE.md, "No invented designs").

## Rules for this area

- **Design rules from CLAUDE.md:**
  - 44 px minimum touch targets, 56 px thumb buttons.
  - Use safe-area insets.
  - Colour is for data; controls stay neutral.
- **Open menus dim the map 35%.**
- **One time cursor for the whole app.** Never give a panel its own clock.
- **Safety data is shown exactly as issued.** You can lay it out, never
  restyle its colours or words.
- **Weather alerts are the Interface's** (from Nov 22, when the Safety area closed): the
  ECCC alert badge and the alerts part of the Notification Centre
  (`app/alerts/`, `core/alerts/`, `adapters/eccc-alerts/`,
  `e2e/alerts.spec.ts`). Shown exactly as issued: ECCC's words, its colour
  level, issue and expiry times, the link, and the age when offline. Never
  re-scored, recoloured or summarised. Online only; the last answer stays with
  its age.
