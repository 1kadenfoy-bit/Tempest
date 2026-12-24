/* global window, document */
// Opens places in the published app in WebKit, Safari's engine, and says what the map holds there: for faults seen
// only on the phone. The picture goes to the job's log too, as text, because a cloud session can read only that.
//   node tools/mac-speed/look.mjs --path=/Tempest/preview/<name>/ --at=<lng>,<lat>,<zoom> [--at=...] [--layer=precipitation]
import { mkdirSync, writeFileSync } from 'node:fs';
import { webkit } from '@playwright/test';

const all = (k) => process.argv.filter((x) => x.startsWith(`--${k}=`)).map((x) => x.slice(k.length + 3));
const [path] = all('path'), layer = all('layer')[0] ?? 'precipitation', WAIT_MS = 45_000;
mkdirSync('mac-speed-out', { recursive: true });

async function look(browser, at, i) {
  const [lng, lat, zoom] = at.split(',').map(Number);
  const c = await browser.newContext({ viewport: { width: 390, height: 699 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, timezoneId: 'America/Vancouver' });
  await c.addInitScript((p) => localStorage.setItem('tempest.prefs.v1', JSON.stringify(p)), { layer, look: 3, theme: 'light', lastPin: { lng, lat, label: 'here' } });
  const p = await c.newPage(), said = new Map();
  const say = (x) => said.set(x, (said.get(x) ?? 0) + 1);
  p.on('pageerror', (e) => say(`page error ${e.message.slice(0, 300)}`));
  p.on('console', (m) => { if (/error|warn/.test(m.type())) say(m.text().slice(0, 300)); });
  await p.goto(`https://1kadenfoy-bit.github.io${path}?3d`);
  await p.waitForFunction(() => window.tempestMap?.getLayer('hillshade'), null, { timeout: 60_000 });
  await p.evaluate(([center, z]) => window.tempestMap.jumpTo({ center, zoom: z, pitch: 60 }), [[lng, lat], zoom]);
  await p.waitForTimeout(WAIT_MS);
  const state = await p.evaluate(() => {
    const map = window.tempestMap, held = {};
    for (const id of ['snow-heights', 'landscape']) {
      const tiles = Object.values(map.style.tileManagers?.[id]?._inViewTiles?._tiles ?? map.style.tileManagers?.[id]?._tiles ?? {});
      held[id] = tiles.map((t) => [t.tileID.canonical.z, t.state, t.dem ? [10, 128, 240].map((k) => Math.round(t.dem.get(k, k))) : null]);
    }
    return { data: { ...document.body.dataset }, browser: navigator.userAgent, layers: map.getStyle().layers.filter((l) => /snow|landscape/.test(l.id)).map((l) => [l.id, l.layout?.visibility]), lines: localStorage.getItem('tempest.snow-lines.v1')?.length ?? 0, held };
  });
  console.log(`== ${at}`, JSON.stringify(state));
  for (const [text, n] of said) console.log(`${n}x ${text}`);
  // Without a graphics chip a leaning frame can take too long for a picture.
  const picture = await p.screenshot({ type: 'jpeg', quality: 45, timeout: 60_000 }).catch((e) => { console.log(`no picture: ${e.message.slice(0, 100)}`); return Buffer.alloc(0); });
  writeFileSync(`mac-speed-out/look-${i}.jpg`, picture);
  for (let k = 0, b = picture.toString('base64'); k < b.length; k += 4000) console.log(`PICTURE${i} ${b.slice(k, k + 4000)}`);
  await c.close();
}

const browser = await webkit.launch();
for (const [i, at] of all('at').entries()) await look(browser, at, i);
await browser.close();
