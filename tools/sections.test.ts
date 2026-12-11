// Every file has an owner (Dec 11, 2026). With up to three chats at once
// (docs/working.md), the area check and the test plan decide which browser
// tests a change runs first from who owns each file. A file no area lists runs
// no area's tests first, and a test file without its area runs only with the
// rest; this catches both when the file is added, not weeks later.
import { execSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { isNobodys, isShared, isSpec, loadSections, ownersOf, specAreas, specFiles } from './lib/sections.mjs';

const cfg = loadSections();
const areas = Object.keys(cfg.sections);

/** Files that only record past work or hold data, never read by a check. */
const RECORDS = /^(docs\/reports\/|docs\/handoffs\/|recorded\/|e2e\/shell\.spec\.ts-snapshots\/)/;

describe('docs/sections/sections.json', () => {
  it('gives every file in the repository an area, or lists it as shared or as Kaden\'s', () => {
    const files = execSync('git ls-files', { encoding: 'utf8' }).split('\n').filter((f) => f && !RECORDS.test(f));
    expect(files.length).toBeGreaterThan(100);
    const orphans = files.filter((f) => !ownersOf(f, cfg).length && !isShared(f, cfg) && !isNobodys(f, cfg));
    expect(orphans, 'add these to an area (or to shared) in docs/sections/sections.json').toEqual([]);
  });

  it('gives each file at most one area', () => {
    const files = execSync('git ls-files', { encoding: 'utf8' }).split('\n').filter((f) => f && !RECORDS.test(f) && !isSpec(f));
    const twice = files.map((f) => [f, ownersOf(f, cfg)] as const).filter(([, o]) => o.length > 1).map(([f, o]) => `${f}: ${o.join(', ')}`);
    expect(twice).toEqual([]);
  });

  it('has every browser test file name its area(s) on its first line', () => {
    const bad = specFiles().filter((f) => {
      const a = specAreas(f);
      return !a?.length || a.some((x) => x !== 'shared' && !areas.includes(x));
    });
    expect(bad, `first line "// Area: <one of ${areas.join(', ')}, shared>"`).toEqual([]);
  });

  it('lists no test file by name: the files say their own area', () => {
    const listed = Object.values(cfg.sections).flatMap((s) => s.paths).filter((p) => /\.spec\.ts$/.test(p));
    expect(listed).toEqual([]);
  });
});
