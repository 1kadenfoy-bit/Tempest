// Area: weather
// Layers outside their area (docs/tasks/globe.md, task 10; Interface rule 34).
// Each layer and overlay asks its sources only inside their declared areas
// (core/sources, task 2). Elsewhere it draws nothing and asks nothing: radar,
// avalanche, air quality (the AQHI and ECCC's smoke), alerts, weather stations
// and fires. The scrubber's past (observed rain, Canada's and the US's) starts at the model's
// first hour elsewhere.
//
// Runs on the "world" set (Zermatt and Aspen, Data area, "Recorded weather"),
// and the Canadian sources are refused and counted, so no test reads a live
// source. The test map has no base map outside BC (our own BC files only), so
// what these tests check outside BC is what was asked and what the top bar,
// the readout and the scrubber say, not the picture.
import { expect, pickLayer, test, type BrowserContext, type Page } from './fixtures';

test.use({ weather: 'world', serviceWorkers: 'block' });

const ZERMATT = { latitude: 46.0207, longitude: 7.7491 };
const ASPEN = { latitude: 39.1869, longitude: -106.8183 };
const WHISTLER = { latitude: 50.1163, longitude: -122.9574 };

/** Hosts of the sources whose areas are Canada, BC, or Canada and the US. */
const SOURCES: Record<string, string> = {
  'geo.weather.gc.ca': 'ECCC GeoMet (radar, observed rain, smoke)',
  'api.weather.gc.ca': 'ECCC (stations, alerts, AQHI)',
  'weather.prod.avalanche.ca': 'Avalanche Canada',
  'avcan-services-api.prod.avalanche.ca': 'Avalanche Canada stations',
  'api.avalanche.ca': 'Avalanche Canada reports',
  'openmaps.gov.bc.ca': 'BC Wildfire Service',
  'services3.arcgis.com': 'US wildfires',
};

/** Refuses every answer from those hosts and lists what was asked. */
async function refuseSources(context: BrowserContext): Promise<string[]> {
  const asked: string[] = [];
  for (const host of Object.keys(SOURCES)) {
    await context.route(`**/${host}/**`, (r) => { asked.push(r.request().url()); return r.abort(); });
  }
  return asked;
}

async function openAt(page: Page, at: { latitude: number; longitude: number }, prefs: Record<string, unknown> = {}) {
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation(at);
  await page.addInitScript((p) => {
    const key = 'tempest.prefs.v1';
    const old = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
    localStorage.setItem(key, JSON.stringify({ ...old, layer: 'precipitation', stations: true, ...p }));
  }, prefs);
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.run === 'ready', null, { timeout: 90_000 });
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 60_000 });
  // The app opens over BC and jumps to the phone's place: wait for the screen to rest there.
  await page.waitForTimeout(2500);
}

const body = (page: Page, key: string) => page.evaluate((k) => document.body.dataset[k] ?? '', key);

test('Zermatt: no Canadian or BC source is asked, whatever the layer, and each layer says why it is empty', async ({ page, context }) => {
  test.setTimeout(150_000);
  const asked = await refuseSources(context);
  // Air quality's source picked by hand: ECCC's RAQDPS. Kaden's rules of Dec 5 gave air quality an Auto (rule 36:
  // RAQDPS, CAMS beyond) and a hand-picked source that does not reach the screen says where it covers (rule 39):
  // on Auto, Zermatt shows CAMS, so the empty-layer check needs ECCC picked.
  await openAt(page, ZERMATT, { layerModels: { 'air-quality': 'eccc' } });
  // What was asked while the app opened over BC does not count: only what is asked once the screen rests here.
  asked.length = 0;

  // Weather stations (an overlay): none of Canada's is asked. Until Dec 21, 2026 none existed here ("outside"); Kaden then
  // added the world's ("implement them all"), so the overlay is on, and here empty: this set holds no station network.
  await page.waitForFunction(() => document.body.dataset.stations === '0', null, { timeout: 30_000 });
  // Alerts: nothing asked, and they say so.
  await page.waitForFunction(() => document.body.dataset.alerts === 'outside', null, { timeout: 30_000 });
  await expect(page.locator('#alert-badge')).toHaveAttribute('aria-label', 'Weather alerts: not covered at the pin');

  // The scrubber's past: observed rain is Canadian, so the scrubber starts at the model's first hour.
  expect(await body(page, 'pastSteps')).toBe('0');

  // Radar.
  await pickLayer(page, 'Radar');
  await expect(page.locator('#run-age')).toHaveText('Radar · no radar covers this area');
  await expect(page.locator('.readout-text')).toContainText('Outside radar range');
  await expect(page.locator('body')).toHaveAttribute('data-radar', 'outside');

  // Avalanche.
  await pickLayer(page, 'Avalanche');
  // Kaden, Dec 18 2026: the US avalanche centres were added beside Avalanche Canada, so the line names both countries.
  await expect(page.locator('#run-age')).toHaveText('Avalanche forecasts cover Canada and the US only');
  await expect(page.locator('.readout-text')).toContainText('No avalanche forecast here');

  // Air quality: ECCC's smoke forecast covers Canada and the US; the AQHI is Canada's; the fires are BC's and the US's.
  await pickLayer(page, 'Air quality');
  await expect(page.locator('#run-age')).toHaveText('RAQDPS covers Canada and the US');
  await page.locator('#sheet-handle').click();
  await expect(page.locator('body')).toHaveAttribute('data-details', 'ready', { timeout: 30_000 });
  await expect(page.locator('body')).toHaveAttribute('data-air-aqhi', 'outside', { timeout: 30_000 });
  const details = page.locator('.details');
  // Kaden, Dec 24 2026: fewer words on the air quality card (Interface rule 76).
  await expect(details).toContainText('No air quality index here');
  // The US has an index of its own since Dec 30 2026 (Kaden, Dec 27: "include USA in the mix"), so the card names both.
  await expect(details).toContainText('It covers Canada and the US');
  // The US list of fires joined BC's on Dec 31 2026 (Kaden, Dec 27: "include USA in the mix"), so the card names both.
  await expect(details).toContainText('It covers BC and the US');

  // The layer tiles are never greyed out (Interface rule 34).
  await page.locator('#sheet-handle').click();
  await page.click('#layer-button');
  const tiles = page.getByRole('dialog', { name: 'Layers' }).getByRole('button');
  for (const t of await tiles.all()) await expect(t).toBeEnabled();
  await page.keyboard.press('Escape');

  expect(asked, `asked: ${asked.join('\n')}`).toEqual([]);
});

test('Aspen: radar is asked (the US is in its area); the Canadian sources still are not', async ({ page, context }) => {
  test.setTimeout(120_000);
  const asked = await refuseSources(context);
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation(ASPEN);
  await page.addInitScript(() => {
    const key = 'tempest.prefs.v1';
    const old = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
    localStorage.setItem(key, JSON.stringify({ ...old, layer: 'radar', stations: true, lastPin: { lng: -106.8183, lat: 39.1869, label: 'Aspen' } }));
  });
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 60_000 });
  await page.evaluate(() => (window as unknown as { tempestMap: { jumpTo(o: unknown): void } }).tempestMap.jumpTo({ center: [-106.8, 39.2], zoom: 8.5 }));
  await page.waitForTimeout(3000);
  // Radar's frame list was asked for from GeoMet (it answered nothing here: refused), and nothing else Canadian was.
  expect(asked.some((u) => u.includes('geo.weather.gc.ca') && /request=GetCapabilities/i.test(u))).toBe(true);
  // The past is the US centres' measured rain (0 until Dec 31, 2026; Kaden, Dec 27: "make all of North America unified").
  expect(await body(page, 'pastSteps')).toBe('48');
  await expect(page.locator('#run-age')).not.toHaveText('Radar · no radar covers this area');
  // Canada's other sources (the stations, alerts and observed rain are ECCC's, the bulletins Avalanche Canada's) saw no request from Colorado.
  const others = asked.filter((u) => !u.includes('geo.weather.gc.ca'));
  expect(others, `asked: ${others.join('\n')}`).toEqual([]);
});

test('crossing the border: the scrubber’s past and the sources follow the screen', async ({ page, context }) => {
  test.setTimeout(150_000);
  const asked = await refuseSources(context);
  await openAt(page, ZERMATT);
  expect(await body(page, 'pastSteps')).toBe('0');
  // Moving the map over British Columbia (the pin stays in the Alps): the pin decides the past, so it stays at 0.
  await page.evaluate((c) => (window as unknown as { tempestMap: { jumpTo(o: unknown): void } }).tempestMap.jumpTo({ center: [c.longitude, c.latitude], zoom: 9 }), WHISTLER);
  await page.waitForTimeout(2500);
  expect(await body(page, 'pastSteps')).toBe('0');
  // Station and alert sources are Canada's: with the screen over Whistler they are asked for the screen (stations), not the pin (alerts).
  expect(asked.some((u) => u.includes('api.weather.gc.ca/collections/swob-realtime'))).toBe(true);
  expect(asked.some((u) => u.includes('weather-alerts'))).toBe(false);
});
