// Refresh e2e/durations.json, how long each browser test file takes on one of
// GitHub's machines, from a real run instead of by hand (Dec 11, 2026). The
// test plan (tools/test-plan.mjs) splits the files among the machines by it,
// so they finish together.
//
//   node tools/durations.mjs --run=<id>     a CI run's timings (its "timings-N" files; needs gh)
//   node tools/durations.mjs --from=<dir>   every results.json under a folder
//
// Each CI machine keeps the Playwright JSON report of its steps as the
// "timings-<machine>" file of the run (.github/workflows/ci.yml). A file
// that did not run keeps its old number. Run it on a green run of main.
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.join('=') || true]; }));
const FILE = 'e2e/durations.json';

/** Seconds per test file in one Playwright JSON report (every attempt counts: a retry takes time too). */
export function secondsByFile(report) {
  const out = {};
  const walk = (suite, file) => {
    const f = file ?? suite.file;
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) for (const r of t.results ?? []) out[`e2e/${f}`] = (out[`e2e/${f}`] ?? 0) + (r.duration ?? 0) / 1000;
    }
    for (const s of suite.suites ?? []) walk(s, f);
  };
  for (const s of report.suites ?? []) walk(s, s.file);
  return out;
}

function reportsUnder(dir) {
  return readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('results.json')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let dir = typeof args.from === 'string' ? args.from : null;
  if (!dir && typeof args.run === 'string') {
    dir = mkdtempSync(join(tmpdir(), 'tempest-timings-'));
    // The repository from the origin address (github.com/<owner>/<name>), the files through gh's REST calls.
    const repo = execSync('git remote get-url origin', { encoding: 'utf8' }).trim().replace(/\.git$/, '').split(/[/:]/).slice(-2).join('/');
    const list = JSON.parse(execSync(`gh api "repos/${repo}/actions/runs/${Number(args.run)}/artifacts?per_page=100"`, { encoding: 'utf8' }));
    for (const a of list.artifacts.filter((x) => x.name.startsWith('timings-'))) {
      const zip = join(dir, `${a.name}.zip`);
      execSync(`gh api repos/${repo}/actions/artifacts/${a.id}/zip > "${zip}" && unzip -q -o "${zip}" -d "${join(dir, a.name)}"`, { stdio: 'inherit', shell: '/bin/bash' });
    }
  }
  if (!dir) {
    console.error('Usage: node tools/durations.mjs --run=<CI run id> | --from=<folder>');
    process.exit(2);
  }
  const measured = {};
  for (const r of reportsUnder(dir)) for (const [f, s] of Object.entries(secondsByFile(r))) measured[f] = (measured[f] ?? 0) + s;
  if (!Object.keys(measured).length) { console.error(`No results.json under ${dir}`); process.exit(1); }
  const old = JSON.parse(readFileSync(FILE, 'utf8'));
  const seconds = { ...old.seconds };
  for (const [f, s] of Object.entries(measured)) seconds[f] = Math.max(1, Math.round(s));
  const sorted = Object.fromEntries(Object.entries(seconds).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(FILE, `${JSON.stringify({ ...old, seconds: sorted }, null, 2)}\n`);
  const total = Object.values(sorted).reduce((a, b) => a + b, 0);
  console.log(`${FILE}: ${Object.keys(measured).length} files measured, ${Math.round(total / 60)} min in all.`);
}
