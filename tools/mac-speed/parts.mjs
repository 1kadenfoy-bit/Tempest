/* global window, WebGL2RenderingContext */
// What makes moving the 3D map slow: moves the same stretch of map with one part switched off at a time, and times the
// page's own calls to the graphics chip, where the page can be left waiting. First over ground it has just been on, then
// (--new) over new ground each time, where every map piece has still to arrive: that is the slow part on a phone.
// With --clouds the map is under a made-up sky (two sheets, broken in places): what the clouds cost.
//   node tools/mac-speed/parts.mjs --url=https://…/Tempest/ --at=<lng>,<lat>,<zoom> [--at=…] [--new] [--clouds] [--only=<part>;<part>] [--rounds=2] [--on=webkit|chromium]
import { chromium, webkit } from '@playwright/test';

const all = (k) => process.argv.filter((x) => x.startsWith(`--${k}=`)).map((x) => x.slice(k.length + 3));
const [url] = all('url'), on = all('on')[0] ?? 'webkit', seconds = Number(all('seconds')[0] ?? 4);
const [only] = all('only'), rounds = Number(all('rounds')[0] ?? (process.argv.includes('--new') ? 2 : 1));

/** Parts to switch off, by the names of their map layers; a word on its own is a change to the whole map. */
const PARTS = {
  'everything': null,
  'without clouds': '^clouds$',
  'clouds see-through': 'through',
  'without trees': '^trees-3d$',
  'without waves': '^wave-(sea|crests)$',
  'without landscape and snow': 'landscape|snow|woods',
  'without hill shading': 'hillshade',
  'without contours': 'contour',
  'without buildings': 'building',
  'without names': 'symbol',
  'half as sharp': 'sharpness',
  'flat ground': 'flat',
  'without the wait for the chip': 'wait',
  'without lighter frames': 'frames',
  'everything, again': null,
};
/** Rows of new ground, this far apart; after the last one, the next starts this far east. */
const ROW = 0.2, ROWS = 10, EAST = 1.1;

const timeCalls = () => {
  const calls = (window.glCalls = new Map()), proto = WebGL2RenderingContext.prototype;
  for (const key of Object.getOwnPropertyNames(proto)) {
    const d = Object.getOwnPropertyDescriptor(proto, key);
    if (typeof d.value !== 'function') continue;
    const fn = d.value;
    proto[key] = function (...a) {
      const t0 = performance.now();
      const r = fn.apply(this, a);
      if (!calls.has(key)) calls.set(key, [0, 0]);
      const c = calls.get(key);
      c[0]++; c[1] += performance.now() - t0;
      return r;
    };
  }
};

/** Moves the map east and back at a steady speed; the first time, the pictures of that ground are not there yet. */
const move = async ([ms, back]) => {
  const map = window.tempestMap, c = map.getCenter(), step = 220 * (360 / (512 * 2 ** map.getZoom()));
  window.glCalls.clear();
  const times = [], inFrame = [], whole = map._render;
  const seen = () => times.push(performance.now());
  map._render = function (...a) { const t = performance.now(); try { return whole.apply(this, a); } finally { inFrame.push(performance.now() - t); } };
  map.on('render', seen);
  const start = performance.now();
  for (const at of back ? [c.lng + step, c.lng] : [c.lng + step * 2]) {
    await new Promise((r) => { map.once('moveend', r); map.easeTo({ center: [at, c.lat], duration: back ? ms / 2 : ms, easing: (t) => t }); });
  }
  const took = performance.now() - start, n = Math.max(1, times.length);
  map.off('render', seen);
  map._render = whole;
  const calls = [...window.glCalls].sort((a, b) => b[1][1] - a[1][1]).slice(0, 7).map(([k, [count, t]]) => `${k} ${(t / n).toFixed(1)} ms (${(count / n).toFixed(1)}x)`);
  return { fps: +((n / took) * 1000).toFixed(1), code: +(inFrame.reduce((s, x) => s + x, 0) / n).toFixed(1), chipCalls: +([...window.glCalls.values()].reduce((s, x) => s + x[1], 0) / n).toFixed(1), calls };
};

const change = ([what, off]) => {
  const map = window.tempestMap;
  // The library's own way of finding the map pieces of a view (app/map/light-frames.ts).
  if (what === 'frames') { if (off) { window.wasUpdate = map.style._updateSources; delete map.style._updateSources; } else map.style._updateSources = window.wasUpdate; return; }
  if (what === 'wait') { const proto = WebGL2RenderingContext.prototype; if (off) { window.wasFence = proto.fenceSync; proto.fenceSync = () => null; } else proto.fenceSync = window.wasFence; return; }
  if (what === 'through') return void map.getLayer('clouds').implementation.setSolid(!off);
  if (what === 'sharpness') return void map.setPixelRatio(off ? map.getPixelRatio() / 2 : map.getPixelRatio() * 2);
  if (what === 'flat') { if (off) { window.wasTerrain = map.getTerrain(); map.setTerrain(null); } else map.setTerrain(window.wasTerrain); return; }
  if (!off) { for (const id of window.switchedOff) map.setLayoutProperty(id, 'visibility', 'visible'); return; }
  const match = new RegExp(what);
  window.switchedOff = map.getStyle().layers.concat(['trees-3d', 'clouds', 'wave-sea', 'wave-crests'].map((id) => ({ id, type: 'custom' })))
    .filter((l) => map.getLayer(l.id) && (match.test(l.id) || match.test(l.type)) && map.getLayoutProperty(l.id, 'visibility') !== 'none').map((l) => l.id);
  for (const id of window.switchedOff) map.setLayoutProperty(id, 'visibility', 'none');
  return window.switchedOff.length;
};

/** Hands the clouds' own drawing a sky, and keeps the app from taking it away. */
const sky = ([lng, lat]) => {
  const layer = window.tempestMap.getLayer('clouds').implementation, n = 40, slices = 40, data = new Uint8Array(n * n * slices * 2);
  for (let s = 0; s < slices; s++) for (let i = 0; i < n * n; i++) {
    const z = (s + 0.5) * 300, gap = 0.5 + 0.5 * Math.sin((i % n) / 3.1) * Math.cos(Math.floor(i / n) / 2.7), o = (s * n * n + i) * 2;
    data[o] = 255 * (z > 1200 && z < 1500 + 1500 * gap ? 0.75 : z > 4200 && z < 5000 ? 0.6 * gap : 0);
    data[o + 1] = 200;
  }
  layer.setVolume({ bbox: [lng - 1, lat - 0.7, lng + 1, lat + 0.7], nx: n, ny: n, data, any: true });
  layer.setVisible(true);
  layer.setVolume = layer.setVisible = () => undefined;
};

const fresh = process.argv.includes('--new'), mac = process.platform === 'darwin';
const browser = await (on === 'webkit' ? webkit.launch() : chromium.launch({ args: mac ? ['--use-angle=metal', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }));
for (const at of all('at')) {
  const [lng, lat, zoom] = at.split(',').map(Number);
  const c = await browser.newContext({ viewport: { width: 390, height: 699 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, timezoneId: 'America/Vancouver' });
  await c.addInitScript((p) => localStorage.setItem('tempest.prefs.v1', JSON.stringify(p)), { layer: 'map', look: 3, theme: 'light', lastPin: { lng, lat, label: 'here' } });
  await c.addInitScript(timeCalls);
  const p = await c.newPage();
  await p.goto(`${url}?3d`);
  await p.waitForFunction(() => window.tempestMap?.getTerrain(), null, { timeout: 60_000 });
  await p.evaluate(([center, z]) => window.tempestMap.jumpTo({ center, zoom: z, pitch: 60 }), [[lng, lat], zoom]);
  await p.waitForTimeout(25_000);
  if (process.argv.includes('--clouds')) await p.evaluate(sky, [lng, lat]);
  const say = (name, r) => console.log(`${name.padEnd(28)} ${String(r.fps).padStart(5)} a second, page ${r.code} ms a frame, of it in chip calls ${r.chipCalls} ms: ${r.calls.join(', ')}`);
  console.log(`== ${at}`);
  if (!fresh) say('first time over it', await p.evaluate(move, [seconds * 1000, !fresh]));
  const parts = Object.entries(PARTS).filter(([name]) => !only || only.split(';').includes(name)), sums = new Map();
  // Every other round goes the other way through the parts, so ground and drift fall evenly.
  const turns = Array.from({ length: rounds }, (_, r) => (r % 2 ? [...parts].reverse() : parts)).flat();
  for (const [row, [name, what]] of turns.entries()) {
    const n = what && await p.evaluate(change, [what, true]);
    if (fresh) await p.evaluate((center) => window.tempestMap.jumpTo({ center }), [lng + EAST * Math.floor(row / ROWS), lat + ROW * (row % ROWS)]);
    await p.waitForTimeout(fresh ? 12_000 : 2500);
    const r = await p.evaluate(move, [seconds * 1000, !fresh]);
    say(name + (n ? ` (${n})` : ''), r);
    sums.set(name, [...(sums.get(name) ?? []), r]);
    if (what) await p.evaluate(change, [what, false]);
  }
  const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  for (const [name, rs] of sums) console.log(`middle of ${rs.length}: ${name.padEnd(28)} ${middle(rs.map((r) => r.fps))} a second, page ${middle(rs.map((r) => r.code))} ms`);
  await c.close();
}
await browser.close();
