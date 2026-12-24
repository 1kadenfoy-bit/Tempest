// Which graphics do the browsers on this machine really get? node tools/mac-speed/probe.mjs
import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium, webkit } from '@playwright/test';

mkdirSync('mac-speed-out', { recursive: true });
const waiting = new Map();
const server = createServer((q, r) => {
  if (q.method !== 'POST') return void r.setHeader('content-type', 'text/html').end(readFileSync(new URL('probe.html', import.meta.url)));
  let b = ''; q.on('data', (d) => (b += d)).on('end', () => { console.log(b); r.end(); waiting.get(JSON.parse(b).who)?.(); });
}).listen(4180);
const ask = (who, open, s = 90) => new Promise((ok) => {
  const t = setTimeout(() => { console.log(`${who}: no answer in ${s} s`); ok(); }, s * 1000);
  waiting.set(who, () => { clearTimeout(t); ok(); });
  Promise.resolve().then(() => open(`http://localhost:4180/?who=${who}`)).catch((e) => { console.log(who, String(e).slice(0, 600)); clearTimeout(t); ok(); });
});
const run = (...a) => execFileSync(a[0], a.slice(1), { encoding: 'utf8', timeout: 400_000 });

for (const [who, type, o] of [
  ['chromium-window', chromium, { headless: false, args: ['--use-angle=metal', '--ignore-gpu-blocklist'] }],
  ['chromium-hidden', chromium, { channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] }],
  ['webkit-hidden', webkit, {}],
]) {
  if (process.platform !== 'darwin' && who !== 'chromium-hidden') continue;
  await ask(who, async (url) => {
    const b = await type.launch(process.platform === 'darwin' ? o : { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    await (await b.newPage()).goto(url);
    setTimeout(() => b.close(), 85_000).unref();
  });
}
if (process.platform === 'darwin') {
  await ask('safari-mac', (url) => { run('open', '-a', 'Safari', url); });
  const list = JSON.parse(run('xcrun', 'simctl', 'list', 'devices', 'available', '--json')).devices;
  const phones = Object.entries(list).flatMap(([os, d]) => d.map((x) => ({ os: os.split('.').pop(), ...x }))).filter((x) => /iPhone/.test(x.name));
  console.log(phones.map((x) => `${x.name} ${x.os}`).join(', '));
  const phone = phones.filter((x) => x.name === 'iPhone 17 Pro').pop() ?? phones.pop();
  console.log('simulator:', phone.name, phone.os);
  run('xcrun', 'simctl', 'bootstatus', phone.udid, '-b');
  await ask('safari-iphone-simulator', (url) => { run('xcrun', 'simctl', 'openurl', phone.udid, url); }, 180);
  run('xcrun', 'simctl', 'io', phone.udid, 'screenshot', 'mac-speed-out/simulator.png');
}
server.close(); process.exit(0);
