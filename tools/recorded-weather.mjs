// Recorded weather's big files live in GitHub release files, not in git
// (Kaden, Dec 11, 2026: every new recording added about 100 MB to the
// repository for good). Each set keeps its index and meta in git, plus
// recorded/<set>/bodies.json, which names the release and each file's size
// and checksum; the answers' bytes (bodies*.bin) are fetched from the
// release. Older copies stay in git's history; nothing is rewritten.
//
//   node tools/recorded-weather.mjs get               fetch every set's missing or outdated files (npm run weather:get;
//                                                      runs before npm run dev and npm run build)
//   node tools/recorded-weather.mjs manifest --set=X  write set X's bodies.json (the release's name, each file's size and checksum)
//   node tools/recorded-weather.mjs upload            put each set's files in its release, where missing (needs gh with
//                                                      permission to make releases: the Recorded weather files workflow)
//   node tools/recorded-weather.mjs publish --set=X   both, for one set (the Record weather workflow)
//
// A set being recorded has no bodies.json (tools/record-weather.mjs removes
// it when it writes answers), so `get` never overwrites a new recording.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = new URL('..', import.meta.url).pathname;
const RECORDED = join(ROOT, 'recorded');
export const MANIFEST = 'bodies.json';

const args = () => Object.fromEntries(process.argv.slice(3).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.join('=') || true]; }));

/** owner/name from the origin address. */
function repo() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  const url = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: ROOT, encoding: 'utf8' }).trim();
  return url.replace(/\.git$/, '').split(/[/:]/).slice(-2).join('/');
}

function sha256(file) {
  return new Promise((res, rej) => {
    const h = createHash('sha256');
    createReadStream(file).on('data', (d) => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej);
  });
}

/** The set's answer files: the parts index.json lists, or bodies.bin. */
function bodyFiles(dir) {
  const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
  return (index.parts ?? [{ file: 'bodies.bin' }]).map((p) => p.file);
}

async function upToDate(path, f) {
  if (!existsSync(path) || statSync(path).size !== f.bytes) return false;
  return (await sha256(path)) === f.sha256;
}

/** Fetches every set's missing or outdated answer files (also Playwright's global setup, playwright.config.ts). */
export async function get() {
  if (!existsSync(RECORDED)) return;
  const sets = readdirSync(RECORDED).filter((s) => existsSync(join(RECORDED, s, MANIFEST)));
  for (const set of sets) {
    const dir = join(RECORDED, set);
    const m = JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8'));
    for (const f of m.files) {
      const path = join(dir, f.file);
      if (await upToDate(path, f)) continue;
      const url = `https://github.com/${m.repo ?? repo()}/releases/download/${m.release}/${f.file}`;
      console.log(`recorded/${set}/${f.file}: fetching ${(f.bytes / 1e6).toFixed(1)} MB from ${m.release}`);
      // curl follows GitHub's redirect to its file store, retries, and works through the cloud session's proxy.
      execFileSync('curl', ['-fsSL', '--retry', '4', '--retry-delay', '3', '-o', `${path}.part`, url], { stdio: 'inherit' });
      renameSync(`${path}.part`, path);
      if (!(await upToDate(path, f))) throw new Error(`recorded/${set}/${f.file}: the download does not match bodies.json`);
    }
  }
}

/** Writes recorded/<set>/bodies.json: the release that holds the set's answer files, and each file's size and checksum. */
async function manifest(set) {
  const dir = join(RECORDED, set);
  const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
  const stamp = String(meta.recordedAt ?? meta.now).slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  const release = `recorded-${set}-${stamp}`;
  const files = [];
  for (const file of bodyFiles(dir)) {
    const path = join(dir, file);
    files.push({ file, bytes: statSync(path).size, sha256: await sha256(path) });
  }
  writeFileSync(join(dir, MANIFEST), `${JSON.stringify({ release, repo: repo(), files }, null, 2)}\n`);
  console.log(`recorded/${set}/${MANIFEST}: written (${release})`);
}

/** Puts each set's answer files in the release its bodies.json names, where they are not there yet (needs gh, or GH_TOKEN in Actions). */
async function upload(only) {
  const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64e6 });
  const sets = only ? [only] : readdirSync(RECORDED).filter((s) => existsSync(join(RECORDED, s, MANIFEST)));
  for (const set of sets) {
    const dir = join(RECORDED, set);
    const m = JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8'));
    const r = m.repo ?? repo();
    let rel;
    try { rel = JSON.parse(gh('api', `repos/${r}/releases/tags/${m.release}`)); } catch {
      rel = JSON.parse(gh('api', `repos/${r}/releases`, '-f', `tag_name=${m.release}`, '-f', `name=Recorded weather: ${set}`,
        '-f', `body=The answer files of the recorded weather in recorded/${set}/, for the browser tests and the dev server. Fetched by tools/recorded-weather.mjs; not a release of the app.`,
        '-F', 'prerelease=true'));
    }
    const have = new Set((rel.assets ?? []).map((a) => a.name));
    for (const f of m.files) {
      if (have.has(f.file)) { console.log(`${m.release}/${f.file}: already there`); continue; }
      const path = join(dir, f.file);
      if (!(await upToDate(path, f))) throw new Error(`recorded/${set}/${f.file}: missing from ${m.release}, and this copy is not the one bodies.json names`);
      console.log(`${m.release}/${f.file}: uploading ${(f.bytes / 1e6).toFixed(1)} MB`);
      gh('api', '-X', 'POST', `https://uploads.github.com/repos/${r}/releases/${rel.id}/assets?name=${encodeURIComponent(f.file)}`,
        '-H', 'Content-Type: application/octet-stream', '--input', path);
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const step = process.argv[2] ?? 'get';
  if (step === 'get') await get();
  else if (step === 'manifest') await manifest(String(args().set));
  else if (step === 'upload') await upload(args().set);
  else if (step === 'publish') { await manifest(String(args().set)); await upload(String(args().set)); }
  else { console.error('Usage: node tools/recorded-weather.mjs get | manifest --set=<name> | upload [--set=<name>] | publish --set=<name>'); process.exit(2); }
}

/** Playwright's global setup: the recorded weather's files are on this machine before any test reads them. */
export default get;
