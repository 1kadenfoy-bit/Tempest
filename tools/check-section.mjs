// The area check: what a chat runs before it opens its pull request
// (docs/working.md, step 4).
//
//   npm run check:section -- <area>        (maps, interface, weather, effects, data, performance)
//   npm run check:section -- <area> --area (the file list only, in seconds)
//   npm run check:section -- <area> --no-browser
//
// Steps, stopping at the first failure:
//   1. Files: every file changed since this branch left main, sorted by the
//      area that owns it (docs/sections/sections.json). Other areas' files
//      add their browser tests; shared files are listed to explain in the
//      pull request; files no area lists are listed to add there.
//   2. Typecheck, lint (with the architecture rules), unit tests.
//   3. Build, then last time's failed browser tests, then the area's own
//      browser tests and those of other areas it changed, on recorded weather.
// The full browser suite runs on GitHub for every pull request (CI).
import { execSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isNobodys, isShared, loadSections, ownersOf, specsOf } from './lib/sections.mjs';

const cfg = loadSections();
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const run = (cmd) => execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const sh = (cmd) => run(cmd).trim();

const branch = (() => { try { return sh('git rev-parse --abbrev-ref HEAD'); } catch { return ''; } })();
const name = args.find((a) => !a.startsWith('--')) ?? Object.keys(cfg.sections).find((s) => branch.includes(s));
const section = cfg.sections[name];
if (!section) {
  console.error(`Which section? One of: ${Object.keys(cfg.sections).join(', ')} (branch: ${branch || 'unknown'})`);
  process.exit(2);
}


// 1. Area
const base = (() => {
  for (const ref of ['origin/main', 'main']) { try { return sh(`git merge-base HEAD ${ref}`); } catch { /* try the next */ } }
  return null;
})();
const changed = new Set([
  ...(base ? sh(`git diff --name-only ${base}`).split('\n') : []),
  ...run('git status --porcelain --untracked-files=all').split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, '')),
].filter(Boolean));
const others = [], shared = [], unowned = [];
for (const f of [...changed].sort()) {
  const owners = ownersOf(f, cfg);
  if (owners.includes(name)) continue;
  const other = owners[0];
  if (isNobodys(f, cfg)) others.push(`${f} (Kaden's design files)`);
  else if (other) others.push(`${f} (${cfg.sections[other].title})`);
  else if (isShared(f, cfg)) shared.push(f);
  else unowned.push(f);
}
/** A list, shortened past 25 lines. */
const list = (xs) => [...xs.slice(0, 25), ...(xs.length > 25 ? [`... and ${xs.length - 25} more`] : [])].join('\n  ');
console.log(`\n${section.title}: ${changed.size} file(s) changed since this branch left main`);
// One chat per round (docs/working.md, Nov 27): a chat may change any area's
// files; this lists them so it also runs those areas' browser tests.
if (shared.length) console.log(`\nShared files (app/main.ts, state, settings…). Say why in the pull request:\n  ${list(shared)}`);
if (unowned.length) console.log(`\nFiles no area lists yet (add them to docs/sections/sections.json; a test file names its area on its first line):\n  ${list(unowned)}`);
if (others.length) console.log(`\nFiles of other areas: also run their checks (npm run check:section -- <area>):\n  ${list(others)}`);

// Other chats at work (up to three at once, docs/working.md): the chat
// branches pushed in the last 3 days and not merged yet, and the files this
// branch shares with each. The one to finish second merges main first and
// fixes any clash; knowing early lets a chat keep out of the other's files.
try { run("git fetch --quiet origin '+refs/heads/claude/*:refs/remotes/origin/claude/*'"); } catch { /* offline: use what is known */ }
const since = Date.now() / 1000 - 3 * 86_400;
const otherChats = (() => { try { return sh("git for-each-ref --format='%(committerdate:unix) %(refname:short)' refs/remotes/origin/claude/"); } catch { return ''; } })()
  .split('\n').filter(Boolean).map((l) => l.split(' ')).filter(([t, ref]) => Number(t) >= since && ref !== `origin/${branch}`).map(([, ref]) => ref);
// Branches whose pull request is closed (merged or dropped) are done; gh may be missing: then all count.
const done = new Set((() => {
  try {
    const repo = sh('git remote get-url origin').replace(/\.git$/, '').split(/[/:]/).slice(-2).join('/');
    return sh(`gh api "repos/${repo}/pulls?state=closed&per_page=100" --jq '.[].head.ref'`).split('\n');
  } catch { return []; }
})());
const clashes = [];
for (const ref of otherChats) {
  if (done.has(ref.replace('origin/', ''))) continue;
  try {
    if (spawnSync('git', ['merge-base', '--is-ancestor', ref, 'origin/main']).status === 0) continue; // merged
    // Still different from main (a squash-merged branch is not an ancestor, but its files match main).
    const theirs = sh(`git diff --name-only $(git merge-base ${ref} origin/main) ${ref}`).split('\n').filter(Boolean)
      .filter((f) => spawnSync('git', ['diff', '--quiet', 'origin/main', ref, '--', f]).status !== 0);
    if (!theirs.length) continue;
    const both = theirs.filter((f) => changed.has(f));
    clashes.push(`${ref.replace('origin/', '')}: ${theirs.length} file(s) changed${both.length ? `, ${both.length} also changed here: ${both.slice(0, 8).join(', ')}${both.length > 8 ? '…' : ''}` : ', none of them here'}`);
  } catch { /* a branch that cannot be read: skipped */ }
}
console.log(clashes.length ? `\nOther chats' branches (last 3 days, not merged):\n  ${clashes.join('\n  ')}` : '\nNo other chat branch at work in the last 3 days.');
console.log('Area: listed');
if (flags.has('--area')) process.exit(0);

// 2 and 3
const steps = [
  ['Typecheck', 'npx', ['tsc']],
  ['Lint (architecture rules included)', 'npx', ['eslint', '.']],
  ['Unit tests', 'npx', ['vitest', 'run']],
];
// The browser tests: this area's, and those of every other area whose files
// changed (docs/working.md, step 4). Those that failed last time go first, so
// a failure still there shows in a minute, not at the end (Kaden, Nov 27).
const otherSpecs = Object.keys(cfg.sections)
  .filter((k) => k !== name && [...changed].some((f) => ownersOf(f, cfg).includes(k)))
  .flatMap((k) => specsOf(k));
// The server budget (Data rule 1) runs with every area's checks, first: any change can trip it.
const specs = [...new Set(['e2e/requests.spec.ts', ...specsOf(name), ...otherSpecs])];
if (!flags.has('--no-browser') && specs.length) {
  steps.push(['Build', 'npm', ['run', 'build']]);
  let failedBefore = false;
  try { failedBefore = (JSON.parse(readFileSync('test-results/.last-run.json', 'utf8')).failedTests ?? []).length > 0; } catch { /* no last run */ }
  if (failedBefore) steps.push(['The browser tests that failed last time, first', 'npx', ['playwright', 'test', '--last-failed', '--trace', 'off', '--pass-with-no-tests']]);
  steps.push([`Browser tests on recorded weather (${specs.join(', ')})`, 'npx', ['playwright', 'test', ...specs, '--trace', 'off']]);
}
for (const [label, cmd, cmdArgs] of steps) {
  console.log(`\n== ${label}`);
  const r = spawnSync(cmd, cmdArgs, { stdio: 'inherit' });
  if (r.status !== 0) {
    console.log(`\nFAIL: ${label}. Fix it before the pull request (never by loosening or skipping a test).`);
    process.exit(1);
  }
}
console.log(`\n${section.title}: every check passed. Open the pull request (docs/working.md).`);
