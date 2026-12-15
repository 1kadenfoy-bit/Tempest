// Area: interface
import { expect, test, type Page, upTo } from './fixtures';

// Mt Seymour area, where the v8 screens place "You · 1,180 m".
test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'] });

async function openDetails(page: Page, layer: string) {
  await page.goto('/?insets=47,34');
  await page.evaluate((l) => {
    const p = JSON.parse(localStorage.getItem('tempest.prefs.v1') ?? '{}') as Record<string, unknown>;
    p.layer = l;
    localStorage.setItem('tempest.prefs.v1', JSON.stringify(p));
  }, layer);
  await page.reload();
  await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: upTo(360_000) });
  await expect(page.locator('body')).toHaveAttribute('data-pin', 'ready', { timeout: 60_000 });
  await page.click('#sheet-handle');
  await expect(page.locator('body')).toHaveAttribute('data-details', 'ready');
}

test('temperature details: the standard cards in order, and settings remembered', async ({ page }) => {
  test.setTimeout(upTo(480_000, 240_000));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openDetails(page, 'temperature');
  const d = page.locator('.details');
  // Round 5 card (Kaden, Dec 15 2026): the headline, TODAY and BY ELEVATION cards became the big
  // number with its Feels-like chip (card down), the feels-like sum and the height × time grid.
  // The "comes with ensembles" placeholder went with them (no error bars anywhere).
  await expect(page.locator('#hero-value')).toHaveText(/^(−)?\d+$/);
  await expect(page.locator('#hero-unit')).toHaveText('°C');
  await expect(page.locator('#hero-chip')).toContainText('Feels like');
  const titles = await d.locator('.card-title').allTextContents();
  expect(titles.slice(0, 2)).toEqual(['FEELS LIKE', 'HEIGHT × TIME']);
  await expect(d.locator('.card-sum .sum-label')).toHaveText(['Feels like', 'Air', 'Wind', 'Humidity']);
  await expect(d.locator('.card-status')).toContainText('Freeze-thaw');
  await expect(d.locator('.card-expand summary')).toContainText('Hourly detail');
  await expect(d.locator('.details-footer')).toContainText(/HRDPS · \d\dZ run, \d+ h old/);
  await expect(d.locator('.details-footer')).toContainText('Corrected to terrain from pressure levels');
  await page.screenshot({ path: 'test-results/screens/m5-temperature-up.png' });

  // How it's calculated (Kaden, Dec 13 2026): the layer's equations, each term named.
  await page.click('#method-open');
  const how = page.getByRole('dialog', { name: 'How it’s calculated' });
  await expect(how.locator('.method-part .group-title').first()).toHaveText('TEMPERATURE ON THE MAP AND AT THE PIN');
  await expect(how.locator('.method-eq').first()).toContainText('T = T');
  await expect(how.locator('.method-terms dt').first()).toHaveText('T');
  await expect(how).toContainText('Feels-like: wind chill'.toUpperCase());
  await page.screenshot({ path: 'test-results/screens/temperature-method.png' });
  await how.getByRole('button', { name: 'Close' }).click();
  await expect(how).toHaveCount(0);

  // Settings: the Feels-like map, remembered (the lines have their own buttons in the map panel).
  await page.click('#layer-settings');
  const panel = page.getByRole('dialog', { name: 'Temperature settings' });
  await panel.getByRole('button', { name: 'Feels-like' }).click();
  await page.screenshot({ path: 'test-results/screens/m5-temperature-settings.png' });
  await page.reload();
  await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: upTo(360_000) });
  const saved = await page.evaluate(() => (JSON.parse(localStorage.getItem('tempest.prefs.v1')!) as { layerSettings: Record<string, Record<string, unknown>> }).layerSettings.temperature);
  expect(saved).toEqual({ map: 'feels' });
  expect(errors).toEqual([]);
});

test('precipitation details: totals by elevation, snow ratio and type shown', async ({ page }) => {
  test.setTimeout(upTo(480_000, 240_000));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openDetails(page, 'precipitation');
  const d = page.locator('.details');
  // Round 5 card (Kaden, Dec 15 2026): the headline, NOW and the totals table became the big number
  // with its type chip (card down) and three rows of bars by height, each with its total.
  await expect(page.locator('#hero-chip')).toContainText(/^(Dry|Rain|Snow|Mixed)$/);
  await expect(d.locator('.card-title').first()).toHaveText('BY HEIGHT × TIME');
  await expect(d.locator('.hb-name')).toHaveText([/^Alpine · /, /^Mid · /, /^Base · /]);
  await expect(d.locator('.details-footer')).toContainText('Snow ratio Kuchera');
  await page.screenshot({ path: 'test-results/screens/m5-precipitation-up.png' });

  await page.click('#layer-settings');
  const panel = page.getByRole('dialog', { name: 'Precipitation settings' });
  await panel.getByRole('button', { name: '10:1' }).click();
  await expect(d.locator('.details-footer')).toContainText('Snow ratio 10:1 (fixed)');
  await panel.getByRole('button', { name: 'Rain only' }).click();
  await page.reload();
  await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: upTo(360_000) });
  const saved = await page.evaluate(() => (JSON.parse(localStorage.getItem('tempest.prefs.v1')!) as { layerSettings: Record<string, Record<string, unknown>> }).layerSettings.precipitation);
  expect(saved).toEqual({ ratio: '10:1', type: 'rain' });
  expect(errors).toEqual([]);
});
