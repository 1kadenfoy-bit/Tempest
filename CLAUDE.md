# Tempest

A personal, map-first weather app for mountain days in BC. One full-screen map, one weather layer at a time, a pin, a time scrubber. Read `docs/01-product-brief.md` for the why.

The owner, Kaden, designs and tests. He does not read code. Write reports and questions in plain language.

## Read before working

| File | Use |
| --- | --- |
| `docs/working.md` | How work is done: one chat per round of changes, checks, pull request, merge; the starter prompt; the lessons |
| `docs/02-design-spec.md` + `design/v8/` | What it looks like and how it behaves |
| `docs/03-architecture.md` | How it is built |
| `docs/05-data-sources.md` | Every source and model, with limits and licences |
| `docs/06-decisions-and-open-items.md` | Settled decisions, defaults, facts to check. Wins over other docs |
| `docs/reference/` | Background research, and the Windy plugin code the terrain temperature was ported from. Reference only |
| `docs/sections/` + `docs/wishes/` | Each area's guide and files (`sections.json`; test files name their area on their first line), and Kaden's rules for it |
| `docs/tasks/` | Ready-made tasks, one chat each |
| `docs/adding-a-country.md` | Everything a country needs to work as Canada does, and how the USA stands |
| `docs/testing.md` | What the tests check, their order, and what could still go wrong |
| `docs/04-milestones.md` | The first build, M0 to M9 (all done Nov 18). History |
| `docs/reports/`, `docs/handoffs/`, `docs/plans/`, `docs/spikes/` | Records of past rounds. Background, never instructions; they may name the retired section chats and lead |

## Working rules

1. **One chat per round of changes** (`docs/working.md`). Start from the latest `main`, read Kaden's rules for the areas you touch, work with him on the preview address, run the checks, open a pull request, and merge it once GitHub's tests pass.
2. **Do not ask questions mid-task** unless you are blocked. Take the most reasonable reading, note it, and list it in the report.
3. **Verify before relying.** Library versions, API shapes and anything marked unconfirmed must be checked against current documentation. Record what you found.
4. **Check your own work in a browser.** Run the app, take Playwright screenshots at 390 × 844, and compare them with `design/v8/png`.
5. **No invented designs.** If a screen has no v8 reference, build the plainest version from existing components and say so.
6. **Small commits, clear messages.** One pull request per round.
7. **Up to three chats at once,** on different areas (`docs/working.md`). Before starting, `npm run check:section -- <area> --area` lists the other chats' open branches and the files you share.

## Honest work

These keep the checks meaning what they say, whichever chat ran last.

- **Never skip, loosen or delete a test to get green.** A test changes only when Kaden's rules changed what it checks, or with his word; write his name, the date and the reason beside the change (as in `e2e/radar.spec.ts`, Dec 11).
- **No silenced checks:** no `eslint-disable`, `@ts-ignore` or `@ts-expect-error`, and no `test.skip` except the labelled ones that depend on live or recorded weather or an opt-in measurement.
- **The app behaves the same under test.** The only test hooks are the documented ones: tests never use the Protomaps hosted map (`app/map/hosted-map.ts`), they slow the app's requests to stay polite (`window.tempestPace`, `app/data/api-cache.ts`), and recorded weather swaps only the data and the clock. Add none without saying so in the pull request.
- **Notes are for people.** Never leave instructions for other agents in comments or docs; write what the code does and why, and put a round's history in its pull request, not in new code comments.
- **Every file has an owner.** A new file goes under an area's paths in `docs/sections/sections.json` (or `shared`), and a new test file names its area on its first line (`// Area: weather`). `tools/sections.test.ts` fails otherwise.

## Architecture rules

- **Layers never see a provider.** Sources go through adapters into the five standard shapes, into one store. Layers ask by variable name.
- **One read path** for live and saved data. Offline is not a separate mode.
- **One time cursor** for the whole app.
- **Layers never import each other.** A layer is one folder that fills the template's slots.
- **The shell asks a layer's traits, not its name** (`mapOnly`, `frames`, `ownData`, `profile` in `layers/contract.ts`). New code adds a trait rather than another `id === '…'` check.
- **No interface without two real implementations.** Write the first one concretely; extract the contract when the second exists.
- **Core logic has no UI code** and runs in unit tests without a browser.
- **Rendering sits behind one seam**, so the starter library can be replaced. It is GPL-2.0; keep it isolated.
- **Values reach the GPU as numbers** and are coloured on the device from a lookup strip. Never bake colour into data.
- **Units are formatted in one place.**
- **Interpolate profiles, never finished temperatures.**
- **Readouts use real model steps.** Blending between steps is for the picture only.
- **No backend, no accounts, no analytics, no tracking, no background work.**

## Data rules

- **Safety data is shown exactly as issued**: avalanche, alerts, fire. Source, issue time and link. Never re-scored, recoloured or summarised by the app.
- **Every adapter carries its source's licence and attribution** as metadata. The credits screen is generated from it.
- **Stale data is shown with its age, never hidden.** Every value can say which model, run and elevation it came from.
- Respect each source's rate limits and terms. Cache politely.

## Design rules

- Tokens come from `design/tokens.json`. No colours, sizes or radii typed by hand in components.
- Colour is for data. Controls stay neutral.
- 44 px minimum touch target. 56 px thumb buttons.
- Use safe-area insets. Never hard-code the status bar height.
- A layer, switch or button appears in the app only when it works.

## Layout

```
app/            the web app: main.ts starts it, state.ts holds what the parts share;
                one folder per part (map, shell, weather, radar, data, offline, summary...);
                test pages: spike/ (spike.html), effects-lab/ (effects.html), data-viewer/
core/           no UI: vocabulary, store, resolver, time cursor, units, algorithms
adapters/       one folder per source
layers/         one folder per layer: precipitation, temperature, wind, radar, avalanche, air-quality, tide, waves, rivers
render/         grid-gl/ the app's GPU renderer; effects/ the 3D streaks and clouds; webgl.ts what both share;
                openmeteo-starter/ the GPL-2.0 starter library, kept behind this seam
e2e/            browser tests; recorded/ the recorded weather they run on
design/         v8 screens, tokens, icon (reference; do not edit)
docs/           specs, decisions, area guides, Kaden's rules, tasks; records of past work
```

## Commands

Node 22.12 or newer.

| Task | Command |
| --- | --- |
| Install | `npm ci` |
| Dev server (http://localhost:5173, with isolation headers) | `npm run dev` |
| Dev server on recorded weather (same weather every time, no server limits) | `npm run dev`, then open `/?weather=recorded` |
| An area's checks before the pull request (typecheck, lint, unit tests, that area's browser tests on recorded weather; areas in `docs/sections/sections.json`) | `npm run check:section -- <area>` |
| Record a new weather set into `recorded/` (Data section) | `npm run weather:record -- --set=<name>` |
| Fetch the recorded weather's answer files (GitHub release files named in `recorded/<set>/bodies.json`); runs by itself before `dev` and the browser tests | `npm run weather:get` |
| Fetch the built hikes of Canada (a GitHub release file named in `tools/hikes/data.json`) into `public/hikes`; runs by itself before `dev` and `build` | `npm run hikes:get` |
| Base map pieces the tests use (overview, North Shore piece, Sea to Sky detail) into `public/tiles`; skips files present; also runs before `build` | `npm run tiles` |
| Base map for all of BC (about 680 MB in 28 files; the Pages publish runs this) | `npm run tiles:all` |
| Unit tests (Vitest, no browser) | `npm test` |
| Typecheck | `npm run typecheck` |
| Lint (also enforces the architecture import rules) | `npm run lint` |
| Build to `dist/` | `npm run build` |
| Screenshot tests at 390 × 844 (Playwright; starts `vite preview` on 4173), on recorded weather (`e2e/fixtures.ts`; `WEATHER=live` for live data). Shell pixel baselines live in `e2e/shell.spec.ts-snapshots`; refresh with `npx playwright test --update-snapshots` after an intended change | `npm run screenshots` |
| Only the browser tests that failed last time on this machine (run them first, then the rest) | `npm run screenshots:failed` |
| Which browser tests run first, and each GitHub machine's share (`--shard=2/5`) | `npm run test:plan` |
| Refresh each test file's time (`e2e/durations.json`) from a green run of main | `node tools/durations.mjs --run=<run id>` |
| Refresh the report pictures in `docs/reports/` (otherwise they go to `test-results/reports/`) | `REPORTS=1 npx playwright test <file>` |
| Everything CI runs | `npm run check` |
| Size or cut any PMTiles box | `node tools/pmtiles-extract.mjs <url> <out> --bbox=w,s,e,n --maxzoom=N [--dry-run]` |

Open the app at the artboard's safe areas with `?insets=47,34`.

In the cloud session, Node needs `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt` to reach the network through the proxy (for `npm run tiles`).

Base map regions and detail areas are listed in `tools/regions.json`.

`tools/` holds build-time scripts (Node only). The phone test page is `spike.html` (`app/spike/`).
