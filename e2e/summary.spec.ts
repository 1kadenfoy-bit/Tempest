// Area: interface
import { expect, pickLayer, test, type Page, reportDir } from './fixtures';

// The Summary layer: three big numbers, then one picture of the sky,
// temperature, freezing level, rain and snow, wind and avalanche danger on one
// time line (Kaden, Dec 24 2026: the first of five designs). Until then these
// tests checked a section per layer (Kaden, Dec 15 2026, Rounds 7–9).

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

// Kaden, Dec 21 2026: "the pin's value comes once". On Dec 31 the wind stood at 10 km/h (the valley's) for some seconds before the ridge's 41:
// the models' own ground, read from coarser terrain pictures than the pin's height, came after the forecast.
test.describe('on a windy day', () => {
  test.use({ weather: 'borders' });
  test('Summary: the numbers come once, not a valley’s wind first', async ({ page }) => {
    let release = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    await page.context().route(/tiles\.mapterhorn\.com\/10\//, async (r) => { await gate; await r.fallback(); });
    await page.goto(HOME);
    await expect(page.locator('body')).toHaveAttribute('data-pin', 'ready', { timeout: 45_000 });
    await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: 90_000 });
    await page.evaluate(() => {
      const seen: string[] = ((window as unknown as { winds: string[] }).winds = []);
      new MutationObserver(() => {
        const v = [...document.querySelectorAll('#hero-trio .trio-cell')].map((c) => c.textContent ?? '').find((x) => x.startsWith('Wind'));
        if (v && seen.at(-1) !== v) seen.push(v);
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    await pickLayer(page, 'Summary');
    await page.waitForTimeout(4_000);
    await expect(page.locator('body')).toHaveAttribute('data-summary', 'waiting');
    release();
    await expect(page.locator('body')).toHaveAttribute('data-summary', 'ready', { timeout: 90_000 });
    await expect(page.locator('#hero-trio .trio-cell')).toHaveCount(3);
    await page.waitForFunction(() => document.body.dataset.idle === 'true');
    const winds = await page.evaluate(() => (window as unknown as { winds: string[] }).winds);
    expect(winds).toEqual([expect.stringMatching(/^Wind4\d/)]);
  });
});

test('Summary: opens as one picture; dragging it moves the time; lowered, it is three numbers over the map', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(HOME);
  await ready(page);
  await pickLayer(page, 'Summary');
  await expect(page.locator('body')).toHaveAttribute('data-summary', 'ready', { timeout: 90_000 });
  const trio = page.locator('#hero-trio .trio-cell');
  await expect(trio).toHaveCount(3);
  await expect(trio.locator('.trio-label')).toHaveText(['Temperature', 'Next 24 h', 'Wind']);
  await expect(trio.nth(0).locator('.trio-unit')).toHaveText('°C');

  // The card is up, with the picture under the numbers.
  await expect(page.locator('body')).toHaveAttribute('data-sheet', 'up');
  await expect(page.locator('#chart-block')).toBeHidden();
  const picture = page.locator('#card-peek .picture canvas');
  await expect(picture).toBeVisible();
  await expect(picture).toHaveAttribute('aria-label', /^Temperature .+, rain and snow .+, wind .+/);
  // Who issued the avalanche danger, and when.
  await expect(page.locator('#card-peek .danger-note')).toContainText(/ · issued .+ · valid to /, { timeout: 60_000 });
  await expect(page.locator('body')).toHaveAttribute('data-details', 'ready');
  await expect(page.locator('.details .card-title')).toHaveText(['Sun and air', 'Where it comes from']);
  // The AQHI as issued, on the card and not past its edge.
  const aqhi = page.locator('.details .stat', { hasText: 'AQHI' });
  await expect(aqhi.locator('.stat-value')).toHaveText(/^(\d+\+?|–)$/);
  expect(await aqhi.locator('.stat-value').evaluate((e) => e.scrollWidth <= e.parentElement!.clientWidth)).toBe(true);
  await page.screenshot({ path: `${SHOTS}/01-summary-up.png` });

  const time = page.locator('#cursor-time');
  const before = await time.textContent();
  await page.evaluate(() => Promise.all(document.querySelector('#sheet')!.getAnimations().map((a) => a.finished)));
  const box = (await picture.boundingBox())!;
  await page.mouse.move(box.x + 100, box.y + 120);
  await page.mouse.down();
  await page.mouse.move(box.x + 220, box.y + 122, { steps: 8 });
  await page.mouse.up();
  await expect(time).not.toHaveText(before!);

  // Lowered: the numbers stay, the picture goes, and most of the map shows.
  await page.click('#sheet-handle');
  await expect(page.locator('body')).toHaveAttribute('data-sheet', 'collapsed');
  await expect(trio.nth(2)).toBeVisible();
  await expect(picture).toBeHidden();
  await expect.poll(async () => (await page.locator('#sheet').boundingBox())!.y).toBeGreaterThan(844 / 2);
  await page.screenshot({ path: `${SHOTS}/02-summary-down.png` });

  // The next layer has its own card down, also when the Summary was left with the card up.
  await page.click('#sheet-handle');
  await pickLayer(page, 'Wind');
  await expect(page.locator('body')).toHaveAttribute('data-sheet', 'collapsed');
  await expect(page.locator('#chart-block')).toBeVisible();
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
