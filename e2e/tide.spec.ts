// Area: weather
// The Tides layer (Kaden, Dec 26, 2026: "The tide mockup looks great please
// implement"): how high the water stands and how it runs, at the pin and on
// the map, with the upright Height | Flow switch.
//
// The tide itself is worked out by the app from its own stations. No recorded
// set holds the sea's forecast, the currents or the river gauges, so their
// answers are made up here in the sources' own form: the sea 0.5 m above its
// middle, 0.3 m of it the weather's, water running north east, and rivers that
// swing twice a day.
import { expect, test, pickLayer, type Page } from './fixtures';
import { geoTiff } from './geo-tiff';

test.use({ serviceWorkers: 'block' });
const PLACES = {
  bay: { lng: -123.23, lat: 49.3, label: 'English Bay' },
  pitt: { lng: -122.575, lat: 49.42, label: 'Pitt Lake' },
  harrison: { lng: -121.8, lat: 49.37, label: 'Harrison Lake' },
  city: { lng: -123.12, lat: 49.26, label: 'Vancouver' },
  halifax: { lng: -62, lat: 43.5, label: 'Off Halifax' },
};
const RUN = '2026-11-28T00:00:00Z', headers = { 'access-control-allow-origin': '*' };
const valueOf = (url: string) => (url.includes('SeaSfcHeight') ? 0.5 : url.includes('StormSurge') ? 0.3 : 0.6);

async function open(page: Page, at: keyof typeof PLACES, sources = true) {
  await page.route(/geo\.weather\.gc\.ca.*(GDSPS|CIOPS|CAPS-Ocean)/, (r) => {
    if (!sources) return r.abort();
    const url = decodeURIComponent(r.request().url());
    if (url.includes('GetCapabilities')) {
      const layer = /layer=([^&]+)/.exec(url)![1]!, to = layer.includes('GDSPS') ? '2026-12-08T00:00:00Z' : '2026-11-30T00:00:00Z';
      return r.fulfill({ contentType: 'text/xml', headers, body: `<Layer><Name>${layer}</Name><Dimension name="time" units="ISO8601" default="${RUN}">${RUN}/${to}/PT1H</Dimension><Dimension name="reference_time" units="ISO8601" default="${RUN}">${RUN}</Dimension></Layer>` });
    }
    if (url.includes('GetFeatureInfo')) return r.fulfill({ contentType: 'application/json', headers, body: JSON.stringify({ features: [{ properties: { value: valueOf(url) } }] }) });
    const pair = (name: string) => new RegExp(`${name}\\(([^,]+),([^)]+)\\)`).exec(url)!.slice(1).map(Number) as [number, number];
    const [s, n] = pair('lat'), [w, e] = pair('long'), [, nx, ny] = /scalesize=long\((\d+)\),lat\((\d+)\)/.exec(url)!.map(Number) as [number, number, number];
    return r.fulfill({ contentType: 'image/tiff', headers, body: geoTiff(w, s, e, n, nx, ny, valueOf(url)) });
  });
  await page.route(/api\.weather\.gc\.ca.*hydrometric/, (r) => {
    if (!sources) return r.abort();
    const now = Date.parse('2026-11-28T06:30:00Z'), features = Array.from({ length: 10 * 24 }, (_, k) => { const t = now - k * 3_600_000; return { properties: { DATETIME: new Date(t).toISOString(), LEVEL: 1.5 + Math.sin((t / 44_712_000) * 2 * Math.PI) } }; });
    return r.fulfill({ contentType: 'application/json', headers, body: JSON.stringify({ features }) });
  });
  await page.addInitScript((pin) => {
    if (!localStorage.getItem('tempest.prefs.v1')) localStorage.setItem('tempest.prefs.v1', JSON.stringify({ lastPin: pin }));
  }, PLACES[at]);
  await page.goto('/?insets=47,34');
  await pickLayer(page, 'Tides');
  await expect(page.locator('body')).toHaveAttribute('data-tide-pin', /./, { timeout: 60_000 });
}
const hero = (page: Page) => page.locator('#hero-value');
const number = (t: string) => Number(t.replace('−', '-'));

test('the card says how high the water stands, and its parts add up', async ({ page }) => {
  await open(page, 'bay');
  await expect(hero(page)).toHaveText(/^\d\.\d$/, { timeout: 60_000 });
  await expect(page.locator('#hero-unit')).toHaveText('m');
  await expect(page.locator('#hero-chip-text')).toHaveText(/^((Rising|Falling) \d+ cm an hour|High water|Low water)$/);
  await expect(page.locator('#bin-picker button')).toHaveText(['1 h', '3 h']);
  await expect(page.locator('#chart')).toHaveAttribute('data-bars', 'true');
  await expect(page.locator('body')).toHaveAttribute('data-tide-map', 'forecast', { timeout: 60_000 });
  await page.screenshot({ path: 'test-results/tide-card.png' });
  await page.click('#sheet-handle');
  const sum = page.locator('.card-sum');
  await expect(sum.locator('.sum-factor')).toHaveCount(4, { timeout: 30_000 });
  const total = number(await sum.locator('.sum-total').innerText()), base = number(await sum.locator('.sum-base').innerText());
  const parts = (await sum.locator('.sum-factor').allInnerTexts()).map(number);
  expect(parts[3], 'the weather’s part').toBeCloseTo(0.3, 2);
  expect(base + parts.reduce((a, b) => a + b, 0)).toBeCloseTo(total, 2);
  await expect(page.locator('.turn-day')).toHaveCount(5);
  await expect(page.getByText('The next 30 days')).toBeVisible();
  await expect(page.getByText('Not for navigation.')).toBeVisible();
  await page.screenshot({ path: 'test-results/tide-up.png' });
});

// Found Dec 31 2026, looking for what drains the battery: the layer had the whole map styled again three times a second for as long as it was open.
test('left alone, the map is not styled again', async ({ page }) => {
  await open(page, 'bay');
  await expect(page.locator('body')).toHaveAttribute('data-tide-map', 'forecast', { timeout: 60_000 });
  await page.waitForTimeout(4000);
  const styled = await page.evaluate(() => new Promise<number>((done) => {
    const map = (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap, own = map.setPaintProperty;
    let n = 0;
    map.setPaintProperty = function (...a) { n++; return own.apply(map, a); };
    setTimeout(() => { map.setPaintProperty = own; done(n); }, 3000);
  }));
  expect(styled).toBe(0);
});

test('the upright switch turns the map and the card from height to flow', async ({ page }) => {
  await open(page, 'bay');
  await page.locator('#map-switch').getByRole('button', { name: 'Flow' }).click();
  await expect(page.locator('#hero-unit')).toHaveText('kn', { timeout: 60_000 });
  // 0.6 m/s each way is 1.6 knots, to the north east.
  await expect(hero(page)).toHaveText('1.6');
  await expect(page.locator('#hero-chip-text')).toHaveText('Running north east');
  await expect(page.locator('body')).toHaveAttribute('data-tide-map', 'forecast', { timeout: 60_000 });
  await page.screenshot({ path: 'test-results/tide-flow.png' });
  await page.locator('#map-switch').getByRole('button', { name: 'Height' }).click();
  await expect(page.locator('#hero-unit')).toHaveText('m');
});

test('Pitt Lake takes its level from the river; Harrison Lake has no tide', async ({ page, context }) => {
  await open(page, 'pitt');
  await expect(hero(page)).toHaveText(/^\d\.\d$/, { timeout: 60_000 });
  await page.click('#sheet-handle');
  await expect(page.getByText('How the tide gets here')).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: 'test-results/tide-pitt.png' });
  const other = await context.newPage();
  await other.addInitScript(() => localStorage.clear());
  await open(other, 'harrison');
  await expect(hero(other)).toHaveText('No tide', { timeout: 60_000 });
  await expect(other.locator('#hero-chip-text')).toHaveText('This lake is not tidal');
});

// GitHub's machine, Dec 26, 2026: Pitt Lake's number stayed empty when the pin was read twice at once. The connection coming back reads it again.
test('a pin read again before its first reading is through still gets its tide', async ({ page }) => {
  await page.addInitScript(() => {
    let until = Infinity;
    const again = setInterval(() => {
      // From the moment the layer has its stations, and half a second on.
      if (until === Infinity && performance.getEntriesByType('resource').some((r) => r.name.includes('tides/stations'))) until = performance.now() + 500;
      if (performance.now() > until) clearInterval(again);
      else dispatchEvent(new Event('online'));
    }, 10);
  });
  await open(page, 'pitt');
  await expect(hero(page)).toHaveText(/^\d\.\d$/, { timeout: 20_000 });
});

test('with none of its sources answering, the tide still shows, and says it is the tide alone', async ({ page }) => {
  await open(page, 'bay', false);
  await expect(hero(page)).toHaveText(/^\d\.\d$/, { timeout: 60_000 });
  await expect(page.locator('#run-age')).toHaveText('Tide only · no sea forecast', { timeout: 30_000 });
  await expect(page.locator('body')).toHaveAttribute('data-tide-map', 'stations');
  await page.click('#sheet-handle');
  await expect(page.locator('.sum-factor').last()).toContainText('–');
});

// Kaden, Dec 26, 2026: "Every time you [zoom] the color goes blank". The sea's
// next answers are held back, so only what the app keeps ready can fill the map.
// "late": no new outline of the water comes either while it zooms, as on a slow phone (Dec 31, 2026: Juan de Fuca Strait faded).
for (const [shown, late] of [['Height', false], ['Flow', false], ['Height', true]] as const) test(`the water keeps its colours while the map zooms: ${shown}${late ? ', its outlines late' : ''}`, async ({ page }) => {
  if (late) await page.addInitScript(() => {
    const send = Worker.prototype.postMessage, seen = window as unknown as { outlines: { waiting: number; world: boolean; last: number }; hold: number };
    seen.outlines = { waiting: 0, world: false, last: 0 };
    seen.hold = 0;
    Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
      const go = () => { Reflect.apply(send, this, [message, ...rest]); };
      if (!message || typeof message !== 'object' || !('shape' in message)) { go(); return; }
      const { id, shape } = message as unknown as { id: number; shape: { box: number[] } };
      seen.outlines.waiting++;
      const answered = (e: MessageEvent<{ id: number; want?: unknown }>) => {
        if (e.data.id !== id || e.data.want) return;
        this.removeEventListener('message', answered);
        seen.outlines.waiting--;
        seen.outlines.last = performance.now();
        if (shape.box[0] === -180) seen.outlines.world = true;
      };
      this.addEventListener('message', answered);
      setTimeout(go, seen.hold);
    } as typeof send;
  });
  await open(page, 'bay');
  if (shown === 'Flow') await page.locator('#map-switch').getByRole('button', { name: 'Flow' }).click();
  const body = page.locator('body');
  await expect(body).toHaveAttribute('data-tide-map', 'forecast', { timeout: 60_000 });
  await expect(body).toHaveAttribute('data-tide-ahead', 'ready', { timeout: 60_000 });
  // The zoom starts with the whole world's outline there and none on its way for a second (one is asked for after another); the next ones are held back.
  if (late) {
    await page.waitForFunction(() => {
      const { waiting, world, last } = (window as unknown as { outlines: { waiting: number; world: boolean; last: number } }).outlines;
      return world && !waiting && performance.now() - last > 1000;
    }, null, { timeout: 60_000 });
    await page.evaluate(() => { (window as unknown as { hold: number }).hold = 20_000; });
  }
  await page.route(/geo\.weather\.gc\.ca/, async (r) => { await new Promise((go) => setTimeout(go, 20_000)); await r.abort().catch(() => {}); });
  const blank = await page.evaluate(async () => {
    const map = (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap, canvas = map.getCanvas(), gl = canvas.getContext('webgl2')!;
    // Open water: the Strait of Georgia in two places, and Juan de Fuca Strait. The tide's colours are greener than blue; the bare map's water and ground are not.
    const water: [number, number][] = [[-123.6, 49.2], [-123.45, 49.1], [-123.7, 48.25]], px = new Uint8Array(4), out: string[] = [];
    // A name over the water would be read as a colour.
    for (const l of map.getStyle().layers) if (l.type === 'symbol') map.setLayoutProperty(l.id, 'visibility', 'none');
    let seen = 0, from = 0, to = 0;
    const look = () => {
      const k = canvas.width / canvas.clientWidth;
      for (const at of water) {
        const p = map.project(at);
        if (p.x < 5 || p.y < 115 || p.x > 310 || p.y > 480) continue;
        gl.readPixels(Math.floor(p.x * k), canvas.height - Math.floor(p.y * k), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        seen++;
        if (px[1]! <= px[2]! + 4) out.push(`${at.join()} at zoom ${map.getZoom().toFixed(1)}: ${px.join()} (${Math.round(performance.now() - from)} ms into the zoom to ${to}, the map's pieces ${map.areTilesLoaded() ? '' : 'not '}all in)`);
      }
    };
    for (const zoom of [8, 6.5, 5.2, 7]) {
      from = performance.now();
      to = zoom;
      map.on('render', look);
      map.easeTo({ center: [-123.45, 49], zoom, duration: 600 });
      await new Promise((go) => setTimeout(go, 2_500));
      map.off('render', look);
    }
    return { seen, out };
  });
  expect(blank.seen, 'looks at open water').toBeGreaterThan(20);
  expect(blank.out, 'open water without the tide’s colours').toEqual([]);
});

// Kaden, Dec 26, 2026: "I can click the land and still get a [tide] reading. That doesn't make sense."
test('a pin on land has no tide and no flow', async ({ page }) => {
  await open(page, 'city');
  await expect(hero(page)).toHaveText('No tide', { timeout: 60_000 });
  await expect(page.locator('#hero-chip-text')).toHaveText('On land');
  await page.locator('#map-switch').getByRole('button', { name: 'Flow' }).click();
  await expect(hero(page)).toHaveText('–');
  await expect(page.locator('#hero-chip-text')).toHaveText('On land');
});

// Kaden, Dec 26, 2026: flow "should cover the whole ocean around Canada at a min".
test('the flow is there off the Atlantic coast too', async ({ page }) => {
  await open(page, 'halifax');
  await page.locator('#map-switch').getByRole('button', { name: 'Flow' }).click();
  await expect(hero(page)).toHaveText('1.6', { timeout: 60_000 });
  await expect(page.locator('body')).toHaveAttribute('data-tide-map', 'forecast', { timeout: 60_000 });
  await page.click('#sheet-handle');
  await expect(page.getByText(/ECCC CIOPS East, 2 km/)).toBeVisible();
});

// Kaden, Dec 26, 2026: "every weather station that has precip is visible on the map. Same for tides or wind".
test('with weather stations on, the measured gauges stand on the map; none on Flow', async ({ page }) => {
  const now = Date.parse('2026-11-28T06:30:00Z'), at = (k: number, v: number) => ({ eventDate: new Date(now - k * 60_000).toISOString(), qcFlagCode: '1', reviewed: false, value: v });
  await page.route('**/api-iwls.dfo-mpo.gc.ca/**', (r) => {
    const path = new URL(r.request().url()).pathname;
    return r.fulfill({ headers, json: path.endsWith('/latest') ? [{ stationId: 'v1', measurementDTOs: [at(4, 4.1), at(3, 4.08)] }]
      : path.endsWith('/data') ? Array.from({ length: 192 }, (_, k) => at(k * 15 + 3, 3.08 + Math.cos(k / 8)))
        : [{ id: 'v1', code: '07735', officialName: 'Vancouver', latitude: 49.2863, longitude: -123.1, timeSeries: ['wlo', 'wlp-hilo'].map((code) => ({ code })) }] });
  });
  await page.route('**/api.tidesandcurrents.noaa.gov/**', (r) => r.fulfill({ headers, json: { stations: [] } }));
  await page.addInitScript((pin) => localStorage.setItem('tempest.prefs.v1', JSON.stringify({ lastPin: pin, stations: true })), PLACES.bay);
  await open(page, 'bay');
  await page.evaluate(() => (window as unknown as { tempestMap: { jumpTo(o: unknown): void } }).tempestMap.jumpTo({ center: [-123.17, 49.26], zoom: 9.5 }));
  const gauge = page.locator('[data-station="chs-gauges:v1"]');
  await expect(gauge).toHaveAttribute('aria-label', 'Weather station Vancouver tide gauge, water at 4.1 m', { timeout: 30_000 });
  await expect(page.locator('.station-marker')).toHaveCount(1);
  await page.locator('#map-switch').getByRole('button', { name: 'Flow' }).click();
  await expect(gauge).toHaveCount(0);
  await page.locator('#map-switch').getByRole('button', { name: 'Height' }).click();
  await gauge.click({ timeout: 30_000 });
  const panel = page.getByRole('dialog').filter({ has: page.locator('.station-panel') });
  await expect(panel.locator('.station-values')).toContainText('4.08 m');
  await expect(panel.locator('[data-chart="level"]')).toBeVisible({ timeout: 30_000 });
  await expect(panel.locator('.station-source')).toContainText('This product is not to be used for navigation.');
});
