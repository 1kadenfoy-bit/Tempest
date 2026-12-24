// Area: maps
import { readFileSync } from 'node:fs';
import { expect, test, type BrowserContext } from './fixtures';

// M9 place search: BC Geographical Names stubbed with a real answer saved on
// Nov 17, 2026 (name=Seymour*), and Open-Meteo's worldwide place search with
// real answers saved on Dec 4, 2026 (adapters/openmeteo-geocoding/fixtures),
// so the tests do not depend on the live services. Globe task 9 added the
// worldwide search and the pin's name outside BC (the last two tests).
test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'], serviceWorkers: 'block' });

const seymour = readFileSync(new URL('../adapters/bc-geonames/fixtures/seymour-2026-11-17.json', import.meta.url), 'utf8');
const fixture = (name: string) => readFileSync(new URL(`../adapters/openmeteo-geocoding/fixtures/${name}`, import.meta.url), 'utf8');
const NORTH_SHORE_PEAK = { lat: 49.393333329, lon: -122.9444444444 };

const NONE = JSON.stringify({ type: 'FeatureCollection', features: [] });

/** Answers both place searches; `asked` lists the BC requests, `askedWorld` the worldwide ones. */
async function stub(context: BrowserContext, body: string, world = '{"generationtime_ms":0.2}') {
  const asked: string[] = [];
  const askedWorld: string[] = [];
  const reply = (b: string) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: b });
  await context.route('**/apps.gov.bc.ca/pub/bcgnws/**', (r) => { asked.push(r.request().url()); return r.fulfill(reply(body)); });
  await context.route('**/geocoding-api.open-meteo.com/**', (r) => { askedWorld.push(r.request().url()); return r.fulfill(reply(world)); });
  return Object.assign(asked, { world: askedWorld });
}

type MapHandle = { getCenter(): { lat: number; lng: number } };
const centre = (page: import('@playwright/test').Page) =>
  page.evaluate(() => { const c = (window as unknown as { tempestMap: MapHandle }).tempestMap.getCenter(); return { lat: c.lat, lon: c.lng }; });

test('search: type a name, pick the peak, the pin moves there and takes its name', async ({ page, context }) => {
  const asked = await stub(context, seymour, fixture('seymour-2026-12-04.json'));
  await page.goto('/?insets=47,34');
  const button = page.locator('#search-button');
  await expect(button).toBeVisible({ timeout: 45_000 });
  // A round button beside the Map, Find and Trips bar, in reach of the thumb (Kaden, Dec 23 2026: the
  // always-3D mockup's scheme; it sat above locate from Nov 20, interface rule 8).
  // Both read in one look: since Dec 24 2026 the row rides on the card (Kaden: "weather card should be at bottom"),
  // which is still finding its height as the app opens.
  const [b, tabs] = await page.evaluate(() => ['#search-button', '#tab-trips'].map((s) => { const r = document.querySelector(s)!.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })) as [DOMRect, DOMRect];
  expect(b.x).toBeGreaterThan(tabs.x + tabs.width);
  expect(Math.abs(b.y + b.height / 2 - (tabs.y + tabs.height / 2))).toBeLessThanOrEqual(1);
  expect(b.width).toBeGreaterThanOrEqual(56);
  await page.waitForFunction(() => document.body.dataset.idle === 'true', null, { timeout: 45_000 });

  await button.click();
  const panel = page.getByRole('dialog', { name: 'Search' });
  await expect(panel).toBeVisible();
  const field = panel.getByRole('searchbox', { name: 'Place name' });
  await expect(field).toBeFocused();
  await expect(panel.locator('.search-status')).toHaveText('Type a place name');

  // Typed in one instant, letter by letter, so the 300 ms pause cannot fall mid-word on a busy machine
  // (before Dec 4 this typed with real key presses 60 ms apart and failed now and then: a busy page
  // stalled for more than 300 ms between two keys, so "Seym" was searched too).
  await field.evaluate((el: HTMLInputElement) => {
    for (const w of ['S', 'Se', 'Sey', 'Seym', 'Seymo', 'Seymou', 'Seymour']) { el.value = w; el.dispatchEvent(new Event('input', { bubbles: true })); }
  });
  const rows = panel.locator('.search-row');
  await expect(rows.first()).toBeVisible();
  // Debounced: one request for the whole word, the last word open-ended.
  expect(asked).toHaveLength(1);
  expect(new URL(asked[0]!).searchParams.get('name')).toBe('Seymour*');
  expect(asked.world).toHaveLength(1);
  expect(new URL(asked.world[0]!).searchParams.get('name')).toBe('Seymour');
  // Of the three Mount Seymours, the one on the North Shore (in view) comes first.
  const peak = rows.filter({ hasText: 'Mount Seymour' }).first();
  await expect(peak.locator('.search-row-line')).toHaveText(/^Mountain · Between Seymour River and Indian Arm/);
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/screens/m9-search.png' });

  await peak.click();
  await expect(panel).toBeHidden();
  // The pin shows only a loading wheel until its data is in (Kaden's interface rule, Nov 21).
  await expect(page.locator('.pin-readout')).toHaveAttribute('data-loading', 'false', { timeout: 60_000 });
  await expect(page.locator('.pin .readout-text')).toContainText('Mount Seymour');
  await expect(page.locator('#place-text')).toHaveText(/^Mount Seymour/);
  await expect.poll(async () => {
    const c = await centre(page);
    return Math.hypot(c.lat - NORTH_SHORE_PEAK.lat, c.lon - NORTH_SHORE_PEAK.lon);
  }, { timeout: 10_000 }).toBeLessThan(0.002);
});

test('search: no places, and no connection', async ({ page, context }) => {
  await stub(context, NONE);
  await page.goto('/?insets=47,34');
  await expect(page.locator('#search-button')).toBeVisible({ timeout: 45_000 });
  await page.locator('#search-button').click();
  const panel = page.getByRole('dialog', { name: 'Search' });
  const status = panel.locator('.search-status');
  await panel.getByRole('searchbox').fill('Qwxz');
  await expect(status).toHaveText('No places found');
  await context.setOffline(true);
  await panel.getByRole('searchbox').fill('Garibaldi');
  await expect(status).toHaveText('Search needs a connection');
  await context.setOffline(false);
});

// Worldwide search (globe task 9): BC's names first, then Open-Meteo's.
test.describe('worldwide', () => {
  test.use({ weather: 'world', geolocation: { latitude: 49.3895, longitude: -122.948 } });

  test('search: a place abroad is found, takes the pin and its name, and BC names stay first', async ({ page, context }) => {
    const asked = await stub(context, NONE, fixture('zermatt-2026-12-04.json'));
    await page.goto('/?insets=47,34');
    await expect(page.locator('#search-button')).toBeVisible({ timeout: 45_000 });
    await page.locator('#search-button').click();
    const panel = page.getByRole('dialog', { name: 'Search' });
    const field = panel.getByRole('searchbox', { name: 'Place name' });
    await field.evaluate((el: HTMLInputElement) => { el.value = 'Zermatt'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    const rows = panel.locator('.search-row');
    await expect(rows.first()).toBeVisible();
    expect(asked).toHaveLength(1);
    expect(asked.world).toHaveLength(1);
    // The row says what and where, with its height.
    await expect(rows.first().locator('.search-row-name')).toHaveText('Zermatt');
    await expect(rows.first().locator('.search-row-line')).toHaveText('Town · Valais, Switzerland');
    await expect(rows.first().locator('.search-row-elev')).toBeVisible();
    await expect(panel.locator('.search-credit')).toContainText('Open-Meteo');
    await rows.first().click();
    await expect(panel).toBeHidden();
    await expect(page.locator('#place-text')).toHaveText(/^Zermatt/);
    await expect.poll(async () => {
      const c = await centre(page);
      return Math.hypot(c.lat - 46.02, c.lon - 7.7486);
    }, { timeout: 15_000 }).toBeLessThan(0.01);
  });

  test('search: if the worldwide search is down, BC\'s names still show', async ({ page, context }) => {
    await stub(context, seymour);
    await context.route('**/geocoding-api.open-meteo.com/**', (r) => r.fulfill({ status: 429, body: 'limit' }));
    await page.goto('/?insets=47,34');
    await expect(page.locator('#search-button')).toBeVisible({ timeout: 45_000 });
    await page.locator('#search-button').click();
    const panel = page.getByRole('dialog', { name: 'Search' });
    await panel.getByRole('searchbox').fill('Seymour');
    await expect(panel.locator('.search-row').first()).toContainText('Seymour');
    await expect(panel.locator('.search-row', { hasText: 'Mount Seymour' }).first()).toBeVisible();
  });

  // The test map has no base map and no labels outside BC (only our own BC files are served), so a
  // stand-in label and a stand-in ground are drawn on the map the way the base map draws its own
  // (a symbol with a name and a kind, here a small square, since the label fonts are not served to
  // tests; a landuse fill with a kind), and the pin is dropped by a tap.
  test('pin name outside BC: the nearest label, then the ground type, never a far label', async ({ page }) => {
    await page.context().setGeolocation({ latitude: 46.0207, longitude: 7.7491 });
    await page.goto('/?insets=47,34');
    await page.waitForFunction(() => document.body.dataset.idle === 'true', null, { timeout: 60_000 });
    type M = {
      jumpTo(o: object): void; addSource(id: string, s: object): void; addLayer(l: object): void; project(c: [number, number]): { x: number; y: number };
      addImage(id: string, i: object): void; getLayer(id: string): unknown; removeLayer(id: string): void; once(e: string, f: () => void): void; getCanvas(): HTMLCanvasElement;
    };
    await page.evaluate(() => {
      const m = (window as unknown as { tempestMap: M }).tempestMap;
      m.jumpTo({ center: [7.7491, 46.0207], zoom: 12 });
      const pt = (name: string, kind: string, c: [number, number]) => ({ type: 'Feature', properties: { name, kind }, geometry: { type: 'Point', coordinates: c } });
      m.addSource('t-labels', { type: 'geojson', data: { type: 'FeatureCollection', features: [
        pt('Nearby Hamlet', 'locality', [7.7491, 46.0267]),
        pt('Farther Cabin', 'locality', [7.7491, 46.0287]),
        pt('Switzerland', 'country', [7.7495, 46.0269]),
      ] } });
      m.addImage('t-dot', { width: 8, height: 8, data: new Uint8Array(8 * 8 * 4).fill(255) });
      m.addLayer({ id: 't-labels', type: 'symbol', source: 't-labels', layout: { 'icon-image': 't-dot', 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
      m.addSource('t-ground', { type: 'geojson', data: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { kind: 'scree' }, geometry: { type: 'Polygon', coordinates: [[[7.74, 46.01], [7.76, 46.01], [7.76, 46.03], [7.74, 46.03], [7.74, 46.01]]] } }] } });
      // The base style already has a layer of this name (the one the pin asks); swap in the stand-in.
      if (m.getLayer('terrain_under')) m.removeLayer('terrain_under');
      m.addLayer({ id: 'terrain_under', type: 'fill', source: 't-ground', paint: { 'fill-color': '#999' } });
    });
    const tap = async (lng: number, lat: number) => {
      const xy = await page.evaluate(([x, y]) => { const m = (window as unknown as { tempestMap: M }).tempestMap; const p = m.project([x!, y!]); const r = m.getCanvas().getBoundingClientRect(); return { x: r.left + p.x, y: r.top + p.y }; }, [lng, lat]);
      await page.touchscreen.tap(xy.x, xy.y);
    };
    await page.waitForFunction(() => document.body.dataset.idle === 'true', null, { timeout: 30_000 });
    // The stand-in labels drawn before the tap (on a busy machine they came a frame late, and the tap found no name).
    await page.waitForFunction(() => {
      const m = (window as unknown as { tempestMap: M & { queryRenderedFeatures(b: object, o: object): unknown[] } }).tempestMap;
      const p = m.project([7.7491, 46.0267]);
      return m.queryRenderedFeatures([[p.x - 28, p.y - 28], [p.x + 28, p.y + 28]], { layers: ['t-labels'] }).length > 0;
    }, null, { timeout: 30_000 });
    // A tap on the labelled hamlet: its own name, not the far cabin's and not the country's.
    await tap(7.7491, 46.0267);
    await expect(page.locator('#place-text')).toHaveText(/^Nearby Hamlet/, { timeout: 20_000 });
    // A tap on the ground with no label within reach (the hamlet and the country's name are 50 px away): what the ground is, as the map draws it.
    await tap(7.7491, 46.0207);
    await expect(page.locator('.pin .readout-text')).toContainText('Alpine', { timeout: 20_000 });
  });
});
