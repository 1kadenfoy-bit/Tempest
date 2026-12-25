// Area: weather
// The Snow layer (Kaden, Dec 25, 2026): how deep the snow lies and what
// changes it, in one bar chart; the map's upright Depth | Change switch.
//
// No recorded set holds ECCC's analysis of the snow on the ground, so its
// answer is made up here in the source's own form: 60 cm everywhere, at an
// hour just before the recording. The weather is the recorded one.
import { expect, test, pickLayer, type Page } from './fixtures';

const SEYMOUR = { lng: -122.948, lat: 49.3895 };
const HOUR = '2026-11-28T06:00:00Z';
const LAYER = 'CaLDAS-NSRPS_2.5km_SnowDepth';
test.use({ serviceWorkers: 'block' });

/** One band of 32-bit floats on a latitude and longitude grid, as GeoMet sends it. */
function geoTiff(w: number, s: number, e: number, n: number, nx: number, ny: number, metres: number): Buffer {
  const tags: [number, number, number, number][] = [
    [256, 4, 1, nx], [257, 4, 1, ny], [258, 3, 1, 32], [259, 3, 1, 1], [273, 4, 1, 0], [277, 3, 1, 1], [278, 4, 1, ny], [279, 4, 1, nx * ny * 4], [339, 3, 1, 3],
    [33550, 12, 3, 0], [33922, 12, 6, 0],
  ];
  const places = 8 + 2 + tags.length * 12 + 4, data = places + 9 * 8;
  const b = Buffer.alloc(data + nx * ny * 4);
  b.write('II'); b.writeUInt16LE(42, 2); b.writeUInt32LE(8, 4); b.writeUInt16LE(tags.length, 8);
  tags.forEach(([tag, type, count, value], k) => {
    const o = 10 + k * 12;
    b.writeUInt16LE(tag, o); b.writeUInt16LE(type, o + 2); b.writeUInt32LE(count, o + 4);
    b.writeUInt32LE(tag === 273 ? data : tag === 33550 ? places : tag === 33922 ? places + 24 : value, o + 8);
  });
  [(e - w) / nx, (n - s) / ny, 0, 0, 0, 0, w, n, 0].forEach((v, k) => b.writeDoubleLE(v, places + k * 8));
  for (let i = 0; i < nx * ny; i++) b.writeFloatLE(metres, data + i * 4);
  return b;
}

async function open(page: Page, metres = 0.6) {
  await page.route(/geo\.weather\.gc\.ca.*CaLDAS/, (r) => {
    const url = decodeURIComponent(r.request().url()), headers = { 'access-control-allow-origin': '*' };
    if (url.includes('GetCapabilities')) {
      return r.fulfill({ contentType: 'text/xml', headers, body: `<Layer><Name>${LAYER}</Name><Dimension name="time" units="ISO8601" default="${HOUR}" nearestValue="0">${HOUR}</Dimension></Layer>` });
    }
    const pair = (name: string) => new RegExp(`${name}\\(([^,]+),([^)]+)\\)`).exec(url)!.slice(1).map(Number) as [number, number];
    const [s, n] = pair('lat'), [w, e] = pair('long'), [, nx, ny] = /scalesize=long\((\d+)\),lat\((\d+)\)/.exec(url)!.map(Number) as [number, number, number];
    return r.fulfill({ contentType: 'image/tiff', headers, body: geoTiff(w, s, e, n, nx, ny, metres) });
  });
  await page.addInitScript((pin) => {
    if (!localStorage.getItem('tempest.prefs.v1')) localStorage.setItem('tempest.prefs.v1', JSON.stringify({ lastPin: { ...pin, label: 'Mount Seymour' } }));
  }, SEYMOUR);
  await page.goto('/?insets=47,34');
  await pickLayer(page, 'Snow');
  await expect(page.locator('body')).toHaveAttribute('data-snow-pin', 'ready', { timeout: 60_000 });
}

test('the card says how deep the snow lies and what the bar changes it by', async ({ page }) => {
  await open(page);
  await expect(page.locator('#hero-value')).toHaveText(/^\d+$/, { timeout: 60_000 });
  await expect(page.locator('#hero-unit')).toHaveText('cm');
  await expect(page.locator('#hero-chip-text')).toHaveText(/^([+−]\d+|0) cm in 12 h$/);
  await expect(page.locator('#bin-picker button')).toHaveText(['6 h', '12 h', '24 h']);
  await expect(page.locator('#chart')).toHaveAttribute('data-bars', 'true');
  await page.screenshot({ path: 'test-results/snow-card.png' });
  await page.click('#bin-picker button:last-child');
  await expect(page.locator('#hero-chip-text')).toHaveText(/ cm in 24 h$/);
});

test('what changes it adds up: the depth before, and the six reasons, make the depth after', async ({ page }) => {
  await open(page);
  await expect(page.locator('#hero-value')).toHaveText(/^\d+$/, { timeout: 60_000 });
  await page.click('#sheet-handle');
  const sum = page.locator('.card-sum');
  await expect(sum.locator('.sum-factor')).toHaveCount(6, { timeout: 30_000 });
  const number = (t: string) => Number(t.replace('−', '-').replace('<1', '0'));
  const total = number(await sum.locator('.sum-total').innerText()), base = number(await sum.locator('.sum-base').innerText());
  const factors = (await sum.locator('.sum-factor').allInnerTexts()).map(number);
  expect(base + factors.reduce((a, b) => a + b, 0)).toBe(total);
  await expect(page.getByText('By height × time')).toBeVisible();
  await expect(page.getByText('By slope direction × time')).toBeVisible();
  await page.screenshot({ path: 'test-results/snow-up.png' });
});

test('the upright switch turns the map from depth to change, on this layer alone', async ({ page }) => {
  await open(page);
  const pill = page.locator('#map-switch'), depth = pill.getByRole('button', { name: 'Depth' }), change = pill.getByRole('button', { name: 'Change' });
  await expect(depth).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('body')).toHaveAttribute('data-snow-map', 'near', { timeout: 60_000 });
  const locate = (await page.locator('#locate').boundingBox())!, box = (await pill.boundingBox())!;
  expect(box.y + box.height, 'it stands over the locate button').toBeLessThanOrEqual(locate.y);
  expect(box.height).toBeGreaterThan(box.width);
  for (const b of [depth, change]) expect(Math.min(...Object.values(await b.boundingBox().then((x) => ({ h: x!.height })))), 'big enough for a thumb').toBeGreaterThanOrEqual(44);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'test-results/snow-depth.png' });
  await change.click();
  await expect(change).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.pin-readout')).toContainText(/([+−]\d+|0) cm/);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'test-results/snow-change.png' });
  // Opened again, the map and its scale come back as they were left.
  await page.reload();
  await expect(change).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#legend-row')).toContainText('−15');
  await pickLayer(page, 'Temperature');
  await expect(pill).toBeHidden();
});

test('without the snow on the ground the card says so, and shows no depth', async ({ page }) => {
  await page.route(/geo\.weather\.gc\.ca.*CaLDAS/, (r) => r.abort());
  await page.route(/data_spatial\/(cmc_gem_hrdps|ncep_gfs013)\/latest\.json/, (r) => r.abort());
  await page.addInitScript((pin) => localStorage.setItem('tempest.prefs.v1', JSON.stringify({ lastPin: { ...pin, label: 'Mount Seymour' } })), SEYMOUR);
  await page.goto('/?insets=47,34');
  await pickLayer(page, 'Snow');
  await expect(page.locator('body')).toHaveAttribute('data-snow-pin', 'none', { timeout: 60_000 });
  await expect(page.locator('#hero')).toHaveAttribute('data-empty', 'true');
});
