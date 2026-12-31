// Area: weather, maps
// The Waves layer (Kaden, Dec 26, 2026: "Looks good implement layer"): how high
// the waves are, on the sea and on lakes, with crests that move from a
// distance and a sea in 3D close in.
//
// No recorded set holds a wave forecast, so ECCC's answers are made up here in
// GeoMet's own form: 6 m from the south west, 5.6 m of it swell of 14 seconds.
// The waves on Buntzen Lake are worked out by the app from the recorded wind.
import { expect, openMapOptions, test, pickLayer, type Page } from './fixtures';
import { geoTiff } from './geo-tiff';

test.use({ serviceWorkers: 'block' });
const PLACES = {
  coast: { lng: -126.1, lat: 48.95, label: 'Off Tofino' },
  // The recorded wind reaches here: 5 km long, sheltered, and that night was calm.
  lake: { lng: -122.857, lat: 49.345, label: 'Buntzen Lake' },
  land: { lng: -123.05, lat: 49.36, label: 'North Vancouver' },
};
const RUN = '2026-11-28T00:00:00Z', headers = { 'access-control-allow-origin': '*' };
const VALUES: [RegExp, number][] = [
  [/SecondSwell|SWELL2|SSWEL/, 0],
  [/FirstSwellSignificant|SWHFSWEL/, 5.6], [/FirstSwellPeak|PWPFSWEL/, 14], [/FirstSwellMean|MWDFSWEL/, 235],
  [/WindWavesSignificant|WVHGT/, 2.15], [/WindWavesPeak|PPERWW/, 7], [/WindWavesDir|WVDIR/, 190],
  [/SignificantWaveHeight|HTSGW/, 6], [/PeakWavePeriod|PWPER/, 14], [/PeakWaveDir|PWAVEDIR/, 225],
];
const valueOf = (url: string) => VALUES.find(([name]) => name.test(url))![1];

/** ECCC's answers, made up; `heard` gets every address asked. */
async function seaAnswers(page: Page, sources = true, heard: string[] = []) {
  await page.route(/meteofrance_wave/, (r) => r.abort());
  await page.route(/geo\.weather\.gc\.ca.*(RDWPS|GDWPS)/, (r) => {
    const url = decodeURIComponent(r.request().url());
    heard.push(url);
    if (!sources) return r.abort();
    if (url.includes('GetCapabilities')) {
      const layer = /layer=([^&]+)/.exec(url)![1]!, dims = layer.includes('GDWPS') ? '2026-12-08T00:00:00Z/PT3H' : '2026-11-30T00:00:00Z/PT1H';
      return r.fulfill({ contentType: 'text/xml', headers, body: `<Layer><Name>${layer}</Name><Dimension name="time" units="ISO8601" default="${RUN}">${RUN}/${dims}</Dimension><Dimension name="reference_time" units="ISO8601" default="${RUN}">${RUN}</Dimension></Layer>` });
    }
    if (url.includes('GetFeatureInfo')) return r.fulfill({ contentType: 'application/json', headers, body: JSON.stringify({ features: [{ properties: { value: valueOf(url) } }] }) });
    const pair = (name: string) => new RegExp(`${name}\\(([^,]+),([^)]+)\\)`).exec(url)!.slice(1).map(Number) as [number, number];
    const [s, n] = pair('lat'), [w, e] = pair('long'), [, nx, ny] = /scalesize=long\((\d+)\),lat\((\d+)\)/.exec(url)!.map(Number) as [number, number, number];
    return r.fulfill({ contentType: 'image/tiff', headers, body: geoTiff(w, s, e, n, nx, ny, valueOf(url)) });
  });
}

async function open(page: Page, at: keyof typeof PLACES, sources = true) {
  await seaAnswers(page, sources);
  await page.addInitScript((pin) => {
    if (!localStorage.getItem('tempest.prefs.v1')) localStorage.setItem('tempest.prefs.v1', JSON.stringify({ lastPin: pin }));
  }, PLACES[at]);
  await page.goto('/?insets=47,34');
  await pickLayer(page, 'Waves');
  await expect(page.locator('body')).toHaveAttribute('data-waves-pin', /./, { timeout: 60_000 });
}
const hero = (page: Page) => page.locator('#hero-value');
const toMap = (page: Page, center: [number, number], zoom: number, pitch = 0) =>
  page.evaluate(([c, z, p]) => { (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.jumpTo({ center: c, zoom: z, pitch: p }); }, [center, zoom, pitch] as const);
const waves = (page: Page) => page.evaluate(() => { const w = (window as unknown as { tempestWaves: { crests: { size: number; frames: number }; sea: { showing: boolean; frames: number } } }).tempestWaves; return { crests: w.crests.size, moving: w.crests.frames, sea: w.sea.showing, seaMoving: w.sea.frames }; });

test('off the coast the card says how high, how long and from where, and Swell leaves the wind’s part out', async ({ page }) => {
  await open(page, 'coast');
  await expect(hero(page)).toHaveText('6.0');
  await expect(page.locator('#hero-unit')).toHaveText('m');
  await expect(page.locator('#hero-chip-text')).toHaveText('Biggest about 9.0 m');
  await expect(page.locator('#bin-picker button')).toHaveText(['3 h', '6 h', '12 h']);
  await expect(page.locator('body')).toHaveAttribute('data-waves-map', 'forecast', { timeout: 60_000 });
  await expect.poll(async () => (await waves(page)).crests, { message: 'crests on the map', timeout: 30_000 }).toBeGreaterThan(20);
  await page.screenshot({ path: 'test-results/waves-card.png' });
  await page.click('#sheet-handle');
  await expect(page.getByText('The waves out there')).toBeVisible();
  await expect(page.getByText('Surf at the beaches')).toBeVisible();
  await expect(page.getByText('Not for navigation.')).toBeVisible();
  await page.screenshot({ path: 'test-results/waves-up.png' });
  await page.click('#sheet-handle');
  await page.locator('#map-switch').getByRole('button', { name: 'Swell' }).click();
  await expect(hero(page)).toHaveText('5.6');
});

test('a lake gets its waves from the wind, and says so', async ({ page }) => {
  await open(page, 'lake');
  await expect(hero(page)).toHaveText(/^0(\.\d\d)?$/);
  await expect(page.locator('#hero-chip-text')).toHaveText(/^(Almost flat|Biggest about 0\.\d\d m)$/);
  await expect(page.locator('#model-pill')).toContainText('From the wind');
  await page.click('#sheet-handle');
  await expect(page.getByText('Water for the wind to cross')).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: 'test-results/waves-lake.png' });
});

test('on land it says to put the pin on water', async ({ page }) => {
  await open(page, 'land');
  await expect(hero(page)).toHaveText('No waves');
  await expect(page.locator('#hero-chip-text')).toHaveText('The pin is on land');
});

// Kaden, Dec 26, 2026: "I like the semi circle wave animations for at a distance.
// But once we zoom in up close you should make 3d waves".
test('crests move from a distance, and close in the sea is drawn in 3D', async ({ page }) => {
  await open(page, 'coast');
  await expect(page.locator('body')).toHaveAttribute('data-waves-map', 'forecast', { timeout: 60_000 });
  await expect.poll(async () => (await waves(page)).moving, { timeout: 30_000 }).toBeGreaterThan(2);
  expect((await waves(page)).sea, 'no 3D sea from a distance').toBe(false);
  // The shore comes from the detailed base map, which the tests hold east of 123.75 W only: the Strait of Georgia.
  await toMap(page, [-123.45, 49.25], 14.5, 60);
  await expect.poll(async () => { const w = await waves(page); return w.sea && w.seaMoving > 2; }, { timeout: 60_000 }).toBe(true);
  // The coastal forecast's own numbers, not the coarse ones that stand in on the way.
  await expect(page.locator('body')).toHaveAttribute('data-waves-map', 'forecast', { timeout: 60_000 });
  await page.screenshot({ path: 'test-results/waves-close.png' });
  await toMap(page, [-126.1, 48.95], 9);
  await expect.poll(async () => (await waves(page)).sea).toBe(false);
});

// Kaden, Dec 27, 2026: "might be cool to have the wave animation play on the tide layer".
test('the waves move over the tide’s heights, not over its flow', async ({ page }) => {
  await open(page, 'coast');
  await pickLayer(page, 'Tides');
  await toMap(page, [-123.35, 49.3], 11);
  await expect.poll(async () => (await waves(page)).crests, { message: 'crests on the tide map', timeout: 60_000 }).toBeGreaterThan(20);
  await page.screenshot({ path: 'test-results/tide-waves.png' });
  await toMap(page, [-123.307, 49.343], 14.6, 50);
  await expect.poll(async () => { const w = await waves(page); return w.sea && w.seaMoving > 2; }, { timeout: 60_000 }).toBe(true);
  await page.waitForTimeout(3000);
  await page.screenshot({ path: 'test-results/tide-waves-close.png' });
  await page.locator('#map-switch').getByRole('button', { name: 'Flow' }).click();
  await expect.poll(async () => (await waves(page)).sea).toBe(false);
});

test('with no wave forecast answering, it says so', async ({ page }) => {
  await open(page, 'coast', false);
  await expect(page.locator('#run-age')).toHaveText('No word on the waves · tap to retry');
});

// Kaden, Dec 26, 2026, of the tides: "Every time you [zoom] the color goes blank".
test('the sea keeps its colours while the map zooms', async ({ page }) => {
  await open(page, 'coast');
  await expect(page.locator('body')).toHaveAttribute('data-waves-map', 'forecast', { timeout: 60_000 });
  await expect(page.locator('body')).toHaveAttribute('data-waves-ahead', 'ready', { timeout: 60_000 });
  await page.route(/geo\.weather\.gc\.ca/, async (r) => { await new Promise((go) => setTimeout(go, 20_000)); await r.abort().catch(() => {}); });
  const blank = await page.evaluate(async () => {
    const map = (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap, canvas = map.getCanvas(), gl = canvas.getContext('webgl2')!;
    // Open sea. Waves of 6 m are violet, redder than green; the bare map's water is not.
    const water: [number, number][] = [[-126.6, 48.8], [-126.3, 48.6], [-127.2, 48.9]], px = new Uint8Array(4), out: string[] = [];
    for (const l of map.getStyle().layers) if (l.type === 'symbol') map.setLayoutProperty(l.id, 'visibility', 'none');
    let seen = 0;
    const look = () => {
      const k = canvas.width / canvas.clientWidth;
      for (const at of water) {
        const p = map.project(at);
        if (p.x < 5 || p.y < 115 || p.x > 310 || p.y > 480) continue;
        gl.readPixels(Math.floor(p.x * k), canvas.height - Math.floor(p.y * k), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        seen++;
        // A crest may pass over the spot: white is not blank.
        if (px[0]! <= px[1]! + 4 && Math.min(...px) < 170) out.push(`${at.join()} at zoom ${map.getZoom().toFixed(1)}: ${px.join()}`);
      }
    };
    for (const zoom of [8, 6.5, 4.4, 7]) {
      map.on('render', look);
      map.easeTo({ center: [-126.5, 48.75], zoom, duration: 600 });
      await new Promise((go) => setTimeout(go, 2_500));
      map.off('render', look);
    }
    return { seen, out };
  });
  expect(blank.seen, 'looks at open sea').toBeGreaterThan(20);
  expect(blank.out, 'open sea without the waves’ colours').toEqual([]);
});

// Kaden, Dec 27, 2026: "having the wave layers on the water might be a nice default layer. Like having snow on the landscape".
test('every layer has waves on the water; they rest with the map, ask nothing over dry land, and have a switch', async ({ page }) => {
  test.setTimeout(240_000);
  const heard: string[] = [], errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await seaAnswers(page, true, heard);
  await page.addInitScript((pin) => { if (!localStorage.getItem('tempest.prefs.v1')) localStorage.setItem('tempest.prefs.v1', JSON.stringify({ lastPin: pin })); }, PLACES.land);
  await page.goto('/?insets=47,34&3d');
  await page.waitForFunction(() => (window as unknown as { tempestMap?: import('maplibre-gl').Map }).tempestMap?.getLayer('wave-crests'), null, { timeout: 60_000 });
  /** The map's pictures in `ms`, once nothing has moved for a while. */
  const draws = (ms: number) => page.evaluate((t) => new Promise<number>((done) => {
    const map = (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap;
    let n = 0;
    const count = () => { n++; };
    map.on('render', count);
    setTimeout(() => { map.off('render', count); done(n); }, t);
  }), ms);
  // The mountains north of Pemberton: no lake in view.
  await toMap(page, [-122.95, 50.62], 13, 40);
  await page.waitForTimeout(4000);
  expect((await waves(page)).crests, 'none on dry land').toBe(0);
  // On the way the app may have opened over the sea; from here on it asks nothing.
  heard.length = 0;
  await toMap(page, [-122.96, 50.63], 13, 40);
  await page.waitForTimeout(3000);
  expect(heard, 'no wave forecast for dry land').toEqual([]);

  await toMap(page, [-123.35, 49.33], 10.5, 30);
  await expect.poll(async () => (await waves(page)).crests, { message: 'crests on Precipitation', timeout: 60_000 }).toBeGreaterThan(20);
  await page.screenshot({ path: 'test-results/waves-look-far.png' });
  await toMap(page, [-123.307, 49.343], 14.6, 60);
  await expect.poll(async () => (await waves(page)).sea, { message: 'the 3D sea on Precipitation', timeout: 90_000 }).toBe(true);
  // They move for a few seconds only: a machine without a graphics chip draws a picture or two in that time.
  await expect.poll(async () => (await waves(page)).seaMoving, { message: 'the 3D sea moves', timeout: 30_000 }).toBeGreaterThan(0);
  // Left alone, the waves slow to a stop and the map draws nothing more.
  await expect.poll(() => draws(1500), { message: 'the map rests', timeout: 90_000 }).toBe(0);
  await page.screenshot({ path: 'test-results/waves-look-close.png' });
  const was = (await waves(page)).seaMoving;
  await page.evaluate(() => { (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.panBy([30, 0], { duration: 300 }); });
  await expect.poll(async () => (await waves(page)).seaMoving, { message: 'they move with the map' }).toBeGreaterThan(was);

  // Temperature colours the water itself: no light and shade over its colours.
  await pickLayer(page, 'Temperature');
  await expect.poll(async () => (await waves(page)).sea).toBe(false);
  await pickLayer(page, 'Precipitation');
  await expect.poll(async () => (await waves(page)).sea, { timeout: 60_000 }).toBe(true);

  await openMapOptions(page);
  const panel = page.locator('.panel[data-open="true"][aria-label="Map options"]');
  await panel.getByRole('button', { name: 'Waves on the water', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await waves(page)).sea).toBe(false);
  expect(errors).toEqual([]);
});
