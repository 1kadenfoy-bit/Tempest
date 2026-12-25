// The built hikes live in a GitHub release file, not in git, as the recorded
// weather does (tools/recorded-weather.mjs): each new edition would otherwise
// add its whole size to the repository for good. tools/hikes/data.json names
// the file, its size and its checksum.
//
//   node tools/hikes/data.mjs get                fetch and unpack public/hikes where it is missing or another edition
//                                                (npm run hikes:get; runs before dev and build)
//   node tools/hikes/data.mjs pack --out=<file>  pack public/hikes and write data.json
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname;
const NAMED = join(ROOT, 'tools/hikes/data.json'), DIR = join(ROOT, 'public/hikes');
const sum = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');

if (process.argv[2] === 'pack') {
  const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6);
  if (!out) throw new Error('pack needs --out=<file>');
  execFileSync('tar', ['-czf', out, '-C', join(ROOT, 'public'), 'hikes']);
  const { made } = JSON.parse(readFileSync(join(DIR, 'index.json'), 'utf8'));
  writeFileSync(NAMED, `${JSON.stringify({ release: 'hikes-data', file: out.split('/').pop(), made, sha256: sum(out) }, null, 2)}\n`);
} else {
  const want = JSON.parse(readFileSync(NAMED, 'utf8'));
  const mark = join(DIR, 'edition.txt');
  if (!(existsSync(mark) && readFileSync(mark, 'utf8') === want.sha256)) {
    const repo = process.env.GITHUB_REPOSITORY ?? execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: ROOT, encoding: 'utf8' }).trim().replace(/\.git$/, '').split(/[/:]/).slice(-2).join('/');
    const url = `https://github.com/${repo}/releases/download/${want.release}/${want.file}`, got = join(tmpdir(), want.file);
    console.log(`public/hikes: fetching the ${want.made} edition`);
    // curl follows GitHub's redirect, retries, and works through the cloud session's proxy.
    execFileSync('curl', ['-fsSL', '--retry', '4', '--retry-delay', '3', '-o', got, url], { stdio: 'inherit' });
    if (sum(got) !== want.sha256) throw new Error(`${want.file} does not match tools/hikes/data.json`);
    rmSync(DIR, { recursive: true, force: true });
    mkdirSync(DIR, { recursive: true });
    execFileSync('tar', ['-xzf', got, '-C', join(ROOT, 'public')]);
    rmSync(got);
    writeFileSync(mark, want.sha256);
  }
}
