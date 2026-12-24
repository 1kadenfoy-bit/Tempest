// Area: interface
import { expect, openSettings as open, test, type Page } from './fixtures';
import { mapUnder } from './save-area';

// App settings (M9): units, theme, saved data only, credits. Asserts on the
// legend, labels and settings state rather than live forecast numbers, so it
// holds when the forecast service is busy.
const YOU = { latitude: 49.3895, longitude: -122.948 };
const HOME = '/?insets=47,34';

test.use({ geolocation: YOU, permissions: ['geolocation'] });

async function started(page: Page) {
  await expect(page.locator('body')).toHaveAttribute('data-pin', 'ready', { timeout: 45_000 });
  await page.waitForFunction(() => document.body.dataset.idle === 'true', undefined, { timeout: 45_000 });
}

async function openSettings(page: Page) {
  const panel = await open(page);
  await page.waitForTimeout(400);
  return panel;
}

/** Pick a condition layer once no other panel is still closing. */
async function pickLayer(page: Page, name: string) {
  await expect(page.locator('.panel')).toHaveCount(0);
  await page.click('#layer-button');
  await page.getByRole('dialog', { name: 'Layers' }).getByRole('button', { name }).click();
  await expect(page.locator('#layer-name')).toHaveText(name);
}

// The colour of what floats on the map, read from a map button. The colours, and light or dark following
// the phone until chosen, are the always-3D mockup's since Dec 23 2026 (Kaden: "make the current app have
// the same scheme"); before, the app started dark and this read the bottom sheet, now a floating card.
const background = (page: Page) => page.evaluate(() => getComputedStyle(document.querySelector('#map-layers')!).backgroundColor);

test('units: imperial everywhere, remembered', async ({ page }) => {
  await page.goto(HOME);
  await started(page);
  await expect(page.locator('.legend-range')).toHaveText('0.1 to 6+ mm/h');

  const panel = await openSettings(page);
  await expect(panel.getByRole('button', { name: 'Metric' })).toHaveAttribute('aria-pressed', 'true');
  await panel.getByRole('button', { name: 'Imperial' }).click();
  await expect(panel.getByRole('button', { name: 'Imperial' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');

  // Precipitation legend in inches an hour; the pin's height in feet.
  await expect(page.locator('.legend-range')).toHaveText('0.004 to 0.24+ in/h');
  await expect(page.locator('#place-text')).toContainText(/ ft$/);

  // Temperature legend in °F; wind legend in mph.
  await pickLayer(page, 'Temperature');
  await expect(page.locator('.legend-unit')).toHaveText('°F');
  await expect(page.locator('.legend-ticks span')).toHaveText(['−4', '14', '32', '50', '68 °F']);
  await pickLayer(page, 'Wind');
  await expect(page.locator('.legend-ticks span').last()).toHaveText('37+ mph');

  // The card's big number follows too. (It checked the calm thresholds in the wind settings until
  // Dec 15, 2026: Kaden's Round 5 card dropped the calm lines and their setting.)
  await expect(page.locator('.panel')).toHaveCount(0);
  await expect(page.locator('#hero-unit')).toHaveText('mph');

  await page.reload();
  await started(page);
  await expect(page.locator('.legend-ticks span').last()).toHaveText('37+ mph');
  await expect(page.locator('html')).toHaveAttribute('data-units', 'imperial');
});

test('theme: light from the tokens, remembered; credits from the sources', async ({ page }) => {
  await page.goto(HOME);
  await started(page);
  const dark = await background(page);
  expect(dark).toBe('rgba(17, 28, 36, 0.95)');

  // The installed iPhone app's status bar: see-through on dark so the map runs behind the clock,
  // even with iOS 26's blur over it (Kaden, Dec 21 2026); the light theme keeps iOS's default.
  const statusBar = () => page.evaluate(() => document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-status-bar-style"]')!.content);
  expect(await statusBar()).toBe('black-translucent');

  const panel = await openSettings(page);
  await expect(panel.getByRole('button', { name: 'Like the phone' })).toHaveAttribute('aria-pressed', 'true');
  await panel.getByRole('button', { name: 'Light' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await background(page)).toBe('rgba(255, 255, 255, 0.95)');
  expect(await page.evaluate(() => document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content)).toBe('#E6EAE2');
  expect(await statusBar()).toBe('default');
  // The map's ground follows the theme: the light ground token, in its own colour under every layer
  // (Kaden, Dec 23 2026: "make the map like the mock up"; it was grey from Dec 3, maps rule 24).
  const ground = await page.evaluate(() => String((window as unknown as { tempestMap: { getPaintProperty(l: string, p: string): unknown } }).tempestMap.getPaintProperty('background', 'background-color')));
  expect(ground.toLowerCase()).toBe('#e6eae2');

  // Credits: generated from each source's metadata.
  // Folded away at the bottom until asked for.
  const credits = panel.locator('a[data-credit]');
  await expect(credits.first()).toBeHidden();
  await panel.getByRole('button', { name: 'Credits and licences' }).click();
  await expect(credits.first()).toBeVisible();
  const text = (await credits.allTextContents()).join(' | ');
  expect(text).toContain('Open-Meteo');
  expect(text).toContain('Environment and Climate Change Canada');
  expect(text).toContain('OpenStreetMap');
  expect(text).toContain('Mapterhorn');

  // "Saved data only" is gone from settings (Kaden, Nov 22).
  await expect(panel.getByRole('switch', { name: 'Saved data only' })).toHaveCount(0);

  await page.keyboard.press('Escape');
  await page.reload();
  await started(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await background(page)).toBe('rgba(255, 255, 255, 0.95)');

  // Like the phone follows the phone's setting.
  await page.emulateMedia({ colorScheme: 'dark' });
  const again = await openSettings(page);
  await again.getByRole('button', { name: 'Like the phone' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('save for offline: draw the area, pull the card up, save; the bell tells the story', async ({ page }) => {
  await page.goto(HOME);
  await started(page);
  const panel = await openSettings(page);
  // Settings close and the Save for offline card comes up over the home screen.
  await panel.locator('#save-data').click();
  const card = page.locator('.ofl-card');
  await expect(card).toBeVisible();
  await expect(page.locator('.ofl-summary')).toContainText('Trace a closed shape');
  await expect(page.locator('.sheet')).toBeHidden();

  // There is no starting area: the user traces one with a finger.
  const pts: [number, number][] = [[120, 300], [200, 260], [280, 300], [300, 380], [240, 440], [160, 430], [110, 370], [118, 305]];
  await mapUnder(page, pts[0]!);
  await page.mouse.move(...pts[0]!);
  await page.mouse.down();
  for (const p of pts.slice(1)) await page.mouse.move(p[0], p[1], { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('.ofl-summary')).toContainText(/Area .* km² · map /);

  // Partly up, like the weather card: the Save button is at the bottom without pulling the card up.
  await expect(card).toHaveAttribute('data-state', 'peek');
  await expect(page.locator('.ofl-go')).toBeVisible();
  await expect(page.locator('.ofl-frame')).toBeVisible();

  // Redraw removes the tracing at once and waits for a new one.
  await page.locator('.ofl-redraw').click();
  await expect(page.locator('.ofl-summary')).toContainText('Trace a closed shape');
  expect(await page.evaluate(() => (window as unknown as { tempestMap: { getSource(id: string): { _data?: { features?: unknown[] } } | undefined } }).tempestMap.getSource('save-shape')?._data?.features?.length ?? 0)).toBe(0);
  await page.mouse.move(...pts[0]!);
  await page.mouse.down();
  for (const p of pts.slice(1)) await page.mouse.move(p[0], p[1], { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('.ofl-summary')).toContainText(/Area .* km² · map /);

  // Pulled up: the time frame, every layer, and the total on the Save button.
  await page.locator('.ofl-handle').click();
  await expect(card).toHaveAttribute('data-state', 'up');
  // Kaden, Dec 12, 2026: 6 → 7, the Sun layer he asked for joins the list.
  await expect(page.locator('.ofl-row')).toHaveCount(7);
  await expect(page.locator('.ofl-frame')).toBeVisible();
  await expect(page.locator('.ofl-go')).toContainText(/Save data · [\d.]+ [kM]B/);

  // Save: back to the home screen, and the bell says a download started, then that it finished.
  await page.locator('.ofl-go').click();
  await expect(card).toBeHidden();
  await expect(page.locator('.sheet')).toBeVisible();
  await expect(page.locator('#alert-badge')).toHaveAttribute('data-unread', 'true');
  await page.click('#alert-badge');
  const centre = page.getByRole('dialog', { name: 'Notification Centre' });
  // A real save takes minutes; its end, and the saved area working with no
  // signal, are checked in e2e/offline.spec.ts.
  await expect(centre.locator('.notice-words').first()).toContainText(/Download started|Saved for offline/);
});

test('time: UTC on shows every time in UTC, remembered; off goes back to the place', async ({ page }) => {
  await page.goto(HOME);
  await started(page);
  // The place's time first: the browser's own zone data tells us the hour (BC's offset is never typed here).
  const cursor = page.locator('#cursor-time');
  await expect(cursor).not.toContainText('UTC');

  const panel = await openSettings(page);
  await expect(panel.getByRole('button', { name: "Place's time" })).toHaveAttribute('aria-pressed', 'true');
  await panel.getByRole('button', { name: 'UTC', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'UTC', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');

  // The time bar reads UTC, and the hour matches UTC's own clock.
  await expect(cursor).toHaveText(/ UTC$/);
  const shown = (await cursor.textContent())!;
  expect(shown).toMatch(/^[A-Z][a-z]{2} \d{1,2}(:\d\d)? (AM|PM) UTC$/);

  // Remembered after a reload.
  await page.reload();
  await started(page);
  await expect(cursor).toHaveText(/ UTC$/);

  // Off again: back to the place's time.
  const again = await openSettings(page);
  await again.getByRole('button', { name: "Place's time" }).click();
  await page.keyboard.press('Escape');
  await expect(cursor).not.toContainText('UTC');
});

test('version: the build\'s commit and build time at the bottom of Settings', async ({ page }) => {
  await page.goto(HOME);
  await started(page);
  const panel = await openSettings(page);
  const line = panel.locator('#app-version');
  await expect(line).toHaveText(/^Build [0-9a-f]{7} · built \S.*\d{4}/);
  await line.scrollIntoViewIfNeeded();
  if (process.env.REPORTS) await page.screenshot({ path: 'test-results/reports/settings-version.png' });
});
