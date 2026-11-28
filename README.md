# Tempest

A personal, map-first weather app for mountain days in BC: one full-screen
map, one weather layer at a time, a pin, a time scrubber. Built by Claude Code
on the web; Kaden designs and tests.

- **The app:** https://1kadenfoy-bit.github.io/Tempest/ (published from `main`
  on every merge; `docs/hosting.md`).
- **A chat's work in progress:** `https://1kadenfoy-bit.github.io/Tempest/preview/<name>/`
  (`docs/working.md`, "The preview address").

## Where to start

| You want | Read |
| --- | --- |
| The standing rules and commands | `CLAUDE.md` (read automatically every session) |
| How a round of work runs, and the starter prompt | `docs/working.md` |
| Which area a change belongs to, and its files | `docs/sections/README.md`, `docs/sections/sections.json` |
| Kaden's rules for an area | `docs/wishes/<area>.md` |
| What the tests check | `docs/testing.md` |
| Ready-made tasks | `docs/tasks/` |
| Settled decisions (these win over every other doc) | `docs/06-decisions-and-open-items.md` |

## What is here

| Path | What it is |
| --- | --- |
| `app/`, `core/`, `adapters/`, `layers/`, `render/` | The app (layout in `CLAUDE.md`) |
| `e2e/` | Browser tests at 390 × 844 (Playwright) |
| `recorded/` | Recorded weather the tests and the dev server run on |
| `tools/` | Build-time scripts: base map, recordings, test plan, area check |
| `design/` | Kaden's v8 screens, tokens and icon. Reference only; nobody edits it |
| `docs/01` to `docs/06` | Product brief, design spec, architecture, milestones (all done), data sources, decisions |
| `docs/reports/`, `docs/handoffs/`, `docs/plans/`, `docs/spikes/` | Records of past work. History, not instructions |
| `docs/reference/` | The research report and the Windy plugin code the terrain temperature was ported from |

## Design

The starting design is Template v8: Kaden's 27 screens in `design/v8/`, with
the tokens in `design/tokens.json`, written out in `docs/02-design-spec.md`.
The app has moved on from it since: Kaden's rules for each area
(`docs/wishes/`) changed much of the look and behaviour, and screens v8 never
had were built in the plainest way from existing parts. Where a rule and a v8
screen disagree, the rule wins (`docs/06-decisions-and-open-items.md`).
