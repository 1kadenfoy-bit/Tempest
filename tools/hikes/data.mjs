// The built hikes live in a GitHub release file, not in git, as the recorded
// weather does (tools/recorded-weather.mjs): each new edition would otherwise
// add its whole size to the repository for good. tools/hikes/data.json
// names Canada's file and its checksum, data-us.json that of the US.
//
//   node tools/hikes/data.mjs get                fetch and unpack public/hikes and hikes-us where one is missing or another edition
//                                                (npm run hikes:get; runs before dev and build)
//   node tools/hikes/data.mjs pack --out=<file>  pack public/hikes and write data.json; with --us, hikes-us
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname;
const sum = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
/** Canada's hikes and those of the US: the folder in public/, and the file that names its edition. */
const CANADA = { dir: 'hikes', named: join(ROOT, 'tools/hikes/data.json') }, US = { dir: 'hikes-us', named: join(ROOT, 'tools/hikes/data-us.json') };

if (process.argv[2] === 'pack') {
  const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6), { dir, named } = process.argv.includes('--us') ? US : CANADA;
  if (!out) throw new Error('pack needs --out=<file>');
  execFileSync('tar', ['-czf', out, '-C', join(ROOT, 'public'), dir]);
  const { made } = JSON.parse(readFileSync(join(ROOT, 'public', dir, 'index.json'), 'utf8'));
  writeFileSync(named, `${JSON.stringify({ release: 'hikes-data', file: out.split('/').pop(), made, sha256: sum(out) }, null, 2)}\n`);
} else {
  for (const { dir, named } of [CANADA, US]) if (existsSync(named)) fetchEdition(join(ROOT, 'public', dir), JSON.parse(readFileSync(named, 'utf8')));
}

function fetchEdition(dir, want) {
  const mark = join(dir, 'edition.txt');
  if (existsSync(mark) && readFileSync(mark, 'utf8') === want.sha256) return;
  const repo = process.env.GITHUB_REPOSITORY ?? execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: ROOT, encoding: 'utf8' }).trim().replace(/\.git$/, '').split(/[/:]/).slice(-2).join('/');
  const url = `https://github.com/${repo}/releases/download/${want.release}/${want.file}`, got = join(tmpdir(), want.file);
  console.log(`${dir}: fetching the ${want.made} edition`);
  // curl follows GitHub's redirect, retries, and works through the cloud session's proxy.
  execFileSync('curl', ['-fsSL', '--retry', '4', '--retry-delay', '3', '-o', got, url], { stdio: 'inherit' });
  if (sum(got) !== want.sha256) throw new Error(`${want.file} does not match its edition's checksum`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  execFileSync('tar', ['-xzf', got, '-C', join(ROOT, 'public')]);
  rmSync(got);
  writeFileSync(mark, want.sha256);
}
