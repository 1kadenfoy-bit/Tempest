// Runs the app's own speed test (?perf) on this Mac and saves what it measured.
//   node tools/mac-speed/run.mjs --path=/Tempest/preview/<name>/ --on=webkit|chromium|simulator --label=<name> [--dist=<built app>] [--phone="iPhone 12"]
// The app comes from a folder built here (--dist, under /Tempest/) or from the
// published site, passed through this machine so the results can come back.
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { extname, join, normalize } from 'node:path';
import { Readable } from 'node:stream';
import { chromium, webkit } from '@playwright/test';
import { KADEN } from '../perf/kaden-setup.mjs';

const arg = (k, d = '') => process.argv.find((x) => x.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const SITE = 'https://1kadenfoy-bit.github.io', path = arg('path', '/Tempest/'), dist = arg('dist'), on = arg('on', 'webkit'), label = arg('label', on);
const out = 'mac-speed-out'; mkdirSync(out, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };
const withReport = (html) => html.replace('</head>', '<script src="/__report.js"></script></head>');
let finish; const finished = new Promise((r) => (finish = r));

createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x');
  try {
    if (u.pathname === '/__result') {
      let b = ''; for await (const d of q) b += d;
      r.end(); const m = JSON.parse(b);
      if (m.name === 'done') finish(m.data); else console.log(m.data.steps, m.data.last);
      return;
    }
    if (u.pathname === '/__report.js') return void r.setHeader('content-type', 'text/javascript').end(readFileSync(new URL('report.js', import.meta.url)));
    if (dist && u.pathname.startsWith('/Tempest/')) {
      const rel = normalize(decodeURIComponent(u.pathname.slice('/Tempest/'.length)) || 'index.html');
      const f = join(dist, rel);
      if (!rel.startsWith('..') && existsSync(f) && statSync(f).isFile()) {
        r.setHeader('content-type', TYPES[extname(f)] ?? 'application/octet-stream');
        return void (f.endsWith('.html') ? r.end(withReport(readFileSync(f, 'utf8'))) : createReadStream(f).pipe(r));
      }
    }
    const a = await fetch(SITE + u.pathname + u.search, { headers: { 'accept-encoding': 'identity', ...(q.headers.range ? { range: q.headers.range } : {}) } });
    r.statusCode = a.status;
    for (const h of ['content-type', 'content-range', 'accept-ranges', 'etag', 'content-length']) if (a.headers.get(h) && !(h === 'content-length' && a.headers.get('content-encoding'))) r.setHeader(h, a.headers.get(h));
    if ((a.headers.get('content-type') ?? '').includes('text/html')) { r.removeHeader('content-length'); r.removeHeader('etag'); return void r.end(withReport(await a.text())); }
    if (!a.body) return void r.end();
    Readable.fromWeb(a.body).on('error', () => r.destroy()).pipe(r);
  } catch (e) { r.statusCode = 502; r.end(String(e)); }
}).listen(4181);

const url = `http://localhost:4181${path}?perf${arg('3d') ? '&3d' : ''}`;
const run = (...a) => execFileSync(a[0], a.slice(1), { encoding: 'utf8', timeout: 500_000 });
let shot = async () => undefined, close = async () => undefined;
if (on === 'simulator') {
  const name = arg('phone', 'iPhone 12');
  const id = run('xcrun', 'simctl', 'create', 'speed', name).trim();
  run('xcrun', 'simctl', 'bootstatus', id, '-b');
  run('xcrun', 'simctl', 'openurl', id, url);
  shot = async () => run('xcrun', 'simctl', 'io', id, 'screenshot', `${out}/${label}.png`);
} else {
  const mac = process.platform === 'darwin';
  const b = await (on === 'webkit' ? webkit.launch() : chromium.launch(mac ? { channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] } : { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }));
  // The size and sharpness of the iPhone 12's Safari, as in docs/reports/performance/data.
  const c = await b.newContext({ viewport: { width: 390, height: 699 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, timezoneId: 'America/Vancouver' });
  // The phone's own settings on Dec 11 (3D, stations and peaks on).
  await c.addInitScript((k) => { if (!localStorage.getItem('tempest.prefs.v1')) localStorage.setItem('tempest.prefs.v1', JSON.stringify(k)); }, { ...KADEN, stations: true, mapSettings: { ...KADEN.mapSettings, peaks: true } });
  const p = await c.newPage();
  p.on('pageerror', (e) => console.log('page error', e.message.slice(0, 200), /ResizeObserver/.test(e.message) ? '' : (e.stack ?? '').slice(0, 1500)));
  await p.goto(url, { waitUntil: 'commit' });
  shot = () => p.screenshot({ path: `${out}/${label}.png` });
  close = () => b.close();
}
const limit = Number(arg('minutes', '16'));
const halfway = setTimeout(() => shot().catch(() => undefined), 60_000);
const data = await Promise.race([finished, new Promise((r) => setTimeout(() => r({ fail: `nothing back in ${limit} minutes` }), limit * 60_000))]);
clearTimeout(halfway);
writeFileSync(join(out, `${label}.json`), JSON.stringify({ label, on, path, ...data }));
console.log(`== ${label}`, data.fail ?? '', JSON.stringify(data.marks), data.errors?.join(' | '));
for (const s of data.tour?.steps ?? []) console.log(s.name.padEnd(28), s.frames ? `${s.frames.fps} fps, slowest 1% ${s.frames.low1}, worst ${s.frames.worstMs} ms, code ${s.frames.frameCpuMs?.median ?? '-'} ms` : '', /Draw|Yard/.test(s.name) ? s.notes.join('; ') : '');
// Where each part's time went: the step's name, how often, in all, and the longest.
for (const s of data.tour?.steps ?? []) for (const x of (s.timings ?? []).filter((t) => t.kind === 'busy').slice(0, 8)) console.log(`busy ${s.name}: ${x.name} ×${x.count}, ${x.totalMs} ms, worst ${x.maxMs} ms`);
for (const v of data.views ?? []) console.log(JSON.stringify(v));
await shot().then(close).catch(() => undefined);
process.exit(0);
