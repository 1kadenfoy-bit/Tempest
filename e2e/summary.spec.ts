// Area: interface
import { expect, pickLayer, test, type Page, reportDir } from './fixtures';

// The Summary layer: seven days to choose from, then a tile for each layer
// about the day chosen (Kaden, Dec 31 2026: "Option 1", the first of three
// designs, "Days, then layers"). Until then these tests checked three big
// numbers over one picture (Kaden, Dec 24 2026).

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
        // The wind is in its tile and on the pin's label since Kaden's pick of Dec 31 2026.
        const v = document.querySelector('.day-tile[data-layer="wind"]')?.textContent;
        if (v && seen.at(-1) !== v) seen.push(v);
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    await pickLayer(page, 'Summary');
    await page.waitForTimeout(4_000);
    await expect(page.locator('body')).toHaveAttribute('data-summary', 'waiting');
    release();
    await expect(page.locator('body')).toHaveAttribute('data-summary', 'ready', { timeout: 90_000 });
    await expect(page.locator('.day-tile[data-layer="wind"]')).toBeVisible();
    await page.waitForFunction(() => document.body.dataset.idle === 'true');
    const winds = await page.evaluate(() => (window as unknown as { winds: string[] }).winds);
    expect(winds).toEqual([expect.stringMatching(/^Wind4\d km/)]);
    await expect(page.locator('.pin-readout')).toContainText(/ · 4\d km\/h/);
  });
});

// Kaden, Dec 31 2026, picked "Days, then layers" in place of the picture of Dec 24: the days are tapped, not dragged.
// On the set recorded at midday: the usual one's moment is 11 PM or midnight in BC, by whether the browser knows that BC
// keeps its summer clock from 2026, so its "today" is one day or the next, and the first has no recorded bulletin.
test.describe('at midday', () => {
  test.use({ weather: 'borders' });
  test('Summary: seven days, a tap picks one, and a tile opens its layer', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(HOME);
    await ready(page);
    await pickLayer(page, 'Summary');
    await expect(page.locator('body')).toHaveAttribute('data-summary', 'ready', { timeout: 90_000 });

    // The card is up: the days, today chosen, and the tiles under them.
    await expect(page.locator('body')).toHaveAttribute('data-sheet', 'up');
    await expect(page.locator('#chart-block')).toBeHidden();
    const days = page.locator('#card-peek .day'), tiles = page.locator('.details .day-tile');
    await expect(days).toHaveCount(7);
    await expect(days.first()).toHaveText(/^Today/);
    await expect(days.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#cursor-note')).toHaveText('from now');
    for (const name of ['Temperature', 'Rain and snow', 'Wind', 'Freezing level', 'Clouds', 'Sun', 'Air quality']) await expect(tiles.filter({ hasText: name }).first()).toBeVisible();
    // The avalanche danger as issued, with who issued it and when.
    const danger = page.locator('.day-tile[data-layer="avalanche"]');
    await expect(danger.locator('.day-band')).toHaveCount(3, { timeout: 60_000 });
    await expect(danger.locator('.day-danger-note')).toContainText(/ · issued .+ · valid to /);
    await page.waitForFunction(() => document.body.dataset.idle === 'true');
    await page.evaluate(() => Promise.all(document.querySelector('#sheet')!.getAnimations().map((a) => a.finished)));
    // Nothing runs past its tile, and everything tapped is big enough for a finger.
    const tight = await page.evaluate(() => [...document.querySelectorAll('.days *, .day-tiles *')].filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
    expect(tight).toEqual([]);
    const small = await page.evaluate(() => [...document.querySelectorAll('.day, .day-tile')].map((e) => e.getBoundingClientRect()).filter((r) => r.width < 44 || r.height < 44).length);
    expect(small).toBe(0);
    await page.screenshot({ path: `${SHOTS}/01-summary-up.png` });

    // Another day: the time line names it, and the tiles are that day's.
    const before = await tiles.filter({ hasText: 'Temperature' }).first().textContent();
    await days.nth(2).click();
    await expect(days.nth(2)).toHaveAttribute('aria-pressed', 'true');
    await expect(days.first()).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#cursor-time')).toHaveText(/^[A-Z][a-z]{2} [A-Z][a-z]{2} \d+$/);
    await expect(page.locator('#cursor-note')).toHaveText('');
    await expect(tiles.filter({ hasText: 'Temperature' }).first()).not.toHaveText(before!);
    await page.click('#now-button');
    await expect(days.first()).toHaveAttribute('aria-pressed', 'true');

    // Lowered: the days stay, the tiles go, and most of the map shows.
    await page.click('#sheet-handle');
    await expect(page.locator('body')).toHaveAttribute('data-sheet', 'collapsed');
    await expect(days.nth(6)).toBeVisible();
    await expect(tiles.first()).toBeHidden();
    await expect.poll(async () => (await page.locator('#sheet').boundingBox())!.y).toBeGreaterThan(844 / 2);
    await page.screenshot({ path: `${SHOTS}/02-summary-down.png` });

    // A tile opens its layer, which has its own card down, also when the Summary was left with the card up.
    await page.click('#sheet-handle');
    await page.locator('.day-tile[data-layer="wind"]').click();
    await expect(page.locator('#layer-name')).toHaveText('Wind');
    await expect(page.locator('body')).toHaveAttribute('data-sheet', 'collapsed');
    await expect(page.locator('#chart-block')).toBeVisible();
    expect(errors).toEqual([]);
  });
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
