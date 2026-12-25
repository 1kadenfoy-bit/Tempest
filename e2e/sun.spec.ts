// Area: weather
// The Sun layer (Dec 12, 2026): the UV index from NOAA's GFS map files, and
// sunrise, sunset and the moon worked out on the phone.
//
// Runs on the default recorded set (Mt Seymour, Nov 28, 2026, the clock at
// 07:00 UTC: night in BC). That set holds no GFS files, so the UV answers
// "not recorded": what is checked is what works without it (the sun and moon
// at the pin, the night readout, the legend, the source menu, and the top
// bar saying the UV did not come). The UV itself is checked by the unit tests
// (core/sun, adapters/openmeteo-maps/uv.test.ts) until a set holds GFS UV.
import { mkdirSync } from 'node:fs';
import { expect, pickLayer, reportDir, test, upTo } from './fixtures';

test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'] });

const SHOTS = reportDir('sun');
mkdirSync(SHOTS, { recursive: true });

const minutes = (clock: string) => {
  const m = /^(\d{1,2}):(\d\d) (AM|PM)$/.exec(clock.trim());
  if (!m) throw new Error(`not a clock time: ${clock}`);
  return ((Number(m[1]) % 12) + (m[3] === 'PM' ? 12 : 0)) * 60 + Number(m[2]);
};

test('Sun layer: sun and moon at the pin, night readout, UV source named', async ({ page }) => {
  test.setTimeout(upTo(300_000, 150_000));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?insets=47,34');
  await expect(page.locator('body')).toHaveAttribute('data-pin', 'ready', { timeout: upTo(240_000) });
  await pickLayer(page, 'Sun');
  await expect(page.locator('body')).toHaveAttribute('data-layer', 'sun');

  // Night at the pin: no UV, and the readout says so with the next sunrise.
  await expect(page.locator('.pin-readout')).toContainText('Sun down', { timeout: 30_000 });
  await expect(page.locator('.legend')).toContainText('UV index');
  // The set holds no GFS files: the top bar says the UV did not come, never a made-up value.
  await expect(page.locator('#run-age')).toContainText(/GFS did not answer|Finding the GFS run/, { timeout: 30_000 });
  await expect(page.locator('#model-pill-label')).toHaveText(/Auto|GFS/);
  // Kaden, Dec 13: rays from the pin to where the sun rises and sets, and the same for the moon.
  const arrows = page.locator('.sun-arrows');
  await expect(arrows).toHaveAttribute('data-shown', 'true');
  await expect(arrows.locator('[data-ray="sun-rise"]')).toHaveCount(1);
  await expect(arrows.locator('[data-ray="sun-set"]')).toHaveCount(1);
  // Night: no ray for the sun where it is now.
  await expect(arrows.locator('[data-ray="sun-now"]')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/night-map.png` });

  await page.click('#sheet-handle');
  await expect(page.locator('body')).toHaveAttribute('data-details', 'ready');
  const d = page.locator('.details');
  // Kaden's Round 5 card (Dec 15 2026): the headline became the big number's chip, and the sun and moon
  // across the sky come before the SUN and MOON times.
  await expect(page.locator('#hero-chip')).toHaveText('Sun down');
  // Kaden's Round 5 board, second pass (Dec 15 2026): card up is the sum and the sky only; sunrise and
  // sunset sit beside the big number ("Sun"), the moon's phase under the sky.
  const titles = await d.locator('.card-title').allTextContents();
  // Titles are in sentence case since Dec 23 2026, and the source line and buttons at the end are a card
  // with a title too (Kaden: the always-3D mockup's scheme).
  // Kaden, Dec 24 2026 (evening): "The corrected UV disappears when it's dark out. I think it should just stay
  // there", and "Sun or shade should be a different view": the shade card became the card's other view.
  expect(titles).toEqual(['Corrected UV', 'Sun and moon in the sky', 'Where it comes from']);
  // Late November at 49° N: sunrise between 7 and 9 AM, sunset between 4 and 6 PM (the place's clock).
  const facts = page.locator('#facts .hero-fact');
  await expect(facts.locator('.hero-fact-label')).toHaveText(['Clear sky', 'Sun']);
  const [rise, set] = (await facts.nth(1).locator('.hero-fact-value').textContent())!.split(' – ');
  expect(minutes(rise!)).toBeGreaterThanOrEqual(7 * 60);
  expect(minutes(rise!)).toBeLessThanOrEqual(9 * 60);
  expect(minutes(set!)).toBeGreaterThanOrEqual(16 * 60);
  expect(minutes(set!)).toBeLessThanOrEqual(18 * 60);
  // The moon on Nov 28, 2026: four days after the full moon of Nov 24, so shrinking.
  await expect(d.locator('.card-sky')).toContainText(/Moon · \d+% shrinking/);
  // Kaden, Dec 13, 2026: the "Higher up and on snow" warning gave way to the corrected UV and its breakdown,
  // which shows numbers only with UV (the recorded weather has no GFS files).
  await expect(d).not.toContainText('PREDICTED UV');
  // Kaden, Dec 24 2026: the shade is worked out on the phone too, and the line says so.
  await expect(d.locator('.details-footer')).toContainText('Sun, moon and shade worked out on the phone');
  await page.screenshot({ path: `${SHOTS}/night-details.png` });
  await page.click('#sheet-handle');

  // The source menu names the one model, with Auto first.
  await page.click('#model-pill');
  const menu = page.getByRole('dialog', { name: 'Source' });
  await expect(menu).toContainText('NOAA GFS');
  await expect(menu).toContainText('UV index with clouds and clear sky');
  await page.screenshot({ path: `${SHOTS}/source-menu.png` });
  await menu.getByRole('button', { name: 'Close' }).click();

  // Settings (at the foot of the details): the map can show the clear-sky UV instead.
  await page.click('#sheet-handle');
  await expect(page.locator('body')).toHaveAttribute('data-details', 'ready');
  await page.click('#layer-settings');
  const panel = page.getByRole('dialog', { name: 'Sun settings' });
  // Kaden, Dec 13, 2026: the map shows the model's UV or the corrected one; the sky is its own choice.
  await expect(panel.getByRole('button', { name: 'Corrected UV' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Model UV' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Clear sky', exact: true })).toBeVisible();
  await expect(panel).toContainText('only model in the app’s set that forecasts UV');
  await page.screenshot({ path: `${SHOTS}/settings.png` });
  // The directions can be switched off, and come back.
  await panel.getByRole('switch', { name: 'Sun and moon directions at the pin' }).click();
  await expect(page.locator('.sun-arrows[data-shown="true"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

/** The hours in "6½", "<½" or "0". */
const hoursIn = (text: string) => (text.startsWith('<') ? 0 : Number.parseInt(text, 10) || 0) + (/^\d*½/.test(text) ? 0.5 : 0);

// Kaden, Dec 24 2026: "Sun or shade should be a different view. It also should just give totals (like 6hr of sun and 2hr of shade the rest of dark)."
test('Sun layer: sun or shade is a view of its own, with the day\'s totals', async ({ page }) => {
  await page.goto('/?insets=47,34');
  await expect(page.locator('body')).toHaveAttribute('data-pin', 'ready', { timeout: upTo(240_000) });
  await pickLayer(page, 'Sun');
  await page.click('#sheet-handle');
  await expect(page.locator('body')).toHaveAttribute('data-details', 'ready');
  const views = page.getByRole('group', { name: 'What the card shows' });
  await expect(views.getByRole('button', { name: 'UV' })).toHaveAttribute('aria-pressed', 'true');
  await views.getByRole('button', { name: 'Sun or shade' }).click();
  await expect(page.locator('#hero-unit')).toHaveText(/^h (sun|part shade)$/, { timeout: 60_000 });
  await expect(page.locator('#facts .hero-fact-label')).toHaveText([/hade$/, 'Dark']);
  await expect(page.locator('.details .card-title')).toHaveText(['Sun and moon in the sky', 'Where it comes from']);
  // The three make the day: late November has 8 to 9 hours of daylight at 49° N.
  const lit = hoursIn((await page.locator('#hero-value').textContent())!);
  const [shade, dark] = (await page.locator('#facts .hero-fact-value').allTextContents()).map(hoursIn);
  expect(lit + shade! + dark!).toBe(24);
  expect(dark).toBeGreaterThanOrEqual(15);
  expect(dark).toBeLessThanOrEqual(16);
  await page.screenshot({ path: `${SHOTS}/light.png` });
  // Remembered, and back.
  await page.reload();
  await expect(page.locator('#hero-unit')).toHaveText(/^h (sun|part shade)$/, { timeout: 60_000 });
  await page.click('#sheet-handle');
  await views.getByRole('button', { name: 'UV' }).click();
  await expect(page.locator('.details .card-title').first()).toHaveText('Corrected UV');
});
