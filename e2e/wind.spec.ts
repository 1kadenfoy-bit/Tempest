// Area: weather
import { expect, test, type Page, upTo } from './fixtures';

// Mt Seymour area, where the v8 screens place "You · 1,180 m".
test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'] });

// The wind animation is the 3D streaks only (Kaden, Nov 27; docs/wishes/effects.md rules 5 and 6):
// on while the Wind layer is shown, back to the saved choice (off) after.
type Streaks = { tempestWind: { frames: number; stats(): { fps: number } } };
const fps = (page: Page) => page.evaluate(() => (window as unknown as Streaks).tempestWind.stats().fps);
const frames = (page: Page) => page.evaluate(() => (window as unknown as Streaks).tempestWind.frames);
/** True when the streaks moved at least one frame in the next `ms`. */
const moving = async (page: Page, ms = 1500) => { const a = await frames(page); await page.waitForTimeout(ms); return (await frames(page)) > a; };

test('wind: terrain fill, streaks that pause, readout, chart, cards, settings', async ({ page }) => {
  test.setTimeout(upTo(720_000, 300_000));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?insets=47,34');
  await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: 90_000 });

  await page.click('#layer-button');
  const menu = page.getByRole('dialog', { name: 'Layers' });
  await menu.getByRole('button', { name: 'Wind' }).click();
  await expect(page.locator('#layer-name')).toHaveText('Wind');
  await expect(page.locator('body')).toHaveAttribute('data-fill', 'ready', { timeout: upTo(180_000) });
  await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: upTo(400_000) });

  // Readout: speed, gusts, compass direction with degrees, elevation.
  await expect(page.locator('.readout-text strong')).toHaveText(/^\d+ km\/h$/);
  // The pin shows only its value and its name; the height is on the card and the height tag (Kaden, Dec 23 2026: the always-3D mockup's scheme).
  await expect(page.locator('.readout-text > *:not(.value-chip):not(.pin-name)')).toHaveCount(0);
  await expect(page.locator('#place-text')).toHaveText(/ · [\d,]+ m/);
  await expect(page.locator('#summary-before')).toHaveText(/^Gusts to \d+ km\/h$/);
  await expect(page.locator('#legend-row')).toContainText('60+ km/h');

  // The streaks animate on the Wind layer by themselves, and stop when the app is hidden.
  // (The rate itself depends on the machine: software graphics on a shared runner is slow;
  // the phone is measured with ?fps.)
  await expect.poll(() => moving(page), { timeout: 30_000 }).toBe(true);
  console.log(`wind streaks: ${Math.round(await fps(page))} frames a second on this machine`);
  await page.screenshot({ path: 'test-results/screens/m7-wind.png' });
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => moving(page), { timeout: 10_000 }).toBe(false);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => moving(page), { timeout: 30_000 }).toBe(true);

  // The streaks keep one pace and width at close zooms (Effects rule 9). Changed Dec 24 2026 with Kaden's word ("wind speed seems
  // to change to much when you zoom in and out ... shouldn't be super noticeable at close zooms"): they went over twice as fast by zoom 15.
  type Look = { pxPerKmh: number; widthPx: number };
  const look = () => page.evaluate(() => ((window as unknown as { tempestWind: { look: Look } }).tempestWind.look));
  const map = (zoom: number) => page.evaluate((z) => (window as unknown as { tempestMap: { jumpTo(o: unknown): void } }).tempestMap.jumpTo({ zoom: z }), zoom);
  const before = await look();
  await map(15);
  const closer = await look();
  expect(closer.pxPerKmh / before.pxPerKmh).toBeGreaterThan(0.95);
  expect(closer.pxPerKmh / before.pxPerKmh).toBeLessThan(1.05);
  expect(closer.widthPx).toBe(before.widthPx);
  await page.screenshot({ path: 'test-results/screens/m7-wind-zoomed-in.png' });
  await map(8);
  const farther = await look();
  expect(farther.pxPerKmh).toBeLessThan(before.pxPerKmh);
  expect(farther.pxPerKmh).toBeGreaterThan(before.pxPerKmh * 0.6);
  await map(11);

  // Kaden's Round 5 card (Dec 15 2026): the speed is the big number with the gust in its chip, the bars
  // carry the direction arrows, and the pulled-up part is the height × time grid (arrows on top) and the
  // hourly table. The headline, NOW, STRONGEST GUSTS, BY ELEVATION and the direction and calm lines (and
  // the calm setting) went with the old card.
  await expect(page.locator('#hero-value')).toHaveText(/^\d+$|^Calm$/);
  await expect(page.locator('#hero-chip')).toContainText(/^Gust \d+ km\/h$/);
  await page.click('#sheet-handle');
  const details = page.locator('.details');
  // Titles are in sentence case since Dec 23 2026 (Kaden: the always-3D mockup's scheme).
  await expect(details.locator('.card-title').first()).toHaveText('Height × time');
  // Kaden's Round 5 board, second pass (Dec 15 2026): no hourly table; Lulls and From sit beside the big number.
  await expect(page.locator('#facts .hero-fact-label')).toHaveText(['Lulls', 'From']);
  await expect(details.locator('.card-expand')).toHaveCount(0);
  await expect(details).toContainText('At the terrain, from 10 m wind and pressure levels');
  await page.screenshot({ path: 'test-results/screens/m7-wind-up.png' });

  // Settings: the flat flow's switches are gone.
  await page.click('#layer-settings');
  const panel = page.getByRole('dialog', { name: 'Wind settings' });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Gusts' })).toBeVisible();
  await expect(panel.getByRole('switch', { name: 'Flow animation' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Leaving the Wind layer puts the animation back to the saved choice (off): the streaks stop.
  await page.click('#layer-button');
  await menu.getByRole('button', { name: 'Temperature' }).click();
  await expect(page.locator('#layer-name')).toHaveText('Temperature');
  await expect.poll(() => moving(page), { timeout: 10_000 }).toBe(false);
  await page.click('#layer-button');
  await menu.getByRole('button', { name: 'Wind' }).click();
  await expect(page.locator('#layer-name')).toHaveText('Wind');

  // The choice is remembered.
  await page.reload();
  await expect(page.locator('#layer-name')).toHaveText('Wind');
  expect(errors).toEqual([]);
});

// Performance fix 7 (Dec 10): a piece of the map that did not come is asked again by itself.
// Before, one refused or timed-out piece could leave "Wind for this view is not available" until
// the map was moved (the borders test, zooming wind out on Dec 5).
test.describe('a piece that did not come', () => {
  // Requests the service worker makes are not seen by the routes.
  test.use({ serviceWorkers: 'block' });
  test('wind is asked again by itself and fills, without "not available"', async ({ page }) => {
    test.setTimeout(upTo(300_000, 240_000));
    await page.goto('/?insets=47,34');
    await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: 90_000 });
    // Close in, where the map files stand in for the service (a wide view does not read them).
    await page.evaluate(() => (window as unknown as { tempestMap: { jumpTo(o: object): void } }).tempestMap.jumpTo({ center: [-122.948, 49.3895], zoom: 11 }));
    // For a while the forecast service refuses, and the map files hang and drop.
    let failing = true;
    await page.context().route('https://api.open-meteo.com/**', (r) => (failing ? r.fulfill({ status: 503, body: 'busy', headers: { 'access-control-allow-origin': '*' } }) : r.fallback()));
    await page.context().route(/openmeteo\.s3\.amazonaws\.com\/.*\.om/, async (r) => {
      if (!failing) return r.fallback();
      await new Promise((res) => setTimeout(res, 30_000));
      return r.abort('timedout').catch(() => undefined);
    });
    await page.click('#layer-button');
    await page.getByRole('dialog', { name: 'Layers' }).getByRole('button', { name: 'Wind' }).click();
    await expect(page.locator('#layer-name')).toHaveText('Wind');
    await page.evaluate(() => { document.body.dataset.fill = ''; });
    // What the chart says meanwhile: that it will try again, never that wind is not available.
    const said = new Set<string>();
    const until = Date.now() + 45_000;
    while (Date.now() < until) { said.add(await page.locator('#chart-status').innerText()); await page.waitForTimeout(500); }
    expect([...said].filter((x) => /not available|move the map/.test(x)), `said: ${[...said].join(' | ')}`).toEqual([]);
    expect([...said].some((x) => /trying again shortly/.test(x)), `said: ${[...said].join(' | ')}`).toBe(true);
    // The service answers again: a later try fills the view by itself, without moving the map.
    failing = false;
    await expect(page.locator('body')).toHaveAttribute('data-fill', 'ready', { timeout: 120_000 });
    await expect(page.locator('#chart-status')).not.toHaveText(/did not load|not available|busy/, { timeout: 30_000 });
  });
});
