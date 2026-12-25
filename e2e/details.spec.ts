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
  // Titles are in sentence case since Dec 23 2026 (Kaden: the always-3D mockup's scheme).
  expect(titles.slice(0, 2)).toEqual(['Feels like', 'Height × time']);
  // Kaden, Dec 20 2026 (Weather rule 10): the sum gained Sky, and a feels-like model picker beside its title.
  await expect(d.locator('.card-sum .sum-label')).toHaveText(['Feels like', 'Air', 'Wind', 'Humidity', 'Sky']);
  await expect(d.locator('.card-sum .sum-picker')).toHaveText('Simple');
  // Round 5 board, second pass (Kaden, Dec 15 2026): no freeze-thaw card or hourly table; the next 24 h and
  // the freezing level sit beside the big number.
  await expect(page.locator('#facts .hero-fact-label')).toHaveText(['Next 24 h', 'Freezing level']);
  await expect(d.locator('.card-expand')).toHaveCount(0);
  // Round 5 board (Kaden, Dec 15 2026): one source line, the model with its grid, then the run and its age.
  await expect(d.locator('.details-footer')).toContainText(/HRDPS 2\.5 km · .*\d\dZ run · \d+ h old/);
  await expect(d.locator('.details-footer')).toContainText('Corrected to terrain from pressure levels');
  await page.screenshot({ path: 'test-results/screens/m5-temperature-up.png' });

  // How it's calculated (Kaden, Dec 13 2026): the layer's equations, each term named.
  await page.click('#method-open');
  const how = page.getByRole('dialog', { name: 'How it’s calculated' });
  // Titles are in sentence case since Dec 23 2026 (Kaden: the always-3D mockup's scheme).
  await expect(how.locator('.method-part .group-title').first()).toHaveText('Temperature on the map and at the pin');
  // Kaden, Dec 15 2026 (Round 9): the equations are typeset (KaTeX), and every page lists its sources.
  await expect(how.locator('.method-eq').first().locator('.katex')).toHaveCount(1);
  await expect(how.locator('.method-eq').first().locator('.katex-html')).toContainText(/T=T/);
  await expect(how.locator('.method-terms dt').first().locator('.katex-html')).toHaveText('T');
  await expect(how.locator('.method-sources li').first()).toBeVisible();
  // Kaden, Dec 20 2026 (Weather rule 10): the wind chill part is now the Simple model's, among four.
  await expect(how).toContainText('Feels-like, Simple model: wind chill');
  await expect(how).toContainText('HSDA');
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

  // The feels-like model picker (Kaden, Dec 20 2026, Weather rules 10 and 11): IREQ shows clothing per activity.
  await page.click('#sheet-handle');
  await expect(page.locator('body')).toHaveAttribute('data-details', 'ready');
  await d.locator('.card-sum .sum-picker').click();
  const menu = page.getByRole('dialog', { name: 'Feels-like model' });
  await expect(menu.locator('.model-row .model-name')).toHaveText(['Simple', 'UTCI', 'IREQ', 'HSDA']);
  await menu.locator('.model-row[data-source="ireq"]').click();
  await expect(d.locator('.card-sum .sum-picker')).toHaveText('IREQ');
  await expect(d.locator('.card-sum .sum-act-label')).toHaveText(['Standing', 'Walking', 'Active']);
  await expect(d.locator('.card-sum .sum-act-unit')).toHaveText(['clo', 'clo', 'clo']);
  await page.screenshot({ path: 'test-results/screens/temperature-feels-ireq.png' });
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
  // Titles are in sentence case since Dec 23 2026 (Kaden: the always-3D mockup's scheme).
  await expect(d.locator('.card-title').first()).toHaveText('By height × time');
  // Kaden, Dec 15 2026 (Round 7): the top row reads "Peak", not "Alpine".
  await expect(d.locator('.hb-name')).toHaveText([/^Peak · /, /^Mid · /, /^Base · /]);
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

// Kaden, Dec 15 2026: "as the window slides up some elements will only appear after you let go.
// Everything should become visible as it is shown." The parts below card down are drawn as the drag starts.
test('sliding the card up shows its parts while the finger is still down', async ({ page }) => {
  test.setTimeout(upTo(360_000, 180_000));
  await page.goto('/?insets=47,34');
  await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: upTo(360_000) });
  await expect(page.locator('body')).toHaveAttribute('data-pin', 'ready', { timeout: 60_000 });
  // The card is still sliding into place when the pin is ready; on GitHub's slow machine the finger then missed the handle.
  await page.locator('#sheet').evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)));
  const handle = (await page.locator('#sheet-handle').boundingBox())!;
  const x = handle.x + handle.width / 2, y = handle.y + 10;
  await page.mouse.move(x, y);
  await page.mouse.down();
  // A first small step while still over the card, as a finger does, so the card holds the pointer.
  await page.mouse.move(x, y - 8);
  await page.mouse.move(x, y - 200, { steps: 8 });
  await page.mouse.move(x, y - 360, { steps: 8 });
  // Still held: the sheet is mid-drag, and what it uncovers is already there.
  await expect(page.locator('#sheet')).toHaveAttribute('data-dragging', 'true');
  await expect(page.locator('.details .card').first()).toBeVisible();
  await expect(page.locator('.details .details-footer')).toBeAttached();
  await page.mouse.up();
  await expect(page.locator('#sheet')).toHaveAttribute('data-state', 'up');
});
