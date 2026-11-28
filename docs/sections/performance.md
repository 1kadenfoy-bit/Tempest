# Area guide: Performance

How fast the app opens, how smooth it moves, and how quickly it answers, on
Kaden's phones. The measuring round is done (Nov 27): the report and its
ranked fix list are in `docs/reports/performance/report.md`, and the fixes
are tasks in `docs/tasks/performance-fixes.md`, one chat each. A fix is made
in the area that owns the part; read that area's guide and rules too.

Read `docs/working.md` first. It covers the round with Kaden, recorded
weather, the preview address and the checks.

## Its files

The exact list is `performance` in `docs/sections/sections.json`.

| Area | Files |
| --- | --- |
| The `?perf` test mode (the tour and the results card) | `app/perf/` |
| Build-machine tour, feature-by-feature runs, profiles | `tools/perf/` |
| The lasting check (a browser test with budgets) | `e2e/perf.spec.ts` |
| Reports | `docs/reports/performance/` |

## Rules for this area

- **Keep everything Kaden asked for (Kaden, Nov 27).** Every other area's
  rules files (`docs/wishes/*.md`) and settled decisions
  (`docs/06-decisions-and-open-items.md`) stay in force. A fix may make
  something faster; it may not change how it looks or behaves. That rules out:
  - removing an effect;
  - lowering quality (sharpness, detail, time steps, number of streaks);
  - dropping a layer, a label or a button;
  - changing a gesture.
  - **Trade-offs:** when the only way to meet a target is such a trade-off, put
    it in the report as an option for Kaden, with what it gains and what it
    costs. Never make it without his word.
  - **The fix list:** each fix names the rules it touches and says how they are
    kept.
- **After each fix,** measure again and check the owning area's rules still
  hold: its browser tests pass, and the screens look the same.

- **Measure, don't guess.** Every claim in the report comes with a number and
  how it was measured. Say plainly when something could not be reproduced.
- **Kaden's phone is the truth.** The build machine draws in software and is
  only a stand-in: calibrate it against his `?perf` results.
- **Measuring hooks in other areas' files** do nothing unless `?perf` is on,
  and are listed in the pull request.
- **Don't spend the forecast servers' shared limit.** Use recorded weather on
  the build machine where it gives the same picture. Use live weather only
  where loading behaviour is the point, and say which in the report.
- **Plain language for Kaden.** Frames a second, seconds and megabytes, no
  jargon.
