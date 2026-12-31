// Area: weather
// The Snow layer in the US starts from the National Weather Service's analysis
// (Kaden, Dec 27 2026: "make all of North America unified"). No recorded set
// holds it, so its tiles are made up here in the station helper's own form: 80 cm.
import { gzipSync } from 'node:zlib';
import { expect, pickLayer, test } from './fixtures';

test.use({ weather: 'world', serviceWorkers: 'block', geolocation: { latitude: 39.1869, longitude: -106.8183 }, permissions: ['geolocation'] });

test('at Aspen the snow lying now is the US analysis, not ECCC’s', async ({ page }) => {
  let ecccAsked = 0;
  await page.route(/geo\.weather\.gc\.ca.*CaLDAS/, (r) => { ecccAsked++; return r.abort(); });
  await page.route(/station-data\/snow\/us\//, async (r) => {
    const headers = { 'access-control-allow-origin': '*' };
    if (r.request().url().endsWith('index.json')) {
      const now = await page.evaluate(() => Date.now());
      return r.fulfill({ contentType: 'application/json', headers, body: JSON.stringify({ time: Math.floor(now / 3_600_000 - 6) * 3_600_000, tiles: ['-110_35'] }) });
    }
    const cm = Buffer.alloc(150 * 200 * 2);
    for (let k = 0; k < 150 * 200; k++) cm.writeUInt16LE(80, k * 2);
    return r.fulfill({ contentType: 'application/octet-stream', headers, body: gzipSync(cm) });
  });
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 60_000 });
  await pickLayer(page, 'Snow');
  await expect(page.locator('body')).toHaveAttribute('data-snow-pin', 'ready', { timeout: 60_000 });
  await expect(page.locator('#hero-value')).toHaveText(/^\d+$/, { timeout: 60_000 });
  expect(Number(await page.locator('#hero-value').textContent())).toBeGreaterThan(50);
  await page.locator('#sheet-handle').click();
  await expect(page.locator('.details')).toContainText('the US analysis (SNODAS)');
  expect(ecccAsked).toBe(0);
});
