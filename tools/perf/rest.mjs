// What the app does with nobody touching it (battery; Kaden's item 18, Dec 31):
// each layer in 3D, left alone for a few seconds. Prints the map's draws, what
// asked for them, the page's and the graphics process's busy time and the
// downloads, all a second.
//
//   node tools/perf/rest.mjs [--url=http://localhost:4173/] [--weather=default]
//        [--layers=Wind,Clouds] [--seconds=4] [--zoom=12] [--pitch=55] [--at=-122.948,49.3895] [--flat]
//
// The build machine draws in software, far slower than a phone: how many draws
// an animation makes here says little, but a layer at rest should make none.
/* global window, document */
import { chromium } from 'playwright';
import { KADEN } from './kaden-setup.mjs';
import { useRecordedWeather } from './recorded.mjs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const url = arg('url', 'http://localhost:4173/');
const weather = arg('weather', 'default');
const seconds = Number(arg('seconds', '4'));
const layers = arg('layers', 'Map,Precipitation,Temperature,Wind,Clouds,Snow,Sun,Radar,Avalanche,Air quality,Tides,Waves,Rivers').split(',');
const view = { zoom: Number(arg('zoom', '12')), pitch: Number(arg('pitch', '55')), center: arg('at', '-122.948,49.3895').split(',').map(Number) };

const browser = await chromium.launch({ args: process.platform === 'darwin' ? ['--use-angle=metal', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const chip = await browser.newBrowserCDPSession();
/** Processor time of this browser's graphics process so far, in seconds. */
const graphicsSeconds = async () => (await chip.send('SystemInfo.getProcessInfo')).processInfo.filter((p) => /gpu/i.test(p.type)).reduce((s, p) => s + p.cpuTime, 0);
const context = await browser.newContext({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: process.platform === 'darwin' ? 2 : 0.5, hasTouch: true, isMobile: true,
  geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'],
});
if (weather !== 'live') await useRecordedWeather(context, weather);
await context.addInitScript((p) => { if (!localStorage.getItem('tempest.prefs.v1')) localStorage.setItem('tempest.prefs.v1', JSON.stringify(p)); }, KADEN);
const page = await context.newPage();
page.setDefaultTimeout(30_000);
const cdp = await context.newCDPSession(page);
await cdp.send('Performance.enable');
const busy = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
let downloads = 0;
page.on('request', () => { downloads++; });
await page.goto(`${url}?insets=47,34${process.argv.includes('--flat') ? '' : '&3d'}`);
await page.waitForFunction(() => window.tempestMap?.loaded() && document.querySelector('#layer-button'), null, { timeout: 80_000 });
await page.evaluate((v) => window.tempestMap.jumpTo(v), view);
console.log(JSON.stringify(view));
for (const name of layers) {
  try {
    await page.click('#layer-button');
    await page.getByRole('dialog', { name: 'Layers' }).getByRole('button', { name }).last().click();
    // At rest: a second and a half with every tile in and nothing asked for, or 15 s at most.
    for (let calm = 0, k = 0, last = downloads; calm < 3 && k < 30; k++) {
      await page.waitForTimeout(500);
      calm = downloads === last && await page.evaluate(() => window.tempestMap.areTilesLoaded()) ? calm + 1 : 0;
      last = downloads;
    }
    const [b0, g0, d0] = [await busy(), await graphicsSeconds(), downloads];
    const r = await page.evaluate((ms) => new Promise((done) => {
      const m = window.tempestMap, why = {}, own = m.triggerRepaint, t0 = performance.now();
      let draws = 0, asks = 0;
      const count = () => { draws++; };
      m.on('render', count);
      m.triggerRepaint = function () {
        const at = (new Error().stack ?? '').split('\n').slice(2, 4).map((l) => l.trim().replace(/https?:\/\/[^/]+\/(assets\/)?/, '')).join(' < ');
        why[at] = (why[at] ?? 0) + 1;
        own.call(m);
      };
      const raf = window.requestAnimationFrame;
      window.requestAnimationFrame = (f) => { asks++; return raf.call(window, f); };
      setTimeout(() => {
        m.off('render', count); m.triggerRepaint = own; window.requestAnimationFrame = raf;
        done({ draws, asks, why, s: (performance.now() - t0) / 1000, moving: document.getAnimations().filter((a) => a.playState === 'running').length });
      }, ms);
    }), seconds * 1000);
    const per = (n) => (n / r.s).toFixed(1).padStart(5);
    console.log(`${name.padEnd(14)} draws ${per(r.draws)}/s, frames asked ${per(r.asks)}/s, page busy ${(((await busy()) - b0) / r.s * 100).toFixed(0).padStart(3)}%, graphics ${(((await graphicsSeconds()) - g0) / r.s * 100).toFixed(0).padStart(4)}%, downloads ${downloads - d0}, moving on the page ${r.moving}`);
    for (const [k, n] of Object.entries(r.why).sort((a, b) => b[1] - a[1]).slice(0, 3)) console.log(`      ${n}× ${k}`);
  } catch (e) { console.log(`${name}: ${e.message.split('\n')[0]}`); await page.keyboard.press('Escape'); }
}
await browser.close();
