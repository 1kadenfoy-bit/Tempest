// Area: weather
import { readFileSync } from 'node:fs';
import { expect, openSettings, pickLayer, test, type BrowserContext, type Page } from './fixtures';
import type { Map as MapLibreMap } from 'maplibre-gl';

// Radar (no v8 design): ECCC's GeoMet is stubbed with answers saved on
// Nov 17, 2026, moved to the present, so the test never depends on live
// radar. Open-Meteo's point service is refused (its daily limit is precious);
// the forecast's run list (map files) still loads, so the save panel opens.
test.use({ geolocation: { latitude: 49.38, longitude: -123.28 }, permissions: ['geolocation'], serviceWorkers: 'block' });

const fixture = (name: string) => readFileSync(new URL(`../adapters/eccc-radar/fixtures/${name}`, import.meta.url));
const STEP = 6 * 60_000;
/** The newest frame ECCC would hold now (a few minutes behind), and the type product one frame later. */
// The frames are made from the real clock, and the test brings its own
// radar answers: no recorded weather (e2e/fixtures.ts).
test.use({ weather: 'live' });
const newest = Math.floor((Date.now() - 4 * 60_000) / STEP) * STEP;
const iso = (t: number) => new Date(t).toISOString().replace('.000Z', 'Z');

function capabilities(layer: string): string {
  const file = layer === 'Radar_1km_SfcPrecipType' ? 'caps-Radar_1km_SfcPrecipType-2026-11-17.xml'
    : layer === 'RADAR_1KM_RSNO' ? 'caps-RADAR_1KM_RSNO-2026-11-17.xml'
    : layer.startsWith('RADAR_COVERAGE') ? 'caps-RADAR_COVERAGE_RRAI.INV-2026-11-17.xml' : 'caps-RADAR_1KM_RRAI-2026-11-17.xml';
  const end = layer === 'Radar_1km_SfcPrecipType' ? newest - STEP : newest;
  return fixture(file).toString('utf8').replace(/(<Dimension name="time"[^>]*default=")[^"]*("[^>]*>)[^<]*/, `$1${iso(end)}$2${iso(end - 3 * 3_600_000)}/${iso(end)}/PT6M`);
}

async function stubGeoMet(context: BrowserContext, answerMs = 0) {
  const asked: URL[] = [];
  await context.route('**/api.open-meteo.com/**', (r) => r.abort());
  await context.route('**/geo.weather.gc.ca/geomet**', async (r) => {
    const u = new URL(r.request().url());
    asked.push(u);
    const q = (k: string) => u.searchParams.get(k) ?? u.searchParams.get(k.toUpperCase()) ?? '';
    const headers = { 'access-control-allow-origin': '*' };
    const request = q('request');
    if (request === 'GetCapabilities') return r.fulfill({ status: 200, contentType: 'text/xml', headers, body: capabilities(q('layer')) });
    if (request === 'GetMap') {
      if (answerMs) await new Promise((done) => setTimeout(done, answerMs));
      const layer = q('layers');
      if (layer.startsWith('RADAR_COVERAGE')) return r.fulfill({ status: 200, contentType: 'image/png', headers, body: fixture('tile-coverage-empty.png') });
      return r.fulfill({ status: 200, contentType: 'image/png', headers, body: fixture(layer === 'Radar_1km_SfcPrecipType' ? 'tile-Radar_1km_SfcPrecipType-2026-11-17.png' : 'tile-RADAR_1KM_RRAI-2026-11-17.png') });
    }
    if (request === 'GetFeatureInfo') {
      const layer = q('layers');
      const body = layer === 'Radar_1km_SfcPrecipType' ? fixture('fi-type-near-2026-11-17.json')
        : layer === 'RADAR_1KM_RRAI' ? fixture('fi-rrai-rain-2026-11-17.json') : '{}';
      return r.fulfill({ status: 200, contentType: 'application/json', headers, body });
    }
    return r.fulfill({ status: 404, headers, body: '' });
  });
  return asked;
}

/**
 * How many textures each piece of the raised ground is painted in: one for each run of layers painted onto the ground,
 * among the layers on show. Each is 5.6 MB a piece, and the phone's browser stops when graphics memory runs out.
 */
const paintings = (page: Page) => page.evaluate(() => {
  const map = (window as unknown as { tempestMap: MapLibreMap }).tempestMap, zoom = map.getZoom();
  const onGround = new Set(['background', 'fill', 'line', 'raster', 'hillshade', 'color-relief']);
  let runs = 0, before = false;
  for (const id of map.getLayersOrder()) {
    const l = map.getLayer(id) as unknown as { type: string; isHidden(zoom: number): boolean; implementation?: { renderToTerrainTile?: unknown } };
    if (l.isHidden(zoom)) continue;
    const now = onGround.has(l.type) || !!l.implementation?.renderToTerrainTile;
    if (now && !before) runs++;
    before = now;
  }
  return runs;
});

test('radar: ECCC frames on the one cursor, loop, legend, value at the pin, online only', async ({ page, context }) => {
  test.setTimeout(120_000);
  const asked = await stubGeoMet(context);
  await page.goto('/?insets=47,34');
  await expect(page.locator('body')).toHaveAttribute('data-run', 'ready', { timeout: 60_000 });
  // The base map and the weather: with no radar on show, its layer adds no third painting of the ground (Dec 26 2026).
  const radarOn = () => page.evaluate(() => (window as unknown as { tempestMap: MapLibreMap }).tempestMap.getLayoutProperty('radar-pictures', 'visibility') as string);
  await expect.poll(radarOn).toBe('none');
  await expect.poll(() => paintings(page)).toBe(2);
  await pickLayer(page, 'Radar');
  await expect(page.locator('body')).toHaveAttribute('data-radar', 'ready', { timeout: 30_000 });
  await expect.poll(radarOn).toBe('visible');

  // Legend: the same rain, mixed and snow colours as Precipitation (Kaden, Dec 15 2026, Round 6
  // comment: radar and precipitation share smooth colours; was ECCC's own classes).
  const legend = page.locator('#legend-row .legend');
  await expect(legend.locator('.legend-name')).toHaveText(['Rain', 'Mixed', 'Snow']);
  // The source button stays (Kaden's interface rule 3, Nov 20); no window to choose for observed frames.
  await expect(page.locator('#model-pill')).toBeVisible();
  await expect(page.locator('#window-button')).toBeHidden();

  // The cursor sits on the newest type frame; the scrubber spans the last 3 hours.
  const typeNewest = new Date(newest - STEP).toISOString();
  await expect(page.locator('body')).toHaveAttribute('data-radar-frame', typeNewest);
  await expect(page.locator('#cursor-note')).toHaveText(/min ago|^now$/);
  await expect(page.locator('#summary-before')).toHaveText('31 frames · every 6 min');
  // The newest frame's age and the next look (Kaden's interface rules 2 and 7, Nov 20); the source button names ECCC radar.
  await expect(page.locator('#run-age')).toHaveText(/^(\d+ min old|now) · next (in \d+ (min|h)|any minute now)$/);

  // The value at the pin, as ECCC classes it (the stub answers light rain next to the pin).
  await expect(page.locator('.pin-readout strong')).toHaveText('Light rain', { timeout: 15_000 });
  // The pin shows only name · value · elevation, no source note (Kaden's interface rule, Nov 21).

  // ECCC's own WMS pictures, at the cursor's frame, in 3857. The map asks for them while it
  // draws a frame; on GitHub's software drawing a frame can come after the pin's value (frames are
  // paced to the drawing since Dec 11, fix 1), so the asking is waited for, as the readout is.
  const tiles = () => asked.filter((u) => u.searchParams.get('request') === 'GetMap' && u.searchParams.get('layers') === 'Radar_1km_SfcPrecipType');
  await expect.poll(() => tiles().length, { timeout: 15_000 }).toBeGreaterThan(0);
  const map = tiles();
  expect(map.some((u) => u.searchParams.get('time') === iso(newest - STEP))).toBe(true);
  expect(map[0]!.searchParams.get('crs')).toBe('EPSG:3857');
  expect(asked.some((u) => u.searchParams.get('layers') === 'RADAR_COVERAGE_RRAI.INV')).toBe(true);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'test-results/screens/radar.png' });

  // Play from the newest frame starts the loop an hour back, then steps forward.
  // Every frame shown is recorded in the page (a frame lasts under half a second, too short to catch by polling on a busy machine).
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { seenFrames: string[] }).seenFrames = seen;
    new MutationObserver(() => { const f = document.body.dataset.radarFrame; if (f && seen[seen.length - 1] !== f) seen.push(f); })
      .observe(document.body, { attributes: true, attributeFilter: ['data-radar-frame'] });
  });
  await page.click('#play-button');
  const loopStart = new Date(newest - STEP - 3_600_000).toISOString();
  const next = new Date(newest - STEP - 3_600_000 + STEP).toISOString();
  const seen = () => page.evaluate(() => (window as unknown as { seenFrames: string[] }).seenFrames);
  await expect.poll(async () => { const f = await seen(); const i = f.indexOf(loopStart); return i >= 0 && f[i + 1] === next; }, { timeout: 10_000 }).toBe(true);
  await page.click('#play-button');
  // Polite: only the hour that Play goes through is loaded (11 frames, not all 31; since Dec 24). Since frames are paced to the
  // drawing (Dec 11, fix 1), play draws more of the frames it passes, so up to 11 are asked; Kaden
  // raised the limit from under 10 to at most 15 (Dec 11): 8 to 11 were seen in 22 runs, and 15, under
  // half of 31, still proves the loop never asks for all of them.
  const times = new Set(asked.filter((u) => u.searchParams.get('request') === 'GetMap' && !u.searchParams.get('layers')!.startsWith('RADAR_COVERAGE')).map((u) => u.searchParams.get('time')));
  expect(times.size, `radar pictures asked for: ${[...times].sort().join(', ')}`).toBeLessThanOrEqual(15);

  // Now goes back to the newest frame.
  await page.click('#now-button');
  await expect(page.locator('body')).toHaveAttribute('data-radar-frame', typeNewest);

  // Save for offline: radar can be ticked like any layer and saves what its
  // source allows, with a note (the card, Kaden Nov 22).
  await openSettings(page);
  await page.locator('#save-data').click();
  await expect(page.locator('.ofl-card')).toBeVisible();
  await page.locator('.ofl-handle').click();
  await expect(page.locator('.ofl-row', { hasText: 'Radar' })).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/screens/radar-save.png' });
  await page.locator('.ofl-close').click();
  await expect(page.locator('.ofl-card')).toBeHidden();
});

test('radar: plays like a movie, every frame on the map before the next, however slow the source (Kaden, Dec 24 2026)', async ({ page, context }) => {
  test.setTimeout(150_000);
  // ECCC takes about a second an answer.
  await stubGeoMet(context, 1200);
  await page.goto('/?insets=47,34');
  await expect(page.locator('body')).toHaveAttribute('data-run', 'ready', { timeout: 60_000 });
  await pickLayer(page, 'Radar');
  const typeNewest = newest - STEP;
  await expect(page.locator('body')).toHaveAttribute('data-radar-frame', new Date(typeNewest).toISOString(), { timeout: 30_000 });
  // Every frame drawn, with the time the card showed when the next one came.
  await page.evaluate(() => {
    const seen: { frame: string; clock: string }[] = [];
    (window as unknown as { movie: typeof seen }).movie = seen;
    const look = () => {
      const frame = document.body.dataset.radarFrame!, clock = document.querySelector('#cursor-time')!.textContent!;
      if (seen.at(-1)?.frame !== frame) seen.push({ frame, clock }); else seen.at(-1)!.clock = clock;
      requestAnimationFrame(look);
    };
    look();
  });
  await page.click('#play-button');
  const hour = Array.from({ length: 11 }, (_, i) => new Date(typeNewest - 3_600_000 + i * STEP).toISOString());
  const movie = () => page.evaluate(() => (window as unknown as { movie: { frame: string; clock: string }[] }).movie);
  // The newest, the whole hour in order with none left out, and the start of the hour again.
  await expect.poll(async () => (await movie()).length, { timeout: 60_000 }).toBeGreaterThan(12);
  const seen = await movie();
  expect(seen.slice(0, 13).map((s) => s.frame)).toEqual([hour[10], ...hour, hour[0]]);
  // The clock never ran on without the picture: each frame had a time of its own.
  expect(new Set(seen.slice(1, 12).map((s) => s.clock)).size).toBe(11);
  await page.click('#play-button');
  await expect(page.locator('#play-button')).toHaveAttribute('aria-label', 'Play through time');
});

test('radar: a labelled line where ECCC’s radar network ends (Dec 5)', async ({ page, context }) => {
  test.setTimeout(120_000);
  await stubGeoMet(context);
  await page.goto('/?insets=47,34');
  await expect(page.locator('body')).toHaveAttribute('data-run', 'ready', { timeout: 60_000 });
  await pickLayer(page, 'Radar');
  await expect(page.locator('body')).toHaveAttribute('data-radar', 'ready', { timeout: 30_000 });
  // Close in, inside Canada: no line.
  expect(await page.evaluate(() => document.body.dataset.border ?? '')).toBe('');
  // Out over the Pacific: the network's edge, each side named.
  await page.evaluate(() => (window as unknown as { tempestMap: { jumpTo(o: object): void } }).tempestMap.jumpTo({ center: [-128, 49], zoom: 4 }));
  await page.waitForFunction(() => (document.body.dataset.borderOnScreen ?? '').includes('ECCC radar ends here'), null, { timeout: 30_000 });
  expect((await page.evaluate(() => document.body.dataset.borderOnScreen ?? '')).split('|')).toContain('ECCC radar');
  await page.screenshot({ path: 'test-results/screens/radar-edge.png' });
});
