// Area: interface
import { expect, pickLayer, test, type Page, reportDir } from './fixtures';

// The Summary layer (Kaden, Dec 15 2026, Rounds 7–9): last in the layer menu,
// it took the place of press-and-hold and the forecast summary window (whose
// tests these replace). Three big numbers (temperature, precipitation with the
// freezing level under it, wind), then a section per layer, each with that
// layer's own chart; no chart and no map colours of its own.

// Mt Seymour area, where the v8 screens place "You · 1,180 m". On recorded weather.
test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'] });
const HOME = '/?insets=47,34';
const SHOTS = reportDir('summary');

test.beforeEach(async ({ context }) => {
  await context.route('**/collections/weather-alerts/**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ type: 'FeatureCollection', features: [], numberMatched: 0, numberReturned: 0 }) }));
});

async function ready(page: Page) {
  await expect(page.locator('body')).toHaveAttribute('data-pin', 'ready', { timeout: 45_000 });
  await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: 90_000 });
  await page.waitForFunction(() => document.body.dataset.idle === 'true');
}

test('Summary: three big numbers, the wind section in card down, every section in card up', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(HOME);
  await ready(page);
  await pickLayer(page, 'Summary');
  await expect(page.locator('body')).toHaveAttribute('data-summary', 'ready', { timeout: 90_000 });
  const trio = page.locator('#hero-trio .trio-cell');
  await expect(trio).toHaveCount(3);
  await expect(trio.locator('.trio-label')).toHaveText(['Temperature', 'Precipitation', 'Wind']);
  await expect(trio.nth(0).locator('.trio-unit')).toHaveText('°C');
  await expect(trio.nth(1).locator('.hero-chip')).toContainText(/^Freezing [\d,]+ m$/);
  // No chart of its own: card down is the wind section.
  await expect(page.locator('#chart-block')).toBeHidden();
  await expect(page.locator('#card-peek .layer-section')).toHaveAttribute('data-layer', 'wind');
  await page.screenshot({ path: `${SHOTS}/01-summary-down.png` });
  await page.click('#sheet-handle');
  await expect(page.locator('body')).toHaveAttribute('data-details', 'ready');
  const ids = await page.locator('.details .layer-section').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.layer));
  expect(ids).toEqual(['precipitation', 'sun', 'avalanche', 'air-quality']);
  await expect(page.locator('#summary-open')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/02-summary-up.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test('press-and-hold is gone: holding on the map only moves the pin, as a tap does', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  await page.mouse.move(200, 300);
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
  await expect(page.locator('#place-text')).not.toContainText('Your location');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
